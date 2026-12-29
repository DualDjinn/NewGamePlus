#[cfg(target_os = "windows")]
mod win_vigem {
    use std::sync::Mutex;
    use vigem_client::{Client, TargetId, XButtons, XGamepad, Xbox360Wired};

    static VIRTUAL_PAD: Mutex<Option<Xbox360Wired<Client>>> = Mutex::new(None);

    pub fn check_vigem() -> bool {
        Client::connect().is_ok()
    }

    pub fn start_gamepad() -> Result<(), String> {
        let mut guard = VIRTUAL_PAD
            .lock()
            .map_err(|_| "Error interno bloqueando mando virtual".to_string())?;
        if guard.is_some() {
            return Ok(());
        }

        let client = Client::connect().map_err(|e| {
            format!(
                "No se pudo conectar al driver ViGEmBus ({:?}). Instálalo para habilitar el mando virtual de Jugador 2.",
                e
            )
        })?;

        let mut target = Xbox360Wired::new(client, TargetId::XBOX360_WIRED);
        target
            .plugin()
            .map_err(|e| format!("No se pudo conectar el mando virtual Xbox 360: {:?}", e))?;
        target
            .wait_ready()
            .map_err(|e| format!("El mando virtual no estuvo listo a tiempo: {:?}", e))?;

        *guard = Some(target);
        Ok(())
    }

    pub fn update_gamepad(
        buttons: u16,
        left_trigger: u8,
        right_trigger: u8,
        thumb_lx: i16,
        thumb_ly: i16,
        thumb_rx: i16,
        thumb_ry: i16,
    ) -> Result<(), String> {
        let mut guard = VIRTUAL_PAD
            .lock()
            .map_err(|_| "Error interno bloqueando mando virtual".to_string())?;
        let Some(target) = guard.as_mut() else {
            return Ok(());
        };
        let state = XGamepad {
            buttons: XButtons(buttons),
            left_trigger,
            right_trigger,
            thumb_lx,
            thumb_ly,
            thumb_rx,
            thumb_ry,
        };
        target
            .update(&state)
            .map_err(|e| format!("Error actualizando mando virtual: {:?}", e))
    }

    pub fn stop_gamepad() -> Result<(), String> {
        let mut guard = VIRTUAL_PAD
            .lock()
            .map_err(|_| "Error interno bloqueando mando virtual".to_string())?;
        if let Some(mut target) = guard.take() {
            let _ = target.unplug();
        }
        Ok(())
    }
}

#[tauri::command]
pub fn remote_coop_check_vigem() -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        Ok(win_vigem::check_vigem())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(false)
    }
}

#[tauri::command]
pub fn remote_coop_start_gamepad() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        win_vigem::start_gamepad()
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("El mando virtual solo está soportado en Windows.".into())
    }
}

#[tauri::command]
pub fn remote_coop_update_gamepad(
    buttons: u16,
    left_trigger: u8,
    right_trigger: u8,
    thumb_lx: i16,
    thumb_ly: i16,
    thumb_rx: i16,
    thumb_ry: i16,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        win_vigem::update_gamepad(
            buttons,
            left_trigger,
            right_trigger,
            thumb_lx,
            thumb_ly,
            thumb_rx,
            thumb_ry,
        )
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (
            buttons,
            left_trigger,
            right_trigger,
            thumb_lx,
            thumb_ly,
            thumb_rx,
            thumb_ry,
        );
        Ok(())
    }
}

#[tauri::command]
pub fn remote_coop_stop_gamepad() -> Result<(), String> {
    stop_web_server_inner();
    #[cfg(target_os = "windows")]
    {
        win_vigem::stop_gamepad()
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(())
    }
}

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex as StdMutex;

static WEB_SERVER_STOP: AtomicBool = AtomicBool::new(false);
static WEB_SERVER_RUNNING: AtomicBool = AtomicBool::new(false);
static WEB_SERVER_HTML: StdMutex<String> = StdMutex::new(String::new());

pub fn is_remote_coop_active() -> bool {
    WEB_SERVER_RUNNING.load(Ordering::SeqCst)
}

fn stop_web_server_inner() {
    WEB_SERVER_STOP.store(true, Ordering::SeqCst);
}

fn get_lan_ip() -> String {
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

fn escape_html_js(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_else(|_| "\"\"".to_string())
}

fn build_guest_html(
    supabase_url: &str,
    supabase_anon_key: &str,
    room_id: &str,
    game_title: &str,
    platform: &str,
) -> String {
    let url_js = escape_html_js(supabase_url);
    let key_js = escape_html_js(supabase_anon_key);
    let room_js = escape_html_js(room_id);
    let title_html = game_title
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    let plat_html = platform
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");

    format!(
        r##"<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>NewGame+ Co-op · {title_html}</title>
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{ background: #090b10; color: #f8fafc; font-family: system-ui, -apple-system, sans-serif; height: 100vh; display: flex; flex-direction: column; overflow: hidden; }}
  header {{ display: flex; align-items: center; justify-content: space-between; padding: 12px 18px; background: #141720; border-bottom: 1px solid rgba(255,255,255,0.08); }}
  header h1 {{ font-size: 15px; font-weight: 700; }}
  header p {{ font-size: 12px; color: rgba(255,255,255,0.55); margin-top: 2px; }}
  .actions {{ display: flex; gap: 8px; align-items: center; }}
  button {{ padding: 7px 14px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.08); color: #fff; font-size: 12.5px; font-weight: 600; cursor: pointer; }}
  button:hover {{ background: rgba(255,255,255,0.16); }}
  button.primary {{ background: #2563eb; border-color: #3b82f6; }}
  main {{ flex: 1; position: relative; background: #000; display: flex; align-items: center; justify-content: center; overflow: hidden; }}
  video {{ width: 100%; height: 100%; object-fit: contain; background: #000; display: none; }}
  #placeholder {{ text-align: center; color: rgba(255,255,255,0.7); font-size: 14px; padding: 24px; }}
  footer {{ display: flex; align-items: center; justify-content: space-between; padding: 10px 18px; background: #141720; border-top: 1px solid rgba(255,255,255,0.08); font-size: 12px; color: rgba(255,255,255,0.7); }}
  .pill {{ padding: 4px 10px; border-radius: 999px; background: rgba(255,255,255,0.08); font-weight: 600; }}
  .pill.ok {{ background: rgba(34,197,94,0.18); color: #86efac; }}
</style>
</head>
<body>
  <header>
    <div>
      <h1>Co-op Remoto · {title_html}</h1>
      <p>{plat_html} · Navegador P2P</p>
    </div>
    <div class="actions">
      <button id="unmuteBtn" class="primary" style="display:none;">Activar sonido</button>
      <button id="fsBtn">Pantalla completa</button>
    </div>
  </header>
  <main id="stage">
    <video id="video" autoplay playsinline></video>
    <div id="placeholder">Conectando con el anfitrión por WebRTC...</div>
  </main>
  <footer>
    <span id="status">Estado: Conectando...</span>
    <span id="pad" class="pill">Conecta un joystick (Jugador 2)</span>
  </footer>
  <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
  <script>
    (async () => {{
      const SUPABASE_URL = {url_js};
      const SUPABASE_KEY = {key_js};
      const ROOM_ID = {room_js};
      const video = document.getElementById('video');
      const placeholder = document.getElementById('placeholder');
      const statusEl = document.getElementById('status');
      const padEl = document.getElementById('pad');
      const fsBtn = document.getElementById('fsBtn');
      const unmuteBtn = document.getElementById('unmuteBtn');
      const stage = document.getElementById('stage');

      fsBtn.onclick = () => {{
        if (document.fullscreenElement) document.exitFullscreen();
        else stage.requestFullscreen();
      }};
      unmuteBtn.onclick = () => {{
        video.muted = false;
        video.play().catch(() => {{}});
        unmuteBtn.style.display = 'none';
      }};

      const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
      const pc = new RTCPeerConnection({{
        iceServers: [
          {{ urls: 'stun:stun.l.google.com:19302' }},
          {{ urls: 'stun:stun1.l.google.com:19302' }}
        ]
      }});
      let dc = null;
      const pendingIce = [];
      let remoteDescSet = false;

      pc.ondatachannel = (ev) => {{
        if (ev.channel.label === 'gamepad') {{
          dc = ev.channel;
        }}
      }};

      function axisToI16(v) {{
        const n = typeof v === 'number' && !isNaN(v) ? Math.max(-1, Math.min(1, v)) : 0;
        return Math.abs(n) < 0.06 ? 0 : Math.round(n * 32767);
      }}

      function readPad(gp) {{
        const p = (i) => Boolean(gp.buttons[i] && gp.buttons[i].pressed);
        let b = 0;
        if (p(12)) b |= 0x0001; if (p(13)) b |= 0x0002; if (p(14)) b |= 0x0004; if (p(15)) b |= 0x0008;
        if (p(9))  b |= 0x0010; if (p(8))  b |= 0x0020; if (p(10)) b |= 0x0040; if (p(11)) b |= 0x0080;
        if (p(4))  b |= 0x0100; if (p(5))  b |= 0x0200; if (p(16)) b |= 0x0400;
        if (p(0))  b |= 0x1000; if (p(1))  b |= 0x2000; if (p(2))  b |= 0x4000; if (p(3))  b |= 0x8000;
        const lt = Math.max(0, Math.min(255, Math.round(((gp.buttons[6] && gp.buttons[6].value) || 0) * 255)));
        const rt = Math.max(0, Math.min(255, Math.round(((gp.buttons[7] && gp.buttons[7].value) || 0) * 255)));
        return {{
          b, lt, rt,
          lx: axisToI16(gp.axes[0]),
          ly: axisToI16(-(gp.axes[1] || 0)),
          rx: axisToI16(gp.axes[2]),
          ry: axisToI16(-(gp.axes[3] || 0))
        }};
      }}

      let lastKey = '', lastT = 0;
      function poll() {{
        const pads = navigator.getGamepads ? navigator.getGamepads() : [];
        let gp = null;
        for (const x of pads) {{ if (x && x.connected) {{ gp = x; break; }} }}
        if (gp) {{
          padEl.textContent = 'Mando activo: ' + gp.id.slice(0, 36);
          padEl.className = 'pill ok';
          if (dc && dc.readyState === 'open') {{
            const pkt = readPad(gp);
            const k = `${{pkt.b}},${{pkt.lt}},${{pkt.rt}},${{pkt.lx}},${{pkt.ly}},${{pkt.rx}},${{pkt.ry}}`;
            const now = performance.now();
            if (k !== lastKey || now - lastT >= 120) {{
              lastKey = k; lastT = now;
              try {{ dc.send(JSON.stringify(pkt)); }} catch {{}}
            }}
          }}
        }} else {{
          padEl.textContent = 'Conecta un joystick (Jugador 2)';
          padEl.className = 'pill';
        }}
        requestAnimationFrame(poll);
      }}
      requestAnimationFrame(poll);

      pc.ontrack = (ev) => {{
        if (ev.streams && ev.streams[0]) {{
          video.srcObject = ev.streams[0];
          video.style.display = 'block';
          placeholder.style.display = 'none';
          video.play().catch(() => {{
            video.muted = true;
            video.play().catch(() => {{}});
            unmuteBtn.style.display = 'inline-block';
          }});
        }}
      }};

      const channel = sb.channel('remote-coop:' + ROOM_ID, {{ config: {{ broadcast: {{ self: false }} }} }});
      pc.onicecandidate = (ev) => {{
        if (ev.candidate) {{
          channel.send({{ type: 'broadcast', event: 'ice', payload: {{ from: 'guest', candidate: ev.candidate.toJSON() }} }});
        }}
      }};
      pc.onconnectionstatechange = () => {{
        const st = pc.connectionState;
        statusEl.textContent = 'Estado: ' + (st === 'connected' ? 'Conectado' : st === 'connecting' ? 'Conectando...' : st);
      }};

      channel
        .on('broadcast', {{ event: 'offer' }}, async ({{ payload }}) => {{
          if (!payload || !payload.sdp) return;
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          remoteDescSet = true;
          while (pendingIce.length > 0) {{
            const c = pendingIce.shift();
            try {{ await pc.addIceCandidate(new RTCIceCandidate(c)); }} catch {{}}
          }}
          const ans = await pc.createAnswer();
          await pc.setLocalDescription(ans);
          await channel.send({{ type: 'broadcast', event: 'answer', payload: {{ sdp: ans }} }});
        }})
        .on('broadcast', {{ event: 'ice' }}, async ({{ payload }}) => {{
          if (!payload || payload.from !== 'host' || !payload.candidate) return;
          if (!remoteDescSet) {{
            pendingIce.push(payload.candidate);
            return;
          }}
          try {{ await pc.addIceCandidate(new RTCIceCandidate(payload.candidate)); }} catch {{}}
        }});

      channel.subscribe(async (status) => {{
        if (status === 'SUBSCRIBED') {{
          await channel.send({{ type: 'broadcast', event: 'guest-ready', payload: {{ ts: Date.now() }} }});
        }}
      }});
    }})();
  </script>
</body>
</html>"##
    )
}

#[tauri::command]
pub fn remote_coop_start_web_server(
    supabase_url: String,
    supabase_anon_key: String,
    room_id: String,
    game_title: String,
    platform: String,
) -> Result<String, String> {
    let html = build_guest_html(
        &supabase_url,
        &supabase_anon_key,
        &room_id,
        &game_title,
        &platform,
    );
    {
        let mut guard = WEB_SERVER_HTML
            .lock()
            .map_err(|_| "Error interno actualizando página web de Co-op".to_string())?;
        *guard = html;
    }

    let ip = get_lan_ip();
    let url = format!("http://{}:43825/", ip);

    if WEB_SERVER_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        WEB_SERVER_STOP.store(false, Ordering::SeqCst);
        return Ok(url);
    }

    WEB_SERVER_STOP.store(false, Ordering::SeqCst);
    std::thread::spawn(move || {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::time::Duration;

        let Ok(listener) = TcpListener::bind("0.0.0.0:43825") else {
            WEB_SERVER_RUNNING.store(false, Ordering::SeqCst);
            return;
        };
        let _ = listener.set_nonblocking(true);

        loop {
            if WEB_SERVER_STOP.load(Ordering::SeqCst) {
                break;
            }
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
                    let mut buf = [0u8; 2048];
                    let _ = stream.read(&mut buf);
                    let body = WEB_SERVER_HTML
                        .lock()
                        .map(|g| g.clone())
                        .unwrap_or_default();
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    let _ = stream.write_all(resp.as_bytes());
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(60));
                }
                Err(_) => break,
            }
        }
        WEB_SERVER_RUNNING.store(false, Ordering::SeqCst);
    });

    Ok(url)
}

#[tauri::command]
pub fn remote_coop_stop_web_server() -> Result<(), String> {
    stop_web_server_inner();
    Ok(())
}
