import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Game } from "../../types";

vi.mock("../tauri", () => ({
  getCoverUrl: (p: string | null | undefined) => (p ? `asset://localhost/${p}` : ""),
  findGameVideo: vi.fn(async () => null),
}));

import { findGameVideo } from "../tauri";
import {
  getGameAssetUrl,
  getGameFallbackImageUrl,
  invalidateGameAsset,
  resetGameAssetCaches,
  resolveSharedGameVideoUrl,
  setCachedGameVideo,
} from "../gameAssets";

function makeGame(overrides: Partial<Game> = {}): Game {
  return {
    id: "g-smash",
    name: "Super Smash Bros. Ultimate",
    display_name: "Super Smash Bros. Ultimate",
    platform: "SWITCH",
    rom_path: "/roms/smash.nsp",
    core_name: "eden",
    cover_path: "thumbnails/smash.png",
    hero_path: "heroes/smash.png",
    logo_path: "logos/smash.png",
    favorite: false,
    last_played: null,
    genre: "Fighting",
    ...overrides,
  };
}

describe("gameAssets", () => {
  beforeEach(() => {
    resetGameAssetCaches();
    vi.clearAllMocks();
  });

  it("resolves cover, hero, logo and fallback URLs consistently", () => {
    const game = makeGame();
    expect(getGameAssetUrl(game, "cover")).toBe("asset://localhost/thumbnails/smash.png");
    expect(getGameAssetUrl(game, "hero")).toBe("asset://localhost/heroes/smash.png");
    expect(getGameAssetUrl(game, "logo")).toBe("asset://localhost/logos/smash.png");
    expect(getGameFallbackImageUrl(game, "cover")).toBe("asset://localhost/heroes/smash.png");

    const heroOnly = makeGame({ cover_path: null });
    expect(getGameAssetUrl(heroOnly, "cover", true)).toBe("asset://localhost/heroes/smash.png");
    expect(getGameAssetUrl(heroOnly, "cover", false)).toBeNull();
  });

  it("appends cache-busting version after invalidation", () => {
    const game = makeGame();
    expect(getGameAssetUrl(game, "cover")).toBe("asset://localhost/thumbnails/smash.png");

    invalidateGameAsset(game.id, "cover");
    expect(getGameAssetUrl(game, "cover")).toBe("asset://localhost/thumbnails/smash.png?v=1");
  });

  it("caches and invalidates shared gameplay video URLs", async () => {
    const mockFind = vi.mocked(findGameVideo);
    mockFind.mockResolvedValueOnce(null);

    const game = makeGame({ video_path: null });
    expect(await resolveSharedGameVideoUrl(game)).toBeNull();
    expect(mockFind).toHaveBeenCalledTimes(1);

    // Cached null avoids duplicate calls
    expect(await resolveSharedGameVideoUrl(game)).toBeNull();
    expect(mockFind).toHaveBeenCalledTimes(1);

    // Setting a new video updates cache immediately with version bump
    const updated = setCachedGameVideo(game.id, "videos/smash.mp4");
    expect(updated).toBe("asset://localhost/videos/smash.mp4?v=1");
    expect(await resolveSharedGameVideoUrl(game)).toBe("asset://localhost/videos/smash.mp4?v=1");
  });
});
