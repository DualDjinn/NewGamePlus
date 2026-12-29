use super::models::AppState;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{OnceLock, RwLock};

static CUSTOM_BINARIES_DIR: OnceLock<RwLock<Option<PathBuf>>> = OnceLock::new();

fn custom_binaries_lock() -> &'static RwLock<Option<PathBuf>> {
    CUSTOM_BINARIES_DIR.get_or_init(|| RwLock::new(None))
}

pub fn set_custom_binaries_dir(dir: Option<&str>) {
    let parsed = dir
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    if let Some(ref p) = parsed {
        let _ = fs::create_dir_all(p);
    }
    if let Ok(mut guard) = custom_binaries_lock().write() {
        *guard = parsed;
    }
}

pub fn now_str() -> String {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| format!("{}", d.as_secs()))
        .unwrap_or_default()
}

pub fn get_data_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let base = std::env::var("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|_| {
                std::env::current_exe()
                    .ok()
                    .and_then(|p| p.parent().map(|p| p.to_path_buf()))
                    .unwrap_or_else(|| PathBuf::from("."))
            })
            .join("NewGame+");
        let _ = fs::create_dir_all(&base);
        base
    }
    #[cfg(not(target_os = "windows"))]
    {
        let base = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|p| p.to_path_buf()))
            .unwrap_or_else(|| PathBuf::from("."))
            .join("data");
        let _ = fs::create_dir_all(&base);
        base
    }
}

fn legacy_data_dir() -> Option<PathBuf> {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|p| p.join("data")))
        .filter(|p| p.exists())
}

fn migrate_legacy_data_dir_if_needed() {
    let new_data = get_data_dir();
    if let Some(old_data) = legacy_data_dir() {
        if old_data != new_data && old_data.exists() {
            log_error(&format!(
                "Iniciando migración de datos: {} -> {}",
                old_data.display(),
                new_data.display()
            ));

            // Try rename first (atomic, fast)
            let rename_result = fs::rename(&old_data, &new_data);

            let migrated = match rename_result {
                Ok(()) => {
                    log_error("Migración completada con rename atómico");
                    true
                }
                Err(e) => {
                    log_error(&format!(
                        "Rename falló ({}), intentando copia recursiva...",
                        e
                    ));
                    // Fallback: copy recursively, skipping existing files
                    match copy_dir_all(&old_data, &new_data) {
                        Ok(()) => {
                            log_error("Copia recursiva completada, limpiando origen...");
                            let _ = fs::remove_dir_all(&old_data);
                            true
                        }
                        Err(e) => {
                            log_error(&format!("ERROR: Migración falló completamente: {}", e));
                            false
                        }
                    }
                }
            };

            if migrated {
                log_error("Migración de datos legacy completada con éxito");
            }
        }
    }
}

pub fn state_file_path() -> PathBuf {
    get_data_dir().join("newgameplus.json")
}

pub fn load_state() -> AppState {
    migrate_legacy_data_dir_if_needed();

    let path = state_file_path();
    let mut state: AppState = if path.exists() {
        let data = fs::read(&path).unwrap_or_default();
        serde_json::from_slice(&data).unwrap_or_default()
    } else {
        let legacy = get_data_dir().join("gameflix.json");
        if legacy.exists() {
            let data = fs::read(&legacy).unwrap_or_default();
            serde_json::from_slice(&data).unwrap_or_default()
        } else {
            AppState::default()
        }
    };
    let mut migrated_legacy_profile = false;
    let mut cleaned_default_profile = false;
    let mut backfilled_added_at = false;
    let mut meta_conn: Option<rusqlite::Connection> = None;
    for g in &mut state.games {
        if g.added_at.is_none() {
            let created =
                crate::scanner::roms::file_created_secs(Path::new(&g.rom_path)).or(g.rom_mtime);
            if created.is_some() {
                g.added_at = created;
                backfilled_added_at = true;
            }
        }
        if let Some(y) = g.release_year {
            if !crate::metadata::libretro::is_valid_year_for_platform(&g.platform, y) {
                if meta_conn.is_none() {
                    meta_conn = crate::metadata::libretro::get_metadata_connection();
                }
                let fixed_year = meta_conn.as_ref().and_then(|conn| {
                    crate::metadata::libretro::query_game_metadata_comprehensive(
                        conn,
                        &g.name,
                        &g.platform,
                        Path::new(&g.rom_path),
                    )
                    .and_then(|m| m.release_year)
                    .filter(|&ny| {
                        crate::metadata::libretro::is_valid_year_for_platform(&g.platform, ny)
                    })
                });
                g.release_year = fixed_year;
                backfilled_added_at = true;
            }
        }
    }
    if backfilled_added_at {
        save_state(&state);
    }
    for profile in &mut state.settings.profiles {
        if profile.name == "Por defecto" {
            profile.name = "Perfil 1".into();
            migrated_legacy_profile = true;
        }
        super::secrets::migrate_profile_secrets(profile);
    }
    if state.settings.current_profile == "Por defecto" {
        state.settings.current_profile = "Perfil 1".into();
        migrated_legacy_profile = true;
    }
    // Limpiar automáticamente el antiguo "Perfil 1" vacío si el usuario ya tiene otro perfil creado
    if state.settings.profiles.len() > 1 {
        let base_data = get_data_dir();
        let dir_has_files = |dir: &PathBuf| -> bool {
            fs::read_dir(dir)
                .map(|mut rd| rd.next().is_some())
                .unwrap_or(false)
        };
        let perfil1_has_disk_data = dir_has_files(&base_data.join("saves").join("Perfil 1"))
            || dir_has_files(&base_data.join("states").join("Perfil 1"));
        if !perfil1_has_disk_data {
            let before = state.settings.profiles.len();
            state.settings.profiles.retain(|p| {
                if p.name != "Perfil 1" {
                    return true;
                }
                let is_empty_profile = p.favorites.is_empty()
                    && p.last_played.is_empty()
                    && p.play_time_secs.is_empty()
                    && p.ra_username.is_none()
                    && p.ra_api_key.is_none()
                    && p.ra_token.is_none()
                    && p.steamgriddb_api_key.is_none()
                    && p.screenscraper_user.is_none();
                !is_empty_profile
            });
            if state.settings.profiles.len() < before {
                cleaned_default_profile = true;
            }
        }
    }
    if state.settings.profiles.is_empty() {
        state.settings.current_profile = String::new();
    } else if !state
        .settings
        .profiles
        .iter()
        .any(|p| p.name == state.settings.current_profile)
    {
        state.settings.current_profile = state.settings.profiles[0].name.clone();
        cleaned_default_profile = true;
    }
    if migrated_legacy_profile {
        let base_data = get_data_dir();
        let old_saves = base_data.join("saves").join("Por defecto");
        let new_saves = base_data.join("saves").join("Perfil 1");
        if old_saves.exists() && !new_saves.exists() {
            let _ = fs::rename(old_saves, new_saves);
        }
        let old_states = base_data.join("states").join("Por defecto");
        let new_states = base_data.join("states").join("Perfil 1");
        if old_states.exists() && !new_states.exists() {
            let _ = fs::rename(old_states, new_states);
        }
    }
    if cleaned_default_profile {
        save_state(&state);
    }
    if state.settings.graphics.audio_driver.is_empty()
        || state.settings.graphics.audio_driver == "wasapi"
    {
        state.settings.graphics.audio_driver = "xaudio".into();
    }
    state
        .games
        .retain(|g| g.platform != "TEKNOPARROT" && g.core_name != "teknoparrot");
    state.settings.platform_cores.remove("TEKNOPARROT");

    for game in &mut state.games {
        if game.platform == "3DS" || game.core_name == "citra" {
            game.core_name = "azahar".into();
        }
        if game.core_name == "melonDS" {
            game.core_name = "melonds".into();
        }
        if game.genre.is_none() || game.developer.is_none() || game.release_year.is_none() {
            let meta_curated =
                crate::metadata::curated::find_curated_catalog_metadata(&game.name, &game.platform)
                    .or_else(|| {
                        game.display_name.as_deref().and_then(|d| {
                            crate::metadata::curated::find_curated_catalog_metadata(
                                d,
                                &game.platform,
                            )
                        })
                    });

            if let Some(curated) = meta_curated {
                if game.display_name.is_none() || game.display_name.as_deref() == Some(&game.name) {
                    game.display_name = curated.display_name;
                }
                if game.genre.is_none() {
                    game.genre = curated.genre;
                }
                if game.developer.is_none() {
                    game.developer = curated.developer;
                }
                if game.publisher.is_none() {
                    game.publisher = curated.publisher;
                }
                if game.release_year.is_none() {
                    game.release_year = curated.release_year;
                }
            }
        }
    }
    if let Some(core) = state.settings.platform_cores.get_mut("NDS") {
        if *core == "melonDS" {
            *core = "melonds".into();
        }
    }
    set_custom_binaries_dir(state.settings.emulators_dir.as_deref());
    state
}

pub fn save_state(state: &AppState) {
    let data_dir = get_data_dir();
    let _ = fs::create_dir_all(&data_dir);
    if let Ok(bytes) = serde_json::to_vec(state) {
        let final_path = state_file_path();
        let tmp_path = data_dir.join("newgameplus.json.tmp");
        if fs::write(&tmp_path, bytes).is_ok() {
            let _ = fs::rename(&tmp_path, &final_path);
        }
    }
}

pub fn get_logs_dir() -> PathBuf {
    let dir = get_data_dir().join("logs");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn log_error(msg: &str) {
    let path = get_logs_dir().join("errors.log");
    let timestamp = now_str();
    if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(file, "[{}] {}", timestamp, msg);
    }
}

pub fn get_persistent_binaries_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let base = std::env::var("LOCALAPPDATA")
            .or_else(|_| std::env::var("APPDATA"))
            .map(PathBuf::from)
            .unwrap_or_else(|_| get_data_dir())
            .join("NewGame+")
            .join("binaries");
        let _ = fs::create_dir_all(&base);
        base
    }
    #[cfg(not(target_os = "windows"))]
    {
        let base = get_data_dir().join("binaries");
        let _ = fs::create_dir_all(&base);
        base
    }
}

/// Migrates emulators/binaries from a legacy install-dir `binaries/` folder into `target_dst`
/// without overwriting any files that already exist in `target_dst`.
#[cfg_attr(debug_assertions, allow(dead_code))]
pub fn migrate_legacy_binaries_dir_in(legacy_src: &Path, target_dst: &Path) -> bool {
    if legacy_src == target_dst || !legacy_src.is_dir() {
        return false;
    }
    let has_entries = fs::read_dir(legacy_src)
        .map(|mut it| it.next().is_some())
        .unwrap_or(false);
    if !has_entries {
        return false;
    }

    log_error(&format!(
        "Migrando emuladores desde instalación anterior: {} -> {}",
        legacy_src.display(),
        target_dst.display()
    ));

    match copy_dir_all(legacy_src, target_dst) {
        Ok(()) => {
            log_error("Migración de binaries/ completada con éxito");
            true
        }
        Err(e) => {
            log_error(&format!("Aviso migrando binaries/: {}", e));
            false
        }
    }
}

/// On release builds, migrates bundled `<exe_dir>/binaries` from older installers (<= 2.1.0)
/// into the persistent `%LOCALAPPDATA%\NewGame+\binaries` directory so app updates never wipe emulators.
pub fn migrate_legacy_binaries_dir_if_needed() {
    #[cfg(not(debug_assertions))]
    {
        let target = get_persistent_binaries_dir();
        if let Some(exe_dir) = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|p| p.to_path_buf()))
        {
            let legacy = exe_dir.join("binaries");
            if legacy.is_dir() && legacy != target {
                migrate_legacy_binaries_dir_in(&legacy, &target);
            }
        }
    }
}

pub fn get_binaries_dir() -> PathBuf {
    if let Ok(guard) = custom_binaries_lock().read() {
        if let Some(ref custom) = *guard {
            let _ = fs::create_dir_all(custom);
            return custom.clone();
        }
    }
    #[cfg(debug_assertions)]
    {
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|p| p.to_path_buf()))
            .unwrap_or_else(|| PathBuf::from("."));
        let direct = exe_dir.join("binaries");
        if direct.exists() {
            return direct;
        }
        if let Some(parent) = exe_dir.parent() {
            let parent_bin = parent.join("binaries");
            if parent_bin.exists() {
                return parent_bin;
            }
        }
        let cwd_bin = PathBuf::from("binaries");
        if cwd_bin.exists() {
            return cwd_bin;
        }
        let tauri_bin = PathBuf::from("src-tauri").join("binaries");
        if tauri_bin.exists() {
            return tauri_bin;
        }
        get_persistent_binaries_dir()
    }
    #[cfg(not(debug_assertions))]
    {
        get_persistent_binaries_dir()
    }
}

pub fn get_thumbnails_dir() -> PathBuf {
    let dir = get_data_dir().join("thumbnails");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn copy_dir_all(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        if ty.is_dir() {
            copy_dir_all(&entry.path(), &dst.join(entry.file_name()))?;
        } else {
            let dst_file = dst.join(entry.file_name());
            if !dst_file.exists() {
                fs::copy(entry.path(), dst_file)?;
            }
        }
    }
    Ok(())
}

pub fn migrate_legacy_saves(target_profile: &str, retroarch_exe: &Path) {
    let ra_dir = retroarch_exe
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_default();
    let legacy_saves = ra_dir.join("saves");
    let legacy_states = ra_dir.join("states");

    let safe_profile = target_profile.replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "_");
    let target_saves = get_data_dir().join("saves").join(&safe_profile);
    let target_states = get_data_dir().join("states").join(&safe_profile);

    if legacy_saves.exists() {
        let _ = copy_dir_all(&legacy_saves, &target_saves);
        let _ = fs::remove_dir_all(&legacy_saves);
    }
    if legacy_states.exists() {
        let _ = copy_dir_all(&legacy_states, &target_states);
        let _ = fs::remove_dir_all(&legacy_states);
    }
}

#[cfg(test)]
mod storage_tests {
    use super::*;

    #[test]
    fn migrates_legacy_binaries_without_overwriting_existing() {
        let tmp = std::env::temp_dir().join(format!(
            "ngplus_bin_mig_test_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let legacy = tmp.join("legacy_binaries");
        let target = tmp.join("persistent_binaries");
        fs::create_dir_all(legacy.join("Eden").join("user")).unwrap();
        fs::create_dir_all(target.join("Eden").join("user")).unwrap();

        fs::write(legacy.join("Eden").join("eden.exe"), b"old-exe").unwrap();
        fs::write(
            legacy.join("Eden").join("user").join("prod.keys"),
            b"legacy-keys",
        )
        .unwrap();
        fs::write(
            target.join("Eden").join("user").join("prod.keys"),
            b"existing-keys",
        )
        .unwrap();

        assert!(migrate_legacy_binaries_dir_in(&legacy, &target));
        assert_eq!(
            fs::read(target.join("Eden").join("eden.exe")).unwrap(),
            b"old-exe"
        );
        // Existing files in target must NEVER be overwritten
        assert_eq!(
            fs::read(target.join("Eden").join("user").join("prod.keys")).unwrap(),
            b"existing-keys"
        );

        let _ = fs::remove_dir_all(&tmp);
    }
}
