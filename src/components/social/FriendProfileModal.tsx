import { useEffect, useMemo, useRef, useState } from "react";
import type { Game } from "../../types";
import type { FriendProfileDetail } from "../../types/social";
import { useSocial } from "../../context/SocialContext";
import { buildGameKey } from "../../lib/socialSync";
import { CloseIcon, LockIcon } from "../icons";
import "./Social.css";

function formatPlayTime(secs: number | null): string {
  if (!secs || secs < 60) return "Menos de 1 min";
  const hours = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  if (hours === 0) return `${mins} min`;
  return `${hours}h ${mins}m`;
}

const SUMMARY_PAGE_SIZE = 10;
const LIBRARY_PAGE_SIZE = 10;
const ACHIEVEMENTS_PAGE_SIZE = 5;

function PaginationBar({
  page,
  totalPages,
  totalItems,
  itemLabel,
  onChange,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  itemLabel: string;
  onChange: (next: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="friend-pagination">
      <button
        type="button"
        className="social-btn-sm"
        disabled={page <= 1}
        onClick={() => onChange(Math.max(1, page - 1))}
      >
        Anterior
      </button>
      <span className="friend-pagination-info">
        Página {page} de {totalPages} · {totalItems} {itemLabel}
      </span>
      <button
        type="button"
        className="social-btn-sm"
        disabled={page >= totalPages}
        onClick={() => onChange(Math.min(totalPages, page + 1))}
      >
        Siguiente
      </button>
    </div>
  );
}

export default function FriendProfileModal({ localGames }: { localGames: Game[] }) {
  const {
    viewingProfileId,
    setViewingProfileId,
    fetchFriendProfile,
    friends,
    openChatWith,
    removeFriendship,
    blockUser,
  } = useSocial();

  const [detail, setDetail] = useState<FriendProfileDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"summary" | "library" | "achievements">("summary");
  const [libSearch, setLibSearch] = useState("");
  const [platformFilter, setPlatformFilter] = useState("ALL");
  const [summaryPage, setSummaryPage] = useState(1);
  const [libraryPage, setLibraryPage] = useState(1);
  const [achPage, setAchPage] = useState(1);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"remove" | "block" | null>(null);
  const actionsMenuRef = useRef<HTMLDivElement | null>(null);

  const localGameKeys = useMemo(() => {
    const set = new Set<string>();
    for (const g of localGames) {
      set.add(buildGameKey(g.platform, g.display_name || g.name));
    }
    return set;
  }, [localGames]);

  useEffect(() => {
    if (!viewingProfileId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setTab("summary");
    setLibSearch("");
    setPlatformFilter("ALL");
    setSummaryPage(1);
    setLibraryPage(1);
    setAchPage(1);
    setActionsOpen(false);
    setConfirmAction(null);

    void fetchFriendProfile(viewingProfileId).then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (res.error) {
        setError(res.error);
      } else {
        setDetail(res.data);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [viewingProfileId, fetchFriendProfile]);

  const platforms = useMemo(() => {
    if (!detail?.library) return [];
    return Array.from(new Set(detail.library.map((g) => g.platform))).sort();
  }, [detail?.library]);

  const filteredLibrary = useMemo(() => {
    if (!detail?.library) return [];
    const q = libSearch.trim().toLowerCase();
    return detail.library.filter((g) => {
      if (platformFilter !== "ALL" && g.platform !== platformFilter) return false;
      if (q && !g.title.toLowerCase().includes(q) && !g.platform.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [detail?.library, libSearch, platformFilter]);

  const earnedAchievements = useMemo(() => {
    if (!detail?.achievements) return [];
    return detail.achievements.filter((a) => a.unlocked > 0);
  }, [detail?.achievements]);

  const totalAchievements = useMemo(() => {
    return earnedAchievements.reduce(
      (acc, a) => ({
        unlocked: acc.unlocked + a.unlocked,
        points: acc.points + a.total_points,
      }),
      { unlocked: 0, points: 0 },
    );
  }, [earnedAchievements]);

  useEffect(() => {
    if (!actionsOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(e.target as Node)) {
        setActionsOpen(false);
        setConfirmAction(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setActionsOpen(false);
        setConfirmAction(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [actionsOpen]);

  useEffect(() => {
    setLibraryPage(1);
  }, [libSearch, platformFilter]);

  const recentGames = detail?.recent_games ?? [];
  const summaryTotalPages = Math.max(1, Math.ceil(recentGames.length / SUMMARY_PAGE_SIZE));
  const safeSummaryPage = Math.min(summaryPage, summaryTotalPages);
  const pagedRecentGames = recentGames.slice(
    (safeSummaryPage - 1) * SUMMARY_PAGE_SIZE,
    safeSummaryPage * SUMMARY_PAGE_SIZE
  );

  const libraryTotalPages = Math.max(1, Math.ceil(filteredLibrary.length / LIBRARY_PAGE_SIZE));
  const safeLibraryPage = Math.min(libraryPage, libraryTotalPages);
  const pagedLibrary = filteredLibrary.slice(
    (safeLibraryPage - 1) * LIBRARY_PAGE_SIZE,
    safeLibraryPage * LIBRARY_PAGE_SIZE
  );

  const achTotalPages = Math.max(1, Math.ceil(earnedAchievements.length / ACHIEVEMENTS_PAGE_SIZE));
  const safeAchPage = Math.min(achPage, achTotalPages);
  const pagedAchievements = earnedAchievements.slice(
    (safeAchPage - 1) * ACHIEVEMENTS_PAGE_SIZE,
    safeAchPage * ACHIEVEMENTS_PAGE_SIZE
  );

  if (!viewingProfileId) return null;

  const friendEntry = friends.find((f) => f.profile.id === viewingProfileId) ?? null;

  return (
    <div className="social-modal-overlay" onClick={() => setViewingProfileId(null)}>
      <div
        className="social-modal wide friend-profile-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        {loading ? (
          <div className="social-empty-box friend-profile-loading">
            <p>Cargando perfil...</p>
          </div>
        ) : error || !detail ? (
          <>
            <div className="social-modal-header">
              <h2>Perfil</h2>
              <button
                type="button"
                className="social-icon-btn"
                onClick={() => setViewingProfileId(null)}
              >
                <CloseIcon size={14} />
              </button>
            </div>
            <div className="social-modal-body">
              <div className="social-error-banner">{error ?? "No se pudo cargar el perfil."}</div>
            </div>
          </>
        ) : (
          <>
            <div className="friend-profile-hero">
              <div className="social-avatar-wrap lg">
                {detail.profile.avatar_url ? (
                  <img src={detail.profile.avatar_url} alt="" className="social-avatar-img" />
                ) : (
                  <div className="social-avatar-fallback">
                    {detail.profile.display_name.charAt(0).toUpperCase()}
                  </div>
                )}
                <span
                  className={`social-status-dot ${
                    friendEntry?.presence ? friendEntry.presence.status : "offline"
                  }`}
                />
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 18, fontWeight: 800, color: "#f8fafc" }}>
                  {detail.profile.display_name}
                </div>
                <div className="social-drawer-subtitle">
                  @{detail.profile.handle} · {detail.profile.friend_code}
                </div>
                {friendEntry?.presence?.current_game && (
                  <div className="social-drawer-subtitle playing" style={{ marginTop: 4 }}>
                    Jugando {friendEntry.presence.current_game.title}
                    {friendEntry.presence.current_game.platform
                      ? ` (${friendEntry.presence.current_game.platform})`
                      : ""}
                  </div>
                )}
                {detail.profile.bio && (
                  <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 6 }}>
                    {detail.profile.bio}
                  </div>
                )}
              </div>

              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                {friendEntry && (
                  <>
                    <button
                      type="button"
                      className="social-btn-sm primary"
                      onClick={() => {
                        setViewingProfileId(null);
                        openChatWith(friendEntry.profile.id);
                      }}
                    >
                      Enviar mensaje
                    </button>
                    <div className="friend-actions-menu-wrap" ref={actionsMenuRef}>
                      <button
                        type="button"
                        className={`social-icon-btn ${actionsOpen ? "active" : ""}`}
                        aria-label="Más opciones"
                        aria-haspopup="menu"
                        aria-expanded={actionsOpen}
                        title="Más opciones"
                        onClick={() => {
                          setActionsOpen((prev) => !prev);
                          setConfirmAction(null);
                        }}
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <circle cx="5" cy="12" r="2" />
                          <circle cx="12" cy="12" r="2" />
                          <circle cx="19" cy="12" r="2" />
                        </svg>
                      </button>
                      {actionsOpen && (
                        <div className="friend-actions-dropdown" role="menu">
                          {confirmAction === "remove" ? (
                            <div className="friend-actions-confirm">
                              <span>¿Eliminar de tus amigos?</span>
                              <div className="friend-actions-confirm-btns">
                                <button
                                  type="button"
                                  className="social-btn-sm"
                                  onClick={() => setConfirmAction(null)}
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  className="social-btn-sm danger"
                                  onClick={() => {
                                    setActionsOpen(false);
                                    setConfirmAction(null);
                                    void removeFriendship(friendEntry.friendship_id);
                                    setViewingProfileId(null);
                                  }}
                                >
                                  Confirmar
                                </button>
                              </div>
                            </div>
                          ) : confirmAction === "block" ? (
                            <div className="friend-actions-confirm">
                              <span>¿Bloquear a {detail.profile.display_name}?</span>
                              <div className="friend-actions-confirm-btns">
                                <button
                                  type="button"
                                  className="social-btn-sm"
                                  onClick={() => setConfirmAction(null)}
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  className="social-btn-sm danger"
                                  onClick={() => {
                                    setActionsOpen(false);
                                    setConfirmAction(null);
                                    void blockUser(friendEntry.profile.id, friendEntry.friendship_id);
                                  }}
                                >
                                  Bloquear
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                role="menuitem"
                                className="friend-actions-item"
                                onClick={() => setConfirmAction("remove")}
                              >
                                Eliminar amigo
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="friend-actions-item danger"
                                onClick={() => setConfirmAction("block")}
                              >
                                Bloquear usuario
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}
                <button
                  type="button"
                  className="social-icon-btn"
                  onClick={() => setViewingProfileId(null)}
                  aria-label="Cerrar"
                >
                  <CloseIcon size={14} />
                </button>
              </div>
            </div>

            <div className="friend-profile-tabs">
              <button
                type="button"
                className={`friend-profile-tab ${tab === "summary" ? "active" : ""}`}
                onClick={() => setTab("summary")}
              >
                Resumen
              </button>
              <button
                type="button"
                className={`friend-profile-tab ${tab === "library" ? "active" : ""}`}
                onClick={() => setTab("library")}
              >
                Librería {detail.library ? `(${detail.library.length})` : ""}
              </button>
              <button
                type="button"
                className={`friend-profile-tab ${tab === "achievements" ? "active" : ""}`}
                onClick={() => setTab("achievements")}
              >
                Logros {detail.achievements ? `(${totalAchievements.unlocked})` : ""}
              </button>
            </div>

            <div className="social-modal-body">
              {tab === "summary" && (
                <>
                  <div className="social-section-label">Jugados últimamente</div>
                  {!detail.privacy.recent_visible ? (
                    <div className="friend-private-box">
                      <LockIcon size={15} className="social-inline-svg" /> Este usuario mantiene su actividad reciente en privado.
                    </div>
                  ) : recentGames.length === 0 ? (
                    <div className="friend-private-box">Sin actividad reciente registrada.</div>
                  ) : (
                    <>
                      <div className="friend-library-grid">
                        {pagedRecentGames.map((g) => (
                          <div key={g.game_key} className="friend-game-tile">
                            <div className="friend-game-tile-cover">
                              {g.cover_url ? (
                                <img src={g.cover_url} alt={g.title} loading="lazy" />
                              ) : (
                                <span style={{ fontSize: 11, color: "#64748b", padding: 8, textAlign: "center" }}>
                                  {g.platform}
                                </span>
                              )}
                              {localGameKeys.has(g.game_key) && (
                                <span className="friend-game-common-badge">En común</span>
                              )}
                            </div>
                            <div className="friend-game-tile-body">
                              <div className="friend-game-tile-title" title={g.title}>
                                {g.title}
                              </div>
                              <div className="friend-game-tile-meta">
                                {g.platform} · {formatPlayTime(g.play_time_secs)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                      <PaginationBar
                        page={safeSummaryPage}
                        totalPages={summaryTotalPages}
                        totalItems={recentGames.length}
                        itemLabel={recentGames.length === 1 ? "juego" : "juegos"}
                        onChange={setSummaryPage}
                      />
                    </>
                  )}
                </>
              )}

              {tab === "library" && (
                <>
                  {!detail.privacy.library_visible ? (
                    <div className="friend-private-box">
                      <LockIcon size={15} className="social-inline-svg" /> Este usuario mantiene su librería de juegos en privado.
                    </div>
                  ) : (
                    <>
                      <div style={{ display: "flex", gap: 8 }}>
                        <input
                          className="social-input"
                          placeholder="Buscar juego en su librería..."
                          value={libSearch}
                          onChange={(e) => setLibSearch(e.target.value)}
                        />
                        <select
                          className="social-input"
                          style={{ width: 190 }}
                          value={platformFilter}
                          onChange={(e) => setPlatformFilter(e.target.value)}
                        >
                          <option value="ALL">Todas las consolas</option>
                          {platforms.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </div>

                      {filteredLibrary.length === 0 ? (
                        <div className="friend-private-box">No se encontraron juegos.</div>
                      ) : (
                        <>
                          <div className="friend-library-grid">
                            {pagedLibrary.map((g) => (
                              <div key={g.game_key} className="friend-game-tile">
                                <div className="friend-game-tile-cover">
                                  {g.cover_url ? (
                                    <img src={g.cover_url} alt={g.title} loading="lazy" />
                                  ) : (
                                    <span style={{ fontSize: 11, color: "#64748b", padding: 8, textAlign: "center" }}>
                                      {g.platform}
                                    </span>
                                  )}
                                  {localGameKeys.has(g.game_key) && (
                                    <span className="friend-game-common-badge">En común</span>
                                  )}
                                </div>
                                <div className="friend-game-tile-body">
                                  <div className="friend-game-tile-title" title={g.title}>
                                    {g.title}
                                  </div>
                                  <div className="friend-game-tile-meta">
                                    {g.platform}
                                    {detail.privacy.recent_visible && g.play_time_secs
                                      ? ` · ${formatPlayTime(g.play_time_secs)}`
                                      : ""}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                          <PaginationBar
                            page={safeLibraryPage}
                            totalPages={libraryTotalPages}
                            totalItems={filteredLibrary.length}
                            itemLabel={filteredLibrary.length === 1 ? "juego" : "juegos"}
                            onChange={setLibraryPage}
                          />
                        </>
                      )}
                    </>
                  )}
                </>
              )}

              {tab === "achievements" && (
                <>
                  {!detail.privacy.achievements_visible ? (
                    <div className="friend-private-box">
                      <LockIcon size={15} className="social-inline-svg" /> Este usuario mantiene sus logros de RetroAchievements en privado.
                    </div>
                  ) : earnedAchievements.length === 0 ? (
                    <div className="friend-private-box">
                      Todavía no tiene juegos con logros desbloqueados.
                    </div>
                  ) : (
                    <>
                      <div className="social-info-banner">
                        {totalAchievements.unlocked} logros desbloqueados en {earnedAchievements.length}{" "}
                        {earnedAchievements.length === 1 ? "juego" : "juegos"} · {totalAchievements.points} pts
                      </div>
                      <div className="friend-ach-list">
                        {pagedAchievements.map((a) => (
                          <div key={a.ra_game_id} className="friend-ach-row">
                            {a.icon_url && (
                              <img
                                src={a.icon_url}
                                alt=""
                                style={{ width: 42, height: 42, borderRadius: 8, objectFit: "cover" }}
                              />
                            )}
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div className="social-friend-name">{a.game_title}</div>
                              <div className="social-friend-sub">
                                {a.console_name} · {a.unlocked}/{a.total} logros
                                {a.unlocked_hc > 0 ? ` (${a.unlocked_hc} HC)` : ""} · {a.total_points} pts
                              </div>
                              <div className="friend-ach-bar-bg">
                                <div
                                  className="friend-ach-bar-fill"
                                  style={{ width: `${Math.min(100, Math.round(a.completion_pct))}%` }}
                                />
                              </div>
                            </div>
                            <div style={{ fontSize: 13, fontWeight: 800, color: "#34d399" }}>
                              {Math.round(a.completion_pct)}%
                            </div>
                          </div>
                        ))}
                      </div>
                      <PaginationBar
                        page={safeAchPage}
                        totalPages={achTotalPages}
                        totalItems={earnedAchievements.length}
                        itemLabel={earnedAchievements.length === 1 ? "juego" : "juegos"}
                        onChange={setAchPage}
                      />
                    </>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
