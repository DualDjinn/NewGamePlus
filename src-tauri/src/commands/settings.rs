use crate::state::lock_state;
use crate::state::models::{AppSettings, AppState, CustomPlatform, GraphicsSettings};
use crate::state::storage::{get_data_dir, get_logs_dir, save_state};
use std::collections::HashMap;
use std::fs;
use std::path::Path;

#[tauri::command]
pub fn get_settings() -> Result<AppSettings, String> {
    let state = lock_state();
    Ok(state.settings.clone())
}

#[tauri::command]
pub fn save_settings(folders: Vec<String>, kiosk_mode: Option<bool>) -> Result<(), String> {
    let mut state = lock_state();
    state.settings.folders = folders;
    if let Some(km) = kiosk_mode {
        state.settings.kiosk_mode = km;
    }
    save_state(&state);
    Ok(())
}

#[tauri::command]
pub fn save_platform_cores(cores: HashMap<String, String>) -> Result<(), String> {
    let mut state = lock_state();
    state.settings.platform_cores = cores;
    save_state(&state);
    Ok(())
}

#[tauri::command]
pub fn save_bios_folder(folder: Option<String>) -> Result<(), String> {
    let mut state = lock_state();
    let opt = folder
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if let Some(ref f) = opt {
        if !state.settings.bios_folders.contains(f) {
            state.settings.bios_folders.push(f.clone());
        }
    }
    state.settings.bios_folder = opt;
    save_state(&state);
    Ok(())
}

#[tauri::command]
pub fn save_bios_folders(folders: Vec<String>) -> Result<(), String> {
    let mut state = lock_state();
    let cleaned: Vec<String> = folders
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    state.settings.bios_folder = cleaned.first().cloned();
    state.settings.bios_folders = cleaned;
    save_state(&state);
    Ok(())
}

#[tauri::command]
pub fn get_bios_folders() -> Result<Vec<String>, String> {
    let state = lock_state();
    if state.settings.bios_folders.is_empty() {
        if let Some(ref legacy) = state.settings.bios_folder {
            return Ok(vec![legacy.clone()]);
        }
    }
    Ok(state.settings.bios_folders.clone())
}

#[tauri::command]
pub fn get_bios_folder() -> Result<Option<String>, String> {
    let state = lock_state();
    Ok(state.settings.bios_folder.clone())
}

#[tauri::command]
pub fn set_kiosk_mode(enabled: bool) -> Result<(), String> {
    let mut state = lock_state();
    state.settings.kiosk_mode = enabled;
    save_state(&state);
    Ok(())
}

#[tauri::command]
pub fn set_auto_update_check(enabled: bool) -> Result<(), String> {
    let mut state = lock_state();
    state.settings.auto_update_check = enabled;
    save_state(&state);
    Ok(())
}

#[tauri::command]
pub fn set_theme(theme: String) -> Result<(), String> {
    let mut state = lock_state();
    let current_profile = state.settings.current_profile.clone();
    if let Some(p) = state
        .settings
        .profiles
        .iter_mut()
        .find(|p| p.name == current_profile)
    {
        p.theme = theme.clone();
    }
    state.settings.theme = theme;
    save_state(&state);
    Ok(())
}

#[tauri::command]
pub fn set_layout_style(style: String) -> Result<(), String> {
    let mut state = lock_state();
    let current_profile = state.settings.current_profile.clone();
    if let Some(p) = state
        .settings
        .profiles
        .iter_mut()
        .find(|p| p.name == current_profile)
    {
        p.layout_style = style.clone();
    }
    state.settings.layout_style = style;
    save_state(&state);
    Ok(())
}

#[tauri::command]
pub fn get_graphics_settings() -> Result<GraphicsSettings, String> {
    let state = lock_state();
    Ok(state.settings.graphics.clone())
}

#[tauri::command]
pub fn save_graphics_settings(graphics: GraphicsSettings) -> Result<(), String> {
    let mut state = lock_state();
    state.settings.graphics = graphics;
    save_state(&state);
    Ok(())
}

#[tauri::command]
pub fn get_standalone_graphics() -> Result<crate::emulator::StandaloneGraphicsSettings, String> {
    Ok(crate::emulator::get_standalone_graphics())
}

#[tauri::command]
pub fn save_standalone_graphics(
    settings: crate::emulator::StandaloneGraphicsSettings,
) -> Result<(), String> {
    crate::emulator::save_standalone_graphics(&settings)
}

#[tauri::command]
pub fn get_audio_output_devices() -> Result<Vec<String>, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let output = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-PnpDevice -Class AudioEndpoint -Status OK | Where-Object InstanceId -like '*0.0.0.*' | Select-Object -ExpandProperty FriendlyName",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Error querying audio devices: {}", e))?;

        let text = String::from_utf8_lossy(&output.stdout);
        let mut devices: Vec<String> = text
            .lines()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .collect();
        devices.sort();
        devices.dedup();
        Ok(devices)
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(Vec::new())
    }
}

#[tauri::command]
pub fn export_library() -> Result<String, String> {
    let state = lock_state();
    serde_json::to_string_pretty(&*state).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_library(json: String) -> Result<(), String> {
    let imported: AppState =
        serde_json::from_str(&json).map_err(|e| format!("Invalid JSON: {}", e))?;
    let mut state = lock_state();
    for g in &imported.games {
        if !state
            .games
            .iter()
            .any(|existing| existing.rom_path == g.rom_path)
        {
            state.games.push(g.clone());
        }
    }
    state.favorites.extend(imported.favorites);
    save_state(&state);
    Ok(())
}

#[tauri::command]
pub fn get_error_logs() -> Result<String, String> {
    let path = get_logs_dir().join("errors.log");
    if path.exists() {
        fs::read_to_string(&path).map_err(|e| e.to_string())
    } else {
        Ok(String::new())
    }
}

#[tauri::command]
pub fn save_music_volume(volume: f32) -> Result<(), String> {
    let mut state = lock_state();
    state.settings.music_volume = volume.clamp(0.0, 1.0);
    save_state(&state);
    Ok(())
}

#[tauri::command]
pub fn get_music_volume() -> Result<f32, String> {
    let state = lock_state();
    Ok(state.settings.music_volume)
}

#[tauri::command]
pub fn save_music_folders(folders: Vec<String>) -> Result<(), String> {
    let mut state = lock_state();
    let cleaned: Vec<String> = folders
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    state.settings.music_folders = cleaned;
    save_state(&state);
    Ok(())
}

#[tauri::command]
pub fn get_music_folders() -> Result<Vec<String>, String> {
    let state = lock_state();
    Ok(state.settings.music_folders.clone())
}

#[tauri::command]
pub fn save_video_folders(folders: Vec<String>) -> Result<(), String> {
    let mut state = lock_state();
    let cleaned: Vec<String> = folders
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    state.settings.video_folders = cleaned;
    save_state(&state);
    Ok(())
}

#[tauri::command]
pub fn get_video_folders() -> Result<Vec<String>, String> {
    let state = lock_state();
    Ok(state.settings.video_folders.clone())
}

fn sanitize_platform_id(raw: &str) -> String {
    raw.trim()
        .to_uppercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect::<String>()
        .trim_matches('_')
        .to_string()
}

#[tauri::command]
pub fn set_platform_logo(platform: String, image_path: String) -> Result<String, String> {
    let id = sanitize_platform_id(&platform);
    if id.is_empty() {
        return Err("ID de consola inválido".into());
    }
    let src = Path::new(&image_path);
    if !src.exists() || !src.is_file() {
        return Err("La imagen seleccionada no existe".into());
    }
    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png")
        .to_lowercase();
    if !["png", "jpg", "jpeg", "webp", "svg", "gif"].contains(&ext.as_str()) {
        return Err("Formato de imagen no soportado (usá PNG, JPG, WEBP o SVG)".into());
    }

    let logos_dir = get_data_dir().join("console_logos");
    fs::create_dir_all(&logos_dir)
        .map_err(|e| format!("No se pudo crear la carpeta de logos: {}", e))?;

    let dest = logos_dir.join(format!("{}.{}", id, ext));
    fs::copy(src, &dest).map_err(|e| format!("No se pudo copiar el logo: {}", e))?;

    let dest_str = dest.to_string_lossy().to_string();
    let mut state = lock_state();
    if let Some(old_path) = state.settings.custom_platform_logos.get(&id) {
        if old_path != &dest_str {
            let _ = fs::remove_file(old_path);
        }
    }
    state
        .settings
        .custom_platform_logos
        .insert(id, dest_str.clone());
    save_state(&state);
    Ok(dest_str)
}

#[tauri::command]
pub fn clear_platform_logo(platform: String) -> Result<(), String> {
    let id = sanitize_platform_id(&platform);
    if id.is_empty() {
        return Ok(());
    }
    let mut state = lock_state();
    if let Some(old_path) = state.settings.custom_platform_logos.remove(&id) {
        let _ = fs::remove_file(old_path);
    }
    save_state(&state);
    Ok(())
}

#[tauri::command]
pub fn upsert_custom_platform(mut platform: CustomPlatform) -> Result<Vec<CustomPlatform>, String> {
    let id = sanitize_platform_id(if platform.id.trim().is_empty() {
        &platform.name
    } else {
        &platform.id
    });
    if id.is_empty() {
        return Err("El nombre o ID de la consola no puede estar vacío".into());
    }
    let name = platform.name.trim().to_string();
    if name.is_empty() {
        return Err("El nombre de la consola no puede estar vacío".into());
    }

    platform.id = id.clone();
    platform.name = name;
    platform.company = platform
        .company
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    platform.color = platform
        .color
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    platform.core_name = platform
        .core_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    platform.extensions = platform
        .extensions
        .into_iter()
        .map(|e| e.trim().trim_start_matches('.').to_lowercase())
        .filter(|e| !e.is_empty())
        .collect();
    platform.extensions.sort();
    platform.extensions.dedup();

    let mut state = lock_state();
    if let Some(existing) = state
        .settings
        .custom_platforms
        .iter_mut()
        .find(|p| p.id == id)
    {
        *existing = platform;
    } else {
        state.settings.custom_platforms.push(platform);
    }
    let list = state.settings.custom_platforms.clone();
    save_state(&state);
    Ok(list)
}

#[tauri::command]
pub fn delete_custom_platform(id: String) -> Result<Vec<CustomPlatform>, String> {
    let norm = sanitize_platform_id(&id);
    let mut state = lock_state();
    state.settings.custom_platforms.retain(|p| p.id != norm);
    if let Some(old_logo) = state.settings.custom_platform_logos.remove(&norm) {
        let _ = fs::remove_file(old_logo);
    }
    let list = state.settings.custom_platforms.clone();
    save_state(&state);
    Ok(list)
}
