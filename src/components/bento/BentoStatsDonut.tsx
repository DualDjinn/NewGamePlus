import { useEffect, useMemo, useState } from "react";
import type { Game, GameAchievementProgress, PlaySession } from "../../types";
import { getCachedAchievementsSummary, getPlaySessions } from "../../lib/tauri";
import { ChevronRightIcon } from "../icons";
import {
  type ActivityCell,
  type BentoStatsSummary,
  buildActivityGrid,
  buildLastMonthActivity,
  computeActivityTotalSecs,
  computeStreak,
  extractRecentAchievements,
  formatPlatformName,
  formatPlayTimeHours,
  formatRelativeDay,
  getGameImageUrl,
  getGameTitle,
} from "./bentoUtils";

interface BentoStatsDonutProps {
  stats: BentoStatsSummary;
  games: Game[];
  unlockedAchievements: number;
  onOpenStats: () => void;
  onSelectGame: (game: Game) => void;
  onFilterPlatform: (platform: string) => void;
}

const TOP5_OPACITIES = [1, 0.82, 0.66, 0.52, 0.4];
const SHORT_MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function formatCellTooltip(cell: ActivityCell): string {
  const day = cell.date.getDate();
  const mon = SHORT_MONTHS[cell.date.getMonth()] ?? "";
  if (cell.future) return `${day} ${mon}`;
  if (cell.secs > 0) return `${day} ${mon} · ${formatPlayTimeHours(cell.secs)}`;
  if (cell.approx) return `${day} ${mon} · Actividad aproximada`;
  return `${day} ${mon} · Sin actividad`;
}

function formatShortDate(d: Date): string {
  return `${d.getDate()} ${SHORT_MONTHS[d.getMonth()] ?? ""}`;
}

export default function BentoStatsDonut({
  stats,
  games,
  unlockedAchievements,
  onOpenStats,
  onSelectGame,
  onFilterPlatform,
}: BentoStatsDonutProps) {
  const [sessions, setSessions] = useState<PlaySession[]>([]);
  const [achProgress, setAchProgress] = useState<GameAchievementProgress[]>([]);

  useEffect(() => {
    let active = true;
    const load = () => {
      getPlaySessions(84)
        .then((res) => {
          if (active) setSessions(res);
        })
        .catch(() => {});
      getCachedAchievementsSummary()
        .then((res) => {
          if (active) setAchProgress(res);
        })
        .catch(() => {});
    };
    load();

    let unlisten: (() => void) | null = null;
    import("@tauri-apps/api/event")
      .then(({ listen }) => listen("retroarch-exited", () => load()))
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      })
      .catch(() => {});

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  const top5Games = stats.topGames.slice(0, 5);
  const maxGameSecs = Math.max(1, ...top5Games.map((g) => g.secs));

  const top5Platforms = stats.platformBreakdown.slice(0, 5);
  const maxPlatformWeight = Math.max(
    1,
    ...top5Platforms.map((p) => (p.secs > 0 ? p.secs : p.count))
  );

  const top5Genres = stats.genreBreakdown.slice(0, 5);
  const maxGenreWeight = Math.max(
    1,
    ...top5Genres.map((g) => (g.secs > 0 ? g.secs : g.count))
  );

  // Full 12-week grid keeps long streaks accurate; displayed strip shows only the last month (30 days)
  const streakGrid = useMemo(() => buildActivityGrid(sessions, games, 12), [sessions, games]);
  const streak = useMemo(() => computeStreak(streakGrid), [streakGrid]);

  const monthCells = useMemo(() => buildLastMonthActivity(sessions, games, 30), [sessions, games]);
  const monthSecs = useMemo(() => computeActivityTotalSecs(monthCells), [monthCells]);
  const hasApproxOnly = useMemo(
    () => sessions.length === 0 && monthCells.some((c) => c.approx),
    [sessions.length, monthCells]
  );

  const recentAchievements = useMemo(
    () => extractRecentAchievements(achProgress, 3),
    [achProgress]
  );

  const totalAchievementsCount = useMemo(() => {
    if (unlockedAchievements > 0) return unlockedAchievements;
    return achProgress.reduce((acc, item) => acc + Math.max(0, item.unlocked || 0), 0);
  }, [unlockedAchievements, achProgress]);

  // Compact single-accent progress ring (% of library played)
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const playedPct =
    stats.totalGames > 0 ? Math.min(100, Math.round((stats.playedCount / stats.totalGames) * 100)) : 0;
  const visualRatio =
    stats.playedCount > 0 ? Math.max(0.08, Math.min(1, stats.playedCount / Math.max(1, stats.totalGames))) : 0;
  const ringDash = visualRatio * circumference;

  const firstMonthDate = monthCells[0]?.date;
  const midMonthDate = monthCells[Math.floor(monthCells.length / 2)]?.date;

  return (
    <section className="bento-stats-wrap" aria-label="Tus estadísticas">
      <div className="bento-section-header">
        <h2>Tus Estadísticas</h2>
        <button
          type="button"
          className="bento-see-more"
          onClick={onOpenStats}
          aria-label="Ver todas las estadísticas"
        >
          Ver todo <ChevronRightIcon size={13} />
        </button>
      </div>

      <div className="bento-stats-card bento-stats-v2">
        {/* Band 1: Compact Hero Strip (Total Hours + Streak + Achievements Count) */}
        <div className="bento-stats-hero-strip">
          <div className="bento-stats-hero-main">
            <div
              className="bento-stats-mini-ring"
              title={`${stats.playedCount} de ${stats.totalGames.toLocaleString()} juegos probados (${playedPct}%)`}
            >
              <svg viewBox="0 0 64 64" aria-hidden="true">
                <circle
                  cx="32"
                  cy="32"
                  r={radius}
                  fill="none"
                  className="bento-donut-track"
                  strokeWidth="6"
                />
                <circle
                  cx="32"
                  cy="32"
                  r={radius}
                  fill="none"
                  className="bento-stats-mini-ring-arc"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={`${ringDash} ${circumference}`}
                  transform="rotate(-90 32 32)"
                />
              </svg>
              <span className="bento-stats-mini-ring-pct">{playedPct}%</span>
            </div>

            <div className="bento-stats-hero-hours">
              <strong>{stats.totalHoursLabel}</strong>
              <span>horas totales</span>
            </div>
          </div>

          <div className="bento-stats-inline-kpis">
            <div className="bento-inline-kpi bento-inline-kpi--streak">
              <strong>
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  className="bento-streak-icon"
                  aria-hidden="true"
                >
                  <path d="M12 2c.7 3.2-1.2 5.4-2.8 7.1-1.3 1.4-2.2 2.9-2.2 4.9a5 5 0 0 0 10 0c0-3.1-1.9-5.8-5-12zm0 16a2.5 2.5 0 0 1-2.5-2.5c0-1.2.8-2.2 2-3.4.8 1.5 2.5 2.4 2.5 3.9A2.5 2.5 0 0 1 12 18z" />
                </svg>
                {streak} {streak === 1 ? "día" : "días"}
              </strong>
              <span>racha</span>
            </div>

            <div className="bento-inline-kpi bento-inline-kpi--amber">
              <strong>
                {totalAchievementsCount}
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  aria-hidden="true"
                >
                  <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
                  <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
                  <path d="M4 22h16" />
                  <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
                  <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
                  <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
                </svg>
              </strong>
              <span>logros</span>
            </div>
          </div>
        </div>

        {/* Band 2: Last Month (30-Day) Activity Strip */}
        <div className="bento-month-activity">
          <div className="bento-heatmap-head">
            <span className="bento-stats-sublabel">Actividad · último mes</span>
            <span className="bento-heatmap-meta">
              {monthSecs > 0
                ? `${formatPlayTimeHours(monthSecs)} este mes`
                : hasApproxOnly
                  ? "Historial aproximado"
                  : "0h este mes"}
            </span>
          </div>

          <div
            className="bento-month-strip"
            role="img"
            aria-label="Actividad diaria del último mes"
          >
            {monthCells.map((cell) => (
              <span
                key={cell.dateKey}
                className={`bento-heat-cell bento-month-cell ${cell.approx ? "is-approx" : ""}`}
                data-level={cell.level}
                title={formatCellTooltip(cell)}
              />
            ))}
          </div>

          <div className="bento-month-axis" aria-hidden="true">
            <span>{firstMonthDate ? formatShortDate(firstMonthDate) : ""}</span>
            <span>{midMonthDate ? formatShortDate(midMonthDate) : ""}</span>
            <span>hoy</span>
          </div>
        </div>

        {/* Band 3: Top 5 Games | Top 5 Platforms | Top 5 Genres */}
        <div className="bento-stats-rankings">
          {/* Top 5 Juegos */}
          <div className="bento-stats-col bento-stats-col--games">
            <span className="bento-stats-sublabel">Top 5 juegos</span>
            <div className="bento-stats-top5-list">
              {top5Games.length === 0 ? (
                <span className="bento-stats-empty">Sin tiempo registrado</span>
              ) : (
                top5Games.map((item, i) => {
                  const thumb = getGameImageUrl(item.game, false);
                  const name = getGameTitle(item.game);
                  const barPct =
                    item.secs > 0 ? Math.max(12, Math.round((item.secs / maxGameSecs) * 100)) : 20;
                  return (
                    <button
                      key={item.game.id}
                      type="button"
                      className="bento-top5-row"
                      onClick={() => onSelectGame(item.game)}
                      title={`${name} · ${formatPlayTimeHours(item.secs)}`}
                    >
                      <span className="bento-top5-thumb">
                        {thumb ? (
                          <img src={thumb} alt={name} loading="lazy" />
                        ) : (
                          <span>{name.slice(0, 1)}</span>
                        )}
                      </span>
                      <div className="bento-top5-body">
                        <div className="bento-top5-head">
                          <span className="bento-top5-name">{name}</span>
                          <span className="bento-top5-hours">{formatPlayTimeHours(item.secs)}</span>
                        </div>
                        <div className="bento-top5-track">
                          <div
                            className="bento-top5-fill bento-top3-fill--accent"
                            style={{
                              width: `${barPct}%`,
                              opacity: TOP5_OPACITIES[i] ?? 0.4,
                            }}
                          />
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Top 5 Plataformas */}
          <div className="bento-stats-col bento-stats-col--divider">
            <span className="bento-stats-sublabel">Top 5 plataformas</span>
            <div className="bento-rank-mini-list">
              {top5Platforms.length === 0 ? (
                <span className="bento-stats-empty">Sin datos</span>
              ) : (
                top5Platforms.map((p) => {
                  const weight = p.secs > 0 ? p.secs : p.count;
                  const pct = Math.max(12, Math.round((weight / maxPlatformWeight) * 100));
                  const label = formatPlatformName(p.platform);
                  return (
                    <button
                      key={p.platform}
                      type="button"
                      className="bento-console-rank-row"
                      onClick={() => onFilterPlatform(p.platform)}
                      title={`Filtrar por ${label} (${p.count} juegos)`}
                    >
                      <span className="bento-console-rank-name">{label}</span>
                      <span className="bento-console-rank-track" aria-hidden="true">
                        <span className="bento-console-rank-fill" style={{ width: `${pct}%` }} />
                      </span>
                      <span className="bento-console-rank-val">
                        {p.secs > 0 ? formatPlayTimeHours(p.secs) : `${p.count}`}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Top 5 Géneros */}
          <div className="bento-stats-col bento-stats-col--divider">
            <span className="bento-stats-sublabel">Top 5 géneros</span>
            <div className="bento-rank-mini-list">
              {top5Genres.length === 0 ? (
                <span className="bento-stats-empty">Sin géneros</span>
              ) : (
                top5Genres.map((g) => {
                  const weight = g.secs > 0 ? g.secs : g.count;
                  const pct = Math.max(12, Math.round((weight / maxGenreWeight) * 100));
                  return (
                    <div
                      key={g.genre}
                      className="bento-console-rank-row bento-console-rank-row--static"
                      title={`${g.genre} · ${g.count} ${g.count === 1 ? "juego" : "juegos"}${g.secs > 0 ? ` · ${formatPlayTimeHours(g.secs)}` : ""}`}
                    >
                      <span className="bento-console-rank-name">{g.genre}</span>
                      <span className="bento-console-rank-track" aria-hidden="true">
                        <span
                          className="bento-console-rank-fill bento-genre-rank-fill"
                          style={{ width: `${pct}%` }}
                        />
                      </span>
                      <span className="bento-console-rank-val">
                        {g.secs > 0 ? formatPlayTimeHours(g.secs) : `${g.count}`}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Band 4: Latest 3 Unlocked Achievements */}
        <div className="bento-recent-ach-block">
          <span className="bento-stats-sublabel">Últimos 3 logros</span>
          {recentAchievements.length === 0 ? (
            <span className="bento-stats-empty">Aún no hay logros recientes registrados</span>
          ) : (
            <div className="bento-recent-ach-grid">
              {recentAchievements.map((ach) => (
                <div
                  key={ach.id}
                  className="bento-recent-ach-item"
                  title={`${ach.title}${ach.description ? ` — ${ach.description}` : ""} (${ach.gameTitle})`}
                >
                  <span className="bento-recent-ach-badge">
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      aria-hidden="true"
                    >
                      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
                      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
                      <path d="M4 22h16" />
                      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
                      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
                      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
                    </svg>
                    {ach.badgeUrl && (
                      <img
                        src={ach.badgeUrl}
                        alt=""
                        loading="lazy"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = "none";
                        }}
                      />
                    )}
                  </span>
                  <div className="bento-recent-ach-info">
                    <span className="bento-recent-ach-title">{ach.title}</span>
                    <span className="bento-recent-ach-meta">
                      {ach.gameTitle} · {formatRelativeDay(ach.earnedAt)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
