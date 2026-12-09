import { useCallback, useState } from "react";
import type { Game } from "../../types";
import {
  formatPlatformName,
  formatPlayTimeHours,
  getGameImageUrl,
  getGameTitle,
  resolveGameVideoUrl,
} from "./bentoUtils";

interface BentoQuickListProps {
  games: Game[];
  onPlay: (game: Game) => void;
  onSelect: (game: Game) => void;
}

export default function BentoQuickList({ games, onPlay, onSelect }: BentoQuickListProps) {
  const featured = games[0] ?? null;
  const others = games.slice(1, 4);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [videoUrls, setVideoUrls] = useState<Record<string, string | null>>({});

  const handleEnter = useCallback(
    (game: Game) => {
      setHoveredId(game.id);
      if (videoUrls[game.id] === undefined) {
        resolveGameVideoUrl(game).then((url) => {
          setVideoUrls((prev) => ({ ...prev, [game.id]: url }));
        });
      }
    },
    [videoUrls]
  );

  const handleLeave = useCallback((id: string) => {
    setHoveredId((cur) => (cur === id ? null : cur));
  }, []);

  return (
    <section className="bento-quick-wrap" aria-label="Seguir jugando">
      <div className="bento-continue-stack">
        {featured && (
          <div
            className="bento-continue-hero"
            onClick={() => onSelect(featured)}
            onMouseEnter={() => handleEnter(featured)}
            onMouseLeave={() => handleLeave(featured.id)}
            onFocus={() => handleEnter(featured)}
            onBlur={() => handleLeave(featured.id)}
            role="button"
            tabIndex={0}
            aria-label={`Seguir jugando ${getGameTitle(featured)}`}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect(featured);
              }
            }}
          >
            {getGameImageUrl(featured, true) ? (
              <img
                src={getGameImageUrl(featured, true)!}
                alt={getGameTitle(featured)}
                className="bento-continue-hero-bg"
                loading="lazy"
              />
            ) : (
              <div className="bento-continue-hero-bg bento-hero-bg--fallback" />
            )}

            {hoveredId === featured.id && videoUrls[featured.id] && (
              <video
                className="bento-card-video"
                src={videoUrls[featured.id]!}
                autoPlay
                muted
                loop
                playsInline
              />
            )}

            <div className="bento-continue-hero-scrim" />

            <span className="bento-continue-eyebrow">Seguir jugando</span>

            <div className="bento-continue-hero-content">
              <div className="bento-continue-hero-info">
                <h3 className="bento-continue-hero-title">{getGameTitle(featured)}</h3>
                <span className="bento-continue-hero-pill">
                  {formatPlatformName(featured.platform)}
                  {featured.play_time_secs
                    ? ` • ${formatPlayTimeHours(featured.play_time_secs)}`
                    : ""}
                </span>
              </div>

              <button
                type="button"
                className="bento-btn-primary bento-continue-resume"
                onClick={(e) => {
                  e.stopPropagation();
                  onPlay(featured);
                }}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M8 5v14l11-7z" />
                </svg>
                Reanudar
              </button>
            </div>
          </div>
        )}

        {others.length > 0 && (
          <div className="bento-continue-row">
            {others.map((game) => {
              const thumb = getGameImageUrl(game, false);
              const title = getGameTitle(game);
              const vid = videoUrls[game.id] ?? null;
              return (
                <div
                  key={game.id}
                  className="bento-continue-mini"
                  role="button"
                  tabIndex={0}
                  aria-label={`Abrir ${title}`}
                  onClick={() => onSelect(game)}
                  onMouseEnter={() => handleEnter(game)}
                  onMouseLeave={() => handleLeave(game.id)}
                  onFocus={() => handleEnter(game)}
                  onBlur={() => handleLeave(game.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelect(game);
                    }
                  }}
                >
                  {thumb ? (
                    <img src={thumb} alt={title} className="bento-continue-mini-bg" loading="lazy" />
                  ) : (
                    <div className="bento-continue-mini-bg bento-game-card-fallback">
                      {title.slice(0, 2).toUpperCase()}
                    </div>
                  )}

                  {hoveredId === game.id && vid && (
                    <video
                      className="bento-card-video"
                      src={vid}
                      autoPlay
                      muted
                      loop
                      playsInline
                    />
                  )}

                  <div className="bento-continue-mini-scrim" />

                  <button
                    type="button"
                    className="bento-center-play bento-center-play--sm"
                    title={`Jugar ${title}`}
                    aria-label={`Jugar ${title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlay(game);
                    }}
                  >
                    <span className="bento-play-wave bento-play-wave--1" aria-hidden="true" />
                    <span className="bento-play-wave bento-play-wave--2" aria-hidden="true" />
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </button>

                  <div className="bento-continue-mini-foot">
                    <span className="bento-continue-mini-title" title={title}>
                      {title}
                    </span>
                    <span className="bento-continue-mini-sub">
                      {formatPlatformName(game.platform)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
