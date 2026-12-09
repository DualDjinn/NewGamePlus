use rusty_enet::{EventNoRef, Host, HostSettings, Packet, PeerID};
use serde::Serialize;
use std::net::{SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

const NETWORK_VERSION: u32 = 1;
const MAX_MESSAGE_SIZE: usize = 500;
const NO_PREFERRED_IP: [u8; 4] = [0xFF, 0xFF, 0xFF, 0xFF];

// Exact RoomMessageTypes enum from Eden's src/network/room.h
const ID_JOIN_REQUEST: u8 = 1;
const ID_JOIN_SUCCESS: u8 = 2;
const ID_ROOM_INFORMATION: u8 = 3;
const ID_SET_GAME_INFO: u8 = 4;
const ID_PROXY_PACKET: u8 = 5;
const ID_LDN_PACKET: u8 = 6;
const ID_CHAT_MESSAGE: u8 = 7;
const ID_NAME_COLLISION: u8 = 8;
const ID_IP_COLLISION: u8 = 9;
const ID_VERSION_MISMATCH: u8 = 10;
const ID_WRONG_PASSWORD: u8 = 11;
const ID_CLOSE_ROOM: u8 = 12;
const ID_ROOM_IS_FULL: u8 = 13;
const ID_STATUS_MESSAGE: u8 = 14;
const ID_JOIN_SUCCESS_AS_MOD: u8 = 24;

// StatusMessageTypes
const STATUS_MEMBER_JOIN: u8 = 1;
const STATUS_MEMBER_LEAVE: u8 = 2;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectedMemberInfo {
    pub nickname: String,
    pub game_name: String,
    pub fake_ip: String,
}

#[derive(Debug, Clone)]
pub struct NativeRoomConfig {
    pub name: String,
    pub description: String,
    pub port: u16,
    pub max_members: u32,
    pub password: String,
    pub preferred_game_name: String,
    pub host_username: String,
}

#[derive(Debug, Clone)]
struct Member {
    peer_id: PeerID,
    nickname: String,
    fake_ip: [u8; 4],
    game_name: String,
    game_id: u64,
    game_version: String,
}

pub struct NativeEdenRoomServer {
    running: Arc<AtomicBool>,
    members_snapshot: Arc<Mutex<Vec<ConnectedMemberInfo>>>,
    handle: Option<JoinHandle<()>>,
}

impl NativeEdenRoomServer {
    pub fn start(cfg: NativeRoomConfig) -> Result<Self, String> {
        let addr = SocketAddr::from(([0, 0, 0, 0], cfg.port));
        let socket = UdpSocket::bind(addr).map_err(|e| {
            format!(
                "No se pudo abrir el puerto UDP {} (¿ya está en uso?): {}",
                cfg.port, e
            )
        })?;
        socket
            .set_nonblocking(true)
            .map_err(|e| format!("Error configurando socket UDP: {}", e))?;

        let peer_limit = (cfg.max_members.clamp(2, 64) as usize) + 2;
        let mut host = Host::new(
            socket,
            HostSettings {
                peer_limit,
                channel_limit: 1,
                ..Default::default()
            },
        )
        .map_err(|e| format!("No se pudo inicializar servidor ENet: {:?}", e))?;

        let running = Arc::new(AtomicBool::new(true));
        let members_snapshot = Arc::new(Mutex::new(Vec::<ConnectedMemberInfo>::new()));

        let running_bg = Arc::clone(&running);
        let snapshot_bg = Arc::clone(&members_snapshot);

        let handle = thread::Builder::new()
            .name(format!("eden-room-{}", cfg.port))
            .spawn(move || {
                run_server_loop(&mut host, cfg, running_bg, snapshot_bg);
            })
            .map_err(|e| format!("Error lanzando hilo de sala: {}", e))?;

        Ok(Self {
            running,
            members_snapshot,
            handle: Some(handle),
        })
    }

    pub fn connected_members(&self) -> Vec<ConnectedMemberInfo> {
        self.members_snapshot
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::Relaxed)
    }

    pub fn stop(&mut self) {
        self.running.store(false, Ordering::Relaxed);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}

impl Drop for NativeEdenRoomServer {
    fn drop(&mut self) {
        self.stop();
    }
}

fn run_server_loop(
    host: &mut Host<UdpSocket>,
    cfg: NativeRoomConfig,
    running: Arc<AtomicBool>,
    snapshot: Arc<Mutex<Vec<ConnectedMemberInfo>>>,
) {
    let mut members: Vec<Member> = Vec::new();

    while running.load(Ordering::Relaxed) {
        match host.service() {
            Ok(Some(event)) => match event.no_ref() {
                EventNoRef::Receive { peer, packet, .. } => {
                    let data = packet.data();
                    if let Some(&msg_type) = data.first() {
                        match msg_type {
                            ID_JOIN_REQUEST => {
                                handle_join_request(host, &cfg, &mut members, peer, data);
                                update_snapshot(&members, &snapshot);
                            }
                            ID_SET_GAME_INFO => {
                                handle_set_game_info(host, &cfg, &mut members, peer, data);
                                update_snapshot(&members, &snapshot);
                            }
                            ID_PROXY_PACKET => {
                                handle_proxy_packet(host, &members, peer, data);
                            }
                            ID_LDN_PACKET => {
                                handle_ldn_packet(host, &members, peer, data);
                            }
                            ID_CHAT_MESSAGE => {
                                handle_chat_message(host, &members, peer, data);
                            }
                            _ => {}
                        }
                    }
                }
                EventNoRef::Disconnect { peer, .. } => {
                    if let Some(pos) = members.iter().position(|m| m.peer_id == peer) {
                        let removed = members.remove(pos);
                        send_status_message(host, &members, STATUS_MEMBER_LEAVE, &removed.nickname);
                        broadcast_room_info(host, &cfg, &members);
                        update_snapshot(&members, &snapshot);
                    }
                }
                EventNoRef::Connect { .. } => {}
            },
            Ok(None) => thread::sleep(Duration::from_millis(2)),
            Err(_) => thread::sleep(Duration::from_millis(5)),
        }
    }

    // Graceful shutdown: notify all connected peers and flush
    let mut close_pkt = PacketWriter::new();
    close_pkt.write_u8(ID_CLOSE_ROOM);
    let enet_pkt = Packet::reliable(&close_pkt.bytes);
    for m in &members {
        let _ = host.peer_mut(m.peer_id).send(0, &enet_pkt);
    }
    host.flush();
    for m in &members {
        host.peer_mut(m.peer_id).disconnect(0);
    }
    host.flush();
    if let Ok(mut g) = snapshot.lock() {
        g.clear();
    }
}

fn update_snapshot(members: &[Member], snapshot: &Arc<Mutex<Vec<ConnectedMemberInfo>>>) {
    if let Ok(mut g) = snapshot.lock() {
        *g = members
            .iter()
            .map(|m| ConnectedMemberInfo {
                nickname: m.nickname.clone(),
                game_name: m.game_name.clone(),
                fake_ip: format!(
                    "{}.{}.{}.{}",
                    m.fake_ip[0], m.fake_ip[1], m.fake_ip[2], m.fake_ip[3]
                ),
            })
            .collect();
    }
}

fn is_valid_nickname(nick: &str, members: &[Member]) -> bool {
    if nick.len() < 4 || nick.len() > 20 {
        return false;
    }
    if !nick
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, ' ' | '.' | '_' | '-'))
    {
        return false;
    }
    !members.iter().any(|m| m.nickname == nick)
}

fn generate_fake_ip(members: &[Member]) -> [u8; 4] {
    for i in 1u8..255u8 {
        for j in 1u8..255u8 {
            let candidate = [192, 168, i, j];
            if !members.iter().any(|m| m.fake_ip == candidate) {
                return candidate;
            }
        }
    }
    [192, 168, 0, 0]
}

fn send_single_byte(host: &mut Host<UdpSocket>, peer_id: PeerID, code: u8) {
    let _ = host.peer_mut(peer_id).send(0, &Packet::reliable(&[code]));
    host.flush();
}

fn handle_join_request(
    host: &mut Host<UdpSocket>,
    cfg: &NativeRoomConfig,
    members: &mut Vec<Member>,
    peer_id: PeerID,
    data: &[u8],
) {
    if members.len() >= cfg.max_members as usize {
        send_single_byte(host, peer_id, ID_ROOM_IS_FULL);
        return;
    }

    let mut r = PacketReader::new(data);
    let _msg_type = r.read_u8();
    let Some(nickname) = r.read_string() else {
        return;
    };
    let Some(mut preferred_ip) = r.read_ipv4() else {
        return;
    };
    let Some(client_version) = r.read_u32() else {
        return;
    };
    let Some(pass) = r.read_string() else {
        return;
    };
    let _token = r.read_string();

    if pass != cfg.password {
        send_single_byte(host, peer_id, ID_WRONG_PASSWORD);
        return;
    }

    if !is_valid_nickname(&nickname, members) {
        send_single_byte(host, peer_id, ID_NAME_COLLISION);
        return;
    }

    if preferred_ip != NO_PREFERRED_IP {
        if members.iter().any(|m| m.fake_ip == preferred_ip) {
            send_single_byte(host, peer_id, ID_IP_COLLISION);
            return;
        }
    } else {
        preferred_ip = generate_fake_ip(members);
    }

    if client_version != NETWORK_VERSION {
        let mut w = PacketWriter::new();
        w.write_u8(ID_VERSION_MISMATCH);
        w.write_u32(NETWORK_VERSION);
        let _ = host
            .peer_mut(peer_id)
            .send(0, &Packet::reliable(&w.bytes));
        host.flush();
        return;
    }

    // Notify existing members that a new player joined
    send_status_message(host, members, STATUS_MEMBER_JOIN, &nickname);

    let is_mod = !cfg.host_username.is_empty() && nickname == cfg.host_username;

    members.push(Member {
        peer_id,
        nickname,
        fake_ip: preferred_ip,
        game_name: String::new(),
        game_id: 0,
        game_version: String::new(),
    });

    broadcast_room_info(host, cfg, members);

    let mut ok_pkt = PacketWriter::new();
    ok_pkt.write_u8(if is_mod {
        ID_JOIN_SUCCESS_AS_MOD
    } else {
        ID_JOIN_SUCCESS
    });
    ok_pkt.write_ipv4(preferred_ip);
    let _ = host
        .peer_mut(peer_id)
        .send(0, &Packet::reliable(&ok_pkt.bytes));
    host.flush();
}

fn send_status_message(
    host: &mut Host<UdpSocket>,
    members: &[Member],
    status_type: u8,
    nickname: &str,
) {
    if members.is_empty() {
        return;
    }
    let mut w = PacketWriter::new();
    w.write_u8(ID_STATUS_MESSAGE);
    w.write_u8(status_type);
    w.write_string(nickname);
    w.write_string("");
    let pkt = Packet::reliable(&w.bytes);
    for m in members {
        let _ = host.peer_mut(m.peer_id).send(0, &pkt);
    }
    host.flush();
}

fn broadcast_room_info(host: &mut Host<UdpSocket>, cfg: &NativeRoomConfig, members: &[Member]) {
    let mut w = PacketWriter::new();
    w.write_u8(ID_ROOM_INFORMATION);
    w.write_string(&cfg.name);
    w.write_string(&cfg.description);
    w.write_u32(cfg.max_members);
    w.write_u16(cfg.port);
    w.write_string(&cfg.preferred_game_name);
    w.write_string(&cfg.host_username);

    w.write_u32(members.len() as u32);
    for m in members {
        w.write_string(&m.nickname);
        w.write_ipv4(m.fake_ip);
        w.write_string(&m.game_name);
        w.write_u64(m.game_id);
        w.write_string(&m.game_version);
        w.write_string("");
        w.write_string("");
        w.write_string("");
    }

    let pkt = Packet::reliable(&w.bytes);
    for m in members {
        let _ = host.peer_mut(m.peer_id).send(0, &pkt);
    }
    host.flush();
}

fn handle_set_game_info(
    host: &mut Host<UdpSocket>,
    cfg: &NativeRoomConfig,
    members: &mut [Member],
    peer_id: PeerID,
    data: &[u8],
) {
    let mut r = PacketReader::new(data);
    let _msg_type = r.read_u8();
    let Some(game_name) = r.read_string() else {
        return;
    };
    let Some(game_id) = r.read_u64() else {
        return;
    };
    let Some(game_version) = r.read_string() else {
        return;
    };
    if let Some(m) = members.iter_mut().find(|m| m.peer_id == peer_id) {
        m.game_name = game_name;
        m.game_id = game_id;
        m.game_version = game_version;
    }
    broadcast_room_info(host, cfg, members);
}

fn handle_proxy_packet(
    host: &mut Host<UdpSocket>,
    members: &[Member],
    sender_peer: PeerID,
    data: &[u8],
) {
    // Layout in eden_room.cpp HandleProxyPacket:
    // [0]: u8 msg_type
    // [1]: u8 local_domain
    // [2..6]: [u8;4] local_ip
    // [6..8]: u16 local_port
    // [8]: u8 remote_domain
    // [9..13]: [u8;4] remote_ip
    // [13..15]: u16 remote_port
    // [15]: u8 protocol
    // [16]: u8 broadcast (bool)
    if data.len() < 17 {
        return;
    }
    let remote_ip: [u8; 4] = [data[9], data[10], data[11], data[12]];
    let broadcast = data[16] != 0;
    relay_packet(host, members, sender_peer, remote_ip, broadcast, data);
}

fn handle_ldn_packet(
    host: &mut Host<UdpSocket>,
    members: &[Member],
    sender_peer: PeerID,
    data: &[u8],
) {
    // Layout in eden_room.cpp HandleLdnPacket:
    // [0]: u8 msg_type
    // [1]: u8 lan_packet_type
    // [2..6]: [u8;4] local_ip
    // [6..10]: [u8;4] remote_ip
    // [10]: u8 broadcast (bool)
    if data.len() < 11 {
        return;
    }
    let remote_ip: [u8; 4] = [data[6], data[7], data[8], data[9]];
    let broadcast = data[10] != 0;
    relay_packet(host, members, sender_peer, remote_ip, broadcast, data);
}

fn relay_packet(
    host: &mut Host<UdpSocket>,
    members: &[Member],
    sender_peer: PeerID,
    remote_ip: [u8; 4],
    broadcast: bool,
    raw_data: &[u8],
) {
    let pkt = Packet::reliable(raw_data);
    if broadcast {
        for m in members {
            if m.peer_id != sender_peer {
                let _ = host.peer_mut(m.peer_id).send(0, &pkt);
            }
        }
    } else if let Some(target) = members.iter().find(|m| m.fake_ip == remote_ip) {
        let _ = host.peer_mut(target.peer_id).send(0, &pkt);
    }
    host.flush();
}

fn handle_chat_message(
    host: &mut Host<UdpSocket>,
    members: &[Member],
    sender_peer: PeerID,
    data: &[u8],
) {
    let Some(sender) = members.iter().find(|m| m.peer_id == sender_peer) else {
        return;
    };
    let mut r = PacketReader::new(data);
    let _msg_type = r.read_u8();
    let Some(mut msg) = r.read_string() else {
        return;
    };
    if msg.len() > MAX_MESSAGE_SIZE {
        let mut end = MAX_MESSAGE_SIZE;
        while !msg.is_char_boundary(end) && end > 0 {
            end -= 1;
        }
        msg.truncate(end);
    }

    let mut w = PacketWriter::new();
    w.write_u8(ID_CHAT_MESSAGE);
    w.write_string(&sender.nickname);
    w.write_string(&sender.nickname);
    w.write_string(&msg);
    let pkt = Packet::reliable(&w.bytes);
    for m in members {
        if m.peer_id != sender_peer {
            let _ = host.peer_mut(m.peer_id).send(0, &pkt);
        }
    }
    host.flush();
}

// --- Big-endian Packet serializer matching Eden's Network::Packet ---

struct PacketWriter {
    bytes: Vec<u8>,
}

impl PacketWriter {
    fn new() -> Self {
        Self {
            bytes: Vec::with_capacity(64),
        }
    }
    fn write_u8(&mut self, v: u8) {
        self.bytes.push(v);
    }
    fn write_u16(&mut self, v: u16) {
        self.bytes.extend_from_slice(&v.to_be_bytes());
    }
    fn write_u32(&mut self, v: u32) {
        self.bytes.extend_from_slice(&v.to_be_bytes());
    }
    fn write_u64(&mut self, v: u64) {
        self.bytes.extend_from_slice(&v.to_be_bytes());
    }
    fn write_ipv4(&mut self, ip: [u8; 4]) {
        self.bytes.extend_from_slice(&ip);
    }
    fn write_string(&mut self, s: &str) {
        let b = s.as_bytes();
        self.write_u32(b.len() as u32);
        self.bytes.extend_from_slice(b);
    }
}

struct PacketReader<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> PacketReader<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self { data, pos: 0 }
    }
    fn read_u8(&mut self) -> Option<u8> {
        let b = *self.data.get(self.pos)?;
        self.pos += 1;
        Some(b)
    }
    fn read_u32(&mut self) -> Option<u32> {
        let slice = self.data.get(self.pos..self.pos + 4)?;
        self.pos += 4;
        Some(u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]))
    }
    fn read_u64(&mut self) -> Option<u64> {
        let slice = self.data.get(self.pos..self.pos + 8)?;
        self.pos += 8;
        Some(u64::from_be_bytes([
            slice[0], slice[1], slice[2], slice[3], slice[4], slice[5], slice[6], slice[7],
        ]))
    }
    fn read_ipv4(&mut self) -> Option<[u8; 4]> {
        let slice = self.data.get(self.pos..self.pos + 4)?;
        self.pos += 4;
        Some([slice[0], slice[1], slice[2], slice[3]])
    }
    fn read_string(&mut self) -> Option<String> {
        let len = self.read_u32()? as usize;
        let slice = self.data.get(self.pos..self.pos + len)?;
        self.pos += len;
        Some(String::from_utf8_lossy(slice).into_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::Ipv4Addr;

    #[test]
    fn packet_writer_reader_roundtrip() {
        let mut w = PacketWriter::new();
        w.write_u8(ID_JOIN_REQUEST);
        w.write_string("Stefano");
        w.write_ipv4(NO_PREFERRED_IP);
        w.write_u32(NETWORK_VERSION);
        w.write_string("secret");
        w.write_string("");

        let mut r = PacketReader::new(&w.bytes);
        assert_eq!(r.read_u8(), Some(ID_JOIN_REQUEST));
        assert_eq!(r.read_string().as_deref(), Some("Stefano"));
        assert_eq!(r.read_ipv4(), Some(NO_PREFERRED_IP));
        assert_eq!(r.read_u32(), Some(NETWORK_VERSION));
        assert_eq!(r.read_string().as_deref(), Some("secret"));
        assert_eq!(r.read_string().as_deref(), Some(""));
    }

    #[test]
    fn native_room_server_accepts_eden_join_handshake() {
        // Pick an ephemeral free UDP port
        let probe = UdpSocket::bind("127.0.0.1:0").unwrap();
        let port = probe.local_addr().unwrap().port();
        drop(probe);

        let mut server = NativeEdenRoomServer::start(NativeRoomConfig {
            name: "Test Switch Room".into(),
            description: "Local test".into(),
            port,
            max_members: 4,
            password: "pass".into(),
            preferred_game_name: "Mario Kart 8 Deluxe".into(),
            host_username: "Stefano".into(),
        })
        .unwrap();

        // Connect a real ENet client to our native room server
        let client_sock = UdpSocket::bind("127.0.0.1:0").unwrap();
        client_sock.set_nonblocking(true).unwrap();
        let mut client = Host::new(
            client_sock,
            HostSettings {
                peer_limit: 1,
                channel_limit: 1,
                ..Default::default()
            },
        )
        .unwrap();

        let target = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
        let peer_id = client.connect(target, 1, 0).unwrap().id();

        let mut connected = false;
        let mut got_join_success = false;
        let mut assigned_ip = [0u8; 4];

        for _ in 0..200 {
            if let Ok(Some(ev)) = client.service() {
                match ev.no_ref() {
                    EventNoRef::Connect { .. } => {
                        connected = true;
                        let mut req = PacketWriter::new();
                        req.write_u8(ID_JOIN_REQUEST);
                        req.write_string("Stefano");
                        req.write_ipv4(NO_PREFERRED_IP);
                        req.write_u32(NETWORK_VERSION);
                        req.write_string("pass");
                        req.write_string("");
                        client
                            .peer_mut(peer_id)
                            .send(0, &Packet::reliable(&req.bytes))
                            .unwrap();
                        client.flush();
                    }
                    EventNoRef::Receive { packet, .. } => {
                        let data = packet.data();
                        if let Some(&t) = data.first() {
                            if t == ID_JOIN_SUCCESS || t == ID_JOIN_SUCCESS_AS_MOD {
                                got_join_success = true;
                                assigned_ip = [data[1], data[2], data[3], data[4]];
                                break;
                            }
                        }
                    }
                    _ => {}
                }
            }
            thread::sleep(Duration::from_millis(5));
        }

        assert!(connected, "ENet client failed to connect");
        assert!(got_join_success, "Server did not reply with IdJoinSuccess");
        assert_eq!(assigned_ip, [192, 168, 1, 1]);
        assert_eq!(server.connected_members().len(), 1);
        assert_eq!(server.connected_members()[0].nickname, "Stefano");

        server.stop();
    }
}
