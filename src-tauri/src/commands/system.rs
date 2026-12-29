use crate::emulator::{
    check_azahar as check_azahar_impl, check_eden as check_eden_impl,
    check_eden_keys as check_eden_keys_impl, check_retroarch as check_ra_impl,
    check_rpcs3 as check_rpcs3_impl, core_exists, eden_dlc_status as dlc_status_impl,
    import_eden_firmware_from as import_fw_impl, import_eden_keys_from as import_keys_impl,
    open_eden_firmware_folder_impl, open_eden_gui as open_eden_gui_impl,
    open_eden_keys_folder_impl, stage_eden_update_files as stage_eden_impl, EdenDlcStatus,
    EdenRequirements,
};
use crate::scanner::music::{open_music_folder_impl, scan_music_tracks_inner, MusicTrack};
use crate::scanner::roms::scan_and_fetch_cores_inner;
use crate::state::models::ScanResult;

#[tauri::command]
pub fn check_core(core_name: String) -> Result<bool, String> {
    Ok(core_exists(&core_name))
}

#[tauri::command]
pub fn check_retroarch() -> Result<bool, String> {
    check_ra_impl()
}

#[tauri::command]
pub fn check_rpcs3() -> Result<bool, String> {
    check_rpcs3_impl()
}

#[tauri::command]
pub fn check_azahar() -> Result<bool, String> {
    check_azahar_impl()
}

#[tauri::command]
pub fn check_eden() -> Result<bool, String> {
    check_eden_impl()
}

#[tauri::command]
pub fn eden_requirements() -> EdenRequirements {
    check_eden_keys_impl()
}

#[tauri::command]
pub fn open_eden_keys_folder() -> Result<(), String> {
    open_eden_keys_folder_impl()
}

#[tauri::command]
pub fn open_eden_firmware_folder() -> Result<(), String> {
    open_eden_firmware_folder_impl()
}

#[tauri::command]
pub fn import_eden_keys_from(src_dir: String) -> Result<EdenRequirements, String> {
    import_keys_impl(src_dir)
}

#[tauri::command]
pub fn import_eden_firmware_from(src_dir: String) -> Result<EdenRequirements, String> {
    import_fw_impl(src_dir)
}

#[tauri::command]
pub fn eden_dlc_status() -> EdenDlcStatus {
    dlc_status_impl()
}

#[tauri::command]
pub fn stage_eden_update_files(files: Vec<String>) -> Result<EdenDlcStatus, String> {
    stage_eden_impl(files)
}

#[tauri::command]
pub fn open_eden_gui() -> Result<String, String> {
    open_eden_gui_impl()
}

#[tauri::command]
pub async fn install_eden_nsp_files(
    app: tauri::AppHandle,
    files: Vec<String>,
) -> Result<crate::emulator::nsp_installer::NspInstallResult, String> {
    use tauri::Emitter;
    let exe = crate::emulator::standalone::get_eden_exe();
    if !exe.exists() {
        return Err("Eden no está instalado.".into());
    }
    let eden_base = exe
        .parent()
        .map(|p| p.to_path_buf())
        .ok_or_else(|| "No se pudo resolver la carpeta de Eden.".to_string())?;
    let data_dir = crate::state::storage::get_data_dir();

    tauri::async_runtime::spawn_blocking(move || {
        crate::emulator::nsp_installer::install_nsp_files_in(
            &files,
            &eden_base,
            &data_dir,
            |progress| {
                let _ = app.emit("eden-nsp-install-progress", &progress);
            },
        )
    })
    .await
    .map_err(|e| format!("Error interno al instalar NSP: {}", e))?
}

#[tauri::command]
pub fn list_eden_installed_nsp() -> Vec<crate::emulator::nsp_installer::InstalledNspRecord> {
    crate::emulator::nsp_installer::list_installed_nsp()
}

#[tauri::command]
pub fn uninstall_eden_nsp(
    record_id: String,
) -> Result<Vec<crate::emulator::nsp_installer::InstalledNspRecord>, String> {
    crate::emulator::nsp_installer::uninstall_nsp(&record_id)
}

#[tauri::command]
pub fn get_music_tracks() -> Vec<MusicTrack> {
    scan_music_tracks_inner()
}

#[tauri::command]
pub fn open_music_folder() -> Result<(), String> {
    open_music_folder_impl()
}

#[tauri::command]
pub async fn scan_and_fetch_cores(
    app: tauri::AppHandle,
    folders: Vec<String>,
) -> Result<ScanResult, String> {
    tauri::async_runtime::spawn_blocking(move || scan_and_fetch_cores_inner(app, folders))
        .await
        .map_err(|e| e.to_string())?
}

fn extract_query_param(request_line: &str, key: &str) -> Option<String> {
    // Request line example: "GET /auth/callback?code=abc123&state=xyz HTTP/1.1"
    let path = request_line.split_whitespace().nth(1)?;
    let query = path.split_once('?')?.1;
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == key {
                return Some(
                    urlencoding::decode(v)
                        .map(|s| s.into_owned())
                        .unwrap_or_else(|_| v.to_string()),
                );
            }
        }
    }
    None
}

#[tauri::command]
pub async fn oauth_listen_and_open(
    app: tauri::AppHandle,
    auth_url: String,
) -> Result<String, String> {
    if !auth_url.starts_with("https://") {
        return Err("URL de autenticación inválida".into());
    }

    tauri::async_runtime::spawn_blocking(move || {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::time::{Duration, Instant};
        use tauri::Manager;

        let listener = TcpListener::bind("127.0.0.1:43821")
            .map_err(|e| format!("No se pudo abrir el puerto local de autenticación: {}", e))?;
        listener
            .set_nonblocking(true)
            .map_err(|e| format!("Error configurando listener: {}", e))?;

        // Open system browser safely without shell metacharacter expansion
        #[cfg(target_os = "windows")]
        {
            std::process::Command::new("rundll32")
                .args(["url.dll,FileProtocolHandler", &auth_url])
                .spawn()
                .map_err(|e| format!("No se pudo abrir el navegador: {}", e))?;
        }
        #[cfg(not(target_os = "windows"))]
        {
            std::process::Command::new("xdg-open")
                .arg(&auth_url)
                .spawn()
                .map_err(|e| format!("No se pudo abrir el navegador: {}", e))?;
        }

        let deadline = Instant::now() + Duration::from_secs(120);
        loop {
            if Instant::now() > deadline {
                return Err("Tiempo agotado esperando inicio de sesión con Google.".into());
            }

            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                    let mut buf = [0u8; 4096];
                    let n = stream.read(&mut buf).unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let first_line = req.lines().next().unwrap_or("");

                    // Ignore favicon or unrelated requests
                    if !first_line.contains("/auth/callback") {
                        let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                        continue;
                    }

                    let code = extract_query_param(first_line, "code");
                    let err_desc = extract_query_param(first_line, "error_description")
                        .or_else(|| extract_query_param(first_line, "error"));

                    let (title, subtitle) = if code.is_some() {
                        ("¡Sesión iniciada en NewGame+!", "Ya podés cerrar esta pestaña y volver a la app.")
                    } else {
                        ("No se pudo iniciar sesión", "Cerrá esta pestaña e intentá de nuevo en NewGame+.")
                    };

                    let html = format!(
                        "<!doctype html><html lang=\"es\"><head><meta charset=\"utf-8\"/><title>NewGame+</title>\
                        <style>body{{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0a0e1a;color:#f8fafc;font-family:system-ui,sans-serif;}}\
                        .card{{background:#111827;border:1px solid rgba(16,185,129,0.4);border-radius:14px;padding:28px 36px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,0.6);}}\
                        h1{{font-size:20px;margin:0 0 8px;color:#34d399;}}p{{font-size:14px;color:#94a3b8;margin:0;}}</style></head>\
                        <body><div class=\"card\"><h1>{}</h1><p>{}</p></div><script>setTimeout(()=>window.close(),1500);</script></body></html>",
                        title, subtitle
                    );

                    let response = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        html.len(),
                        html
                    );
                    let _ = stream.write_all(response.as_bytes());
                    let _ = stream.flush();

                    if let Some(window) = app.get_webview_window("main") {
                        let _ = window.unminimize();
                        let _ = window.set_focus();
                    }

                    if let Some(c) = code {
                        return Ok(c);
                    }
                    return Err(err_desc.unwrap_or_else(|| "Autenticación cancelada.".into()));
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(120));
                }
                Err(e) => return Err(format!("Error recibiendo callback OAuth: {}", e)),
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn check_bios_for_rom(rom_path: String) -> crate::emulator::BiosCheckResult {
    crate::emulator::check_bios_for_rom_impl(&rom_path)
}

#[tauri::command]
pub fn add_bios_folder_and_recheck(
    folder: String,
    rom_path: String,
) -> Result<crate::emulator::BiosCheckResult, String> {
    let p = std::path::Path::new(&folder);
    if !p.is_dir() {
        return Err("Selecciona una carpeta válida.".into());
    }
    {
        let mut state = crate::state::lock_state();
        if !state
            .settings
            .bios_folders
            .iter()
            .any(|f| f.eq_ignore_ascii_case(&folder))
        {
            state.settings.bios_folders.push(folder);
        }
        crate::state::storage::save_state(&state);
    }
    Ok(crate::emulator::check_bios_for_rom_impl(&rom_path))
}

#[tauri::command]
pub fn open_bios_folder(bios_dir: String) -> Result<(), String> {
    let dir = std::path::PathBuf::from(&bios_dir);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Error abriendo carpeta de BIOS: {}", e))?;
    }
    Ok(())
}
