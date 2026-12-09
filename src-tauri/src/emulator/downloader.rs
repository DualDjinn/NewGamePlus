use crate::platforms;
use crate::state::storage::get_binaries_dir;
use std::fs;
use std::path::{Path, PathBuf};

/// Cliente HTTP liviano para consultas de API/versiones (timeout corto).
pub fn get_http_client() -> &'static reqwest::blocking::Client {
    static CLIENT: std::sync::OnceLock<reqwest::blocking::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::blocking::Client::builder()
            .timeout(std::time::Duration::from_secs(15))
            .connect_timeout(std::time::Duration::from_secs(8))
            .build()
            .unwrap_or_default()
    })
}

/// Cliente HTTP para descargas de archivos grandes (RetroArch ~300MB, RPCS3, Eden, etc.).
/// Sin timeout corto total para no cortar descargas a mitad con "error decoding response body".
pub fn get_download_client() -> &'static reqwest::blocking::Client {
    static DL_CLIENT: std::sync::OnceLock<reqwest::blocking::Client> = std::sync::OnceLock::new();
    DL_CLIENT.get_or_init(|| {
        reqwest::blocking::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(15))
            .timeout(std::time::Duration::from_secs(1800))
            .user_agent("NewGamePlus-Updater")
            .build()
            .unwrap_or_default()
    })
}

pub fn download_file(url: &str, dest: &Path) -> Result<(), String> {
    download_file_with_progress(url, dest, |_, _| {})
}

/// Descarga un archivo haciendo streaming a disco y reportando bytes descargados y total (si el servidor envía Content-Length).
pub fn download_file_with_progress<F>(
    url: &str,
    dest: &Path,
    mut on_progress: F,
) -> Result<(), String>
where
    F: FnMut(u64, Option<u64>),
{
    use std::io::{Read, Write};
    use std::time::{Duration, Instant};

    let client = get_download_client();
    let mut resp = client
        .get(url)
        .send()
        .map_err(|e| format!("HTTP error: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}: {}", resp.status(), url));
    }
    let total = resp.content_length();
    let mut file = fs::File::create(dest).map_err(|e| e.to_string())?;
    let mut buf = [0u8; 65536];
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now();
    on_progress(0, total);

    loop {
        let n = match resp.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) => {
                let _ = fs::remove_file(dest);
                return Err(format!("Error descargando archivo: {}", e));
            }
        };
        if let Err(e) = file.write_all(&buf[..n]) {
            let _ = fs::remove_file(dest);
            return Err(format!("Error escribiendo archivo: {}", e));
        }
        downloaded += n as u64;
        if last_emit.elapsed() >= Duration::from_millis(120) {
            on_progress(downloaded, total);
            last_emit = Instant::now();
        }
    }
    on_progress(downloaded, total);
    Ok(())
}

pub fn extract_core_zip(zip_path: &Path, dest_dir: &Path) -> Result<PathBuf, String> {
    let file = fs::File::open(zip_path).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("Invalid zip: {}", e))?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        if entry.is_symlink() || entry.is_dir() {
            continue;
        }
        let name = entry.name().replace('\\', "/");
        // Solo el nombre base: sin rutas, sin .., sin absolutos. El buildbot
        // trae "<core>_libretro.dll" plano; cualquier otra cosa se omite.
        let base = Path::new(&name)
            .file_name()
            .and_then(|n| n.to_str())
            .filter(|n| n.ends_with(".dll"));
        let Some(base) = base else { continue };
        if name != base {
            continue;
        }
        let out_path = dest_dir.join(base);
        let mut out_file = fs::File::create(&out_path).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut out_file).map_err(|e| e.to_string())?;
        return Ok(out_path);
    }
    Err("No .dll found in zip".into())
}

pub fn get_core_path(core_name: &str) -> PathBuf {
    get_binaries_dir().join(platforms::core_dll_name(core_name))
}

pub fn core_exists(core_name: &str) -> bool {
    get_core_path(core_name).exists()
}

pub fn ensure_core(core_name: &str) -> Result<PathBuf, String> {
    let core_path = get_core_path(core_name);
    if core_path.exists() {
        return Ok(core_path);
    }
    let lower_name = core_name.to_lowercase();
    let lower_path = get_binaries_dir().join(platforms::core_dll_name(&lower_name));
    if lower_path.exists() {
        return Ok(lower_path);
    }

    let url = platforms::core_zip_url(core_name);
    let tmp_zip = std::env::temp_dir().join(format!("newgameplus_core_{}.zip", core_name));
    let tmp_dir = std::env::temp_dir().join(format!("newgameplus_core_{}", core_name));
    fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;

    let dl_res = download_file(&url, &tmp_zip).or_else(|err| {
        let fallback_url = format!(
            "https://buildbot.libretro.com/nightly/windows/x86_64/latest/{}_libretro.dll.zip",
            lower_name
        );
        if fallback_url != url {
            download_file(&fallback_url, &tmp_zip)
        } else {
            Err(err)
        }
    });

    dl_res?;

    let dll_path = extract_core_zip(&tmp_zip, &tmp_dir)?;
    let dest = get_binaries_dir().join(platforms::core_dll_name(core_name));
    fs::copy(&dll_path, &dest).map_err(|e| e.to_string())?;
    let _ = fs::remove_file(&tmp_zip);
    let _ = fs::remove_dir_all(&tmp_dir);
    Ok(dest)
}
