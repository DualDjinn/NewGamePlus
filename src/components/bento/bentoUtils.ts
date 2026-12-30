import type { Game, GameAchievementProgress, PlaySession } from "../../types";
import { getGameAssetUrl, resolveSharedGameVideoUrl } from "../../lib/gameAssets";
import { isSwitchGame } from "../../lib/edenRooms";

export async function resolveGameVideoUrl(game: Game): Promise<string | null> {
  return resolveSharedGameVideoUrl(game);
}

export const DONUT_PALETTE = [
  "#f43f5e", // crimson/coral
  "#fbbf24", // warm amber
  "#a855f7", // vivid violet
  "#38bdf8", // sky cyan
  "#34d399", // emerald
];

export type BentoMultiplayerMode = "eden" | "netplay" | "remote_coop";

export interface BentoMultiplayerInfo {
  mode: BentoMultiplayerMode;
  label: string;
  shortLabel: string;
  /** True only when real metadata (`players` from ScreenScraper / Steam) confirms 2+ players. */
  confirmedMultiplayer: boolean;
  /** True when real metadata explicitly confirms 1 player only. */
  confirmedSingleplayer: boolean;
  /** Normalized display value for Technical Sheet (e.g. "1 jugador", "1-4", "Multijugador"). */
  playersLabel: string | null;
  /** Compact badge label for cards (ONLY set when `confirmedMultiplayer` is true). */
  badgeLabel: string | null;
  title: string;
}

const NON_RETROARCH_NETPLAY_PLATFORMS = new Set([
  "3DS",
  "SWITCH",
  "SWITCH2",
  "PS2",
  "PS3",
  "PS4",
  "GAMECUBE",
  "WII",
  "XBOX",
  "XBOX360",
  "PC",
  "WINDOWS",
  "NATIVE",
]);

/** Returns true when `players` metadata (e.g. "1-2", "1-4", "2+", "Multijugador", "Co-op") confirms 2+ players. */
export function isConfirmedMultiplayer(players?: string | null): boolean {
  if (!players) return false;
  const trimmed = players.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower.includes("multi") ||
    lower.includes("co-op") ||
    lower.includes("coop") ||
    lower.includes("pvp") ||
    lower.includes("online")
  ) {
    return true;
  }
  const nums = trimmed.match(/\d+/g)?.map(Number).filter((n) => Number.isFinite(n)) ?? [];
  if (nums.length === 0) return false;
  return Math.max(...nums) >= 2;
}

/** Returns true when `players` metadata explicitly confirms single-player only (e.g. "1"). */
export function isConfirmedSingleplayer(players?: string | null): boolean {
  if (!players) return false;
  const trimmed = players.trim();
  if (!trimmed || isConfirmedMultiplayer(trimmed)) return false;
  const lower = trimmed.toLowerCase();
  if (lower.includes("single") || lower === "1 jugador" || lower === "1 player") {
    return true;
  }
  const nums = trimmed.match(/\d+/g)?.map(Number).filter((n) => Number.isFinite(n)) ?? [];
  return nums.length > 0 && Math.max(...nums) === 1;
}

export function getBentoMultiplayerInfo(
  game: Game,
  detailsPlayers?: string | null
): BentoMultiplayerInfo {
  const rawPlayers = game.players?.trim() || detailsPlayers?.trim() || null;
  const confirmedMultiplayer = isConfirmedMultiplayer(rawPlayers);
  const confirmedSingleplayer = isConfirmedSingleplayer(rawPlayers);
  const playersLabel = confirmedSingleplayer
    ? "1 jugador"
    : rawPlayers
      ? /^\d+(-\d+)?\+?$/.test(rawPlayers)
        ? `${rawPlayers} jugadores`
        : rawPlayers
      : null;

  if (isSwitchGame(game)) {
    return {
      mode: "eden",
      label: "Salas Online / LAN",
      shortLabel: "Salas Online / LAN",
      confirmedMultiplayer,
      confirmedSingleplayer,
      playersLabel,
      badgeLabel: confirmedMultiplayer ? "Online / LAN" : null,
      title: "Explorar salas públicas, conexión directa o crear sala LAN/Online de Switch",
    };
  }

  const coreLower = (game.core_name || "").toLowerCase();
  const platformUpper = (game.platform || "").toUpperCase();
  const supportsRetroArchNetplay =
    Boolean(game.core_name) &&
    !["pc", "native", "windows"].includes(coreLower) &&
    !NON_RETROARCH_NETPLAY_PLATFORMS.has(platformUpper);

  if (supportsRetroArchNetplay) {
    return {
      mode: "netplay",
      label: "Netplay",
      shortLabel: "RetroArch Netplay",
      confirmedMultiplayer,
      confirmedSingleplayer,
      playersLabel,
      badgeLabel: confirmedMultiplayer ? "Netplay" : null,
      title: "Jugar multijugador online por RetroArch Netplay",
    };
  }

  return {
    mode: "remote_coop",
    label: "Remote Co-op",
    shortLabel: "Remote Co-op",
    confirmedMultiplayer,
    confirmedSingleplayer,
    playersLabel,
    badgeLabel: confirmedMultiplayer ? "Multijugador" : null,
    title: "Invitar amigos a jugar en modo cooperativo remoto (WebRTC)",
  };
}

export function getGameTitle(game: Game): string {
  return game.display_name?.trim() || game.name;
}

export function gameDedupeKey(game: Game): string {
  return `${getGameTitle(game).toLowerCase()}::${(game.platform || "").toLowerCase()}`;
}

const PLATFORM_LABELS: Record<string, string> = {
  MEGA_DRIVE: "Mega Drive",
  GENESIS: "Genesis",
  MASTER_SYSTEM: "Master System",
  SMS: "Master System",
  GAMECUBE: "GameCube",
  SWITCH: "Switch",
  SWITCH2: "Switch 2",
  DREAMCAST: "Dreamcast",
  PLAYSTATION: "PlayStation",
  SNES: "SNES",
  NES: "NES",
  N64: "N64",
  NDS: "Nintendo DS",
  "3DS": "Nintendo 3DS",
  GBA: "GBA",
  GBC: "GBC",
  GB: "Game Boy",
  WII: "Wii",
  PS1: "PS1",
  PS2: "PS2",
  PS3: "PS3",
  PS4: "PS4",
  PSP: "PSP",
  PC: "PC",
  WINDOWS: "PC",
  XBOX: "Xbox",
  XBOX360: "Xbox 360",
  MAME: "Arcade",
  NEOGEO: "Neo Geo",
};

export function formatPlatformName(raw?: string | null): string {
  if (!raw) return "";
  const upper = raw.trim().toUpperCase();
  if (PLATFORM_LABELS[upper]) return PLATFORM_LABELS[upper];
  return raw
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const GENRE_ES: Record<string, string> = {
  platform: "Plataformas",
  platformer: "Plataformas",
  action: "Acción",
  adventure: "Aventura",
  "action-adventure": "Acción y Aventura",
  racing: "Carreras",
  driving: "Carreras",
  "racing / driving": "Carreras",
  "racing-driving": "Carreras",
  conducción: "Carreras",
  conduccion: "Carreras",
  fighting: "Lucha",
  fight: "Lucha",
  sports: "Deportes",
  sport: "Deportes",
  puzzle: "Puzle",
  puzzles: "Puzle",
  shooter: "Disparos",
  shooters: "Disparos",
  fps: "Disparos",
  strategy: "Estrategia",
  simulation: "Simulación",
  sim: "Simulación",
  rpg: "RPG",
  rol: "RPG",
  roleplaying: "RPG",
  "role-playing": "RPG",
  horror: "Terror",
  arcade: "Arcade",
  stealth: "Sigilo",
  sandbox: "Sandbox",
  survival: "Supervivencia",
  music: "Música",
  rhythm: "Música",
};

export function localizeGenre(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const key = trimmed.toLowerCase();
  return GENRE_ES[key] ?? trimmed;
}

export function getGameImageUrl(game: Game, preferHero = false): string | null {
  return getGameAssetUrl(game, preferHero ? "hero" : "cover", true);
}

export function formatPlayTimeHours(secs?: number | null): string {
  const s = Math.max(0, secs ?? 0);
  if (s === 0) return "0h";
  if (s < 3600) {
    const mins = Math.max(1, Math.round(s / 60));
    return `${mins}m`;
  }
  const hours = s / 3600;
  if (hours >= 100) return `${Math.round(hours).toLocaleString()}h`;
  return `${hours.toFixed(1).replace(/\.0$/, "")}h`;
}

export function getGreetingByHour(hour = new Date().getHours()): string {
  if (hour >= 5 && hour < 12) return "Buenos días";
  if (hour >= 12 && hour < 20) return "Buenas tardes";
  return "Buenas noches";
}

export interface BentoTopGameStat {
  game: Game;
  secs: number;
  percent: number;
  color: string;
}

export interface BentoPlatformStat {
  platform: string;
  count: number;
  secs: number;
}

export interface BentoGenreStat {
  genre: string;
  count: number;
  secs: number;
}

export interface BentoStatsSummary {
  totalSecs: number;
  totalHoursLabel: string;
  playedCount: number;
  favoritesCount: number;
  totalGames: number;
  topGames: BentoTopGameStat[];
  platformBreakdown: BentoPlatformStat[];
  genreBreakdown: BentoGenreStat[];
}

export function computeBentoStats(games: Game[]): BentoStatsSummary {
  let totalSecs = 0;
  let playedCount = 0;
  let favoritesCount = 0;

  const byPlatform = new Map<string, { count: number; secs: number }>();
  const byGenre = new Map<string, { count: number; secs: number }>();

  for (const g of games) {
    const secs = Math.max(0, g.play_time_secs ?? 0);
    totalSecs += secs;
    if (secs > 0 || g.last_played) playedCount += 1;
    if (g.favorite) favoritesCount += 1;

    const pKey = g.platform || "Otros";
    const cur = byPlatform.get(pKey) ?? { count: 0, secs: 0 };
    cur.count += 1;
    cur.secs += secs;
    byPlatform.set(pKey, cur);

    if (g.genre) {
      const seenGenres = new Set<string>();
      for (const rawPart of g.genre.split(/[,/|]/)) {
        const localized = localizeGenre(rawPart);
        if (!localized || seenGenres.has(localized)) continue;
        seenGenres.add(localized);
        const gCur = byGenre.get(localized) ?? { count: 0, secs: 0 };
        gCur.count += 1;
        gCur.secs += secs;
        byGenre.set(localized, gCur);
      }
    }
  }

  const sortedByTime = [...games]
    .filter((g) => (g.play_time_secs ?? 0) > 0)
    .sort((a, b) => (b.play_time_secs ?? 0) - (a.play_time_secs ?? 0));

  // If user has 0 recorded playtime, fall back to top favorites/recent games with equal visual slices
  const candidates =
    sortedByTime.length > 0
      ? sortedByTime.slice(0, 10)
      : [...games].filter((g) => g.favorite).slice(0, 10).length > 0
        ? [...games].filter((g) => g.favorite).slice(0, 10)
        : games.slice(0, 10);

  const topBaseTotal =
    sortedByTime.length > 0
      ? Math.max(1, totalSecs)
      : Math.max(1, candidates.length);

  const topGames: BentoTopGameStat[] = candidates.map((game, idx) => {
    const secs = Math.max(0, game.play_time_secs ?? 0);
    const weight = sortedByTime.length > 0 ? secs : 1;
    const percent = Math.round((weight / topBaseTotal) * 100);
    return {
      game,
      secs,
      percent,
      color: DONUT_PALETTE[idx % DONUT_PALETTE.length],
    };
  });

  const platformBreakdown: BentoPlatformStat[] = Array.from(byPlatform.entries())
    .map(([platform, v]) => ({ platform, count: v.count, secs: v.secs }))
    .sort((a, b) => b.secs - a.secs || b.count - a.count);

  const genreBreakdown: BentoGenreStat[] = Array.from(byGenre.entries())
    .map(([genre, v]) => ({ genre, count: v.count, secs: v.secs }))
    .sort((a, b) => b.secs - a.secs || b.count - a.count);

  return {
    totalSecs,
    totalHoursLabel: formatPlayTimeHours(totalSecs),
    playedCount,
    favoritesCount,
    totalGames: games.length,
    topGames,
    platformBreakdown,
    genreBreakdown,
  };
}

export interface ActivityCell {
  dateKey: string;
  date: Date;
  secs: number;
  approx: boolean;
  level: 0 | 1 | 2 | 3 | 4;
  future: boolean;
}

function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function parseDateLikeMs(raw?: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num <= 0) return null;
    return num > 1e12 ? num : num * 1000;
  }
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed.replace(" ", "T")}Z`
    : trimmed;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Builds a Monday-aligned `weeks × 7` activity heatmap grid (column-major: Mon..Sun per week).
 * Real `PlaySession` durations take precedence; days with no sessions fall back to
 * `game.last_played` marked as `approx: true` (level 1).
 */
export function buildActivityGrid(
  sessions: PlaySession[],
  games: Game[],
  weeks = 12,
  now: Date = new Date()
): ActivityCell[] {
  const today = startOfLocalDay(now);
  // ISO weekday: Monday = 0 .. Sunday = 6
  const todayDow = (today.getDay() + 6) % 7;
  const currentWeekMonday = new Date(today);
  currentWeekMonday.setDate(today.getDate() - todayDow);

  const gridStart = new Date(currentWeekMonday);
  gridStart.setDate(currentWeekMonday.getDate() - (weeks - 1) * 7);

  const realByDay = new Map<string, number>();
  for (const s of sessions) {
    if (!Number.isFinite(s.started_at) || s.secs <= 0) continue;
    const key = toLocalDateKey(new Date(s.started_at * 1000));
    realByDay.set(key, (realByDay.get(key) ?? 0) + s.secs);
  }

  const approxDays = new Set<string>();
  for (const g of games) {
    const ms = parseDateLikeMs(g.last_played);
    if (ms === null) continue;
    const key = toLocalDateKey(new Date(ms));
    if (!realByDay.has(key)) {
      approxDays.add(key);
    }
  }

  const totalDays = weeks * 7;
  const cells: ActivityCell[] = [];
  for (let i = 0; i < totalDays; i++) {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    const key = toLocalDateKey(d);
    const future = d.getTime() > today.getTime();
    if (future) {
      cells.push({ dateKey: key, date: d, secs: 0, approx: false, level: 0, future: true });
      continue;
    }

    const secs = realByDay.get(key) ?? 0;
    if (secs > 0) {
      const level: 1 | 2 | 3 | 4 =
        secs >= 10800 ? 4 : secs >= 5400 ? 3 : secs >= 1800 ? 2 : 1;
      cells.push({ dateKey: key, date: d, secs, approx: false, level, future: false });
    } else if (approxDays.has(key)) {
      cells.push({ dateKey: key, date: d, secs: 0, approx: true, level: 1, future: false });
    } else {
      cells.push({ dateKey: key, date: d, secs: 0, approx: false, level: 0, future: false });
    }
  }

  return cells;
}

/** Consecutive active days ending today (or yesterday if today has no activity yet). */
export function computeStreak(grid: ActivityCell[]): number {
  const past = grid.filter((c) => !c.future);
  if (past.length === 0) return 0;

  let idx = past.length - 1;
  if (past[idx].level === 0) {
    idx -= 1;
  }

  let streak = 0;
  while (idx >= 0 && past[idx].level > 0) {
    streak += 1;
    idx -= 1;
  }
  return streak;
}

/** Total recorded seconds in the current Monday–Sunday week (final 7 cells). */
export function computeWeekSecs(grid: ActivityCell[]): number {
  if (grid.length === 0) return 0;
  const tail = grid.slice(-7);
  return tail.reduce((acc, c) => acc + (c.future ? 0 : c.secs), 0);
}

/**
 * Builds a chronological daily activity array for the last `days` days (default 30 = last month),
 * ending on `now` (inclusive, no future cells).
 */
export function buildLastMonthActivity(
  sessions: PlaySession[],
  games: Game[],
  days = 30,
  now: Date = new Date()
): ActivityCell[] {
  const today = startOfLocalDay(now);
  const start = new Date(today);
  start.setDate(today.getDate() - (days - 1));

  const realByDay = new Map<string, number>();
  for (const s of sessions) {
    if (!Number.isFinite(s.started_at) || s.secs <= 0) continue;
    const key = toLocalDateKey(new Date(s.started_at * 1000));
    realByDay.set(key, (realByDay.get(key) ?? 0) + s.secs);
  }

  const approxDays = new Set<string>();
  for (const g of games) {
    const ms = parseDateLikeMs(g.last_played);
    if (ms === null) continue;
    const key = toLocalDateKey(new Date(ms));
    if (!realByDay.has(key)) {
      approxDays.add(key);
    }
  }

  const cells: ActivityCell[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = toLocalDateKey(d);
    const secs = realByDay.get(key) ?? 0;
    if (secs > 0) {
      const level: 1 | 2 | 3 | 4 =
        secs >= 10800 ? 4 : secs >= 5400 ? 3 : secs >= 1800 ? 2 : 1;
      cells.push({ dateKey: key, date: d, secs, approx: false, level, future: false });
    } else if (approxDays.has(key)) {
      cells.push({ dateKey: key, date: d, secs: 0, approx: true, level: 1, future: false });
    } else {
      cells.push({ dateKey: key, date: d, secs: 0, approx: false, level: 0, future: false });
    }
  }

  return cells;
}

/** Total recorded seconds across an activity cell list. */
export function computeActivityTotalSecs(cells: ActivityCell[]): number {
  return cells.reduce((acc, c) => acc + (c.future ? 0 : c.secs), 0);
}

export interface RecentAchievementItem {
  id: string;
  raGameId: number;
  title: string;
  description: string;
  points: number;
  badgeUrl: string | null;
  gameTitle: string;
  consoleName: string;
  hardcore: boolean;
  earnedAt: string;
  earnedAtMs: number;
}

function parseAchievementDate(raw?: string | null): { ms: number; iso: string } | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed.replace(" ", "T")}Z`
    : trimmed;
  const ms = Date.parse(normalized);
  if (!Number.isFinite(ms)) return null;
  return { ms, iso: new Date(ms).toISOString() };
}

/** Extracts the most recently unlocked RetroAchievements across all cached games. */
export function extractRecentAchievements(
  progressList: GameAchievementProgress[],
  limit = 3
): RecentAchievementItem[] {
  const items: RecentAchievementItem[] = [];

  for (const progress of progressList) {
    for (const ach of progress.achievements || []) {
      const hc = parseAchievementDate(ach.date_earned_hardcore);
      const normal = parseAchievementDate(ach.date_earned);
      const chosen = hc && normal ? (hc.ms >= normal.ms ? hc : normal) : hc || normal;
      if (!chosen) continue;

      items.push({
        id: `${progress.ra_game_id}:${ach.id}`,
        raGameId: progress.ra_game_id,
        title: ach.title,
        description: ach.description,
        points: ach.points || 0,
        badgeUrl: ach.badge_name
          ? `https://media.retroachievements.org/Badge/${ach.badge_name}.png`
          : null,
        gameTitle: progress.game_title,
        consoleName: progress.console_name,
        hardcore: Boolean(hc),
        earnedAt: chosen.iso,
        earnedAtMs: chosen.ms,
      });
    }
  }

  items.sort((a, b) => b.earnedAtMs - a.earnedAtMs);
  return items.slice(0, limit);
}

/** Localized Spanish relative day label ("hoy", "ayer", "hace 3 días", etc.). */
export function formatRelativeDay(iso: string | null | undefined, now: Date = new Date()): string {
  const ms = parseDateLikeMs(iso);
  if (ms === null) return "";
  const today = startOfLocalDay(now).getTime();
  const target = startOfLocalDay(new Date(ms)).getTime();
  const diffDays = Math.max(0, Math.round((today - target) / 86_400_000));
  if (diffDays === 0) return "hoy";
  if (diffDays === 1) return "ayer";
  if (diffDays < 14) return `hace ${diffDays} días`;
  const weeks = Math.floor(diffDays / 7);
  if (weeks < 8) return `hace ${weeks} sem.`;
  const months = Math.floor(diffDays / 30);
  return months === 1 ? "hace 1 mes" : `hace ${months} meses`;
}

/** Longest consecutive run of active days in an activity grid. */
export function computeLongestStreak(grid: ActivityCell[]): number {
  let best = 0;
  let current = 0;
  for (const cell of grid) {
    if (cell.future) continue;
    if (cell.level > 0) {
      current += 1;
      if (current > best) best = current;
    } else {
      current = 0;
    }
  }
  return best;
}

export interface BentoWeekdayStat {
  /** 0 = Lun .. 6 = Dom */
  dayIndex: number;
  label: string;
  secs: number;
  sessions: number;
}

export interface BentoTimeOfDayStat {
  id: "morning" | "afternoon" | "evening" | "night";
  label: string;
  range: string;
  secs: number;
  sessions: number;
}

export interface BentoSessionInsights {
  totalSessions: number;
  avgSessionSecs: number;
  longestSession: PlaySession | null;
  weekdays: BentoWeekdayStat[];
  timeOfDay: BentoTimeOfDayStat[];
}

const WEEKDAY_LABELS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

/** Computes session averages, longest session, weekday distribution, and time-of-day habits. */
export function computeSessionInsights(sessions: PlaySession[]): BentoSessionInsights {
  const weekdays: BentoWeekdayStat[] = WEEKDAY_LABELS.map((label, dayIndex) => ({
    dayIndex,
    label,
    secs: 0,
    sessions: 0,
  }));

  const timeOfDay: BentoTimeOfDayStat[] = [
    { id: "morning", label: "Mañana", range: "06–12h", secs: 0, sessions: 0 },
    { id: "afternoon", label: "Tarde", range: "12–19h", secs: 0, sessions: 0 },
    { id: "evening", label: "Noche", range: "19–00h", secs: 0, sessions: 0 },
    { id: "night", label: "Madrugada", range: "00–06h", secs: 0, sessions: 0 },
  ];

  let totalSessions = 0;
  let totalSecs = 0;
  let longestSession: PlaySession | null = null;

  for (const s of sessions) {
    if (!Number.isFinite(s.started_at) || s.secs <= 0) continue;
    totalSessions += 1;
    totalSecs += s.secs;
    if (!longestSession || s.secs > longestSession.secs) {
      longestSession = s;
    }

    const d = new Date(s.started_at * 1000);
    const isoDay = (d.getDay() + 6) % 7; // Mon = 0 .. Sun = 6
    weekdays[isoDay].secs += s.secs;
    weekdays[isoDay].sessions += 1;

    const hour = d.getHours();
    const bucketIdx = hour >= 6 && hour < 12 ? 0 : hour >= 12 && hour < 19 ? 1 : hour >= 19 ? 2 : 3;
    timeOfDay[bucketIdx].secs += s.secs;
    timeOfDay[bucketIdx].sessions += 1;
  }

  return {
    totalSessions,
    avgSessionSecs: totalSessions > 0 ? Math.round(totalSecs / totalSessions) : 0,
    longestSession,
    weekdays,
    timeOfDay,
  };
}

export interface BentoDecadeStat {
  decade: number;
  label: string;
  count: number;
  secs: number;
}

/** Groups games by release decade (e.g. 1980s, 1990s, 2000s, 2010s, 2020s). */
export function computeDecadeBreakdown(games: Game[]): BentoDecadeStat[] {
  const byDecade = new Map<number, { count: number; secs: number }>();
  for (const g of games) {
    const year = g.release_year;
    if (!year || year < 1970 || year > 2039) continue;
    const decade = Math.floor(year / 10) * 10;
    const cur = byDecade.get(decade) ?? { count: 0, secs: 0 };
    cur.count += 1;
    cur.secs += Math.max(0, g.play_time_secs ?? 0);
    byDecade.set(decade, cur);
  }
  return Array.from(byDecade.entries())
    .map(([decade, v]) => ({
      decade,
      label: `${decade}s`,
      count: v.count,
      secs: v.secs,
    }))
    .sort((a, b) => a.decade - b.decade);
}

export interface BentoAchievementGameProgress {
  raGameId: number;
  gameTitle: string;
  consoleName: string;
  iconUrl: string;
  unlocked: number;
  total: number;
  completionPct: number;
}

/** Extracts games with achievements in progress (1%..99%) closest to 100% completion. */
export function extractClosestAchievements(
  progressList: GameAchievementProgress[],
  limit = 4
): BentoAchievementGameProgress[] {
  return progressList
    .filter((p) => p.total > 0 && p.unlocked > 0 && p.unlocked < p.total)
    .map((p) => ({
      raGameId: p.ra_game_id,
      gameTitle: p.game_title,
      consoleName: p.console_name,
      iconUrl: p.icon_url,
      unlocked: p.unlocked,
      total: p.total,
      completionPct: Math.min(99, Math.round((p.unlocked / p.total) * 100)),
    }))
    .sort((a, b) => b.completionPct - a.completionPct || b.unlocked - a.unlocked)
    .slice(0, limit);
}

/** Computes total earned RetroAchievements points and mastered (100%) game count. */
export function computeAchievementTotals(progressList: GameAchievementProgress[]): {
  earnedPoints: number;
  masteredCount: number;
} {
  let earnedPoints = 0;
  let masteredCount = 0;
  for (const p of progressList) {
    if (p.total > 0 && p.unlocked >= p.total) {
      masteredCount += 1;
    }
    for (const ach of p.achievements || []) {
      if (ach.date_earned || ach.date_earned_hardcore) {
        earnedPoints += ach.points || 0;
      }
    }
  }
  return { earnedPoints, masteredCount };
}

export interface BentoDayGameEntry {
  game: Game;
  secs: number;
  sessions: number;
  approx: boolean;
}

export interface BentoDayActivityDetail {
  dateKey: string;
  totalSecs: number;
  games: BentoDayGameEntry[];
  achievements: RecentAchievementItem[];
}

/**
 * Indexes per-day activity (games played with durations + unlocked RetroAchievements)
 * keyed by local `YYYY-MM-DD` date string so calendar cells can show rich breakdowns.
 */
export function buildDayActivityMap(
  sessions: PlaySession[],
  games: Game[],
  achProgress: GameAchievementProgress[]
): Map<string, BentoDayActivityDetail> {
  const gamesById = new Map<string, Game>();
  for (const g of games) gamesById.set(g.id, g);

  const byDay = new Map<
    string,
    {
      totalSecs: number;
      gamesMap: Map<string, BentoDayGameEntry>;
      achievements: RecentAchievementItem[];
    }
  >();

  const getOrCreate = (key: string) => {
    let entry = byDay.get(key);
    if (!entry) {
      entry = { totalSecs: 0, gamesMap: new Map(), achievements: [] };
      byDay.set(key, entry);
    }
    return entry;
  };

  for (const s of sessions) {
    if (!Number.isFinite(s.started_at) || s.secs <= 0) continue;
    const key = toLocalDateKey(new Date(s.started_at * 1000));
    const day = getOrCreate(key);
    day.totalSecs += s.secs;
    const game = gamesById.get(s.game_id);
    if (!game) continue;
    const existing = day.gamesMap.get(game.id);
    if (existing) {
      existing.secs += s.secs;
      existing.sessions += 1;
      existing.approx = false;
    } else {
      day.gamesMap.set(game.id, {
        game,
        secs: s.secs,
        sessions: 1,
        approx: false,
      });
    }
  }

  for (const g of games) {
    const ms = parseDateLikeMs(g.last_played);
    if (ms === null) continue;
    const key = toLocalDateKey(new Date(ms));
    const day = getOrCreate(key);
    if (!day.gamesMap.has(g.id)) {
      day.gamesMap.set(g.id, {
        game: g,
        secs: 0,
        sessions: 0,
        approx: true,
      });
    }
  }

  for (const progress of achProgress) {
    for (const ach of progress.achievements || []) {
      const hc = parseAchievementDate(ach.date_earned_hardcore);
      const normal = parseAchievementDate(ach.date_earned);
      const chosen = hc && normal ? (hc.ms >= normal.ms ? hc : normal) : hc || normal;
      if (!chosen) continue;

      const key = toLocalDateKey(new Date(chosen.ms));
      const day = getOrCreate(key);
      day.achievements.push({
        id: `${progress.ra_game_id}:${ach.id}`,
        raGameId: progress.ra_game_id,
        title: ach.title,
        description: ach.description,
        points: ach.points || 0,
        badgeUrl: ach.badge_name
          ? `https://media.retroachievements.org/Badge/${ach.badge_name}.png`
          : null,
        gameTitle: progress.game_title,
        consoleName: progress.console_name,
        hardcore: Boolean(hc),
        earnedAt: chosen.iso,
        earnedAtMs: chosen.ms,
      });
    }
  }

  const result = new Map<string, BentoDayActivityDetail>();
  for (const [dateKey, raw] of byDay.entries()) {
    const dayGames = Array.from(raw.gamesMap.values()).sort(
      (a, b) =>
        b.secs - a.secs ||
        Number(a.approx) - Number(b.approx) ||
        getGameTitle(a.game).localeCompare(getGameTitle(b.game))
    );
    raw.achievements.sort((a, b) => b.earnedAtMs - a.earnedAtMs);
    result.set(dateKey, {
      dateKey,
      totalSecs: raw.totalSecs,
      games: dayGames,
      achievements: raw.achievements,
    });
  }

  return result;
}
