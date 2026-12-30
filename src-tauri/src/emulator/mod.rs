pub mod downloader;
pub mod eden_room_server;
pub mod eden_rooms;
pub mod ingame_controller;
pub mod nsp_installer;
pub mod retroarch;
pub mod standalone;
pub mod standalone_controls;
pub mod standalone_graphics;
pub mod updater;
pub mod versions;

pub use downloader::*;
pub use ingame_controller::*;
pub use retroarch::*;
pub use standalone::*;
pub use standalone_controls::*;
pub use standalone_graphics::*;

use crate::platforms;
use crate::state::lock_state;
use crate::state::storage::{log_error, now_str, save_state};
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Emitter, Manager};

pub static SEAMLESS_RESTARTING: AtomicBool = AtomicBool::new(false);

/// Vuelve a mostrar la ventana principal tras un emulador standalone.
/// La ventana se oculta antes de lanzar: sin esta llamada en el camino de
/// error, un fallo de lanzamiento deja la UI invisible (el toast de error
/// se dispara dentro de una ventana oculta).
pub(crate) fn restore_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let is_kiosk = lock_state().settings.kiosk_mode;
        let _ = window.set_always_on_top(false);
        let _ = window.set_fullscreen(is_kiosk);
        if !is_kiosk {
            let _ = window.maximize();
        }
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn launch_game_runner(app: tauri::AppHandle, rom_path: String) -> Result<String, String> {
    if RUNNING.lock().unwrap().is_some() {
        log_error("Intento de lanzar juego cuando ya hay un emulador activo");
        return Err("Ya hay un juego en ejecución.".into());
    }

    if !Path::new(&rom_path).exists() {
        return Err(format!("ROM no encontrada: {}", rom_path));
    }
    // Solo se ejecuta lo que está en la biblioteca escaneada: el frontend
    // nunca debe poder pedir binarios arbitrarios.
    let saved_game = {
        let state = lock_state();
        state.games.iter().find(|g| g.rom_path == rom_path).cloned()
    };
    let saved_game = match saved_game {
        Some(g) => g,
        None => return Err("El juego no está en la biblioteca. Escanéalo primero.".into()),
    };

    // Native executables / console recompilations / manual exe games (core_name == "pc")
    // always run directly regardless of folder path or assigned console.
    let (core_name, profile_name, detected_platform) = if saved_game.core_name == "pc"
        || saved_game.manual_exe
    {
        let state = lock_state();
        (
            "pc".to_string(),
            state.settings.current_profile.clone(),
            saved_game.platform.clone(),
        )
    } else {
        let (plat_name, default_core) = if let Some(info) = platforms::detect_platform(&rom_path) {
            (info.platform.to_string(), info.core_name.to_string())
        } else if !saved_game.core_name.trim().is_empty() {
            (saved_game.platform.clone(), saved_game.core_name.clone())
        } else {
            return Err(format!("Plataforma no soportada: {}", rom_path));
        };

        let state = lock_state();
        let core = if default_core == "pc" {
            "pc".to_string()
        } else {
            state
                .settings
                .platform_cores
                .get(&plat_name)
                .cloned()
                .unwrap_or(default_core)
        };
        let prof = state.settings.current_profile.clone();
        (core, prof, plat_name)
    };

    // Mark as last played in active profile (persist to disk asynchronously after launch
    // so full library JSON serialization never delays spawning the emulator).
    {
        let mut state = lock_state();
        let timestamp = now_str();
        if let Some(game) = state.games.iter().find(|g| g.rom_path == rom_path) {
            let game_id = game.id.clone();
            if let Some(profile) = state
                .settings
                .profiles
                .iter_mut()
                .find(|p| p.name == profile_name)
            {
                profile.last_played.insert(game_id, timestamp);
            }
        }
    }

    let start_instant = std::time::Instant::now();
    let is_retroarch = !platforms::is_standalone_emulator(&core_name);

    // Pre-check emulator binary BEFORE emitting game-started or hiding the main window,
    // so a missing emulator never causes the window to flicker ("amago") and the UI
    // can offer a 1-click download modal immediately.
    if is_retroarch {
        if !get_retroarch_exe().exists() {
            return Err("EMULATOR_MISSING:retroarch".into());
        }
    } else {
        match core_name.as_str() {
            "rpcs3" if !get_rpcs3_exe().exists() => {
                return Err("EMULATOR_MISSING:rpcs3".into());
            }
            "azahar" if !get_azahar_exe().exists() => {
                return Err("EMULATOR_MISSING:azahar".into());
            }
            "eden" if !get_eden_exe().exists() => {
                return Err("EMULATOR_MISSING:eden".into());
            }
            _ => {}
        }
    }

    let (game_id, game_name, game_platform) = {
        let state = lock_state();
        let g = state.games.iter().find(|g| g.rom_path == rom_path);
        (
            g.map(|x| x.id.clone()).unwrap_or_default(),
            g.map(|x| x.display_name.clone().unwrap_or_else(|| x.name.clone()))
                .unwrap_or_default(),
            g.map(|x| x.platform.clone()).unwrap_or_default(),
        )
    };

    // Emit game-started BEFORE hiding the main window so WebView2 can flush
    // live social presence before entering background/hidden state.
    let _ = app.emit(
        "game-started",
        serde_json::json!({
            "game_id": &game_id,
            "title": &game_name,
            "platform": &game_platform,
        }),
    );

    // Hide main window before launching emulator (unless Remote Co-op WebRTC is streaming)
    if !crate::commands::remote_coop::is_remote_coop_active() {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.hide();
        }
    }

    if !is_retroarch {
        std::thread::spawn(|| {
            let state = lock_state();
            save_state(&state);
        });
        let status = match launch_standalone(&core_name, &rom_path) {
            Ok(s) => s,
            Err(e) => {
                let _ = app.emit("retroarch-exited", &rom_path);
                restore_main_window(&app);
                return Err(e);
            }
        };
        let elapsed_secs = start_instant.elapsed().as_secs();

        restore_main_window(&app);

        let _ = app.emit("retroarch-exited", &rom_path);

        let rom_path_bg = rom_path.clone();
        std::thread::spawn(move || {
            {
                let mut state = lock_state();
                let profile_name = state.settings.current_profile.clone();
                if let Some(game) = state.games.iter().find(|g| g.rom_path == rom_path_bg) {
                    let game_id = game.id.clone();
                    if let Some(profile) = state
                        .settings
                        .profiles
                        .iter_mut()
                        .find(|p| p.name == profile_name)
                    {
                        record_play_session_now(profile, game_id, elapsed_secs);
                    }
                }
                save_state(&state);
            }
            let _ = crate::commands::achievements::fetch_achievements_internal(rom_path_bg, true);
        });

        if status.success() {
            Ok("Game exited cleanly".into())
        } else {
            let err_msg = format!("Standalone emulator exited with status: {}", status);
            log_error(&err_msg);
            Err(err_msg)
        }
    } else {
        let p = Path::new(&rom_path);
        let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("game");
        let auto_state = crate::state::storage::get_data_dir()
            .join("ra_states")
            .join(format!("{}.state.auto", stem));

        let core_path = match ensure_core(&core_name) {
            Ok(p) => p,
            Err(e) => {
                let _ = app.emit("retroarch-exited", &rom_path);
                restore_main_window(&app);
                return Err(e);
            }
        };
        let (ra_exe, cfg_path) = match ensure_retroarch_for_platform(
            &profile_name,
            if game_platform.is_empty() {
                Some(detected_platform.as_str())
            } else {
                Some(game_platform.as_str())
            },
        ) {
            Ok(v) => v,
            Err(e) => {
                let _ = app.emit("retroarch-exited", &rom_path);
                restore_main_window(&app);
                return Err(e);
            }
        };
        let mut child = match Command::new(&ra_exe)
            .args([
                "-c",
                cfg_path.to_str().unwrap_or(""),
                "-L",
                core_path.to_str().unwrap_or(""),
                &rom_path,
                "--fullscreen",
            ])
            .spawn()
        {
            Ok(c) => c,
            Err(e) => {
                let _ = app.emit("retroarch-exited", &rom_path);
                restore_main_window(&app);
                return Err(e.to_string());
            }
        };

        let pid = child.id();

        {
            let mut r = RUNNING.lock().unwrap();
            *r = Some(RunningGame {
                port: 55355,
                rom_path: rom_path.clone(),
                pid,
                game_id: game_id.clone(),
                game_name: game_name.clone(),
            });
        }
        RETROARCH_PID.store(pid, Ordering::SeqCst);
        {
            let mut p = PAUSED.lock().unwrap();
            *p = false;
        }

        let stop_hotkeys = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        start_global_hotkey_listener(app.clone(), stop_hotkeys.clone());

        // Persist updated last_played in background now that RetroArch is already running
        std::thread::spawn(|| {
            let state = lock_state();
            save_state(&state);
        });

        let app_clone = app.clone();
        let rom_path_clone = rom_path.clone();
        let auto_state_clone = auto_state.clone();
        std::thread::spawn(move || {
            let _ = child.wait();
            stop_hotkeys.store(true, Ordering::Relaxed);
            RETROARCH_PID.store(0, Ordering::SeqCst);
            {
                let mut r = RUNNING.lock().unwrap();
                *r = None;
            }
            {
                let mut p = PAUSED.lock().unwrap();
                *p = false;
            }

            // Hide ingame overlay window if it was open
            if let Some(ingame_win) = app_clone.get_webview_window("ingame") {
                let _ = ingame_win.hide();
            }

            let is_seamless = SEAMLESS_RESTARTING.load(Ordering::SeqCst);

            // Remove staged .auto state if it existed so next launch starts from scratch
            // (skip during seamless controller restart so we don't race with the freshly staged state)
            if !is_seamless && auto_state_clone.exists() {
                let _ = std::fs::remove_file(&auto_state_clone);
            }

            let elapsed_secs = start_instant.elapsed().as_secs();

            // During a seamless controller restart, keep the main window hidden and skip
            // emitting retroarch-exited so the app/music doesn't pop up behind the relaunched game.
            if !is_seamless {
                // Show main window again immediately without waiting for any disk I/O or background tasks
                if let Some(window) = app_clone.get_webview_window("main") {
                    let is_kiosk = lock_state().settings.kiosk_mode;
                    let _ = window.set_always_on_top(false);
                    let _ = window.set_fullscreen(is_kiosk);
                    if !is_kiosk {
                        let _ = window.maximize();
                    }
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }

                // Notify frontend immediately that emulator exited
                let _ = app_clone.emit("retroarch-exited", &rom_path_clone);
            }

            // Persist playtime and refresh RetroAchievements in background thread (completely non-blocking)
            let rom_path_bg = rom_path_clone.clone();
            std::thread::spawn(move || {
                {
                    let mut state = lock_state();
                    let profile_name = state.settings.current_profile.clone();
                    if let Some(game) = state.games.iter().find(|g| g.rom_path == rom_path_bg) {
                        let game_id = game.id.clone();
                        if let Some(profile) = state
                            .settings
                            .profiles
                            .iter_mut()
                            .find(|p| p.name == profile_name)
                        {
                            record_play_session_now(profile, game_id, elapsed_secs);
                        }
                    }
                    save_state(&state);
                }

                let _ =
                    crate::commands::achievements::fetch_achievements_internal(rom_path_bg, true);
            });
        });

        Ok("Juego iniciado".into())
    }
}

const MIN_SESSION_SECS: u64 = 30;
const MAX_SESSION_RETENTION_SECS: u64 = 400 * 86_400;

pub(crate) fn record_play_session(
    profile: &mut crate::state::models::Profile,
    game_id: String,
    elapsed_secs: u64,
    now_secs: u64,
) {
    let current_time = profile.play_time_secs.entry(game_id.clone()).or_insert(0);
    *current_time += elapsed_secs;

    if elapsed_secs >= MIN_SESSION_SECS {
        let started_at = now_secs.saturating_sub(elapsed_secs);
        profile
            .play_sessions
            .push(crate::state::models::PlaySession {
                game_id,
                started_at,
                secs: elapsed_secs,
            });
    }

    let cutoff = now_secs.saturating_sub(MAX_SESSION_RETENTION_SECS);
    profile.play_sessions.retain(|s| s.started_at >= cutoff);
}

pub(crate) fn record_play_session_now(
    profile: &mut crate::state::models::Profile,
    game_id: String,
    elapsed_secs: u64,
) {
    let now_secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    record_play_session(profile, game_id, elapsed_secs, now_secs);
}

#[cfg(test)]
mod play_session_tests {
    use super::*;
    use crate::state::models::{PlaySession, Profile};
    use std::collections::{HashMap, HashSet};

    fn make_profile() -> Profile {
        Profile {
            name: "test".into(),
            favorites: HashSet::new(),
            last_played: HashMap::new(),
            play_time_secs: HashMap::new(),
            play_sessions: Vec::new(),
            theme: "default".into(),
            layout_style: "bento".into(),
            ra_username: None,
            ra_api_key: None,
            ra_token: None,
            cheevos_hardcore: false,
            steamgriddb_api_key: None,
            screenscraper_user: None,
            screenscraper_pass: None,
            screenscraper_dev_id: None,
            screenscraper_dev_pass: None,
        }
    }

    #[test]
    fn play_session_records_and_prunes() {
        let mut p = make_profile();
        let now = 2_000_000_000u64;

        // Seed an old session (> 400 days old) that should be pruned
        p.play_sessions.push(PlaySession {
            game_id: "old".into(),
            started_at: now - (401 * 86_400),
            secs: 600,
        });

        // Short session (< 30s) still adds to play_time_secs, but is not recorded in play_sessions
        record_play_session(&mut p, "g1".into(), 12, now);
        assert_eq!(p.play_time_secs.get("g1"), Some(&12));
        assert!(p.play_sessions.is_empty());

        // Real session (>= 30s) adds to both play_time_secs and play_sessions
        record_play_session(&mut p, "g1".into(), 1200, now);
        assert_eq!(p.play_time_secs.get("g1"), Some(&1212));
        assert_eq!(p.play_sessions.len(), 1);
        assert_eq!(p.play_sessions[0].started_at, now - 1200);
        assert_eq!(p.play_sessions[0].secs, 1200);
    }
}
