import { describe, expect, it } from "vitest";
import type { Game } from "../../../types";
import {
  buildPaginationItems,
  filterAndSortLibraryGames,
  paginateLibraryGames,
} from "../BentoLibrarySubView";

function makeGame(overrides: Partial<Game> & { id: string }): Game {
  return {
    name: overrides.id,
    display_name: null,
    platform: "SNES",
    rom_path: `/roms/${overrides.id}.sfc`,
    core_name: "snes9x",
    cover_path: null,
    favorite: false,
    last_played: null,
    genre: null,
    play_time_secs: 0,
    ...overrides,
  };
}

describe("BentoLibrarySubView filtering and pagination", () => {
  it("filters games by platform, normalized genre, status tab, and search query", () => {
    const games: Game[] = [
      makeGame({ id: "g1", name: "Super Metroid", platform: "SNES", genre: "Action", favorite: true }),
      makeGame({ id: "g2", name: "Chrono Trigger", platform: "SNES", genre: "RPG", favorite: true }),
      makeGame({ id: "g3", name: "Metal Slug", platform: "Arcade", genre: "Action", favorite: false }),
      makeGame({ id: "g4", name: "Zelda", platform: "SNES", genre: "action", favorite: false }),
    ];

    const byGenre = filterAndSortLibraryGames(games, {
      filter: "all",
      platform: "SNES",
      genre: "action",
      sort: "name",
    });
    expect(byGenre.map((g) => g.id)).toEqual(["g1", "g4"]);

    const favAction = filterAndSortLibraryGames(games, {
      filter: "favorites",
      platform: "all",
      genre: "action",
      sort: "name",
    });
    expect(favAction.map((g) => g.id)).toEqual(["g1"]);

    const searched = filterAndSortLibraryGames(games, {
      filter: "all",
      platform: "all",
      genre: "all",
      sort: "name",
      searchQuery: "chrono",
    });
    expect(searched.map((g) => g.id)).toEqual(["g2"]);
  });

  it("paginates in chunks of 25, 50, 100 and bypasses pagination when showAll is enabled", () => {
    const games = Array.from({ length: 120 }, (_, i) =>
      makeGame({ id: `game-${String(i + 1).padStart(3, "0")}` })
    );

    const p1Size25 = paginateLibraryGames(games, 1, 25, false);
    expect(p1Size25.totalPages).toBe(5);
    expect(p1Size25.visible).toHaveLength(25);
    expect(p1Size25.startIdx).toBe(0);

    const p2Size50 = paginateLibraryGames(games, 2, 50, false);
    expect(p2Size50.totalPages).toBe(3);
    expect(p2Size50.visible).toHaveLength(50);
    expect(p2Size50.startIdx).toBe(50);

    const p2Size100 = paginateLibraryGames(games, 2, 100, false);
    expect(p2Size100.totalPages).toBe(2);
    expect(p2Size100.visible).toHaveLength(20);

    const allMode = paginateLibraryGames(games, 3, 25, true);
    expect(allMode.totalPages).toBe(1);
    expect(allMode.safePage).toBe(1);
    expect(allMode.visible).toHaveLength(120);
  });

  it("builds compact pagination items with ellipsis for many pages", () => {
    expect(buildPaginationItems(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(buildPaginationItems(5, 10)).toEqual([1, "ellipsis", 4, 5, 6, "ellipsis", 10]);
  });
});
