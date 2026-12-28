import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Game } from "../../types";
import {
  getGameFallbackImageUrl,
  resolveSharedGameVideoUrl,
  useAssetVersion,
} from "../../lib/gameAssets";
import { getLocalizedGenreName, normalizeGenre } from "../../lib/genreLocalization";
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon } from "../icons";
import {
  formatPlayTimeHours,
  getBentoMultiplayerInfo,
  getGameImageUrl,
  getGameTitle,
  parseDateLikeMs,
} from "./bentoUtils";

export type BentoLibraryFilter = "all" | "favorites" | "played" | "multiplayer";
export type BentoLibrarySort = "recent" | "playtime" | "name";

interface BentoLibrarySubViewProps {
  games: Game[];
  initialFilter?: BentoLibraryFilter;
  initialPlatform?: string;
  initialGenre?: string;
  searchQuery?: string;
  onSelect: (game: Game) => void;
  onPlay: (game: Game) => void;
  onToggleFavorite: (game: Game) => void;
}

export const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;
export type PageSizeOption = (typeof PAGE_SIZE_OPTIONS)[number];
const PAGE_SIZE_STORAGE_KEY = "ngp_bento_page_size";
const SHOW_ALL_STORAGE_KEY = "ngp_library_show_all";

function loadSavedPageSize(): PageSizeOption {
  try {
    const raw = Number(localStorage.getItem(PAGE_SIZE_STORAGE_KEY));
    if (raw === 25 || raw === 50 || raw === 100) return raw;
  } catch {
    // ignore storage errors
  }
  return 50;
}

function loadSavedShowAll(): boolean {
  try {
    return localStorage.getItem(SHOW_ALL_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function buildPaginationItems(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const items: Array<number | "ellipsis"> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) items.push("ellipsis");
  for (let p = start; p <= end; p += 1) items.push(p);
  if (end < total - 1) items.push("ellipsis");
  items.push(total);
  return items;
}

export interface LibraryQueryParams {
  filter: BentoLibraryFilter;
  platform: string;
  genre: string;
  sort: BentoLibrarySort;
  searchQuery?: string;
}

export function filterAndSortLibraryGames(games: Game[], params: LibraryQueryParams): Game[] {
  const { filter, platform, genre, sort, searchQuery } = params;
  let list = games;

  if (filter === "favorites") list = list.filter((g) => g.favorite);
  else if (filter === "played") {
    list = list.filter((g) => (g.play_time_secs ?? 0) > 0 || Boolean(g.last_played));
  } else if (filter === "multiplayer") {
    list = list.filter((g) => getBentoMultiplayerInfo(g).confirmedMultiplayer);
  }

  if (platform !== "all") {
    list = list.filter((g) => g.platform === platform);
  }

  if (genre !== "all") {
    const targetGenre = normalizeGenre(genre).toLowerCase();
    list = list.filter(
      (g) => Boolean(g.genre) && normalizeGenre(g.genre).toLowerCase() === targetGenre
    );
  }

  const q = (searchQuery ?? "").trim().toLowerCase();
  if (q) {
    list = list.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        Boolean(g.display_name && g.display_name.toLowerCase().includes(q)) ||
        g.platform.toLowerCase().includes(q)
    );
  }

  const sorted = [...list];
  if (sort === "playtime") {
    sorted.sort((a, b) => (b.play_time_secs ?? 0) - (a.play_time_secs ?? 0));
  } else if (sort === "name") {
    sorted.sort((a, b) => getGameTitle(a).localeCompare(getGameTitle(b)));
  } else {
    sorted.sort((a, b) => {
      const aTime = parseDateLikeMs(a.last_played) ?? 0;
      const bTime = parseDateLikeMs(b.last_played) ?? 0;
      if (bTime !== aTime) return bTime - aTime;
      return (b.play_time_secs ?? 0) - (a.play_time_secs ?? 0);
    });
  }
  return sorted;
}

export function paginateLibraryGames(
  filtered: Game[],
  page: number,
  pageSize: PageSizeOption,
  showAll: boolean
) {
  if (showAll) {
    return {
      totalPages: 1,
      safePage: 1,
      startIdx: 0,
      visible: filtered,
    };
  }
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = (safePage - 1) * pageSize;
  return {
    totalPages,
    safePage,
    startIdx,
    visible: filtered.slice(startIdx, startIdx + pageSize),
  };
}

export default function BentoLibrarySubView({
  games,
  initialFilter = "all",
  initialPlatform = "all",
  initialGenre = "all",
  searchQuery = "",
  onSelect,
  onPlay,
  onToggleFavorite,
}: BentoLibrarySubViewProps) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<BentoLibraryFilter>(initialFilter);
  const [platform, setPlatform] = useState<string>(initialPlatform);
  const [genre, setGenre] = useState<string>(initialGenre);
  const [sort, setSort] = useState<BentoLibrarySort>("recent");
  const [pageSize, setPageSize] = useState<PageSizeOption>(loadSavedPageSize);
  const [showAll, setShowAll] = useState<boolean>(loadSavedShowAll);
  const [page, setPage] = useState(1);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [videoUrls, setVideoUrls] = useState<Record<string, string | null>>({});
  const hoverTimerRef = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useAssetVersion();

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  const handleCardEnter = useCallback((game: Game, immediate = false) => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    const activate = () => {
      setHoveredId(game.id);
      resolveSharedGameVideoUrl(game)
        .then((url) => {
          setVideoUrls((prev) => (prev[game.id] === url ? prev : { ...prev, [game.id]: url }));
        })
        .catch(() => {});
    };
    if (immediate) {
      activate();
    } else {
      hoverTimerRef.current = window.setTimeout(() => {
        hoverTimerRef.current = null;
        activate();
      }, 120);
    }
  }, []);

  const handleCardLeave = useCallback((gameId: string) => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoveredId((cur) => (cur === gameId ? null : cur));
  }, []);

  useEffect(() => {
    setPage(1);
  }, [searchQuery]);

  const scrollToTop = () => {
    const scroller = rootRef.current?.closest(".bento-scroll-body, .bento-library-standalone");
    if (scroller) {
      scroller.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handlePageSizeChange = (nextSize: PageSizeOption) => {
    setPageSize(nextSize);
    setShowAll(false);
    setPage(1);
    try {
      localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(nextSize));
      localStorage.setItem(SHOW_ALL_STORAGE_KEY, "false");
    } catch {
      // ignore storage errors
    }
    scrollToTop();
  };

  const handleToggleShowAll = () => {
    setShowAll((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SHOW_ALL_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
    setPage(1);
    scrollToTop();
  };

  const platforms = useMemo(() => {
    const counts = new Map<string, number>();
    for (const g of games) {
      counts.set(g.platform, (counts.get(g.platform) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));
  }, [games]);

  // Genres dynamically scoped to current status tab + platform + search
  const genres = useMemo(() => {
    const base = filterAndSortLibraryGames(games, {
      filter,
      platform,
      genre: "all",
      sort: "name",
      searchQuery,
    });
    const byKey = new Map<string, { canonical: string; count: number }>();
    for (const g of base) {
      if (!g.genre || !g.genre.trim()) continue;
      const canonical = normalizeGenre(g.genre);
      if (!canonical) continue;
      const key = canonical.toLowerCase();
      const existing = byKey.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        byKey.set(key, { canonical, count: 1 });
      }
    }
    if (genre !== "all" && !byKey.has(genre.toLowerCase())) {
      byKey.set(genre.toLowerCase(), { canonical: genre, count: 0 });
    }
    return Array.from(byKey.values())
      .map(({ canonical, count }) => ({
        canonical,
        label: getLocalizedGenreName(canonical, t),
        count,
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [games, filter, platform, searchQuery, genre, t]);

  const filtered = useMemo(
    () =>
      filterAndSortLibraryGames(games, {
        filter,
        platform,
        genre,
        sort,
        searchQuery,
      }),
    [games, filter, platform, genre, sort, searchQuery]
  );

  const { totalPages, safePage, startIdx, visible } = useMemo(
    () => paginateLibraryGames(filtered, page, pageSize, showAll),
    [filtered, page, pageSize, showAll]
  );

  const pageItems = useMemo(
    () => buildPaginationItems(safePage, totalPages),
    [safePage, totalPages]
  );

  const goToPage = (nextPage: number) => {
    const clamped = Math.min(Math.max(1, nextPage), totalPages);
    setPage(clamped);
    scrollToTop();
  };

  const hasActiveFilters =
    platform !== "all" || genre !== "all" || filter !== initialFilter;

  const handleResetFilters = () => {
    setPlatform("all");
    setGenre("all");
    setFilter(initialFilter);
    setPage(1);
    scrollToTop();
  };

  return (
    <div ref={rootRef} className="bento-subview">
      <div className="bento-subview-header">
        <div>
          <h1 className="bento-subview-title">
            {filter === "favorites" ? "Favoritos" : "Biblioteca"}
          </h1>
          <p className="bento-subview-sub">
            {filtered.length.toLocaleString()} juegos disponibles
          </p>
        </div>

        <div className="bento-lib-controls">
          <select
            className="bento-select"
            value={platform}
            onChange={(e) => {
              setPlatform(e.target.value);
              setPage(1);
            }}
            aria-label="Filtrar por consola"
          >
            <option value="all">Todas las consolas ({games.length})</option>
            {platforms.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name} ({p.count})
              </option>
            ))}
          </select>

          <select
            className="bento-select"
            value={genre}
            disabled={genres.length === 0}
            onChange={(e) => {
              setGenre(e.target.value);
              setPage(1);
            }}
            aria-label="Filtrar por género"
          >
            <option value="all">Todos los géneros</option>
            {genres.map((g) => (
              <option key={g.canonical} value={g.canonical}>
                {g.label} ({g.count})
              </option>
            ))}
          </select>

          <select
            className="bento-select"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as BentoLibrarySort);
              setPage(1);
            }}
            aria-label="Ordenar por"
          >
            <option value="recent">Jugados recientemente</option>
            <option value="playtime">Más jugados</option>
            <option value="name">Alfabético (A–Z)</option>
          </select>

          <button
            type="button"
            className="bento-lib-clear-btn"
            disabled={!hasActiveFilters}
            onClick={handleResetFilters}
            title="Limpiar filtros"
          >
            <CloseIcon size={13} />
            <span>Limpiar</span>
          </button>
        </div>
      </div>

      <div className="bento-filter-tabs" role="tablist">
        {(
          [
            { id: "all", label: "Todos" },
            { id: "played", label: "Jugados" },
            { id: "favorites", label: "Favoritos" },
            { id: "multiplayer", label: "Multijugador" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={filter === tab.id}
            className={`bento-filter-tab ${filter === tab.id ? "active" : ""}`}
            onClick={() => {
              setFilter(tab.id);
              setPage(1);
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="bento-empty-box">
          No hay juegos que coincidan con este filtro.
        </div>
      ) : (
        <>
          <div className="bento-library-grid">
            {visible.map((game) => {
              const img = getGameImageUrl(game, false);
              const fallbackImg = getGameFallbackImageUrl(game, "cover");
              const title = getGameTitle(game);
              const mpInfo = getBentoMultiplayerInfo(game);
              const isHovered = hoveredId === game.id;
              const videoUrl = videoUrls[game.id] ?? null;
              return (
                <div
                  key={game.id}
                  className="bento-lib-card"
                  role="button"
                  tabIndex={0}
                  aria-label={`Abrir ${title}`}
                  onClick={() => onSelect(game)}
                  onMouseEnter={() => handleCardEnter(game)}
                  onMouseLeave={() => handleCardLeave(game.id)}
                  onFocus={() => handleCardEnter(game, true)}
                  onBlur={() => handleCardLeave(game.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelect(game);
                    }
                  }}
                >
                  <div className="bento-lib-card-media">
                    {img ? (
                      <img
                        src={img}
                        alt={title}
                        loading="lazy"
                        onError={(e) => {
                          if (fallbackImg && e.currentTarget.src !== fallbackImg) {
                            e.currentTarget.src = fallbackImg;
                          }
                        }}
                      />
                    ) : (
                      <div className="bento-game-card-fallback">
                        {title.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    {isHovered && videoUrl && (
                      <video
                        className="bento-card-video"
                        src={videoUrl}
                        autoPlay
                        muted
                        loop
                        playsInline
                      />
                    )}
                    {mpInfo.badgeLabel && (
                      <span className="bento-lib-mp-badge" title={mpInfo.title}>
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                          <circle cx="9" cy="7" r="4" />
                          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                        </svg>
                        {mpInfo.badgeLabel}
                      </span>
                    )}
                    <button
                      type="button"
                      className={`bento-lib-fav ${game.favorite ? "is-fav" : ""}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(game);
                      }}
                      aria-label={game.favorite ? "Quitar favorito" : "Añadir favorito"}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill={game.favorite ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.2">
                        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                      </svg>
                    </button>
                  </div>

                  <div className="bento-lib-card-info">
                    <h3 className="bento-lib-card-title" title={title}>
                      {title}
                    </h3>
                    <span className="bento-lib-card-meta">
                      {game.platform}
                      {game.play_time_secs ? ` • ${formatPlayTimeHours(game.play_time_secs)}` : ""}
                    </span>
                    <button
                      type="button"
                      className="bento-lib-play-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPlay(game);
                      }}
                    >
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M8 5v14l11-7z" />
                      </svg>
                      Jugar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {filtered.length > PAGE_SIZE_OPTIONS[0] && (
            <nav className="bento-pagination" aria-label="Paginación de biblioteca">
              <div className="bento-pagination-left">
                <span className="bento-pagination-meta">
                  {showAll
                    ? `Mostrando todos (${filtered.length.toLocaleString()})`
                    : `${startIdx + 1}–${Math.min(startIdx + pageSize, filtered.length)} de ${filtered.length.toLocaleString()}`}
                </span>

                <div className="bento-page-size" role="group" aria-label="Elementos por página">
                  <span className="bento-page-size-label">Por página</span>
                  {PAGE_SIZE_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className={`bento-page-size-btn ${!showAll && pageSize === opt ? "active" : ""}`}
                      onClick={() => handlePageSizeChange(opt)}
                      aria-pressed={!showAll && pageSize === opt}
                    >
                      {opt}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={showAll}
                  className={`bento-show-all-toggle ${showAll ? "is-on" : ""}`}
                  onClick={handleToggleShowAll}
                >
                  <span className="bento-show-all-track" aria-hidden="true">
                    <span className="bento-show-all-thumb" />
                  </span>
                  <span className="bento-show-all-label">Mostrar todos</span>
                </button>
              </div>

              {!showAll && totalPages > 1 && (
                <div className="bento-pagination-controls">
                  <button
                    type="button"
                    className="bento-page-btn bento-page-btn--nav"
                    onClick={() => goToPage(safePage - 1)}
                    disabled={safePage <= 1}
                    aria-label="Página anterior"
                  >
                    <ChevronLeftIcon size={15} />
                  </button>

                  {pageItems.map((item, idx) =>
                    item === "ellipsis" ? (
                      <span key={`e-${idx}`} className="bento-page-ellipsis" aria-hidden="true">
                        …
                      </span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        className={`bento-page-btn ${item === safePage ? "active" : ""}`}
                        onClick={() => goToPage(item)}
                        aria-current={item === safePage ? "page" : undefined}
                      >
                        {item}
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    className="bento-page-btn bento-page-btn--nav"
                    onClick={() => goToPage(safePage + 1)}
                    disabled={safePage >= totalPages}
                    aria-label="Página siguiente"
                  >
                    <ChevronRightIcon size={15} />
                  </button>
                </div>
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
