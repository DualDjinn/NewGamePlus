use super::retroarch::{check_retroarch, resolve_effective_mapping_for_platform};
use super::standalone::{get_azahar_exe, get_eden_exe, get_rpcs3_exe};
use crate::state::lock_state;
use crate::state::models::ControllerMapping;
use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Serialize, Clone, Debug)]
pub struct EmulatorSyncEntry {
    pub id: String,
    pub label: String,
    pub available: bool,
    pub synced: bool,
    pub config_path: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
pub struct ControllerSyncStatus {
    pub emulators: Vec<EmulatorSyncEntry>,
}

fn find_qt_config(exe: &Path, appdata_folders: &[&str]) -> Option<PathBuf> {
    if let Some(dir) = exe.parent() {
        let portable = dir.join("user").join("config").join("qt-config.ini");
        if portable.is_file() {
            return Some(portable);
        }
    }
    if let Ok(appdata) = std::env::var("APPDATA") {
        for folder in appdata_folders {
            let roaming = PathBuf::from(&appdata)
                .join(folder)
                .join("config")
                .join("qt-config.ini");
            if roaming.is_file() {
                return Some(roaming);
            }
        }
    }
    // If exe exists, allow creating portable qt-config.ini
    if exe.is_file() {
        if let Some(dir) = exe.parent() {
            return Some(dir.join("user").join("config").join("qt-config.ini"));
        }
    }
    None
}

fn find_rpcs3_input_config() -> Option<PathBuf> {
    let exe = get_rpcs3_exe();
    let dir = exe.parent()?;
    let default_yml = dir
        .join("config")
        .join("input_configs")
        .join("global")
        .join("Default.yml");
    if default_yml.is_file() {
        return Some(default_yml);
    }
    let legacy = dir.join("config").join("config_input.yml");
    if legacy.is_file() {
        return Some(legacy);
    }
    if exe.is_file() {
        return Some(default_yml);
    }
    None
}

/// Surgically updates keys inside an INI `[section]` without clobbering unrelated keys.
pub fn patch_ini_section(content: &str, section: &str, updates: &[(&str, String)]) -> String {
    let section_header = format!("[{}]", section);
    let line_ending = if content.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let mut in_section = false;
    let mut seen_section = false;
    let mut updated_keys = HashSet::new();
    let mut out: Vec<String> = Vec::new();

    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            if in_section {
                for (k, v) in updates {
                    if !updated_keys.contains(*k) {
                        out.push(format!("{}={}", k, v));
                        updated_keys.insert(*k);
                    }
                }
            }
            in_section = trimmed.eq_ignore_ascii_case(&section_header);
            if in_section {
                seen_section = true;
            }
            out.push(line.to_string());
            continue;
        }

        if in_section {
            if let Some((key, _)) = line.split_once('=') {
                let k_trim = key.trim();
                if let Some((_, new_val)) = updates.iter().find(|(uk, _)| *uk == k_trim) {
                    out.push(format!("{}={}", k_trim, new_val));
                    updated_keys.insert(k_trim);
                    continue;
                }
            }
        }
        out.push(line.to_string());
    }

    if in_section {
        for (k, v) in updates {
            if !updated_keys.contains(*k) {
                out.push(format!("{}={}", k, v));
            }
        }
    } else if !seen_section {
        if !out.is_empty() && !out.last().is_some_and(|l| l.is_empty()) {
            out.push(String::new());
        }
        out.push(section_header);
        for (k, v) in updates {
            out.push(format!("{}={}", k, v));
        }
    }

    let mut result = out.join(line_ending);
    if !result.ends_with(line_ending) {
        result.push_str(line_ending);
    }
    result
}

/// Converts a mapping code (HTML5 index or `+N`/`-N` axis) to SDL button/axis string used by Qt emulators (Azahar / Eden).
fn to_sdl_binding(code: &str, default_sdl: &str) -> String {
    let c = code.trim();
    if c.is_empty() {
        return default_sdl.to_string();
    }
    if let Some(axis_str) = c.strip_prefix('+') {
        if let Ok(a) = axis_str.parse::<u32>() {
            return format!("\"engine:sdl,port:0,axis:{},direction:+,threshold:0.5\"", a);
        }
    }
    if let Some(axis_str) = c.strip_prefix('-') {
        if let Ok(a) = axis_str.parse::<u32>() {
            return format!("\"engine:sdl,port:0,axis:{},direction:-,threshold:0.5\"", a);
        }
    }
    // Map HTML5 standard indices to SDL GameController button numbers
    let sdl_btn = match c {
        "0" => "button:0",
        "1" => "button:1",
        "2" => "button:2",
        "3" => "button:3",
        "4" => "button:9",  // LB -> SDL_CONTROLLER_BUTTON_LEFTSHOULDER
        "5" => "button:10", // RB -> SDL_CONTROLLER_BUTTON_RIGHTSHOULDER
        "6" => return "\"engine:sdl,port:0,axis:4,direction:+,threshold:0.5\"".into(), // LT
        "7" => return "\"engine:sdl,port:0,axis:5,direction:+,threshold:0.5\"".into(), // RT
        "8" => "button:4",  // Back / Select
        "9" => "button:6",  // Start
        "10" => "button:7", // L3
        "11" => "button:8", // R3
        "12" => "button:11", // Dpad Up
        "13" => "button:12", // Dpad Down
        "14" => "button:13", // Dpad Left
        "15" => "button:14", // Dpad Right
        other => return format!("\"engine:sdl,port:0,button:{}\"", other),
    };
    format!("\"engine:sdl,port:0,{}\"", sdl_btn)
}

fn parse_axis_index(code: &str, fallback: u32) -> u32 {
    code.trim()
        .trim_start_matches(['+', '-'])
        .parse::<u32>()
        .unwrap_or(fallback)
}

/// Returns `true` if the INI `[Controls]` section already contains an SDL binding with a hardware
/// `guid:` under `key_prefix` (written natively by Eden / Azahar). Overwriting those bindings with
/// generic `engine:sdl,port:0,...` strings strips the `guid:` and breaks controller input until
/// the user re-selects the device inside the emulator.
fn has_configured_sdl_guid(ini_content: &str, key_prefix: &str) -> bool {
    let mut in_controls = false;
    for line in ini_content.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            in_controls = trimmed.eq_ignore_ascii_case("[Controls]");
            continue;
        }
        if !in_controls {
            continue;
        }
        if let Some((key, val)) = trimmed.split_once('=') {
            if key.trim().starts_with(key_prefix)
                && val.contains("engine:sdl")
                && val.contains("guid:")
            {
                return true;
            }
        }
    }
    false
}

/// Syncs controller mapping to Azahar (3DS) `qt-config.ini`.
pub fn sync_azahar_controls_to(path: &Path, cm: &ControllerMapping) -> Result<(), String> {
    let existing = fs::read_to_string(path).unwrap_or_default();
    if has_configured_sdl_guid(&existing, "profiles\\") {
        return Ok(());
    }

    let (a, b, x, y) = if cm.swap_ab_xy {
        (&cm.btn_b, &cm.btn_a, &cm.btn_y, &cm.btn_x)
    } else {
        (&cm.btn_a, &cm.btn_b, &cm.btn_x, &cm.btn_y)
    };
    let dz = (cm.deadzone_pct.clamp(5, 50) as f32) / 100.0;
    let lx = parse_axis_index(&cm.l_stick_x_plus, 0);
    let ly = parse_axis_index(&cm.l_stick_y_plus, 1);
    let rx = parse_axis_index(&cm.r_stick_x_plus, 2);
    let ry = parse_axis_index(&cm.r_stick_y_plus, 3);

    let updates: Vec<(&str, String)> = vec![
        (
            "profiles\\1\\button_a",
            to_sdl_binding(a, "\"engine:sdl,port:0,button:1\""),
        ),
        (
            "profiles\\1\\button_b",
            to_sdl_binding(b, "\"engine:sdl,port:0,button:0\""),
        ),
        (
            "profiles\\1\\button_x",
            to_sdl_binding(x, "\"engine:sdl,port:0,button:3\""),
        ),
        (
            "profiles\\1\\button_y",
            to_sdl_binding(y, "\"engine:sdl,port:0,button:2\""),
        ),
        (
            "profiles\\1\\button_l",
            to_sdl_binding(&cm.btn_l, "\"engine:sdl,port:0,button:9\""),
        ),
        (
            "profiles\\1\\button_r",
            to_sdl_binding(&cm.btn_r, "\"engine:sdl,port:0,button:10\""),
        ),
        (
            "profiles\\1\\button_zl",
            to_sdl_binding(
                &cm.btn_l2,
                "\"engine:sdl,port:0,axis:4,direction:+,threshold:0.5\"",
            ),
        ),
        (
            "profiles\\1\\button_zr",
            to_sdl_binding(
                &cm.btn_r2,
                "\"engine:sdl,port:0,axis:5,direction:+,threshold:0.5\"",
            ),
        ),
        (
            "profiles\\1\\button_start",
            to_sdl_binding(&cm.btn_start, "\"engine:sdl,port:0,button:6\""),
        ),
        (
            "profiles\\1\\button_select",
            to_sdl_binding(&cm.btn_select, "\"engine:sdl,port:0,button:4\""),
        ),
        (
            "profiles\\1\\button_up",
            to_sdl_binding(&cm.dpad_up, "\"engine:sdl,port:0,button:11\""),
        ),
        (
            "profiles\\1\\button_down",
            to_sdl_binding(&cm.dpad_down, "\"engine:sdl,port:0,button:12\""),
        ),
        (
            "profiles\\1\\button_left",
            to_sdl_binding(&cm.dpad_left, "\"engine:sdl,port:0,button:13\""),
        ),
        (
            "profiles\\1\\button_right",
            to_sdl_binding(&cm.dpad_right, "\"engine:sdl,port:0,button:14\""),
        ),
        (
            "profiles\\1\\circle_pad",
            format!(
                "\"engine:sdl,port:0,axis_x:{},axis_y:{},deadzone:{:.2}\"",
                lx, ly, dz
            ),
        ),
        (
            "profiles\\1\\c_stick",
            format!(
                "\"engine:sdl,port:0,axis_x:{},axis_y:{},deadzone:{:.2}\"",
                rx, ry, dz
            ),
        ),
    ];

    let patched = patch_ini_section(&existing, "Controls", &updates);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(path, patched).map_err(|e| e.to_string())
}

/// Syncs controller mapping to Eden (Switch) `qt-config.ini`.
pub fn sync_eden_controls_to(path: &Path, cm: &ControllerMapping) -> Result<(), String> {
    let existing = fs::read_to_string(path).unwrap_or_default();
    if has_configured_sdl_guid(&existing, "player_0_") {
        return Ok(());
    }

    let (a, b, x, y) = if cm.swap_ab_xy {
        (&cm.btn_b, &cm.btn_a, &cm.btn_y, &cm.btn_x)
    } else {
        (&cm.btn_a, &cm.btn_b, &cm.btn_x, &cm.btn_y)
    };
    let dz = (cm.deadzone_pct.clamp(5, 50) as f32) / 100.0;
    let lx = parse_axis_index(&cm.l_stick_x_plus, 0);
    let ly = parse_axis_index(&cm.l_stick_y_plus, 1);
    let rx = parse_axis_index(&cm.r_stick_x_plus, 2);
    let ry = parse_axis_index(&cm.r_stick_y_plus, 3);

    let updates: Vec<(&str, String)> = vec![
        (
            "player_0_button_a",
            to_sdl_binding(a, "\"engine:sdl,port:0,button:1\""),
        ),
        (
            "player_0_button_b",
            to_sdl_binding(b, "\"engine:sdl,port:0,button:0\""),
        ),
        (
            "player_0_button_x",
            to_sdl_binding(x, "\"engine:sdl,port:0,button:3\""),
        ),
        (
            "player_0_button_y",
            to_sdl_binding(y, "\"engine:sdl,port:0,button:2\""),
        ),
        (
            "player_0_button_l",
            to_sdl_binding(&cm.btn_l, "\"engine:sdl,port:0,button:9\""),
        ),
        (
            "player_0_button_r",
            to_sdl_binding(&cm.btn_r, "\"engine:sdl,port:0,button:10\""),
        ),
        (
            "player_0_button_zl",
            to_sdl_binding(
                &cm.btn_l2,
                "\"engine:sdl,port:0,axis:4,direction:+,threshold:0.5\"",
            ),
        ),
        (
            "player_0_button_zr",
            to_sdl_binding(
                &cm.btn_r2,
                "\"engine:sdl,port:0,axis:5,direction:+,threshold:0.5\"",
            ),
        ),
        (
            "player_0_button_lstick",
            to_sdl_binding(&cm.btn_l3, "\"engine:sdl,port:0,button:7\""),
        ),
        (
            "player_0_button_rstick",
            to_sdl_binding(&cm.btn_r3, "\"engine:sdl,port:0,button:8\""),
        ),
        (
            "player_0_button_plus",
            to_sdl_binding(&cm.btn_start, "\"engine:sdl,port:0,button:6\""),
        ),
        (
            "player_0_button_minus",
            to_sdl_binding(&cm.btn_select, "\"engine:sdl,port:0,button:4\""),
        ),
        (
            "player_0_button_dup",
            to_sdl_binding(&cm.dpad_up, "\"engine:sdl,port:0,button:11\""),
        ),
        (
            "player_0_button_ddown",
            to_sdl_binding(&cm.dpad_down, "\"engine:sdl,port:0,button:12\""),
        ),
        (
            "player_0_button_dleft",
            to_sdl_binding(&cm.dpad_left, "\"engine:sdl,port:0,button:13\""),
        ),
        (
            "player_0_button_dright",
            to_sdl_binding(&cm.dpad_right, "\"engine:sdl,port:0,button:14\""),
        ),
        (
            "player_0_lstick",
            format!(
                "\"engine:sdl,port:0,axis_x:{},axis_y:{},deadzone:{:.2}\"",
                lx, ly, dz
            ),
        ),
        (
            "player_0_rstick",
            format!(
                "\"engine:sdl,port:0,axis_x:{},axis_y:{},deadzone:{:.2}\"",
                rx, ry, dz
            ),
        ),
    ];

    let patched = patch_ini_section(&existing, "Controls", &updates);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(path, patched).map_err(|e| e.to_string())
}

fn to_rpcs3_xinput_name(code: &str, fallback: &str) -> String {
    match code.trim() {
        "0" => "A".into(),
        "1" => "B".into(),
        "2" => "X".into(),
        "3" => "Y".into(),
        "4" => "LB".into(),
        "5" => "RB".into(),
        "6" | "+4" => "LT".into(),
        "7" | "+5" => "RT".into(),
        "8" => "Back".into(),
        "9" => "Start".into(),
        "10" => "LS".into(),
        "11" => "RS".into(),
        "12" | "h0up" => "Pad Up".into(),
        "13" | "h0down" => "Pad Down".into(),
        "14" | "h0left" => "Pad Left".into(),
        "15" | "h0right" => "Pad Right".into(),
        _ => fallback.into(),
    }
}

/// Patches key-value pairs inside a nested YAML block under `Player 1 Input:`.
pub fn sync_rpcs3_controls_to(path: &Path, cm: &ControllerMapping) -> Result<(), String> {
    // In PS3: Cross = South (RetroPad B), Circle = East (RetroPad A), Square = West (Y), Triangle = North (X)
    let (circle, cross, triangle, square) = if cm.swap_ab_xy {
        (&cm.btn_b, &cm.btn_a, &cm.btn_y, &cm.btn_x)
    } else {
        (&cm.btn_a, &cm.btn_b, &cm.btn_x, &cm.btn_y)
    };

    // RPCS3 deadzone scale: 0..32767
    let rpcs3_dz = ((cm.deadzone_pct.clamp(5, 50) as u32) * 32767 / 100).to_string();

    let updates: Vec<(&str, String)> = vec![
        ("Cross", to_rpcs3_xinput_name(cross, "A")),
        ("Circle", to_rpcs3_xinput_name(circle, "B")),
        ("Square", to_rpcs3_xinput_name(square, "X")),
        ("Triangle", to_rpcs3_xinput_name(triangle, "Y")),
        ("L1", to_rpcs3_xinput_name(&cm.btn_l, "LB")),
        ("R1", to_rpcs3_xinput_name(&cm.btn_r, "RB")),
        ("L2", to_rpcs3_xinput_name(&cm.btn_l2, "LT")),
        ("R2", to_rpcs3_xinput_name(&cm.btn_r2, "RT")),
        ("L3", to_rpcs3_xinput_name(&cm.btn_l3, "LS")),
        ("R3", to_rpcs3_xinput_name(&cm.btn_r3, "RS")),
        ("Start", to_rpcs3_xinput_name(&cm.btn_start, "Start")),
        ("Select", to_rpcs3_xinput_name(&cm.btn_select, "Back")),
        ("Up", to_rpcs3_xinput_name(&cm.dpad_up, "Pad Up")),
        ("Down", to_rpcs3_xinput_name(&cm.dpad_down, "Pad Down")),
        ("Left", to_rpcs3_xinput_name(&cm.dpad_left, "Pad Left")),
        ("Right", to_rpcs3_xinput_name(&cm.dpad_right, "Pad Right")),
        ("Left Stick Deadzone", rpcs3_dz.clone()),
        ("Right Stick Deadzone", rpcs3_dz),
    ];

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let existing = fs::read_to_string(path).unwrap_or_default();
    if existing.trim().is_empty() {
        // Generate minimal valid RPCS3 Player 1 Input YAML
        let mut lines = vec![
            "Player 1 Input:".to_string(),
            "  Handler: XInput".to_string(),
            "  Device: XInput Pad #1".to_string(),
            "  Config:".to_string(),
        ];
        for (k, v) in &updates {
            lines.push(format!("    {}: {}", k, v));
        }
        return fs::write(path, lines.join("\n") + "\n").map_err(|e| e.to_string());
    }

    let line_ending = if existing.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let mut in_p1 = false;
    let mut in_config = false;
    let mut out = Vec::new();
    let mut updated = HashSet::new();

    for line in existing.lines() {
        let trimmed = line.trim();
        if !line.starts_with(' ') && !line.starts_with('\t') && !trimmed.is_empty() {
            in_p1 = trimmed == "Player 1 Input:";
            in_config = false;
            out.push(line.to_string());
            continue;
        }
        if in_p1 && line.starts_with("  ") && !line.starts_with("    ") {
            in_config = trimmed == "Config:";
            out.push(line.to_string());
            continue;
        }
        if in_p1 && in_config && line.starts_with("    ") && !line.starts_with("      ") {
            if let Some((k, _)) = trimmed.split_once(':') {
                let k_trim = k.trim();
                if let Some((_, val)) = updates.iter().find(|(uk, _)| *uk == k_trim) {
                    out.push(format!("    {}: {}", k_trim, val));
                    updated.insert(k_trim);
                    continue;
                }
            }
        }
        out.push(line.to_string());
    }

    let mut result = out.join(line_ending);
    if !result.ends_with(line_ending) {
        result.push_str(line_ending);
    }
    fs::write(path, result).map_err(|e| e.to_string())
}

/// Syncs standalone controls for a specific emulator right before launching it.
pub fn sync_standalone_controls_for(core_name: &str) {
    let (p1, auto_console, overrides) = {
        let state = lock_state();
        let p1 = state
            .settings
            .player_mappings
            .get(&1)
            .cloned()
            .unwrap_or_else(|| state.settings.controller_mapping.clone());
        (
            p1,
            state.settings.auto_console_mapping,
            state.settings.platform_controller_overrides.clone(),
        )
    };

    match core_name {
        "rpcs3" => {
            if let Some(cfg) = find_rpcs3_input_config() {
                let effective = resolve_effective_mapping_for_platform(
                    &p1,
                    Some("PS3"),
                    auto_console,
                    &overrides,
                );
                let _ = sync_rpcs3_controls_to(&cfg, &effective);
            }
        }
        "azahar" => {
            let exe = get_azahar_exe();
            if let Some(cfg) = find_qt_config(&exe, &["Azahar", "Citra"]) {
                let effective = resolve_effective_mapping_for_platform(
                    &p1,
                    Some("3DS"),
                    auto_console,
                    &overrides,
                );
                let _ = sync_azahar_controls_to(&cfg, &effective);
            }
        }
        "eden" => {
            let exe = get_eden_exe();
            if let Some(cfg) = find_qt_config(&exe, &["eden", "yuzu"]) {
                let effective = resolve_effective_mapping_for_platform(
                    &p1,
                    Some("SWITCH"),
                    auto_console,
                    &overrides,
                );
                let _ = sync_eden_controls_to(&cfg, &effective);
                // Also sync sdl2-config.ini used by eden-cli.exe (multiplayer direct launch)
                if let Some(parent) = cfg.parent() {
                    let sdl_cfg = parent.join("sdl2-config.ini");
                    let _ = sync_eden_controls_to(&sdl_cfg, &effective);
                }
            }
        }
        _ => {}
    }
}

/// Syncs all installed standalone emulators and returns the sync status across all engines.
pub fn sync_all_emulators_controls() -> ControllerSyncStatus {
    let (p1, auto_console, overrides, profile_name) = {
        let state = lock_state();
        let p1 = state
            .settings
            .player_mappings
            .get(&1)
            .cloned()
            .unwrap_or_else(|| state.settings.controller_mapping.clone());
        (
            p1,
            state.settings.auto_console_mapping,
            state.settings.platform_controller_overrides.clone(),
            state.settings.current_profile.clone(),
        )
    };

    let ra_ok = check_retroarch().is_ok();
    let ra_synced = if ra_ok {
        let prof = if profile_name.trim().is_empty() {
            "Player 1"
        } else {
            profile_name.as_str()
        };
        super::retroarch::ensure_retroarch(prof).is_ok()
    } else {
        false
    };

    let rpcs3_exe = get_rpcs3_exe();
    let rpcs3_avail = rpcs3_exe.is_file();
    let rpcs3_cfg = find_rpcs3_input_config();
    let rpcs3_synced = if rpcs3_avail {
        if let Some(ref cfg) = rpcs3_cfg {
            let eff =
                resolve_effective_mapping_for_platform(&p1, Some("PS3"), auto_console, &overrides);
            sync_rpcs3_controls_to(cfg, &eff).is_ok()
        } else {
            false
        }
    } else {
        false
    };

    let azahar_exe = get_azahar_exe();
    let azahar_avail = azahar_exe.is_file();
    let azahar_cfg = find_qt_config(&azahar_exe, &["Azahar", "Citra"]);
    let azahar_synced = if azahar_avail {
        if let Some(ref cfg) = azahar_cfg {
            let eff =
                resolve_effective_mapping_for_platform(&p1, Some("3DS"), auto_console, &overrides);
            sync_azahar_controls_to(cfg, &eff).is_ok()
        } else {
            false
        }
    } else {
        false
    };

    let eden_exe = get_eden_exe();
    let eden_avail = eden_exe.is_file();
    let eden_cfg = find_qt_config(&eden_exe, &["eden", "yuzu"]);
    let eden_synced = if eden_avail {
        if let Some(ref cfg) = eden_cfg {
            let eff = resolve_effective_mapping_for_platform(
                &p1,
                Some("SWITCH"),
                auto_console,
                &overrides,
            );
            sync_eden_controls_to(cfg, &eff).is_ok()
        } else {
            false
        }
    } else {
        false
    };

    ControllerSyncStatus {
        emulators: vec![
            EmulatorSyncEntry {
                id: "retroarch".into(),
                label: "RetroArch".into(),
                available: ra_ok,
                synced: ra_synced,
                config_path: None,
            },
            EmulatorSyncEntry {
                id: "rpcs3".into(),
                label: "RPCS3".into(),
                available: rpcs3_avail,
                synced: rpcs3_synced,
                config_path: rpcs3_cfg.map(|p| p.to_string_lossy().to_string()),
            },
            EmulatorSyncEntry {
                id: "azahar".into(),
                label: "Azahar".into(),
                available: azahar_avail,
                synced: azahar_synced,
                config_path: azahar_cfg.map(|p| p.to_string_lossy().to_string()),
            },
            EmulatorSyncEntry {
                id: "eden".into(),
                label: "Eden".into(),
                available: eden_avail,
                synced: eden_synced,
                config_path: eden_cfg.map(|p| p.to_string_lossy().to_string()),
            },
        ],
    }
}

/// Read-only status check for UI footer badges without writing files.
pub fn get_controller_sync_status() -> ControllerSyncStatus {
    let ra_ok = check_retroarch().is_ok();
    let rpcs3_avail = get_rpcs3_exe().is_file();
    let azahar_avail = get_azahar_exe().is_file();
    let eden_avail = get_eden_exe().is_file();

    ControllerSyncStatus {
        emulators: vec![
            EmulatorSyncEntry {
                id: "retroarch".into(),
                label: "RetroArch".into(),
                available: ra_ok,
                synced: ra_ok,
                config_path: None,
            },
            EmulatorSyncEntry {
                id: "rpcs3".into(),
                label: "RPCS3".into(),
                available: rpcs3_avail,
                synced: rpcs3_avail && find_rpcs3_input_config().is_some_and(|p| p.is_file()),
                config_path: find_rpcs3_input_config().map(|p| p.to_string_lossy().to_string()),
            },
            EmulatorSyncEntry {
                id: "azahar".into(),
                label: "Azahar".into(),
                available: azahar_avail,
                synced: azahar_avail
                    && find_qt_config(&get_azahar_exe(), &["Azahar", "Citra"])
                        .is_some_and(|p| p.is_file()),
                config_path: find_qt_config(&get_azahar_exe(), &["Azahar", "Citra"])
                    .map(|p| p.to_string_lossy().to_string()),
            },
            EmulatorSyncEntry {
                id: "eden".into(),
                label: "Eden".into(),
                available: eden_avail,
                synced: eden_avail
                    && find_qt_config(&get_eden_exe(), &["eden", "yuzu"])
                        .is_some_and(|p| p.is_file()),
                config_path: find_qt_config(&get_eden_exe(), &["eden", "yuzu"])
                    .map(|p| p.to_string_lossy().to_string()),
            },
        ],
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::emulator::retroarch::{
        format_retroarch_player_cfg, resolve_effective_mapping_for_platform,
    };
    use std::collections::HashMap;

    #[test]
    fn retroarch_cfg_separates_axis_and_btn_and_writes_right_stick_and_p2() {
        let cm = ControllerMapping {
            dpad_left: "-6".into(), // DirectInput axis D-Pad
            ..Default::default()
        };
        let cfg = format_retroarch_player_cfg(2, &cm);

        // L2/R2 default to +4/+5 which MUST be written to _axis, NOT _btn
        assert!(cfg.contains("input_player2_l2_btn = \"nul\""));
        assert!(cfg.contains("input_player2_l2_axis = \"+4\""));
        assert!(cfg.contains("input_player2_r2_axis = \"+5\""));
        // Axis D-pad left must also go to _axis
        assert!(cfg.contains("input_player2_left_btn = \"nul\""));
        assert!(cfg.contains("input_player2_left_axis = \"-6\""));
        // Right stick must be emitted
        assert!(cfg.contains("input_player2_r_x_plus_axis = \"+2\""));
        assert!(cfg.contains("input_player2_r_y_minus_axis = \"-3\""));
    }

    #[test]
    fn auto_console_adaptation_applies_nintendo_2d_and_respects_overrides() {
        let base = ControllerMapping::default();
        let mut overrides = HashMap::new();

        // RetroPad defaults are already positional Nintendo/SNES (B=0 bottom, A=1 right, Y=2 left, X=3 top)
        let snes = resolve_effective_mapping_for_platform(&base, Some("SNES"), true, &overrides);
        assert!(!snes.swap_ab_xy);
        assert_eq!(snes.analog_dpad_mode, "1");

        let ps2 = resolve_effective_mapping_for_platform(&base, Some("PS2"), true, &overrides);
        assert!(!ps2.swap_ab_xy);
        assert_eq!(ps2.analog_dpad_mode, "0");

        let mut custom_snes = base.clone();
        custom_snes.swap_ab_xy = true;
        custom_snes.analog_dpad_mode = "0".into();
        overrides.insert("SNES".into(), custom_snes);

        let snes_override =
            resolve_effective_mapping_for_platform(&base, Some("SNES"), true, &overrides);
        assert!(snes_override.swap_ab_xy);
        assert_eq!(snes_override.analog_dpad_mode, "0");
    }

    #[test]
    fn standalone_sync_patches_azahar_eden_and_rpcs3() {
        let tmp = std::env::temp_dir().join("ngp_ctrl_sync_test");
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();

        let cm = ControllerMapping {
            swap_ab_xy: true,
            deadzone_pct: 20,
            ..ControllerMapping::default()
        };

        let azahar_ini = tmp.join("azahar_qt.ini");
        fs::write(&azahar_ini, "[Renderer]\nuse_vsync=true\n").unwrap();
        sync_azahar_controls_to(&azahar_ini, &cm).unwrap();
        let az_txt = fs::read_to_string(&azahar_ini).unwrap();
        assert!(az_txt.contains("[Renderer]"));
        assert!(az_txt.contains("[Controls]"));
        assert!(az_txt.contains(
            "profiles\\1\\circle_pad=\"engine:sdl,port:0,axis_x:0,axis_y:1,deadzone:0.20\""
        ));

        let eden_ini = tmp.join("eden_qt.ini");
        sync_eden_controls_to(&eden_ini, &cm).unwrap();
        let ed_txt = fs::read_to_string(&eden_ini).unwrap();
        assert!(ed_txt
            .contains("player_0_rstick=\"engine:sdl,port:0,axis_x:2,axis_y:3,deadzone:0.20\""));

        let rpcs3_yml = tmp.join("Default.yml");
        sync_rpcs3_controls_to(&rpcs3_yml, &cm).unwrap();
        let rp_txt = fs::read_to_string(&rpcs3_yml).unwrap();
        assert!(rp_txt.contains("Player 1 Input:"));
        assert!(rp_txt.contains("Left Stick Deadzone: 6553"));

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn standalone_sync_preserves_native_sdl_guid_bindings() {
        let tmp = std::env::temp_dir().join("ngp_ctrl_guid_preserve_test");
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();

        let cm = ControllerMapping::default();

        let eden_ini = tmp.join("eden_guid.ini");
        let eden_original = "[Controls]\n\
            player_0_button_a=\"engine:sdl,port:0,guid:030000005e040000e002000000007801,button:1\"\n\
            player_0_button_dup=\"engine:sdl,port:0,guid:030000005e040000e002000000007801,hat:0,direction:up\"\n\
            player_0_rstick=\"engine:sdl,port:0,guid:030000005e040000e002000000007801,axis_x:3,axis_y:4,deadzone:0.15\"\n";
        fs::write(&eden_ini, eden_original).unwrap();
        sync_eden_controls_to(&eden_ini, &cm).unwrap();
        assert_eq!(fs::read_to_string(&eden_ini).unwrap(), eden_original);

        let azahar_ini = tmp.join("azahar_guid.ini");
        let azahar_original = "[Controls]\n\
            profiles\\2\\button_a=\"api:controller,button:1,engine:sdl,guid:030044f05e040000e002000000007200,port:0\"\n";
        fs::write(&azahar_ini, azahar_original).unwrap();
        sync_azahar_controls_to(&azahar_ini, &cm).unwrap();
        assert_eq!(fs::read_to_string(&azahar_ini).unwrap(), azahar_original);

        let _ = fs::remove_dir_all(&tmp);
    }
}
