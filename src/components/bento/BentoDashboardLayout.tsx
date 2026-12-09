import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Game } from "../../types";
import { launchGame, toggleFavorite } from "../../lib/tauri";
import { useSocial } from "../../context/SocialContext";
import { useGameEditor } from "../../context/GameEditorContext";
import { ConsoleIcon } from "../ConsoleIcon";
import {
  computeBentoStats,
  formatPlatformName,
  gameDedupeKey,
  getGameImageUrl,
  getGameTitle,
  getGreetingByHour,
} from "./bentoUtils";
import BentoHeroCard from "./BentoHeroCard";
import BentoQuickList from "./BentoQuickList";
import BentoCarouselRow from "./BentoCarouselRow";
import BentoStatsDonut from "./BentoStatsDonut";
import BentoMusicBar from "./BentoMusicBar";
import BentoLibrarySubView, { type BentoLibraryFilter } from "./BentoLibrarySubView";
import BentoStatsSubView from "./BentoStatsSubView";
import BentoGameDetailSubView from "./BentoGameDetailSubView";
import BentoFriendPopover from "./BentoFriendPopover";
import "./BentoDashboardLayout.css";

type BentoSubView = "home" | "library" | "favorites" | "stats" | "detail";
type BentoTone = "dark" | "light";

interface BentoDashboardLayoutProps {
  games: Game[];
  featured: Game[];
  currentProfile: string;
  onSelectGame: (game: Game) => void;
  onFavoriteChanged: (gameId: string, isFav: boolean) => void;
  onOpenSettings: () => void;
  onOpenOnboarding: () => void;
  onScan?: () => void;
}

const TONE_STORAGE_KEY = "ngp_bento_tone";
const ACH_NOTIFS_KEY = "ngp_bento_ach_notifs_v2";
const STANDALONE_NO_RA_CORES = new Set([
  "eden",
  "switch",
  "rpcs3",
  "ps3",
  "azahar",
  "3ds",
  "pc",
  "native",
  "windows",
]);

interface AchievementNotif {
  id: string;
  count: number;
  gameTitle: string | null;
  createdAt: number;
}

export default function BentoDashboardLayout({
  games,
  featured,
  currentProfile,
  onSelectGame,
  onFavoriteChanged,
  onOpenSettings,
  onOpenOnboarding,
  onScan,
}: BentoDashboardLayoutProps) {
  const social = useSocial();

  const [subView, setSubView] = useState<BentoSubView>("home");
  const [prevSubView, setPrevSubView] = useState<BentoSubView>("home");
  const [detailGameId, setDetailGameId] = useState<string | null>(null);
  const [activeFriendId, setActiveFriendId] = useState<string | null>(null);
  const [libraryPlatform, setLibraryPlatform] = useState<string>("all");
  const [tone, setTone] = useState<BentoTone>(() => {
    try {
      return localStorage.getItem(TONE_STORAGE_KEY) === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [clockLabel, setClockLabel] = useState(() =>
    new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  );
  const [launchError, setLaunchError] = useState<string | null>(null);
  const { openEdenRooms, isEdenRoomsOpen } = useGameEditor();
  const [achNotifs, setAchNotifs] = useState<AchievementNotif[]>(() => {
    try {
      const raw = localStorage.getItem(ACH_NOTIFS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
    } catch {
      return [];
    }
  });
  const prevUnlockedRef = useRef<number | null>(null);
  const recentRaGameRef = useRef<{ title: string; exitedAt: number } | null>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const notifWrapRef = useRef<HTMLDivElement>(null);

  // Track only RetroArch-capable game exits so achievement notifications match the exact game played
  useEffect(() => {
    try {
      localStorage.removeItem("ngp_bento_ach_notifs");
    } catch {
      // ignore
    }
    let unlisten: (() => void) | null = null;
    import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<string>("retroarch-exited", (ev) => {
          const romPath = ev.payload;
          if (!romPath) return;
          const matched = games.find((g) => g.rom_path === romPath);
          if (!matched) return;
          if (STANDALONE_NO_RA_CORES.has((matched.core_name || "").toLowerCase())) return;
          recentRaGameRef.current = {
            title: getGameTitle(matched),
            exitedAt: Date.now(),
          };
        })
      )
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      if (unlisten) unlisten();
    };
  }, [games]);

  // Detect genuinely newly unlocked RetroAchievements (ignore initial 0 -> N hydration)
  useEffect(() => {
    const current = social.totalUnlockedAchievements;
    if (current <= 0) return;

    if (prevUnlockedRef.current === null) {
      prevUnlockedRef.current = current;
      return;
    }

    if (current > prevUnlockedRef.current) {
      const delta = current - prevUnlockedRef.current;
      const now = Date.now();
      const recent = recentRaGameRef.current;
      const isRecentRaExit = recent !== null && now - recent.exitedAt < 90_000;
      const activeGameTitle =
        social.activeGame &&
        !STANDALONE_NO_RA_CORES.has((social.activeGame.platform || "").toLowerCase())
          ? social.activeGame.title
          : null;

      if (isRecentRaExit || activeGameTitle) {
        const gameTitle = isRecentRaExit ? recent!.title : activeGameTitle;
        const nextItem: AchievementNotif = {
          id: `ach-${now}`,
          count: delta,
          gameTitle,
          createdAt: now,
        };
        setAchNotifs((prev) => {
          const updated = [nextItem, ...prev].slice(0, 5);
          try {
            localStorage.setItem(ACH_NOTIFS_KEY, JSON.stringify(updated));
          } catch {
            // ignore
          }
          return updated;
        });
      }
    }
    prevUnlockedRef.current = current;
  }, [social.totalUnlockedAchievements, social.activeGame]);

  const dismissAchNotif = useCallback((id: string) => {
    setAchNotifs((prev) => {
      const updated = prev.filter((a) => a.id !== id);
      try {
        localStorage.setItem(ACH_NOTIFS_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  }, []);
  const friendHoverCloseTimerRef = useRef<number | null>(null);

  const cancelFriendHoverClose = useCallback(() => {
    if (friendHoverCloseTimerRef.current !== null) {
      window.clearTimeout(friendHoverCloseTimerRef.current);
      friendHoverCloseTimerRef.current = null;
    }
  }, []);

  const scheduleFriendHoverClose = useCallback(() => {
    cancelFriendHoverClose();
    friendHoverCloseTimerRef.current = window.setTimeout(() => {
      setActiveFriendId(null);
      friendHoverCloseTimerRef.current = null;
    }, 260);
  }, [cancelFriendHoverClose]);

  const handleFriendHoverEnter = useCallback(
    (friendId: string) => {
      cancelFriendHoverClose();
      setActiveFriendId(friendId);
    },
    [cancelFriendHoverClose]
  );

  useEffect(() => () => cancelFriendHoverClose(), [cancelFriendHoverClose]);

  useEffect(() => {
    const syncTone = () => {
      try {
        setTone(localStorage.getItem(TONE_STORAGE_KEY) === "light" ? "light" : "dark");
      } catch {
        setTone("dark");
      }
    };
    window.addEventListener("bento-tone-changed", syncTone);
    return () => window.removeEventListener("bento-tone-changed", syncTone);
  }, []);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (searchWrapRef.current && target && !searchWrapRef.current.contains(target)) {
        setSearchOpen(false);
      }
      if (notifWrapRef.current && target && !notifWrapRef.current.contains(target)) {
        setNotifOpen(false);
      }
    };
    window.addEventListener("mousedown", onOutside);
    return () => window.removeEventListener("mousedown", onOutside);
  }, []);

  const openInlineDetail = useCallback(
    (game: Game) => {
      setPrevSubView((cur) => (cur === "detail" ? prevSubView : cur));
      setDetailGameId(game.id);
      setSubView("detail");
    },
    [prevSubView]
  );

  const activeDetailGame = useMemo(
    () => (detailGameId ? games.find((g) => g.id === detailGameId) ?? null : null),
    [detailGameId, games]
  );

  useEffect(() => {
    const syncClock = () => {
      setClockLabel(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    };
    const timer = window.setInterval(syncClock, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const handlePlay = useCallback(async (game: Game) => {
    setLaunchError(null);
    try {
      await launchGame(game.rom_path);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setLaunchError(`No se pudo iniciar ${getGameTitle(game)}: ${msg}`);
      window.setTimeout(() => setLaunchError(null), 5000);
    }
  }, []);

  const handleToggleFavorite = useCallback(
    async (game: Game) => {
      const next = !game.favorite;
      onFavoriteChanged(game.id, next);
      try {
        await toggleFavorite(game.id);
      } catch {
        onFavoriteChanged(game.id, !next);
      }
    },
    [onFavoriteChanged]
  );

  const stats = useMemo(() => computeBentoStats(games), [games]);

  const heroGames = useMemo(() => {
    const withArt = (featured.length > 0 ? featured : games).filter(
      (g) => Boolean(g.hero_path || g.cover_path)
    );
    return (withArt.length > 0 ? withArt : games).slice(0, 6);
  }, [featured, games]);

  const quickListGames = useMemo(() => {
    // Exclude primary hero slides so the same game doesn't appear side-by-side
    const reservedKeys = new Set(heroGames.slice(0, 2).map(gameDedupeKey));
    const recent = [...games]
      .filter((g) => Boolean(g.last_played) || (g.play_time_secs ?? 0) > 0)
      .sort((a, b) => {
        const at = a.last_played ? Date.parse(a.last_played) || 0 : 0;
        const bt = b.last_played ? Date.parse(b.last_played) || 0 : 0;
        return bt - at || (b.play_time_secs ?? 0) - (a.play_time_secs ?? 0);
      });
    const favs = games.filter((g) => g.favorite);
    const pool = [...recent, ...favs, ...games];
    const seen = new Set<string>(reservedKeys);
    const out: Game[] = [];
    for (const g of pool) {
      const key = gameDedupeKey(g);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(g);
      if (out.length >= 4) break;
    }
    return out;
  }, [games, heroGames]);

  const carouselGames = useMemo(() => {
    // Exclude both Hero & Seguir jugando so "Recientemente Agregados" always shows fresh games
    const reservedKeys = new Set([
      ...heroGames.slice(0, 3).map(gameDedupeKey),
      ...quickListGames.map(gameDedupeKey),
    ]);
    const withCovers = games.filter((g) => Boolean(g.cover_path || g.hero_path));
    const pool = withCovers.length > 0 ? withCovers : games;
    const hasAdded = pool.some((g) => (g.added_at ?? g.rom_mtime ?? 0) > 0);
    const sorted = hasAdded
      ? [...pool].sort(
          (a, b) => (b.added_at ?? b.rom_mtime ?? 0) - (a.added_at ?? a.rom_mtime ?? 0)
        )
      : [...pool].reverse();
    const seenKeys = new Set<string>(reservedKeys);
    const deduped: Game[] = [];
    for (const g of sorted) {
      const key = gameDedupeKey(g);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      deduped.push(g);
      if (deduped.length >= 18) break;
    }
    return deduped;
  }, [games, heroGames, quickListGames]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return games
      .filter((g) => {
        const t = getGameTitle(g).toLowerCase();
        return (
          t.includes(q) ||
          g.platform.toLowerCase().includes(q) ||
          (g.genre?.toLowerCase().includes(q) ?? false)
        );
      })
      .slice(0, 7);
  }, [games, query]);

  const openLibraryWithPlatform = useCallback((platform: string) => {
    setLibraryPlatform(platform);
    setSubView("library");
  }, []);

  const greeting = getGreetingByHour();
  const displayName = (social.profile?.display_name || currentProfile || "Jugador").toUpperCase();

  const incomingRequests = useMemo(
    () => social.friendRequests.filter((r) => r.direction === "incoming"),
    [social.friendRequests]
  );

  const unreadFriends = useMemo(
    () => social.friends.filter((f) => f.unread_count > 0),
    [social.friends]
  );

  const unifiedNotifs = useMemo(() => {
    type NotifItem =
      | { kind: "request"; id: string; req: (typeof incomingRequests)[number] }
      | { kind: "achievement"; id: string; ach: AchievementNotif }
      | { kind: "message"; id: string; friend: (typeof unreadFriends)[number] };

    const items: NotifItem[] = [
      ...incomingRequests.map((req) => ({
        kind: "request" as const,
        id: `req-${req.friendship_id}`,
        req,
      })),
      ...achNotifs.map((ach) => ({
        kind: "achievement" as const,
        id: ach.id,
        ach,
      })),
      ...unreadFriends.map((friend) => ({
        kind: "message" as const,
        id: `msg-${friend.profile.id}`,
        friend,
      })),
    ];
    return items.slice(0, 5);
  }, [incomingRequests, achNotifs, unreadFriends]);

  const notifCount = unifiedNotifs.length;

  const libraryFilter: BentoLibraryFilter = subView === "favorites" ? "favorites" : "all";

  return (
    <div className={`bento-shell bento-tone-${tone}`}>
      {/* Left slim navigation rail */}
      <aside className="bento-left-rail" aria-label="Navegación Bento">
        <button
          type="button"
          className="bento-brand"
          onClick={() => setSubView("home")}
          title="NewGame+ Inicio"
        >
          N+
        </button>

        <nav className="bento-rail-nav">
          <button
            type="button"
            className={`bento-rail-btn ${subView === "home" ? "active" : ""}`}
            aria-current={subView === "home" ? "page" : undefined}
            onClick={() => setSubView("home")}
            title="Inicio"
            aria-label="Inicio"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
              <polyline points="9 22 9 12 15 12 15 22" />
            </svg>
          </button>

          <button
            type="button"
            className={`bento-rail-btn ${subView === "library" ? "active" : ""}`}
            aria-current={subView === "library" ? "page" : undefined}
            onClick={() => {
              setLibraryPlatform("all");
              setSubView("library");
            }}
            title="Biblioteca"
            aria-label="Biblioteca"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
            </svg>
          </button>

          <button
            type="button"
            className={`bento-rail-btn ${subView === "favorites" ? "active" : ""}`}
            aria-current={subView === "favorites" ? "page" : undefined}
            onClick={() => {
              setLibraryPlatform("all");
              setSubView("favorites");
            }}
            title="Favoritos"
            aria-label="Favoritos"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
            </svg>
          </button>

          <button
            type="button"
            className={`bento-rail-btn ${subView === "stats" ? "active" : ""}`}
            aria-current={subView === "stats" ? "page" : undefined}
            onClick={() => setSubView("stats")}
            title="Estadísticas"
            aria-label="Estadísticas"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="20" x2="18" y2="10" />
              <line x1="12" y1="20" x2="12" y2="4" />
              <line x1="6" y1="20" x2="6" y2="14" />
            </svg>
          </button>

          <button
            type="button"
            className={`bento-rail-btn ${isEdenRoomsOpen ? "active" : ""}`}
            onClick={() => openEdenRooms(null)}
            title="Salas Switch (Eden LAN / Online)"
            aria-label="Salas Switch (Eden LAN / Online)"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="2" y1="12" x2="22" y2="12" />
              <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
            </svg>
          </button>

          <button
            type="button"
            className="bento-rail-btn"
            onClick={onOpenSettings}
            title="Ajustes"
            aria-label="Ajustes"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </nav>

        <button
          type="button"
          className="bento-rail-add"
          onClick={() => (onScan ? onScan() : onOpenOnboarding())}
          title="Escanear biblioteca"
          aria-label="Escanear biblioteca"
        >
          +
        </button>
      </aside>

      {/* Center column (Topbar + Content) */}
      <div className="bento-center-col">
        <header className="bento-topbar">
          <div className="bento-greeting">
            <span className="bento-greeting-prefix">{greeting},</span>{" "}
            <strong className="bento-greeting-name">{displayName}</strong>
          </div>

          <div className="bento-topbar-right">
            <div className="bento-search-wrap" ref={searchWrapRef}>
              <svg className="bento-search-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                className="bento-search-input"
                aria-label="Buscar juegos y consolas"
                placeholder="Buscar juegos, consolas..."
                value={query}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSearchOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setSearchOpen(false);
                    setQuery("");
                  } else if (e.key === "Enter" && searchResults[0]) {
                    openInlineDetail(searchResults[0]);
                    setSearchOpen(false);
                  }
                }}
              />

              {searchOpen && query.trim().length > 0 && (
                <div className="bento-search-dropdown">
                  {searchResults.length > 0 ? (
                    searchResults.map((g) => {
                      const thumb = getGameImageUrl(g, false);
                      const title = getGameTitle(g);
                      return (
                        <button
                          key={g.id}
                          type="button"
                          className="bento-search-result"
                          onClick={() => {
                            openInlineDetail(g);
                            setSearchOpen(false);
                          }}
                        >
                          <div className="bento-search-thumb">
                            {thumb ? (
                              <img src={thumb} alt={title} />
                            ) : (
                              <span>{title.slice(0, 1)}</span>
                            )}
                          </div>
                          <div className="bento-search-info">
                            <span className="bento-search-title">{title}</span>
                            <span className="bento-search-meta">
                              {formatPlatformName(g.platform)}
                              {g.genre ? ` • ${g.genre}` : ""}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    <div className="bento-search-empty">
                      Sin resultados para &ldquo;{query}&rdquo;
                    </div>
                  )}
                </div>
              )}
            </div>

            <span className="bento-clock-pill" aria-label="Hora actual">
              {clockLabel}
            </span>

            <div className="bento-notif-wrap" ref={notifWrapRef}>
              <button
                type="button"
                className="bento-top-icon-btn"
                onClick={() => setNotifOpen((o) => !o)}
                title="Notificaciones"
                aria-label="Notificaciones"
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                  <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                </svg>
                {notifCount > 0 && <span className="bento-notif-badge">{notifCount}</span>}
              </button>

              {notifOpen && (
                <div className="bento-notif-popover">
                  <div className="bento-notif-header">
                    <strong>Notificaciones</strong>
                    <button
                      type="button"
                      className="bento-see-more"
                      onClick={() => {
                        setNotifOpen(false);
                        social.setDrawerOpen(true);
                      }}
                    >
                      Abrir Social
                    </button>
                  </div>
                  {unifiedNotifs.length === 0 ? (
                    <p className="bento-notif-empty">No tenés notificaciones pendientes.</p>
                  ) : (
                    <div className="bento-notif-list">
                      {unifiedNotifs.map((item) => {
                        if (item.kind === "request") {
                          const req = item.req;
                          return (
                            <div key={item.id} className="bento-notif-item">
                              <span className="bento-notif-text">
                                <strong>{req.profile.display_name || req.profile.handle}</strong> te envió solicitud de amistad
                              </span>
                              <div className="bento-notif-actions">
                                <button
                                  type="button"
                                  className="bento-btn-primary bento-btn-xs"
                                  onClick={() => social.acceptFriendRequest(req.friendship_id)}
                                >
                                  Aceptar
                                </button>
                                <button
                                  type="button"
                                  className="bento-btn-glass bento-btn-xs"
                                  onClick={() => social.removeFriendship(req.friendship_id)}
                                >
                                  Rechazar
                                </button>
                              </div>
                            </div>
                          );
                        }
                        if (item.kind === "achievement") {
                          const ach = item.ach;
                          return (
                            <div key={item.id} className="bento-notif-item">
                              <span className="bento-notif-text">
                                🏆 Desbloqueaste <strong>+{ach.count}</strong>{" "}
                                {ach.count === 1 ? "logro nuevo" : "logros nuevos"}
                                {ach.gameTitle ? ` en ${ach.gameTitle}` : ""}
                              </span>
                              <div className="bento-notif-actions">
                                <button
                                  type="button"
                                  className="bento-btn-glass bento-btn-xs"
                                  onClick={() => dismissAchNotif(ach.id)}
                                >
                                  Entendido
                                </button>
                              </div>
                            </div>
                          );
                        }
                        const f = item.friend;
                        const fname = f.profile.display_name || f.profile.handle;
                        return (
                          <div key={item.id} className="bento-notif-item">
                            <span className="bento-notif-text">
                              💬 <strong>{fname}</strong> te envió{" "}
                              {f.unread_count === 1
                                ? "1 mensaje sin leer"
                                : `${f.unread_count} mensajes sin leer`}
                            </span>
                            <div className="bento-notif-actions">
                              <button
                                type="button"
                                className="bento-btn-primary bento-btn-xs"
                                onClick={() => {
                                  setNotifOpen(false);
                                  social.openChatWith(f.profile.id);
                                  social.setDrawerOpen(true);
                                }}
                              >
                                Abrir chat
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {launchError && (
          <div className="bento-error-toast" role="alert">
            <span>{launchError}</span>
            <button type="button" onClick={() => setLaunchError(null)} aria-label="Cerrar aviso">
              ✕
            </button>
          </div>
        )}

        <div
          className={`bento-scroll-body ${
            subView === "home" || subView === "detail" ? "bento-scroll-body--locked" : ""
          }`}
        >
          {subView === "home" && (
            <div className="bento-home-grid">
              <BentoHeroCard
                games={heroGames}
                allGames={games}
                onPlay={handlePlay}
                onSelect={openInlineDetail}
                onToggleFavorite={handleToggleFavorite}
              />

              <BentoQuickList
                games={quickListGames}
                onPlay={handlePlay}
                onSelect={openInlineDetail}
              />

              <div className="bento-home-lower-left">
                <BentoCarouselRow
                  title="Juegos Recientemente Agregados"
                  games={carouselGames}
                  onSelect={openInlineDetail}
                  onPlay={handlePlay}
                  onToggleFavorite={handleToggleFavorite}
                />

                <BentoMusicBar />
              </div>

              <BentoStatsDonut
                stats={stats}
                games={games}
                unlockedAchievements={social.totalUnlockedAchievements}
                onOpenStats={() => setSubView("stats")}
                onSelectGame={openInlineDetail}
                onFilterPlatform={openLibraryWithPlatform}
              />
            </div>
          )}

          {(subView === "library" || subView === "favorites") && (
            <BentoLibrarySubView
              key={`${subView}-${libraryPlatform}`}
              games={games}
              initialFilter={libraryFilter}
              initialPlatform={libraryPlatform}
              onSelect={openInlineDetail}
              onPlay={handlePlay}
              onToggleFavorite={handleToggleFavorite}
            />
          )}

          {subView === "stats" && (
            <BentoStatsSubView
              stats={stats}
              unlockedAchievements={social.totalUnlockedAchievements}
              onSelectGame={openInlineDetail}
              onFilterPlatform={openLibraryWithPlatform}
            />
          )}

          {subView === "detail" && activeDetailGame && (
            <BentoGameDetailSubView
              game={activeDetailGame}
              allGames={games}
              onBack={() => setSubView(prevSubView === "detail" ? "home" : prevSubView)}
              onPlay={handlePlay}
              onSelectGame={openInlineDetail}
              onToggleFavorite={handleToggleFavorite}
              onOpenClassicModal={onSelectGame}
              onOpenEdenRooms={(g) => openEdenRooms(g)}
            />
          )}
        </div>
      </div>

      {/* Right slim social / chat single floating capsule */}
      <aside className="bento-right-rail" aria-label="Amigos y chat">
        <div className="bento-rail-capsule">
          <button
            type="button"
            className="bento-social-trigger"
            onClick={() => social.setDrawerOpen(true)}
            title={social.profile ? `Social (${social.onlineFriendsCount} en línea)` : "Abrir Social"}
          >
            {social.profile?.avatar_url ? (
              <img src={social.profile.avatar_url} alt={displayName} />
            ) : (
              <span>{displayName.slice(0, 2)}</span>
            )}
            <span className="bento-online-dot bento-online-dot--pulse" />
          </button>

          <button
            type="button"
            className="bento-capsule-icon bento-capsule-icon--btn"
            onClick={() => social.setDrawerOpen(true)}
            title="Amigos y chat"
            aria-label="Amigos y chat"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </button>

          {social.friends.length > 0 ? (
            <div className="bento-capsule-list">
              {social.friends.slice(0, 8).map((entry) => {
                const name = entry.profile.display_name || entry.profile.handle;
                const isInGame = Boolean(entry.presence?.current_game?.title);
                const isOnline = entry.presence?.status === "online";
                const hasUnread = entry.unread_count > 0;
                return (
                  <button
                    key={entry.profile.id}
                    type="button"
                    className={`bento-friend-avatar ${isInGame ? "in-game" : isOnline ? "online" : "offline"} ${hasUnread ? "has-unread" : ""}`}
                    title={
                      isInGame
                        ? `${name} — Jugando ${entry.presence?.current_game?.title}`
                        : `${name}${isOnline ? " (En línea)" : " (Desconectado)"}`
                    }
                    onMouseEnter={() => handleFriendHoverEnter(entry.profile.id)}
                    onMouseLeave={scheduleFriendHoverClose}
                    onClick={() => {
                      cancelFriendHoverClose();
                      setActiveFriendId(null);
                      social.openChatWith(entry.profile.id);
                      social.setDrawerOpen(true);
                    }}
                  >
                    {entry.profile.avatar_url ? (
                      <img src={entry.profile.avatar_url} alt={name} />
                    ) : (
                      <span>{name.slice(0, 2).toUpperCase()}</span>
                    )}
                    <span
                      className={`bento-presence-dot ${
                        hasUnread
                          ? "is-unread"
                          : isInGame
                            ? "is-ingame"
                            : isOnline
                              ? "is-online"
                              : "is-offline"
                      }`}
                    />
                    {isInGame && <span className="bento-ingame-pill">Jugando</span>}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="bento-capsule-list" title="Consolas rápidas">
              {stats.platformBreakdown.slice(0, 6).map((p) => (
                <button
                  key={p.platform}
                  type="button"
                  className={`bento-console-shortcut ${
                    subView === "library" && libraryPlatform === p.platform ? "active" : ""
                  }`}
                  title={`${p.platform} (${p.count} juegos)`}
                  onClick={() => openLibraryWithPlatform(p.platform)}
                >
                  <ConsoleIcon platform={p.platform} size={19} />
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>

      {activeFriendId && (() => {
        const entry = social.friends.find((f) => f.profile.id === activeFriendId);
        if (!entry) return null;
        return (
          <BentoFriendPopover
            entry={entry}
            localGames={games}
            fetchFriendProfile={social.fetchFriendProfile}
            onClose={() => setActiveFriendId(null)}
            onMouseEnter={cancelFriendHoverClose}
            onMouseLeave={scheduleFriendHoverClose}
            onSendMessage={(fid, body) => social.sendMessage(fid, body)}
            onOpenFullChat={(fid) => {
              social.openChatWith(fid);
              social.setDrawerOpen(true);
            }}
            onViewProfile={(fid) => {
              social.setViewingProfileId(fid);
              social.setDrawerOpen(true);
            }}
          />
        );
      })()}
    </div>
  );
}
