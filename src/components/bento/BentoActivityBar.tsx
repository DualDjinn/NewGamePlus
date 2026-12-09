import type { Game } from "../../types";
import { formatPlayTimeHours, getGameImageUrl, getGameTitle } from "./bentoUtils";

interface BentoActivityBarProps {
  game: Game | null;
  activeTitle?: string | null;
  onPlay: (game: Game) => void;
  onSelect: (game: Game) => void;
  onSeeMore: () => void;
}

export default function BentoActivityBar({
  game,
  activeTitle,
  onPlay,
  onSelect,
  onSeeMore,
}: BentoActivityBarProps) {
  return (
    <section className="bento-activity-section" aria-label="Última sesión">
      <div className="bento-section-header">
        <h2>{activeTitle ? "Jugando ahora" : "Última sesión"}</h2>
        <button type="button" className="bento-see-more" onClick={onSeeMore}>
          Ver biblioteca
        </button>
      </div>

      {game ? (
        <div
          className="bento-activity-card"
          onClick={() => onSelect(game)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onSelect(game);
            }
          }}
        >
          <div className="bento-activity-thumb">
            {getGameImageUrl(game, false) ? (
              <img src={getGameImageUrl(game, false)!} alt={getGameTitle(game)} loading="lazy" />
            ) : (
              <span className="bento-thumb-letter">
                {getGameTitle(game).slice(0, 2).toUpperCase()}
              </span>
            )}
          </div>

          <div className="bento-activity-info">
            <span className="bento-activity-title">{getGameTitle(game)}</span>
            <span className="bento-activity-badge">
              {game.genre || game.platform}
            </span>
          </div>

          <div className="bento-activity-meta">
            <strong>{formatPlayTimeHours(game.play_time_secs)}</strong>
            <span>{game.platform}</span>
          </div>

          <button
            type="button"
            className="bento-activity-play"
            onClick={(e) => {
              e.stopPropagation();
              onPlay(game);
            }}
            title={`Reanudar ${getGameTitle(game)}`}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M8 5v14l11-7z" />
            </svg>
            Reanudar
          </button>
        </div>
      ) : (
        <div className="bento-activity-card bento-activity-card--empty">
          <span>Todavía no registraste sesiones recientes. Elegí un juego para empezar.</span>
        </div>
      )}
    </section>
  );
}
