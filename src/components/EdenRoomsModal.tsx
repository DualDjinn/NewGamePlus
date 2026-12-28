import { useCallback, useEffect, useMemo, useState } from "react";
import type { EdenHostRoomStatus, EdenRoom, Game } from "../types";
import {
  fetchEdenRooms,
  getEdenRoomStatus,
  launchEdenMultiplayer,
  startEdenRoom,
  stopEdenRoom,
} from "../lib/tauri";
import {
  filterEdenRooms,
  findBestSwitchGameForRoom,
  isSwitchGame,
} from "../lib/edenRooms";
import { useSocial } from "../context/SocialContext";
import { CheckIcon, CloseIcon, LockIcon, RefreshIcon } from "./icons";
import "./EdenRoomsModal.css";

interface EdenRoomsModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Optional focused Switch game. When null/undefined, opens in Global Switch Explorer mode. */
  game?: Game | null;
  /** All games in library (used to pick/auto-match Switch ROMs in Explorer or Host mode). */
  allGames: Game[];
}

type ModalTab = "public" | "direct" | "host";

const NICK_STORAGE_KEY = "ngp_eden_nickname";

function getInitialNickname(profileName?: string | null): string {
  try {
    const saved = localStorage.getItem(NICK_STORAGE_KEY);
    if (saved && saved.trim().length >= 4) return saved.trim();
  } catch {
    // ignore
  }
  if (profileName && profileName.trim().length >= 4) {
    return profileName.trim().slice(0, 20);
  }
  return "Player1";
}

export default function EdenRoomsModal({
  isOpen,
  onClose,
  game,
  allGames,
}: EdenRoomsModalProps) {
  const { profile, friends, sendMessage } = useSocial();
  const switchGames = useMemo(
    () =>
      allGames
        .filter(isSwitchGame)
        .sort((a, b) =>
          (a.display_name || a.name).localeCompare(b.display_name || b.name)
        ),
    [allGames]
  );

  const [tab, setTab] = useState<ModalTab>("public");
  const [nickname, setNickname] = useState(() =>
    getInitialNickname(profile?.display_name || profile?.handle)
  );

  // Public lobby state
  const [rooms, setRooms] = useState<EdenRoom[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [onlyCurrentGame, setOnlyCurrentGame] = useState(Boolean(game));
  const [searchQuery, setSearchQuery] = useState("");
  const [hideFull, setHideFull] = useState(false);
  const [hidePassword, setHidePassword] = useState(false);
  const [expandedRoomKey, setExpandedRoomKey] = useState<string | null>(null);
  const [joiningRoom, setJoiningRoom] = useState<EdenRoom | null>(null);
  const [joinPassword, setJoinPassword] = useState("");
  const [selectedRomPath, setSelectedRomPath] = useState<string>(
    game?.rom_path || switchGames[0]?.rom_path || ""
  );

  // Direct connect state
  const [directAddress, setDirectAddress] = useState("");
  const [directPort, setDirectPort] = useState(24872);
  const [directPassword, setDirectPassword] = useState("");

  // Host room state
  const [hostStatus, setHostStatus] = useState<EdenHostRoomStatus | null>(null);
  const [hostRoomName, setHostRoomName] = useState(() =>
    game ? `Sala ${game.display_name || game.name}`.slice(0, 40) : "Sala Switch NewGame+"
  );
  const [hostDescription, setHostDescription] = useState("");
  const [hostPort, setHostPort] = useState(24872);
  const [hostMaxPlayers, setHostMaxPlayers] = useState(8);
  const [hostPassword, setHostPassword] = useState("");
  const [shareAddress, setShareAddress] = useState("");
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [invitedFriendIds, setInvitedFriendIds] = useState<
    Record<string, "sending" | "sent">
  >({});

  // Launching / action feedback
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const persistNickname = (val: string) => {
    setNickname(val);
    try {
      localStorage.setItem(NICK_STORAGE_KEY, val);
    } catch {
      // ignore
    }
  };

  const loadRooms = useCallback(async () => {
    setLoadingRooms(true);
    setRoomsError(null);
    try {
      const list = await fetchEdenRooms();
      setRooms(list);
    } catch (err) {
      setRoomsError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  const refreshHostStatus = useCallback(async () => {
    try {
      const st = await getEdenRoomStatus();
      setHostStatus(st);
      if (st.publicIp) {
        setShareAddress((prev) => prev || st.publicIp || "");
      } else if (st.localIp) {
        setShareAddress((prev) => prev || st.localIp || "");
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setOnlyCurrentGame(Boolean(game));
    setSelectedRomPath(game?.rom_path || switchGames[0]?.rom_path || "");
    if (game) {
      setHostRoomName(`Sala ${game.display_name || game.name}`.slice(0, 40));
    }
    setActionError(null);
    setBusyMessage(null);
    setJoiningRoom(null);
    setJoinPassword("");
    loadRooms();
    refreshHostStatus();
  }, [isOpen, game, switchGames, loadRooms, refreshHostStatus]);

  useEffect(() => {
    if (!isOpen || !hostStatus?.active) return;
    const timer = window.setInterval(() => {
      void refreshHostStatus();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [isOpen, hostStatus?.active, refreshHostStatus]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (joiningRoom) {
          setJoiningRoom(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, joiningRoom, onClose]);

  const filteredRooms = useMemo(
    () =>
      filterEdenRooms(rooms, {
        game,
        onlyCurrentGame,
        query: searchQuery,
        hideFull,
        hidePassword,
      }),
    [rooms, game, onlyCurrentGame, searchQuery, hideFull, hidePassword]
  );

  const sortedFriends = useMemo(() => {
    return [...friends].sort((a, b) => {
      const aOn = a.presence?.status === "online" ? 0 : 1;
      const bOn = b.presence?.status === "online" ? 0 : 1;
      if (aOn !== bOn) return aOn - bOn;
      return a.profile.display_name.localeCompare(b.profile.display_name);
    });
  }, [friends]);

  const selectedGameObj = useMemo(
    () =>
      game ||
      switchGames.find((g) => g.rom_path === selectedRomPath) ||
      switchGames[0] ||
      null,
    [game, switchGames, selectedRomPath]
  );

  const handleLaunchIntoRoom = async (params: {
    romPath: string;
    address: string;
    port: number;
    password?: string;
    label: string;
  }) => {
    if (!params.romPath) {
      setActionError("No tenés ningún juego de Switch seleccionado en tu biblioteca.");
      return;
    }
    setActionError(null);
    setBusyMessage(`Conectando a ${params.label}...`);
    try {
      await launchEdenMultiplayer({
        romPath: params.romPath,
        address: params.address,
        port: params.port,
        nickname: nickname.trim() || "Player1",
        password: params.password || null,
      });
      setJoiningRoom(null);
      setBusyMessage(null);
    } catch (err) {
      setBusyMessage(null);
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleClickJoinPublicRoom = (room: EdenRoom) => {
    setActionError(null);
    const matched = game || findBestSwitchGameForRoom(room, switchGames);
    if (matched) {
      setSelectedRomPath(matched.rom_path);
    }
    // If password required or in global explorer mode without an exact single game lock, show quick confirm/picker
    if (room.hasPassword || !game) {
      setJoiningRoom(room);
      setJoinPassword("");
      return;
    }
    void handleLaunchIntoRoom({
      romPath: game.rom_path,
      address: room.address,
      port: room.port,
      label: room.name || room.address,
    });
  };

  const handleStartHostRoom = async () => {
    setActionError(null);
    setBusyMessage("Iniciando sala de Switch...");
    try {
      const targetGameTitle = selectedGameObj
        ? selectedGameObj.display_name || selectedGameObj.name
        : "";
      const st = await startEdenRoom({
        roomName: hostRoomName.trim(),
        description: hostDescription.trim(),
        port: hostPort,
        maxPlayers: hostMaxPlayers,
        password: hostPassword.trim() || null,
        preferredGame: targetGameTitle,
        nickname: nickname.trim() || "Player1",
        isPublic: false,
      });
      setHostStatus(st);
      if (st.publicIp) setShareAddress(st.publicIp);
      else if (st.localIp) setShareAddress(st.localIp);
      setInvitedFriendIds({});
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyMessage(null);
    }
  };

  const handleStopHostRoom = async () => {
    setActionError(null);
    try {
      await stopEdenRoom();
      await refreshHostStatus();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  const copyValue = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // ignore
    }
  };

  const effectiveShareIp = (
    shareAddress.trim() ||
    hostStatus?.publicIp ||
    hostStatus?.localIp ||
    ""
  ).trim();

  const handleInviteFriend = async (friendId: string) => {
    if (!hostStatus?.active || !effectiveShareIp) {
      setActionError("Completá la IP para compartir antes de invitar.");
      return;
    }
    setInvitedFriendIds((prev) => ({ ...prev, [friendId]: "sending" }));
    const gameTitle =
      hostStatus.preferredGame ||
      selectedGameObj?.display_name ||
      selectedGameObj?.name ||
      "Nintendo Switch";
    const errMsg = await sendMessage(
      friendId,
      `¡Únete a mi sala Switch de ${gameTitle}! (${hostStatus.roomName})`,
      "netplay_invite",
      {
        mode: "eden_room",
        game_title: gameTitle,
        platform: "Switch",
        core_name: "eden",
        host_address: effectiveShareIp,
        port: hostStatus.port,
        room_name: hostStatus.roomName,
        has_password: hostStatus.hasPassword,
      }
    );
    if (errMsg) {
      setActionError(errMsg);
      setInvitedFriendIds((prev) => {
        const next = { ...prev };
        delete next[friendId];
        return next;
      });
    } else {
      setInvitedFriendIds((prev) => ({ ...prev, [friendId]: "sent" }));
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="eden-rooms-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Salas Multijugador de Nintendo Switch (Eden)"
      onClick={onClose}
    >
      <div className="eden-rooms-modal" onClick={(e) => e.stopPropagation()}>
        <header className="eden-rooms-header">
          <div className="eden-rooms-title-group">
            <span className="eden-rooms-badge">SWITCH LAN / LDN</span>
            <h2>
              {game
                ? `Salas de ${game.display_name || game.name}`
                : "Explorador de Salas Switch"}
            </h2>
          </div>

          <div className="eden-rooms-nick-box">
            <label htmlFor="eden-nick-input">Nickname</label>
            <input
              id="eden-nick-input"
              type="text"
              value={nickname}
              onChange={(e) => persistNickname(e.target.value)}
              maxLength={20}
              placeholder="Player1"
            />
          </div>

          <button
            type="button"
            className="eden-rooms-close"
            onClick={onClose}
            aria-label="Cerrar"
          >
            <CloseIcon size={15} />
          </button>
        </header>

        <nav className="eden-rooms-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "public"}
            className={`eden-rooms-tab ${tab === "public" ? "active" : ""}`}
            onClick={() => setTab("public")}
          >
            Salas Públicas
            <span className="eden-tab-count">{rooms.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "direct"}
            className={`eden-rooms-tab ${tab === "direct" ? "active" : ""}`}
            onClick={() => setTab("direct")}
          >
            Conexión Directa
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "host"}
            className={`eden-rooms-tab ${tab === "host" ? "active" : ""}`}
            onClick={() => setTab("host")}
          >
            Crear Sala
            {hostStatus?.active && <span className="eden-live-dot" />}
          </button>
        </nav>

        {actionError && (
          <div className="eden-rooms-alert error" role="alert">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)}>
              <CloseIcon size={15} />
            </button>
          </div>
        )}

        {busyMessage && (
          <div className="eden-rooms-alert info">
            <span>{busyMessage}</span>
          </div>
        )}

        <div className="eden-rooms-body">
          {/* TAB 1: PUBLIC LOBBY */}
          {tab === "public" && (
            <div className="eden-public-pane">
              <div className="eden-toolbar">
                <input
                  type="search"
                  className="eden-search-input"
                  placeholder="Buscar por juego, nombre de sala o jugador..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {game && (
                  <button
                    type="button"
                    className={`eden-chip-btn ${onlyCurrentGame ? "active" : ""}`}
                    onClick={() => setOnlyCurrentGame((v) => !v)}
                  >
                    {onlyCurrentGame ? "Solo este juego" : "Todas las salas"}
                  </button>
                )}
                <button
                  type="button"
                  className={`eden-chip-btn ${hideFull ? "active" : ""}`}
                  onClick={() => setHideFull((v) => !v)}
                >
                  Con lugar
                </button>
                <button
                  type="button"
                  className={`eden-chip-btn ${hidePassword ? "active" : ""}`}
                  onClick={() => setHidePassword((v) => !v)}
                >
                  Sin clave
                </button>
                <button
                  type="button"
                  className="eden-refresh-btn"
                  onClick={loadRooms}
                  disabled={loadingRooms}
                  title="Actualizar salas"
                >
                  {loadingRooms ? (
                    "Cargando..."
                  ) : (
                    <>
                      <RefreshIcon size={13} /> Actualizar
                    </>
                  )}
                </button>
              </div>

              {roomsError && (
                <div className="eden-empty-state">
                  <p>{roomsError}</p>
                  <button type="button" className="eden-primary-btn" onClick={loadRooms}>
                    Reintentar
                  </button>
                </div>
              )}

              {!roomsError && loadingRooms && rooms.length === 0 && (
                <div className="eden-empty-state">
                  <p>Consultando salas activas en el lobby de Eden...</p>
                </div>
              )}

              {!roomsError && !loadingRooms && filteredRooms.length === 0 && (
                <div className="eden-empty-state">
                  <p>
                    {onlyCurrentGame && game
                      ? `No hay salas activas ahora mismo para ${game.display_name || game.name}.`
                      : "No se encontraron salas con ese filtro."}
                  </p>
                  {onlyCurrentGame && game && (
                    <button
                      type="button"
                      className="eden-secondary-btn"
                      onClick={() => setOnlyCurrentGame(false)}
                    >
                      Ver todas las salas ({rooms.length})
                    </button>
                  )}
                </div>
              )}

              <div className="eden-room-list">
                {filteredRooms.map((room) => {
                  const key = `${room.address}:${room.port}:${room.name}`;
                  const isFull = room.maxPlayers > 0 && room.players.length >= room.maxPlayers;
                  const isExpanded = expandedRoomKey === key;
                  const ownedMatch = !game
                    ? findBestSwitchGameForRoom(room, switchGames)
                    : null;

                  return (
                    <div key={key} className="eden-room-card">
                      <div className="eden-room-main">
                        <div className="eden-room-info">
                          <div className="eden-room-name-row">
                            <span className="eden-room-name">{room.name || "Sala sin nombre"}</span>
                            {room.hasPassword && (
                              <span className="eden-lock-badge" title="Requiere contraseña">
                                <LockIcon size={11} /> Privada
                              </span>
                            )}
                            {ownedMatch && (
                              <span className="eden-owned-badge" title="Tenés este juego en tu biblioteca">
                                <CheckIcon size={11} /> En tu biblioteca
                              </span>
                            )}
                          </div>
                          <div className="eden-room-meta">
                            <span className="eden-room-game">
                              {room.preferredGameName || "Cualquier juego"}
                            </span>
                            {room.owner && <span className="eden-meta-sep">• Host: {room.owner}</span>}
                            {room.description && (
                              <span className="eden-meta-sep eden-room-desc">
                                • {room.description}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="eden-room-actions">
                          <button
                            type="button"
                            className="eden-players-pill"
                            onClick={() =>
                              setExpandedRoomKey(isExpanded ? null : key)
                            }
                            title="Ver jugadores conectados"
                          >
                            {room.players.length}/{room.maxPlayers || "?"} jugadores
                          </button>
                          <button
                            type="button"
                            className="eden-join-btn"
                            disabled={isFull || Boolean(busyMessage) || switchGames.length === 0}
                            onClick={() => handleClickJoinPublicRoom(room)}
                          >
                            {isFull ? "Llena" : "Unirse"}
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="eden-players-drawer">
                          {room.players.length === 0 ? (
                            <span className="eden-muted">Sin jugadores conectados todavía.</span>
                          ) : (
                            <div className="eden-players-grid">
                              {room.players.map((p, idx) => (
                                <div key={`${p.nickname}-${idx}`} className="eden-player-chip">
                                  <strong>{p.nickname || p.username || "Jugador"}</strong>
                                  {p.gameName && <span>{p.gameName}</span>}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: DIRECT CONNECT */}
          {tab === "direct" && (
            <div className="eden-form-pane">
              <p className="eden-pane-lead">
                Conectate directamente a la IP y puerto de un amigo o servidor dedicado de Eden.
              </p>

              {!game && (
                <div className="eden-field">
                  <label htmlFor="eden-direct-game">Juego de Switch a lanzar</label>
                  <select
                    id="eden-direct-game"
                    value={selectedRomPath}
                    onChange={(e) => setSelectedRomPath(e.target.value)}
                  >
                    {switchGames.map((g) => (
                      <option key={g.id} value={g.rom_path}>
                        {g.display_name || g.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="eden-form-row">
                <div className="eden-field grow">
                  <label htmlFor="eden-direct-ip">Dirección IP o Host</label>
                  <input
                    id="eden-direct-ip"
                    type="text"
                    placeholder="ej. 192.168.1.50 o tu-ip-publica"
                    value={directAddress}
                    onChange={(e) => setDirectAddress(e.target.value)}
                  />
                </div>
                <div className="eden-field port">
                  <label htmlFor="eden-direct-port">Puerto</label>
                  <input
                    id="eden-direct-port"
                    type="number"
                    min={1}
                    max={65535}
                    value={directPort}
                    onChange={(e) => setDirectPort(Number(e.target.value) || 24872)}
                  />
                </div>
              </div>

              <div className="eden-field">
                <label htmlFor="eden-direct-pass">Contraseña (opcional)</label>
                <input
                  id="eden-direct-pass"
                  type="password"
                  placeholder="Dejar vacío si la sala es abierta"
                  value={directPassword}
                  onChange={(e) => setDirectPassword(e.target.value)}
                />
              </div>

              <div className="eden-form-actions">
                <button
                  type="button"
                  className="eden-primary-btn"
                  disabled={!directAddress.trim() || Boolean(busyMessage) || !selectedGameObj}
                  onClick={() =>
                    handleLaunchIntoRoom({
                      romPath: selectedGameObj?.rom_path || "",
                      address: directAddress.trim(),
                      port: directPort,
                      password: directPassword,
                      label: `${directAddress.trim()}:${directPort}`,
                    })
                  }
                >
                  Conectar y Jugar
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: HOST / CREATE ROOM */}
          {tab === "host" && (
            <div className="eden-form-pane">
              {!hostStatus?.active ? (
                <>
                  <p className="eden-pane-lead">
                    Creá tu propia sala para jugar con amigos por LAN o por internet abriendo el
                    puerto <strong>UDP {hostPort}</strong> en tu router.
                  </p>

                  {!game && switchGames.length > 0 && (
                    <div className="eden-field">
                      <label htmlFor="eden-host-game">Juego principal</label>
                      <select
                        id="eden-host-game"
                        value={selectedRomPath}
                        onChange={(e) => {
                          setSelectedRomPath(e.target.value);
                          const g = switchGames.find((x) => x.rom_path === e.target.value);
                          if (g) {
                            setHostRoomName(`Sala ${g.display_name || g.name}`.slice(0, 40));
                          }
                        }}
                      >
                        {switchGames.map((g) => (
                          <option key={g.id} value={g.rom_path}>
                            {g.display_name || g.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="eden-form-row">
                    <div className="eden-field grow">
                      <label htmlFor="eden-host-name">Nombre de la sala</label>
                      <input
                        id="eden-host-name"
                        type="text"
                        value={hostRoomName}
                        onChange={(e) => setHostRoomName(e.target.value)}
                        placeholder="Mi sala de Switch"
                      />
                    </div>
                    <div className="eden-field port">
                      <label htmlFor="eden-host-port">Puerto UDP</label>
                      <input
                        id="eden-host-port"
                        type="number"
                        min={1024}
                        max={65535}
                        value={hostPort}
                        onChange={(e) => setHostPort(Number(e.target.value) || 24872)}
                      />
                    </div>
                    <div className="eden-field small">
                      <label htmlFor="eden-host-max">Máx.</label>
                      <input
                        id="eden-host-max"
                        type="number"
                        min={2}
                        max={16}
                        value={hostMaxPlayers}
                        onChange={(e) => setHostMaxPlayers(Number(e.target.value) || 8)}
                      />
                    </div>
                  </div>

                  <div className="eden-form-row">
                    <div className="eden-field grow">
                      <label htmlFor="eden-host-pass">Contraseña (opcional)</label>
                      <input
                        id="eden-host-pass"
                        type="password"
                        value={hostPassword}
                        onChange={(e) => setHostPassword(e.target.value)}
                        placeholder="Sin contraseña"
                      />
                    </div>
                    <div className="eden-field grow">
                      <label htmlFor="eden-host-desc">Descripción (opcional)</label>
                      <input
                        id="eden-host-desc"
                        type="text"
                        value={hostDescription}
                        onChange={(e) => setHostDescription(e.target.value)}
                        placeholder="ej. 150cc sin ítems"
                      />
                    </div>
                  </div>

                  <div className="eden-form-actions">
                    <button
                      type="button"
                      className="eden-primary-btn"
                      disabled={hostRoomName.trim().length < 4 || Boolean(busyMessage)}
                      onClick={handleStartHostRoom}
                    >
                      Crear Sala
                    </button>
                  </div>
                </>
              ) : (
                <div className="eden-active-host">
                  <div className="eden-active-host-banner">
                    <div>
                      <span className="eden-live-pill">SALA ACTIVA EN NEWGAME+</span>
                      <h3>{hostStatus.roomName}</h3>
                      <p className="eden-muted">
                        Puerto UDP <strong>{hostStatus.port}</strong> •{" "}
                        {hostStatus.connectedPlayers.length}/{hostStatus.maxPlayers} jugadores
                        {hostStatus.hasPassword ? " • Con contraseña" : " • Abierta"}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="eden-danger-btn"
                      onClick={handleStopHostRoom}
                    >
                      Cerrar Sala
                    </button>
                  </div>

                  <div className="eden-players-drawer">
                    {hostStatus.connectedPlayers.length === 0 ? (
                      <span className="eden-muted">
                        Esperando jugadores... Entrá a tu sala o invitá a tus amigos abajo.
                      </span>
                    ) : (
                      <div className="eden-players-grid">
                        {hostStatus.connectedPlayers.map((p, idx) => (
                          <div key={`${p.nickname}-${idx}`} className="eden-player-chip">
                            <strong>{p.nickname}</strong>
                            <span>{p.gameName || p.fakeIp}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="eden-share-grid">
                    <div className="eden-field grow">
                      <label htmlFor="eden-share-ip">
                        IP para compartir (asegurate de abrir UDP {hostStatus.port} en tu router)
                      </label>
                      <div className="eden-copy-row">
                        <input
                          id="eden-share-ip"
                          type="text"
                          value={shareAddress}
                          onChange={(e) => setShareAddress(e.target.value)}
                          placeholder={hostStatus.publicIp || hostStatus.localIp || "Tu IP"}
                        />
                        <button
                          type="button"
                          className="eden-secondary-btn"
                          onClick={() =>
                            copyValue(`${effectiveShareIp}:${hostStatus.port}`, "addr")
                          }
                        >
                          {copiedField === "addr" ? "¡Copiado!" : "Copiar IP:Puerto"}
                        </button>
                      </div>
                      <div className="eden-ip-chips">
                        {hostStatus.publicIp && (
                          <button
                            type="button"
                            className="eden-mini-chip"
                            onClick={() => setShareAddress(hostStatus.publicIp || "")}
                          >
                            Internet: {hostStatus.publicIp}
                          </button>
                        )}
                        {hostStatus.localIp && (
                          <button
                            type="button"
                            className="eden-mini-chip"
                            onClick={() => setShareAddress(hostStatus.localIp || "")}
                          >
                            LAN: {hostStatus.localIp}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {selectedGameObj && (
                    <div className="eden-form-actions">
                      <button
                        type="button"
                        className="eden-primary-btn"
                        disabled={Boolean(busyMessage)}
                        onClick={() =>
                          handleLaunchIntoRoom({
                            romPath: selectedGameObj.rom_path,
                            address: "127.0.0.1",
                            port: hostStatus.port,
                            password: hostPassword,
                            label: hostStatus.roomName,
                          })
                        }
                      >
                        Entrar a mi sala ({selectedGameObj.display_name || selectedGameObj.name})
                      </button>
                    </div>
                  )}

                  <div className="eden-invite-friends">
                    <h4>Invitar amigos de NewGame+</h4>
                    {sortedFriends.length === 0 ? (
                      <p className="eden-muted">
                        Iniciá sesión y agregá amigos para enviarles invitaciones 1-clic por el
                        chat.
                      </p>
                    ) : (
                      <div className="eden-friends-list">
                        {sortedFriends.map((f) => {
                          const state = invitedFriendIds[f.profile.id];
                          const isOnline = f.presence?.status === "online";
                          return (
                            <div key={f.profile.id} className="eden-friend-row">
                              <div className="eden-friend-name">
                                <span
                                  className={`eden-status-dot ${isOnline ? "online" : "offline"}`}
                                />
                                <span>{f.profile.display_name}</span>
                              </div>
                              <button
                                type="button"
                                className="eden-secondary-btn"
                                disabled={state === "sending" || state === "sent"}
                                onClick={() => handleInviteFriend(f.profile.id)}
                              >
                                {state === "sent"
                                  ? "Invitado"
                                  : state === "sending"
                                    ? "Enviando..."
                                    : "Invitar por chat"}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* INLINE JOIN CONFIRMATION (PASSWORD / GAME PICKER) */}
        {joiningRoom && (
          <div className="eden-join-overlay" onClick={() => setJoiningRoom(null)}>
            <div className="eden-join-dialog" onClick={(e) => e.stopPropagation()}>
              <h3>Unirse a {joiningRoom.name}</h3>
              <p className="eden-muted">
                {joiningRoom.preferredGameName || "Sala general"} • {joiningRoom.address}:
                {joiningRoom.port}
              </p>

              {!game && (
                <div className="eden-field">
                  <label htmlFor="eden-join-game-select">Elegí tu juego de Switch</label>
                  <select
                    id="eden-join-game-select"
                    value={selectedRomPath}
                    onChange={(e) => setSelectedRomPath(e.target.value)}
                  >
                    {switchGames.map((g) => (
                      <option key={g.id} value={g.rom_path}>
                        {g.display_name || g.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {joiningRoom.hasPassword && (
                <div className="eden-field">
                  <label htmlFor="eden-join-pass">Contraseña de la sala</label>
                  <input
                    id="eden-join-pass"
                    type="password"
                    autoFocus
                    value={joinPassword}
                    onChange={(e) => setJoinPassword(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        void handleLaunchIntoRoom({
                          romPath: game?.rom_path || selectedRomPath,
                          address: joiningRoom.address,
                          port: joiningRoom.port,
                          password: joinPassword,
                          label: joiningRoom.name,
                        });
                      }
                    }}
                  />
                </div>
              )}

              <div className="eden-join-dialog-actions">
                <button
                  type="button"
                  className="eden-secondary-btn"
                  onClick={() => setJoiningRoom(null)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="eden-primary-btn"
                  disabled={
                    Boolean(busyMessage) ||
                    !(game?.rom_path || selectedRomPath) ||
                    (joiningRoom.hasPassword && !joinPassword.trim())
                  }
                  onClick={() =>
                    handleLaunchIntoRoom({
                      romPath: game?.rom_path || selectedRomPath,
                      address: joiningRoom.address,
                      port: joiningRoom.port,
                      password: joinPassword,
                      label: joiningRoom.name,
                    })
                  }
                >
                  Conectar y Jugar
                </button>
              </div>
            </div>
          </div>
        )}

        <footer className="eden-rooms-footer">
          <span>
            Tip: dentro del juego, entrá a <strong>Juego Local / Comunicación Inalámbrica (LDN)</strong>{" "}
            o modo <strong>LAN</strong> para ver a los jugadores de la sala.
          </span>
        </footer>
      </div>
    </div>
  );
}
