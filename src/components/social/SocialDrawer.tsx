import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSocial } from "../../context/SocialContext";
import type { GameSharePayload, NetplayInvitePayload, PublicProfileSummary } from "../../types/social";
import { buildGameKey } from "../../lib/socialSync";
import "./Social.css";

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export default function SocialDrawer() {
  const {
    configured,
    loadingAuth,
    profile,
    friends,
    friendRequests,
    messagesByFriend,
    drawerOpen,
    setDrawerOpen,
    activeChatFriendId,
    openChatWith,
    setViewingProfileId,
    setAuthModalOpen,
    setPrivacyModalOpen,
    selectedGameForShare,
    searchUsers,
    sendFriendRequest,
    acceptFriendRequest,
    removeFriendship,
    sendMessage,
  } = useSocial();

  const [subView, setSubView] = useState<"friends" | "add">("friends");
  const [friendFilter, setFriendFilter] = useState("");
  const [addQuery, setAddQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PublicProfileSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [addFeedback, setAddFeedback] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);

  const activeFriend = useMemo(
    () => friends.find((f) => f.profile.id === activeChatFriendId) ?? null,
    [friends, activeChatFriendId],
  );

  const activeMessages = activeChatFriendId ? messagesByFriend[activeChatFriendId] ?? [] : [];

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen, setDrawerOpen]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeMessages.length, activeChatFriendId]);

  useEffect(() => {
    if (drawerOpen && activeChatFriendId) {
      chatInputRef.current?.focus();
    }
  }, [drawerOpen, activeChatFriendId]);

  useEffect(() => {
    if (subView !== "add") return;
    const q = addQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      void searchUsers(q).then((res) => {
        if (!cancelled) {
          setSearchResults(res);
          setSearching(false);
        }
      });
    }, 260);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [addQuery, subView, searchUsers]);

  if (!drawerOpen) return null;

  const filteredFriends = friends.filter((f) => {
    const q = friendFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      f.profile.display_name.toLowerCase().includes(q) ||
      f.profile.handle.toLowerCase().includes(q)
    );
  });

  const onlineFriends = filteredFriends.filter((f) => f.presence !== null);
  const offlineFriends = filteredFriends.filter((f) => f.presence === null);
  const incomingRequests = friendRequests.filter((r) => r.direction === "incoming");
  const outgoingRequests = friendRequests.filter((r) => r.direction === "outgoing");

  const handleSendText = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeChatFriendId || !draft.trim() || sending) return;
    setSending(true);
    const text = draft;
    setDraft("");
    try {
      await sendMessage(activeChatFriendId, text, "text", null);
    } finally {
      setSending(false);
      requestAnimationFrame(() => chatInputRef.current?.focus());
    }
  };

  const handleShareSelectedGame = async () => {
    if (!activeChatFriendId || !selectedGameForShare || sending) return;
    const title = selectedGameForShare.display_name || selectedGameForShare.name;
    const payload: GameSharePayload = {
      game_key: buildGameKey(selectedGameForShare.platform, title),
      title,
      platform: selectedGameForShare.platform,
      cover_url:
        selectedGameForShare.cover_path && /^https?:\/\//i.test(selectedGameForShare.cover_path)
          ? selectedGameForShare.cover_path
          : null,
    };
    setSending(true);
    try {
      await sendMessage(
        activeChatFriendId,
        `Te comparto ${title} (${selectedGameForShare.platform})`,
        "game_share",
        payload,
      );
    } finally {
      setSending(false);
    }
  };

  const handleCopyCode = () => {
    if (!profile?.friend_code) return;
    void navigator.clipboard?.writeText(profile.friend_code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  return (
    <>
      <div className="social-drawer-backdrop" onClick={() => setDrawerOpen(false)} />
      <aside className="social-drawer" role="dialog" aria-label="Social y Chat">
        {/* NOT CONFIGURED */}
        {!configured ? (
          <>
            <div className="social-drawer-header">
              <div className="social-drawer-title">Social</div>
              <button
                type="button"
                className="social-icon-btn"
                onClick={() => setDrawerOpen(false)}
                aria-label="Cerrar"
              >
                ✕
              </button>
            </div>
            <div className="social-empty-box">
              <h3>Modo offline activo</h3>
              <p>Configurá las variables de Supabase en .env.local para habilitar amigos y chat 1 a 1.</p>
            </div>
          </>
        ) : loadingAuth ? (
          <div className="social-empty-box">
            <p>Conectando...</p>
          </div>
        ) : !profile ? (
          /* LOGGED OUT */
          <>
            <div className="social-drawer-header">
              <div className="social-drawer-title">Social</div>
              <button
                type="button"
                className="social-icon-btn"
                onClick={() => setDrawerOpen(false)}
                aria-label="Cerrar"
              >
                ✕
              </button>
            </div>
            <div className="social-empty-box">
              <h3>Conectá con tus amigos</h3>
              <p>
                Iniciá sesión para chatear 1 a 1, ver qué están jugando tus amigos, explorar sus
                librerías y controlar qué querés mostrar de tu perfil.
              </p>
              <button
                type="button"
                className="social-primary-btn"
                onClick={() => setAuthModalOpen(true)}
              >
                Iniciar sesión / Crear cuenta
              </button>
            </div>
          </>
        ) : activeFriend ? (
          /* VIEW 2: 1-ON-1 CHAT */
          <>
            <div className="social-drawer-header">
              <div className="social-drawer-header-left">
                <button
                  type="button"
                  className="social-icon-btn"
                  onClick={() => openChatWith(null)}
                  aria-label="Volver a amigos"
                  title="Volver"
                >
                  ←
                </button>
                <div
                  className="social-avatar-wrap"
                  style={{ cursor: "pointer" }}
                  onClick={() => setViewingProfileId(activeFriend.profile.id)}
                >
                  {activeFriend.profile.avatar_url ? (
                    <img src={activeFriend.profile.avatar_url} alt="" className="social-avatar-img" />
                  ) : (
                    <div className="social-avatar-fallback">
                      {activeFriend.profile.display_name.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <span
                    className={`social-status-dot ${
                      activeFriend.presence ? activeFriend.presence.status : "offline"
                    }`}
                  />
                </div>
                <div
                  style={{ minWidth: 0, cursor: "pointer" }}
                  onClick={() => setViewingProfileId(activeFriend.profile.id)}
                >
                  <div className="social-drawer-title">{activeFriend.profile.display_name}</div>
                  <div
                    className={`social-drawer-subtitle ${
                      activeFriend.presence?.current_game ? "playing" : ""
                    }`}
                  >
                    {activeFriend.presence?.current_game
                      ? `Jugando ${activeFriend.presence.current_game.title}`
                      : activeFriend.presence
                      ? activeFriend.presence.status === "away"
                        ? "Ausente"
                        : "En línea"
                      : "Desconectado"}
                  </div>
                </div>
              </div>
              <div className="social-drawer-header-actions">
                <button
                  type="button"
                  className="social-btn-sm"
                  onClick={() => setViewingProfileId(activeFriend.profile.id)}
                >
                  Perfil
                </button>
                <button
                  type="button"
                  className="social-icon-btn"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Cerrar"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="social-chat-messages">
              {activeMessages.length === 0 ? (
                <div className="social-empty-box">
                  <p>Aún no hay mensajes con {activeFriend.profile.display_name}. ¡Saludalo!</p>
                </div>
              ) : (
                activeMessages.map((msg) => {
                  const isOwn = msg.sender_id === profile.id;
                  const gamePayload =
                    msg.message_type === "game_share" ? (msg.payload as GameSharePayload | null) : null;
                  const netplayPayload =
                    msg.message_type === "netplay_invite"
                      ? (msg.payload as NetplayInvitePayload | null)
                      : null;

                  return (
                    <div key={msg.id} className={`social-msg-row ${isOwn ? "outgoing" : "incoming"}`}>
                      <div className="social-msg-bubble">
                        <div>{msg.body}</div>
                        {gamePayload && (
                          <div className="social-msg-game-card">
                            {gamePayload.cover_url && (
                              <img
                                src={gamePayload.cover_url}
                                alt={gamePayload.title}
                                className="social-msg-game-cover"
                              />
                            )}
                            <div className="social-msg-game-meta">
                              <span className="social-msg-game-title">{gamePayload.title}</span>
                              <span className="social-msg-game-platform">{gamePayload.platform}</span>
                            </div>
                          </div>
                        )}
                        {netplayPayload && (
                          <div className="social-msg-game-card">
                            <div className="social-msg-game-meta">
                              <span className="social-msg-game-title">
                                Invitación Netplay · {netplayPayload.game_title}
                              </span>
                              <span className="social-msg-game-platform">
                                {netplayPayload.platform}
                                {netplayPayload.room_code ? ` · Sala ${netplayPayload.room_code}` : ""}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                      <span className="social-msg-time">{formatShortTime(msg.created_at)}</span>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            <form className="social-chat-footer" onSubmit={handleSendText}>
              <input
                ref={chatInputRef}
                className="social-input"
                type="text"
                placeholder="Escribir mensaje..."
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={2000}
                autoFocus
              />
              {selectedGameForShare && (
                <button
                  type="button"
                  className="social-icon-btn"
                  title={`Compartir ${selectedGameForShare.display_name || selectedGameForShare.name}`}
                  aria-label="Compartir juego seleccionado"
                  onClick={() => void handleShareSelectedGame()}
                >
                  🎮
                </button>
              )}
              <button
                type="submit"
                className="social-send-btn"
                disabled={!draft.trim() || sending}
                aria-label="Enviar mensaje"
              >
                ➤
              </button>
            </form>
          </>
        ) : subView === "add" ? (
          /* VIEW 3: ADD FRIEND */
          <>
            <div className="social-drawer-header">
              <div className="social-drawer-header-left">
                <button
                  type="button"
                  className="social-icon-btn"
                  onClick={() => {
                    setSubView("friends");
                    setAddFeedback(null);
                  }}
                  aria-label="Volver"
                >
                  ←
                </button>
                <div className="social-drawer-title">Agregar amigo</div>
              </div>
              <button
                type="button"
                className="social-icon-btn"
                onClick={() => setDrawerOpen(false)}
                aria-label="Cerrar"
              >
                ✕
              </button>
            </div>

            <div className="social-drawer-body">
              <div className="social-code-card">
                <div>
                  <div className="social-drawer-subtitle">Tu código de amigo</div>
                  <div className="social-code-value">{profile.friend_code}</div>
                </div>
                <button type="button" className="social-btn-sm primary" onClick={handleCopyCode}>
                  {copiedCode ? "¡Copiado!" : "Copiar"}
                </button>
              </div>

              <input
                className="social-input"
                type="text"
                placeholder="Buscar por @usuario o código NG-XXXX..."
                value={addQuery}
                onChange={(e) => setAddQuery(e.target.value)}
                autoFocus
              />

              {addFeedback && <div className="social-info-banner">{addFeedback}</div>}

              {searching && <div className="social-drawer-subtitle">Buscando jugadores...</div>}

              {searchResults.map((user) => {
                const alreadyFriend = friends.some((f) => f.profile.id === user.id);
                const pendingReq = friendRequests.some((r) => r.profile.id === user.id);
                return (
                  <div key={user.id} className="social-request-card">
                    <div className="social-avatar-wrap">
                      {user.avatar_url ? (
                        <img src={user.avatar_url} alt="" className="social-avatar-img" />
                      ) : (
                        <div className="social-avatar-fallback">
                          {user.display_name.charAt(0).toUpperCase()}
                        </div>
                      )}
                    </div>
                    <div className="social-friend-info">
                      <div className="social-friend-name">{user.display_name}</div>
                      <div className="social-friend-sub">
                        @{user.handle} · {user.friend_code}
                      </div>
                    </div>
                    {alreadyFriend ? (
                      <span className="social-drawer-subtitle">Amigo</span>
                    ) : pendingReq ? (
                      <span className="social-drawer-subtitle">Pendiente</span>
                    ) : (
                      <button
                        type="button"
                        className="social-btn-sm primary"
                        onClick={async () => {
                          const err = await sendFriendRequest(user.id);
                          setAddFeedback(
                            err ? err : `Solicitud enviada a ${user.display_name}.`,
                          );
                        }}
                      >
                        Agregar
                      </button>
                    )}
                  </div>
                );
              })}

              {!searching && addQuery.trim().length >= 2 && searchResults.length === 0 && (
                <div className="social-drawer-subtitle" style={{ padding: "10px 4px" }}>
                  No se encontraron jugadores con "{addQuery}".
                </div>
              )}
            </div>
          </>
        ) : (
          /* VIEW 1: FRIENDS LIST */
          <>
            <div className="social-drawer-header">
              <div className="social-drawer-header-left">
                <div className="social-avatar-wrap">
                  {profile.avatar_url ? (
                    <img src={profile.avatar_url} alt="" className="social-avatar-img" />
                  ) : (
                    <div className="social-avatar-fallback">
                      {profile.display_name.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <span
                    className={`social-status-dot ${
                      profile.status_mode === "invisible" || profile.vis_online_status === "nobody"
                        ? "offline"
                        : profile.status_mode
                    }`}
                  />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div className="social-drawer-title">{profile.display_name}</div>
                  <div className="social-drawer-subtitle">{profile.friend_code}</div>
                </div>
              </div>
              <div className="social-drawer-header-actions">
                <button
                  type="button"
                  className="social-btn-sm primary"
                  onClick={() => setSubView("add")}
                  title="Agregar amigo"
                >
                  + Agregar
                </button>
                <button
                  type="button"
                  className="social-icon-btn"
                  onClick={() => setPrivacyModalOpen(true)}
                  title="Cuenta y privacidad"
                  aria-label="Cuenta y privacidad"
                >
                  ⚙
                </button>
                <button
                  type="button"
                  className="social-icon-btn"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Cerrar"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="social-drawer-search">
              <input
                className="social-input"
                type="text"
                placeholder="Buscar amigo..."
                value={friendFilter}
                onChange={(e) => setFriendFilter(e.target.value)}
              />
            </div>

            <div className="social-drawer-body">
              {incomingRequests.length > 0 && (
                <>
                  <div className="social-section-label">
                    Solicitudes recibidas ({incomingRequests.length})
                  </div>
                  {incomingRequests.map((req) => (
                    <div key={req.friendship_id} className="social-request-card">
                      <div className="social-avatar-wrap">
                        {req.profile.avatar_url ? (
                          <img src={req.profile.avatar_url} alt="" className="social-avatar-img" />
                        ) : (
                          <div className="social-avatar-fallback">
                            {req.profile.display_name.charAt(0).toUpperCase()}
                          </div>
                        )}
                      </div>
                      <div className="social-friend-info">
                        <div className="social-friend-name">{req.profile.display_name}</div>
                        <div className="social-friend-sub">@{req.profile.handle}</div>
                      </div>
                      <button
                        type="button"
                        className="social-btn-sm primary"
                        onClick={() => void acceptFriendRequest(req.friendship_id)}
                      >
                        Aceptar
                      </button>
                      <button
                        type="button"
                        className="social-btn-sm"
                        onClick={() => void removeFriendship(req.friendship_id)}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </>
              )}

              {onlineFriends.length > 0 && (
                <>
                  <div className="social-section-label">En línea ({onlineFriends.length})</div>
                  {onlineFriends.map((f) => (
                    <div
                      key={f.friendship_id}
                      className="social-friend-row"
                      onClick={() => openChatWith(f.profile.id)}
                    >
                      <div className="social-avatar-wrap">
                        {f.profile.avatar_url ? (
                          <img src={f.profile.avatar_url} alt="" className="social-avatar-img" />
                        ) : (
                          <div className="social-avatar-fallback">
                            {f.profile.display_name.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <span className={`social-status-dot ${f.presence?.status ?? "online"}`} />
                      </div>
                      <div className="social-friend-info">
                        <div className="social-friend-name">{f.profile.display_name}</div>
                        <div
                          className={`social-friend-sub ${f.presence?.current_game ? "playing" : ""}`}
                        >
                          {f.presence?.current_game
                            ? `Jugando ${f.presence.current_game.title}`
                            : f.presence?.status === "away"
                            ? "Ausente"
                            : "En línea"}
                        </div>
                      </div>
                      {f.unread_count > 0 && (
                        <span className="social-unread-pill">{f.unread_count}</span>
                      )}
                      <button
                        type="button"
                        className="social-icon-btn"
                        title="Ver perfil"
                        aria-label={`Ver perfil de ${f.profile.display_name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setViewingProfileId(f.profile.id);
                        }}
                      >
                        👤
                      </button>
                    </div>
                  ))}
                </>
              )}

              {offlineFriends.length > 0 && (
                <>
                  <div className="social-section-label">Desconectados ({offlineFriends.length})</div>
                  {offlineFriends.map((f) => (
                    <div
                      key={f.friendship_id}
                      className="social-friend-row"
                      onClick={() => openChatWith(f.profile.id)}
                    >
                      <div className="social-avatar-wrap">
                        {f.profile.avatar_url ? (
                          <img src={f.profile.avatar_url} alt="" className="social-avatar-img" />
                        ) : (
                          <div className="social-avatar-fallback">
                            {f.profile.display_name.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <span className="social-status-dot offline" />
                      </div>
                      <div className="social-friend-info">
                        <div className="social-friend-name">{f.profile.display_name}</div>
                        <div className="social-friend-sub">@{f.profile.handle}</div>
                      </div>
                      {f.unread_count > 0 && (
                        <span className="social-unread-pill">{f.unread_count}</span>
                      )}
                      <button
                        type="button"
                        className="social-icon-btn"
                        title="Ver perfil"
                        aria-label={`Ver perfil de ${f.profile.display_name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setViewingProfileId(f.profile.id);
                        }}
                      >
                        👤
                      </button>
                    </div>
                  ))}
                </>
              )}

              {outgoingRequests.length > 0 && (
                <>
                  <div className="social-section-label">
                    Solicitudes enviadas ({outgoingRequests.length})
                  </div>
                  {outgoingRequests.map((req) => (
                    <div key={req.friendship_id} className="social-request-card">
                      <div className="social-friend-info">
                        <div className="social-friend-name">{req.profile.display_name}</div>
                        <div className="social-friend-sub">@{req.profile.handle} · Esperando...</div>
                      </div>
                      <button
                        type="button"
                        className="social-btn-sm"
                        onClick={() => void removeFriendship(req.friendship_id)}
                      >
                        Cancelar
                      </button>
                    </div>
                  ))}
                </>
              )}

              {friends.length === 0 && incomingRequests.length === 0 && (
                <div className="social-empty-box">
                  <h3>Todavía no tenés amigos</h3>
                  <p>
                    Compartí tu código <strong>{profile.friend_code}</strong> o tocá{" "}
                    <strong>+ Agregar</strong> para buscar a tus conocidos.
                  </p>
                  <button
                    type="button"
                    className="social-primary-btn"
                    onClick={() => setSubView("add")}
                  >
                    + Agregar amigo
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </aside>
    </>
  );
}
