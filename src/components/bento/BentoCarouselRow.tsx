import { useCallback, useEffect, useRef, useState } from "react";
import type { Game, GameDetailsPayload } from "../../types";
import { fetchGameDetails } from "../../lib/tauri";
import {
  getGameFallbackImageUrl,
  resolveSharedGameVideoUrl,
  useAssetVersion,
} from "../../lib/gameAssets";
import { ChevronLeftIcon, ChevronRightIcon } from "../icons";
import {
  formatPlatformName,
  getBentoMultiplayerInfo,
  getGameImageUrl,
  getGameTitle,
  localizeGenre,
} from "./bentoUtils";

interface BentoCarouselRowProps {
  title: string;
  games: Game[];
  onSelect: (game: Game) => void;
  onPlay: (game: Game) => void;
  onToggleFavorite: (game: Game) => void;
}

const VISIBLE_COUNT = 4;

export default function BentoCarouselRow({
  title,
  games,
  onSelect,
  onPlay,
  onToggleFavorite,
}: BentoCarouselRowProps) {
  const [offset, setOffset] = useState(0);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [hoveredDetails, setHoveredDetails] = useState<Record<string, GameDetailsPayload>>({});
  const [loadingIds, setLoadingIds] = useState<Record<string, boolean>>({});
  const [videoUrls, setVideoUrls] = useState<Record<string, string | null>>({});
  const hoverTimerRef = useRef<number | null>(null);
  useAssetVersion();

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  const maxOffset = Math.max(0, games.length - VISIBLE_COUNT);
  const safeOffset = Math.min(offset, maxOffset);

  const handleCardEnter = useCallback(
    (game: Game) => {
      setHoveredId(game.id);
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }

      // Hover intent delay (150ms) so fast mouse travel or immediate clicks don't spam requests
      hoverTimerRef.current = window.setTimeout(() => {
        hoverTimerRef.current = null;
        if (!hoveredDetails[game.id] && !loadingIds[game.id]) {
          setLoadingIds((prev) => ({ ...prev, [game.id]: true }));
          fetchGameDetails(game.id)
            .then((res) => {
              setHoveredDetails((prev) => ({ ...prev, [game.id]: res }));
            })
            .catch(() => {})
            .finally(() => {
              setLoadingIds((prev) => ({ ...prev, [game.id]: false }));
            });
        }

        resolveSharedGameVideoUrl(game)
          .then((url) => {
            setVideoUrls((prev) => (prev[game.id] === url ? prev : { ...prev, [game.id]: url }));
          })
          .catch(() => {});
      }, 150);
    },
    [hoveredDetails, loadingIds]
  );

  const handleCardLeave = useCallback((gameId: string) => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoveredId((cur) => (cur === gameId ? null : cur));
  }, []);

  const translatePct = -(safeOffset * (100 / VISIBLE_COUNT));

  return (
    <section className="bento-carousel-section" aria-label={title}>
      <div className="bento-section-header">
        <h2>{title}</h2>
      </div>

      <div className="bento-carousel-wrap">
        {safeOffset > 0 && (
          <button
            type="button"
            className="bento-carousel-nav bento-carousel-nav--prev"
            onClick={() => setOffset((o) => Math.max(0, o - 1))}
            aria-label="Anterior"
          >
            <ChevronLeftIcon size={18} />
          </button>
        )}

        <div className="bento-carousel-viewport">
          <div
            className="bento-carousel-track"
            style={{
              transform: `translate3d(${translatePct}%, 0, 0)`,
              ["--bento-visible" as string]: VISIBLE_COUNT,
            }}
          >
            {games.map((game) => {
              const img = getGameImageUrl(game, false);
              const fallbackImg = getGameFallbackImageUrl(game, "cover");
              const name = getGameTitle(game);
              const det = hoveredDetails[game.id];
              const isLoading = Boolean(loadingIds[game.id]);
              const isHovered = hoveredId === game.id;
              const videoUrl = videoUrls[game.id] ?? null;
              const mpInfo = getBentoMultiplayerInfo(game);

              const previewText =
                det?.user_review ||
                det?.summary ||
                (isLoading
                  ? "Cargando reseña..."
                  : game.developer
                    ? `${game.developer} • ${formatPlatformName(game.platform)}`
                    : `Disponible en ${formatPlatformName(game.platform)}`);

              return (
                <div key={game.id} className="bento-carousel-slide">
                  <div
                    className="bento-game-card"
                    role="button"
                    tabIndex={0}
                    aria-label={`Ver detalles de ${name}`}
                    onClick={() => onSelect(game)}
                    onMouseEnter={() => handleCardEnter(game)}
                    onMouseLeave={() => handleCardLeave(game.id)}
                    onFocus={() => handleCardEnter(game)}
                    onBlur={() => handleCardLeave(game.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelect(game);
                      }
                    }}
                  >
                    <div className="bento-game-card-media">
                      {img ? (
                        <img
                          src={img}
                          alt={name}
                          loading="lazy"
                          onError={(e) => {
                            if (fallbackImg && e.currentTarget.src !== fallbackImg) {
                              e.currentTarget.src = fallbackImg;
                            }
                          }}
                        />
                      ) : (
                        <div className="bento-game-card-fallback">
                          {name.slice(0, 2).toUpperCase()}
                        </div>
                      )}

                      {/* Live muted gameplay preview when hovered & available */}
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

                      <div className="bento-game-card-scrim" />

                      {/* Favorite button top-right */}
                      <div className="bento-game-card-floating bento-game-card-floating--end">
                        <button
                          type="button"
                          className={`bento-float-btn ${game.favorite ? "is-fav" : ""}`}
                          title={game.favorite ? "Quitar favorito" : "Favorito"}
                          aria-label={game.favorite ? "Quitar favorito" : "Favorito"}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFavorite(game);
                          }}
                        >
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill={game.favorite ? "currentColor" : "none"}
                            stroke="currentColor"
                            strokeWidth="2.2"
                          >
                            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                          </svg>
                        </button>
                      </div>

                      {/* Centered Play button with radiating ripple waves */}
                      <button
                        type="button"
                        className="bento-center-play"
                        title={`Jugar ${name}`}
                        aria-label={`Jugar ${name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlay(game);
                        }}
                      >
                        <span className="bento-play-wave bento-play-wave--1" aria-hidden="true" />
                        <span className="bento-play-wave bento-play-wave--2" aria-hidden="true" />
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <path d="M8 5v14l11-7z" />
                        </svg>
                      </button>

                      <div className="bento-game-card-body">
                        <div className="bento-game-card-tags">
                          <span className="bento-game-card-tag">
                            {localizeGenre(game.genre) || formatPlatformName(game.platform)}
                            {game.release_year ? ` • ${game.release_year}` : ""}
                          </span>
                          {mpInfo.badgeLabel && (
                            <span className="bento-game-card-mp-badge" title={mpInfo.title}>
                              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                                <circle cx="9" cy="7" r="4" />
                                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                              </svg>
                              {mpInfo.badgeLabel}
                            </span>
                          )}
                          {det?.rating != null && (
                            <span className="bento-game-card-rating">
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                                <path d="M7 10v12" />
                                <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2h0a3.13 3.13 0 0 1 3 3.88Z" />
                              </svg>
                              {det.rating}%
                            </span>
                          )}
                        </div>
                        <h3 className="bento-game-card-title">{name}</h3>
                        <div className="bento-game-card-hover-review">
                          <p>{previewText}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {safeOffset < maxOffset && (
          <button
            type="button"
            className="bento-carousel-nav bento-carousel-nav--next"
            onClick={() => setOffset((o) => Math.min(maxOffset, o + 1))}
            aria-label="Siguiente"
          >
            <ChevronRightIcon size={18} />
          </button>
        )}
      </div>
    </section>
  );
}
