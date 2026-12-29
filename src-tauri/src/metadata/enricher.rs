use crate::metadata::{curated, game_info, libretro, screenscraper};
use crate::state::lock_state;
use crate::state::models::Game;
use crate::state::storage::save_state;
use rusqlite::Connection;
use serde::Serialize;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::Emitter;

pub static METADATA_BACKFILL_RUNNING: AtomicBool = AtomicBool::new(false);

#[derive(Serialize, Clone, Debug)]
pub struct MetadataBackfillProgress {
    pub current: usize,
    pub total: usize,
    pub game_name: String,
    pub updated: usize,
}

#[derive(Serialize, Clone, Debug)]
pub struct BackfillMetadataResult {
    pub checked: usize,
    pub updated: usize,
    pub remaining: usize,
}

pub fn game_needs_metadata(g: &Game) -> bool {
    g.release_year.is_none() || g.genre.is_none() || g.developer.is_none()
}

pub fn best_lookup_title(g: &Game) -> String {
    let raw = g
        .display_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| g.name.trim());
    game_info::clean_search_title(raw)
}

fn is_valid_year_for_platform(year: i32, platform: &str) -> bool {
    if !(1970..=2035).contains(&year) {
        return false;
    }
    if let Some((min_y, max_y)) = libretro::platform_year_bounds(platform) {
        // Allow small tolerance (+/- 2 years) for regional releases or ports
        year >= min_y - 2 && year <= max_y + 2
    } else {
        true
    }
}

fn apply_if_missing(
    game: &mut Game,
    year: Option<i32>,
    genre: Option<String>,
    developer: Option<String>,
    publisher: Option<String>,
    players: Option<String>,
) -> bool {
    let mut changed = false;

    if game.release_year.is_none() {
        if let Some(y) = year.filter(|&y| is_valid_year_for_platform(y, &game.platform)) {
            game.release_year = Some(y);
            changed = true;
        }
    }
    if game.genre.is_none() {
        if let Some(g) = genre
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
        {
            game.genre = Some(g);
            changed = true;
        }
    }
    if game.developer.is_none() {
        if let Some(d) = developer
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
        {
            game.developer = Some(d);
            changed = true;
        }
    }
    if game.publisher.is_none() {
        if let Some(p) = publisher
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
        {
            game.publisher = Some(p);
            changed = true;
        }
    }
    if game.players.is_none() {
        if let Some(pl) = players
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
        {
            game.players = Some(pl);
            changed = true;
        }
    }

    changed
}

/// Enriquece únicamente los campos faltantes (`None`) de un juego siguiendo la cascada:
/// 1. Offline: catálogo curado + libretrodb (con normalización mejorada)
/// 2. Online: ScreenScraper (si hay credenciales configuradas)
/// 3. Online gratuito: Steam Store + Wikipedia Infobox
pub fn enrich_missing_metadata(
    game: &mut Game,
    meta_conn: Option<&Connection>,
    ss_creds: Option<(&str, &str, Option<&str>, Option<&str>)>,
    allow_online: bool,
) -> bool {
    if !game_needs_metadata(game) {
        return false;
    }

    let title = best_lookup_title(game);
    if title.len() < 2 {
        return false;
    }

    let mut changed = false;

    // 1. Offline: Catálogo curado primero (cero latencia)
    if let Some(cur) = curated::find_curated_catalog_metadata(&title, &game.platform)
        .or_else(|| curated::find_curated_catalog_metadata(&game.name, &game.platform))
    {
        if apply_if_missing(
            game,
            cur.release_year,
            cur.genre,
            cur.developer,
            cur.publisher,
            None,
        ) {
            changed = true;
        }
    }

    // 1b. Offline: libretrodb (evitando falsos positivos en plataformas modernas no indexadas)
    let is_modern_unindexed = matches!(
        game.platform.to_uppercase().as_str(),
        "SWITCH" | "SWITCH2" | "PS4" | "PC"
    );
    if game_needs_metadata(game) && !is_modern_unindexed {
        if let Some(conn) = meta_conn {
            let rom_path = Path::new(&game.rom_path);
            if let Some(db_meta) =
                libretro::query_game_metadata_comprehensive(conn, &title, &game.platform, rom_path)
            {
                if apply_if_missing(
                    game,
                    db_meta.release_year,
                    db_meta.genre,
                    db_meta.developer,
                    db_meta.publisher,
                    None,
                ) {
                    changed = true;
                }
            }
        }
    }

    if !allow_online || !game_needs_metadata(game) {
        return changed;
    }

    // 2. Online: ScreenScraper (aprovecha credenciales del perfil si existen)
    if let Some((dev_id, dev_pass, user, pass)) = ss_creds {
        if let Some(ss_meta) = screenscraper::fetch_game_metadata_from_screenscraper(
            dev_id,
            dev_pass,
            user,
            pass,
            Path::new(&game.rom_path),
            &game.platform,
            &title,
        ) {
            if apply_if_missing(
                game,
                ss_meta.release_year,
                ss_meta.genre,
                ss_meta.developer,
                ss_meta.publisher,
                ss_meta.players,
            ) {
                changed = true;
            }
        }
    }

    if !game_needs_metadata(game) {
        return changed;
    }

    // 3. Online gratuito: Steam Store + Wikipedia Infobox
    if let Some(online_meta) = game_info::fetch_online_basic_metadata(&title, &game.platform) {
        if apply_if_missing(
            game,
            online_meta.release_year,
            online_meta.genre,
            online_meta.developer,
            online_meta.publisher,
            online_meta.players,
        ) {
            changed = true;
        }
    }

    changed
}

/// Dispara enriquecimiento en segundo plano para una lista puntual de IDs (ej. juego manual recién agregado o ROMs nuevos).
pub fn spawn_background_enrichment(app: tauri::AppHandle, game_ids: Vec<String>) {
    if game_ids.is_empty() {
        return;
    }
    std::thread::spawn(move || {
        // Evitar colisión si el usuario lanzó un backfill manual al mismo tiempo
        if METADATA_BACKFILL_RUNNING
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }

        let ss_creds = crate::commands::screenscraper::get_active_credentials().ok();
        let meta_conn = libretro::get_metadata_connection();
        let mut any_updated = false;

        for gid in game_ids {
            let candidate = {
                let state = lock_state();
                state
                    .games
                    .iter()
                    .find(|g| g.id == gid && game_needs_metadata(g))
                    .cloned()
            };
            let Some(mut game) = candidate else {
                continue;
            };

            let creds_ref = ss_creds
                .as_ref()
                .map(|(di, dp, u, p)| (di.as_str(), dp.as_str(), u.as_deref(), p.as_deref()));

            if enrich_missing_metadata(&mut game, meta_conn.as_ref(), creds_ref, true) {
                let mut state = lock_state();
                if let Some(slot) = state.games.iter_mut().find(|g| g.id == gid) {
                    apply_if_missing(
                        slot,
                        game.release_year,
                        game.genre.clone(),
                        game.developer.clone(),
                        game.publisher.clone(),
                        game.players.clone(),
                    );
                }
                save_state(&state);
                any_updated = true;
            }
            std::thread::sleep(Duration::from_millis(250));
        }

        METADATA_BACKFILL_RUNNING.store(false, Ordering::SeqCst);
        if any_updated {
            let _ = app.emit("covers-updated", ());
        }
    });
}

/// Ejecuta el backfill manual de metadatos faltantes en toda la biblioteca con eventos de progreso.
pub fn run_backfill_missing_metadata(
    app: tauri::AppHandle,
) -> Result<BackfillMetadataResult, String> {
    if METADATA_BACKFILL_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("Ya hay un proceso de completado de metadatos en ejecución.".into());
    }

    let targets: Vec<Game> = {
        let state = lock_state();
        state
            .games
            .iter()
            .filter(|g| game_needs_metadata(g))
            .cloned()
            .collect()
    };

    let total = targets.len();
    if total == 0 {
        METADATA_BACKFILL_RUNNING.store(false, Ordering::SeqCst);
        return Ok(BackfillMetadataResult {
            checked: 0,
            updated: 0,
            remaining: 0,
        });
    }

    let ss_creds = crate::commands::screenscraper::get_active_credentials().ok();
    let meta_conn = libretro::get_metadata_connection();
    let mut updated_count = 0usize;
    let mut remaining_count = 0usize;

    for (idx, mut game) in targets.into_iter().enumerate() {
        let label = best_lookup_title(&game);
        let _ = app.emit(
            "metadata-backfill-progress",
            MetadataBackfillProgress {
                current: idx + 1,
                total,
                game_name: label,
                updated: updated_count,
            },
        );

        let creds_ref = ss_creds
            .as_ref()
            .map(|(di, dp, u, p)| (di.as_str(), dp.as_str(), u.as_deref(), p.as_deref()));

        let did_change = enrich_missing_metadata(&mut game, meta_conn.as_ref(), creds_ref, true);
        if did_change {
            let mut state = lock_state();
            if let Some(slot) = state.games.iter_mut().find(|g| g.id == game.id) {
                apply_if_missing(
                    slot,
                    game.release_year,
                    game.genre.clone(),
                    game.developer.clone(),
                    game.publisher.clone(),
                    game.players.clone(),
                );
            }
            save_state(&state);
            updated_count += 1;
        }
        if game_needs_metadata(&game) {
            remaining_count += 1;
        }

        // Rate-limit suave entre llamadas online
        std::thread::sleep(Duration::from_millis(220));
    }

    METADATA_BACKFILL_RUNNING.store(false, Ordering::SeqCst);
    if updated_count > 0 {
        let _ = app.emit("covers-updated", ());
    }

    Ok(BackfillMetadataResult {
        checked: total,
        updated: updated_count,
        remaining: remaining_count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_game(name: &str, platform: &str) -> Game {
        Game {
            id: "test-1".into(),
            name: name.into(),
            platform: platform.into(),
            rom_path: format!("/roms/{}.rom", name),
            core_name: "test".into(),
            cover_path: None,
            favorite: false,
            last_played: None,
            genre: None,
            display_name: None,
            play_time_secs: None,
            hero_path: None,
            logo_path: None,
            custom_title: None,
            developer: None,
            publisher: None,
            release_year: None,
            region: None,
            rom_mtime: None,
            added_at: None,
            manual_exe: false,
            players: None,
        }
    }

    #[test]
    fn enriches_curated_nes_and_pc_without_overwriting_existing_fields() {
        let mut g = sample_game("Duck Tales (USA)", "NES");
        g.developer = Some("Custom Dev".into());

        let changed = enrich_missing_metadata(&mut g, None, None, false);
        assert!(changed);
        assert_eq!(g.release_year, Some(1989));
        assert_eq!(g.genre.as_deref(), Some("Platform"));
        // Must NOT overwrite existing developer
        assert_eq!(g.developer.as_deref(), Some("Custom Dev"));
        assert_eq!(g.publisher.as_deref(), Some("Capcom"));

        let mut lol = sample_game("League of Legends", "PC");
        assert!(enrich_missing_metadata(&mut lol, None, None, false));
        assert_eq!(lol.release_year, Some(2009));
        assert_eq!(lol.developer.as_deref(), Some("Riot Games"));
    }

    #[test]
    fn validates_platform_year_bounds() {
        let mut sms = sample_game("Wonder Boy III - The Dragon's Trap (USA, Europe)", "SMS");
        // Reject out-of-bounds remaster year (2017) for Master System
        assert!(!apply_if_missing(
            &mut sms,
            Some(2017),
            None,
            None,
            None,
            None
        ));
        assert_eq!(sms.release_year, None);
        // Accept valid 1989 year
        assert!(apply_if_missing(
            &mut sms,
            Some(1989),
            None,
            None,
            None,
            None
        ));
        assert_eq!(sms.release_year, Some(1989));
    }
}
