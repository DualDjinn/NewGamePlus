import { useMemo, useState } from "react";
import type { Game, PlaySession } from "../../types";
import { getPlatformLogo } from "../../lib/platforms";
import { ChevronLeftIcon, LibraryIcon, RefreshIcon } from "../icons";
import { TitleTooltip } from "../TitleTooltip";
import {
  computeBentoStats,
  computeDecadeBreakdown,
  formatPlatformName,
  formatPlayTimeHours,
  formatRelativeDay,
  getGameImageUrl,
  getGameTitle,
  parseDateLikeMs,
} from "./bentoUtils";

interface PlatformSummaryItem {
  platform: string;
  count: number;
  secs: number;
}

interface BentoConsoleStatsDetailProps {
  platform: string;
  allPlatforms: PlatformSummaryItem[];
  games: Game[];
  sessions: PlaySession[];
  totalGlobalSecs: number;
  onBack: () => void;
  onSelectPlatform: (platform: string) => void;
  onOpenInLibrary: (platform: string) => void;
  onSelectGame: (game: Game) => void;
}

export default function BentoConsoleStatsDetail({
  platform,
  allPlatforms,
  games,
  sessions,
  totalGlobalSecs,
  onBack,
  onSelectPlatform,
  onOpenInLibrary,
  onSelectGame,
}: BentoConsoleStatsDetailProps) {
  const [backlogSeed, setBacklogSeed] = useState(0);

  const consoleGames = useMemo(
    () => games.filter((g) => g.platform === platform),
    [games, platform]
  );

  const consoleGamesById = useMemo(() => {
    const map = new Map<string, Game>();
    for (const g of consoleGames) map.set(g.id, g);
    return map;
  }, [consoleGames]);

  const consoleStats = useMemo(() => computeBentoStats(consoleGames), [consoleGames]);
  const decades = useMemo(() => computeDecadeBreakdown(consoleGames), [consoleGames]);
  const noYearStat = useMemo(() => {
    let count = 0;
    let secs = 0;
    for (const g of consoleGames) {
      const y = g.release_year;
      if (!y || y < 1970 || y > 2039) {
        count += 1;
        secs += Math.max(0, g.play_time_secs ?? 0);
      }
    }
    return { count, secs };
  }, [consoleGames]);

  const fallbackRecentGames = useMemo(() => {
    return consoleGames
      .filter((g) => Boolean(g.last_played))
      .sort((a, b) => (parseDateLikeMs(b.last_played) ?? 0) - (parseDateLikeMs(a.last_played) ?? 0))
      .slice(0, 12);
  }, [consoleGames]);

  const consoleSessions = useMemo(() => {
    return sessions
      .filter((s) => s.secs > 0 && consoleGamesById.has(s.game_id))
      .sort((a, b) => b.started_at - a.started_at);
  }, [sessions, consoleGamesById]);

  const avgSessionSecs = useMemo(() => {
    if (consoleSessions.length === 0) return 0;
    const sum = consoleSessions.reduce((acc, s) => acc + s.secs, 0);
    return Math.round(sum / consoleSessions.length);
  }, [consoleSessions]);

  const recentSessions = consoleSessions.slice(0, 15);
  const topGames = consoleStats.topGames.slice(0, 12);
  const maxGameSecs = Math.max(1, ...topGames.map((g) => g.secs));
  const topGenres = consoleStats.genreBreakdown.slice(0, 6);
  const maxGenreWeight = Math.max(1, ...topGenres.map((g) => (g.secs > 0 ? g.secs : g.count)));
  const maxDecadeWeight = Math.max(
    1,
    ...decades.map((d) => (d.secs > 0 ? d.secs : d.count)),
    noYearStat.count > 0 ? (noYearStat.secs > 0 ? noYearStat.secs : noYearStat.count) : 0
  );

  const shareOfGlobalPct =
    totalGlobalSecs > 0 && consoleStats.totalSecs > 0
      ? Math.max(1, Math.round((consoleStats.totalSecs / totalGlobalSecs) * 100))
      : 0;

  const playedPct =
    consoleStats.totalGames > 0
      ? Math.min(100, Math.round((consoleStats.playedCount / consoleStats.totalGames) * 100))
      : 0;

  const unplayedCount = Math.max(0, consoleStats.totalGames - consoleStats.playedCount);

  const unplayedSuggestions = useMemo(() => {
    const pool = consoleGames.filter((g) => (g.play_time_secs ?? 0) === 0 && !g.last_played);
    if (pool.length === 0) return [];
    const withArt = pool.filter((g) => Boolean(g.cover_path || g.hero_path));
    const source = withArt.length >= 4 ? withArt : pool;
    const step = Math.max(1, Math.floor(source.length / 4));
    const offset = (backlogSeed * 3) % source.length;
    const picked: Game[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < source.length && picked.length < 4; i += 1) {
      const candidate = source[(offset + i * step) % source.length];
      if (!seen.has(candidate.id)) {
        seen.add(candidate.id);
        picked.push(candidate);
      }
    }
    return picked;
  }, [consoleGames, backlogSeed]);

  const label = formatPlatformName(platform);
  const logoUrl = getPlatformLogo(platform);

  return (
    <div className="bento-subview bento-stats-page bento-console-detail-page">
      {/* Header */}
      <div className="bento-console-detail-head">
        <div className="bento-console-detail-left">
          <button
            type="button"
            className="bento-console-back-btn"
            onClick={onBack}
            aria-label="Volver a Estadísticas"
          >
            <ChevronLeftIcon size={15} />
            <span>Volver</span>
          </button>

          <div className="bento-console-identity">
            {logoUrl && (
              <span className="bento-console-logo-badge">
                <img src={logoUrl} alt={label} className="bento-console-head-logo" />
              </span>
            )}
            <div>
              <h1 className="bento-subview-title">{label}</h1>
              <span className="bento-panel-sub">
                {consoleStats.totalGames.toLocaleString()}{" "}
                {consoleStats.totalGames === 1 ? "juego" : "juegos"}
                {consoleStats.totalSecs > 0
                  ? ` · ${formatPlayTimeHours(consoleStats.totalSecs)} jugadas`
                  : " · Sin tiempo registrado"}
              </span>
            </div>
          </div>
        </div>

        <div className="bento-console-detail-actions">
          {allPlatforms.length > 1 && (
            <select
              className="bento-select bento-console-switcher"
              value={platform}
              onChange={(e) => {
                setBacklogSeed(0);
                onSelectPlatform(e.target.value);
              }}
              aria-label="Cambiar de consola"
            >
              {allPlatforms.map((p) => (
                <option key={p.platform} value={p.platform}>
                  {formatPlatformName(p.platform)} ({p.count})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            className="bento-console-lib-btn"
            onClick={() => onOpenInLibrary(platform)}
          >
            <LibraryIcon size={14} />
            <span>Ver en Biblioteca</span>
          </button>
        </div>
      </div>

      {/* 4 Console KPIs */}
      <div className="bento-stat-kpis bento-stat-kpis--4">
        <div className="bento-kpi-card">
          <span className="bento-kpi-label">Horas en {label}</span>
          <strong className="bento-kpi-value">{consoleStats.totalHoursLabel}</strong>
          <span className="bento-kpi-sub">
            {shareOfGlobalPct > 0
              ? `${shareOfGlobalPct}% de tu tiempo total`
              : "Aún sin horas registradas"}
          </span>
        </div>

        <div className="bento-kpi-card">
          <span className="bento-kpi-label">Catálogo explorado</span>
          <strong className="bento-kpi-value">{playedPct}%</strong>
          <span className="bento-kpi-sub">
            {consoleStats.playedCount.toLocaleString()} de{" "}
            {consoleStats.totalGames.toLocaleString()} juegos
          </span>
        </div>

        <div className="bento-kpi-card">
          <span className="bento-kpi-label">Sesiones registradas</span>
          <strong className="bento-kpi-value">{consoleSessions.length.toLocaleString()}</strong>
          <span className="bento-kpi-sub">
            {avgSessionSecs > 0
              ? `Promedio: ${formatPlayTimeHours(avgSessionSecs)}`
              : "Sin sesiones en los últimos 12 meses"}
          </span>
        </div>

        <div className="bento-kpi-card">
          <span className="bento-kpi-label">Favoritos</span>
          <strong className="bento-kpi-value">{consoleStats.favoritesCount.toLocaleString()}</strong>
          <span className="bento-kpi-sub">
            {unplayedCount.toLocaleString()} pendientes por probar
          </span>
        </div>
      </div>

      {/* 3-Column Bento Stage */}
      <div className="bento-console-detail-grid bento-stats-stage-fill">
        {/* Column 1: Top Games */}
        <section className="bento-stats-panel bento-stats-panel--scroll">
          <div className="bento-stats-panel-head">
            <h2 className="bento-panel-title title-with-tooltip">
              <span>Top juegos en {label}</span>
              <TitleTooltip text="Click en un juego para abrir su ficha" />
            </h2>
          </div>

          {topGames.length === 0 ? (
            <p className="bento-empty-text">Aún no hay tiempo de juego registrado en esta consola.</p>
          ) : (
            <div className="bento-top10-table">
              <div className="bento-console-top-head" aria-hidden="true">
                <span>#</span>
                <span>Juego</span>
                <span>Última</span>
                <span className="is-right">Horas</span>
                <span className="is-right">%</span>
              </div>
              <div className="bento-top10-list bento-panel-scroll-body">
                {topGames.map((item, idx) => {
                  const thumb = getGameImageUrl(item.game, false);
                  const title = getGameTitle(item.game);
                  const pctWidth =
                    item.secs > 0 ? Math.max(6, Math.round((item.secs / maxGameSecs) * 100)) : 12;
                  const opacity = Math.max(0.38, 1 - idx * 0.06);
                  const lastRel = formatRelativeDay(item.game.last_played) || "—";
                  return (
                    <button
                      key={item.game.id}
                      type="button"
                      className="bento-console-top-row"
                      onClick={() => onSelectGame(item.game)}
                    >
                      <span className="bento-top10-rank">#{idx + 1}</span>
                      <div className="bento-top10-game-cell">
                        <span className="bento-top10-thumb">
                          {thumb ? (
                            <img src={thumb} alt={title} loading="lazy" />
                          ) : (
                            <span>{title.slice(0, 1)}</span>
                          )}
                        </span>
                        <div className="bento-top10-game-text">
                          <span className="bento-top10-game-name">{title}</span>
                          <div className="bento-bar-track bento-bar-track--thin">
                            <div
                              className="bento-bar-fill bento-bar-fill--accent"
                              style={{ width: `${pctWidth}%`, opacity }}
                            />
                          </div>
                        </div>
                      </div>
                      <span className="bento-top10-last-cell">{lastRel}</span>
                      <span className="bento-top10-hours-cell">
                        {formatPlayTimeHours(item.secs)}
                      </span>
                      <span className="bento-top10-pct-cell">{item.percent}%</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Column 2: Genres + Decades */}
        <div className="bento-console-stack">
          <section className="bento-stats-panel bento-stats-panel--scroll">
            <div className="bento-stats-panel-head">
              <h2 className="bento-panel-title title-with-tooltip">
                <span>Géneros favoritos</span>
                <TitleTooltip text="Distribución de géneros en esta consola" />
              </h2>
            </div>

            {topGenres.length === 0 ? (
              <p className="bento-empty-text">Sin géneros registrados en esta consola.</p>
            ) : (
              <div className="bento-simple-bars bento-panel-scroll-body">
                {topGenres.map((g) => {
                  const weight = g.secs > 0 ? g.secs : g.count;
                  const pct = Math.max(8, Math.round((weight / maxGenreWeight) * 100));
                  return (
                    <div key={g.genre} className="bento-simple-bar-row">
                      <span className="bento-simple-bar-label">{g.genre}</span>
                      <span className="bento-simple-bar-track">
                        <span className="bento-simple-bar-fill" style={{ width: `${pct}%` }} />
                      </span>
                      <span className="bento-simple-bar-val">
                        {g.secs > 0 ? formatPlayTimeHours(g.secs) : `${g.count} juegos`}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bento-stats-panel bento-stats-panel--scroll">
            <div className="bento-stats-panel-head">
              <h2 className="bento-panel-title title-with-tooltip">
                <span>Por década</span>
                <TitleTooltip text="Años de lanzamiento en esta consola" />
              </h2>
            </div>

            {decades.length === 0 && noYearStat.count === 0 ? (
              <p className="bento-empty-text">Aún no hay años de lanzamiento registrados.</p>
            ) : (
              <div className="bento-simple-bars bento-panel-scroll-body">
                {decades.map((d) => {
                  const weight = d.secs > 0 ? d.secs : d.count;
                  const pct = Math.max(8, Math.round((weight / maxDecadeWeight) * 100));
                  return (
                    <div key={d.decade} className="bento-simple-bar-row">
                      <span className="bento-simple-bar-label">{d.label}</span>
                      <span className="bento-simple-bar-track">
                        <span
                          className="bento-simple-bar-fill bento-simple-bar-fill--alt"
                          style={{ width: `${pct}%` }}
                        />
                      </span>
                      <span className="bento-simple-bar-val">
                        {d.count} {d.count === 1 ? "juego" : "juegos"}
                        {d.secs > 0 ? ` · ${formatPlayTimeHours(d.secs)}` : ""}
                      </span>
                    </div>
                  );
                })}
                {noYearStat.count > 0 && (
                  <div className="bento-simple-bar-row">
                    <span className="bento-simple-bar-label">Sin año</span>
                    <span className="bento-simple-bar-track">
                      <span
                        className="bento-simple-bar-fill bento-simple-bar-fill--alt"
                        style={{
                          width: `${Math.max(
                            8,
                            Math.round(
                              ((noYearStat.secs > 0 ? noYearStat.secs : noYearStat.count) /
                                maxDecadeWeight) *
                                100
                            )
                          )}%`,
                          opacity: 0.45,
                        }}
                      />
                    </span>
                    <span className="bento-simple-bar-val">
                      {noYearStat.count} {noYearStat.count === 1 ? "juego" : "juegos"}
                      {noYearStat.secs > 0 ? ` · ${formatPlayTimeHours(noYearStat.secs)}` : ""}
                    </span>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Column 3: Recent Sessions + Backlog */}
        <div className="bento-console-stack">
          <section className="bento-stats-panel bento-stats-panel--scroll">
            <div className="bento-stats-panel-head">
              <h2 className="bento-panel-title title-with-tooltip">
                <span>
                  {recentSessions.length > 0 ? "Sesiones recientes" : "Últimas partidas"}
                </span>
                <TitleTooltip
                  text={
                    recentSessions.length > 0
                      ? "Últimas partidas registradas en esta consola"
                      : "Basado en última fecha jugada y tiempo acumulado"
                  }
                />
              </h2>
            </div>

            {recentSessions.length > 0 ? (
              <div className="bento-sessions-list bento-panel-scroll-body">
                {recentSessions.map((s, idx) => {
                  const g = consoleGamesById.get(s.game_id);
                  if (!g) return null;
                  const thumb = getGameImageUrl(g, false);
                  const title = getGameTitle(g);
                  const rel = formatRelativeDay(String(s.started_at));
                  return (
                    <button
                      key={`${s.game_id}-${s.started_at}-${idx}`}
                      type="button"
                      className="bento-session-row"
                      onClick={() => onSelectGame(g)}
                    >
                      <span className="bento-top10-thumb">
                        {thumb ? (
                          <img src={thumb} alt={title} loading="lazy" />
                        ) : (
                          <span>{title.slice(0, 1)}</span>
                        )}
                      </span>
                      <div className="bento-session-info">
                        <span className="bento-session-title">{title}</span>
                        <span className="bento-session-meta">{rel || "Reciente"}</span>
                      </div>
                      <span className="bento-session-dur">{formatPlayTimeHours(s.secs)}</span>
                    </button>
                  );
                })}
              </div>
            ) : fallbackRecentGames.length > 0 ? (
              <div className="bento-sessions-list bento-panel-scroll-body">
                {fallbackRecentGames.map((g) => {
                  const thumb = getGameImageUrl(g, false);
                  const title = getGameTitle(g);
                  const rel = formatRelativeDay(g.last_played);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      className="bento-session-row"
                      onClick={() => onSelectGame(g)}
                    >
                      <span className="bento-top10-thumb">
                        {thumb ? (
                          <img src={thumb} alt={title} loading="lazy" />
                        ) : (
                          <span>{title.slice(0, 1)}</span>
                        )}
                      </span>
                      <div className="bento-session-info">
                        <span className="bento-session-title">{title}</span>
                        <span className="bento-session-meta">{rel || "Reciente"}</span>
                      </div>
                      <span className="bento-session-dur">
                        {(g.play_time_secs ?? 0) > 0
                          ? formatPlayTimeHours(g.play_time_secs)
                          : "Jugado"}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="bento-empty-text">Aún no hay sesiones registradas en esta consola.</p>
            )}
          </section>

          <section className="bento-stats-panel bento-stats-panel--scroll">
            <div className="bento-stats-panel-head">
              <h2 className="bento-panel-title title-with-tooltip">
                <span>Pendientes por probar</span>
                <TitleTooltip text="Juegos de esta consola con 0m jugados" />
              </h2>
              {unplayedSuggestions.length > 0 && (
                <button
                  type="button"
                  className="bento-see-more"
                  onClick={() => setBacklogSeed((n) => n + 1)}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <RefreshIcon size={13} />
                  Otras
                </button>
              )}
            </div>

            {unplayedSuggestions.length === 0 ? (
              <p className="bento-empty-text">¡Ya probaste todos los juegos de {label}!</p>
            ) : (
              <div className="bento-backlog-grid bento-backlog-grid--compact bento-panel-scroll-body">
                {unplayedSuggestions.map((g) => {
                  const thumb = getGameImageUrl(g, false);
                  const title = getGameTitle(g);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      className="bento-backlog-card"
                      onClick={() => onSelectGame(g)}
                    >
                      <span className="bento-backlog-thumb">
                        {thumb ? (
                          <img src={thumb} alt={title} loading="lazy" />
                        ) : (
                          <span>{title.slice(0, 2).toUpperCase()}</span>
                        )}
                      </span>
                      <span className="bento-backlog-title">{title}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
