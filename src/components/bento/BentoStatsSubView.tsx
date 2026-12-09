import type { Game } from "../../types";
import {
  type BentoStatsSummary,
  DONUT_PALETTE,
  formatPlayTimeHours,
  getGameTitle,
} from "./bentoUtils";

interface BentoStatsSubViewProps {
  stats: BentoStatsSummary;
  unlockedAchievements: number;
  onSelectGame: (game: Game) => void;
  onFilterPlatform: (platform: string) => void;
}

export default function BentoStatsSubView({
  stats,
  unlockedAchievements,
  onSelectGame,
  onFilterPlatform,
}: BentoStatsSubViewProps) {
  const maxSecs = Math.max(1, ...stats.topGames.map((g) => g.secs));

  return (
    <div className="bento-subview">
      <div className="bento-subview-header">
        <div>
          <h1 className="bento-subview-title">Estadísticas</h1>
          <p className="bento-subview-sub">Resumen real de tu actividad en NewGame+</p>
        </div>
      </div>

      <div className="bento-stat-kpis">
        <div className="bento-kpi-card">
          <span className="bento-kpi-label">Horas totales</span>
          <strong className="bento-kpi-value">{stats.totalHoursLabel}</strong>
        </div>
        <div className="bento-kpi-card">
          <span className="bento-kpi-label">Juegos en biblioteca</span>
          <strong className="bento-kpi-value">{stats.totalGames.toLocaleString()}</strong>
        </div>
        <div className="bento-kpi-card">
          <span className="bento-kpi-label">Juegos jugados</span>
          <strong className="bento-kpi-value">{stats.playedCount.toLocaleString()}</strong>
        </div>
        <div className="bento-kpi-card">
          <span className="bento-kpi-label">Logros desbloqueados</span>
          <strong className="bento-kpi-value">{unlockedAchievements.toLocaleString()}</strong>
        </div>
      </div>

      <section className="bento-stats-panel">
        <h2 className="bento-panel-title">Más jugados</h2>
        {stats.topGames.length === 0 ? (
          <p className="bento-empty-text">Aún no hay tiempo de juego registrado.</p>
        ) : (
          <div className="bento-bars-list">
            {stats.topGames.map((item, idx) => {
              const pctWidth =
                item.secs > 0 ? Math.max(6, Math.round((item.secs / maxSecs) * 100)) : 12;
              return (
                <button
                  key={item.game.id}
                  type="button"
                  className="bento-bar-row"
                  onClick={() => onSelectGame(item.game)}
                >
                  <div className="bento-bar-top">
                    <span className="bento-bar-name">
                      {getGameTitle(item.game)}
                      <small> • {item.game.platform}</small>
                    </span>
                    <span className="bento-bar-val">
                      {formatPlayTimeHours(item.secs)} ({item.percent}%)
                    </span>
                  </div>
                  <div className="bento-bar-track">
                    <div
                      className="bento-bar-fill"
                      style={{
                        width: `${pctWidth}%`,
                        background: DONUT_PALETTE[idx % DONUT_PALETTE.length],
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="bento-stats-panel">
        <h2 className="bento-panel-title">Consolas en tu biblioteca</h2>
        <div className="bento-platforms-grid">
          {stats.platformBreakdown.slice(0, 12).map((p) => (
            <button
              key={p.platform}
              type="button"
              className="bento-platform-chip"
              onClick={() => onFilterPlatform(p.platform)}
            >
              <span className="bento-platform-chip-name">{p.platform}</span>
              <span className="bento-platform-chip-meta">
                {p.count} juegos{p.secs > 0 ? ` • ${formatPlayTimeHours(p.secs)}` : ""}
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
