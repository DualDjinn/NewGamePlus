use crate::emulator::{get_azahar_exe, get_eden_exe, get_retroarch_exe, get_rpcs3_exe};
use crate::state::storage::get_data_dir;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

// ponytail: comparación por igualdad de strings, sin crate semver.
// Si instalado != último conocido y ambos se conocen => hay update.

pub const FOUR_DAYS_SECS: u64 = 4 * 24 * 3600;
pub const PINNED_RETROARCH_VERSION: &str = "1.22.2";

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct EmulatorInfo {
    pub id: String,
    pub display_name: String,
    pub installed: bool,
    pub installed_version: Option<String>,
    pub latest_version: Option<String>,
    pub update_available: bool,
    #[serde(default)]
    pub exe_path: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct EmulatorVersionsManifest {
    #[serde(default)]
    pub installed: HashMap<String, String>,
    #[serde(default)]
    pub latest: HashMap<String, String>,
    #[serde(default)]
    pub last_check_secs: u64,
}

pub fn manifest_path() -> PathBuf {
    get_data_dir().join("emulator_versions.json")
}

pub fn load_manifest() -> EmulatorVersionsManifest {
    let path = manifest_path();
    if path.exists() {
        if let Ok(data) = fs::read_to_string(&path) {
            if let Ok(m) = serde_json::from_str(&data) {
                return m;
            }
        }
    }
    EmulatorVersionsManifest::default()
}

pub fn save_manifest(m: &EmulatorVersionsManifest) {
    let dir = get_data_dir();
    let _ = fs::create_dir_all(&dir);
    if let Ok(json) = serde_json::to_string_pretty(m) {
        let tmp = dir.join("emulator_versions.json.tmp");
        if fs::write(&tmp, json).is_ok() {
            let _ = fs::rename(&tmp, manifest_path());
        }
    }
}

pub fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Ejecuta `<exe> --version` con timeout (algunos binarios GUI cuelgan).
fn run_version_arg(exe: &Path, args: &[&str]) -> Option<String> {
    let exe = exe.to_path_buf();
    let args: Vec<String> = args.iter().map(|s| s.to_string()).collect();
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let out = Command::new(&exe).args(&args).output().ok().map(|o| {
            format!(
                "{}{}",
                String::from_utf8_lossy(&o.stdout),
                String::from_utf8_lossy(&o.stderr)
            )
        });
        let _ = tx.send(out);
    });
    rx.recv_timeout(Duration::from_secs(6)).ok().flatten()
}

/// Salida cruda de `<exe> --version` (vacía si falla). Para comparar en el updater.
pub fn raw_version_output(exe: &Path) -> String {
    run_version_arg(exe, &["--version"]).unwrap_or_default()
}

/// Extrae "1.22.2" de "RetroArch v1.22.2 (Git ...)".
pub fn parse_retroarch_version(output: &str) -> Option<String> {
    let bytes = output.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'v' && i + 1 < bytes.len() && bytes[i + 1].is_ascii_digit() {
            let mut j = i + 1;
            while j < bytes.len() && (bytes[j].is_ascii_digit() || bytes[j] == b'.') {
                j += 1;
            }
            let cand = &output[i + 1..j];
            let cand = cand.trim_end_matches('.');
            if cand.chars().filter(|c| *c == '.').count() >= 1 && !cand.is_empty() {
                return Some(cand.to_string());
            }
            i = j;
        } else {
            i += 1;
        }
    }
    None
}

pub fn normalize_tag(tag: &str) -> String {
    tag.trim().trim_start_matches('v').trim().to_string()
}

/// Cleans a Windows PE FileVersion/ProductVersion string (rejects empty / "0.0.0.0").
pub fn clean_pe_version(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_start_matches('v').trim();
    if trimmed.is_empty() {
        return None;
    }
    let digits_only: String = trimmed.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits_only.is_empty() || digits_only.chars().all(|c| c == '0') {
        return None;
    }
    // Strip trailing ", " or duplicate whitespace and take first clean token if long build metadata
    let cleaned = trimmed.replace(',', ".");
    let first = cleaned.split_whitespace().next().unwrap_or(&cleaned);
    Some(normalize_tag(first))
}

/// Reads Windows PE `ProductVersion` / `FileVersion` for multiple executables in one
/// hidden PowerShell call without ever executing the binaries (no GUI windows opened).
#[cfg(target_os = "windows")]
fn read_pe_versions_batch(items: &[(&str, Option<&Path>)]) -> HashMap<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let mut pairs = Vec::new();
    for (id, path_opt) in items {
        if let Some(p) = path_opt {
            if p.is_file() {
                let escaped = p.to_string_lossy().replace('\'', "''");
                pairs.push(format!("@{{id='{}';p='{}'}}", id, escaped));
            }
        }
    }
    if pairs.is_empty() {
        return HashMap::new();
    }

    let script = format!(
        "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; \
         $list=@({}); \
         foreach($it in $list){{ \
           try {{ \
             $vi=(Get-Item -LiteralPath $it.p).VersionInfo; \
             $v=$vi.ProductVersion; \
             if([string]::IsNullOrWhiteSpace($v) -or $v -match '^0(\\.0)+$'){{ $v=$vi.FileVersion }} \
             if(-not [string]::IsNullOrWhiteSpace($v)){{ Write-Output ($it.id + '=' + $v.Trim()) }} \
           }} catch {{}} \
         }}",
        pairs.join(",")
    );

    let mut map = HashMap::new();
    if let Ok(out) = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        let stdout = String::from_utf8_lossy(&out.stdout);
        for line in stdout.lines() {
            if let Some((k, v)) = line.split_once('=') {
                if let Some(clean) = clean_pe_version(v) {
                    map.insert(k.trim().to_string(), clean);
                }
            }
        }
    }
    map
}

#[cfg(not(target_os = "windows"))]
fn read_pe_versions_batch(_items: &[(&str, Option<&Path>)]) -> HashMap<String, String> {
    HashMap::new()
}

/// Searches for `needle` in `haystack` starting at `from`.
fn find_subslice(haystack: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    if needle.is_empty() || from + needle.len() > haystack.len() {
        return None;
    }
    haystack[from..]
        .windows(needle.len())
        .position(|w| w == needle)
        .map(|p| from + p)
}

fn read_version_token(bytes: &[u8], start: usize, max_len: usize) -> Option<String> {
    let mut end = start;
    let limit = (start + max_len).min(bytes.len());
    while end < limit {
        let b = bytes[end];
        if b.is_ascii_alphanumeric() || b == b'.' || b == b'-' || b == b'_' {
            end += 1;
        } else {
            break;
        }
    }
    if end > start {
        Some(String::from_utf8_lossy(&bytes[start..end]).to_string())
    } else {
        None
    }
}

/// Extracts the local version directly from embedded binary strings or log files
/// without ever launching a GUI executable.
pub fn detect_version_from_binary(id: &str, exe: &Path) -> Option<String> {
    match id {
        "retroarch" => {
            let bytes = fs::read(exe).ok()?;
            let anchor = b"[INFO] Version: ";
            let pos = find_subslice(&bytes, anchor, 0)?;
            let tok = read_version_token(&bytes, pos + anchor.len(), 24)?;
            if tok.chars().next()?.is_ascii_digit() && tok.contains('.') {
                return Some(normalize_tag(&tok));
            }
            None
        }
        "eden" => {
            let bytes = fs::read(exe).ok()?;
            let anchor = b"Eden v";
            let mut from = 0;
            while let Some(pos) = find_subslice(&bytes, anchor, from) {
                let start = pos + anchor.len();
                if start < bytes.len() && bytes[start].is_ascii_digit() {
                    if let Some(tok) = read_version_token(&bytes, start, 32) {
                        if tok.contains('.') {
                            return Some(normalize_tag(&tok));
                        }
                    }
                }
                from = start;
            }
            None
        }
        "azahar" => {
            let bytes = fs::read(exe).ok()?;
            // Azahar embeds `<ISO-8601-UTC>\0+<version>\0+<version>` (e.g. `2026-08-10T15:11:32Z....2126.0`)
            let mut from = 0;
            while let Some(pos) = find_subslice(&bytes, b"Z\0", from) {
                if pos >= 19
                    && bytes[pos - 19..pos - 15].iter().all(|b| b.is_ascii_digit())
                    && bytes[pos - 15] == b'-'
                    && bytes[pos - 12] == b'-'
                    && bytes[pos - 9] == b'T'
                    && bytes[pos - 6] == b':'
                    && bytes[pos - 3] == b':'
                {
                    let mut p = pos + 1;
                    while p < bytes.len() && p < pos + 16 && bytes[p] == 0 {
                        p += 1;
                    }
                    if let Some(tok) = read_version_token(&bytes, p, 24) {
                        if tok.starts_with("21") && tok.contains('.') {
                            return Some(normalize_tag(&tok));
                        }
                    }
                }
                from = pos + 2;
            }
            None
        }
        "rpcs3" => {
            // 1. Prefer RPCS3.log line 1: "RPCS3 v0.0.32-16724-7884bcc2 Alpha | master"
            if let Some(log_path) = exe.parent().map(|p| p.join("RPCS3.log")) {
                if let Ok(text) = fs::read_to_string(&log_path) {
                    if let Some(first_line) = text.lines().next() {
                        if let Some(rest) = first_line.strip_prefix("RPCS3 ") {
                            if let Some(tok) = rest.split_whitespace().next() {
                                let clean = normalize_tag(tok);
                                if clean.chars().next().is_some_and(|c| c.is_ascii_digit()) {
                                    return Some(clean);
                                }
                            }
                        }
                    }
                }
            }
            // 2. Fallback: embedded anchor `RPCS3/rpcs3/master\0+<build>-<hash>`
            let bytes = fs::read(exe).ok()?;
            let anchor = b"RPCS3/rpcs3/master";
            if let Some(pos) = find_subslice(&bytes, anchor, 0) {
                let mut p = pos + anchor.len();
                while p < bytes.len() && p < pos + anchor.len() + 32 && bytes[p] == 0 {
                    p += 1;
                }
                if let Some(tok) = read_version_token(&bytes, p, 32) {
                    if tok.chars().next().is_some_and(|c| c.is_ascii_digit()) && tok.contains('-') {
                        return Some(tok);
                    }
                }
            }
            None
        }
        _ => None,
    }
}

fn detect_one(
    id: &str,
    display: &str,
    exe: Option<PathBuf>,
    manifest: &EmulatorVersionsManifest,
    pe_versions: &HashMap<String, String>,
) -> EmulatorInfo {
    let cached_latest = manifest.latest.get(id).cloned();
    match exe {
        None => EmulatorInfo {
            id: id.into(),
            display_name: display.into(),
            installed: false,
            installed_version: None,
            latest_version: cached_latest,
            update_available: false,
            exe_path: None,
        },
        Some(exe) => {
            // 1. Manifest version (recorded when installed/updated via NewGame+)
            let mut ver = manifest.installed.get(id).cloned();
            // 2. Windows PE FileVersion / ProductVersion (never launches GUI)
            if ver.is_none() {
                ver = pe_versions.get(id).cloned();
            }
            // 3. Embedded binary version string / log file (instant, never launches GUI)
            if ver.is_none() {
                ver = detect_version_from_binary(id, &exe);
            }
            // 4. RetroArch CLI fallback (`retroarch_debug.exe --version`)
            if ver.is_none() && id == "retroarch" {
                if let Some(debug_exe) = exe.parent().map(|p| p.join("retroarch_debug.exe")) {
                    if debug_exe.is_file() {
                        ver = run_version_arg(&debug_exe, &["--version"])
                            .as_deref()
                            .and_then(parse_retroarch_version)
                            .map(|v| normalize_tag(&v));
                    }
                }
            }
            let update_available = match (&ver, &cached_latest) {
                (Some(inst), Some(lat)) => inst != lat,
                _ => false,
            };
            EmulatorInfo {
                id: id.into(),
                display_name: display.into(),
                installed: true,
                installed_version: ver,
                latest_version: cached_latest,
                update_available,
                exe_path: Some(exe.to_string_lossy().to_string()),
            }
        }
    }
}

pub fn detect_installed() -> Vec<EmulatorInfo> {
    let manifest = load_manifest();
    let ra = get_retroarch_exe();
    let rpcs3 = get_rpcs3_exe();
    let azahar = get_azahar_exe();
    let eden = get_eden_exe();
    let sunshine = crate::commands::cast::get_sunshine_exe();

    let ra_opt = ra.exists().then_some(ra);
    let rpcs3_opt = rpcs3.exists().then_some(rpcs3);
    let azahar_opt = azahar.exists().then_some(azahar);
    let eden_opt = eden.exists().then_some(eden);

    let pe_versions = read_pe_versions_batch(&[
        ("retroarch", ra_opt.as_deref()),
        ("rpcs3", rpcs3_opt.as_deref()),
        ("azahar", azahar_opt.as_deref()),
        ("eden", eden_opt.as_deref()),
        ("sunshine", sunshine.as_deref()),
    ]);

    vec![
        detect_one("retroarch", "RetroArch", ra_opt, &manifest, &pe_versions),
        detect_one("rpcs3", "RPCS3 (PS3)", rpcs3_opt, &manifest, &pe_versions),
        detect_one(
            "azahar",
            "Azahar (3DS)",
            azahar_opt,
            &manifest,
            &pe_versions,
        ),
        detect_one("eden", "Eden (Switch)", eden_opt, &manifest, &pe_versions),
        detect_one(
            "sunshine",
            "Sunshine (Cast)",
            sunshine,
            &manifest,
            &pe_versions,
        ),
    ]
}

/// Parsea el listado HTML de https://buildbot.libretro.com/stable/ y devuelve la mayor X.Y.Z.
pub fn parse_stable_listing(html: &str) -> Option<String> {
    let mut best: Option<(u64, u64, u64)> = None;
    let mut start = 0;
    while let Some(pos) = html[start..].find("href=\"") {
        let s = start + pos + 6;
        let rest = &html[s..];
        let end = rest.find('"').unwrap_or(rest.len());
        let name = rest[..end].trim_end_matches('/');
        let parts: Vec<&str> = name.split('.').collect();
        if parts.len() == 3 {
            if let (Ok(a), Ok(b), Ok(c)) = (
                parts[0].parse::<u64>(),
                parts[1].parse::<u64>(),
                parts[2].parse::<u64>(),
            ) {
                if best.is_none_or(|cur| (a, b, c) > cur) {
                    best = Some((a, b, c));
                }
            }
        }
        start = s + end;
    }
    best.map(|(a, b, c)| format!("{}.{}.{}", a, b, c))
}

#[derive(Clone, Debug)]
pub struct LatestRelease {
    pub tag: String,
    pub asset_url: String,
    pub asset_name: String,
}

fn github_latest(repo: &str) -> Result<serde_json::Value, String> {
    let client = crate::emulator::downloader::get_http_client();
    let url = format!("https://api.github.com/repos/{}/releases/latest", repo);
    let resp = client
        .get(&url)
        .header("User-Agent", "NewGamePlus-Updater")
        .send()
        .map_err(|e| format!("HTTP error: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}: {}", resp.status(), url));
    }
    resp.json::<serde_json::Value>().map_err(|e| e.to_string())
}

fn forgejo_latest(api_url: &str) -> Result<serde_json::Value, String> {
    // Mismo esquema que GitHub (tag_name/assets[]) en el Forgejo de Eden.
    let client = crate::emulator::downloader::get_http_client();
    let resp = client
        .get(api_url)
        .header("User-Agent", "NewGamePlus-Updater")
        .send()
        .map_err(|e| format!("HTTP error: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}: {}", resp.status(), api_url));
    }
    resp.json::<serde_json::Value>().map_err(|e| e.to_string())
}

fn pick_asset(release: &serde_json::Value, want: &dyn Fn(&str) -> bool) -> Option<LatestRelease> {
    let tag = release.get("tag_name")?.as_str()?.to_string();
    let assets = release.get("assets")?.as_array()?;
    for a in assets {
        let name = a.get("name")?.as_str()?;
        if want(name) {
            let url = a.get("browser_download_url")?.as_str()?.to_string();
            return Some(LatestRelease {
                tag,
                asset_url: url,
                asset_name: name.to_string(),
            });
        }
    }
    None
}

pub fn fetch_latest_retroarch() -> Option<String> {
    let client = crate::emulator::downloader::get_http_client();
    if let Ok(resp) = client.get("https://buildbot.libretro.com/stable/").send() {
        if resp.status().is_success() {
            if let Ok(html) = resp.text() {
                if let Some(v) = parse_stable_listing(&html) {
                    return Some(v);
                }
            }
        }
    }
    Some(PINNED_RETROARCH_VERSION.to_string())
}

pub fn fetch_latest_rpcs3() -> Option<LatestRelease> {
    github_latest("RPCS3/rpcs3-binaries-win")
        .ok()
        .and_then(|r| pick_asset(&r, &|n| n.ends_with(".7z")))
}

pub fn fetch_latest_azahar() -> Option<LatestRelease> {
    github_latest("azahar-emu/azahar").ok().and_then(|r| {
        pick_asset(&r, &|n| {
            !n.contains("libretro")
                && n.ends_with(".zip")
                && (n.contains("azahar-windows-msvc")
                    || n.contains("azahar-windows-msys2")
                    || n.contains("azahar-windows-mxe")
                    || n.contains("windows"))
        })
    })
}

pub fn fetch_latest_eden() -> Option<LatestRelease> {
    // ponytail: Eden publica en su Forgejo (canal estable), no en GitHub.
    forgejo_latest("https://git.eden-emu.dev/api/v1/repos/eden-emu/eden/releases/latest")
        .ok()
        .and_then(|r| {
            // Preferir PGO (recomendado en su web), fallback a cualquier Windows amd64.
            pick_asset(&r, &|n| {
                n.contains("Windows")
                    && n.contains("amd64")
                    && n.contains("clang-pgo")
                    && n.ends_with(".zip")
            })
            .or_else(|| {
                pick_asset(&r, &|n| {
                    n.contains("Windows") && n.contains("amd64") && n.ends_with(".zip")
                })
            })
        })
}
pub fn fetch_latest_sunshine() -> Option<LatestRelease> {
    github_latest("LizardByte/Sunshine").ok().and_then(|r| {
        pick_asset(&r, &|n| {
            let lower = n.to_ascii_lowercase();
            lower.contains("windows")
                && !lower.contains("arm64")
                && !lower.contains("debuginfo")
                && lower.ends_with(".zip")
                && (lower.contains("portable") || lower.contains("lite"))
        })
        .or_else(|| {
            pick_asset(&r, &|n| {
                let lower = n.to_ascii_lowercase();
                lower.contains("windows")
                    && !lower.contains("arm64")
                    && !lower.contains("debuginfo")
                    && lower.ends_with(".zip")
            })
        })
    })
}

/// Completa installed + latest y marca update_available (igualdad de strings).
pub fn check_all() -> Vec<EmulatorInfo> {
    let mut infos = detect_installed();
    let latest_ra = fetch_latest_retroarch();
    let latest_rpcs3 = fetch_latest_rpcs3();
    let latest_azahar = fetch_latest_azahar();
    let latest_eden = fetch_latest_eden();
    let latest_sunshine = fetch_latest_sunshine();
    for info in &mut infos {
        let latest = match info.id.as_str() {
            "retroarch" => latest_ra.clone(),
            "rpcs3" => latest_rpcs3.as_ref().map(|r| normalize_tag(&r.tag)),
            "azahar" => latest_azahar.as_ref().map(|r| normalize_tag(&r.tag)),
            "eden" => latest_eden.as_ref().map(|r| normalize_tag(&r.tag)),
            "sunshine" => latest_sunshine.as_ref().map(|r| normalize_tag(&r.tag)),
            _ => None,
        };
        info.latest_version = latest.clone();
        info.update_available = match (&info.installed_version, &latest) {
            (Some(inst), Some(lat)) => inst != lat,
            _ => false,
        };
    }
    let mut manifest = load_manifest();
    for info in &infos {
        if let Some(ref lat) = info.latest_version {
            manifest.latest.insert(info.id.clone(), lat.clone());
        }
        if let Some(ref inst) = info.installed_version {
            manifest
                .installed
                .entry(info.id.clone())
                .or_insert_with(|| inst.clone());
        }
    }
    manifest.last_check_secs = now_secs();
    save_manifest(&manifest);
    infos
}

#[cfg(test)]
mod version_tests {
    use super::*;

    #[test]
    fn parses_retroarch_version_line() {
        assert_eq!(
            parse_retroarch_version("RetroArch v1.22.2 (Git 1234abcd)"),
            Some("1.22.2".to_string())
        );
        assert_eq!(parse_retroarch_version("v2.0"), Some("2.0".to_string()));
        assert_eq!(parse_retroarch_version("no version here"), None);
        assert_eq!(parse_retroarch_version(""), None);
    }

    #[test]
    fn normalizes_github_tags() {
        assert_eq!(normalize_tag("v212.01"), "212.01");
        assert_eq!(normalize_tag("  v0.28 "), "0.28");
        assert_eq!(normalize_tag("1.22.2"), "1.22.2");
    }

    #[test]
    fn parses_stable_listing_max() {
        let html = r#"<a href="1.21.0/">1.21.0/</a><a href="1.22.2/">1.22.2/</a><a href="nightly/">nightly/</a><a href="1.9.0/">1.9.0/</a>"#;
        assert_eq!(parse_stable_listing(html), Some("1.22.2".to_string()));
        assert_eq!(parse_stable_listing("empty"), None);
    }
}
