import { invoke } from "@tauri-apps/api/core";
import type { Game, GameAchievementProgress } from "../types";
import type { SyncedAchievementSummary } from "../types/social";
import { supabase } from "./supabase";
import { getCoverUrl } from "./tauri";

export interface SanitizedCloudGameRow {
  user_id: string;
  game_key: string;
  title: string;
  platform: string;
  cover_url: string | null;
  is_favorite: boolean;
  play_time_secs: number;
  last_played_at: string | null;
  updated_at: string;
}

/**
 * Generates a stable cross-user key from platform + title so two friends
 * owning the same game match cleanly for "En común" indicators.
 */
export function buildGameKey(platform: string, title: string): string {
  const norm = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  return `${norm(platform || "unknown")}::${norm(title || "untitled")}`.slice(0, 140);
}

/**
 * Parses local `last_played` values into Unix epoch milliseconds.
 * Handles Rust's Unix-seconds strings (e.g. "1732900000"), millisecond strings,
 * and ISO/SQL date strings (e.g. "2026-11-29 19:20:00" or "2026-11-29T19:20:00Z").
 */
export function parseLastPlayedMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num <= 0) return null;
    return num < 1e12 ? Math.round(num * 1000) : Math.round(num);
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Parses local last_played strings into ISO timestamps when valid, else null.
 */
function parseIsoTimestamp(raw: string | null | undefined): string | null {
  const ms = parseLastPlayedMs(raw);
  if (ms === null) return null;
  return new Date(ms).toISOString();
}

/**
 * Strips all local filesystem paths and private fields, keeping strictly
 * public game metadata safe for cloud storage.
 */
export function sanitizeGameForCloud(
  userId: string,
  game: Game,
  existingCoverUrl?: string | null,
): SanitizedCloudGameRow {
  const title = (game.display_name || game.name || "Untitled").trim();
  const platform = (game.platform || "Unknown").trim();
  const game_key = buildGameKey(platform, title);

  const remoteCover =
    game.cover_path && /^https?:\/\//i.test(game.cover_path)
      ? game.cover_path
      : existingCoverUrl ?? null;

  return {
    user_id: userId,
    game_key,
    title: title.slice(0, 140),
    platform: platform.slice(0, 60),
    cover_url: remoteCover,
    is_favorite: Boolean(game.favorite),
    play_time_secs: Math.max(0, Math.floor(game.play_time_secs ?? 0)),
    last_played_at: parseIsoTimestamp(game.last_played),
    updated_at: new Date().toISOString(),
  };
}

async function loadImageToWebP(srcUrl: string, maxW = 220): Promise<Blob | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const scale = img.width > maxW ? maxW / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob((blob) => resolve(blob), "image/webp", 0.8);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = srcUrl;
  });
}

/**
 * Compresses a local cover or hero image to a lightweight WebP thumbnail
 * in an offscreen canvas for fast friend-profile browsing.
 */
async function compressCoverToWebP(localImagePath: string, maxW = 220): Promise<Blob | null> {
  if (typeof document === "undefined" || !localImagePath) return null;

  const assetUrl = getCoverUrl(localImagePath);
  if (assetUrl) {
    const blob = await loadImageToWebP(assetUrl, maxW);
    if (blob) return blob;
  }

  // Fallback via Rust data URI if asset protocol blocks canvas export
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    try {
      const dataUri = await invoke<string | null>("get_cover_data_uri", { path: localImagePath });
      if (dataUri) {
        return await loadImageToWebP(dataUri, maxW);
      }
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Returns the public Supabase Storage URL for a user's synced widescreen hero
 * image for a given game_key.
 */
export function getCloudHeroUrl(userId: string, gameKey: string): string | null {
  if (!supabase || !userId || !gameKey) return null;
  const safeFileName = gameKey.replace(/[^a-z0-9_-]/gi, "_");
  const { data } = supabase.storage.from("covers").getPublicUrl(`${userId}/${safeFileName}__hero.webp`);
  return data?.publicUrl ?? null;
}

const uploadedCoverCache = new Set<string>();
const uploadedHeroCache = new Set<string>();
let coverSyncInFlight = false;

/**
 * Syncs the user's sanitized library metadata to Supabase in chunks, then
 * uploads compressed WebP thumbnails in the background for games lacking a cloud cover.
 */
export async function syncLibraryToCloud(userId: string, games: Game[]): Promise<void> {
  if (!supabase || !userId || games.length === 0) return;

  // Fetch existing cloud cover URLs so we don't overwrite uploaded WebP covers
  const { data: existingRows } = await supabase
    .from("user_library_games")
    .select("game_key, cover_url")
    .eq("user_id", userId);

  const existingCoverMap = new Map<string, string | null>();
  if (existingRows) {
    for (const r of existingRows) {
      existingCoverMap.set(r.game_key, r.cover_url);
      if (r.cover_url) {
        uploadedCoverCache.add(`${userId}:${r.game_key}`);
      }
    }
  }

  // Deduplicate by game_key (keep entry with highest play time)
  const deduped = new Map<
    string,
    { row: SanitizedCloudGameRow; localCover: string | null; localHero: string | null }
  >();
  for (const game of games) {
    const key = buildGameKey(game.platform, game.display_name || game.name);
    const row = sanitizeGameForCloud(userId, game, existingCoverMap.get(key) ?? null);
    const prev = deduped.get(key);
    if (!prev || row.play_time_secs >= prev.row.play_time_secs) {
      deduped.set(key, {
        row,
        localCover: game.cover_path && !/^https?:\/\//i.test(game.cover_path) ? game.cover_path : null,
        localHero: game.hero_path && !/^https?:\/\//i.test(game.hero_path) ? game.hero_path : null,
      });
    }
  }

  const allRows = Array.from(deduped.values()).map((v) => v.row);
  const CHUNK_SIZE = 100;
  for (let i = 0; i < allRows.length; i += CHUNK_SIZE) {
    const chunk = allRows.slice(i, i + CHUNK_SIZE);
    await supabase
      .from("user_library_games")
      .upsert(chunk, { onConflict: "user_id,game_key" });
  }

  // Upload widescreen WebP hero for top recently played games so friends see the exact same hovercard banner
  const recentHeroes = Array.from(deduped.values())
    .filter((entry) => entry.localHero && entry.row.last_played_at)
    .sort((a, b) => Date.parse(b.row.last_played_at || "") - Date.parse(a.row.last_played_at || ""))
    .slice(0, 5);

  for (const entry of recentHeroes) {
    const cacheKey = `${userId}:${entry.row.game_key}`;
    if (!entry.localHero || uploadedHeroCache.has(cacheKey)) continue;
    const blob = await compressCoverToWebP(entry.localHero, 640);
    if (!blob) continue;
    const safeFileName = entry.row.game_key.replace(/[^a-z0-9_-]/gi, "_");
    const heroStoragePath = `${userId}/${safeFileName}__hero.webp`;
    const { error: heroErr } = await supabase.storage
      .from("covers")
      .upload(heroStoragePath, blob, {
        contentType: "image/webp",
        upsert: true,
      });
    if (!heroErr) {
      uploadedHeroCache.add(cacheKey);
    }
  }

  // Background cover upload for ALL missing covers in throttled parallel batches
  if (coverSyncInFlight) return;
  coverSyncInFlight = true;

  try {
    const missingCovers = Array.from(deduped.values()).filter(
      (entry) =>
        !entry.row.cover_url &&
        entry.localCover &&
        !uploadedCoverCache.has(`${userId}:${entry.row.game_key}`),
    );

    // Prioritize recently played and favorite games first
    missingCovers.sort((a, b) => {
      const aScore = (a.row.last_played_at ? 2 : 0) + (a.row.is_favorite ? 1 : 0);
      const bScore = (b.row.last_played_at ? 2 : 0) + (b.row.is_favorite ? 1 : 0);
      return bScore - aScore;
    });

    const CONCURRENCY = 6;
    for (let i = 0; i < missingCovers.length; i += CONCURRENCY) {
      const slice = missingCovers.slice(i, i + CONCURRENCY);
      const updatedRows: SanitizedCloudGameRow[] = [];

      await Promise.all(
        slice.map(async (entry) => {
          if (!entry.localCover || !supabase) return;
          const blob = await compressCoverToWebP(entry.localCover);
          if (!blob) return;

          const safeFileName = entry.row.game_key.replace(/[^a-z0-9_-]/gi, "_");
          const storagePath = `${userId}/${safeFileName}.webp`;
          const { error: uploadErr } = await supabase.storage
            .from("covers")
            .upload(storagePath, blob, {
              contentType: "image/webp",
              upsert: true,
            });

          if (!uploadErr) {
            const { data: pub } = supabase.storage.from("covers").getPublicUrl(storagePath);
            if (pub?.publicUrl) {
              uploadedCoverCache.add(`${userId}:${entry.row.game_key}`);
              updatedRows.push({
                ...entry.row,
                cover_url: pub.publicUrl,
                updated_at: new Date().toISOString(),
              });
            }
          }
        }),
      );

      if (updatedRows.length > 0) {
        await supabase
          .from("user_library_games")
          .upsert(updatedRows, { onConflict: "user_id,game_key" });
      }
    }
  } finally {
    coverSyncInFlight = false;
  }
}

export function mapProgressToAchievementSummary(
  progress: GameAchievementProgress,
): SyncedAchievementSummary {
  const earnedPoints = (progress.achievements || []).reduce((acc, ach) => {
    if (ach.date_earned || ach.date_earned_hardcore) {
      return acc + (ach.points || 0);
    }
    return acc;
  }, 0);

  return {
    ra_game_id: progress.ra_game_id,
    game_title: progress.game_title,
    console_name: progress.console_name,
    icon_url: progress.icon_url || null,
    total: progress.total,
    unlocked: progress.unlocked,
    unlocked_hc: progress.unlocked_hc,
    completion_pct: progress.completion_pct,
    total_points: earnedPoints,
  };
}

/**
 * Syncs locally cached RetroAchievements summaries to Supabase.
 */
export async function syncAchievementsToCloud(userId: string): Promise<void> {
  if (!supabase || !userId) return;
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;

  try {
    const cached = await invoke<GameAchievementProgress[]>("get_cached_achievements_summary");
    if (!cached || cached.length === 0) return;

    const earnedOnly = cached.filter((item) => item.unlocked > 0);
    if (earnedOnly.length === 0) return;

    const rows = earnedOnly.map((item) => ({
      user_id: userId,
      ...mapProgressToAchievementSummary(item),
      updated_at: new Date().toISOString(),
    }));

    await supabase
      .from("user_game_achievements")
      .upsert(rows, { onConflict: "user_id,ra_game_id" });
  } catch {
    // Non-fatal: achievements sync will retry on next launch/exit
  }
}
