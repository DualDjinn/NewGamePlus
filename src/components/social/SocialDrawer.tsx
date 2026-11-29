import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useSocial } from "../../context/SocialContext";
import type {
  FriendEntry,
  FriendProfileDetail,
  GameSharePayload,
  NetplayInvitePayload,
  PublicProfileSummary,
  StatusMode,
} from "../../types/social";
import { buildGameKey, getCloudHeroUrl } from "../../lib/socialSync";
import { getCoverUrl } from "../../lib/tauri";
import ProfileHoverCard, {
  UserHoverCardSurface,
  supportsPopoverApi,
} from "./ProfileHoverCard";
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
    totalUnread,
    lastPlayedGame,
    activeGame,
    totalUnlockedAchievements,
    localGames,
    drawerOpen,
    setDrawerOpen,
    activeChatFriendId,
    openChatWith,
    setViewingProfileId,
    setAuthModalOpen,
    setPrivacyModalOpen,
    selectedGameForShare,
    updateProfile,
    searchUsers,
    sendFriendRequest,
    acceptFriendRequest,
    removeFriendship,
    sendMessage,
    fetchFriendProfile,
  } = useSocial();

  const [panelMode, setPanelMode] = useState<"roster" | "add" | "requests">("roster");
  const [searchOpen, setSearchOpen] = useState(false);
  const [friendFilter, setFriendFilter] = useState("");
  const [onlineCollapsed, setOnlineCollapsed] = useState(false);
  const [offlineCollapsed, setOfflineCollapsed] = useState(false);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [openChatIds, setOpenChatIds] = useState<string[]>([]);

  const [addQuery, setAddQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PublicProfileSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [addFeedback, setAddFeedback] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);

  // Shared Friend Hovercard state + cached friend profile details
  const friendHoverId = `social-friend-hovercard-${useId().replace(/:/g, "")}`;
  const friendPopoverRef = useRef<HTMLDivElement | null>(null);
  const friendOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const friendCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const friendDetailCacheRef = useRef<Record<string, FriendProfileDetail | "loading" | "error">>({});

  const [hoveredFriend, setHoveredFriend] = useState<FriendEntry | null>(null);
  const [friendCardOpen, setFriendCardOpen] = useState(false);
  const [friendCardPos, setFriendCardPos] = useState<{ top: number; right: number; caretTop: number }>({
    top: 80,
    right: 298,
    caretTop: 24,
  });
  const [friendDetailsMap, setFriendDetailsMap] = useState<Record<string, FriendProfileDetail | null>>({});
  const [friendLoadingId, setFriendLoadingId] = useState<string | null>(null);

  const clearFriendHoverTimers = useCallback(() => {
    if (friendOpenTimerRef.current) {
      clearTimeout(friendOpenTimerRef.current);
      friendOpenTimerRef.current = null;
    }
    if (friendCloseTimerRef.current) {
      clearTimeout(friendCloseTimerRef.current);
      friendCloseTimerRef.current = null;
    }
  }, []);

  const hideFriendHovercard = useCallback(() => {
    clearFriendHoverTimers();
    const el = friendPopoverRef.current;
    if (el && supportsPopoverApi()) {
      try {
        if (el.matches(":popover-open")) el.hidePopover();
      } catch {
        // ignore
      }
    }
    setFriendCardOpen(false);
  }, [clearFriendHoverTimers]);

  const ensureFriendDetail = useCallback(
    (friendId: string) => {
      const cached = friendDetailCacheRef.current[friendId];
      if (cached) return;
      friendDetailCacheRef.current[friendId] = "loading";
      setFriendLoadingId(friendId);
      void fetchFriendProfile(friendId).then(({ data }) => {
        friendDetailCacheRef.current[friendId] = data ?? "error";
        setFriendDetailsMap((prev) => ({ ...prev, [friendId]: data }));
        setFriendLoadingId((curr) => (curr === friendId ? null : curr));
      });
    },
    [fetchFriendProfile],
  );

  const openFriendHovercard = useCallback(
    (friend: FriendEntry, targetEl: HTMLElement) => {
      clearFriendHoverTimers();
      ensureFriendDetail(friend.profile.id);

      const applyShow = () => {
        const rect = targetEl.getBoundingClientRect();
        const drawerEl = targetEl.closest(".social-drawer") as HTMLElement | null;
        const drawerRect = drawerEl?.getBoundingClientRect();
        const cardHeight = 310;
        const top = Math.max(12, Math.min(rect.top - 16, window.innerHeight - cardHeight - 12));
        const rightAnchor = drawerRect ? drawerRect.left : rect.left;
        const right = Math.max(12, window.innerWidth - rightAnchor + 14);
        const caretTop = Math.max(18, Math.min(rect.top + rect.height / 2 - top - 6, 118));

        setHoveredFriend(friend);
        setFriendCardPos({ top, right, caretTop });
        setFriendCardOpen(true);

        const el = friendPopoverRef.current;
        if (el && supportsPopoverApi()) {
          try {
            if (!el.matches(":popover-open")) el.showPopover();
          } catch {
            // fallback class handles visibility
          }
        }
      };

      // Switch immediately when already previewing another friend; otherwise apply short intent delay
      if (friendCardOpen) {
        applyShow();
      } else {
        friendOpenTimerRef.current = setTimeout(applyShow, 150);
      }
    },
    [clearFriendHoverTimers, ensureFriendDetail, friendCardOpen],
  );

  const scheduleCloseFriendHovercard = useCallback(() => {
    clearFriendHoverTimers();
    friendCloseTimerRef.current = setTimeout(() => {
      hideFriendHovercard();
    }, 130);
  }, [clearFriendHoverTimers, hideFriendHovercard]);

  const cancelCloseFriendHovercard = useCallback(() => {
    if (friendCloseTimerRef.current) {
      clearTimeout(friendCloseTimerRef.current);
      friendCloseTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!drawerOpen) {
      hideFriendHovercard();
      friendDetailCacheRef.current = {};
    }
    return () => clearFriendHoverTimers();
  }, [drawerOpen, hideFriendHovercard, clearFriendHoverTimers]);

  // Lookup map so friend hovercards can use local widescreen hero_path when both users share a game
  const localHeroByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of localGames) {
      const art = g.hero_path || g.cover_path;
      if (!art) continue;
      const title = g.display_name || g.name;
      const key = buildGameKey(g.platform, title);
      if (!map.has(key) || g.hero_path) {
        map.set(key, art);
      }
    }
    return map;
  }, [localGames]);

  const activeFriend = useMemo(
    () => friends.find((f) => f.profile.id === activeChatFriendId) ?? null,
    [friends, activeChatFriendId],
  );

  const activeMessages = activeChatFriendId ? messagesByFriend[activeChatFriendId] ?? [] : [];

  // Track open chat tabs whenever activeChatFriendId is selected
  useEffect(() => {
    if (!activeChatFriendId) return;
    setOpenChatIds((prev) =>
      prev.includes(activeChatFriendId) ? prev : [...prev.slice(-4), activeChatFriendId],
    );
  }, [activeChatFriendId]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (statusMenuOpen) {
          setStatusMenuOpen(false);
        } else if (activeChatFriendId) {
          openChatWith(null);
        } else {
          setDrawerOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen, statusMenuOpen, activeChatFriendId, openChatWith, setDrawerOpen]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeMessages.length, activeChatFriendId]);

  useEffect(() => {
    if (drawerOpen && activeChatFriendId) {
      chatInputRef.current?.focus();
    }
  }, [drawerOpen, activeChatFriendId]);

  useEffect(() => {
    if (panelMode !== "add") return;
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
  }, [addQuery, panelMode, searchUsers]);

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

  const effectiveStatusMode: StatusMode =
    profile?.vis_online_status === "nobody"
      ? "invisible"
      : (profile?.status_mode ?? "online");

  const statusLabel =
    effectiveStatusMode === "online"
      ? "En línea"
      : effectiveStatusMode === "away"
      ? "Ausente"
      : "Invisible";

  const handleCloseChatTab = (friendId: string) => {
    setOpenChatIds((prev) => {
      const next = prev.filter((id) => id !== friendId);
      if (activeChatFriendId === friendId) {
        openChatWith(next.length > 0 ? next[next.length - 1] : null);
      }
      return next;
    });
  };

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
      requestAnimationFrame(() => chatInputRef.current?.focus());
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
      <div
        className="social-drawer-backdrop"
        onClick={() => {
          setStatusMenuOpen(false);
          setDrawerOpen(false);
        }}
      />

      {/* DOCKED 1-ON-1 CHAT WINDOW (Opens to the left of the LoL-style roster) */}
      {profile && activeFriend && (
        <section className="social-chat-dock" role="dialog" aria-label={`Chat con ${activeFriend.profile.display_name}`}>
          {openChatIds.length > 1 && (
            <div className="social-chat-tabs">
              {openChatIds.map((id) => {
                const tabFriend = friends.find((f) => f.profile.id === id);
                if (!tabFriend) return null;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`social-chat-tab ${id === activeChatFriendId ? "active" : ""}`}
                    onClick={() => openChatWith(id)}
                  >
                    <span
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {tabFriend.profile.display_name}
                    </span>
                    {tabFriend.unread_count > 0 && (
                      <span className="social-unread-pill">{tabFriend.unread_count}</span>
                    )}
                    <span
                      className="social-chat-tab-close"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCloseChatTab(id);
                      }}
                    >
                      ✕
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="social-drawer-header">
            <div
              className="social-drawer-header-left"
              style={{ cursor: "pointer" }}
              onClick={() => setViewingProfileId(activeFriend.profile.id)}
            >
              <div className="social-avatar-wrap">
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
              <div style={{ minWidth: 0 }}>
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
                className="social-icon-btn"
                onClick={() => handleCloseChatTab(activeFriend.profile.id)}
                aria-label="Cerrar chat"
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
        </section>
      )}

      {/* RIGHT SLIM ROSTER PANEL (LoL-style) */}
      <aside className="social-drawer" role="dialog" aria-label="Panel Social">
        {!configured ? (
          <>
            <div className="social-drawer-header">
              <div className="social-drawer-title">SOCIAL</div>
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
              <p>Configurá Supabase en .env.local para habilitar amigos y chat.</p>
            </div>
          </>
        ) : loadingAuth ? (
          <div className="social-empty-box">
            <p>Conectando...</p>
          </div>
        ) : !profile ? (
          <>
            <div className="social-drawer-header">
              <div className="social-drawer-title">SOCIAL</div>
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
                Iniciá sesión para chatear 1 a 1, ver qué están jugando y explorar sus librerías y
                logros.
              </p>
              <button
                type="button"
                className="social-primary-btn"
                onClick={() => setAuthModalOpen(true)}
              >
                Iniciar sesión
              </button>
            </div>
          </>
        ) : (
          <>
            {/* 1. PROFILE HERO HEADER */}
            <div className="social-lol-profile">
              <ProfileHoverCard
                profile={profile}
                effectiveStatusMode={effectiveStatusMode}
                statusLabel={statusLabel}
                lastPlayedGame={lastPlayedGame}
                activeGame={activeGame}
                totalUnlockedAchievements={totalUnlockedAchievements}
                onAvatarClick={() => setPrivacyModalOpen(true)}
              />

              <div className="social-lol-profile-meta">
                <div className="social-lol-top-controls">
                  <button
                    type="button"
                    className={`social-icon-btn ${panelMode === "requests" ? "active" : ""}`}
                    onClick={() =>
                      setPanelMode((m) => (m === "requests" ? "roster" : "requests"))
                    }
                    title="Solicitudes"
                    aria-label="Solicitudes"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                    </svg>
                    {incomingRequests.length > 0 && <span className="social-mini-dot" />}
                  </button>
                  <button
                    type="button"
                    className="social-icon-btn"
                    onClick={() => setPrivacyModalOpen(true)}
                    title="Cuenta y Privacidad"
                    aria-label="Cuenta y Privacidad"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="12" cy="12" r="3" />
                      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="social-icon-btn"
                    onClick={() => setDrawerOpen(false)}
                    title="Cerrar"
                    aria-label="Cerrar"
                  >
                    ✕
                  </button>
                </div>

                <div className="social-lol-name">{profile.display_name}</div>
                <button
                  type="button"
                  className={`social-lol-status-btn ${effectiveStatusMode}`}
                  onClick={() => setStatusMenuOpen((v) => !v)}
                  title="Cambiar estado"
                >
                  <span>
                    {effectiveStatusMode === "invisible" ? "○" : "●"} {statusLabel}
                  </span>
                </button>
              </div>

              {statusMenuOpen && (
                <div className="social-lol-status-menu">
                  {(["online", "away", "invisible"] as StatusMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      className="social-lol-status-option"
                      onClick={() => {
                        setStatusMenuOpen(false);
                        void updateProfile({ status_mode: m });
                      }}
                    >
                      <span
                        style={{
                          color:
                            m === "online" ? "#10b981" : m === "away" ? "#f59e0b" : "#94a3b8",
                        }}
                      >
                        {m === "invisible" ? "○" : "●"}
                      </span>
                      <span>
                        {m === "online" ? "En línea" : m === "away" ? "Ausente" : "Invisible"}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 2. SOCIAL SUB-TOOLBAR */}
            <div className="social-lol-toolbar">
              <span className="social-lol-toolbar-title">
                {panelMode === "add"
                  ? "AGREGAR AMIGO"
                  : panelMode === "requests"
                  ? "SOLICITUDES"
                  : "SOCIAL"}
              </span>
              <div className="social-lol-toolbar-icons">
                <button
                  type="button"
                  className={`social-icon-btn ${panelMode === "add" ? "active" : ""}`}
                  onClick={() => {
                    setPanelMode((m) => (m === "add" ? "roster" : "add"));
                    setAddFeedback(null);
                  }}
                  title="Agregar amigo"
                  aria-label="Agregar amigo"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="8.5" cy="7" r="4" />
                    <line x1="20" y1="8" x2="20" y2="14" />
                    <line x1="23" y1="11" x2="17" y2="11" />
                  </svg>
                </button>
                <button
                  type="button"
                  className={`social-icon-btn ${searchOpen && panelMode === "roster" ? "active" : ""}`}
                  onClick={() => {
                    setPanelMode("roster");
                    setSearchOpen((v) => !v);
                    if (searchOpen) setFriendFilter("");
                  }}
                  title="Buscar en tu lista"
                  aria-label="Buscar en tu lista"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                </button>
              </div>
            </div>

            {panelMode === "roster" && searchOpen && (
              <div className="social-drawer-search">
                <input
                  className="social-input"
                  type="text"
                  placeholder="Filtrar amigos..."
                  value={friendFilter}
                  onChange={(e) => setFriendFilter(e.target.value)}
                  autoFocus
                />
              </div>
            )}

            {/* 3. MAIN BODY (Roster / Add Friend / Requests) */}
            <div className="social-drawer-body">
              {panelMode === "add" ? (
                <>
                  <div className="social-code-card">
                    <div>
                      <div className="social-drawer-subtitle">Tu código</div>
                      <div className="social-code-value">{profile.friend_code}</div>
                    </div>
                    <button type="button" className="social-btn-sm primary" onClick={handleCopyCode}>
                      {copiedCode ? "¡Copiado!" : "Copiar"}
                    </button>
                  </div>

                  <div style={{ padding: "0 2px 6px" }}>
                    <input
                      className="social-input"
                      type="text"
                      placeholder="@usuario o código NG-XXXX..."
                      value={addQuery}
                      onChange={(e) => setAddQuery(e.target.value)}
                      autoFocus
                    />
                  </div>

                  {addFeedback && <div className="social-info-banner">{addFeedback}</div>}
                  {searching && <div className="social-drawer-subtitle">Buscando...</div>}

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
                          <div className="social-friend-sub">@{user.handle}</div>
                        </div>
                        {alreadyFriend ? (
                          <span className="social-drawer-subtitle">Amigo</span>
                        ) : pendingReq ? (
                          <span className="social-drawer-subtitle">Enviada</span>
                        ) : (
                          <button
                            type="button"
                            className="social-btn-sm primary"
                            onClick={async () => {
                              const err = await sendFriendRequest(user.id);
                              setAddFeedback(err ? err : `Solicitud enviada a ${user.display_name}.`);
                            }}
                          >
                            +
                          </button>
                        )}
                      </div>
                    );
                  })}
                </>
              ) : panelMode === "requests" ? (
                <>
                  {incomingRequests.length === 0 && outgoingRequests.length === 0 ? (
                    <div className="social-empty-box">
                      <p>No tenés solicitudes pendientes.</p>
                    </div>
                  ) : (
                    <>
                      {incomingRequests.length > 0 && (
                        <>
                          <div className="social-section-label">
                            Recibidas ({incomingRequests.length})
                          </div>
                          {incomingRequests.map((req) => (
                            <div key={req.friendship_id} className="social-request-card">
                              <div className="social-friend-info">
                                <div className="social-friend-name">{req.profile.display_name}</div>
                                <div className="social-friend-sub">@{req.profile.handle}</div>
                              </div>
                              <button
                                type="button"
                                className="social-btn-sm primary"
                                onClick={() => void acceptFriendRequest(req.friendship_id)}
                              >
                                ✓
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

                      {outgoingRequests.length > 0 && (
                        <>
                          <div className="social-section-label">
                            Enviadas ({outgoingRequests.length})
                          </div>
                          {outgoingRequests.map((req) => (
                            <div key={req.friendship_id} className="social-request-card">
                              <div className="social-friend-info">
                                <div className="social-friend-name">{req.profile.display_name}</div>
                                <div className="social-friend-sub">Esperando...</div>
                              </div>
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
                    </>
                  )}
                </>
              ) : (
                <>
                  {/* Incoming requests banner right at top of roster when present */}
                  {incomingRequests.length > 0 && (
                    <div className="social-request-card" style={{ borderColor: "rgba(16,185,129,0.35)" }}>
                      <div className="social-friend-info">
                        <div className="social-friend-name">
                          {incomingRequests.length} solicitud{incomingRequests.length > 1 ? "es" : ""}
                        </div>
                        <div className="social-friend-sub">
                          {incomingRequests[0].profile.display_name} quiere agregarte
                        </div>
                      </div>
                      <button
                        type="button"
                        className="social-btn-sm primary"
                        onClick={() => setPanelMode("requests")}
                      >
                        Ver
                      </button>
                    </div>
                  )}

                  {/* ONLINE GROUP */}
                  <button
                    type="button"
                    className="social-lol-group-btn"
                    onClick={() => setOnlineCollapsed((v) => !v)}
                  >
                    <span className={`social-lol-chevron ${onlineCollapsed ? "collapsed" : ""}`}>▼</span>
                    <span>
                      EN LÍNEA ({onlineFriends.length}/{filteredFriends.length})
                    </span>
                  </button>

                  {!onlineCollapsed &&
                    onlineFriends.map((f) => (
                      <div
                        key={f.friendship_id}
                        className={`social-friend-row ${
                          activeChatFriendId === f.profile.id ? "active-chat" : ""
                        }`}
                        aria-describedby={hoveredFriend?.profile.id === f.profile.id ? friendHoverId : undefined}
                        onPointerEnter={(e) => openFriendHovercard(f, e.currentTarget)}
                        onPointerLeave={scheduleCloseFriendHovercard}
                        onClick={() => {
                          hideFriendHovercard();
                          openChatWith(f.profile.id);
                        }}
                      >
                        <button
                          type="button"
                          className="social-avatar-wrap social-avatar-profile-trigger"
                          title={`Ver perfil de ${f.profile.display_name}`}
                          aria-label={`Ver perfil de ${f.profile.display_name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            hideFriendHovercard();
                            setViewingProfileId(f.profile.id);
                          }}
                        >
                          {f.profile.avatar_url ? (
                            <img src={f.profile.avatar_url} alt="" className="social-avatar-img" />
                          ) : (
                            <div className="social-avatar-fallback">
                              {f.profile.display_name.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <span className="social-avatar-hover-overlay" aria-hidden="true">
                            <span>Ver</span>
                            <span>perfil</span>
                          </span>
                          <span className={`social-status-dot ${f.presence?.status ?? "online"}`} />
                        </button>
                        <div className="social-friend-info">
                          <div className="social-friend-name">{f.profile.display_name}</div>
                          <div
                            className={`social-friend-sub ${
                              f.presence?.current_game
                                ? "playing"
                                : f.presence?.status === "away"
                                ? "away"
                                : "online"
                            }`}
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
                      </div>
                    ))}

                  {/* OFFLINE GROUP */}
                  {offlineFriends.length > 0 && (
                    <>
                      <button
                        type="button"
                        className="social-lol-group-btn"
                        onClick={() => setOfflineCollapsed((v) => !v)}
                      >
                        <span className={`social-lol-chevron ${offlineCollapsed ? "collapsed" : ""}`}>▼</span>
                        <span>DESCONECTADOS ({offlineFriends.length})</span>
                      </button>

                      {!offlineCollapsed &&
                        offlineFriends.map((f) => (
                          <div
                            key={f.friendship_id}
                            className={`social-friend-row is-offline ${
                              activeChatFriendId === f.profile.id ? "active-chat" : ""
                            }`}
                            aria-describedby={hoveredFriend?.profile.id === f.profile.id ? friendHoverId : undefined}
                            onPointerEnter={(e) => openFriendHovercard(f, e.currentTarget)}
                            onPointerLeave={scheduleCloseFriendHovercard}
                            onClick={() => {
                              hideFriendHovercard();
                              openChatWith(f.profile.id);
                            }}
                          >
                            <button
                              type="button"
                              className="social-avatar-wrap social-avatar-profile-trigger"
                              title={`Ver perfil de ${f.profile.display_name}`}
                              aria-label={`Ver perfil de ${f.profile.display_name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                hideFriendHovercard();
                                setViewingProfileId(f.profile.id);
                              }}
                            >
                              {f.profile.avatar_url ? (
                                <img src={f.profile.avatar_url} alt="" className="social-avatar-img" />
                              ) : (
                                <div className="social-avatar-fallback">
                                  {f.profile.display_name.charAt(0).toUpperCase()}
                                </div>
                              )}
                              <span className="social-avatar-hover-overlay" aria-hidden="true">
                                <span>Ver</span>
                                <span>perfil</span>
                              </span>
                              <span className="social-status-dot offline" />
                            </button>
                            <div className="social-friend-info">
                              <div className="social-friend-name">{f.profile.display_name}</div>
                              <div className="social-friend-sub">Desconectado</div>
                            </div>
                            {f.unread_count > 0 && (
                              <span className="social-unread-pill">{f.unread_count}</span>
                            )}
                          </div>
                        ))}
                    </>
                  )}

                  {friends.length === 0 && (
                    <div className="social-empty-box">
                      <h3>Sin amigos aún</h3>
                      <p>
                        Tocá el ícono <strong>+</strong> arriba para buscar jugadores o compartí tu
                        código abajo.
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* 4. BOTTOM UTILITY BAR (LoL-style) */}
            <div className="social-lol-footer">
              <div className="social-lol-footer-left">
                <button
                  type="button"
                  className={`social-lol-footer-btn ${activeFriend ? "active" : ""}`}
                  title="Abrir último chat"
                  aria-label="Chats"
                  onClick={() => {
                    if (activeFriend) {
                      openChatWith(null);
                    } else if (openChatIds.length > 0) {
                      openChatWith(openChatIds[openChatIds.length - 1]);
                    } else if (friends.length > 0) {
                      openChatWith(friends[0].profile.id);
                    }
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  </svg>
                  {totalUnread > 0 && <span className="social-mini-dot" />}
                </button>
                <button
                  type="button"
                  className="social-lol-code-btn"
                  title="Copiar código de amigo"
                  onClick={handleCopyCode}
                >
                  {copiedCode ? "¡Copiado!" : profile.friend_code}
                </button>
              </div>
              <span className="social-lol-version">v1.0.0</span>
            </div>
          </>
        )}
      </aside>

      {/* SHARED FRIEND HOVERCARD POPOVER */}
      <div
        ref={friendPopoverRef}
        id={friendHoverId}
        role="tooltip"
        className={`social-profile-hovercard social-friend-hovercard${friendCardOpen ? " :popover-open" : ""}`}
        style={{
          position: "fixed",
          top: `${friendCardPos.top}px`,
          right: `${friendCardPos.right}px`,
          left: "auto",
          bottom: "auto",
          margin: 0,
        }}
        {...({ popover: "hint" } as Record<string, string>)}
        onPointerEnter={cancelCloseFriendHovercard}
        onPointerLeave={scheduleCloseFriendHovercard}
      >
        {hoveredFriend && (() => {
          const detail = friendDetailsMap[hoveredFriend.profile.id] ?? null;
          const isLoadingDetail = friendLoadingId === hoveredFriend.profile.id && !detail;
          const liveGame = hoveredFriend.presence?.current_game ?? null;
          const recentGame = detail?.recent_games?.[0] ?? null;
          const fallbackLibGame = detail?.library?.[0] ?? null;

          const activeOrRecentTitle = liveGame?.title || recentGame?.title || fallbackLibGame?.title || null;
          const activeOrRecentPlatform = liveGame?.platform || recentGame?.platform || fallbackLibGame?.platform || null;

          const lookupKey =
            activeOrRecentTitle && activeOrRecentPlatform
              ? buildGameKey(activeOrRecentPlatform, activeOrRecentTitle)
              : null;
          const localArt = lookupKey ? localHeroByKey.get(lookupKey) ?? null : null;
          const cloudHeroSrc = lookupKey
            ? getCloudHeroUrl(hoveredFriend.profile.id, lookupKey)
            : null;
          const fallbackHeroSrc = localArt
            ? getCoverUrl(localArt)
            : recentGame?.cover_url || fallbackLibGame?.cover_url || null;

          const friendStatusMode = hoveredFriend.presence ? hoveredFriend.presence.status : "offline";
          const friendStatusLabel =
            friendStatusMode === "online"
              ? "En línea"
              : friendStatusMode === "away"
              ? "Ausente"
              : "Desconectado";

          const emptyGameLabel = isLoadingDetail
            ? "Cargando actividad..."
            : detail && !detail.privacy.recent_visible
            ? "Actividad reciente privada"
            : "Sin partidas recientes aún";

          const friendUnlockedAchievements = detail?.achievements
            ? detail.achievements.reduce((sum, a) => sum + Math.max(0, a.unlocked || 0), 0)
            : null;

          return (
            <UserHoverCardSurface
              displayName={hoveredFriend.profile.display_name}
              subtitleTag={`@${hoveredFriend.profile.handle}`}
              avatarUrl={hoveredFriend.profile.avatar_url}
              bio={hoveredFriend.profile.bio}
              statusMode={friendStatusMode}
              statusLabel={friendStatusLabel}
              heroSrc={cloudHeroSrc}
              fallbackHeroSrc={fallbackHeroSrc}
              gameTitle={activeOrRecentTitle}
              gamePlatform={activeOrRecentPlatform}
              isPlayingNow={Boolean(liveGame)}
              playTimeSecs={recentGame?.play_time_secs ?? null}
              unlockedAchievementsCount={friendUnlockedAchievements}
              emptyGameLabel={emptyGameLabel}
              caretTopPx={friendCardPos.caretTop}
            />
          );
        })()}
      </div>
    </>
  );
}
