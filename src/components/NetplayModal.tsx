import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import type { Game } from "../types";
import { useSocial } from "../context/SocialContext";
import "./NetplayModal.css";

interface NetplayModalProps {
  isOpen: boolean;
  onClose: () => void;
  game: Game;
  coreName: string;
  onNetplayStarted?: (isHost: boolean) => void;
}

export default function NetplayModal({
  isOpen,
  onClose,
  game,
  coreName,
  onNetplayStarted,
}: NetplayModalProps) {
  const { t } = useTranslation();
  const { profile, friends, sendMessage } = useSocial();
  const [mode, setMode] = useState<"create" | "join">("create");
  const [address, setAddress] = useState("");
  const [shareAddress, setShareAddress] = useState("");
  const [port, setPort] = useState(55435);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionInfo, setSessionInfo] = useState<{
    isHost: boolean;
    sessionId: string;
    address: string;
    port: number;
    romCrc32?: string | null;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [selectedFriendIds, setSelectedFriendIds] = useState<string[]>([]);
  const [invitedFriendIds, setInvitedFriendIds] = useState<Record<string, "sending" | "sent">>({});

  const toggleSelectFriend = (friendId: string) => {
    setSelectedFriendIds((prev) =>
      prev.includes(friendId) ? prev.filter((id) => id !== friendId) : [...prev, friendId]
    );
  };

  const sortedFriends = useMemo(() => {
    return [...friends].sort((a, b) => {
      const aOnline = a.presence?.status === "online" ? 0 : 1;
      const bOnline = b.presence?.status === "online" ? 0 : 1;
      if (aOnline !== bOnline) return aOnline - bOnline;
      return a.profile.display_name.localeCompare(b.profile.display_name);
    });
  }, [friends]);

  const effectiveAddress = (shareAddress.trim() || sessionInfo?.address || "").trim();

  const handleInviteFriend = async (friendId: string) => {
    if (!sessionInfo || !effectiveAddress) return;
    setInvitedFriendIds((prev) => ({ ...prev, [friendId]: "sending" }));
    const gameTitle = game.display_name || game.name;
    const errMsg = await sendMessage(
      friendId,
      `¡Únete a mi partida de ${gameTitle}!`,
      "netplay_invite",
      {
        game_title: gameTitle,
        platform: game.platform,
        core_name: coreName,
        rom_crc32: sessionInfo.romCrc32 || undefined,
        host_address: effectiveAddress,
        port: sessionInfo.port,
        room_code: sessionInfo.sessionId,
      }
    );
    if (errMsg) {
      setError(errMsg);
      setInvitedFriendIds((prev) => {
        const next = { ...prev };
        delete next[friendId];
        return next;
      });
    } else {
      setInvitedFriendIds((prev) => ({ ...prev, [friendId]: "sent" }));
    }
  };

  const copyToClipboard = async (text: string, field?: string) => {
    try {
      await navigator.clipboard.writeText(text);
      if (field) {
        setCopiedField(field);
        setTimeout(() => setCopiedField(null), 2000);
      } else {
        setCopiedAll(true);
        setTimeout(() => setCopiedAll(false), 2000);
      }
    } catch (err) {
      console.error("Failed to copy to clipboard:", err);
    }
  };

  const handleCopyInvite = () => {
    if (!sessionInfo) return;
    const gameTitle = game?.display_name || game?.name || "";
    const header = gameTitle ? `🎮 NewGame+ Netplay - ${gameTitle}` : "🎮 NewGame+ Netplay";
    const inviteText = `${header}
• IP: ${effectiveAddress}
• Puerto: ${sessionInfo.port}`;
    copyToClipboard(inviteText);
  };

  useEffect(() => {
    if (isOpen) {
      setMode("create");
      setAddress("");
      setShareAddress("");
      setPort(55435);
      setError(null);
      setSessionInfo(null);
      setCopiedField(null);
      setCopiedAll(false);
      setSelectedFriendIds([]);
      setInvitedFriendIds({});
    }
  }, [isOpen]);

  // Reset active session UI automatically if RetroArch exits
  useEffect(() => {
    if (!isOpen) return;
    let unlisten: (() => void) | undefined;
    listen("netplay-session-ended", () => {
      setSessionInfo(null);
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, [isOpen]);

  const handleCreateRoom = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const { netplayCreateRoom } = await import("../lib/tauri");
      const session = await netplayCreateRoom(coreName, game.rom_path, port);
      const finalAddress = shareAddress.trim() || session.address;
      setSessionInfo({
        isHost: true,
        sessionId: session.session_id,
        address: session.address,
        port: session.port,
        romCrc32: session.rom_crc32 ?? null,
      });
      setShareAddress(finalAddress);

      // Enviar invitación automática por chat a los amigos seleccionados antes de abrir RetroArch
      if (selectedFriendIds.length > 0 && finalAddress) {
        const gameTitle = game.display_name || game.name;
        const nextStatus: Record<string, "sending" | "sent"> = {};
        for (const fid of selectedFriendIds) {
          nextStatus[fid] = "sending";
        }
        setInvitedFriendIds((prev) => ({ ...prev, ...nextStatus }));

        await Promise.all(
          selectedFriendIds.map(async (fid) => {
            const errMsg = await sendMessage(
              fid,
              `¡Únete a mi partida de ${gameTitle}!`,
              "netplay_invite",
              {
                game_title: gameTitle,
                platform: game.platform,
                core_name: coreName,
                rom_crc32: session.rom_crc32 || undefined,
                host_address: finalAddress,
                port: session.port,
                room_code: session.session_id,
              }
            );
            if (!errMsg) {
              setInvitedFriendIds((prev) => ({ ...prev, [fid]: "sent" }));
            }
          })
        );
      }

      onNetplayStarted?.(true);
    } catch (e: unknown) {
      setError(t("netplay.errorLaunch", { error: String(e) }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleJoinRoom = async () => {
    if (!address.trim()) {
      setError("Por favor ingresa la dirección IP del anfitrión");
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const { netplayJoinRoom } = await import("../lib/tauri");
      const session = await netplayJoinRoom(
        coreName,
        game.rom_path,
        address.trim(),
        port,
        "direct"
      );
      setSessionInfo({
        isHost: false,
        sessionId: session.session_id,
        address: session.address,
        port: session.port,
      });
      onNetplayStarted?.(false);
    } catch (e: unknown) {
      setError(t("netplay.errorLaunch", { error: String(e) }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleStopNetplay = async () => {
    setIsLoading(true);
    try {
      const { netplayStop } = await import("../lib/tauri");
      await netplayStop();
      setSessionInfo(null);
    } catch (e: unknown) {
      console.error("Error stopping netplay:", e);
    } finally {
      setIsLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal modal-netplay"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={t("netplay.title")}
      >
        <div className="modal-header">
          <h2>{t("netplay.title")}</h2>
          <button className="modal-close" onClick={onClose} aria-label={t("common.close")}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {sessionInfo ? (
          <div className="modal-body netplay-active">
            <div className="netplay-status">
              <span className={`status-indicator ${sessionInfo.isHost ? "host" : "client"}`} />
              <span>{t(sessionInfo.isHost ? "netplay.waitingPlayers" : "netplay.connected")}</span>
            </div>

            <div className="netplay-info-grid">
              <div className="info-item">
                <label>{t("netplay.address")}</label>
                <div
                  className="info-value-box"
                  onClick={() => copyToClipboard(sessionInfo.address, "address")}
                  title={t("netplay.copyValue", "Copiar")}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      copyToClipboard(sessionInfo.address, "address");
                    }
                  }}
                >
                  <code>{sessionInfo.address}</code>
                  <span className={`info-copy-btn ${copiedField === "address" ? "copied" : ""}`}>
                    {copiedField === "address" ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                      </svg>
                    )}
                  </span>
                </div>
              </div>

              <div className="info-item">
                <label>{t("netplay.port")}</label>
                <div
                  className="info-value-box"
                  onClick={() => copyToClipboard(String(sessionInfo.port), "port")}
                  title={t("netplay.copyValue", "Copiar")}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      copyToClipboard(String(sessionInfo.port), "port");
                    }
                  }}
                >
                  <code>{sessionInfo.port}</code>
                  <span className={`info-copy-btn ${copiedField === "port" ? "copied" : ""}`}>
                    {copiedField === "port" ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                      </svg>
                    )}
                  </span>
                </div>
              </div>
            </div>

            {sessionInfo.isHost && (
              <>
                <div className="form-group netplay-share-ip-group">
                  <label htmlFor="netplay-share-ip">IP para compartir (LAN / Tailscale / Pública)</label>
                  <input
                    id="netplay-share-ip"
                    type="text"
                    value={shareAddress}
                    onChange={(e) => setShareAddress(e.target.value)}
                    placeholder={sessionInfo.address}
                  />
                </div>

                {profile && sortedFriends.length > 0 && (
                  <div className="netplay-invite-friends">
                    <div className="netplay-invite-friends-title">Invitar a un amigo por chat</div>
                    <div className="netplay-invite-friends-list">
                      {sortedFriends.map((f) => {
                        const st = invitedFriendIds[f.profile.id];
                        const isOnline = f.presence?.status === "online";
                        return (
                          <div key={f.profile.id} className="netplay-invite-friend-row">
                            <div className="netplay-invite-friend-info">
                              <span
                                className={`netplay-friend-dot ${isOnline ? "online" : "offline"}`}
                                aria-hidden="true"
                              />
                              <span className="netplay-invite-friend-name">
                                {f.profile.display_name}
                              </span>
                            </div>
                            <button
                              type="button"
                              className={`netplay-invite-send-btn ${st === "sent" ? "sent" : ""}`}
                              disabled={st === "sending" || st === "sent" || !effectiveAddress}
                              onClick={() => void handleInviteFriend(f.profile.id)}
                            >
                              {st === "sending"
                                ? "Enviando..."
                                : st === "sent"
                                  ? "Enviado ✓"
                                  : "Invitar"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <p className="netplay-hint">
                  RetroArch ya está corriendo como anfitrión. Envía la invitación por chat o comparte tu IP y puerto.
                </p>
              </>
            )}

            {!sessionInfo.isHost && (
              <p className="netplay-hint">{t("netplay.sessionJoined", { sessionId: sessionInfo.sessionId })}</p>
            )}

            <div className="modal-actions netplay-active-actions">
              <button
                type="button"
                className={`modal-btn modal-btn-copy ${copiedAll ? "copied" : ""}`}
                onClick={handleCopyInvite}
                title={t("netplay.copyInvite")}
              >
                {copiedAll ? (
                  <>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>{t("netplay.copied")}</span>
                  </>
                ) : (
                  <>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                    <span>{t("netplay.copyInvite")}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                className="modal-btn modal-btn-danger"
                onClick={handleStopNetplay}
                disabled={isLoading}
              >
                {isLoading ? (
                  <>
                    <span className="modal-btn-spinner" />
                    <span>{t("common.loading")}</span>
                  </>
                ) : (
                  <>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="6" y="6" width="12" height="12" rx="2" />
                    </svg>
                    <span>{t("netplay.stop")}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          <div className="modal-body">
            <div className="netplay-mode-tabs">
              <button
                type="button"
                className={`netplay-tab ${mode === "create" ? "active" : ""}`}
                onClick={() => setMode("create")}
              >
                {t("netplay.createRoom")}
              </button>
              <button
                type="button"
                className={`netplay-tab ${mode === "join" ? "active" : ""}`}
                onClick={() => setMode("join")}
              >
                {t("netplay.joinRoom")}
              </button>
            </div>

            {mode === "create" && (
              <div className="netplay-form">
                <div className="form-group">
                  <label htmlFor="netplay-port">{t("netplay.port")}</label>
                  <input
                    id="netplay-port"
                    type="number"
                    value={port}
                    onChange={(e) => setPort(Math.max(1, Math.min(65535, parseInt(e.target.value) || 55435)))}
                    min="1"
                    max="65535"
                    placeholder={t("netplay.portPlaceholder")}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="netplay-pre-ip">IP a compartir (opcional: Tailscale / Radmin / Pública)</label>
                  <input
                    id="netplay-pre-ip"
                    type="text"
                    value={shareAddress}
                    onChange={(e) => setShareAddress(e.target.value)}
                    placeholder="Vacío = usar IP local automáticamente"
                  />
                </div>
                <div className="form-group">
                  <label>{t("netplay.core")}</label>
                  <code>{coreName}</code>
                </div>

                {profile && sortedFriends.length > 0 && (
                  <div className="netplay-invite-friends">
                    <div className="netplay-invite-friends-title">
                      Invitar amigos automáticamente al crear sala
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
                            onClick={() => toggleSelectFriend(f.profile.id)}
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
                )}

                {error && <div className="netplay-error">{error}</div>}

                <div className="modal-actions">
                  <button
                    type="button"
                    className="modal-btn modal-btn-primary"
                    onClick={handleCreateRoom}
                    disabled={isLoading}
                  >
                    {isLoading ? (
                      <>
                        <span className="modal-btn-spinner" />
                        <span>{t("common.loading")}</span>
                      </>
                    ) : (
                      <>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M12 5v14M5 12h14" />
                        </svg>
                        <span>
                          {selectedFriendIds.length > 0
                            ? `Crear Sala e Invitar (${selectedFriendIds.length})`
                            : t("netplay.create")}
                        </span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className="modal-btn modal-btn-secondary"
                    onClick={onClose}
                    disabled={isLoading}
                  >
                    {t("netplay.cancel")}
                  </button>
                </div>
              </div>
            )}

            {mode === "join" && (
              <div className="netplay-form">
                <div className="form-group">
                  <label htmlFor="netplay-address">{t("netplay.address")}</label>
                  <input
                    id="netplay-address"
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder={t("netplay.addressPlaceholder")}
                    autoFocus
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="netplay-port-join">{t("netplay.port")}</label>
                  <input
                    id="netplay-port-join"
                    type="number"
                    value={port}
                    onChange={(e) => setPort(Math.max(1, Math.min(65535, parseInt(e.target.value) || 55435)))}
                    min="1"
                    max="65535"
                    placeholder={t("netplay.portPlaceholder")}
                  />
                </div>
                <div className="form-group">
                  <label>{t("netplay.core")}</label>
                  <code>{coreName}</code>
                </div>

                {error && <div className="netplay-error">{error}</div>}

                <div className="modal-actions">
                  <button
                    type="button"
                    className="modal-btn modal-btn-primary"
                    onClick={handleJoinRoom}
                    disabled={isLoading}
                  >
                    {isLoading ? (
                      <>
                        <span className="modal-btn-spinner" />
                        <span>{t("common.loading")}</span>
                      </>
                    ) : (
                      <>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M16 21l-7-7 7-7" />
                          <path d="M9 21h10v-10" />
                        </svg>
                        <span>{t("netplay.join")}</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className="modal-btn modal-btn-secondary"
                    onClick={onClose}
                    disabled={isLoading}
                  >
                    {t("netplay.cancel")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}