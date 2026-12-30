use crate::emulator::downloader::{download_file, download_file_with_progress};
use crate::emulator::versions::{
    fetch_latest_azahar, fetch_latest_eden, fetch_latest_retroarch, fetch_latest_rpcs3,
    fetch_latest_sunshine, load_manifest, now_secs, save_manifest, LatestRelease,
};
use crate::emulator::RETROARCH_PID;
use crate::state::lock_state;
use crate::state::storage::get_binaries_dir;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::Emitter;

// ponytail: un solo flag global; sin colas ni workers. Un update por vez.
static UPDATE_IN_PROGRESS: AtomicBool = AtomicBool::new(false);

#[derive(serde::Serialize, Clone, Debug)]
pub struct UpdateProgressEvent {
    pub id: String,
    pub stage: String,
    pub message: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: Option<f32>,
}

fn emit_status(app: &tauri::AppHandle, msg: &str) {
    let _ = app.emit("setup-status", msg);
}

fn emit_progress(
    app: &tauri::AppHandle,
    id: &str,
    stage: &str,
    message: &str,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    percent: Option<f32>,
) {
    let _ = app.emit(
        "emulator-update-progress",
        UpdateProgressEvent {
            id: id.to_string(),
            stage: stage.to_string(),
            message: message.to_string(),
            downloaded_bytes,
            total_bytes,
            percent,
        },
    );
}

fn guard_idle() -> Result<(), String> {
    if UPDATE_IN_PROGRESS.load(Ordering::SeqCst) {
        return Err("Ya hay una actualización en curso".into());
    }
    if RETROARCH_PID.load(Ordering::SeqCst) != 0 {
        return Err("Hay un juego en curso. Ciérralo antes de actualizar.".into());
    }
    Ok(())
}

fn take_guard() -> Result<UpdateGuard, String> {
    guard_idle()?;
    if UPDATE_IN_PROGRESS.swap(true, Ordering::SeqCst) {
        return Err("Ya hay una actualización en curso".into());
    }
    Ok(UpdateGuard)
}

struct UpdateGuard;
impl Drop for UpdateGuard {
    fn drop(&mut self) {
        UPDATE_IN_PROGRESS.store(false, Ordering::SeqCst);
    }
}

fn record_installed(id: &str, version: &str) {
    let mut m = load_manifest();
    m.installed.insert(id.into(), version.into());
    m.latest.insert(id.into(), version.into());
    m.last_check_secs = now_secs();
    save_manifest(&m);
}

/// Une `dest` + entrada de zip de forma segura: rechaza rutas absolutas
/// (C:\, \\, /), normaliza `.`/`..` léxicamente y exige que el resultado
/// quede dentro de `dest`. Devuelve None si la entrada es maliciosa.
pub fn safe_zip_join(dest: &Path, name: &str) -> Option<PathBuf> {
    use std::path::Component;
    let name = name.replace('\\', "/");
    let mut out = dest.to_path_buf();
    for comp in Path::new(&name).components() {
        match comp {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            // .. que escape, raíces, prefijos UNC/disco: todo fuera.
            _ => return None,
        }
    }
    // Defensa en profundidad: el resultado debe colgar de dest.
    if out == *dest || !out.starts_with(dest) {
        return None;
    }
    Some(out)
}

fn extract_zip_all(zip_path: &Path, dest: &Path) -> Result<(), String> {
    let file = fs::File::open(zip_path).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("Zip inválido: {}", e))?;
    let mut wrote_any = false;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().to_string();
        // Symlinks dentro del zip: se omiten (no seguir enlaces al extraer).
        if entry.is_symlink() {
            continue;
        }
        let out = match safe_zip_join(dest, &name) {
            Some(p) => p,
            None => continue,
        };
        if entry.is_dir() {
            fs::create_dir_all(&out).map_err(|e| e.to_string())?;
        } else {
            if let Some(p) = out.parent() {
                fs::create_dir_all(p).map_err(|e| e.to_string())?;
            }
            let mut f = fs::File::create(&out).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut f).map_err(|e| e.to_string())?;
            wrote_any = true;
        }
    }
    if !wrote_any {
        return Err("El paquete no contenía archivos válidos".into());
    }
    Ok(())
}

fn extract_7z(archive: &Path, dest: &Path) -> Result<(), String> {
    fs::create_dir_all(dest).map_err(|e| e.to_string())?;
    if let Some(seven) = crate::scanner::iso::find_7z_binary() {
        let mut cmd = Command::new(&seven);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let status = cmd
            .arg("x")
            .arg(archive)
            .arg(format!("-o{}", dest.to_string_lossy()))
            .arg("-y")
            .status();
        if let Ok(st) = status {
            if st.success() {
                return Ok(());
            }
        }
    }

    // Native pure-Rust .7z decompression (LZMA/LZMA2/BCJ/BCJ2) — zero external dependencies
    sevenz_rust2::decompress_file(archive, dest)
        .map_err(|e| format!("Error extrayendo archivo .7z: {}", e))
}

/// Si el archivo extraído trae una única subcarpeta raíz con el exe, devuelve esa carpeta.
fn resolve_root(extract_dir: &Path, exe_names: &[&str]) -> PathBuf {
    if let Ok(entries) = fs::read_dir(extract_dir) {
        let dirs: Vec<PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.is_dir())
            .collect();
        if dirs.len() == 1 {
            for exe in exe_names {
                if dirs[0].join(exe).exists() {
                    return dirs[0].clone();
                }
            }
        }
    }
    extract_dir.to_path_buf()
}

/// Mueve rutas preservadas (saves/config) del backup al dir ya activado.
/// Se llama DESPUÉS del swap: si el swap falla, nada se movió y el backup
/// sigue intacto (antes se movía antes y un fallo dejaba saves huérfanos).
fn preserve_paths(bak: &Path, target: &Path, names: &[&str]) {
    for name in names {
        let src = bak.join(name);
        if src.exists() {
            let dst = target.join(name);
            if dst.exists() {
                let _ = fs::remove_dir_all(&dst);
                let _ = fs::remove_file(&dst);
            }
            if let Some(p) = dst.parent() {
                let _ = fs::create_dir_all(p);
            }
            let _ = fs::rename(&src, &dst);
        }
    }
}

/// Fusiona BIOS del usuario desde el backup al system/ ya activado:
/// copia lo que falta sin pisar archivos nuevos.
fn merge_system_dir(bak_system: &Path, target_system: &Path) {
    if !bak_system.exists() {
        return;
    }
    let _ = fs::create_dir_all(target_system);
    if let Ok(entries) = fs::read_dir(bak_system) {
        for entry in entries.flatten() {
            let src = entry.path();
            if let Some(fname) = src.file_name() {
                let dst = target_system.join(fname);
                if !dst.exists() {
                    if src.is_dir() {
                        let _ = crate::state::storage::copy_dir_all(&src, &dst);
                    } else {
                        let _ = fs::copy(&src, &dst);
                    }
                }
            }
        }
    }
}

/// Activa `fresh` como `target`: target→.bak, fresh→target.
/// Devuelve el .bak para preservar desde él y borrarlo al final.
/// Si algo falla, restaura y NO se movió nada del backup.
fn stage_swap(target: &Path, fresh: &Path) -> Result<PathBuf, String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("No se pudo crear carpeta destino: {}", e))?;
    }
    let bak = target.with_extension("bak");
    if bak.exists() {
        let _ = fs::remove_dir_all(&bak);
        let _ = fs::remove_file(&bak);
    }
    if target.exists() {
        fs::rename(target, &bak).map_err(|e| format!("Backup falló: {}", e))?;
    }
    if fs::rename(fresh, target).is_err() {
        // Cross-drive move (e.g. C:\Temp -> F:\NewGame+\binaries): fall back to recursive copy
        if let Err(e) = crate::state::storage::copy_dir_all(fresh, target) {
            let _ = fs::remove_dir_all(target);
            if bak.exists() {
                let _ = fs::rename(&bak, target);
            }
            return Err(format!("Activación falló (se restauró backup): {}", e));
        }
    }
    Ok(bak)
}

fn temp_workdir(prefix: &str) -> Result<PathBuf, String> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static CTR: AtomicU64 = AtomicU64::new(0);
    // pid + timestamp + contador: evita colisiones y adivinación trivial.
    let dir = std::env::temp_dir().join(format!(
        "ngplus_{}_{}_{}_{}",
        prefix,
        std::process::id(),
        now_secs(),
        CTR.fetch_add(1, Ordering::SeqCst)
    ));
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

pub fn update_retroarch(app: &tauri::AppHandle) -> Result<String, String> {
    let _g = take_guard()?;
    emit_progress(
        app,
        "retroarch",
        "checking",
        "Comprobando última versión de RetroArch...",
        0,
        None,
        None,
    );
    let latest =
        fetch_latest_retroarch().ok_or("No se pudo averiguar la última versión (¿sin red?)")?;
    let exe = crate::emulator::get_retroarch_exe();
    let current = if exe.is_file() {
        crate::emulator::versions::detect_version_from_binary("retroarch", &exe)
            .or_else(|| {
                let probe_exe = exe
                    .parent()
                    .map(|p| p.join("retroarch_debug.exe"))
                    .filter(|p| p.is_file())
                    .unwrap_or_else(|| exe.clone());
                crate::emulator::versions::parse_retroarch_version(
                    &crate::emulator::versions::raw_version_output(&probe_exe),
                )
            })
            .or_else(|| load_manifest().installed.get("retroarch").cloned())
    } else {
        None
    };
    if exe.is_file() && current.as_deref() == Some(latest.as_str()) {
        record_installed("retroarch", &latest);
        emit_progress(app, "retroarch", "done", "", 0, None, Some(100.0));
        return Ok(format!("RetroArch ya está al día ({})", latest));
    }

    let dl_msg = format!("Descargando RetroArch {}...", latest);
    emit_status(app, &dl_msg);
    let url = format!(
        "https://buildbot.libretro.com/stable/{}/windows/x86_64/RetroArch.7z",
        latest
    );
    let work = temp_workdir("retroarch")?;
    let archive = work.join("RetroArch.7z");
    if let Err(e) = download_file_with_progress(&url, &archive, |dl, total| {
        let pct = total
            .filter(|&t| t > 0)
            .map(|t| (dl as f32 / t as f32) * 100.0);
        emit_progress(app, "retroarch", "downloading", &dl_msg, dl, total, pct);
    }) {
        emit_progress(app, "retroarch", "error", &e, 0, None, None);
        return Err(e);
    }
    emit_status(app, "Extrayendo RetroArch...");
    emit_progress(
        app,
        "retroarch",
        "extracting",
        "Extrayendo RetroArch...",
        0,
        None,
        None,
    );
    let extracted = work.join("extracted");
    if let Err(e) = extract_7z(&archive, &extracted) {
        emit_progress(app, "retroarch", "error", &e, 0, None, None);
        return Err(e);
    }
    let fresh = resolve_root(&extracted, &["retroarch.exe"]);
    if !fresh.join("retroarch.exe").exists() {
        let msg = "El paquete no contiene retroarch.exe".to_string();
        emit_progress(app, "retroarch", "error", &msg, 0, None, None);
        return Err(msg);
    }

    emit_progress(
        app,
        "retroarch",
        "installing",
        "Instalando y preservando BIOS/configuración...",
        0,
        None,
        Some(95.0),
    );
    let target = get_binaries_dir().join("RetroArch");
    let bak = stage_swap(&target, &fresh)?;
    merge_system_dir(&bak.join("system"), &target.join("system"));
    let _ = fs::remove_dir_all(&bak);
    let _ = fs::remove_dir_all(&work);
    record_installed("retroarch", &latest);
    emit_status(app, "");
    emit_progress(app, "retroarch", "done", "", 0, None, Some(100.0));
    Ok(format!("RetroArch actualizado a {}", latest))
}

fn update_standalone_inner(
    app: &tauri::AppHandle,
    id: &str,
    display: &str,
    latest: &LatestRelease,
    target_dir: &Path,
    exe_names: &[&str],
    preserve: &[&str],
) -> Result<String, String> {
    let dl_msg = format!("Descargando {} {}...", display, latest.tag);
    emit_status(app, &dl_msg);
    let work = temp_workdir(id)?;
    let archive = work.join(&latest.asset_name);
    if let Err(e) = download_file_with_progress(&latest.asset_url, &archive, |dl, total| {
        let pct = total
            .filter(|&t| t > 0)
            .map(|t| (dl as f32 / t as f32) * 100.0);
        emit_progress(app, id, "downloading", &dl_msg, dl, total, pct);
    }) {
        emit_progress(app, id, "error", &e, 0, None, None);
        return Err(e);
    }
    let ext_msg = format!("Extrayendo {}...", display);
    emit_status(app, &ext_msg);
    emit_progress(app, id, "extracting", &ext_msg, 0, None, None);
    let extracted = work.join("extracted");
    let ext_res = if latest.asset_name.ends_with(".zip") {
        extract_zip_all(&archive, &extracted)
    } else {
        extract_7z(&archive, &extracted)
    };
    if let Err(e) = ext_res {
        emit_progress(app, id, "error", &e, 0, None, None);
        return Err(e);
    }
    let fresh = resolve_root(&extracted, exe_names);
    if !exe_names.iter().any(|e| fresh.join(e).exists()) {
        let msg = format!(
            "El paquete no contiene el ejecutable esperado ({})",
            exe_names.join("/")
        );
        emit_progress(app, id, "error", &msg, 0, None, None);
        return Err(msg);
    }
    emit_progress(
        app,
        id,
        "installing",
        &format!("Instalando {}...", display),
        0,
        None,
        Some(95.0),
    );
    let bak = stage_swap(target_dir, &fresh)?;
    preserve_paths(&bak, target_dir, preserve);
    let _ = fs::remove_dir_all(&bak);
    let _ = fs::remove_dir_all(&work);
    record_installed(id, &crate::emulator::versions::normalize_tag(&latest.tag));
    emit_status(app, "");
    emit_progress(app, id, "done", "", 0, None, Some(100.0));
    Ok(format!("{} actualizado a {}", display, latest.tag))
}

pub fn update_standalone(app: &tauri::AppHandle, id: &str) -> Result<String, String> {
    let _g = take_guard()?;
    let bin = get_binaries_dir();
    match id {
        "rpcs3" => {
            let latest =
                fetch_latest_rpcs3().ok_or("No se pudo averiguar la última versión de RPCS3")?;
            update_standalone_inner(
                app,
                "rpcs3",
                "RPCS3",
                &latest,
                &bin.join("RPCS3"),
                &["rpcs3.exe"],
                &[
                    "dev_flash",
                    "dev_flash2",
                    "dev_flash3",
                    "dev_hdd0",
                    "config",
                    "config.yml",
                    "GuiConfigs",
                ],
            )
        }
        "azahar" => {
            let latest =
                fetch_latest_azahar().ok_or("No se pudo averiguar la última versión de Azahar")?;
            update_standalone_inner(
                app,
                "azahar",
                "Azahar",
                &latest,
                &bin.join("Azahar"),
                &["azahar.exe", "azahar-qt.exe"],
                &[],
            )
        }
        "eden" => {
            let latest =
                fetch_latest_eden().ok_or("No se pudo averiguar la última versión de Eden")?;
            update_standalone_inner(
                app,
                "eden",
                "Eden",
                &latest,
                &bin.join("Eden"),
                &["eden.exe"],
                &["user", "config"],
            )
        }
        "sunshine" => {
            let latest = fetch_latest_sunshine()
                .ok_or("No se pudo averiguar la última versión de Sunshine")?;
            update_standalone_inner(
                app,
                "sunshine",
                "Sunshine",
                &latest,
                &bin.join("Sunshine"),
                &["sunshine.exe"],
                &["config", "sunshine.conf", "apps.json"],
            )
        }
        _ => Err(format!("Emulador no soportado: {}", id)),
    }
}

pub fn update_all_cores(app: &tauri::AppHandle) -> Result<Vec<String>, String> {
    let _g = take_guard()?;
    let cores: Vec<String> = {
        let state = lock_state();
        let mut set = std::collections::HashSet::new();
        for g in &state.games {
            set.insert(g.core_name.clone());
        }
        for c in state.settings.platform_cores.values() {
            set.insert(c.clone());
        }
        set.into_iter()
            .filter(|c| !crate::platforms::is_standalone_emulator(c))
            .collect()
    };
    let total = cores.len();
    let mut updated = Vec::new();
    for (i, core) in cores.iter().enumerate() {
        let msg = format!("Actualizando core {}/{}: {}...", i + 1, total, core);
        emit_status(app, &msg);
        emit_progress(
            app,
            "cores",
            "downloading",
            &msg,
            (i + 1) as u64,
            Some(total as u64),
            Some(((i as f32) / (total.max(1) as f32)) * 100.0),
        );
        // Descarga primero y reemplaza al final: si falla la red, el core viejo sigue intacto.
        match redownload_core(core) {
            Ok(_) => updated.push(core.clone()),
            Err(e) => {
                emit_status(app, "");
                emit_progress(app, "cores", "error", &e, 0, None, None);
                return Err(format!("Falló el core {}: {}", core, e));
            }
        }
    }
    emit_status(app, "");
    emit_progress(
        app,
        "cores",
        "done",
        "",
        total as u64,
        Some(total as u64),
        Some(100.0),
    );
    Ok(updated)
}

/// Re-descarga un core y lo reemplaza de forma atómica (tmp + rename).
fn redownload_core(core_name: &str) -> Result<PathBuf, String> {
    use crate::emulator::downloader::extract_core_zip;
    use crate::platforms;
    let lower = core_name.to_lowercase();
    let urls = [
        platforms::core_zip_url(core_name),
        format!(
            "https://buildbot.libretro.com/nightly/windows/x86_64/latest/{}_libretro.dll.zip",
            lower
        ),
    ];
    let work = temp_workdir(&format!("core_{}", lower))?;
    let tmp_zip = work.join("core.zip");
    let mut dl_err = String::new();
    let mut ok = false;
    for url in urls {
        match download_file(&url, &tmp_zip) {
            Ok(()) => {
                ok = true;
                break;
            }
            Err(e) => dl_err = e,
        }
    }
    if !ok {
        let _ = fs::remove_dir_all(&work);
        return Err(dl_err);
    }
    let tmp_dir = work.join("extracted");
    fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;
    let dll = extract_core_zip(&tmp_zip, &tmp_dir)?;
    let dest = crate::emulator::downloader::get_core_path(core_name);
    let staging = dest.with_extension("dll.new");
    fs::copy(&dll, &staging).map_err(|e| e.to_string())?;
    fs::rename(&staging, &dest).map_err(|e| e.to_string())?;
    let _ = fs::remove_dir_all(&work);
    Ok(dest)
}

#[cfg(test)]
mod updater_tests {
    use super::*;

    #[test]
    fn safe_zip_join_blocks_traversal() {
        let dest = Path::new("C:/app/binaries");
        assert!(safe_zip_join(dest, "core.dll").is_some());
        assert!(safe_zip_join(dest, "sub/core.dll").is_some());
        assert!(safe_zip_join(dest, "../evil.dll").is_none());
        assert!(safe_zip_join(dest, "a/../../evil.dll").is_none());
        assert!(safe_zip_join(dest, "C:/Windows/evil.dll").is_none());
        assert!(safe_zip_join(dest, "/etc/evil.dll").is_none());
        assert!(safe_zip_join(dest, "\\\\server\\evil.dll").is_none());
        assert!(safe_zip_join(dest, "").is_none());
        assert!(safe_zip_join(dest, ".").is_none());
    }
}
