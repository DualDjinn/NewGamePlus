import { useEffect, useMemo, useState } from "react";
import type { Game, GameDetailsPayload } from "../../types";
import { fetchGameDetails, getCoverUrl } from "../../lib/tauri";
import { getFranchiseGames } from "../../lib/franchises";
import { ConsoleIcon } from "../ConsoleIcon";
import { HeartIcon } from "../icons";
import {
  formatPlatformName,
  formatPlayTimeHours,
  getGameImageUrl,
  getGameTitle,
  localizeGenre,
} from "./bentoUtils";

interface BentoHeroCardProps {
  games: Game[];
  allGames: Game[];
  onPlay: (game: Game) => void;
  onSelect: (game: Game) => void;
  onToggleFavorite: (game: Game) => void;
}

const SLIDE_DURATION_MS = 8000;

export default function BentoHeroCard({
  games,
  allGames,
  onPlay,
  onSelect,
  onToggleFavorite,
}: BentoHeroCardProps) {
  const slides = games.slice(0, 7);
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [detailsMap, setDetailsMap] = useState<Record<string, GameDetailsPayload>>({});

  const safeIdx = slides.length > 0 ? idx % slides.length : 0;
  const active = slides[safeIdx];

  useEffect(() => {
    if (!active || detailsMap[active.id]) return;
    let cancelled = false;
    fetchGameDetails(active.id)
      .then((res) => {
        if (!cancelled) {
          setDetailsMap((prev) => ({ ...prev, [active.id]: res }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [active, detailsMap]);

  useEffect(() => {
    if (slides.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      setIdx((prev) => (prev + 1) % slides.length);
    }, SLIDE_DURATION_MS);
    return () => window.clearInterval(timer);
  }, [slides.length, paused]);

  const franchiseData = useMemo(() => {
    if (!active || allGames.length === 0) return null;
    return getFranchiseGames(active, allGames, 3);
  }, [active, allGames]);

  if (!active) return null;

  const bgUrl = getGameImageUrl(active, true);
  const logoUrl = active.logo_path ? getCoverUrl(active.logo_path) : null;
  const title = getGameTitle(active);
  const details = detailsMap[active.id];

  return (
    <section
      className={`bento-hero-card ${paused ? "is-paused" : ""}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      aria-label="Juego destacado"
    >
      {bgUrl ? (
        <img src={bgUrl} alt={title} className="bento-hero-bg" />
      ) : (
        <div className="bento-hero-bg bento-hero-bg--fallback" />
      )}
      <div className="bento-hero-scrim" />

      <div className="bento-hero-layout">
        <div className="bento-hero-upper">
          <div className="bento-hero-badges">
            <span className="bento-pill bento-pill--platform">
              <ConsoleIcon platform={active.platform} size={13} />
              {formatPlatformName(active.platform)}
            </span>
            {localizeGenre(active.genre) && (
              <span className="bento-pill bento-pill--subtle">{localizeGenre(active.genre)}</span>
            )}
            {active.release_year && (
              <span className="bento-pill bento-pill--subtle">{active.release_year}</span>
            )}
            {active.favorite && (
              <span className="bento-pill bento-pill--fav">
                <HeartIcon size={12} filled /> Favorito
              </span>
            )}
            {active.play_time_secs ? (
              <span className="bento-pill bento-pill--subtle">
                {formatPlayTimeHours(active.play_time_secs)}
              </span>
            ) : null}
          </div>

          <div className="bento-hero-identity">
            {logoUrl ? (
              <img src={logoUrl} alt={title} className="bento-hero-inline-logo" />
            ) : (
              <h1 className="bento-hero-title">{title}</h1>
            )}
          </div>

          <div className="bento-hero-actions">
            <button
              type="button"
              className="bento-btn-primary"
              onClick={() => onPlay(active)}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
              Jugar Ahora
            </button>

            <button
              type="button"
              className="bento-btn-glass"
              onClick={() => onSelect(active)}
            >
              Ver Detalles
            </button>

            {details?.rating != null && (
              <button
                type="button"
                className="bento-btn-glass bento-btn-rating"
                onClick={() => onSelect(active)}
                title={details.review_summary || "Valoración"}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                  <path d="M7 10v12" />
                  <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2h0a3.13 3.13 0 0 1 3 3.88Z" />
                </svg>
                {details.rating}%
              </button>
            )}

            <button
              type="button"
              className={`bento-btn-icon ${active.favorite ? "is-fav" : ""}`}
              onClick={() => onToggleFavorite(active)}
              title={active.favorite ? "Quitar de favoritos" : "Añadir a favoritos"}
              aria-label={active.favorite ? "Quitar de favoritos" : "Añadir a favoritos"}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill={active.favorite ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
              </svg>
            </button>
          </div>
        </div>

        {/* Immersive-style Franchise / Similar Games Strip */}
        {franchiseData && franchiseData.games.length > 0 && (
          <div className="bento-hero-franchise">
            <div className="bento-hero-franchise-head">
              <span className="bento-hero-franchise-label">{franchiseData.label}</span>
              <strong className="bento-hero-franchise-name">{franchiseData.title}</strong>
            </div>
            <div className="bento-hero-franchise-row">
              {franchiseData.games.map((fg) => {
                const fImg = getGameImageUrl(fg, true);
                const fTitle = getGameTitle(fg);
                return (
                  <button
                    key={fg.id}
                    type="button"
                    className="bento-franchise-mini"
                    onClick={() => onSelect(fg)}
                    title={fTitle}
                  >
                    {fImg ? (
                      <img src={fImg} alt={fTitle} className="bento-franchise-mini-bg" loading="lazy" />
                    ) : (
                      <div className="bento-franchise-mini-bg bento-hero-bg--fallback" />
                    )}
                    <div className="bento-franchise-mini-scrim" />
                    <div className="bento-franchise-mini-info">
                      <span className="bento-franchise-mini-title">{fTitle}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Immersive-style Indicator Capsule with Filling Progress Bar */}
      {slides.length > 1 && (
        <div className="bento-hero-capsule" role="tablist" aria-label="Carrusel de destacados">
          {slides.map((s, i) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={i === safeIdx}
              aria-label={getGameTitle(s)}
              className={`bento-hero-pill ${i === safeIdx ? "active" : ""}`}
              onClick={() => setIdx(i)}
            >
              {i === safeIdx && (
                <span key={`${safeIdx}-${slides.length}`} className="bento-hero-pill-fill" />
              )}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
