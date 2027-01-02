use crate::emulator::{
    launch_game_runner,
    retroarch::{launch_netplay_client, launch_netplay_host, NetplaySession},
};
use crate::metadata::{self, GameMetadata};
use crate::platforms;
use crate::state::lock_state;
use crate::state::models::{ControllerMapping, Game};
use crate::state::storage::save_state;
use std::fs;
use std::path::Path;
use tauri::AppHandle;

fn base64_encode(data: &[u8]) -> String {
    const TABLE: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut result = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        result.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        result.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            result.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            result.push('=');
        }
        if chunk.len() > 2 {
            result.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            result.push('=');
        }
    }
    result
}

#[tauri::command]
pub fn get_games() -> Result<Vec<Game>, String> {
    let state = lock_state();
    let current_profile = &state.settings.current_profile;
    let profile = state
        .settings
        .profiles
        .iter()
        .find(|p| &p.name == current_profile);

    let games = state
        .games
        .iter()
        .map(|g| {
            let mut game = g.clone();
            game.favorite = profile.is_some_and(|p| p.favorites.contains(&g.id));
            game.last_played = profile.and_then(|p| p.last_played.get(&g.id).cloned());
            game.play_time_secs = profile.and_then(|p| p.play_time_secs.get(&g.id).copied());
            game
        })
        .collect();

    Ok(games)
}

#[tauri::command]
pub fn toggle_favorite(game_id: String) -> Result<bool, String> {
    let mut state = lock_state();
    let profile_name = state.settings.current_profile.clone();
    if let Some(profile) = state
        .settings
        .profiles
        .iter_mut()
        .find(|p| p.name == profile_name)
    {
        let was_fav = profile.favorites.contains(&game_id);
        if was_fav {
            profile.favorites.remove(&game_id);
        } else {
            profile.favorites.insert(game_id.clone());
        }
        if let Some(g) = state.games.iter_mut().find(|g| g.id == game_id) {
            g.favorite = !was_fav;
        }
        save_state(&state);
        Ok(!was_fav)
    } else {
        Err("Profile not found".into())
    }
}

#[tauri::command]
pub fn get_favorites_list() -> Result<Vec<String>, String> {
    let state = lock_state();
    let profile = state
        .settings
        .profiles
        .iter()
        .find(|p| p.name == state.settings.current_profile);
    Ok(profile
        .map(|p| p.favorites.iter().cloned().collect())
        .unwrap_or_default())
}

#[tauri::command]
pub fn update_game_core(game_id: String, core_name: String) -> Result<(), String> {
    let mut state = lock_state();
    if let Some(g) = state.games.iter_mut().find(|g| g.id == game_id) {
        g.core_name = core_name;
        save_state(&state);
        Ok(())
    } else {
        Err("Game not found".into())
    }
}

#[tauri::command]
pub async fn launch_game(app: tauri::AppHandle, rom_path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || launch_game_runner(app, rom_path))
        .await
        .map_err(|e| format!("Error interno al lanzar juego: {}", e))?
}

#[tauri::command]
pub async fn get_cover_data_uri(path: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        // Solo dentro de data/ o binaries/: sin oráculo de lectura arbitraria.
        // ponytail: starts_with léxico (sin canonicalize, que falla si el archivo
        // se borra entre medias); basta porque el llamante es nuestro frontend.
        let p = Path::new(&path);
        let data = crate::state::storage::get_data_dir();
        let bins = crate::state::storage::get_binaries_dir();
        if !(p.starts_with(&data) || p.starts_with(&bins)) {
            return None;
        }
        // Tope 10 MB: una carátula nunca debería pesar eso.
        if p.metadata()
            .map(|m| m.len() > 10 * 1024 * 1024)
            .unwrap_or(true)
        {
            return None;
        }
        let data = fs::read(&path).ok()?;
        let mime = if data.starts_with(b"\x89PNG") {
            "image/png"
        } else if data.starts_with(&[0xFF, 0xD8, 0xFF]) {
            "image/jpeg"
        } else if data.starts_with(b"RIFF") && data.len() > 12 && &data[8..12] == b"WEBP" {
            "image/webp"
        } else if data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a") {
            "image/gif"
        } else {
            let ext = Path::new(&path)
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("png");
            match ext.to_lowercase().as_str() {
                "jpg" | "jpeg" => "image/jpeg",
                "webp" => "image/webp",
                "gif" => "image/gif",
                _ => "image/png",
            }
        };
        Some(format!("data:{};base64,{}", mime, base64_encode(&data)))
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
pub async fn get_game_metadata(rom_path: String) -> Result<Option<GameMetadata>, String> {
    tauri::async_runtime::spawn_blocking(move || get_game_metadata_sync(rom_path))
        .await
        .map_err(|e| format!("Error interno al leer metadatos: {}", e))?
}

fn get_game_metadata_sync(rom_path: String) -> Result<Option<GameMetadata>, String> {
    let path = Path::new(&rom_path);
    if !path.exists() {
        return Err(format!("ROM no encontrada: {}", rom_path));
    }

    let (persisted_game, target_name) = {
        let state = lock_state();
        let g = state.games.iter().find(|g| g.rom_path == rom_path).cloned();
        let name = g
            .as_ref()
            .and_then(|game| game.display_name.clone())
            .unwrap_or_else(|| {
                let platform = platforms::detect_platform(&rom_path)
                    .map(|i| i.platform)
                    .unwrap_or("");
                if platform == "PS3" {
                    platforms::resolve_ps3_game_info(path).0
                } else {
                    path.file_stem()
                        .map(|s| s.to_string_lossy().to_string())
                        .unwrap_or_default()
                }
            });
        (g, name)
    };

    let guard = metadata::libretro::SHARED_META_CONN.lock().unwrap();
    let mut meta = metadata::lookup_metadata(&guard, path, &target_name);

    if let Some(pg) = persisted_game {
        if pg.developer.is_some()
            || pg.publisher.is_some()
            || pg.release_year.is_some()
            || pg.genre.is_some()
            || pg.display_name.is_some()
            || pg.region.is_some()
        {
            let mut m = meta.unwrap_or(GameMetadata {
                display_name: None,
                release_year: None,
                release_month: None,
                developer: None,
                publisher: None,
                genre: None,
                franchise: None,
                region: None,
                rating: None,
            });
            if pg.display_name.is_some() {
                m.display_name = pg.display_name;
            }
            if pg.release_year.is_some() {
                m.release_year = pg.release_year;
            }
            if pg.developer.is_some() {
                m.developer = pg.developer;
            }
            if pg.publisher.is_some() {
                m.publisher = pg.publisher;
            }
            if pg.genre.is_some() {
                m.genre = pg.genre;
            }
            if pg.region.is_some() {
                m.region = pg.region;
            }
            meta = Some(m);
        }
    }

    Ok(meta)
}

#[tauri::command]
pub fn update_game_title(
    app: tauri::AppHandle,
    game_id: String,
    new_title: String,
) -> Result<Game, String> {
    use tauri::Emitter;
    let mut state = lock_state();
    let game = state
        .games
        .iter_mut()
        .find(|g| g.id == game_id)
        .ok_or_else(|| format!("Juego con ID {} no encontrado", game_id))?;

    let trimmed = new_title.trim();
    if trimmed.is_empty() {
        game.display_name = None;
        game.custom_title = Some(false);
    } else {
        game.display_name = Some(trimmed.to_string());
        game.custom_title = Some(true);
    }

    let updated = game.clone();
    save_state(&state);
    let _ = app.emit("covers-updated", ());
    Ok(updated)
}

#[tauri::command]
pub fn associate_pc_exe(
    app: tauri::AppHandle,
    game_id: String,
    exe_path: String,
) -> Result<Game, String> {
    use tauri::Emitter;
    let path = std::path::Path::new(&exe_path);
    if !path.exists() || !path.is_file() {
        return Err("El archivo no existe".into());
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    if !["exe", "lnk", "bat", "cmd"].contains(&ext.as_str()) {
        return Err("Solo se permiten .exe, .lnk, .bat o .cmd".into());
    }
    let mut state = lock_state();
    let game = state
        .games
        .iter_mut()
        .find(|g| g.id == game_id)
        .ok_or_else(|| format!("Juego con ID {} no encontrado", game_id))?;
    if game.platform != "PC" && game.core_name != "pc" {
        return Err("Solo juegos de PC o recompilados nativos".into());
    }
    game.rom_path = exe_path;
    game.manual_exe = true;
    game.rom_mtime = None;
    let updated = game.clone();
    save_state(&state);
    let _ = app.emit("covers-updated", ());
    Ok(updated)
}

#[tauri::command]
pub fn clear_pc_exe(app: tauri::AppHandle, game_id: String) -> Result<Game, String> {
    use tauri::Emitter;
    let mut state = lock_state();
    let game = state
        .games
        .iter_mut()
        .find(|g| g.id == game_id)
        .ok_or_else(|| format!("Juego con ID {} no encontrado", game_id))?;
    game.manual_exe = false;
    let updated = game.clone();
    save_state(&state);
    let _ = app.emit("covers-updated", ());
    Ok(updated)
}

#[tauri::command]
pub fn update_game_platform(
    app: tauri::AppHandle,
    game_id: String,
    platform: String,
) -> Result<Game, String> {
    use tauri::Emitter;
    let normalized = platform.trim().to_uppercase();
    if normalized.is_empty() {
        return Err("La consola no puede estar vacía".into());
    }
    let mut state = lock_state();
    let game = state
        .games
        .iter_mut()
        .find(|g| g.id == game_id)
        .ok_or_else(|| format!("Juego con ID {} no encontrado", game_id))?;
    game.platform = normalized;
    game.manual_exe = true;
    let updated = game.clone();
    save_state(&state);
    let _ = app.emit("covers-updated", ());
    Ok(updated)
}

#[tauri::command]
pub fn add_manual_pc_game(
    app: tauri::AppHandle,
    exe_path: String,
    name: Option<String>,
    platform: Option<String>,
) -> Result<Game, String> {
    let path = std::path::Path::new(&exe_path);
    if !path.exists() || !path.is_file() {
        return Err("El archivo no existe".into());
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    if !["exe", "lnk", "bat", "cmd"].contains(&ext.as_str()) {
        return Err("Solo se permiten .exe, .lnk, .bat o .cmd".into());
    }

    let resolved_platform = platform
        .map(|s| s.trim().to_uppercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "PC".into());

    let derived_name = name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("PC Game")
                .trim();
            let parent_name = path
                .parent()
                .and_then(|p| p.file_name())
                .and_then(|n| n.to_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty());

            let use_parent = parent_name.is_some_and(|p| {
                let pl = p.to_lowercase();
                !crate::scanner::pc::is_pc_folder_name(p)
                    && crate::scanner::pc::console_platform_from_folder_name(p).is_none()
                    && !matches!(
                        pl.as_str(),
                        "bin"
                            | "binaries"
                            | "win64"
                            | "win32"
                            | "x64"
                            | "x86"
                            | "desktop"
                            | "downloads"
                            | "escritorio"
                            | "descargas"
                            | "program files"
                            | "program files (x86)"
                    )
            });

            if use_parent {
                let cleaned = crate::scanner::pc::clean_folder_title(parent_name.unwrap());
                if !cleaned.is_empty() {
                    return cleaned;
                }
            }
            stem.to_string()
        });

    let mut state = lock_state();
    let path_lower = exe_path.to_lowercase();
    if state
        .games
        .iter()
        .any(|g| g.rom_path.to_lowercase() == path_lower)
    {
        return Err("Este ejecutable ya está agregado en tu biblioteca".into());
    }

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let game = Game {
        id: format!("pc_manual_{}", ts),
        name: derived_name.clone(),
        platform: resolved_platform,
        rom_path: exe_path,
        core_name: "pc".into(),
        cover_path: None,
        favorite: false,
        last_played: None,
        genre: None,
        display_name: Some(derived_name),
        play_time_secs: None,
        hero_path: None,
        logo_path: None,
        custom_title: Some(true),
        developer: None,
        publisher: None,
        release_year: None,
        region: None,
        rom_mtime: None,
        added_at: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .ok()
            .map(|d| d.as_secs()),
        manual_exe: true,
        players: None,
    };

    state.games.push(game.clone());
    save_state(&state);
    drop(state);
    use tauri::Emitter;
    let _ = app.emit("covers-updated", ());
    crate::metadata::enricher::spawn_background_enrichment(app.clone(), vec![game.id.clone()]);
    Ok(game)
}
#[tauri::command]
pub fn save_slot(slot_num: u8) -> Result<crate::emulator::SaveSlot, String> {
    crate::emulator::save_slot(slot_num)
}

#[tauri::command]
pub fn load_slot(game_id: String, file: String) -> Result<String, String> {
    crate::emulator::load_slot(game_id, file)
}

#[tauri::command]
pub fn list_slots(game_id: String) -> Result<Vec<crate::emulator::SaveSlot>, String> {
    crate::emulator::list_slots(game_id)
}

#[tauri::command]
pub fn delete_slot(game_id: String, file: String) -> Result<(), String> {
    crate::emulator::delete_slot(game_id, file)
}

#[tauri::command]
pub fn running_game() -> Result<Option<crate::emulator::RunningGameInfo>, String> {
    crate::emulator::running_game()
}

#[tauri::command]
pub fn is_game_running() -> Result<bool, String> {
    crate::emulator::is_game_running()
}

#[tauri::command]
pub fn ingame_continue(app: tauri::AppHandle) -> Result<(), String> {
    crate::emulator::ingame_continue(app)
}

#[tauri::command]
pub fn ingame_reset(app: tauri::AppHandle) -> Result<(), String> {
    crate::emulator::ingame_reset(app)
}

#[tauri::command]
pub fn ingame_get_pause_frame() -> Result<Option<String>, String> {
    crate::emulator::ingame_get_pause_frame()
}

#[tauri::command]
pub fn ingame_quit(app: tauri::AppHandle) -> Result<String, String> {
    crate::emulator::ingame_quit(app)
}

#[tauri::command]
pub fn ingame_volume(steps: i32) -> Result<(), String> {
    crate::emulator::ingame_volume(steps)
}

#[tauri::command]
pub fn ingame_mute() -> Result<(), String> {
    crate::emulator::ingame_mute()
}

#[tauri::command]
pub fn ingame_apply_mapping_seamless(app: tauri::AppHandle) -> Result<String, String> {
    crate::emulator::ingame_apply_mapping_seamless(app)
}

#[tauri::command]
pub fn get_controller_mapping() -> Result<ControllerMapping, String> {
    let state = lock_state();
    Ok(state
        .settings
        .player_mappings
        .get(&1)
        .cloned()
        .unwrap_or_else(|| state.settings.controller_mapping.clone()))
}

#[tauri::command]
pub fn save_controller_mapping(mapping: ControllerMapping) -> Result<(), String> {
    {
        let mut state = lock_state();
        state.settings.controller_mapping = mapping.clone();
        state.settings.player_mappings.insert(1, mapping);
        save_state(&state);
    }
    let _ = crate::emulator::sync_all_emulators_controls();
    Ok(())
}

#[tauri::command]
pub fn get_all_controller_mappings() -> Result<crate::state::models::ControllerConfigBundle, String>
{
    let state = lock_state();
    let mut players = state.settings.player_mappings.clone();
    players
        .entry(1)
        .or_insert_with(|| state.settings.controller_mapping.clone());
    for p in 2u8..=4u8 {
        players.entry(p).or_default();
    }
    Ok(crate::state::models::ControllerConfigBundle {
        players,
        auto_console_mapping: state.settings.auto_console_mapping,
        platform_overrides: state.settings.platform_controller_overrides.clone(),
    })
}

#[tauri::command]
pub fn save_all_controller_mappings(
    bundle: crate::state::models::ControllerConfigBundle,
) -> Result<crate::emulator::ControllerSyncStatus, String> {
    {
        let mut state = lock_state();
        if let Some(p1) = bundle.players.get(&1) {
            state.settings.controller_mapping = p1.clone();
        }
        state.settings.player_mappings = bundle.players;
        state.settings.auto_console_mapping = bundle.auto_console_mapping;
        state.settings.platform_controller_overrides = bundle.platform_overrides;
        save_state(&state);
    }
    Ok(crate::emulator::sync_all_emulators_controls())
}

#[tauri::command]
pub fn get_controller_sync_status() -> Result<crate::emulator::ControllerSyncStatus, String> {
    Ok(crate::emulator::get_controller_sync_status())
}

fn normalize_video_key(raw: &str) -> String {
    // Strip parenthesized / bracketed tags such as (USA), (En,Fr,De), [!]
    let mut cleaned = String::with_capacity(raw.len());
    let mut depth_paren = 0u32;
    let mut depth_bracket = 0u32;
    for ch in raw.chars() {
        match ch {
            '(' => depth_paren += 1,
            ')' => depth_paren = depth_paren.saturating_sub(1),
            '[' => depth_bracket += 1,
            ']' => depth_bracket = depth_bracket.saturating_sub(1),
            _ if depth_paren == 0 && depth_bracket == 0 => cleaned.push(ch),
            _ => {}
        }
    }
    cleaned
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

fn find_normalized_video_in_dir(dir: &Path, norm_keys: &[String], exts: &[&str]) -> Option<String> {
    if norm_keys.is_empty() || !dir.is_dir() {
        return None;
    }
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let is_video = path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| exts.iter().any(|ext| e.eq_ignore_ascii_case(ext)));
        if !is_video {
            continue;
        }
        if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
            let key = normalize_video_key(stem);
            if !key.is_empty() && norm_keys.iter().any(|k| k == &key) {
                return Some(path.to_string_lossy().to_string());
            }
        }
    }
    None
}

pub fn resolve_game_video_with_titles(
    rom_path: &str,
    game_id: &str,
    video_folders: &[String],
    extra_titles: &[&str],
) -> Option<String> {
    let p = Path::new(rom_path);
    let exts = ["mp4", "webm", "mkv", "avi"];

    if let (Some(parent), Some(stem)) = (p.parent(), p.file_stem()) {
        let mut stems: Vec<String> = Vec::new();
        let push_unique = |list: &mut Vec<String>, s: String| {
            let trimmed = s.trim();
            if !trimmed.is_empty() && !list.iter().any(|x| x.eq_ignore_ascii_case(trimmed)) {
                list.push(trimmed.to_string());
            }
        };

        push_unique(&mut stems, stem.to_string_lossy().to_string());

        // Para juegos de PC / recompilados / PS3 (ej. wonder.exe, EBOOT.BIN, nfsc.exe),
        // el video suele llamarse como la carpeta del juego (ej. "Super Mario Bros. Wonder.mp4").
        if let Some(parent_name) = parent.file_name().and_then(|n| n.to_str()) {
            if parent_name.eq_ignore_ascii_case("USRDIR") {
                if let Some(ps3_root_name) = parent
                    .parent()
                    .and_then(|g| g.parent())
                    .and_then(|r| r.file_name())
                    .and_then(|n| n.to_str())
                {
                    push_unique(&mut stems, ps3_root_name.to_string());
                }
            } else {
                push_unique(&mut stems, parent_name.to_string());
            }
        }

        for title in extra_titles {
            push_unique(&mut stems, (*title).to_string());
        }

        // 1. Same directory as ROM: <rom_dir>/<stem>.<ext>
        for stem_str in &stems {
            for ext in &exts {
                let candidate = parent.join(format!("{}.{}", stem_str, ext));
                if candidate.is_file() {
                    return Some(candidate.to_string_lossy().to_string());
                }
            }
        }

        // 2. Subfolders "videos", "video", "snaps", "snap", "media" in ROM dir (and up to 3 ancestor dirs for nested PC exes)
        let subdirs = ["videos", "video", "snaps", "snap", "media"];
        let mut search_roots: Vec<&Path> = vec![parent];
        if let Some(gp) = parent.parent() {
            search_roots.push(gp);
            if let Some(ggp) = gp.parent() {
                search_roots.push(ggp);
                if let Some(gggp) = ggp.parent() {
                    search_roots.push(gggp);
                }
            }
        }

        for root in &search_roots {
            for sub in &subdirs {
                for stem_str in &stems {
                    for ext in &exts {
                        let candidate = root.join(sub).join(format!("{}.{}", stem_str, ext));
                        if candidate.is_file() {
                            return Some(candidate.to_string_lossy().to_string());
                        }
                    }
                }
            }
        }

        // 3. Custom video folders configured in AppSettings:
        for vf in video_folders {
            let vf_path = Path::new(vf);
            for stem_str in &stems {
                for ext in &exts {
                    let candidate = vf_path.join(format!("{}.{}", stem_str, ext));
                    if candidate.is_file() {
                        return Some(candidate.to_string_lossy().to_string());
                    }
                    if let Some(platform_dir) = parent.file_name() {
                        let sub_candidate = vf_path
                            .join(platform_dir)
                            .join(format!("{}.{}", stem_str, ext));
                        if sub_candidate.is_file() {
                            return Some(sub_candidate.to_string_lossy().to_string());
                        }
                    }
                }
            }
        }

        // 4. Normalized fallback (handles punctuation like `:` / `.`, region tags `(USA)`, etc.)
        let mut norm_keys: Vec<String> = Vec::new();
        for s in &stems {
            let k = normalize_video_key(s);
            if k.len() >= 3 && !norm_keys.contains(&k) {
                norm_keys.push(k);
            }
        }
        for root in &search_roots {
            for sub in &subdirs {
                if let Some(found) =
                    find_normalized_video_in_dir(&root.join(sub), &norm_keys, &exts)
                {
                    return Some(found);
                }
            }
        }
        for vf in video_folders {
            let vf_path = Path::new(vf);
            if let Some(found) = find_normalized_video_in_dir(vf_path, &norm_keys, &exts) {
                return Some(found);
            }
            if let Some(platform_dir) = parent.file_name() {
                if let Some(found) =
                    find_normalized_video_in_dir(&vf_path.join(platform_dir), &norm_keys, &exts)
                {
                    return Some(found);
                }
            }
        }
    }

    // 5. NewGame+ data directory: data/videos/<game_id>.<ext>
    let data_dir = crate::state::storage::get_data_dir().join("videos");
    for ext in &exts {
        let candidate = data_dir.join(format!("{}.{}", game_id, ext));
        if candidate.is_file() {
            return Some(candidate.to_string_lossy().to_string());
        }
    }

    None
}

pub fn resolve_game_video(
    rom_path: &str,
    game_id: &str,
    video_folders: &[String],
) -> Option<String> {
    resolve_game_video_with_titles(rom_path, game_id, video_folders, &[])
}

#[tauri::command]
pub fn find_game_video(rom_path: String, game_id: String) -> Option<String> {
    let (video_folders, extra_titles) = {
        let state = crate::state::lock_state();
        let mut titles = Vec::new();
        if let Some(g) = state
            .games
            .iter()
            .find(|g| g.id == game_id || g.rom_path == rom_path)
        {
            if let Some(ref dn) = g.display_name {
                titles.push(dn.clone());
            }
            titles.push(g.name.clone());
        }
        (state.settings.video_folders.clone(), titles)
    };
    let refs: Vec<&str> = extra_titles.iter().map(|s| s.as_str()).collect();
    resolve_game_video_with_titles(&rom_path, &game_id, &video_folders, &refs)
}

#[tauri::command]
pub fn scan_local_videos() -> Result<crate::state::models::LocalVideoStats, String> {
    let state = crate::state::lock_state();
    let total_games = state.games.len();
    let video_folders = state.settings.video_folders.clone();
    let mut games_with_video = 0;

    for game in &state.games {
        let mut titles: Vec<&str> = Vec::new();
        if let Some(ref dn) = game.display_name {
            titles.push(dn.as_str());
        }
        titles.push(game.name.as_str());
        if resolve_game_video_with_titles(&game.rom_path, &game.id, &video_folders, &titles)
            .is_some()
        {
            games_with_video += 1;
        }
    }

    let games_missing_video = total_games.saturating_sub(games_with_video);
    Ok(crate::state::models::LocalVideoStats {
        total_games,
        games_with_video,
        games_missing_video,
    })
}

#[cfg(test)]
mod video_resolution_tests {
    use super::*;

    #[test]
    fn resolves_videos_for_folder_name_nested_exe_punctuation_and_region_tags() {
        let tmp = std::env::temp_dir().join("ngp_video_res_test");
        let _ = fs::remove_dir_all(&tmp);

        // 1. Recompilation / PC folder with wonder.exe + videos/Super Mario Bros. Wonder.mp4
        let wonder_dir = tmp.join("Switch").join("Super Mario Bros. Wonder");
        fs::create_dir_all(wonder_dir.join("videos")).unwrap();
        let wonder_exe = wonder_dir.join("wonder.exe");
        let wonder_vid = wonder_dir
            .join("videos")
            .join("Super Mario Bros. Wonder.mp4");
        fs::write(&wonder_exe, b"").unwrap();
        fs::write(&wonder_vid, b"mp4").unwrap();
        let found1 = resolve_game_video_with_titles(
            &wonder_exe.to_string_lossy(),
            "id_wonder",
            &[],
            &["Super Mario Bros. Wonder"],
        );
        assert_eq!(found1, Some(wonder_vid.to_string_lossy().to_string()));

        // 2. Nested Unreal Engine exe (Binaries/Win64/Game-Shipping.exe) + colon punctuation mismatch
        let zelda_root = tmp.join("PC").join("Zelda");
        let zelda_bin = zelda_root.join("Binaries").join("Win64");
        fs::create_dir_all(&zelda_bin).unwrap();
        fs::create_dir_all(zelda_root.join("videos")).unwrap();
        let zelda_exe = zelda_bin.join("Zelda-Win64-Shipping.exe");
        let zelda_vid = zelda_root
            .join("videos")
            .join("The Legend of Zelda - Breath of the Wild.mp4");
        fs::write(&zelda_exe, b"").unwrap();
        fs::write(&zelda_vid, b"mp4").unwrap();
        let found2 = resolve_game_video_with_titles(
            &zelda_exe.to_string_lossy(),
            "id_zelda",
            &[],
            &["The Legend of Zelda: Breath of the Wild"],
        );
        assert_eq!(found2, Some(zelda_vid.to_string_lossy().to_string()));

        // 3. ROM with region tag (USA) matching clean video name without region tag
        let snes_dir = tmp.join("SNES");
        fs::create_dir_all(snes_dir.join("videos")).unwrap();
        let metroid_rom = snes_dir.join("Super Metroid (USA).sfc");
        let metroid_vid = snes_dir.join("videos").join("Super Metroid.mp4");
        fs::write(&metroid_rom, b"").unwrap();
        fs::write(&metroid_vid, b"mp4").unwrap();
        let found3 =
            resolve_game_video_with_titles(&metroid_rom.to_string_lossy(), "id_metroid", &[], &[]);
        assert_eq!(found3, Some(metroid_vid.to_string_lossy().to_string()));

        let _ = fs::remove_dir_all(&tmp);
    }
}

#[tauri::command]
pub fn find_rom_by_crc32(platform: String, crc32: String) -> Option<String> {
    let target_crc = crc32.trim().to_uppercase();
    if target_crc.is_empty() {
        return None;
    }
    let target_plat = platform.trim().to_uppercase();
    let candidates: Vec<String> = {
        let state = crate::state::lock_state();
        state
            .games
            .iter()
            .filter(|g| g.platform.to_uppercase() == target_plat)
            .map(|g| g.rom_path.clone())
            .collect()
    };

    for rom_path in candidates {
        let p = Path::new(&rom_path);
        if !p.is_file() {
            continue;
        }
        if let Some(crc) = crate::emulator::compute_rom_crc32(p) {
            if crc.eq_ignore_ascii_case(&target_crc) {
                return Some(rom_path);
            }
        }
    }
    None
}

#[tauri::command]
pub fn netplay_create_room(
    app: AppHandle,
    core_name: String,
    rom_path: String,
    port: u16,
) -> Result<NetplaySession, String> {
    launch_netplay_host(app, core_name, rom_path, port)
}

#[tauri::command]
pub fn netplay_join_room(
    app: AppHandle,
    core_name: String,
    rom_path: String,
    address: String,
    port: u16,
    session_id: String,
) -> Result<NetplaySession, String> {
    launch_netplay_client(app, core_name, rom_path, address, port, session_id)
}

#[tauri::command]
pub fn netplay_stop() -> Result<(), String> {
    crate::emulator::retroarch::stop_netplay()
}

#[tauri::command]
pub async fn fetch_game_details(
    game_id: String,
    force: Option<bool>,
    lang: Option<String>,
) -> Result<crate::metadata::game_info::GameDetailsPayload, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (title, platform) = {
            let state = lock_state();
            let game = state
                .games
                .iter()
                .find(|g| g.id == game_id)
                .ok_or_else(|| format!("Juego no encontrado: {}", game_id))?;
            let title = game
                .display_name
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(&game.name)
                .to_string();
            (title, game.platform.clone())
        };
        let force_val = force.unwrap_or(false);
        let details = crate::metadata::game_info::get_or_fetch_game_details(
            &game_id,
            &title,
            &platform,
            force_val,
            lang.as_deref(),
        );
        if let Some(ref players_val) = details.players {
            let mut state = lock_state();
            if let Some(g) = state.games.iter_mut().find(|g| g.id == game_id) {
                if g.players.is_none() || force_val {
                    g.players = Some(players_val.clone());
                    save_state(&state);
                }
            }
        }
        Ok(details)
    })
    .await
    .map_err(|e| format!("Error interno al consultar detalles: {}", e))?
}

#[tauri::command]
pub fn save_user_review(
    game_id: String,
    review: String,
    recommended: bool,
) -> Result<crate::metadata::game_info::GameDetailsPayload, String> {
    Ok(crate::metadata::game_info::save_user_review(
        &game_id,
        review,
        recommended,
    ))
}

#[tauri::command]
pub async fn backfill_missing_metadata(
    app: tauri::AppHandle,
) -> Result<crate::metadata::enricher::BackfillMetadataResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::metadata::enricher::run_backfill_missing_metadata(app)
    })
    .await
    .map_err(|e| format!("Error interno al completar metadatos: {}", e))?
}

#[tauri::command]
pub fn get_play_sessions(days: Option<u32>) -> Vec<crate::state::models::PlaySession> {
    let state = crate::state::lock_state();
    let profile_name = &state.settings.current_profile;
    let Some(profile) = state
        .settings
        .profiles
        .iter()
        .find(|p| &p.name == profile_name)
    else {
        return Vec::new();
    };

    let window_days = days.unwrap_or(84).clamp(1, 400) as u64;
    let now_secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let cutoff = now_secs.saturating_sub(window_days * 86_400);

    profile
        .play_sessions
        .iter()
        .filter(|s| s.started_at >= cutoff)
        .cloned()
        .collect()
}

#[tauri::command]
pub async fn fetch_eden_rooms(
    lobby_url_override: Option<String>,
) -> Result<Vec<crate::emulator::eden_rooms::EdenRoom>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::emulator::eden_rooms::fetch_eden_rooms(lobby_url_override)
    })
    .await
    .map_err(|e| format!("Error interno al consultar salas de Eden: {}", e))?
}

#[tauri::command]
pub async fn launch_eden_multiplayer(
    app: tauri::AppHandle,
    rom_path: String,
    address: String,
    port: u16,
    nickname: String,
    password: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::emulator::eden_rooms::launch_eden_multiplayer_runner(
            app, rom_path, address, port, nickname, password,
        )
    })
    .await
    .map_err(|e| format!("Error interno al lanzar Eden multijugador: {}", e))?
}

#[tauri::command]
pub async fn start_eden_room(
    config: crate::emulator::eden_rooms::EdenHostRoomConfig,
) -> Result<crate::emulator::eden_rooms::EdenHostRoomStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::emulator::eden_rooms::start_eden_room(config)
    })
    .await
    .map_err(|e| format!("Error interno al iniciar sala de Eden: {}", e))?
}

#[tauri::command]
pub fn stop_eden_room() -> Result<(), String> {
    crate::emulator::eden_rooms::stop_eden_room()
}

#[tauri::command]
pub async fn get_eden_room_status(
) -> Result<crate::emulator::eden_rooms::EdenHostRoomStatus, String> {
    tauri::async_runtime::spawn_blocking(crate::emulator::eden_rooms::get_eden_room_status)
        .await
        .map_err(|e| format!("Error interno al consultar sala de Eden: {}", e))
}
