import { useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Game } from "../types";
import { useSocial } from "../context/SocialContext";
import {
  remoteCoopCheckVigem,
  remoteCoopStartWebServer,
  remoteCoopStopWebServer,
} from "../lib/tauri";
import {
  startRemoteCoopHost,
  joinRemoteCoopGuest,
  type RemoteCoopConnectionState,
  type RemoteCoopHostHandle,
  type RemoteCoopGuestHandle,
} from "../lib/remoteCoop";
import "./NetplayModal.css";
import "./RemoteCoopModal.css";

interface HostProps {
  mode: "host";
  isOpen: boolean;
  onClose: () => void;
  game: Game;
  onLaunchGame?: () => void;
}

interface GuestProps {
  mode: "guest";
  isOpen: boolean;
  onClose: () => void;
  roomId: string;
  gameTitle: string;
  platform: string;
}

type RemoteCoopModalProps = HostProps | GuestProps;

export default function RemoteCoopModal(props: RemoteCoopModalProps) {
  const { isOpen, onClose, mode } = props;
  const { profile, friends, sendMessage } = useSocial();

  const [vigemInstalled, setVigemInstalled] = useState<boolean | null>(null);
  const [selectedFriendIds, setSelectedFriendIds] = useState<string[]>([]);
  const [connState, setConnState] = useState<RemoteCoopConnectionState>("idle");
  const [detailMsg, setDetailMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guestPadActive, setGuestPadActive] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [webLink, setWebLink] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [localGamepadName, setLocalGamepadName] = useState<string | null>(null);
  const [hasRemoteStream, setHasRemoteStream] = useState(false);

  const hostHandleRef = useRef<RemoteCoopHostHandle | null>(null);
  const guestHandleRef = useRef<RemoteCoopGuestHandle | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewerWrapRef = useRef<HTMLDivElement | null>(null);

  const sortedFriends = useMemo(() => {
    return [...friends].sort((a, b) => {
      const aOnline = a.presence?.status === "online" ? 0 : 1;
      const bOnline = b.presence?.status === "online" ? 0 : 1;
      if (aOnline !== bOnline) return aOnline - bOnline;
      return a.profile.display_name.localeCompare(b.profile.display_name);
    });
  }, [friends]);

  // Check ViGEmBus when opening in Host mode
  useEffect(() => {
    if (!isOpen || mode !== "host") return;
    setError(null);
    setDetailMsg(null);
    setMinimized(false);
    setSelectedFriendIds([]);
    remoteCoopCheckVigem()
      .then(setVigemInstalled)
      .catch(() => setVigemInstalled(false));
  }, [isOpen, mode]);

  // Auto-connect when opening in Guest mode
  useEffect(() => {
    if (!isOpen || mode !== "guest") return;
    let cancelled = false;
    setError(null);
    setDetailMsg(null);
    setHasRemoteStream(false);
    setConnState("connecting");

    // Pause launcher background music while watching/playing remote stream
    window.dispatchEvent(new CustomEvent("game-launched"));

    joinRemoteCoopGuest({
      roomId: props.roomId,
      onStateChange: (st, detail) => {
        if (cancelled) return;
        setConnState(st);
        if (detail) setDetailMsg(detail);
      },
      onRemoteStream: (stream) => {
        if (cancelled) return;
        setHasRemoteStream(true);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      },
      onLocalGamepadName: (name) => {
        if (!cancelled) setLocalGamepadName(name);
      },
    })
      .then((handle) => {
        if (cancelled) {
          void handle.stop();
        } else {
          guestHandleRef.current = handle;
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setConnState("error");
          setError(err instanceof Error ? err.message : String(err));
        }
      });

    return () => {
      cancelled = true;
      const h = guestHandleRef.current;
      guestHandleRef.current = null;
      if (h) void h.stop();
      window.dispatchEvent(new CustomEvent("game-closed"));
    };
  }, [isOpen, mode, mode === "guest" ? props.roomId : ""]);

  // Clean up host session on unmount
  useEffect(() => {
    return () => {
      if (hostHandleRef.current) {
        void hostHandleRef.current.stop();
        hostHandleRef.current = null;
      }
    };
  }, []);

  if (!isOpen) return null;

  const toggleFriend = (fid: string) => {
    setSelectedFriendIds((prev) =>
      prev.includes(fid) ? prev.filter((id) => id !== fid) : [...prev, fid]
    );
  };

  const handleStartHost = async () => {
    if (mode !== "host") return;
    setError(null);
    setDetailMsg(null);
    setConnState("selecting_screen");

    const roomId = `rc-${Math.random().toString(36).slice(2, 10)}`;
    const gameTitle = props.game.display_name || props.game.name;
    const sbUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || "";
    const sbKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || "";

    try {
      // 1. Iniciar servidor web primero para marcar Co-op activo (evita que NewGame+ se oculte al lanzar el juego)
      if (sbUrl && sbKey) {
        try {
          const url = await remoteCoopStartWebServer(
            sbUrl,
            sbKey,
            roomId,
            gameTitle,
            props.game.platform
          );
          setWebLink(url);
        } catch {
          setWebLink(null);
        }
      }

      // 2. Lanzar el juego primero para que su ventana ya aparezca en el selector de Windows
      if (props.onLaunchGame) {
        setDetailMsg("Abriendo el juego para que puedas elegir su ventana...");
        props.onLaunchGame();
        await new Promise((r) => setTimeout(r, 2200));
        try {
          const win = getCurrentWindow();
          await win.unminimize();
          await win.show();
          await win.setFocus();
        } catch {
          // ignore focus error
        }
      }

      // 3. Abrir selector de ventana (ahora la ventana del juego ya está disponible)
      const handle = await startRemoteCoopHost({
        roomId,
        onStateChange: (st, detail) => {
          setConnState(st);
          setDetailMsg(detail ?? null);
        },
        onGamepadConnected: (active) => setGuestPadActive(active),
      });
      hostHandleRef.current = handle;

      if (selectedFriendIds.length > 0) {
        await Promise.all(
          selectedFriendIds.map((fid) =>
            sendMessage(
              fid,
              `¡Únete a mi Co-op Remoto de ${gameTitle}!`,
              "netplay_invite",
              {
                mode: "remote_coop",
                game_title: gameTitle,
                platform: props.game.platform,
                room_code: roomId,
              }
            )
          )
        );
      }
    } catch (err) {
      await remoteCoopStopWebServer().catch(() => {});
      setWebLink(null);
      setConnState("idle");
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStopAndClose = async () => {
    if (hostHandleRef.current) {
      await hostHandleRef.current.stop();
      hostHandleRef.current = null;
    }
    if (guestHandleRef.current) {
      await guestHandleRef.current.stop();
      guestHandleRef.current = null;
    }
    await remoteCoopStopWebServer().catch(() => {});
    setWebLink(null);
    setCopiedLink(false);
    setConnState("idle");
    setGuestPadActive(false);
    onClose();
  };

  const handleToggleFullscreen = () => {
    const el = viewerWrapRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void el.requestFullscreen();
    }
  };

  // ================= GUEST VIEWER UI =================
  if (mode === "guest") {
    return (
      <div className="remote-coop-overlay" onClick={() => void handleStopAndClose()}>
        <div
          className="remote-coop-modal is-guest"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
        >
          <div className="remote-coop-header">
            <div className="remote-coop-header-left">
              <h2>Co-op Remoto · {props.gameTitle}</h2>
              <p>{props.platform} · Streaming P2P en vivo</p>
            </div>
            <div className="remote-coop-header-actions">
              <button
                type="button"
                className="remote-coop-btn"
                onClick={handleToggleFullscreen}
                disabled={!hasRemoteStream}
              >
                Pantalla completa
              </button>
              <button
                type="button"
                className="remote-coop-btn danger"
                onClick={() => void handleStopAndClose()}
              >
                Salir
              </button>
            </div>
          </div>

          <div className="remote-coop-viewer-wrap" ref={viewerWrapRef}>
            <video
              ref={videoRef}
              className="remote-coop-video"
              autoPlay
              playsInline
              style={{ display: hasRemoteStream ? "block" : "none" }}
            />
            {!hasRemoteStream && (
              <div className="remote-coop-viewer-placeholder">
                <div className="hero-spinner" />
                <span>
                  {error
                    ? error
                    : detailMsg || "Conectando con el anfitrión por WebRTC..."}
                </span>
              </div>
            )}
          </div>

          <div className="remote-coop-footer-bar">
            <span>
              Estado:{" "}
              <strong>
                {connState === "connected"
                  ? "Conectado"
                  : connState === "connecting"
                    ? "Conectando..."
                    : connState === "error"
                      ? "Error"
                      : "Desconectado"}
              </strong>
            </span>
            <span className={`remote-coop-pad-pill ${localGamepadName ? "active" : ""}`}>
              {localGamepadName
                ? `Mando activo: ${localGamepadName.slice(0, 36)}`
                : "Conecta un joystick (se enviará como Jugador 2)"}
            </span>
          </div>
        </div>
      </div>
    );
  }

  // ================= HOST MODAL UI =================
  const isHosting =
    connState === "waiting" || connState === "connecting" || connState === "connected";

  if (isHosting && minimized) {
    return (
      <div className="remote-coop-floating-pill">
        <span
          className={`remote-coop-dot ${connState === "connected" ? "connected" : ""}`}
        />
        <span className="remote-coop-pill-label">
          {connState === "connected"
            ? guestPadActive
              ? "Co-op activo · Jugador 2 conectado"
              : "Co-op activo · Transmitiendo"
            : "Co-op activo · Esperando amigo..."}
        </span>
        <button
          type="button"
          className="remote-coop-btn"
          onClick={() => setMinimized(false)}
        >
          Ver
        </button>
        <button
          type="button"
          className="remote-coop-btn danger"
          onClick={() => void handleStopAndClose()}
        >
          Detener
        </button>
      </div>
    );
  }

  return (
    <div className="remote-coop-overlay" onClick={() => (isHosting ? setMinimized(true) : onClose())}>
      <div
        className="remote-coop-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="remote-coop-header">
          <div className="remote-coop-header-left">
            <h2>Co-op Remoto · {props.game.display_name || props.game.name}</h2>
            <p>Comparte tu pantalla y recibe el joystick de tu amigo como Jugador 2.</p>
          </div>
          <button
            type="button"
            className="modal-close"
            onClick={() => (isHosting ? setMinimized(true) : void handleStopAndClose())}
            aria-label={isHosting ? "Minimizar" : "Cerrar"}
            title={isHosting ? "Minimizar sin cortar la transmisión" : "Cerrar"}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="remote-coop-body">
          {vigemInstalled === true && (
            <div className="remote-coop-vigem-banner ok">
              <span>Driver ViGEmBus detectado — el mando de tu amigo funcionará como Jugador 2.</span>
            </div>
          )}
          {vigemInstalled === false && (
            <div className="remote-coop-vigem-banner warn">
              <span>
                Falta <strong>ViGEmBus</strong> para emular el mando de tu amigo (el video igual funciona).
              </span>
              <a
                href="https://github.com/nefarius/ViGEmBus/releases/latest"
                target="_blank"
                rel="noreferrer"
                className="remote-coop-vigem-link"
              >
                Descargar
              </a>
            </div>
          )}

          {error && <div className="netplay-error">{error}</div>}

          {isHosting ? (
            <>
              <div className="remote-coop-status-box">
                <span
                  className={`remote-coop-dot ${
                    connState === "connected" ? "connected" : ""
                  }`}
                />
                <span>
                  {connState === "connected"
                    ? guestPadActive
                      ? "Amigo conectado · Mando virtual Jugador 2 activo"
                      : "Amigo conectado · Transmitiendo video y audio"
                    : connState === "connecting"
                      ? "Tu amigo se está conectando..."
                      : detailMsg || "Transmitiendo. Esperando a que tu amigo pulse Unirse en el chat..."}
                </span>
              </div>

              {webLink && (
                <div className="form-group">
                  <label>Link para navegador (tu amigo no necesita instalar NewGame+)</label>
                  <div
                    className="info-value-box"
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      navigator.clipboard.writeText(webLink).catch(() => {});
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 2000);
                    }}
                    title="Copiar link"
                  >
                    <code>{webLink}</code>
                    <span className={`info-copy-btn ${copiedLink ? "copied" : ""}`}>
                      {copiedLink ? "Copiado ✓" : "Copiar"}
                    </span>
                  </div>
                </div>
              )}

              <div className="modal-actions">
                <button
                  type="button"
                  className="remote-coop-btn primary"
                  onClick={() => {
                    void hostHandleRef.current?.replaceVideoWindow().catch(() => {});
                  }}
                >
                  Cambiar ventana
                </button>
                <button
                  type="button"
                  className="remote-coop-btn"
                  onClick={() => setMinimized(true)}
                >
                  Minimizar
                </button>
                <button
                  type="button"
                  className="remote-coop-btn danger"
                  onClick={() => void handleStopAndClose()}
                >
                  Detener Co-op Remoto
                </button>
              </div>
            </>
          ) : (
            <>
              {profile && sortedFriends.length > 0 ? (
                <div className="netplay-invite-friends">
                  <div className="netplay-invite-friends-title">
                    Elige a quién invitar por chat
                  </div>
                  <div className="netplay-invite-friends-list">
                    {sortedFriends.map((f) => {
                      const isSelected = selectedFriendIds.includes(f.profile.id);
                      const isOnline = f.presence?.status === "online";
                      return (
                        <button
                          key={f.profile.id}
                          type="button"
                          className={`netplay-invite-friend-row selectable ${isSelected ? "selected" : ""}`}
                          onClick={() => toggleFriend(f.profile.id)}
                        >
                          <div className="netplay-invite-friend-info">
                            <span
                              className={`netplay-friend-dot ${isOnline ? "online" : "offline"}`}
                              aria-hidden="true"
                            />
                            <span className="netplay-invite-friend-name">
                              {f.profile.display_name}
                            </span>
                          </div>
                          <span className={`netplay-invite-send-btn ${isSelected ? "sent" : ""}`}>
                            {isSelected ? "Seleccionado ✓" : "Elegir"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="netplay-hint">
                  Inicia sesión en el panel Social y agrega un amigo para enviarle la invitación por chat.
                </p>
              )}

              <p className="netplay-hint">
                Al iniciar, NewGame+ abrirá primero el juego y luego te mostrará el selector para que elijas directamente la ventana del juego.
              </p>

              <div className="modal-actions">
                <button
                  type="button"
                  className="remote-coop-btn primary"
                  disabled={connState === "selecting_screen"}
                  onClick={() => void handleStartHost()}
                >
                  {connState === "selecting_screen"
                    ? detailMsg || "Eligiendo ventana..."
                    : selectedFriendIds.length > 0
                      ? "Abrir juego e Invitar"
                      : "Abrir juego y generar link"}
                </button>
                <button type="button" className="remote-coop-btn" onClick={onClose}>
                  Cancelar
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
