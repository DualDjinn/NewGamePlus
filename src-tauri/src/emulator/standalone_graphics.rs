use super::standalone::{get_azahar_exe, get_eden_exe, get_rpcs3_exe};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Rpcs3Graphics {
    pub available: bool,
    pub config_path: String,
    pub renderer: String,           // "Vulkan" | "OpenGL"
    pub resolution_scale: String,   // "100" | "150" | "200" | "300"
    pub anisotropic_filter: String, // "0" | "2" | "4" | "8" | "16"
    pub frame_limit: String,        // "Auto" | "30" | "60" | "Off"
    pub vsync: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct EdenGraphics {
    pub available: bool,
    pub config_path: String,
    pub backend: String, // "3" (Auto/Vulkan) | "1" (Vulkan) | "0" (OpenGL)
    pub resolution_setup: String, // "1" (0.75x) | "2" (1x) | "3" (1.5x) | "4" (2x) | "5" (3x) | "6" (4x)
    pub scaling_filter: String,   // "0".."5"
    pub anti_aliasing: String,    // "0" (None) | "1" (FXAA) | "2" (SMAA)
    pub aspect_ratio: String, // "0" (16:9) | "1" (4:3) | "2" (21:9) | "3" (16:10) | "4" (Stretch)
    pub use_vsync: String,    // "0" (Off) | "1" (Mailbox) | "2" (FIFO/On)
    pub docked_mode: bool,    // [System] use_docked_mode=1|0
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct AzaharGraphics {
    pub available: bool,
    pub config_path: String,
    pub graphics_api: String,        // "1" (OpenGL) | "2" (Vulkan)
    pub resolution_factor: String,   // "0" (Auto) | "1".."5"
    pub texture_filter_name: String, // "none" | "Anime4K Ultrafast" | "Bicubic" | "ScaleForce" | "xBRZ freescale"
    pub layout_option: String, // "0" (Top/Bottom) | "1" (Single) | "2" (Large) | "3" (Side by Side)
    pub linear_filter: bool,   // [Layout] filter_mode
    pub vsync: bool,           // [Renderer] use_vsync_new
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct StandaloneGraphicsSettings {
    pub rpcs3: Rpcs3Graphics,
    pub eden: EdenGraphics,
    pub azahar: AzaharGraphics,
}

fn find_rpcs3_config() -> Option<PathBuf> {
    let exe = get_rpcs3_exe();
    if let Some(dir) = exe.parent() {
        let root_cfg = dir.join("config.yml");
        if root_cfg.is_file() {
            return Some(root_cfg);
        }
        let sub_cfg = dir.join("config").join("config.yml");
        if sub_cfg.is_file() {
            return Some(sub_cfg);
        }
    }
    None
}

fn find_qt_config(exe: &Path, appdata_folder: &str) -> Option<PathBuf> {
    if let Some(dir) = exe.parent() {
        let portable = dir.join("user").join("config").join("qt-config.ini");
        if portable.is_file() {
            return Some(portable);
        }
    }
    if let Ok(appdata) = std::env::var("APPDATA") {
        let roaming = PathBuf::from(appdata)
            .join(appdata_folder)
            .join("config")
            .join("qt-config.ini");
        if roaming.is_file() {
            return Some(roaming);
        }
    }
    None
}

/// Reads a single key inside a top-level YAML section (e.g. `Video:`).
pub fn read_yaml_section_key(content: &str, section: &str, key: &str) -> Option<String> {
    let section_header = format!("{}:", section);
    let key_prefix = format!("{}:", key);
    let mut in_section = false;

    for line in content.lines() {
        let trimmed = line.trim_end();
        if !line.starts_with(' ') && !line.starts_with('\t') && !trimmed.is_empty() {
            in_section = trimmed == section_header;
            continue;
        }
        if in_section && line.starts_with("  ") && !line.starts_with("    ") {
            let inner = line.trim();
            if let Some(rest) = inner.strip_prefix(&key_prefix) {
                return Some(rest.trim().trim_matches('"').to_string());
            }
        }
    }
    None
}

/// Surgically updates keys inside a top-level YAML section without touching other sections.
pub fn patch_yaml_section(content: &str, section: &str, updates: &[(&str, &str)]) -> String {
    let section_header = format!("{}:", section);
    let mut in_section = false;
    let mut updated_keys = std::collections::HashSet::new();
    let mut out = Vec::new();
    let line_ending = if content.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };

    for line in content.lines() {
        let trimmed = line.trim_end();
        if !line.starts_with(' ') && !line.starts_with('\t') && !trimmed.is_empty() {
            in_section = trimmed == section_header;
            out.push(line.to_string());
            continue;
        }

        if in_section && line.starts_with("  ") && !line.starts_with("    ") {
            let inner = line.trim();
            let mut replaced = false;
            for (k, v) in updates {
                let prefix = format!("{}:", k);
                if inner.starts_with(&prefix) {
                    out.push(format!("  {}: {}", k, v));
                    updated_keys.insert(*k);
                    replaced = true;
                    break;
                }
            }
            if replaced {
                continue;
            }
        }
        out.push(line.to_string());
    }

    // If any key was missing inside the section, append it right after the section header.
    let missing: Vec<(&str, &str)> = updates
        .iter()
        .copied()
        .filter(|(k, _)| !updated_keys.contains(k))
        .collect();
    if !missing.is_empty() {
        if let Some(pos) = out.iter().position(|l| l.trim_end() == section_header) {
            for (offset, (k, v)) in missing.into_iter().enumerate() {
                out.insert(pos + 1 + offset, format!("  {}: {}", k, v));
            }
        }
    }

    let mut result = out.join(line_ending);
    if content.ends_with('\n') {
        result.push_str(line_ending);
    }
    result
}

/// Reads a single key inside an INI `[Section]`.
pub fn read_ini_section_key(content: &str, section: &str, key: &str) -> Option<String> {
    let target_header = format!("[{}]", section);
    let key_prefix = format!("{}=", key);
    let mut in_section = false;

    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            in_section = trimmed == target_header;
            continue;
        }
        if in_section {
            if let Some(val) = trimmed.strip_prefix(&key_prefix) {
                return Some(val.trim().to_string());
            }
        }
    }
    None
}

/// Surgically patches Qt INI keys (`key=value` and companion `key\default=false`) inside exact `[Section]`s.
pub fn patch_qt_ini(content: &str, updates: &[(&str, &str, &str)]) -> String {
    let line_ending = if content.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let mut current_section = String::new();
    let mut seen_keys = std::collections::HashSet::<(String, String)>::new();
    let mut seen_defaults = std::collections::HashSet::<(String, String)>::new();
    let mut out: Vec<String> = Vec::new();

    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            // Before leaving previous section, insert any missing keys for it
            insert_missing_ini_keys(
                &mut out,
                &current_section,
                updates,
                &mut seen_keys,
                &mut seen_defaults,
            );
            current_section = trimmed[1..trimmed.len() - 1].to_string();
            out.push(line.to_string());
            continue;
        }

        let mut handled = false;
        for (sec, k, v) in updates {
            if *sec == current_section {
                let default_prefix = format!("{}\\default=", k);
                let key_prefix = format!("{}=", k);
                if trimmed.starts_with(&default_prefix) {
                    out.push(format!("{}\\default=false", k));
                    seen_defaults.insert((sec.to_string(), k.to_string()));
                    handled = true;
                    break;
                }
                if trimmed.starts_with(&key_prefix) {
                    out.push(format!("{}={}", k, v));
                    seen_keys.insert((sec.to_string(), k.to_string()));
                    handled = true;
                    break;
                }
            }
        }
        if !handled {
            out.push(line.to_string());
        }
    }

    insert_missing_ini_keys(
        &mut out,
        &current_section,
        updates,
        &mut seen_keys,
        &mut seen_defaults,
    );

    let mut result = out.join(line_ending);
    if content.ends_with('\n') {
        result.push_str(line_ending);
    }
    result
}

fn insert_missing_ini_keys(
    out: &mut Vec<String>,
    section: &str,
    updates: &[(&str, &str, &str)],
    seen_keys: &mut std::collections::HashSet<(String, String)>,
    seen_defaults: &mut std::collections::HashSet<(String, String)>,
) {
    if section.is_empty() {
        return;
    }
    for (sec, k, v) in updates {
        if *sec == section {
            let pair = (sec.to_string(), k.to_string());
            if !seen_defaults.contains(&pair) {
                out.push(format!("{}\\default=false", k));
                seen_defaults.insert(pair.clone());
            }
            if !seen_keys.contains(&pair) {
                out.push(format!("{}={}", k, v));
                seen_keys.insert(pair);
            }
        }
    }
}

pub fn get_standalone_graphics() -> StandaloneGraphicsSettings {
    let mut res = StandaloneGraphicsSettings::default();

    // 1. RPCS3 (PS3)
    if let Some(path) = find_rpcs3_config() {
        if let Ok(content) = fs::read_to_string(&path) {
            res.rpcs3 = Rpcs3Graphics {
                available: true,
                config_path: path.to_string_lossy().to_string(),
                renderer: read_yaml_section_key(&content, "Video", "Renderer")
                    .unwrap_or_else(|| "Vulkan".into()),
                resolution_scale: read_yaml_section_key(&content, "Video", "Resolution Scale")
                    .unwrap_or_else(|| "100".into()),
                anisotropic_filter: read_yaml_section_key(
                    &content,
                    "Video",
                    "Anisotropic Filter Override",
                )
                .unwrap_or_else(|| "0".into()),
                frame_limit: read_yaml_section_key(&content, "Video", "Frame limit")
                    .unwrap_or_else(|| "Auto".into()),
                vsync: read_yaml_section_key(&content, "Video", "VSync")
                    .map(|v| v.eq_ignore_ascii_case("true"))
                    .unwrap_or(false),
            };
        }
    }

    // 2. Eden (Switch)
    if let Some(path) = find_qt_config(&get_eden_exe(), "eden") {
        if let Ok(content) = fs::read_to_string(&path) {
            res.eden = EdenGraphics {
                available: true,
                config_path: path.to_string_lossy().to_string(),
                backend: read_ini_section_key(&content, "Renderer", "backend")
                    .unwrap_or_else(|| "3".into()),
                resolution_setup: read_ini_section_key(&content, "Renderer", "resolution_setup")
                    .unwrap_or_else(|| "2".into()),
                scaling_filter: read_ini_section_key(&content, "Renderer", "scaling_filter")
                    .unwrap_or_else(|| "1".into()),
                anti_aliasing: read_ini_section_key(&content, "Renderer", "anti_aliasing")
                    .unwrap_or_else(|| "0".into()),
                aspect_ratio: read_ini_section_key(&content, "Renderer", "aspect_ratio")
                    .unwrap_or_else(|| "0".into()),
                use_vsync: read_ini_section_key(&content, "Renderer", "use_vsync")
                    .unwrap_or_else(|| "2".into()),
                docked_mode: read_ini_section_key(&content, "System", "use_docked_mode")
                    .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
                    .unwrap_or(true),
            };
        }
    }

    // 3. Azahar (3DS)
    if let Some(path) = find_qt_config(&get_azahar_exe(), "Azahar") {
        if let Ok(content) = fs::read_to_string(&path) {
            res.azahar = AzaharGraphics {
                available: true,
                config_path: path.to_string_lossy().to_string(),
                graphics_api: read_ini_section_key(&content, "Renderer", "graphics_api")
                    .unwrap_or_else(|| "1".into()),
                resolution_factor: read_ini_section_key(&content, "Renderer", "resolution_factor")
                    .unwrap_or_else(|| "1".into()),
                texture_filter_name: read_ini_section_key(
                    &content,
                    "Renderer",
                    "texture_filter_name",
                )
                .unwrap_or_else(|| "none".into()),
                layout_option: read_ini_section_key(&content, "Layout", "layout_option")
                    .unwrap_or_else(|| "0".into()),
                linear_filter: read_ini_section_key(&content, "Layout", "filter_mode")
                    .map(|v| v.eq_ignore_ascii_case("true"))
                    .unwrap_or(true),
                vsync: read_ini_section_key(&content, "Renderer", "use_vsync_new")
                    .map(|v| v.eq_ignore_ascii_case("true"))
                    .unwrap_or(true),
            };
        }
    }

    res
}

pub fn save_standalone_graphics(settings: &StandaloneGraphicsSettings) -> Result<(), String> {
    // 1. Patch RPCS3 config.yml
    if settings.rpcs3.available {
        if let Some(path) = find_rpcs3_config() {
            let content = fs::read_to_string(&path)
                .map_err(|e| format!("Error leyendo config RPCS3: {}", e))?;
            let vsync_str = if settings.rpcs3.vsync {
                "true"
            } else {
                "false"
            };
            let patched = patch_yaml_section(
                &content,
                "Video",
                &[
                    ("Renderer", settings.rpcs3.renderer.as_str()),
                    ("Resolution Scale", settings.rpcs3.resolution_scale.as_str()),
                    (
                        "Anisotropic Filter Override",
                        settings.rpcs3.anisotropic_filter.as_str(),
                    ),
                    ("Frame limit", settings.rpcs3.frame_limit.as_str()),
                    ("VSync", vsync_str),
                ],
            );
            fs::write(&path, patched)
                .map_err(|e| format!("Error guardando config RPCS3: {}", e))?;
        }
    }

    // 2. Patch Eden qt-config.ini
    if settings.eden.available {
        if let Some(path) = find_qt_config(&get_eden_exe(), "eden") {
            let content = fs::read_to_string(&path)
                .map_err(|e| format!("Error leyendo config Eden: {}", e))?;
            let docked_str = if settings.eden.docked_mode { "1" } else { "0" };
            let patched = patch_qt_ini(
                &content,
                &[
                    ("Renderer", "backend", settings.eden.backend.as_str()),
                    (
                        "Renderer",
                        "resolution_setup",
                        settings.eden.resolution_setup.as_str(),
                    ),
                    (
                        "Renderer",
                        "scaling_filter",
                        settings.eden.scaling_filter.as_str(),
                    ),
                    (
                        "Renderer",
                        "anti_aliasing",
                        settings.eden.anti_aliasing.as_str(),
                    ),
                    (
                        "Renderer",
                        "aspect_ratio",
                        settings.eden.aspect_ratio.as_str(),
                    ),
                    ("Renderer", "use_vsync", settings.eden.use_vsync.as_str()),
                    ("System", "use_docked_mode", docked_str),
                ],
            );
            fs::write(&path, patched).map_err(|e| format!("Error guardando config Eden: {}", e))?;
        }
    }

    // 3. Patch Azahar qt-config.ini
    if settings.azahar.available {
        if let Some(path) = find_qt_config(&get_azahar_exe(), "Azahar") {
            let content = fs::read_to_string(&path)
                .map_err(|e| format!("Error leyendo config Azahar: {}", e))?;
            let linear_str = if settings.azahar.linear_filter {
                "true"
            } else {
                "false"
            };
            let vsync_str = if settings.azahar.vsync {
                "true"
            } else {
                "false"
            };
            let patched = patch_qt_ini(
                &content,
                &[
                    (
                        "Renderer",
                        "graphics_api",
                        settings.azahar.graphics_api.as_str(),
                    ),
                    (
                        "Renderer",
                        "resolution_factor",
                        settings.azahar.resolution_factor.as_str(),
                    ),
                    (
                        "Renderer",
                        "texture_filter_name",
                        settings.azahar.texture_filter_name.as_str(),
                    ),
                    ("Renderer", "use_vsync_new", vsync_str),
                    (
                        "Layout",
                        "layout_option",
                        settings.azahar.layout_option.as_str(),
                    ),
                    ("Layout", "filter_mode", linear_str),
                ],
            );
            fs::write(&path, patched)
                .map_err(|e| format!("Error guardando config Azahar: {}", e))?;
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn yaml_patch_only_touches_video_section() {
        let sample = "Video:\n  Renderer: OpenGL\n  Resolution Scale: 100\n  VSync: false\nAudio:\n  Renderer: Cubeb\n";
        let patched = patch_yaml_section(
            sample,
            "Video",
            &[
                ("Renderer", "Vulkan"),
                ("Resolution Scale", "200"),
                ("VSync", "true"),
            ],
        );
        assert_eq!(
            read_yaml_section_key(&patched, "Video", "Renderer").as_deref(),
            Some("Vulkan")
        );
        assert_eq!(
            read_yaml_section_key(&patched, "Video", "Resolution Scale").as_deref(),
            Some("200")
        );
        assert_eq!(
            read_yaml_section_key(&patched, "Video", "VSync").as_deref(),
            Some("true")
        );
        // Audio Renderer must remain untouched!
        assert_eq!(
            read_yaml_section_key(&patched, "Audio", "Renderer").as_deref(),
            Some("Cubeb")
        );
    }

    #[test]
    fn qt_ini_patch_updates_value_and_default_flag() {
        let sample = "[Renderer]\nbackend\\default=true\nbackend=0\nresolution_setup\\default=true\nresolution_setup=2\n[System]\nuse_docked_mode\\default=true\nuse_docked_mode=1\n";
        let patched = patch_qt_ini(
            sample,
            &[
                ("Renderer", "backend", "3"),
                ("Renderer", "resolution_setup", "4"),
                ("System", "use_docked_mode", "0"),
            ],
        );
        assert!(patched.contains("backend\\default=false"));
        assert_eq!(
            read_ini_section_key(&patched, "Renderer", "backend").as_deref(),
            Some("3")
        );
        assert_eq!(
            read_ini_section_key(&patched, "Renderer", "resolution_setup").as_deref(),
            Some("4")
        );
        assert_eq!(
            read_ini_section_key(&patched, "System", "use_docked_mode").as_deref(),
            Some("0")
        );
    }
}
