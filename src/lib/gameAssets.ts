import { useSyncExternalStore } from "react";
import type { Game } from "../types";
import { findGameVideo, getCoverUrl } from "./tauri";

export type GameAssetKind = "cover" | "hero" | "logo" | "video";

const assetVersions = new Map<string, number>();
const videoUrlCache = new Map<string, string | null>();
const listeners = new Set<() => void>();
let globalVersion = 0;

function emitChange() {
  globalVersion += 1;
  for (const fn of listeners) {
    fn();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getGlobalSnapshot() {
  return globalVersion;
}

/**
 * React hook that re-renders a component when any game asset (or a specific gameId)
 * is invalidated across views (Bento, HyperSpin, Classic).
 */
export function useAssetVersion(gameId?: string): number {
  return useSyncExternalStore(
    subscribe,
    () => (gameId ? assetVersions.get(gameId) ?? 0 : getGlobalSnapshot()),
    () => 0
  );
}

/** Bumps the cache-busting version for a game and optionally clears its cached video URL. */
export function invalidateGameAsset(gameId: string, kind?: GameAssetKind): void {
  const next = (assetVersions.get(gameId) ?? 0) + 1;
  assetVersions.set(gameId, next);
  if (!kind || kind === "video") {
    videoUrlCache.delete(gameId);
  }
  emitChange();
}

/** Directly sets the resolved video path in the shared cache and notifies subscribers. */
export function setCachedGameVideo(gameId: string, videoPath: string | null): string | null {
  const next = (assetVersions.get(gameId) ?? 0) + 1;
  assetVersions.set(gameId, next);
  const url = videoPath ? appendVersion(getCoverUrl(videoPath), next) : null;
  videoUrlCache.set(gameId, url);
  emitChange();
  return url;
}

/** Clears internal caches (used in unit tests). */
export function resetGameAssetCaches(): void {
  assetVersions.clear();
  videoUrlCache.clear();
  globalVersion = 0;
}

function appendVersion(url: string, version: number): string {
  if (!url || version <= 0) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}v=${version}`;
}

/**
 * Unified image URL resolver for cover, hero, or logo with optional fallback
 * and automatic cache-busting when assets are updated from any view.
 */
export function getGameAssetUrl(
  game: Game,
  kind: "cover" | "hero" | "logo",
  allowFallback = true
): string | null {
  let rawPath: string | null | undefined;
  if (kind === "cover") {
    rawPath = allowFallback ? game.cover_path || game.hero_path : game.cover_path;
  } else if (kind === "hero") {
    rawPath = allowFallback ? game.hero_path || game.cover_path : game.hero_path;
  } else {
    rawPath = game.logo_path;
  }
  if (!rawPath) return null;
  const base = getCoverUrl(rawPath);
  if (!base) return null;
  const ver = assetVersions.get(game.id) ?? 0;
  return appendVersion(base, ver);
}

/** Secondary fallback URL when primary image fails to load (cover <-> hero). */
export function getGameFallbackImageUrl(
  game: Game,
  primaryKind: "cover" | "hero"
): string | null {
  const altPath = primaryKind === "cover" ? game.hero_path : game.cover_path;
  const primaryPath = primaryKind === "cover" ? game.cover_path : game.hero_path;
  if (!altPath || altPath === primaryPath) return null;
  const base = getCoverUrl(altPath);
  if (!base) return null;
  const ver = assetVersions.get(game.id) ?? 0;
  return appendVersion(base, ver);
}

/** Shared gameplay video resolver with automatic invalidation across all views. */
export async function resolveSharedGameVideoUrl(
  game: Game,
  bypassCache = false
): Promise<string | null> {
  const ver = assetVersions.get(game.id) ?? 0;
  if (game.video_path && !bypassCache) {
    const url = appendVersion(getCoverUrl(game.video_path), ver);
    videoUrlCache.set(game.id, url);
    return url;
  }
  if (!bypassCache && videoUrlCache.has(game.id)) {
    return videoUrlCache.get(game.id) ?? null;
  }
  try {
    const found = await findGameVideo(game.rom_path, game.id);
    const url = found ? appendVersion(getCoverUrl(found), ver) : null;
    videoUrlCache.set(game.id, url);
    return url;
  } catch {
    videoUrlCache.set(game.id, null);
    return null;
  }
}

// Keep shared cache synchronized when HyperSpin, Classic, or Bento updates a video
if (typeof window !== "undefined") {
  window.addEventListener("game-video-updated", (ev: Event) => {
    const detail = (ev as CustomEvent<{ gameId?: string; videoPath?: string | null }>).detail;
    if (!detail?.gameId) return;
    if (detail.videoPath) {
      setCachedGameVideo(detail.gameId, detail.videoPath);
    } else {
      invalidateGameAsset(detail.gameId, "video");
    }
  });
}
