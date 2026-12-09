import type { Game, GameAchievementProgress, PlaySession } from "../../types";
import { getGameAssetUrl, resolveSharedGameVideoUrl } from "../../lib/gameAssets";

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
  fighting: "Lucha",
  sports: "Deportes",
  puzzle: "Puzle",
  shooter: "Disparos",
  strategy: "Estrategia",
  simulation: "Simulación",
  rpg: "RPG",
  roleplaying: "Rol",
  "role-playing": "Rol",
  horror: "Terror",
  arcade: "Arcade",
  stealth: "Sigilo",
  sandbox: "Sandbox",
  survival: "Supervivencia",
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
      ? sortedByTime.slice(0, 5)
      : [...games].filter((g) => g.favorite).slice(0, 5).length > 0
        ? [...games].filter((g) => g.favorite).slice(0, 5)
        : games.slice(0, 5);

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

function parseDateLikeMs(raw?: string | null): number | null {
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
