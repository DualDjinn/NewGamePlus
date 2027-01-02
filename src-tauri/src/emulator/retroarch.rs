use crate::state::lock_state;
use crate::state::models::volume_to_db;
use crate::state::storage::{get_binaries_dir, get_data_dir};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

pub fn get_retroarch_exe() -> PathBuf {
    get_binaries_dir().join("RetroArch").join("retroarch.exe")
}

pub fn check_retroarch() -> Result<bool, String> {
    let ra_exe = get_retroarch_exe();
    if ra_exe.exists() {
        Ok(true)
    } else {
        Err("RetroArch no está instalado todavía. Podés descargarlo con 1 clic en Configuración → Emulación.".into())
    }
}

#[allow(dead_code)]
fn detect_system_retroarch_language() -> u32 {
    #[cfg(target_os = "windows")]
    {
        extern "system" {
            fn GetUserDefaultUILanguage() -> u16;
        }
        let lang_id = unsafe { GetUserDefaultUILanguage() };
        let primary_lang = lang_id & 0x03FF;
        match primary_lang {
            0x0a => 3,  // Spanish (Español)
            0x09 => 0,  // English
            0x0c => 2,  // French (Français)
            0x07 => 4,  // German (Deutsch)
            0x10 => 5,  // Italian (Italiano)
            0x16 => 7,  // Portuguese (Português)
            0x19 => 9,  // Russian (Русский)
            0x12 => 10, // Korean (한국어)
            0x04 => 12, // Chinese Simplified
            0x11 => 1,  // Japanese (日本語)
            _ => 3,     // Default to Spanish
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        3 // Default to Spanish
    }
}

pub(crate) fn build_core_options(
    user_options: &HashMap<String, String>,
) -> HashMap<String, String> {
    let mut opts = HashMap::new();
    // Force critical hardware acceleration & JIT defaults
    opts.insert("citra_use_hw_renderer".into(), "enabled".into());
    opts.insert("citra_use_cpu_jit".into(), "enabled".into());
    opts.insert("citra_use_shader_jit".into(), "enabled".into());
    // Soporte táctil y cursor para Nintendo 3DS y DS
    opts.insert("citra_touch_mode".into(), "Touch".into());
    opts.insert("citra_mouse_touchscreen".into(), "enabled".into());
    opts.insert("citra_render_touchscreen".into(), "enabled".into());
    opts.insert("melonds_touch_mode".into(), "Mouse".into());
    opts.insert("melonds_cursor".into(), "enabled".into());
    opts.insert("melondsds_touch_mode".into(), "Mouse".into());
    opts.insert("melondsds_cursor".into(), "enabled".into());
    opts.insert("desmume_pointer_type".into(), "mouse".into());
    opts.insert("desmume_pointer_colour".into(), "white".into());
    opts.insert("desmume_pointer_device_l".into(), "emulated".into());
    opts.insert("desmume_pointer_device_r".into(), "emulated".into());

    let has_explicit_widescreen_hint = user_options.contains_key("pcsx2_widescreen_hint");
    let has_explicit_mupen_43 = user_options.contains_key("mupen64plus-43screensize");
    let has_explicit_ppsspp_scale_level = user_options.contains_key("ppsspp_texture_scaling_level");

    for (k, v) in user_options {
        if k == "pcsx2_widescreen_patches" {
            if !has_explicit_widescreen_hint {
                let ws_val = match v.as_str() {
                    "enabled" => "enabled (16:9)".to_string(),
                    _ => v.clone(),
                };
                opts.insert("pcsx2_widescreen_hint".into(), ws_val.clone());
                opts.insert("lrps2_widescreen_hint".into(), ws_val);
            }
            continue;
        }

        if k == "mupen64plus-next-43screensize" {
            if !has_explicit_mupen_43 {
                opts.insert("mupen64plus-43screensize".into(), v.clone());
            }
            continue;
        }

        if k == "ppsspp_texture_scaling_type" {
            let lower = v.to_lowercase();
            if lower == "off" || lower == "disabled" {
                if !has_explicit_ppsspp_scale_level {
                    opts.insert("ppsspp_texture_scaling_level".into(), "disabled".into());
                }
            } else {
                opts.insert("ppsspp_texture_scaling_type".into(), v.clone());
                if !has_explicit_ppsspp_scale_level {
                    opts.insert("ppsspp_texture_scaling_level".into(), "3x".into());
                }
            }
            continue;
        }

        let normalized_val = match k.as_str() {
            "pcsx2_upscale_multiplier" => match v.as_str() {
                "1" => "1x Native (PS2)".to_string(),
                "2" => "2x Native (~720p)".to_string(),
                "3" => "3x Native (~1080p)".to_string(),
                "4" => "4x Native (~1440p/2K)".to_string(),
                "5" => "5x Native (~1800p/3K)".to_string(),
                "6" => "6x Native (~2160p/4K)".to_string(),
                _ => v.clone(),
            },
            "pcsx2_anisotropic_filtering" => match v.as_str() {
                "0" => "disabled".to_string(),
                "2" => "2x".to_string(),
                "4" => "4x".to_string(),
                "8" => "8x".to_string(),
                "16" => "16x".to_string(),
                _ => v.clone(),
            },
            "pcsx2_widescreen_hint" => match v.as_str() {
                "enabled" => "enabled (16:9)".to_string(),
                _ => v.clone(),
            },
            "dolphin_efb_scale" => match v.as_str() {
                "x1 (640x528)" | "1x Native (640x528)" => "1".to_string(),
                "x2 (1280x1056)" | "2x Native (1280x1056) for 720p" => "2".to_string(),
                "x3 (1920x1584)" | "3x Native (1920x1584) for 1080p" => "3".to_string(),
                "x4 (2560x2112)" | "4x Native (2560x2112) for 1440p" => "4".to_string(),
                _ => v.clone(),
            },
            "dolphin_anti_aliasing" => match v.as_str() {
                "None" => "0".to_string(),
                "2x MSAA" => "1".to_string(),
                "4x MSAA" => "2".to_string(),
                "8x MSAA" => "3".to_string(),
                "2x SSAA" => "4".to_string(),
                "4x SSAA" => "5".to_string(),
                "8x SSAA" => "6".to_string(),
                _ => v.clone(),
            },
            "melonds_touch_mode" => match v.as_str() {
                "Disabled" => "disabled".to_string(),
                _ => v.clone(),
            },
            _ => v.clone(),
        };

        opts.insert(k.clone(), normalized_val.clone());
        if k == "melonds_touch_mode" {
            opts.insert("melondsds_touch_mode".into(), normalized_val.clone());
        }
        if k == "melonds_cursor" {
            opts.insert("melondsds_cursor".into(), normalized_val.clone());
        }
        if k.starts_with("pcsx2_") {
            let lrps2_key = k.replace("pcsx2_", "lrps2_");
            opts.insert(lrps2_key, normalized_val);
        }
    }

    opts
}

/// Resuelve la carpeta `system` de RetroArch a partir de las carpetas de BIOS configuradas
/// y organiza automáticamente las BIOS de PS2 en `pcsx2/bios/` (incluyendo subcarpetas como `PS2/`).
fn resolve_and_sync_system_dir_for(platform: Option<&str>) -> PathBuf {
    let all_bios_folders = {
        let state = lock_state();
        let mut folders = state.settings.bios_folders.clone();
        if folders.is_empty() {
            if let Some(ref b) = state.settings.bios_folder {
                folders.push(b.clone());
            }
        }
        folders
    };

    let sync_bios_files = platform.is_none()
        || platform.is_some_and(|p| {
            p.eq_ignore_ascii_case("PS2")
                || p.eq_ignore_ascii_case("PS1")
                || p.eq_ignore_ascii_case("NEOGEO")
                || p.eq_ignore_ascii_case("DREAMCAST")
                || p.eq_ignore_ascii_case("SATURN")
                || p.eq_ignore_ascii_case("SEGA CD")
                || p.eq_ignore_ascii_case("NDS")
        });

    let default_system_dir = get_binaries_dir().join("RetroArch").join("system");
    let system_dir = if all_bios_folders.len() == 1 {
        let p = PathBuf::from(&all_bios_folders[0]);
        if p.exists() {
            p
        } else {
            default_system_dir
        }
    } else if all_bios_folders.len() > 1 {
        let _ = fs::create_dir_all(&default_system_dir);
        if sync_bios_files {
            for b_folder in &all_bios_folders {
                let src_path = PathBuf::from(b_folder);
                if src_path.exists() && src_path.is_dir() {
                    if let Ok(entries) = fs::read_dir(&src_path) {
                        for entry in entries.flatten() {
                            let path = entry.path();
                            if path.is_file() {
                                if let Some(fname) = path.file_name() {
                                    let dest = default_system_dir.join(fname);
                                    if !dest.exists() {
                                        let _ = fs::copy(&path, &dest);
                                    }
                                }
                            } else if path.is_dir() {
                                if let Some(dname) = path.file_name() {
                                    let dest_sub = default_system_dir.join(dname);
                                    let _ = fs::create_dir_all(&dest_sub);
                                    if let Ok(sub_entries) = fs::read_dir(&path) {
                                        for sub in sub_entries.flatten() {
                                            let sub_path = sub.path();
                                            if sub_path.is_file() {
                                                if let Some(sub_fname) = sub_path.file_name() {
                                                    let sub_dest = dest_sub.join(sub_fname);
                                                    if !sub_dest.exists() {
                                                        let _ = fs::copy(&sub_path, &sub_dest);
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        default_system_dir
    } else {
        default_system_dir
    };

    let _ = fs::create_dir_all(&system_dir);

    // Auto-organizar subcarpeta pcsx2/bios solo cuando aplica a PS2 o en chequeo general de BIOS,
    // evitando recorrer recursivamente toda la carpeta `system/` (caches/shaders) al lanzar N64/SNES/etc.
    let should_sync_ps2 =
        platform.is_none() || platform.is_some_and(|p| p.eq_ignore_ascii_case("PS2"));
    if should_sync_ps2 {
        let pcsx2_bios_dir = system_dir.join("pcsx2").join("bios");
        let _ = fs::create_dir_all(&pcsx2_bios_dir);
        for entry in walkdir::WalkDir::new(&system_dir)
            .max_depth(3)
            .into_iter()
            .filter_map(|e| e.ok())
        {
            let path = entry.path();
            if !path.is_file() || path.starts_with(&pcsx2_bios_dir) {
                continue;
            }
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            let name_lower = name.to_lowercase();
            let file_len = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
            // Una BIOS real de PS2 (.bin/.rom) pesa ~4 MB (>= 2 MB); también copiar .mec/.nvm acompañantes
            let is_ps2_bios = ((name_lower.ends_with(".bin") || name_lower.ends_with(".rom"))
                && file_len >= 2 * 1024 * 1024)
                || name_lower.ends_with(".mec")
                || name_lower.ends_with(".nvm");
            if is_ps2_bios {
                let dest = pcsx2_bios_dir.join(name);
                if !dest.exists() {
                    let _ = fs::copy(path, &dest);
                }
            }
        }
    }

    system_dir
}

/// Elige el driver de video óptimo de RetroArch según la plataforma.
/// N64 (`mupen64plus_next` / GLideN64) y 3DS (`citra`) requieren OpenGL (`glcore`)
/// y no soportan D3D11: arrancar directo en `glcore` evita que RetroArch destruya y
/// reinicialice el contexto de video al abrir y al cerrar el juego.
pub(crate) fn select_video_driver_for_platform(platform: Option<&str>) -> &'static str {
    match platform {
        Some(p) if p.eq_ignore_ascii_case("N64") || p.eq_ignore_ascii_case("3DS") => "glcore",
        _ => "d3d11",
    }
}

fn write_if_changed(path: &Path, content: &str) {
    if let Ok(existing) = fs::read_to_string(path) {
        if existing == content {
            return;
        }
    }
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::write(path, content);
}

#[derive(serde::Serialize, Clone, Debug)]
pub struct BiosCheckResult {
    pub required: bool,
    pub has_bios: bool,
    pub platform: String,
    pub platform_label: String,
    pub expected_files: Vec<String>,
    pub bios_dir: String,
}

fn dir_has_ps2_bios(dir: &Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    walkdir::WalkDir::new(dir)
        .max_depth(2)
        .into_iter()
        .filter_map(|e| e.ok())
        .any(|e| {
            let p = e.path();
            if !p.is_file() {
                return false;
            }
            let lower = p
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_lowercase();
            let len = fs::metadata(p).map(|m| m.len()).unwrap_or(0);
            (lower.ends_with(".bin") || lower.ends_with(".rom")) && len >= 2 * 1024 * 1024
        })
}

fn dir_has_ps1_bios(dir: &Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    walkdir::WalkDir::new(dir)
        .max_depth(2)
        .into_iter()
        .filter_map(|e| e.ok())
        .any(|e| {
            let p = e.path();
            if !p.is_file() {
                return false;
            }
            let lower = p
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_lowercase();
            let len = fs::metadata(p).map(|m| m.len()).unwrap_or(0);
            (lower.starts_with("scph") || lower == "psxonpsp660.bin")
                && lower.ends_with(".bin")
                && (256 * 1024..=1024 * 1024).contains(&len)
        })
}

/// Verifica si la ROM requiere una BIOS obligatoria para su plataforma/core y si ya existe.
pub fn check_bios_for_rom_impl(rom_path: &str) -> BiosCheckResult {
    let Some(info) = crate::platforms::detect_platform(rom_path) else {
        return BiosCheckResult {
            required: false,
            has_bios: true,
            platform: String::new(),
            platform_label: String::new(),
            expected_files: Vec::new(),
            bios_dir: String::new(),
        };
    };

    let active_core = {
        let state = lock_state();
        state
            .settings
            .platform_cores
            .get(info.platform)
            .cloned()
            .unwrap_or_else(|| info.core_name.to_string())
    };
    let core_lower = active_core.to_lowercase();

    match info.platform {
        "PS2" if core_lower == "pcsx2" || core_lower == "lrps2" => {
            let system_dir = resolve_and_sync_system_dir_for(Some("PS2"));
            let pcsx2_bios_dir = system_dir.join("pcsx2").join("bios");
            let has_bios = dir_has_ps2_bios(&pcsx2_bios_dir) || dir_has_ps2_bios(&system_dir);
            BiosCheckResult {
                required: true,
                has_bios,
                platform: "PS2".into(),
                platform_label: "PlayStation 2 (PS2)".into(),
                expected_files: vec![
                    "scph39001.bin (USA)".into(),
                    "scph70012.bin (USA)".into(),
                    "scph70004.bin (EUR)".into(),
                ],
                bios_dir: pcsx2_bios_dir.to_string_lossy().to_string(),
            }
        }
        "PS1" if core_lower.contains("swanstation") || core_lower.contains("beetle") => {
            let system_dir = resolve_and_sync_system_dir_for(Some("PS1"));
            let has_bios = dir_has_ps1_bios(&system_dir);
            BiosCheckResult {
                required: true,
                has_bios,
                platform: "PS1".into(),
                platform_label: "PlayStation (PS1)".into(),
                expected_files: vec![
                    "scph5501.bin (USA)".into(),
                    "scph5500.bin (JPN)".into(),
                    "scph5502.bin (EUR)".into(),
                ],
                bios_dir: system_dir.to_string_lossy().to_string(),
            }
        }
        "NEOGEO" => {
            let system_dir = resolve_and_sync_system_dir_for(Some("NEOGEO"));
            let in_system = system_dir.join("neogeo.zip").is_file();
            let in_rom_dir = Path::new(rom_path)
                .parent()
                .is_some_and(|p| p.join("neogeo.zip").is_file());
            BiosCheckResult {
                required: true,
                has_bios: in_system || in_rom_dir,
                platform: "NEOGEO".into(),
                platform_label: "Neo Geo".into(),
                expected_files: vec!["neogeo.zip".into()],
                bios_dir: system_dir.to_string_lossy().to_string(),
            }
        }
        _ => BiosCheckResult {
            required: false,
            has_bios: true,
            platform: info.platform.into(),
            platform_label: info.platform.into(),
            expected_files: Vec::new(),
            bios_dir: String::new(),
        },
    }
}

pub fn ensure_retroarch(profile_name: &str) -> Result<(PathBuf, PathBuf), String> {
    ensure_retroarch_for_platform(profile_name, None)
}

/// Resuelve el mapeo efectivo para una plataforma dada:
/// 1. Override manual por consola (`platform_overrides`) si existe.
/// 2. Adaptación automática (`auto_console_mapping = true`):
///    - Consolas Nintendo 2D (NES/SNES/GB/GBC/GBA/NDS): `swap_ab_xy = true` + `analog_dpad_mode = "1"` (stick izquierdo como cruceta).
///    - Consolas Nintendo 3D (N64/GameCube/Wii/3DS/Switch): `swap_ab_xy = true` + sticks nativos.
///    - Resto (PS1/PS2/PS3/PSP/Dreamcast/Genesis/Arcade): layout base sin alterar.
/// 3. Fallback: mapeo base tal cual.
pub fn resolve_effective_mapping_for_platform(
    base: &crate::state::models::ControllerMapping,
    platform: Option<&str>,
    auto_console_mapping: bool,
    platform_overrides: &HashMap<String, crate::state::models::ControllerMapping>,
) -> crate::state::models::ControllerMapping {
    let Some(plat_raw) = platform.map(|s| s.trim()).filter(|s| !s.is_empty()) else {
        return base.clone();
    };
    let plat_upper = plat_raw.to_uppercase();

    // 1. Manual per-console override (case-insensitive lookup)
    for (k, v) in platform_overrides {
        if k.trim().eq_ignore_ascii_case(&plat_upper) {
            return v.clone();
        }
    }

    if !auto_console_mapping {
        return base.clone();
    }

    // 2. Smart auto-adaptation by console family
    // Note: ControllerMapping::default() already uses positional RetroPad/SNES layout
    // (B=0 bottom, A=1 right, Y=2 left, X=3 top), so we must NOT force swap_ab_xy = true.
    let mut resolved = base.clone();
    match plat_upper.as_str() {
        "NES" | "SNES" | "SUPER NINTENDO" | "GB" | "GBC" | "GBA" | "GAME BOY"
        | "GAME BOY COLOR" | "GAME BOY ADVANCE" | "NDS" | "NINTENDO DS" | "VIRTUALBOY" => {
            resolved.analog_dpad_mode = "1".into();
        }
        "N64" | "NINTENDO 64" | "GAMECUBE" | "WII" | "NINTENDO WII" | "3DS" | "NINTENDO 3DS"
        | "SWITCH" | "NINTENDO SWITCH" => {
            resolved.analog_dpad_mode = "0".into();
        }
        _ => {}
    }
    resolved
}

fn is_axis_code(val: &str) -> bool {
    let t = val.trim();
    t.starts_with('+') || t.starts_with('-')
}

fn format_binding_pair(player_num: u8, control: &str, raw_val: &str) -> String {
    let val = raw_val.trim();
    if val.is_empty() {
        return String::new();
    }
    if is_axis_code(val) {
        format!(
            "input_player{}_{}_btn = \"nul\"\ninput_player{}_{}_axis = \"{}\"\n",
            player_num, control, player_num, control, val
        )
    } else {
        format!(
            "input_player{}_{}_btn = \"{}\"\ninput_player{}_{}_axis = \"nul\"\n",
            player_num, control, val, player_num, control
        )
    }
}

/// Convierte un `ControllerMapping` (índices HTML5 Gamepad API o ejes `+N`/`-N`)
/// en entradas válidas de `retroarch.cfg` para el jugador `player_num` (1..=4).
/// Separa correctamente `*_btn` de `*_axis` (arreglando L2/R2 y D-Pad en ejes).
pub fn format_retroarch_player_cfg(
    player_num: u8,
    cm: &crate::state::models::ControllerMapping,
) -> String {
    let (btn_a, btn_b, btn_x, btn_y) = if cm.swap_ab_xy {
        (&cm.btn_b, &cm.btn_a, &cm.btn_y, &cm.btn_x)
    } else {
        (&cm.btn_a, &cm.btn_b, &cm.btn_x, &cm.btn_y)
    };

    // Convert HTML5 Gamepad API standard indices to RetroArch XInput indices
    // RetroArch XInput: Start = 6, Select = 7, L3 = 8, R3 = 9, L2 = +4, R2 = +5, Dpad = h0*
    // HTML5 Gamepad API: Select = 8, Start = 9, L3 = 10, R3 = 11, L2 = 6, R2 = 7, Dpad = 12..15
    let start_btn = match cm.btn_start.trim() {
        "9" | "6" | "" => "6",
        "8" | "7" => "7",
        "10" => "8",
        "11" => "9",
        other => other,
    };
    let select_btn = match cm.btn_select.trim() {
        "8" | "7" | "" => "7",
        "9" | "6" => "6",
        "10" => "8",
        "11" => "9",
        other => other,
    };
    let l3_btn = match cm.btn_l3.trim() {
        "10" | "8" | "" => "8",
        "11" | "9" => "9",
        "6" => "6",
        "7" => "7",
        other => other,
    };
    let r3_btn = match cm.btn_r3.trim() {
        "11" | "9" | "" => "9",
        "10" | "8" => "8",
        "6" => "6",
        "7" => "7",
        other => other,
    };
    let l2_val = match cm.btn_l2.trim() {
        "6" | "+4" | "" => "+4",
        other => other,
    };
    let r2_val = match cm.btn_r2.trim() {
        "7" | "+5" | "" => "+5",
        other => other,
    };
    let dpad_up = match cm.dpad_up.trim() {
        "12" | "h0up" | "" => "h0up",
        other => other,
    };
    let dpad_down = match cm.dpad_down.trim() {
        "13" | "h0down" | "" => "h0down",
        other => other,
    };
    let dpad_left = match cm.dpad_left.trim() {
        "14" | "h0left" | "" => "h0left",
        other => other,
    };
    let dpad_right = match cm.dpad_right.trim() {
        "15" | "h0right" | "" => "h0right",
        other => other,
    };

    let mut out = String::new();
    out.push_str(&format_binding_pair(player_num, "a", btn_a));
    out.push_str(&format_binding_pair(player_num, "b", btn_b));
    out.push_str(&format_binding_pair(player_num, "x", btn_x));
    out.push_str(&format_binding_pair(player_num, "y", btn_y));
    out.push_str(&format_binding_pair(player_num, "start", start_btn));
    out.push_str(&format_binding_pair(player_num, "select", select_btn));
    out.push_str(&format_binding_pair(player_num, "l", &cm.btn_l));
    out.push_str(&format_binding_pair(player_num, "r", &cm.btn_r));
    out.push_str(&format_binding_pair(player_num, "l2", l2_val));
    out.push_str(&format_binding_pair(player_num, "r2", r2_val));
    out.push_str(&format_binding_pair(player_num, "l3", l3_btn));
    out.push_str(&format_binding_pair(player_num, "r3", r3_btn));
    out.push_str(&format_binding_pair(player_num, "up", dpad_up));
    out.push_str(&format_binding_pair(player_num, "down", dpad_down));
    out.push_str(&format_binding_pair(player_num, "left", dpad_left));
    out.push_str(&format_binding_pair(player_num, "right", dpad_right));

    out.push_str(&format!(
        "input_player{n}_l_x_plus_axis = \"{lxp}\"\n\
         input_player{n}_l_x_minus_axis = \"{lxm}\"\n\
         input_player{n}_l_y_plus_axis = \"{lyp}\"\n\
         input_player{n}_l_y_minus_axis = \"{lym}\"\n\
         input_player{n}_r_x_plus_axis = \"{rxp}\"\n\
         input_player{n}_r_x_minus_axis = \"{rxm}\"\n\
         input_player{n}_r_y_plus_axis = \"{ryp}\"\n\
         input_player{n}_r_y_minus_axis = \"{rym}\"\n\
         input_player{n}_analog_dpad_mode = \"{adm}\"\n",
        n = player_num,
        lxp = cm.l_stick_x_plus,
        lxm = cm.l_stick_x_minus,
        lyp = cm.l_stick_y_plus,
        lym = cm.l_stick_y_minus,
        rxp = cm.r_stick_x_plus,
        rxm = cm.r_stick_x_minus,
        ryp = cm.r_stick_y_plus,
        rym = cm.r_stick_y_minus,
        adm = cm.analog_dpad_mode,
    ));
    out
}

pub fn ensure_retroarch_for_platform(
    profile_name: &str,
    platform: Option<&str>,
) -> Result<(PathBuf, PathBuf), String> {
    let ra_exe = get_retroarch_exe();
    if !ra_exe.exists() {
        return Err("RetroArch no encontrado. Reinstala la aplicación.".into());
    }

    let safe_profile = profile_name.replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "_");
    let saves_dir = get_data_dir().join("saves").join(&safe_profile);
    let states_dir = get_data_dir().join("states").join(&safe_profile);
    let ra_states_dir = get_data_dir().join("ra_states");
    let ra_screenshots_dir = get_data_dir().join("ra_screenshots");
    let _ = fs::create_dir_all(&ra_states_dir);
    let _ = fs::create_dir_all(&ra_screenshots_dir);

    let system_dir = resolve_and_sync_system_dir_for(platform);
    let video_driver = select_video_driver_for_platform(platform);

    fs::create_dir_all(&saves_dir).map_err(|e| e.to_string())?;
    fs::create_dir_all(&states_dir).map_err(|e| e.to_string())?;
    fs::create_dir_all(&system_dir).map_err(|e| e.to_string())?;

    let saves_str = saves_dir.to_string_lossy().replace('\\', "/");
    let ra_states_str = ra_states_dir.to_string_lossy().replace('\\', "/");
    let ra_screenshots_str = ra_screenshots_dir.to_string_lossy().replace('\\', "/");
    let system_str = system_dir.to_string_lossy().replace('\\', "/");

    let ra_dir = ra_exe.parent().unwrap_or(Path::new("."));
    let core_opts_path = ra_dir.join("retroarch-core-options.cfg");
    let core_opts_str_path = core_opts_path.to_string_lossy().replace('\\', "/");
    let config_dir = ra_dir.join("config");
    let config_dir_str = config_dir.to_string_lossy().replace('\\', "/");

    let (
        audio_driver_str,
        audio_device_str,
        audio_latency_val,
        audio_vol_db,
        video_smooth,
        video_scale_integer,
        aspect_ratio_str,
        all_core_options,
    ) = {
        let state = lock_state();
        let s = &state.settings.graphics;
        let smooth = if s.video_smooth { "true" } else { "false" };
        let integer = if s.video_scale_integer {
            "true"
        } else {
            "false"
        };
        let aspect = match s.aspect_ratio.as_str() {
            "4:3" => "aspect_ratio_index = \"0\"\n",
            "16:9" => "aspect_ratio_index = \"1\"\n",
            "16:10" => "aspect_ratio_index = \"2\"\n",
            _ => "aspect_ratio_index = \"21\"\n",
        };
        let audio_drv = match s.audio_driver.as_str() {
            "wasapi" => "wasapi",
            "dsound" | "directsound" => "dsound",
            _ => "xaudio",
        };
        let dev = if s.audio_device.trim().is_empty() || s.audio_device == "default" {
            String::new()
        } else {
            s.audio_device.clone()
        };
        let latency = if s.audio_latency > 0 {
            s.audio_latency
        } else {
            64
        };
        let vol_pct = if s.audio_volume > 0 {
            s.audio_volume
        } else {
            100
        };
        let vol_db = volume_to_db(vol_pct);

        let opts = build_core_options(&s.core_options);
        (
            audio_drv, dev, latency, vol_db, smooth, integer, aspect, opts,
        )
    };

    let mut full_cfg = format!(
        "menu_driver = \"ozone\"\n\
         input_menu_toggle = \"f1\"\n\
         input_menu_toggle_gamepad_combo = \"0\"\n\
         input_quit_gamepad_combo = \"0\"\n\
         input_enable_hotkey = \"nul\"\n\
         input_toggle_fullscreen = \"f10\"\n\
         input_toggle_fast_forward = \"space\"\n\
         input_hold_fast_forward = \"l\"\n\
         fastforward_ratio = \"0.000000\"\n\
         input_exit_emulator = \"nul\"\n\
         quit_press_twice = \"true\"\n\
         quit_on_close_content = \"2\"\n\
         load_dummy_on_core_shutdown = \"false\"\n\
         menu_pause_libretro = \"true\"\n\
         ozone_menu_color_theme = \"1\"\n\
         menu_framebuffer_opacity = \"0.90\"\n\
         menu_wallpaper_opacity = \"0.85\"\n\
         menu_linear_filter = \"false\"\n\
         quick_menu_show_resume_content = \"true\"\n\
         quick_menu_show_restart_content = \"true\"\n\
         quick_menu_show_close_content = \"true\"\n\
         quick_menu_show_save_load_state = \"true\"\n\
         quick_menu_show_savestate_submenu = \"true\"\n\
         quick_menu_show_controls = \"true\"\n\
         quick_menu_show_options = \"false\"\n\
         quick_menu_show_core_options_flush = \"false\"\n\
         quick_menu_show_cheats = \"false\"\n\
         quick_menu_show_shaders = \"false\"\n\
         quick_menu_show_add_to_favorites = \"false\"\n\
         quick_menu_show_add_to_playlist = \"false\"\n\
         quick_menu_show_set_core_association = \"false\"\n\
         quick_menu_show_reset_core_association = \"false\"\n\
         quick_menu_show_download_thumbnails = \"false\"\n\
         quick_menu_show_save_core_overrides = \"false\"\n\
         quick_menu_show_save_game_overrides = \"false\"\n\
         quick_menu_show_save_content_dir_overrides = \"false\"\n\
         quick_menu_show_information = \"false\"\n\
         quick_menu_show_start_recording = \"false\"\n\
         quick_menu_show_start_streaming = \"false\"\n\
         quick_menu_show_take_screenshot = \"false\"\n\
         quick_menu_show_undo_save_load_state = \"false\"\n\
         quick_menu_show_replay = \"false\"\n\
         menu_show_load_core = \"false\"\n\
         menu_show_load_content = \"false\"\n\
         menu_show_load_disc = \"false\"\n\
         menu_show_dump_disc = \"false\"\n\
         menu_show_online_updater = \"false\"\n\
         menu_show_core_updater = \"false\"\n\
         menu_show_information = \"false\"\n\
         menu_show_configurations = \"false\"\n\
         menu_show_help = \"false\"\n\
         menu_show_quit_retroarch = \"true\"\n\
         menu_show_restart_retroarch = \"false\"\n\
         menu_show_reboot = \"false\"\n\
         menu_show_shutdown = \"false\"\n\
         content_show_favorites = \"false\"\n\
         content_show_images = \"false\"\n\
         content_show_music = \"false\"\n\
         content_show_video = \"false\"\n\
         content_show_netplay = \"false\"\n\
         content_show_history = \"false\"\n\
         content_show_explore = \"false\"\n\
         content_show_playlists = \"false\"\n\
         settings_show_drivers = \"false\"\n\
         settings_show_video = \"false\"\n\
         settings_show_audio = \"false\"\n\
         settings_show_input = \"false\"\n\
         settings_show_latency = \"false\"\n\
         settings_show_core = \"false\"\n\
         settings_show_configuration = \"false\"\n\
         settings_show_saving = \"false\"\n\
         settings_show_logging = \"false\"\n\
         settings_show_frame_throttle = \"false\"\n\
         settings_show_recording = \"false\"\n\
         settings_show_onscreen_display = \"false\"\n\
         settings_show_user_interface = \"false\"\n\
         settings_show_ai_service = \"false\"\n\
         settings_show_accessibility = \"false\"\n\
         settings_show_power_management = \"false\"\n\
         settings_show_network = \"false\"\n\
         settings_show_playlists = \"false\"\n\
         settings_show_achievements = \"false\"\n\
         network_cmd_enable = \"true\"\n\
         network_cmd_port = \"55355\"\n\
         pause_nonactive = \"false\"\n\
         input_auto_mouse_grab = \"false\"\n\
         cursor_hide_fullscreen = \"true\"\n\
         cursor_hide_delay = \"2000000\"\n\
         video_fullscreen = \"true\"\n\
         video_windowed_fullscreen = \"true\"\n\
         video_window_show_decorations = \"true\"\n\
         video_borderless = \"true\"\n\
         video_fullscreen_x = \"0\"\n\
         video_fullscreen_y = \"0\"\n\
         video_vsync = \"true\"\n\
         video_driver = \"{}\"\n\
         audio_enable = \"true\"\n\
         audio_driver = \"{}\"\n\
         audio_wasapi_exclusive_mode = \"false\"\n\
         audio_wasapi_float_format = \"false\"\n\
         audio_device = \"{}\"\n\
         audio_out_rate = \"48000\"\n\
         audio_latency = \"{}\"\n\
         audio_sync = \"true\"\n\
         audio_rate_control = \"true\"\n\
         audio_volume = \"{:.2}\"\n\
         audio_mixer_volume = \"0.0\"\n\
         audio_mute_enable = \"false\"\n\
         audio_mixer_mute_enable = \"false\"\n\
         savestate_auto_load = \"true\"\n\
         savestate_auto_save = \"false\"\n\
         savestate_auto_index = \"false\"\n\
         savestate_thumbnail_enable = \"true\"\n\
         savestate_file_compression = \"false\"\n\
         save_file_compression = \"false\"\n\
         autosave_interval = \"10\"\n\
         block_sram_overwrite = \"true\"\n\
         savefiles_in_content_dir = \"false\"\n\
         savestates_in_content_dir = \"false\"\n\
         sort_savefiles_enable = \"true\"\n\
         sort_savestates_enable = \"false\"\n\
         config_save_on_exit = \"false\"\n\
         global_core_options = \"true\"\n\
         core_options_path = \"{}\"\n\
         rgui_config_directory = \"{}\"\n\
         auto_overrides_enable = \"true\"\n\
         core_option_category_enable = \"false\"\n\
         system_directory = \"{}\"\n\
         savefile_directory = \"{}\"\n\
         savestate_directory = \"{}\"\n\
         screenshot_directory = \"{}\"\n\
         auto_screenshot_filename = \"true\"\n\
         screenshots_in_content_dir = \"false\"\n\
         sort_screenshots_enable = \"false\"\n\
         notification_show_screenshot = \"false\"\n\
         notification_show_screenshot_flash = \"0\"\n\
         notification_show_screenshot_duration = \"0\"\n",
        video_driver,
        audio_driver_str,
        audio_device_str,
        audio_latency_val,
        audio_vol_db,
        core_opts_str_path,
        config_dir_str,
        system_str,
        saves_str,
        ra_states_str,
        ra_screenshots_str
    );

    full_cfg.push_str(&format!(
        "video_smooth = \"{}\"\n\
         video_scale_integer = \"{}\"\n\
         {}",
        video_smooth, video_scale_integer, aspect_ratio_str
    ));

    let cheevos_cfg = {
        let state = lock_state();
        if let Some(profile) = state
            .settings
            .profiles
            .iter()
            .find(|p| p.name == profile_name)
        {
            // Nota: RetroArch exige el token en su cfg para los logros; queda en
            // binaries/RetroArch/retroarch.cfg (no versionado, solo disco local).
            let token = crate::state::secrets::reveal_opt(&profile.ra_token);
            if let (Some(username), Some(token)) = (&profile.ra_username, token.as_ref()) {
                let hardcore = if profile.cheevos_hardcore {
                    "true"
                } else {
                    "false"
                };
                Some(format!(
                    "cheevos_enable = \"true\"\n\
                     cheevos_username = \"{}\"\n\
                     cheevos_token = \"{}\"\n\
                     cheevos_hardcore_mode_enable = \"{}\"\n\
                     cheevos_badges_enable = \"true\"\n\
                     cheevos_verbose_enable = \"true\"\n\
                     cheevos_richpresence_enable = \"true\"\n\
                     cheevos_visibility_unlock = \"true\"\n\
                     cheevos_visibility_summary = \"1\"\n\
                     cheevos_unlock_sound_enable = \"true\"\n",
                    username, token, hardcore
                ))
            } else {
                None
            }
        } else {
            None
        }
    };

    if let Some(cheevos) = cheevos_cfg {
        full_cfg.push_str(&cheevos);
    }

    // Controller mappings from settings (Players 1..4 + auto console adaptation / overrides)
    let ctrl_cfg = {
        let state = lock_state();
        let auto_console = state.settings.auto_console_mapping;
        let overrides = &state.settings.platform_controller_overrides;
        let p1_base = state
            .settings
            .player_mappings
            .get(&1)
            .unwrap_or(&state.settings.controller_mapping);
        let deadzone = (p1_base.deadzone_pct.clamp(5, 50) as f32) / 100.0;

        let mut cfg = format!(
            "input_joypad_driver = \"xinput\"\n\
             input_autodetect_enable = \"false\"\n\
             input_max_users = \"4\"\n\
             input_axis_threshold = \"{:.2}\"\n",
            deadzone
        );

        for player_num in 1u8..=4u8 {
            cfg.push_str(&format!(
                "input_player{}_joypad_index = \"{}\"\n",
                player_num,
                player_num - 1
            ));
            let base =
                state
                    .settings
                    .player_mappings
                    .get(&player_num)
                    .unwrap_or(if player_num == 1 {
                        &state.settings.controller_mapping
                    } else {
                        p1_base
                    });
            let effective =
                resolve_effective_mapping_for_platform(base, platform, auto_console, overrides);
            cfg.push_str(&format_retroarch_player_cfg(player_num, &effective));
        }
        cfg
    };
    full_cfg.push_str(&ctrl_cfg);

    let cfg_path = ra_dir.join("retroarch.cfg");
    let _ = fs::write(&cfg_path, &full_cfg);

    let mut core_opts_lines = Vec::new();
    for (k, v) in &all_core_options {
        core_opts_lines.push(format!("{} = \"{}\"", k, v));
    }
    let core_opts_content = core_opts_lines.join("\n");

    // Write global retroarch-core-options.cfg in root and config folder (only when changed)
    write_if_changed(&core_opts_path, &core_opts_content);
    write_if_changed(
        &config_dir.join("retroarch-core-options.cfg"),
        &core_opts_content,
    );

    // Write per-core options files so RetroArch will load them regardless of core options mode
    let core_folders = [
        ("Citra", "Citra", true),
        ("Citra", "citra", true),
        ("Citra Canario", "Citra Canario", true),
        (
            "Citra Canary/Experimental",
            "Citra Canary/Experimental",
            true,
        ),
        ("Citra", "citra_libretro", true),
        ("citra_libretro", "citra_libretro", true),
        ("PCSX2", "PCSX2", false),
        ("LRPS2", "LRPS2", false),
        ("Dolphin", "Dolphin", false),
        ("dolphin-emu", "dolphin-emu", false),
        ("PPSSPP", "PPSSPP", false),
        ("PCSX-ReARMed", "PCSX-ReARMed", false),
        ("Mupen64Plus-Next", "Mupen64Plus-Next", false),
        ("melonDS", "melonDS", true),
        ("melonDS", "melonds", true),
        ("melonDS", "melonds_libretro", true),
        ("melonds_libretro", "melonds_libretro", true),
        ("melonDS DS", "melonDS DS", true),
        ("DeSmuME", "DeSmuME", true),
        ("DeSmuME", "desmume", true),
        ("DeSmuME", "desmume_libretro", true),
        ("desmume_libretro", "desmume_libretro", true),
        ("FinalBurn Neo", "FinalBurn Neo", false),
        ("FBNeo", "FBNeo", false),
        ("FBNeo", "fbneo", false),
    ];

    let touch_core_override = "cursor_hide_fullscreen = \"false\"\ncursor_hide_delay = \"0\"\ninput_auto_mouse_grab = \"false\"\n";

    for (dir_name, file_name, is_touch) in core_folders {
        let dir = config_dir.join(dir_name);
        write_if_changed(&dir.join(format!("{}.opt", file_name)), &core_opts_content);
        if is_touch {
            write_if_changed(&dir.join(format!("{}.cfg", file_name)), touch_core_override);
        }
    }

    Ok((ra_exe, cfg_path))
}

pub fn clear_stale_autos() {
    let ra_states_dir = get_data_dir().join("ra_states");
    if let Ok(entries) = fs::read_dir(&ra_states_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
                if name.ends_with(".auto") || name.ends_with(".auto.png") {
                    let _ = fs::remove_file(&path);
                }
            }
        }
    }
}

use std::sync::atomic::{AtomicU32, Ordering};
use tauri::{AppHandle, Emitter};

pub static NETPLAY_PID: AtomicU32 = AtomicU32::new(0);

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct NetplaySession {
    pub session_id: String,
    pub address: String,
    pub port: u16,
    pub is_host: bool,
    pub pid: u32,
    pub rom_crc32: Option<String>,
}

/// Calcula el CRC32 (hex en mayúsculas) de una ROM de hasta 150MB para emparejar ROMs en Netplay.
pub fn compute_rom_crc32(rom_path: &Path) -> Option<String> {
    let (crc, _, _) =
        crate::metadata::screenscraper::compute_file_hashes(rom_path, 150 * 1024 * 1024);
    crc
}

fn write_netplay_append_cfg(is_host: bool) -> Option<PathBuf> {
    let dir = crate::state::storage::get_data_dir();
    let _ = fs::create_dir_all(&dir);
    let path = dir.join(if is_host {
        "netplay_host.cfg"
    } else {
        "netplay_client.cfg"
    });
    let content = if is_host {
        "netplay_start_as_spectator = \"false\"\n\
         netplay_max_connections = \"4\"\n\
         input_max_users = \"4\"\n\
         netplay_input_latency_frames_min = \"1\"\n\
         netplay_input_latency_frames_range = \"2\"\n"
    } else {
        "netplay_start_as_spectator = \"false\"\n\
         netplay_request_device_p1 = \"false\"\n\
         netplay_request_device_p2 = \"true\"\n\
         input_max_users = \"4\"\n\
         netplay_input_latency_frames_min = \"1\"\n\
         netplay_input_latency_frames_range = \"2\"\n"
    };
    fs::write(&path, content).ok()?;
    Some(path)
}

fn get_local_ip() -> String {
    use std::net::UdpSocket;
    if let Ok(socket) = UdpSocket::bind("0.0.0.0:0") {
        if socket.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = socket.local_addr() {
                return addr.ip().to_string();
            }
        }
    }
    "127.0.0.1".to_string()
}

fn emit_netplay_game_started(app: &AppHandle, rom_path: &str) {
    let (game_id, game_name, game_platform) = {
        let state = lock_state();
        if let Some(g) = state.games.iter().find(|g| g.rom_path == rom_path) {
            (
                g.id.clone(),
                g.display_name.clone().unwrap_or_else(|| g.name.clone()),
                g.platform.clone(),
            )
        } else {
            let fallback_title = Path::new(rom_path)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("RetroArch")
                .to_string();
            (String::new(), fallback_title, String::new())
        }
    };
    let _ = app.emit(
        "game-started",
        serde_json::json!({
            "game_id": game_id,
            "title": game_name,
            "platform": game_platform,
        }),
    );
}

pub fn launch_netplay_host(
    app: AppHandle,
    core_name: String,
    rom_path: String,
    port: u16,
) -> Result<NetplaySession, String> {
    let profile_name = {
        let state = lock_state();
        let name = state.settings.current_profile.trim().to_string();
        if name.is_empty() {
            "Player 1".to_string()
        } else {
            name
        }
    };
    let (ra_exe, cfg_path) = ensure_retroarch(&profile_name)?;
    let core_path = crate::emulator::ensure_core(&core_name)?;

    let session_id = format!("gfx-{}", &uuid::Uuid::new_v4().to_string()[..8]);
    let address = get_local_ip();
    let rom_crc32 = compute_rom_crc32(Path::new(&rom_path));

    let mut cmd = std::process::Command::new(&ra_exe);
    cmd.arg("-c")
        .arg(&cfg_path)
        .arg("-L")
        .arg(&core_path)
        .arg("-H")
        .arg(format!("--port={}", port))
        .arg(format!("--nick={}", profile_name));
    if let Some(append_cfg) = write_netplay_append_cfg(true) {
        cmd.arg("--appendconfig").arg(append_cfg);
    }
    cmd.arg(&rom_path);

    let child = cmd
        .spawn()
        .map_err(|e| format!("Error launching RetroArch netplay: {}", e))?;
    let pid = child.id();
    NETPLAY_PID.store(pid, Ordering::SeqCst);
    emit_netplay_game_started(&app, &rom_path);

    let session = NetplaySession {
        session_id,
        address,
        port,
        is_host: true,
        pid,
        rom_crc32,
    };

    let session_for_emit = session.clone();
    let rom_path_for_emit = rom_path.clone();
    std::thread::spawn(move || {
        let mut child = child;
        let _ = child.wait();
        NETPLAY_PID.store(0, Ordering::SeqCst);
        let _ = app.emit("retroarch-exited", &rom_path_for_emit);
        let _ = app.emit("netplay-session-ended", &session_for_emit);
    });

    Ok(session)
}

pub fn launch_netplay_client(
    app: AppHandle,
    core_name: String,
    rom_path: String,
    address: String,
    port: u16,
    session_id: String,
) -> Result<NetplaySession, String> {
    let profile_name = {
        let state = lock_state();
        let name = state.settings.current_profile.trim().to_string();
        if name.is_empty() {
            "Player 2".to_string()
        } else {
            name
        }
    };
    let (ra_exe, cfg_path) = ensure_retroarch(&profile_name)?;
    let core_path = crate::emulator::ensure_core(&core_name)?;

    let mut cmd = std::process::Command::new(&ra_exe);
    cmd.arg("-c")
        .arg(&cfg_path)
        .arg("-L")
        .arg(&core_path)
        .arg("-C")
        .arg(address.trim())
        .arg(format!("--port={}", port))
        .arg(format!("--nick={}", profile_name));
    if let Some(append_cfg) = write_netplay_append_cfg(false) {
        cmd.arg("--appendconfig").arg(append_cfg);
    }
    cmd.arg(&rom_path);

    let child = cmd
        .spawn()
        .map_err(|e| format!("Error joining RetroArch netplay: {}", e))?;
    let pid = child.id();
    NETPLAY_PID.store(pid, Ordering::SeqCst);
    emit_netplay_game_started(&app, &rom_path);

    let session = NetplaySession {
        session_id,
        address,
        port,
        is_host: false,
        pid,
        rom_crc32: None,
    };

    let session_for_emit = session.clone();
    let rom_path_for_emit = rom_path.clone();
    std::thread::spawn(move || {
        let mut child = child;
        let _ = child.wait();
        NETPLAY_PID.store(0, Ordering::SeqCst);
        let _ = app.emit("retroarch-exited", &rom_path_for_emit);
        let _ = app.emit("netplay-session-ended", &session_for_emit);
    });

    Ok(session)
}

pub fn stop_netplay() -> Result<(), String> {
    let pid = NETPLAY_PID.load(Ordering::SeqCst);
    NETPLAY_PID.store(0, Ordering::SeqCst);
    if pid > 0 {
        #[cfg(target_os = "windows")]
        {
            let _ = std::process::Command::new("taskkill")
                .args(["/F", "/T", "/PID", &pid.to_string()])
                .output();
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = std::process::Command::new("kill")
                .args(["-9", &pid.to_string()])
                .output();
        }
    }
    Ok(())
}

#[cfg(test)]
mod retroarch_perf_tests {
    use super::*;

    #[test]
    fn selects_glcore_for_n64_and_3ds_and_d3d11_otherwise() {
        assert_eq!(select_video_driver_for_platform(Some("N64")), "glcore");
        assert_eq!(select_video_driver_for_platform(Some("n64")), "glcore");
        assert_eq!(select_video_driver_for_platform(Some("3DS")), "glcore");
        assert_eq!(select_video_driver_for_platform(Some("SNES")), "d3d11");
        assert_eq!(select_video_driver_for_platform(Some("PS2")), "d3d11");
        assert_eq!(select_video_driver_for_platform(None), "d3d11");
    }

    #[test]
    fn write_if_changed_skips_identical_content() {
        let tmp = std::env::temp_dir().join("ngp_write_if_changed_test");
        let _ = fs::remove_dir_all(&tmp);
        let file = tmp.join("sub").join("core.opt");
        write_if_changed(&file, "a = \"1\"\n");
        assert_eq!(fs::read_to_string(&file).unwrap(), "a = \"1\"\n");
        let mtime1 = fs::metadata(&file).unwrap().modified().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(25));
        write_if_changed(&file, "a = \"1\"\n");
        let mtime2 = fs::metadata(&file).unwrap().modified().unwrap();
        assert_eq!(mtime1, mtime2);
        write_if_changed(&file, "a = \"2\"\n");
        assert_eq!(fs::read_to_string(&file).unwrap(), "a = \"2\"\n");
        let _ = fs::remove_dir_all(&tmp);
    }
}
