import { useMemo, useState } from "react";
import type { Game } from "../../types";
import { getGameFallbackImageUrl, useAssetVersion } from "../../lib/gameAssets";
import { formatPlayTimeHours, getGameImageUrl, getGameTitle } from "./bentoUtils";

export type BentoLibraryFilter = "all" | "favorites" | "played";
type BentoLibrarySort = "recent" | "playtime" | "name";

interface BentoLibrarySubViewProps {
  games: Game[];
  initialFilter?: BentoLibraryFilter;
  initialPlatform?: string;
  onSelect: (game: Game) => void;
  onPlay: (game: Game) => void;
  onToggleFavorite: (game: Game) => void;
}

const PAGE_STEP = 40;

export default function BentoLibrarySubView({
  games,
  initialFilter = "all",
  initialPlatform = "all",
  onSelect,
  onPlay,
  onToggleFavorite,
}: BentoLibrarySubViewProps) {
  const [filter, setFilter] = useState<BentoLibraryFilter>(initialFilter);
  const [platform, setPlatform] = useState<string>(initialPlatform);
  const [sort, setSort] = useState<BentoLibrarySort>("recent");
  const [limit, setLimit] = useState(PAGE_STEP);
  useAssetVersion();

  const platforms = useMemo(() => {
    const counts = new Map<string, number>();
    for (const g of games) {
      counts.set(g.platform, (counts.get(g.platform) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));
  }, [games]);

  const filtered = useMemo(() => {
    let list = games;
    if (filter === "favorites") list = list.filter((g) => g.favorite);
    else if (filter === "played") list = list.filter((g) => (g.play_time_secs ?? 0) > 0 || Boolean(g.last_played));

    if (platform !== "all") {
      list = list.filter((g) => g.platform === platform);
    }

    const sorted = [...list];
    if (sort === "playtime") {
      sorted.sort((a, b) => (b.play_time_secs ?? 0) - (a.play_time_secs ?? 0));
    } else if (sort === "name") {
      sorted.sort((a, b) => getGameTitle(a).localeCompare(getGameTitle(b)));
    } else {
      sorted.sort((a, b) => {
        const aTime = a.last_played ? Date.parse(a.last_played) || 0 : 0;
        const bTime = b.last_played ? Date.parse(b.last_played) || 0 : 0;
        if (bTime !== aTime) return bTime - aTime;
        return (b.play_time_secs ?? 0) - (a.play_time_secs ?? 0);
      });
    }
    return sorted;
  }, [games, filter, platform, sort]);

  const visible = filtered.slice(0, limit);

  return (
    <div className="bento-subview">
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
              setLimit(PAGE_STEP);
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
            value={sort}
            onChange={(e) => setSort(e.target.value as BentoLibrarySort)}
            aria-label="Ordenar por"
          >
            <option value="recent">Jugados recientemente</option>
            <option value="playtime">Más jugados</option>
            <option value="name">Alfabético (A–Z)</option>
          </select>
        </div>
      </div>

      <div className="bento-filter-tabs" role="tablist">
        {(
          [
            { id: "all", label: "Todos" },
            { id: "played", label: "Jugados" },
            { id: "favorites", label: "Favoritos" },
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
              setLimit(PAGE_STEP);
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
              return (
                <div
                  key={game.id}
                  className="bento-lib-card"
                  role="button"
                  tabIndex={0}
                  aria-label={`Abrir ${title}`}
                  onClick={() => onSelect(game)}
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

          {visible.length < filtered.length && (
            <div className="bento-load-more-wrap">
              <button
                type="button"
                className="bento-btn-glass"
                onClick={() => setLimit((l) => l + PAGE_STEP)}
              >
                Cargar más ({filtered.length - visible.length} restantes)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
