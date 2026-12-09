import { describe, it, expect } from "vitest";
import type { Game, GameAchievementProgress, PlaySession } from "../../../types";
import {
  buildActivityGrid,
  buildLastMonthActivity,
  computeActivityTotalSecs,
  computeBentoStats,
  computeStreak,
  computeWeekSecs,
  extractRecentAchievements,
  formatPlayTimeHours,
  formatRelativeDay,
  getGreetingByHour,
} from "../bentoUtils";

function makeGame(overrides: Partial<Game>): Game {
  return {
    id: "g1",
    name: "Test Game",
    display_name: null,
    platform: "PS2",
    rom_path: "/roms/test.iso",
    core_name: "pcsx2",
    cover_path: null,
    favorite: false,
    last_played: null,
    genre: "Action",
    play_time_secs: 0,
    ...overrides,
  };
}

describe("bentoUtils", () => {
  it("formats play time hours and minutes cleanly", () => {
    expect(formatPlayTimeHours(0)).toBe("0h");
    expect(formatPlayTimeHours(1800)).toBe("30m");
    expect(formatPlayTimeHours(3600)).toBe("1h");
    expect(formatPlayTimeHours(5400)).toBe("1.5h");
    expect(formatPlayTimeHours(360000)).toBe("100h");
  });

  it("returns localized Spanish greeting by hour", () => {
    expect(getGreetingByHour(9)).toBe("Buenos días");
    expect(getGreetingByHour(15)).toBe("Buenas tardes");
    expect(getGreetingByHour(22)).toBe("Buenas noches");
  });

  it("computes total hours, percentages, and platform breakdown accurately", () => {
    const games: Game[] = [
      makeGame({ id: "1", name: "Elden Ring", platform: "PC", play_time_secs: 7200, favorite: true }),
      makeGame({ id: "2", name: "Super Mario World", platform: "SNES", play_time_secs: 3600 }),
      makeGame({ id: "3", name: "Chrono Trigger", platform: "SNES", play_time_secs: 0 }),
    ];

    const stats = computeBentoStats(games);
    expect(stats.totalSecs).toBe(10800);
    expect(stats.totalHoursLabel).toBe("3h");
    expect(stats.playedCount).toBe(2);
    expect(stats.favoritesCount).toBe(1);
    expect(stats.totalGames).toBe(3);
    expect(stats.topGames[0].game.id).toBe("1");
    expect(stats.topGames[0].percent).toBe(67);
    expect(stats.topGames[1].game.id).toBe("2");
    expect(stats.topGames[1].percent).toBe(33);
    expect(stats.platformBreakdown[0].platform).toBe("PC");
    expect(stats.platformBreakdown[1]).toEqual({ platform: "SNES", count: 2, secs: 3600 });
  });

  it("builds hybrid activity grid with real sessions and last_played fallback", () => {
    // Fixed Wednesday 2026-06-10 15:00 local
    const now = new Date(2026, 5, 10, 15, 0, 0);
    const todayUnix = Math.floor(new Date(2026, 5, 10, 12, 0, 0).getTime() / 1000);
    const yesterdayUnix = Math.floor(new Date(2026, 5, 9, 18, 0, 0).getTime() / 1000);

    const sessions: PlaySession[] = [
      { game_id: "1", started_at: todayUnix, secs: 7200 }, // 2h -> level 3
      { game_id: "2", started_at: yesterdayUnix, secs: 1200 }, // 20m -> level 1
    ];
    const games: Game[] = [
      makeGame({ id: "1", last_played: new Date(2026, 5, 10, 12, 0, 0).toISOString() }),
      makeGame({ id: "3", last_played: new Date(2026, 5, 8, 20, 0, 0).toISOString() }), // Monday fallback
    ];

    const grid = buildActivityGrid(sessions, games, 4, now);
    expect(grid).toHaveLength(28);

    const mon = grid.find((c) => c.dateKey === "2026-06-08")!;
    const tue = grid.find((c) => c.dateKey === "2026-06-09")!;
    const wed = grid.find((c) => c.dateKey === "2026-06-10")!;
    const thu = grid.find((c) => c.dateKey === "2026-06-11")!;

    expect(mon.approx).toBe(true);
    expect(mon.level).toBe(1);
    expect(tue.approx).toBe(false);
    expect(tue.level).toBe(1);
    expect(wed.approx).toBe(false);
    expect(wed.level).toBe(3);
    expect(thu.future).toBe(true);

    expect(computeStreak(grid)).toBe(3);
    expect(computeWeekSecs(grid)).toBe(8400);
  });

  it("handles streaks with a gap and formats relative Spanish days", () => {
    const now = new Date(2026, 5, 10, 15, 0, 0);
    const twoDaysAgoUnix = Math.floor(new Date(2026, 5, 8, 12, 0, 0).getTime() / 1000);
    const grid = buildActivityGrid(
      [{ game_id: "1", started_at: twoDaysAgoUnix, secs: 3600 }],
      [],
      2,
      now
    );
    // Neither today nor yesterday has activity -> streak is 0
    expect(computeStreak(grid)).toBe(0);

    expect(formatRelativeDay(new Date(2026, 5, 10, 9, 0, 0).toISOString(), now)).toBe("hoy");
    expect(formatRelativeDay(new Date(2026, 5, 9, 22, 0, 0).toISOString(), now)).toBe("ayer");
    expect(formatRelativeDay(new Date(2026, 5, 7, 10, 0, 0).toISOString(), now)).toBe("hace 3 días");
    expect(formatRelativeDay(String(Math.floor(new Date(2026, 5, 9, 12, 0, 0).getTime() / 1000)), now)).toBe("ayer");
  });

  it("computes localized genre breakdown sorted by playtime and count", () => {
    const games: Game[] = [
      makeGame({ id: "1", genre: "Action / RPG", play_time_secs: 7200 }),
      makeGame({ id: "2", genre: "Platformer, Action", play_time_secs: 3600 }),
      makeGame({ id: "3", genre: "Racing", play_time_secs: 1800 }),
      makeGame({ id: "4", genre: null, play_time_secs: 500 }),
    ];

    const stats = computeBentoStats(games);
    expect(stats.genreBreakdown[0]).toEqual({ genre: "Acción", count: 2, secs: 10800 });
    expect(stats.genreBreakdown[1]).toEqual({ genre: "RPG", count: 1, secs: 7200 });
    expect(stats.genreBreakdown[2]).toEqual({ genre: "Plataformas", count: 1, secs: 3600 });
    expect(stats.genreBreakdown[3]).toEqual({ genre: "Carreras", count: 1, secs: 1800 });
  });

  it("builds a 30-day last-month activity strip with no future cells", () => {
    const now = new Date(2026, 5, 10, 15, 0, 0);
    const todayUnix = Math.floor(new Date(2026, 5, 10, 10, 0, 0).getTime() / 1000);
    const tenDaysAgoUnix = Math.floor(new Date(2026, 4, 31, 18, 0, 0).getTime() / 1000);

    const cells = buildLastMonthActivity(
      [
        { game_id: "1", started_at: todayUnix, secs: 3600 },
        { game_id: "2", started_at: tenDaysAgoUnix, secs: 1800 },
      ],
      [makeGame({ id: "3", last_played: new Date(2026, 5, 5, 12, 0, 0).toISOString() })],
      30,
      now
    );

    expect(cells).toHaveLength(30);
    expect(cells.every((c) => !c.future)).toBe(true);
    expect(cells[cells.length - 1].dateKey).toBe("2026-06-10");
    expect(cells[cells.length - 1].level).toBe(2);
    expect(cells.find((c) => c.dateKey === "2026-06-05")?.approx).toBe(true);
    expect(computeActivityTotalSecs(cells)).toBe(5400);
  });

  it("extracts the latest 3 unlocked achievements across games", () => {
    const progress: GameAchievementProgress[] = [
      {
        ra_game_id: 1,
        game_title: "Super Mario World",
        console_name: "SNES",
        icon_url: "",
        total: 3,
        unlocked: 2,
        unlocked_hc: 1,
        completion_pct: 66,
        achievements: [
          {
            id: 10,
            title: "First Yoshi",
            description: "Ride Yoshi",
            points: 5,
            badge_name: "1001",
            date_earned: "2026-06-08 14:00:00",
            date_earned_hardcore: null,
          },
          {
            id: 11,
            title: "Locked One",
            description: "Not earned",
            points: 10,
            badge_name: "1002",
            date_earned: null,
            date_earned_hardcore: null,
          },
          {
            id: 12,
            title: "Bowser Defeated",
            description: "Beat Bowser",
            points: 25,
            badge_name: "1003",
            date_earned: "2026-06-09 12:00:00",
            date_earned_hardcore: "2026-06-10 09:30:00",
          },
        ],
      },
      {
        ra_game_id: 2,
        game_title: "Chrono Trigger",
        console_name: "SNES",
        icon_url: "",
        total: 2,
        unlocked: 2,
        unlocked_hc: 0,
        completion_pct: 100,
        achievements: [
          {
            id: 20,
            title: "Time Gate",
            description: "Enter the portal",
            points: 5,
            badge_name: "2001",
            date_earned: "2026-06-09 20:00:00",
            date_earned_hardcore: null,
          },
          {
            id: 21,
            title: "Older Badge",
            description: "Way earlier",
            points: 5,
            badge_name: "2002",
            date_earned: "2026-05-01 08:00:00",
            date_earned_hardcore: null,
          },
        ],
      },
    ];

    const latest = extractRecentAchievements(progress, 3);
    expect(latest).toHaveLength(3);
    expect(latest.map((a) => a.title)).toEqual(["Bowser Defeated", "Time Gate", "First Yoshi"]);
    expect(latest[0].hardcore).toBe(true);
    expect(latest[0].badgeUrl).toBe("https://media.retroachievements.org/Badge/1003.png");
  });
});
