import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Game, GameAchievementProgress, PlaySession } from "../../types";
import { getCachedAchievementsSummary, getPlaySessions } from "../../lib/tauri";
import { getPlatformLogo } from "../../lib/platforms";
import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  GamepadIcon,
  LibraryIcon,
  RefreshIcon,
  StarIcon,
  TrophyIcon,
} from "../icons";
import { TitleTooltip } from "../TitleTooltip";
import BentoConsoleStatsDetail from "./BentoConsoleStatsDetail";
import {
  type ActivityCell,
  type BentoStatsSummary,
  buildActivityGrid,
  buildDayActivityMap,
  computeAchievementTotals,
  computeDecadeBreakdown,
  computeLongestStreak,
  computeSessionInsights,
  computeStreak,
  computeWeekSecs,
  extractClosestAchievements,
  extractRecentAchievements,
  formatPlatformName,
  formatPlayTimeHours,
  formatRelativeDay,
  getGameImageUrl,
  getGameTitle,
} from "./bentoUtils";

interface BentoStatsSubViewProps {
  stats: BentoStatsSummary;
  games: Game[];
  unlockedAchievements: number;
  onSelectGame: (game: Game) => void;
  onFilterPlatform: (platform: string) => void;
}

type ActivityRange = "30d" | "12w" | "26w";
type StatsTab = "activity" | "habits" | "achievements" | "library";

const STATS_TAB_STORAGE_KEY = "ngp_bento_stats_tab";
const VALID_STATS_TABS: readonly StatsTab[] = ["activity", "habits", "achievements", "library"];

function readInitialStatsTab(): StatsTab {
  try {
    const saved = window.sessionStorage.getItem(STATS_TAB_STORAGE_KEY);
    if (saved && (VALID_STATS_TABS as readonly string[]).includes(saved)) {
      return saved as StatsTab;
    }
  } catch {
    // ignore storage access errors
  }
  return "activity";
}

const SHORT_MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const FULL_MONTHS = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];
const WEEKDAY_SHORT = ["L", "M", "X", "J", "V", "S", "D"];

interface CalendarMonthBlock {
  key: string;
  title: string;
  short: string;
  firstDow: number;
  isCurrent: boolean;
  days: Array<ActivityCell & { dayNum: number; isToday: boolean }>;
}

function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function buildMonthlyCalendars(
  cells: ActivityCell[],
  monthCount: number,
  now: Date = new Date()
): CalendarMonthBlock[] {
  const byKey = new Map<string, ActivityCell>();
  for (const c of cells) byKey.set(c.dateKey, c);

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = toDateKey(today);
  const blocks: CalendarMonthBlock[] = [];

  for (let offset = 0; offset < monthCount; offset += 1) {
    const first = new Date(today.getFullYear(), today.getMonth() - offset, 1);
    const year = first.getFullYear();
    const month = first.getMonth();
    const firstDow = (first.getDay() + 6) % 7; // Mon = 0 .. Sun = 6
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const days: Array<ActivityCell & { dayNum: number; isToday: boolean }> = [];

    for (let d = 1; d <= daysInMonth; d += 1) {
      const date = new Date(year, month, d);
      const dateKey = toDateKey(date);
      const future = date.getTime() > today.getTime();
      const existing = byKey.get(dateKey);
      days.push({
        dateKey,
        date,
        secs: existing?.secs ?? 0,
        approx: existing?.approx ?? false,
        level: existing?.level ?? 0,
        future,
        dayNum: d,
        isToday: dateKey === todayKey,
      });
    }

    blocks.push({
      key: `${year}-${month}`,
      title: `${FULL_MONTHS[month]} ${year}`,
      short: SHORT_MONTHS[month] ?? "",
      firstDow,
      isCurrent: offset === 0,
      days,
    });
  }

  return blocks;
}

function formatCellTooltip(cell: ActivityCell): string {
  const day = cell.date.getDate();
  const mon = SHORT_MONTHS[cell.date.getMonth()] ?? "";
  if (cell.future) return `${day} ${mon}`;
  if (cell.secs > 0) return `${day} ${mon} · ${formatPlayTimeHours(cell.secs)}`;
  if (cell.approx) return `${day} ${mon} · Actividad aproximada`;
  return `${day} ${mon} · Sin actividad`;
}

export default function BentoStatsSubView({
  stats,
  games,
  unlockedAchievements,
  onSelectGame,
  onFilterPlatform,
}: BentoStatsSubViewProps) {
  const [sessions, setSessions] = useState<PlaySession[]>([]);
  const [achProgress, setAchProgress] = useState<GameAchievementProgress[]>([]);
  const [activeTab, setActiveTab] = useState<StatsTab>(readInitialStatsTab);
  const [range, setRange] = useState<ActivityRange>("12w");
  const [hoveredDateKey, setHoveredDateKey] = useState<string | null>(null);
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [selectedRaGameId, setSelectedRaGameId] = useState<number | null>(null);
  const [achGamesPage, setAchGamesPage] = useState(1);
  const [dayGamesPage, setDayGamesPage] = useState(1);
  const [backlogSeed, setBacklogSeed] = useState(0);
  const [selectedConsole, setSelectedConsole] = useState<string | null>(null);

  const handleSelectTab = (tab: StatsTab) => {
    setActiveTab(tab);
    try {
      window.sessionStorage.setItem(STATS_TAB_STORAGE_KEY, tab);
    } catch {
      // ignore storage errors
    }
  };

  const calStageRef = useRef<HTMLDivElement>(null);
  const calGridRef = useRef<HTMLDivElement>(null);
  const prevMonthRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const prevStageHeightRef = useRef<number | null>(null);
  const prevVisibleKeysRef = useRef<Set<string> | null>(null);
  const stageTimerRef = useRef<number | null>(null);

  const handleRangeChange = (next: ActivityRange) => {
    if (next === range) return;
    const grid = calGridRef.current;
    const stage = calStageRef.current;
    const rects = new Map<string, DOMRect>();
    const visibleKeys = new Set<string>();
    if (grid) {
      grid.querySelectorAll<HTMLElement>("[data-month-key]").forEach((el) => {
        const key = el.dataset.monthKey;
        if (key) {
          rects.set(key, el.getBoundingClientRect());
          visibleKeys.add(key);
        }
      });
    }
    prevMonthRectsRef.current = rects;
    prevVisibleKeysRef.current = visibleKeys;
    prevStageHeightRef.current = stage ? stage.getBoundingClientRect().height : null;
    setRange(next);
  };

  useEffect(() => {
    let active = true;
    const load = () => {
      getPlaySessions(365)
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

  const gamesById = useMemo(() => {
    const map = new Map<string, Game>();
    for (const g of games) map.set(g.id, g);
    return map;
  }, [games]);

  const fullGrid = useMemo(() => buildActivityGrid(sessions, games, 28), [sessions, games]);

  const streak = useMemo(() => computeStreak(fullGrid), [fullGrid]);
  const longestStreak = useMemo(() => computeLongestStreak(fullGrid), [fullGrid]);
  const weekSecs = useMemo(() => computeWeekSecs(fullGrid), [fullGrid]);

  const sessionInsights = useMemo(() => computeSessionInsights(sessions), [sessions]);
  const decades = useMemo(() => computeDecadeBreakdown(games), [games]);
  const allRecentAchievements = useMemo(
    () => extractRecentAchievements(achProgress, 100),
    [achProgress]
  );
  const closestAchievements = useMemo(() => extractClosestAchievements(achProgress, 500), [achProgress]);
  const achTotals = useMemo(() => computeAchievementTotals(achProgress), [achProgress]);

  const ACH_GAMES_PER_PAGE = 10;
  const achGamesTotalPages = Math.max(1, Math.ceil(closestAchievements.length / ACH_GAMES_PER_PAGE));
  const safeAchGamesPage = Math.min(achGamesPage, achGamesTotalPages);
  const pagedClosestAchievements = closestAchievements.slice(
    (safeAchGamesPage - 1) * ACH_GAMES_PER_PAGE,
    safeAchGamesPage * ACH_GAMES_PER_PAGE
  );

  const groupedAchievements = useMemo(() => {
    const groups = new Map<
      number,
      {
        raGameId: number;
        gameTitle: string;
        consoleName: string;
        points: number;
        latestMs: number;
        items: typeof allRecentAchievements;
      }
    >();
    for (const ach of allRecentAchievements) {
      if (selectedRaGameId !== null && ach.raGameId !== selectedRaGameId) continue;
      let g = groups.get(ach.raGameId);
      if (!g) {
        g = {
          raGameId: ach.raGameId,
          gameTitle: ach.gameTitle,
          consoleName: ach.consoleName,
          points: 0,
          latestMs: ach.earnedAtMs,
          items: [],
        };
        groups.set(ach.raGameId, g);
      }
      g.points += ach.points;
      if (ach.earnedAtMs > g.latestMs) g.latestMs = ach.earnedAtMs;
      g.items.push(ach);
    }
    return Array.from(groups.values()).sort((a, b) => b.latestMs - a.latestMs);
  }, [allRecentAchievements, selectedRaGameId]);

  const totalAchievementsCount = useMemo(() => {
    if (unlockedAchievements > 0) return unlockedAchievements;
    return achProgress.reduce((acc, item) => acc + Math.max(0, item.unlocked || 0), 0);
  }, [unlockedAchievements, achProgress]);

  const playedPct =
    stats.totalGames > 0 ? Math.min(100, Math.round((stats.playedCount / stats.totalGames) * 100)) : 0;

  const top10Games = stats.topGames.slice(0, 10);
  const maxGameSecs = Math.max(1, ...top10Games.map((g) => g.secs));

  const topGenres = stats.genreBreakdown.slice(0, 7);
  const maxGenreWeight = Math.max(1, ...topGenres.map((g) => (g.secs > 0 ? g.secs : g.count)));

  const { oldestGame, newestGame } = useMemo(() => {
    let oldest: Game | null = null;
    let newest: Game | null = null;
    for (const g of games) {
      const y = g.release_year;
      if (!y || y < 1970 || y > 2039) continue;
      if (!oldest || y < (oldest.release_year ?? 9999)) oldest = g;
      if (!newest || y > (newest.release_year ?? 0)) newest = g;
    }
    return { oldestGame: oldest, newestGame: newest };
  }, [games]);

  const maxDecadeWeight = Math.max(1, ...decades.map((d) => (d.secs > 0 ? d.secs : d.count)));
  const maxWeekdaySecs = Math.max(1, ...sessionInsights.weekdays.map((w) => w.secs));
  const maxPlatformSecs = Math.max(1, ...stats.platformBreakdown.map((p) => (p.secs > 0 ? p.secs : p.count)));

  const recentSessions = useMemo(() => {
    return [...sessions]
      .filter((s) => s.secs > 0 && gamesById.has(s.game_id))
      .sort((a, b) => b.started_at - a.started_at)
      .slice(0, 10);
  }, [sessions, gamesById]);

  const timeOfDayDonut = useMemo(() => {
    const palette: Record<string, string> = {
      morning: "#fbbf24",
      afternoon: "#f97316",
      evening: "#38bdf8",
      night: "#a78bfa",
    };
    const total = sessionInsights.timeOfDay.reduce((sum, b) => sum + b.secs, 0);
    const radius = 42;
    const circumference = 2 * Math.PI * radius;
    let accOffset = 0;
    const slices = sessionInsights.timeOfDay.map((bucket) => {
      const pct = total > 0 ? bucket.secs / total : 0;
      const dash = pct * circumference;
      const offset = -accOffset;
      accOffset += dash;
      return {
        ...bucket,
        color: palette[bucket.id] ?? "#f59e0b",
        pctRound: total > 0 ? Math.round(pct * 100) : 0,
        dash,
        offset,
      };
    });
    return { total, radius, circumference, slices };
  }, [sessionInsights.timeOfDay]);

  const habitHighlights = useMemo(() => {
    const bestDay = sessionInsights.weekdays.reduce(
      (best, cur) => (cur.secs > best.secs ? cur : best),
      sessionInsights.weekdays[0]
    );
    const bestSlot = sessionInsights.timeOfDay.reduce(
      (best, cur) => (cur.secs > best.secs ? cur : best),
      sessionInsights.timeOfDay[0]
    );
    let longestSession: { secs: number; game: Game } | null = null;
    for (const s of sessions) {
      if (s.secs <= 0) continue;
      const g = gamesById.get(s.game_id);
      if (!g) continue;
      if (!longestSession || s.secs > longestSession.secs) {
        longestSession = { secs: s.secs, game: g };
      }
    }
    return { bestDay, bestSlot, longestSession };
  }, [sessionInsights, sessions, gamesById]);

  const unplayedSuggestions = useMemo(() => {
    const pool = games.filter((g) => (g.play_time_secs ?? 0) === 0 && !g.last_played);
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
  }, [games, backlogSeed]);

  const calendarMonths = useMemo(() => {
    const count = range === "30d" ? 1 : range === "26w" ? 6 : 3;
    return buildMonthlyCalendars(fullGrid, count);
  }, [fullGrid, range]);

  const dayActivityMap = useMemo(
    () => buildDayActivityMap(sessions, games, achProgress),
    [sessions, games, achProgress]
  );

  const calendarCellsByKey = useMemo(() => {
    const map = new Map<string, ActivityCell & { dayNum: number; isToday: boolean }>();
    for (const m of calendarMonths) {
      for (const c of m.days) map.set(c.dateKey, c);
    }
    return map;
  }, [calendarMonths]);

  const activeDateKey = selectedDateKey ?? hoveredDateKey;

  const periodSummary = useMemo(() => {
    let activeDays = 0;
    let approxDays = 0;
    let totalSecs = 0;
    let peakCell: (ActivityCell & { dayNum: number; isToday: boolean }) | null = null;
    let latestActiveCell: (ActivityCell & { dayNum: number; isToday: boolean }) | null = null;
    let todayKey: string | null = null;

    for (const month of calendarMonths) {
      for (const c of month.days) {
        if (c.isToday) todayKey = c.dateKey;
        if (c.future) continue;
        if (c.secs > 0) {
          totalSecs += c.secs;
        } else if (c.approx) {
          approxDays += 1;
        }
        if (c.secs > 0 || c.approx) {
          activeDays += 1;
          if (!latestActiveCell || c.date.getTime() > latestActiveCell.date.getTime()) {
            latestActiveCell = c;
          }
          if (!peakCell || c.secs > peakCell.secs) {
            peakCell = c;
          }
        }
      }
    }
    const fallbackKey =
      todayKey ??
      calendarMonths[0]?.days[calendarMonths[0].days.length - 1]?.dateKey ??
      null;
    return {
      activeDays,
      approxDays,
      totalSecs,
      peakCell,
      defaultKey: latestActiveCell?.dateKey ?? fallbackKey,
    };
  }, [calendarMonths]);

  const inspectorDateKey = activeDateKey ?? periodSummary.defaultKey;
  const inspectorCell = inspectorDateKey ? calendarCellsByKey.get(inspectorDateKey) ?? null : null;
  const inspectorDetail = inspectorDateKey ? dayActivityMap.get(inspectorDateKey) ?? null : null;

  useEffect(() => {
    setDayGamesPage(1);
  }, [inspectorDateKey]);

  const DAY_GAMES_PER_PAGE = 5;
  const dayGamesTotal = inspectorDetail?.games.length ?? 0;
  const dayGamesTotalPages = Math.max(1, Math.ceil(dayGamesTotal / DAY_GAMES_PER_PAGE));
  const safeDayGamesPage = Math.min(dayGamesPage, dayGamesTotalPages);
  const pagedDayGames = inspectorDetail
    ? inspectorDetail.games.slice(
        (safeDayGamesPage - 1) * DAY_GAMES_PER_PAGE,
        safeDayGamesPage * DAY_GAMES_PER_PAGE
      )
    : [];

  const daySessionsList = useMemo(() => {
    if (!inspectorDateKey) return [];
    const formatHHMM = (epochSec: number) => {
      const d = new Date(epochSec * 1000);
      return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    };
    return sessions
      .filter((s) => {
        if (!Number.isFinite(s.started_at) || s.secs <= 0) return false;
        const d = new Date(s.started_at * 1000);
        return toDateKey(d) === inspectorDateKey && gamesById.has(s.game_id);
      })
      .sort((a, b) => a.started_at - b.started_at)
      .map((s) => ({
        ...s,
        timeLabel: formatHHMM(s.started_at),
        endTimeLabel: formatHHMM(s.started_at + s.secs),
        game: gamesById.get(s.game_id)!,
      }));
  }, [inspectorDateKey, sessions, gamesById]);

  const daySummary = useMemo(() => {
    const platformCount = inspectorDetail
      ? new Set(inspectorDetail.games.map((g) => g.game.platform)).size
      : 0;
    if (daySessionsList.length === 0) {
      return {
        sessionCount: 0,
        avgSecs: 0,
        longestSecs: 0,
        timeSpan: null as string | null,
        platformCount,
      };
    }
    const totalSecs = daySessionsList.reduce((acc, s) => acc + s.secs, 0);
    const longestSecs = daySessionsList.reduce((max, s) => (s.secs > max ? s.secs : max), 0);
    const first = daySessionsList[0];
    const last = daySessionsList[daySessionsList.length - 1];
    return {
      sessionCount: daySessionsList.length,
      avgSecs: Math.round(totalSecs / daySessionsList.length),
      longestSecs,
      timeSpan: `${first.timeLabel} – ${last.endTimeLabel}`,
      platformCount,
    };
  }, [daySessionsList, inspectorDetail]);

  const featuredDayGame = inspectorDetail?.games[0] ?? null;
  const featuredDayHero = featuredDayGame ? getGameImageUrl(featuredDayGame.game, true) : null;

  useLayoutEffect(() => {
    const stage = calStageRef.current;
    const grid = calGridRef.current;
    const prevRects = prevMonthRectsRef.current;

    if (!stage || !grid || prevStageHeightRef.current === null) return;

    // Reset horizontal scroll to the newest months on range change
    stage.scrollLeft = 0;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced) {
      prevStageHeightRef.current = null;
      prevMonthRectsRef.current = new Map();
      return;
    }

    if (stageTimerRef.current !== null) {
      window.clearTimeout(stageTimerRef.current);
      stageTimerRef.current = null;
    }

    // FLIP glide for months that stayed visible (e.g. current month moving center <-> left)
    const monthEls = Array.from(grid.querySelectorAll<HTMLElement>("[data-month-key]"));
    const movedEls: HTMLElement[] = [];
    for (const el of monthEls) {
      const key = el.dataset.monthKey;
      if (!key) continue;
      const prev = prevRects.get(key);
      if (!prev) continue;
      const next = el.getBoundingClientRect();
      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      const sx = next.width > 0 ? prev.width / next.width : 1;
      const sy = next.height > 0 ? prev.height / next.height : 1;
      if (
        Math.abs(dx) > 0.5 ||
        Math.abs(dy) > 0.5 ||
        Math.abs(sx - 1) > 0.015 ||
        Math.abs(sy - 1) > 0.015
      ) {
        el.style.transformOrigin = "top left";
        el.style.transition = "none";
        el.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
        movedEls.push(el);
      }
    }

    if (movedEls.length > 0) {
      void grid.offsetHeight;
      for (const el of movedEls) {
        el.style.transition = "transform 380ms cubic-bezier(0.22, 1, 0.36, 1)";
        el.style.transform = "";
      }
    }

    prevStageHeightRef.current = null;
    prevMonthRectsRef.current = new Map();

    stageTimerRef.current = window.setTimeout(() => {
      for (const el of movedEls) {
        el.style.transition = "";
        el.style.transformOrigin = "";
      }
      stageTimerRef.current = null;
    }, 410);
  }, [range]);

  useEffect(() => {
    return () => {
      if (stageTimerRef.current !== null) {
        window.clearTimeout(stageTimerRef.current);
      }
    };
  }, []);

  const rangeIndex = range === "30d" ? 0 : range === "12w" ? 1 : 2;
  const tabIndex = VALID_STATS_TABS.indexOf(activeTab);

  if (selectedConsole) {
    return (
      <BentoConsoleStatsDetail
        platform={selectedConsole}
        allPlatforms={stats.platformBreakdown}
        games={games}
        sessions={sessions}
        totalGlobalSecs={stats.totalSecs}
        onBack={() => setSelectedConsole(null)}
        onSelectPlatform={(p) => setSelectedConsole(p)}
        onOpenInLibrary={(p) => onFilterPlatform(p)}
        onSelectGame={onSelectGame}
      />
    );
  }

  return (
    <div className="bento-subview bento-stats-page">
      {/* Header + Tabs Row */}
      <div className="bento-stats-header-stack">
        <div className="bento-stats-title-row">
          <h1 className="bento-subview-title title-with-tooltip">
            <span>Estadísticas</span>
            <TitleTooltip text="Telemetría real de tus partidas, hábitos, logros y biblioteca" />
          </h1>
        </div>

        <div className="bento-stats-header-controls">
          <div
            className="bento-stats-tabs"
            role="tablist"
            aria-label="Secciones de estadísticas"
            style={{ ["--tab-index" as string]: tabIndex }}
          >
            <span className="bento-stats-tab-thumb" aria-hidden="true" />
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "activity"}
              className={`bento-stats-tab-btn ${activeTab === "activity" ? "active" : ""}`}
              onClick={() => handleSelectTab("activity")}
            >
              <CalendarIcon size={14} />
              <span>Actividad</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "habits"}
              className={`bento-stats-tab-btn ${activeTab === "habits" ? "active" : ""}`}
              onClick={() => handleSelectTab("habits")}
            >
              <GamepadIcon size={14} />
              <span>Partidas y Hábitos</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "achievements"}
              className={`bento-stats-tab-btn ${activeTab === "achievements" ? "active" : ""}`}
              onClick={() => handleSelectTab("achievements")}
            >
              <TrophyIcon size={14} />
              <span>Logros</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "library"}
              className={`bento-stats-tab-btn ${activeTab === "library" ? "active" : ""}`}
              onClick={() => handleSelectTab("library")}
            >
              <LibraryIcon size={14} />
              <span>Biblioteca</span>
            </button>
          </div>

          {activeTab === "activity" && (
            <div
              className="bento-stats-range-pills"
              role="group"
              aria-label="Rango de actividad"
              style={{ ["--range-index" as string]: rangeIndex }}
            >
              <span className="bento-stats-range-thumb" aria-hidden="true" />
              {(
                [
                  { id: "30d", label: "30 días" },
                  { id: "12w", label: "3 meses" },
                  { id: "26w", label: "6 meses" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`bento-stats-range-btn ${range === opt.id ? "active" : ""}`}
                  onClick={() => handleRangeChange(opt.id)}
                  aria-pressed={range === opt.id}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 1. Six Enriched KPI Cards */}
      <div className="bento-stat-kpis bento-stat-kpis--6">
        <div className="bento-kpi-card">
          <span className="bento-kpi-label">Horas totales</span>
          <strong className="bento-kpi-value">{stats.totalHoursLabel}</strong>
          <span className="bento-kpi-sub">
            {weekSecs > 0 ? `${formatPlayTimeHours(weekSecs)} esta semana` : "Sin actividad esta semana"}
          </span>
        </div>

        <div className="bento-kpi-card">
          <span className="bento-kpi-label">Biblioteca explorada</span>
          <strong className="bento-kpi-value">{playedPct}%</strong>
          <span className="bento-kpi-sub">
            {stats.playedCount.toLocaleString()} de {stats.totalGames.toLocaleString()} juegos
          </span>
        </div>

        <div className="bento-kpi-card">
          <span className="bento-kpi-label">Racha actual</span>
          <strong className="bento-kpi-value">
            {streak} {streak === 1 ? "día" : "días"}
          </strong>
          <span className="bento-kpi-sub">
            Récord: {longestStreak} {longestStreak === 1 ? "día" : "días"}
          </span>
        </div>

        <div className="bento-kpi-card">
          <span className="bento-kpi-label">Logros</span>
          <strong className="bento-kpi-value bento-kpi-value--amber">
            {totalAchievementsCount.toLocaleString()}
          </strong>
          <span className="bento-kpi-sub">
            {achTotals.earnedPoints > 0
              ? `${achTotals.earnedPoints.toLocaleString()} pts${achTotals.masteredCount > 0 ? ` · ${achTotals.masteredCount} al 100%` : ""}`
              : "RetroAchievements"}
          </span>
        </div>

        <div className="bento-kpi-card">
          <span className="bento-kpi-label">Sesiones registradas</span>
          <strong className="bento-kpi-value">{sessionInsights.totalSessions.toLocaleString()}</strong>
          <span className="bento-kpi-sub">
            {sessionInsights.avgSessionSecs > 0
              ? `Promedio: ${formatPlayTimeHours(sessionInsights.avgSessionSecs)}`
              : "Últimos 12 meses"}
          </span>
        </div>

        <div className="bento-kpi-card">
          <span className="bento-kpi-label">Favoritos</span>
          <strong className="bento-kpi-value">{stats.favoritesCount.toLocaleString()}</strong>
          <span className="bento-kpi-sub">
            {Math.max(0, stats.totalGames - stats.playedCount).toLocaleString()} sin probar aún
          </span>
        </div>
      </div>

      {/* Single-Screen Tab Stage */}
      <div key={activeTab} className="bento-stats-tab-stage" role="tabpanel">
        {/* TAB 1: Activity Calendar + Day Detail */}
        {activeTab === "activity" && (
          <div className="bento-stats-two-col bento-stats-two-col--activity bento-stats-stage-fill" data-range={range}>
        <section className="bento-stats-panel">
          <div className="bento-stats-panel-head">
            <div>
              <h2 className="bento-panel-title">Actividad de juego</h2>
              <span className="bento-panel-sub">
                {periodSummary.totalSecs > 0
                  ? `${formatPlayTimeHours(periodSummary.totalSecs)} en sesiones${
                      periodSummary.approxDays > 0
                        ? ` · +${periodSummary.approxDays} ${periodSummary.approxDays === 1 ? "día" : "días"} sin duración exacta`
                        : ""
                    }`
                  : "Historial basado en sesiones y últimas partidas"}
              </span>
            </div>
            <div className="bento-heat-legend" aria-hidden="true">
              <span>Menos</span>
              <span className="bento-heat-cell" data-level="0" />
              <span className="bento-heat-cell" data-level="1" />
              <span className="bento-heat-cell" data-level="2" />
              <span className="bento-heat-cell" data-level="3" />
              <span className="bento-heat-cell" data-level="4" />
              <span>Más</span>
            </div>
          </div>

          <div className="bento-cal-stage" ref={calStageRef}>
            <div
              ref={calGridRef}
              className={`bento-cal-months-grid ${
                range === "30d"
                  ? "bento-cal-months-grid--single"
                  : range === "26w"
                    ? "bento-cal-months-grid--six"
                    : "bento-cal-months-grid--three"
              }`}
              role="img"
              aria-label="Calendario de actividad de juego"
              onMouseLeave={() => setHoveredDateKey(null)}
            >
              {calendarMonths.map((month, idx) => {
                const isNew =
                  prevVisibleKeysRef.current !== null &&
                  !prevVisibleKeysRef.current.has(month.key);
                const monthSecs = month.days.reduce((sum, c) => sum + (c.future ? 0 : c.secs), 0);
                const monthActiveDays = month.days.filter((c) => !c.future && (c.secs > 0 || c.approx)).length;
                return (
                  <div
                    key={month.key}
                    data-month-key={month.key}
                    className={`bento-cal-month ${month.isCurrent ? "is-current" : ""} ${isNew ? "bento-cal-month--entering" : ""}`}
                    style={
                      isNew
                        ? ({ ["--month-stagger" as string]: `${Math.min(idx, 5) * 45}ms` } as React.CSSProperties)
                        : undefined
                    }
                  >
                    <div className="bento-cal-month-head">
                      <span className="bento-cal-month-title">
                        {month.title}
                        {month.isCurrent && <span className="bento-cal-current-pill">Actual</span>}
                      </span>
                      {(monthSecs > 0 || monthActiveDays > 0) && (
                        <span className="bento-cal-month-meta">
                          {monthSecs > 0
                            ? `${formatPlayTimeHours(monthSecs)} · ${monthActiveDays}d`
                            : `${monthActiveDays} ${monthActiveDays === 1 ? "día" : "días"}`}
                        </span>
                      )}
                    </div>
                    <div className="bento-cal-weekdays" aria-hidden="true">
                      {WEEKDAY_SHORT.map((d) => (
                        <span key={d}>{d}</span>
                      ))}
                    </div>
                    <div className="bento-cal-days-grid">
                      {Array.from({ length: month.firstDow }).map((_, emptyIdx) => (
                        <span key={`empty-${emptyIdx}`} className="bento-cal-empty" aria-hidden="true" />
                      ))}
                      {month.days.map((cell) => {
                        const tip = `${formatCellTooltip(cell)}${cell.isToday ? " (Hoy)" : ""}`;
                        const isSelected = inspectorDateKey === cell.dateKey;
                        return (
                          <button
                            key={cell.dateKey}
                            type="button"
                            disabled={cell.future}
                            className={`bento-cal-cell ${cell.approx ? "is-approx" : ""} ${
                              cell.isToday ? "is-today" : ""
                            } ${cell.future ? "is-future" : ""} ${isSelected ? "is-selected" : ""}`}
                            data-level={cell.level}
                            title={tip}
                            aria-pressed={selectedDateKey === cell.dateKey}
                            onMouseEnter={() => {
                              if (!cell.future) setHoveredDateKey(cell.dateKey);
                            }}
                            onClick={() => {
                              if (cell.future) return;
                              setSelectedDateKey((prev) => (prev === cell.dateKey ? null : cell.dateKey));
                            }}
                          >
                            <span className="bento-cal-cell-num">{cell.dayNum}</span>
                            {range === "30d" && !cell.future && cell.secs > 0 && (
                              <span className="bento-cal-cell-dur">{formatPlayTimeHours(cell.secs)}</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bento-cal-period-foot">
            <span>
              <strong>{periodSummary.activeDays}</strong>{" "}
              {periodSummary.activeDays === 1 ? "día activo" : "días activos"} en el período
            </span>
            {periodSummary.peakCell && periodSummary.peakCell.secs > 0 && (
              <span>
                Día pico:{" "}
                <strong>
                  {periodSummary.peakCell.dayNum}{" "}
                  {SHORT_MONTHS[periodSummary.peakCell.date.getMonth()] ?? ""} ·{" "}
                  {formatPlayTimeHours(periodSummary.peakCell.secs)}
                </strong>
              </span>
            )}
          </div>
        </section>

        <section className="bento-stats-panel bento-day-detail-card" aria-label="Detalle del día">
          <div className="bento-stats-panel-head">
            <div>
              <h2 className="bento-panel-title">Detalle del día</h2>
              <span className="bento-panel-sub">
                {inspectorCell
                  ? `${formatCellTooltip(inspectorCell)}${inspectorCell.isToday ? " (Hoy)" : ""}`
                  : "Pasá el mouse o hacé click en un día del calendario"}
              </span>
            </div>
            {selectedDateKey && (
              <button
                type="button"
                className="bento-cal-unpin-btn"
                onClick={() => setSelectedDateKey(null)}
                title="Soltar día seleccionado"
              >
                <span>Fijado</span>
                <CloseIcon size={11} />
              </button>
            )}
          </div>

          <div className="bento-cal-day-panel-body">
            {inspectorDetail &&
            (inspectorDetail.games.length > 0 || inspectorDetail.achievements.length > 0) ? (
              <>
                {featuredDayGame && (
                  <button
                    type="button"
                    className="bento-day-hero-card"
                    onClick={() => onSelectGame(featuredDayGame.game)}
                    title={`Abrir ficha de ${getGameTitle(featuredDayGame.game)}`}
                  >
                    {featuredDayHero ? (
                      <img src={featuredDayHero} alt="" className="bento-day-hero-bg" />
                    ) : (
                      <div className="bento-day-hero-bg bento-day-hero-bg--fallback" />
                    )}
                    <div className="bento-day-hero-scrim" />
                    <div className="bento-day-hero-content">
                      <span className="bento-day-hero-eyebrow">Más jugado ese día</span>
                      <strong className="bento-day-hero-title">
                        {getGameTitle(featuredDayGame.game)}
                      </strong>
                      <div className="bento-day-hero-meta">
                        <span>{formatPlatformName(featuredDayGame.game.platform)}</span>
                        <span>·</span>
                        <span className="bento-day-hero-dur">
                          {featuredDayGame.secs > 0
                            ? `${formatPlayTimeHours(featuredDayGame.secs)} ese día`
                            : "Última partida"}
                        </span>
                        {(featuredDayGame.game.play_time_secs ?? 0) > 0 && (
                          <>
                            <span>·</span>
                            <span>
                              {formatPlayTimeHours(featuredDayGame.game.play_time_secs)} totales
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>
                )}

                {pagedDayGames.length > 0 && (
                  <div className="bento-cal-day-list">
                    <span className="bento-stats-sublabel">
                      Juegos del día ({dayGamesTotal})
                    </span>
                    {pagedDayGames.map((entry) => {
                      const thumb = getGameImageUrl(entry.game, false);
                      const title = getGameTitle(entry.game);
                      const sharePct =
                        inspectorDetail.totalSecs > 0 && entry.secs > 0
                          ? Math.max(6, Math.round((entry.secs / inspectorDetail.totalSecs) * 100))
                          : 0;
                      return (
                        <button
                          key={entry.game.id}
                          type="button"
                          className="bento-cal-day-game-row"
                          onClick={() => onSelectGame(entry.game)}
                          title={`Abrir ficha de ${title}`}
                        >
                          {thumb ? (
                            <img src={thumb} alt="" className="bento-cal-day-row-thumb" />
                          ) : (
                            <span
                              className="bento-cal-day-row-thumb bento-cal-day-thumb--fallback"
                              aria-hidden="true"
                            >
                              <GamepadIcon size={13} />
                            </span>
                          )}
                          <div className="bento-cal-day-row-meta">
                            <span className="bento-cal-day-row-title">{title}</span>
                            <span className="bento-cal-day-row-plat">
                              {formatPlatformName(entry.game.platform)}
                              {entry.sessions > 1 ? ` · ${entry.sessions} sesiones` : ""}
                            </span>
                            {sharePct > 0 && (
                              <span className="bento-cal-day-share-track" aria-hidden="true">
                                <span
                                  className="bento-cal-day-share-fill"
                                  style={{ width: `${sharePct}%` }}
                                />
                              </span>
                            )}
                          </div>
                          <span className="bento-cal-day-game-dur">
                            {entry.secs > 0 ? formatPlayTimeHours(entry.secs) : "Última partida"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {dayGamesTotalPages > 1 && (
                  <div className="bento-cal-day-pagination" aria-label="Paginación de juegos del día">
                    <button
                      type="button"
                      className="bento-cal-day-page-btn"
                      disabled={safeDayGamesPage <= 1}
                      onClick={() => setDayGamesPage((p) => Math.max(1, p - 1))}
                      aria-label="Página anterior"
                    >
                      <ChevronLeftIcon size={13} />
                    </button>
                    <span className="bento-cal-day-page-info">
                      {safeDayGamesPage} / {dayGamesTotalPages}
                    </span>
                    <button
                      type="button"
                      className="bento-cal-day-page-btn"
                      disabled={safeDayGamesPage >= dayGamesTotalPages}
                      onClick={() => setDayGamesPage((p) => Math.min(dayGamesTotalPages, p + 1))}
                      aria-label="Página siguiente"
                    >
                      <ChevronRightIcon size={13} />
                    </button>
                  </div>
                )}

                {daySessionsList.length > 0 && (
                  <div className="bento-cal-day-timeline">
                    <span className="bento-stats-sublabel">
                      Línea de sesiones ({daySessionsList.length})
                    </span>
                    <div className="bento-cal-day-timeline-list">
                      {daySessionsList.map((s, idx) => (
                        <button
                          key={`${s.game_id}-${s.started_at}-${idx}`}
                          type="button"
                          className="bento-cal-day-timeline-row"
                          onClick={() => onSelectGame(s.game)}
                          title={`${s.timeLabel} – ${s.endTimeLabel} · ${getGameTitle(s.game)}`}
                        >
                          <span className="bento-cal-day-timeline-time">{s.timeLabel}</span>
                          <span className="bento-cal-day-timeline-node" aria-hidden="true">
                            <span className="bento-cal-day-timeline-dot" />
                          </span>
                          <span className="bento-cal-day-timeline-title">{getGameTitle(s.game)}</span>
                          <span className="bento-cal-day-timeline-dur">{formatPlayTimeHours(s.secs)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {inspectorDetail.achievements.length > 0 && (
                  <div className="bento-cal-day-ach-list">
                    <span className="bento-stats-sublabel">Logros desbloqueados</span>
                    {inspectorDetail.achievements.slice(0, 5).map((ach) => (
                      <div
                        key={ach.id}
                        className="bento-cal-day-ach-card"
                        title={`${ach.gameTitle}${ach.description ? ` — ${ach.description}` : ""}`}
                      >
                        {ach.badgeUrl ? (
                          <img src={ach.badgeUrl} alt="" className="bento-cal-day-ach-thumb" />
                        ) : (
                          <span className="bento-cal-day-ach-thumb bento-cal-day-thumb--fallback" aria-hidden="true">
                            <TrophyIcon size={13} />
                          </span>
                        )}
                        <div className="bento-cal-day-row-meta">
                          <span className="bento-cal-day-row-title">{ach.title}</span>
                          <span className="bento-cal-day-row-plat">{ach.gameTitle}</span>
                        </div>
                        {ach.points > 0 && (
                          <span className="bento-cal-day-ach-pts">+{ach.points} pts</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="bento-cal-day-empty-box">
                <GamepadIcon size={20} />
                <p className="bento-cal-day-empty">
                  No hay actividad registrada en esta fecha. Pasá el mouse o hacé click en un día resaltado del calendario.
                </p>
              </div>
            )}
          </div>

          {inspectorDetail &&
            (inspectorDetail.games.length > 0 || inspectorDetail.achievements.length > 0) && (
              <div className="bento-cal-day-summary-strip" aria-label="Resumen del día">
                {daySummary.sessionCount > 0 ? (
                  <>
                    <div className="bento-cal-day-metric">
                      <span className="bento-cal-day-metric-label">Sesiones</span>
                      <strong className="bento-cal-day-metric-val">{daySummary.sessionCount}</strong>
                    </div>
                    <div className="bento-cal-day-metric">
                      <span className="bento-cal-day-metric-label">Promedio</span>
                      <strong className="bento-cal-day-metric-val">
                        {formatPlayTimeHours(daySummary.avgSecs)}
                      </strong>
                    </div>
                    <div className="bento-cal-day-metric">
                      <span className="bento-cal-day-metric-label">Más larga</span>
                      <strong className="bento-cal-day-metric-val">
                        {formatPlayTimeHours(daySummary.longestSecs)}
                      </strong>
                    </div>
                    <div className="bento-cal-day-metric">
                      <span className="bento-cal-day-metric-label">Franja</span>
                      <strong className="bento-cal-day-metric-val" title={daySummary.timeSpan ?? ""}>
                        {daySummary.timeSpan}
                      </strong>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="bento-cal-day-metric">
                      <span className="bento-cal-day-metric-label">Juegos</span>
                      <strong className="bento-cal-day-metric-val">{dayGamesTotal}</strong>
                    </div>
                    <div className="bento-cal-day-metric">
                      <span className="bento-cal-day-metric-label">Consolas</span>
                      <strong className="bento-cal-day-metric-val">{daySummary.platformCount}</strong>
                    </div>
                    <div className="bento-cal-day-metric">
                      <span className="bento-cal-day-metric-label">Logros</span>
                      <strong className="bento-cal-day-metric-val">
                        {inspectorDetail.achievements.length}
                      </strong>
                    </div>
                    <div className="bento-cal-day-metric">
                      <span className="bento-cal-day-metric-label">Registro</span>
                      <strong className="bento-cal-day-metric-val">Aprox.</strong>
                    </div>
                  </>
                )}
              </div>
            )}
        </section>
      </div>
        )}

        {/* TAB 2: Top 10 + Play Habits + Recent Sessions */}
        {activeTab === "habits" && (
          <div className="bento-stats-three-col bento-stats-three-col--habits bento-stats-stage-fill">
            <section className="bento-stats-panel bento-stats-panel--scroll">
              <div className="bento-stats-panel-head">
                <h2 className="bento-panel-title title-with-tooltip">
                  <span>Top 10 más jugados</span>
                  <TitleTooltip text="Click en un juego para abrir su ficha" />
                </h2>
              </div>

              {top10Games.length === 0 ? (
                <p className="bento-empty-text">Aún no hay tiempo de juego registrado.</p>
              ) : (
                <div className="bento-top10-table">
                  <div className="bento-top10-table-head" aria-hidden="true">
                    <span>#</span>
                    <span>Juego</span>
                    <span>Consola</span>
                    <span>Última</span>
                    <span className="is-right">Horas</span>
                    <span className="is-right">%</span>
                  </div>
                  <div className="bento-top10-list bento-panel-scroll-body">
                    {top10Games.map((item, idx) => {
                      const thumb = getGameImageUrl(item.game, false);
                      const title = getGameTitle(item.game);
                      const pctWidth =
                        item.secs > 0 ? Math.max(6, Math.round((item.secs / maxGameSecs) * 100)) : 12;
                      const opacity = Math.max(0.38, 1 - idx * 0.065);
                      const lastRel = formatRelativeDay(item.game.last_played) || "—";
                      return (
                        <button
                          key={item.game.id}
                          type="button"
                          className="bento-top10-grid-row"
                          onClick={() => onSelectGame(item.game)}
                        >
                          <span className="bento-top10-rank">#{idx + 1}</span>
                          <div className="bento-top10-game-cell">
                            <span className="bento-top10-thumb">
                              {thumb ? <img src={thumb} alt={title} loading="lazy" /> : <span>{title.slice(0, 1)}</span>}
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
                          <span className="bento-top10-plat-cell">
                            {formatPlatformName(item.game.platform)}
                          </span>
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

            <section className="bento-stats-panel bento-stats-panel--scroll">
              <div className="bento-stats-panel-head">
                <h2 className="bento-panel-title title-with-tooltip">
                  <span>Hábitos de juego</span>
                  <TitleTooltip text="Cuándo jugás más seguido" />
                </h2>
              </div>

              {sessionInsights.totalSessions === 0 ? (
                <p className="bento-empty-text">
                  A medida que completes sesiones de juego vas a ver tus días y horarios favoritos.
                </p>
              ) : (
                <div className="bento-habits-stack">
                  <div className="bento-habits-block bento-habits-block--grow">
                    <span className="bento-stats-sublabel">Por día de la semana</span>
                    <div className="bento-weekday-chart" aria-label="Tiempo por día de la semana">
                      {sessionInsights.weekdays.map((w) => {
                        const heightPct =
                          w.secs > 0 ? Math.max(10, Math.round((w.secs / maxWeekdaySecs) * 100)) : 4;
                        return (
                          <div
                            key={w.dayIndex}
                            className="bento-weekday-col"
                            title={`${w.label}: ${formatPlayTimeHours(w.secs)} (${w.sessions} sesiones)`}
                          >
                            <span className="bento-weekday-val">
                              {w.secs > 0 ? formatPlayTimeHours(w.secs) : ""}
                            </span>
                            <div className="bento-weekday-track">
                              <div
                                className={`bento-weekday-fill ${w.secs === 0 ? "is-empty" : ""}`}
                                style={{ height: `${heightPct}%` }}
                              />
                            </div>
                            <span className="bento-weekday-label">{w.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="bento-habits-block bento-habits-block--divider">
                    <span className="bento-stats-sublabel">Por franja horaria</span>
                    <div className="bento-habits-donut-wrap">
                      <div className="bento-habits-donut-svg-box">
                        <svg viewBox="0 0 112 112" className="bento-habits-donut-svg" aria-hidden="true">
                          <circle
                            cx="56"
                            cy="56"
                            r={timeOfDayDonut.radius}
                            fill="none"
                            stroke="rgba(255,255,255,0.06)"
                            strokeWidth="14"
                          />
                          {timeOfDayDonut.slices.map((s) =>
                            s.dash > 0 ? (
                              <circle
                                key={s.id}
                                cx="56"
                                cy="56"
                                r={timeOfDayDonut.radius}
                                fill="none"
                                stroke={s.color}
                                strokeWidth="14"
                                strokeDasharray={`${s.dash} ${timeOfDayDonut.circumference}`}
                                strokeDashoffset={s.offset}
                                transform="rotate(-90 56 56)"
                              />
                            ) : null
                          )}
                        </svg>
                        <div className="bento-habits-donut-center">
                          <strong>{formatPlayTimeHours(timeOfDayDonut.total)}</strong>
                          <span>total</span>
                        </div>
                      </div>

                      <div className="bento-habits-donut-legend">
                        {timeOfDayDonut.slices.map((s) => (
                          <div key={s.id} className="bento-habits-legend-row">
                            <span
                              className="bento-habits-legend-dot"
                              style={{ background: s.color }}
                              aria-hidden="true"
                            />
                            <span className="bento-habits-legend-name">
                              {s.label} <small>{s.range}</small>
                            </span>
                            <span className="bento-habits-legend-val">
                              {s.secs > 0 ? `${formatPlayTimeHours(s.secs)} (${s.pctRound}%)` : "—"}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="bento-habits-highlights">
                    {habitHighlights.bestDay && habitHighlights.bestDay.secs > 0 && (
                      <div className="bento-habit-stat-card">
                        <span className="bento-habit-stat-label">Día favorito</span>
                        <strong className="bento-habit-stat-val">
                          {habitHighlights.bestDay.label} · {formatPlayTimeHours(habitHighlights.bestDay.secs)}
                        </strong>
                      </div>
                    )}
                    {habitHighlights.bestSlot && habitHighlights.bestSlot.secs > 0 && (
                      <div className="bento-habit-stat-card">
                        <span className="bento-habit-stat-label">Horario pico</span>
                        <strong className="bento-habit-stat-val">
                          {habitHighlights.bestSlot.label} · {formatPlayTimeHours(habitHighlights.bestSlot.secs)}
                        </strong>
                      </div>
                    )}
                    {habitHighlights.longestSession && (
                      <button
                        type="button"
                        className="bento-habit-stat-card bento-habit-stat-card--wide bento-habit-stat-card--btn"
                        onClick={() => onSelectGame(habitHighlights.longestSession!.game)}
                      >
                        <span className="bento-habit-stat-label">Sesión más larga</span>
                        <strong className="bento-habit-stat-val">
                          {formatPlayTimeHours(habitHighlights.longestSession.secs)} ·{" "}
                          {getGameTitle(habitHighlights.longestSession.game)}
                        </strong>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            <section className="bento-stats-panel bento-stats-panel--scroll">
              <div className="bento-stats-panel-head">
                <h2 className="bento-panel-title title-with-tooltip">
                  <span>Sesiones recientes</span>
                  <TitleTooltip text="Historial de partidas registradas" />
                </h2>
              </div>

              {recentSessions.length === 0 ? (
                <p className="bento-empty-text">Todavía no hay sesiones de juego registradas.</p>
              ) : (
                <div className="bento-sessions-list bento-panel-scroll-body">
                  {recentSessions.map((s, idx) => {
                    const game = gamesById.get(s.game_id);
                    if (!game) return null;
                    const thumb = getGameImageUrl(game, false);
                    const title = getGameTitle(game);
                    return (
                      <button
                        key={`${s.game_id}-${s.started_at}-${idx}`}
                        type="button"
                        className="bento-session-row"
                        onClick={() => onSelectGame(game)}
                      >
                        <span className="bento-top10-thumb">
                          {thumb ? <img src={thumb} alt={title} loading="lazy" /> : <span>{title.slice(0, 1)}</span>}
                        </span>
                        <div className="bento-session-info">
                          <span className="bento-session-title">{title}</span>
                          <span className="bento-session-meta">
                            {formatPlatformName(game.platform)} · {formatRelativeDay(String(s.started_at))}
                          </span>
                        </div>
                        <span className="bento-session-dur">{formatPlayTimeHours(s.secs)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: RetroAchievements */}
        {activeTab === "achievements" && (
          <div className="bento-stats-two-col bento-stats-two-col--achievements bento-stats-stage-fill">
            <section className="bento-stats-panel bento-stats-panel--scroll">
              <div className="bento-stats-panel-head">
                <div>
                  <h2 className="bento-panel-title title-with-tooltip">
                    <span>Progreso por juego</span>
                    <TitleTooltip text="Click en un juego para filtrar sus logros a la derecha" />
                  </h2>
                  <span className="bento-panel-sub">
                    {totalAchievementsCount > 0
                      ? `${totalAchievementsCount} logros · ${achTotals.earnedPoints.toLocaleString()} puntos`
                      : "Conectá tu cuenta en Ajustes para seguir tus logros"}
                  </span>
                </div>
              </div>

              {closestAchievements.length === 0 ? (
                <p className="bento-empty-text">Aún no hay juegos con progreso de logros registrado.</p>
              ) : (
                <div className="bento-ach-table">
                  <div className="bento-ach-table-head" aria-hidden="true">
                    <span>Juego</span>
                    <span>Consola</span>
                    <span className="is-right">Logros</span>
                    <span className="is-right">%</span>
                  </div>
                  <div className="bento-ach-closest-list bento-panel-scroll-body">
                    {pagedClosestAchievements.map((item) => {
                      const isSelected = selectedRaGameId === item.raGameId;
                      return (
                        <button
                          key={item.raGameId}
                          type="button"
                          className={`bento-ach-grid-row ${isSelected ? "is-selected" : ""}`}
                          onClick={() =>
                            setSelectedRaGameId((prev) =>
                              prev === item.raGameId ? null : item.raGameId
                            )
                          }
                        >
                          <div className="bento-ach-game-cell">
                            <span className="bento-ach-closest-title">{item.gameTitle}</span>
                            <div className="bento-bar-track bento-bar-track--thin">
                              <div
                                className="bento-bar-fill bento-bar-fill--amber"
                                style={{ width: `${item.completionPct}%` }}
                              />
                            </div>
                          </div>
                          <span className="bento-top10-plat-cell">{item.consoleName}</span>
                          <span className="bento-ach-count-cell">
                            {item.unlocked}/{item.total}
                          </span>
                          <span className="bento-ach-pct-cell">{item.completionPct}%</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="bento-ach-summary-foot">
                    <span>
                      <strong>{closestAchievements.length}</strong>{" "}
                      {closestAchievements.length === 1 ? "juego iniciado" : "juegos iniciados"} ·{" "}
                      <strong>{achTotals.masteredCount}</strong> al 100%
                    </span>
                    {achGamesTotalPages > 1 ? (
                      <div className="bento-cal-day-pagination" aria-label="Paginación de progreso por juego">
                        <button
                          type="button"
                          className="bento-cal-day-page-btn"
                          disabled={safeAchGamesPage <= 1}
                          onClick={() => setAchGamesPage((p) => Math.max(1, p - 1))}
                          aria-label="Página anterior"
                        >
                          <ChevronLeftIcon size={13} />
                        </button>
                        <span className="bento-cal-day-page-info">
                          {safeAchGamesPage} / {achGamesTotalPages}
                        </span>
                        <button
                          type="button"
                          className="bento-cal-day-page-btn"
                          disabled={safeAchGamesPage >= achGamesTotalPages}
                          onClick={() => setAchGamesPage((p) => Math.min(achGamesTotalPages, p + 1))}
                          aria-label="Página siguiente"
                        >
                          <ChevronRightIcon size={13} />
                        </button>
                      </div>
                    ) : (
                      <span>
                        <strong>{achTotals.earnedPoints.toLocaleString()}</strong> pts
                      </span>
                    )}
                  </div>
                </div>
              )}
            </section>

            <section className="bento-stats-panel bento-stats-panel--scroll">
              <div className="bento-stats-panel-head">
                <h2 className="bento-panel-title title-with-tooltip">
                  <span>Logros desbloqueados por juego</span>
                  <TitleTooltip text="Agrupados por título, ordenados del desbloqueo más reciente al más antiguo" />
                </h2>
                {selectedRaGameId !== null && (
                  <button
                    type="button"
                    className="bento-cal-unpin-btn"
                    onClick={() => setSelectedRaGameId(null)}
                  >
                    <span>Ver todos</span>
                    <CloseIcon size={11} />
                  </button>
                )}
              </div>

              {groupedAchievements.length === 0 ? (
                <p className="bento-empty-text">Aún no hay logros recientes registrados.</p>
              ) : (
                <div className="bento-ach-groups-list bento-panel-scroll-body">
                  {groupedAchievements.map((group) => (
                    <div key={group.raGameId} className="bento-ach-game-group">
                      <div className="bento-ach-group-head">
                        <div className="bento-ach-group-title-wrap">
                          <strong className="bento-ach-group-title">{group.gameTitle}</strong>
                          <span className="bento-ach-group-console">{group.consoleName}</span>
                        </div>
                        <span className="bento-ach-group-meta">
                          {group.items.length} {group.items.length === 1 ? "logro" : "logros"} · {group.points} pts
                        </span>
                      </div>
                      <div className="bento-ach-recent-list bento-ach-recent-list--compact">
                        {group.items.map((ach) => (
                          <div
                            key={ach.id}
                            className="bento-recent-ach-item bento-recent-ach-item--compact"
                            title={`${ach.title}${ach.description ? ` — ${ach.description}` : ""}`}
                          >
                            <span className="bento-recent-ach-badge">
                              {ach.badgeUrl ? <img src={ach.badgeUrl} alt="" loading="lazy" /> : <StarIcon size={14} filled />}
                            </span>
                            <div className="bento-recent-ach-info">
                              <span className="bento-recent-ach-title">{ach.title}</span>
                              <span className="bento-recent-ach-meta">
                                {ach.points} pts · {formatRelativeDay(ach.earnedAt)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 4: Library Analytics (2x2 Grid) */}
        {activeTab === "library" && (
          <div className="bento-stats-library-grid bento-stats-stage-fill">
            <section className="bento-stats-panel bento-stats-panel--scroll">
              <div className="bento-stats-panel-head">
                <h2 className="bento-panel-title title-with-tooltip">
                  <span>Géneros favoritos</span>
                  <TitleTooltip text="Distribución por tiempo jugado y biblioteca" />
                </h2>
              </div>

              <div className="bento-panel-scroll-body bento-decade-scroll">
                {topGenres.length === 0 ? (
                  <p className="bento-empty-text">Sin géneros registrados.</p>
                ) : (
                  <div className="bento-simple-bars">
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

                {stats.topGames.some((t) => t.secs > 0) && (
                  <div className="bento-genre-top3">
                    <span className="bento-genre-top3-heading">Top 3 más jugados</span>
                    <div className="bento-genre-top3-grid">
                      {stats.topGames
                        .filter((t) => t.secs > 0)
                        .slice(0, 3)
                        .map((item, idx) => {
                          const cover = getGameImageUrl(item.game);
                          const title = getGameTitle(item.game);
                          return (
                            <button
                              key={item.game.id}
                              type="button"
                              className="bento-genre-top3-card"
                              onClick={() => onSelectGame(item.game)}
                              title={`${title} · ${formatPlayTimeHours(item.secs)}`}
                            >
                              <div className="bento-genre-top3-thumb">
                                {cover ? (
                                  <img src={cover} alt={title} loading="lazy" />
                                ) : (
                                  <span>{title.slice(0, 2).toUpperCase()}</span>
                                )}
                                <span className={`bento-genre-top3-rank rank-${idx + 1}`}>
                                  #{idx + 1}
                                </span>
                              </div>
                              <div className="bento-genre-top3-info">
                                <strong className="bento-genre-top3-title">{title}</strong>
                                <span className="bento-genre-top3-meta">
                                  {formatPlatformName(item.game.platform)} · {formatPlayTimeHours(item.secs)}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>
            </section>

            <section className="bento-stats-panel bento-stats-panel--scroll">
              <div className="bento-stats-panel-head">
                <h2 className="bento-panel-title title-with-tooltip">
                  <span>Por década</span>
                  <TitleTooltip text="Época de lanzamiento de tu catálogo" />
                </h2>
              </div>

              <div className="bento-panel-scroll-body bento-decade-scroll">
                {decades.length === 0 ? (
                  <p className="bento-empty-text">Aún no hay años de lanzamiento registrados.</p>
                ) : (
                  <div className="bento-simple-bars">
                    {decades.map((d) => {
                      const weight = d.secs > 0 ? d.secs : d.count;
                      const pct = Math.max(8, Math.round((weight / maxDecadeWeight) * 100));
                      return (
                        <div key={d.decade} className="bento-simple-bar-row">
                          <span className="bento-simple-bar-label">{d.label}</span>
                          <span className="bento-simple-bar-track">
                            <span className="bento-simple-bar-fill bento-simple-bar-fill--alt" style={{ width: `${pct}%` }} />
                          </span>
                          <span className="bento-simple-bar-val">
                            {d.count} juegos{d.secs > 0 ? ` · ${formatPlayTimeHours(d.secs)}` : ""}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {(oldestGame || newestGame) && (
                  <div className="bento-genre-top3">
                    <span className="bento-genre-top3-heading">Extremos de tu catálogo</span>
                    <div className="bento-decade-highlights">
                      {oldestGame && (() => {
                        const cover = getGameImageUrl(oldestGame);
                        const title = getGameTitle(oldestGame);
                        return (
                          <button
                            type="button"
                            className="bento-genre-top3-card"
                            onClick={() => onSelectGame(oldestGame)}
                            title={`${title} (${oldestGame.release_year})`}
                          >
                            <div className="bento-genre-top3-thumb">
                              {cover ? (
                                <img src={cover} alt={title} loading="lazy" />
                              ) : (
                                <span>{title.slice(0, 2).toUpperCase()}</span>
                              )}
                            </div>
                            <div className="bento-genre-top3-info">
                              <span className="bento-decade-highlight-label">Clásico más antiguo</span>
                              <strong className="bento-genre-top3-title">
                                {title} ({oldestGame.release_year})
                              </strong>
                            </div>
                          </button>
                        );
                      })()}
                      {newestGame && (() => {
                        const cover = getGameImageUrl(newestGame);
                        const title = getGameTitle(newestGame);
                        return (
                          <button
                            type="button"
                            className="bento-genre-top3-card"
                            onClick={() => onSelectGame(newestGame)}
                            title={`${title} (${newestGame.release_year})`}
                          >
                            <div className="bento-genre-top3-thumb">
                              {cover ? (
                                <img src={cover} alt={title} loading="lazy" />
                              ) : (
                                <span>{title.slice(0, 2).toUpperCase()}</span>
                              )}
                            </div>
                            <div className="bento-genre-top3-info">
                              <span className="bento-decade-highlight-label">Lanzamiento más reciente</span>
                              <strong className="bento-genre-top3-title">
                                {title} ({newestGame.release_year})
                              </strong>
                            </div>
                          </button>
                        );
                      })()}
                    </div>
                  </div>
                )}
              </div>
            </section>

            <section className="bento-stats-panel bento-stats-panel--scroll">
              <div className="bento-stats-panel-head">
                <h2 className="bento-panel-title title-with-tooltip">
                  <span>Consolas en tu biblioteca</span>
                  <TitleTooltip text="Click en cualquier consola para ver sus estadísticas" />
                </h2>
              </div>
              <div className="bento-platforms-grid bento-panel-scroll-body">
                {stats.platformBreakdown.map((p) => {
                  const weight = p.secs > 0 ? p.secs : p.count;
                  const pct = Math.max(8, Math.round((weight / maxPlatformSecs) * 100));
                  const logoUrl = getPlatformLogo(p.platform);
                  const label = formatPlatformName(p.platform);
                  return (
                    <button
                      key={p.platform}
                      type="button"
                      className="bento-platform-chip"
                      onClick={() => setSelectedConsole(p.platform)}
                      title={`${label} — ${p.count} ${p.count === 1 ? "juego" : "juegos"}${p.secs > 0 ? ` • ${formatPlayTimeHours(p.secs)}` : ""}`}
                    >
                      <div className="bento-platform-chip-logo-wrap">
                        {logoUrl ? (
                          <img
                            src={logoUrl}
                            alt={label}
                            className="bento-platform-chip-logo"
                            loading="lazy"
                          />
                        ) : (
                          <span className="bento-platform-chip-name">{label}</span>
                        )}
                      </div>
                      <span className="bento-platform-chip-meta">
                        {p.count} {p.count === 1 ? "juego" : "juegos"}
                        {p.secs > 0 ? ` • ${formatPlayTimeHours(p.secs)}` : ""}
                      </span>
                      <span className="bento-platform-chip-bar" aria-hidden="true">
                        <span style={{ width: `${pct}%` }} />
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="bento-stats-panel bento-stats-panel--scroll">
              <div className="bento-stats-panel-head">
                <h2 className="bento-panel-title title-with-tooltip">
                  <span>Pendientes por probar</span>
                  <TitleTooltip text="Juegos de tu biblioteca con 0m jugados" />
                </h2>
                {unplayedSuggestions.length > 0 && (
                  <button
                    type="button"
                    className="bento-see-more"
                    onClick={() => setBacklogSeed((n) => n + 1)}
                    style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                  >
                    <RefreshIcon size={13} />
                    Otras sugerencias
                  </button>
                )}
              </div>

              {unplayedSuggestions.length === 0 ? (
                <p className="bento-empty-text">¡Ya probaste todos los juegos de tu biblioteca!</p>
              ) : (
                <div className="bento-backlog-grid bento-panel-scroll-body">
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
                          {thumb ? <img src={thumb} alt={title} loading="lazy" /> : <span>{title.slice(0, 2).toUpperCase()}</span>}
                        </span>
                        <span className="bento-backlog-title">{title}</span>
                        <span className="bento-backlog-plat">{formatPlatformName(g.platform)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
