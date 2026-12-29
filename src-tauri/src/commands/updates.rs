use crate::emulator::updater;
use crate::emulator::versions::{self, EmulatorInfo, FOUR_DAYS_SECS};
use crate::state::lock_state;
use crate::state::storage::{
    copy_dir_all, get_binaries_dir, get_persistent_binaries_dir, save_state,
    set_custom_binaries_dir,
};
use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use tauri::Emitter;

#[derive(Serialize, Clone, Debug)]
pub struct EmulatorsDirInfo {
    pub path: String,
    pub is_custom: bool,
    pub default_path: String,
}

#[tauri::command]
pub fn get_emulators_dir() -> EmulatorsDirInfo {
    let is_custom = {
        let state = lock_state();
        state
            .settings
            .emulators_dir
            .as_deref()
            .map(str::trim)
            .is_some_and(|s| !s.is_empty())
    };
    EmulatorsDirInfo {
        path: get_binaries_dir().to_string_lossy().to_string(),
        is_custom,
        default_path: get_persistent_binaries_dir().to_string_lossy().to_string(),
    }
}

#[tauri::command]
pub async fn set_emulators_dir(
    path: Option<String>,
    migrate: Option<bool>,
) -> Result<EmulatorsDirInfo, String> {
    let cleaned = path.and_then(|s| {
        let t = s.trim().to_string();
        if t.is_empty() {
            None
        } else {
            Some(t)
        }
    });
    let should_migrate = migrate.unwrap_or(true);
    let prev_dir = get_binaries_dir();

    tauri::async_runtime::spawn_blocking(move || {
        let target_dir = match &cleaned {
            Some(p) => PathBuf::from(p),
            None => get_persistent_binaries_dir(),
        };
        fs::create_dir_all(&target_dir).map_err(|e| {
            format!(
                "No se pudo crear la carpeta '{}': {}",
                target_dir.display(),
                e
            )
        })?;

        if should_migrate && prev_dir != target_dir && prev_dir.is_dir() {
            let has_entries = fs::read_dir(&prev_dir)
                .map(|mut it| it.next().is_some())
                .unwrap_or(false);
            if has_entries {
                copy_dir_all(&prev_dir, &target_dir).map_err(|e| {
                    format!(
                        "Error copiando emuladores desde '{}' hacia '{}': {}",
                        prev_dir.display(),
                        target_dir.display(),
                        e
                    )
                })?;
            }
        }

        set_custom_binaries_dir(cleaned.as_deref());
        {
            let mut state = lock_state();
            state.settings.emulators_dir = cleaned.clone();
            save_state(&state);
        }

        Ok(EmulatorsDirInfo {
            path: get_binaries_dir().to_string_lossy().to_string(),
            is_custom: cleaned.is_some(),
            default_path: get_persistent_binaries_dir().to_string_lossy().to_string(),
        })
    })
    .await
    .map_err(|e| format!("Error interno al cambiar carpeta de emuladores: {}", e))?
}

#[tauri::command]
pub fn open_emulators_dir() -> Result<(), String> {
    let dir = get_binaries_dir();
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Command::new("explorer")
        .arg(&dir)
        .spawn()
        .map_err(|e| format!("Error al abrir carpeta de emuladores: {}", e))?;
    Ok(())
}

#[tauri::command]
pub fn get_emulator_versions() -> Vec<EmulatorInfo> {
    versions::detect_installed()
}

#[tauri::command]
pub fn check_emulator_updates(app: tauri::AppHandle) -> Result<Vec<EmulatorInfo>, String> {
    // Comando sync: corre en el pool de Tauri, el HTTP bloqueante no toca el runtime async.
    let infos = versions::check_all();
    {
        let mut state = lock_state();
        state.settings.last_emulator_check_secs = versions::now_secs();
        save_state(&state);
    }
    let news: Vec<&EmulatorInfo> = infos.iter().filter(|i| i.update_available).collect();
    if !news.is_empty() {
        let _ = app.emit("emulator-updates-available", &infos);
    }
    Ok(infos)
}

#[tauri::command]
pub fn update_emulator(app: tauri::AppHandle, id: String) -> Result<String, String> {
    match id.as_str() {
        "retroarch" => updater::update_retroarch(&app),
        "rpcs3" | "azahar" | "eden" | "sunshine" => updater::update_standalone(&app, &id),
        _ => Err(format!("Emulador no soportado: {}", id)),
    }
}

#[tauri::command]
pub fn update_all_cores(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    updater::update_all_cores(&app)
}

/// Auto-check cada 4 días. Llamado desde un hilo en segundo plano al iniciar.
/// Devuelve true si encontró actualizaciones (y ya emitió el evento).
pub fn maybe_auto_check_updates(app: &tauri::AppHandle) -> bool {
    let (enabled, due) = {
        let state = lock_state();
        let last = state.settings.last_emulator_check_secs;
        let enabled = state.settings.auto_update_check;
        (
            enabled,
            versions::now_secs().saturating_sub(last) >= FOUR_DAYS_SECS,
        )
    };
    if !enabled || !due {
        return false;
    }
    let infos = versions::check_all();
    {
        let mut state = lock_state();
        state.settings.last_emulator_check_secs = versions::now_secs();
        save_state(&state);
    }
    if infos.iter().any(|i| i.update_available) {
        let _ = app.emit("emulator-updates-available", &infos);
        true
    } else {
        false
    }
}
