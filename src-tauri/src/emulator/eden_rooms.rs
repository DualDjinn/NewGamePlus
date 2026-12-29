use crate::emulator::eden_room_server::{
    ConnectedMemberInfo, NativeEdenRoomServer, NativeRoomConfig,
};
use crate::emulator::standalone::get_eden_exe;
use crate::emulator::standalone_controls::sync_standalone_controls_for;
use crate::emulator::{record_play_session_now, restore_main_window, RUNNING};
use crate::state::lock_state;
use crate::state::storage::{log_error, now_str, save_state};
use serde::{Deserialize, Serialize};
use std::fs;
use std::net::UdpSocket;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;
use tauri::{Emitter, Manager};

const DEFAULT_LOBBY_BASE_URL: &str = "https://api.ynet-fun.xyz";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EdenRoomPlayer {
    #[serde(default)]
    pub nickname: String,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub game_id: u64,
    #[serde(default)]
    pub game_name: String,
    #[serde(default)]
    pub avatar_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EdenRoom {
    pub address: String,
    pub port: u16,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub has_password: bool,
    #[serde(default)]
    pub max_players: u32,
    #[serde(default)]
    pub net_version: u32,
    #[serde(default)]
    pub owner: String,
    #[serde(default)]
    pub preferred_game_id: u64,
    #[serde(default)]
    pub preferred_game_name: String,
    #[serde(default)]
    pub players: Vec<EdenRoomPlayer>,
}

#[derive(Debug, Deserialize)]
struct LobbyResponse {
    #[serde(default)]
    rooms: Vec<EdenRoom>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EdenHostRoomConfig {
    pub room_name: String,
    #[serde(default)]
    pub description: String,
    pub port: u16,
    pub max_players: u32,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default)]
    pub preferred_game: String,
    #[serde(default)]
    pub nickname: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EdenHostRoomStatus {
    pub active: bool,
    pub mode: String, // "native" | "idle"
    pub room_name: String,
    pub port: u16,
    pub max_players: u32,
    pub has_password: bool,
    pub preferred_game: String,
    pub local_ip: Option<String>,
    pub public_ip: Option<String>,
    pub connected_players: Vec<ConnectedMemberInfo>,
}

struct ActiveEdenRoom {
    server: NativeEdenRoomServer,
    room_name: String,
    port: u16,
    max_players: u32,
    has_password: bool,
    preferred_game: String,
    local_ip: Option<String>,
    public_ip: Option<String>,
}

static ACTIVE_EDEN_ROOM: LazyLock<Mutex<Option<ActiveEdenRoom>>> =
    LazyLock::new(|| Mutex::new(None));

/// Resolves `eden-cli.exe` next to `eden.exe`.
pub fn get_eden_cli_exe() -> PathBuf {
    let eden = get_eden_exe();
    if let Some(dir) = eden.parent() {
        let cli = dir.join("eden-cli.exe");
        if cli.exists() {
            return cli;
        }
    }
    eden.with_file_name("eden-cli.exe")
}

/// Finds Eden's config directory (portable `user/config` next to `eden.exe` or `%APPDATA%\eden\config`).
pub fn find_eden_config_dir() -> Option<PathBuf> {
    let eden = get_eden_exe();
    if let Some(dir) = eden.parent() {
        let portable = dir.join("user").join("config");
        if portable.is_dir() {
            return Some(portable);
        }
    }
    if let Ok(appdata) = std::env::var("APPDATA") {
        for folder in ["eden", "yuzu"] {
            let p = PathBuf::from(&appdata).join(folder).join("config");
            if p.is_dir() {
                return Some(p);
            }
        }
    }
    None
}

/// Reads `web_api_url` from Eden's `qt-config.ini`, normalizing to `https://...`.
pub fn read_eden_web_api_url() -> String {
    if let Some(cfg_dir) = find_eden_config_dir() {
        let ini = cfg_dir.join("qt-config.ini");
        if let Ok(content) = fs::read_to_string(&ini) {
            for line in content.lines() {
                let trimmed = line.trim();
                if let Some(val) = trimmed.strip_prefix("web_api_url=") {
                    let clean = val.trim().trim_matches('"');
                    if !clean.is_empty() {
                        if clean.starts_with("http://") || clean.starts_with("https://") {
                            return clean.trim_end_matches('/').to_string();
                        }
                        return format!("https://{}", clean.trim_end_matches('/'));
                    }
                }
            }
        }
    }
    DEFAULT_LOBBY_BASE_URL.to_string()
}

/// Copies `network_interface` from `qt-config.ini` into `sdl2-config.ini` so `eden-cli.exe`
/// binds to the same network adapter configured in Eden Qt.
fn sync_eden_sdl2_network_interface() {
    let Some(cfg_dir) = find_eden_config_dir() else {
        return;
    };
    let qt_ini = cfg_dir.join("qt-config.ini");
    let sdl_ini = cfg_dir.join("sdl2-config.ini");
    let Ok(qt_content) = fs::read_to_string(&qt_ini) else {
        return;
    };
    let mut nic: Option<String> = None;
    for line in qt_content.lines() {
        let trimmed = line.trim();
        if let Some(val) = trimmed.strip_prefix("network_interface=") {
            let v = val.trim();
            if !v.is_empty() {
                nic = Some(v.to_string());
                break;
            }
        }
    }
    let Some(nic_value) = nic else {
        return;
    };
    let sdl_content = fs::read_to_string(&sdl_ini).unwrap_or_default();
    let updated = upsert_ini_key(&sdl_content, "System", "network_interface", &nic_value);
    let _ = fs::write(&sdl_ini, updated);
}

fn upsert_ini_key(content: &str, section: &str, key: &str, value: &str) -> String {
    let section_header = format!("[{}]", section);
    let key_prefix = format!("{}=", key);
    let default_prefix = format!("{}\\default=", key);
    let mut lines: Vec<String> = content.lines().map(|l| l.to_string()).collect();
    let mut in_section = false;
    let mut section_found = false;
    let mut key_replaced = false;
    let mut default_replaced = false;
    let mut insert_idx = lines.len();

    for (idx, line) in lines.iter_mut().enumerate() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            if in_section {
                insert_idx = idx;
                in_section = false;
            }
            if trimmed.eq_ignore_ascii_case(&section_header) {
                in_section = true;
                section_found = true;
            }
            continue;
        }
        if in_section {
            if trimmed.starts_with(&key_prefix) {
                *line = format!("{}={}", key, value);
                key_replaced = true;
            } else if trimmed.starts_with(&default_prefix) {
                *line = format!("{}\\default=false", key);
                default_replaced = true;
            }
            insert_idx = idx + 1;
        }
    }

    if !section_found {
        lines.push(String::new());
        lines.push(section_header);
        lines.push(format!("{}\\default=false", key));
        lines.push(format!("{}={}", key, value));
    } else {
        if !key_replaced {
            lines.insert(insert_idx, format!("{}={}", key, value));
        }
        if !default_replaced {
            lines.insert(insert_idx, format!("{}\\default=false", key));
        }
    }

    let mut out = lines.join("\n");
    if !out.ends_with('\n') {
        out.push('\n');
    }
    out
}

/// Sanitizes a nickname to satisfy `eden-cli.exe`'s exact regex `^[a-zA-Z0-9._\- ]+$`
/// and 4..=20 character length requirement.
pub fn sanitize_eden_nickname(raw: &str) -> String {
    let mut cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ' '))
        .collect();
    cleaned = cleaned.trim().to_string();
    if cleaned.len() > 20 {
        cleaned.truncate(20);
        cleaned = cleaned.trim_end().to_string();
    }
    if cleaned.len() < 4 {
        if cleaned.is_empty() {
            return "Player1".to_string();
        }
        while cleaned.len() < 4 {
            cleaned.push('_');
        }
    }
    cleaned
}

/// Builds the `-m` argument value for `eden-cli.exe`: `nick@address:port` or `nick:password@address:port`.
pub fn build_multiplayer_arg(
    nickname: &str,
    password: Option<&str>,
    address: &str,
    port: u16,
) -> Result<String, String> {
    let addr = address.trim();
    if addr.is_empty() {
        return Err("La dirección IP o host de la sala no puede estar vacía.".into());
    }
    if addr.contains('@') || addr.contains(char::is_whitespace) {
        return Err("Dirección de sala inválida.".into());
    }
    if port == 0 {
        return Err("El puerto de la sala debe ser mayor a 0.".into());
    }
    let nick = sanitize_eden_nickname(nickname);
    let pass = password.map(str::trim).filter(|p| !p.is_empty());
    match pass {
        Some(p) => Ok(format!("{}:{}@{}:{}", nick, p, addr, port)),
        None => Ok(format!("{}@{}:{}", nick, addr, port)),
    }
}

/// Fetches live public rooms from Eden's lobby API (`GET <web_api_url>/lobby`).
pub fn fetch_eden_rooms(lobby_url_override: Option<String>) -> Result<Vec<EdenRoom>, String> {
    let base = lobby_url_override
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(read_eden_web_api_url);
    let url = format!("{}/lobby", base);

    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(8))
        .user_agent("NewGamePlus/3.0")
        .build()
        .map_err(|e| format!("Error creando cliente HTTP: {}", e))?;

    let resp = client
        .get(&url)
        .send()
        .map_err(|e| format!("No se pudo conectar al lobby de Eden ({}): {}", base, e))?;

    if !resp.status().is_success() {
        return Err(format!(
            "El lobby de Eden respondió con error HTTP {}",
            resp.status()
        ));
    }

    let body = resp
        .text()
        .map_err(|e| format!("Error leyendo respuesta del lobby: {}", e))?;

    let mut rooms = parse_lobby_json(&body)?;
    rooms.sort_by(|a, b| {
        b.players
            .len()
            .cmp(&a.players.len())
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(rooms)
}

pub fn parse_lobby_json(body: &str) -> Result<Vec<EdenRoom>, String> {
    if let Ok(parsed) = serde_json::from_str::<LobbyResponse>(body) {
        return Ok(parsed.rooms);
    }
    serde_json::from_str::<Vec<EdenRoom>>(body)
        .map_err(|e| format!("Formato de lobby inesperado: {}", e))
}

/// Launches a Switch game via `eden-cli.exe` connected directly to an Eden multiplayer room.
pub fn launch_eden_multiplayer_runner(
    app: tauri::AppHandle,
    rom_path: String,
    address: String,
    port: u16,
    nickname: String,
    password: Option<String>,
) -> Result<String, String> {
    if RUNNING.lock().unwrap().is_some() {
        log_error("Intento de lanzar Eden multijugador cuando ya hay un emulador activo");
        return Err("Ya hay un juego en ejecución.".into());
    }

    if !Path::new(&rom_path).exists() {
        return Err(format!("ROM no encontrada: {}", rom_path));
    }

    let known = {
        let state = lock_state();
        state.games.iter().any(|g| g.rom_path == rom_path)
    };
    if !known {
        return Err("El juego no está en la biblioteca. Escanéalo primero.".into());
    }

    let cli_exe = get_eden_cli_exe();
    if !cli_exe.exists() {
        return Err(
            "eden-cli.exe no encontrado. Verifica tu instalación de Eden en binaries/Eden/.".into(),
        );
    }

    let mp_arg = build_multiplayer_arg(&nickname, password.as_deref(), &address, port)?;

    // Sync controls to both qt-config.ini & sdl2-config.ini, plus network_interface
    sync_standalone_controls_for("eden");
    sync_eden_sdl2_network_interface();

    let (game_id, game_name, game_platform, profile_name) = {
        let state = lock_state();
        let prof = state.settings.current_profile.clone();
        let g = state.games.iter().find(|g| g.rom_path == rom_path);
        (
            g.map(|x| x.id.clone()).unwrap_or_default(),
            g.map(|x| x.display_name.clone().unwrap_or_else(|| x.name.clone()))
                .unwrap_or_default(),
            g.map(|x| x.platform.clone()).unwrap_or_default(),
            prof,
        )
    };

    // Update last_played
    {
        let mut state = lock_state();
        let timestamp = now_str();
        if let Some(profile) = state
            .settings
            .profiles
            .iter_mut()
            .find(|p| p.name == profile_name)
        {
            if !game_id.is_empty() {
                profile.last_played.insert(game_id.clone(), timestamp);
            }
        }
        save_state(&state);
    }

    let start_instant = std::time::Instant::now();

    let _ = app.emit(
        "game-started",
        serde_json::json!({
            "game_id": &game_id,
            "title": &game_name,
            "platform": &game_platform,
        }),
    );

    if !crate::commands::remote_coop::is_remote_coop_active() {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.hide();
        }
    }

    let mut cmd = Command::new(&cli_exe);
    if let Some(parent) = cli_exe.parent() {
        cmd.current_dir(parent);
    }
    let status = match cmd.args(["-m", &mp_arg, "-f", "-g", &rom_path]).status() {
        Ok(s) => s,
        Err(e) => {
            let _ = app.emit("retroarch-exited", &rom_path);
            restore_main_window(&app);
            return Err(format!("Error lanzando eden-cli: {}", e));
        }
    };

    let elapsed_secs = start_instant.elapsed().as_secs();
    restore_main_window(&app);
    let _ = app.emit("retroarch-exited", &rom_path);

    let rom_path_bg = rom_path.clone();
    std::thread::spawn(move || {
        let mut state = lock_state();
        let profile_name = state.settings.current_profile.clone();
        if let Some(game) = state.games.iter().find(|g| g.rom_path == rom_path_bg) {
            let gid = game.id.clone();
            if let Some(profile) = state
                .settings
                .profiles
                .iter_mut()
                .find(|p| p.name == profile_name)
            {
                record_play_session_now(profile, gid, elapsed_secs);
            }
        }
        save_state(&state);
    });

    if status.success() {
        Ok("Sesión multijugador finalizada".into())
    } else {
        let err_msg = format!("eden-cli terminó con estado: {}", status);
        log_error(&err_msg);
        Err(err_msg)
    }
}

pub fn detect_local_ip() -> Option<String> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    Some(socket.local_addr().ok()?.ip().to_string())
}

pub fn detect_public_ip() -> Option<String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .ok()?;
    let ip = client
        .get("https://api.ipify.org")
        .send()
        .ok()?
        .text()
        .ok()?;
    let trimmed = ip.trim();
    if trimmed.is_empty() || trimmed.len() > 64 {
        None
    } else {
        Some(trimmed.to_string())
    }
}

/// Starts an embedded native Eden ENet multiplayer room server directly inside NewGame+.
pub fn start_eden_room(cfg: EdenHostRoomConfig) -> Result<EdenHostRoomStatus, String> {
    let room_name = cfg.room_name.trim();
    if room_name.len() < 4 {
        return Err("El nombre de la sala debe tener al menos 4 caracteres.".into());
    }
    if cfg.port == 0 {
        return Err("El puerto debe ser válido (ej. 24872).".into());
    }
    let max_players = cfg.max_players.clamp(2, 16);

    // Stop any previous hosted room first
    let _ = stop_eden_room();

    let password = cfg
        .password
        .as_deref()
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let has_password = !password.is_empty();
    let host_username = cfg
        .nickname
        .as_deref()
        .map(sanitize_eden_nickname)
        .unwrap_or_else(|| "Player1".to_string());

    let server = NativeEdenRoomServer::start(NativeRoomConfig {
        name: room_name.to_string(),
        description: cfg.description.trim().to_string(),
        port: cfg.port,
        max_members: max_players,
        password,
        preferred_game_name: cfg.preferred_game.trim().to_string(),
        host_username,
    })?;

    let local_ip = detect_local_ip();
    let public_ip = detect_public_ip();

    let status = EdenHostRoomStatus {
        active: true,
        mode: "native".into(),
        room_name: room_name.to_string(),
        port: cfg.port,
        max_players,
        has_password,
        preferred_game: cfg.preferred_game.clone(),
        local_ip: local_ip.clone(),
        public_ip: public_ip.clone(),
        connected_players: Vec::new(),
    };

    *ACTIVE_EDEN_ROOM.lock().unwrap() = Some(ActiveEdenRoom {
        server,
        room_name: room_name.to_string(),
        port: cfg.port,
        max_players,
        has_password,
        preferred_game: cfg.preferred_game,
        local_ip,
        public_ip,
    });

    Ok(status)
}

/// Stops any active hosted Eden room server.
pub fn stop_eden_room() -> Result<(), String> {
    let mut guard = ACTIVE_EDEN_ROOM.lock().unwrap();
    if let Some(mut active) = guard.take() {
        active.server.stop();
    }
    Ok(())
}

/// Returns current hosted Eden room status + live connected players + detected local/public IPs.
pub fn get_eden_room_status() -> EdenHostRoomStatus {
    let mut guard = ACTIVE_EDEN_ROOM.lock().unwrap();
    if let Some(active) = guard.as_ref() {
        if !active.server.is_running() {
            *guard = None;
        }
    }
    if let Some(active) = guard.as_ref() {
        return EdenHostRoomStatus {
            active: true,
            mode: "native".into(),
            room_name: active.room_name.clone(),
            port: active.port,
            max_players: active.max_players,
            has_password: active.has_password,
            preferred_game: active.preferred_game.clone(),
            local_ip: active.local_ip.clone(),
            public_ip: active.public_ip.clone(),
            connected_players: active.server.connected_members(),
        };
    }
    EdenHostRoomStatus {
        active: false,
        mode: "idle".into(),
        room_name: String::new(),
        port: 24872,
        max_players: 8,
        has_password: false,
        preferred_game: String::new(),
        local_ip: detect_local_ip(),
        public_ip: detect_public_ip(),
        connected_players: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_nickname_handles_edge_cases() {
        assert_eq!(sanitize_eden_nickname("Stefano"), "Stefano");
        assert_eq!(sanitize_eden_nickname("Sté!@#"), "St__");
        assert_eq!(sanitize_eden_nickname("   "), "Player1");
        assert_eq!(
            sanitize_eden_nickname("SuperLongPlayerName123456789"),
            "SuperLongPlayerName1"
        );
        assert_eq!(sanitize_eden_nickname("ab"), "ab__");
    }

    #[test]
    fn build_multiplayer_arg_formats_with_and_without_password() {
        assert_eq!(
            build_multiplayer_arg("Stefano", None, "192.168.1.50", 24872).unwrap(),
            "Stefano@192.168.1.50:24872"
        );
        assert_eq!(
            build_multiplayer_arg("Stefano", Some("secret"), "play.example.com", 24872).unwrap(),
            "Stefano:secret@play.example.com:24872"
        );
        assert!(build_multiplayer_arg("Stefano", None, "", 24872).is_err());
        assert!(build_multiplayer_arg("Stefano", None, "bad@host", 24872).is_err());
        assert!(build_multiplayer_arg("Stefano", None, "1.2.3.4", 0).is_err());
    }

    #[test]
    fn parse_lobby_json_parses_ynet_schema() {
        let sample = r#"{
            "rooms": [
                {
                    "address": "138.2.94.252",
                    "port": 24872,
                    "name": "Mario Kart 8 Room",
                    "description": "Have fun",
                    "hasPassword": false,
                    "maxPlayers": 8,
                    "netVersion": 1,
                    "owner": "HostUser",
                    "preferredGameId": 72057594037927936,
                    "preferredGameName": "Mario Kart 8 Deluxe",
                    "players": [
                        {
                            "nickname": "Mario",
                            "username": "mario1",
                            "gameId": 72057594037927936,
                            "gameName": "Mario Kart 8 Deluxe",
                            "avatarUrl": ""
                        }
                    ]
                }
            ]
        }"#;
        let rooms = parse_lobby_json(sample).unwrap();
        assert_eq!(rooms.len(), 1);
        assert_eq!(rooms[0].name, "Mario Kart 8 Room");
        assert_eq!(rooms[0].port, 24872);
        assert_eq!(rooms[0].players.len(), 1);
        assert_eq!(rooms[0].players[0].nickname, "Mario");
    }
}
