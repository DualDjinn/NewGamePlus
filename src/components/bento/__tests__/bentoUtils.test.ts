import { describe, it, expect } from "vitest";
import type { Game, GameAchievementProgress, PlaySession } from "../../../types";
import {
  buildActivityGrid,
  buildDayActivityMap,
  buildLastMonthActivity,
  computeAchievementTotals,
  computeActivityTotalSecs,
  computeBentoStats,
  computeDecadeBreakdown,
  computeLongestStreak,
  computeSessionInsights,
  computeStreak,
  computeWeekSecs,
  extractClosestAchievements,
  extractRecentAchievements,
  formatPlayTimeHours,
  formatRelativeDay,
  getBentoMultiplayerInfo,
  getGreetingByHour,
  parseDateLikeMs,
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
      makeGame({ id: "3", genre: "Racing / Driving", play_time_secs: 1800 }),
      makeGame({ id: "4", genre: null, play_time_secs: 500 }),
    ];

    const stats = computeBentoStats(games);
    expect(stats.genreBreakdown[0]).toEqual({ genre: "Acción", count: 2, secs: 10800 });
    expect(stats.genreBreakdown[1]).toEqual({ genre: "RPG", count: 1, secs: 7200 });
    expect(stats.genreBreakdown[2]).toEqual({ genre: "Plataformas", count: 1, secs: 3600 });
    expect(stats.genreBreakdown[3]).toEqual({ genre: "Carreras", count: 1, secs: 1800 });
    expect(stats.genreBreakdown).toHaveLength(4);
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

  it("parses Unix seconds, Unix ms, and ISO timestamps for recent sorting", () => {
    expect(parseDateLikeMs("1798378746")).toBe(1798378746000);
    expect(parseDateLikeMs("1798378746000")).toBe(1798378746000);
    expect(parseDateLikeMs("2026-12-27T12:00:00Z")).toBe(Date.parse("2026-12-27T12:00:00Z"));
    expect(parseDateLikeMs("")).toBeNull();
    expect(parseDateLikeMs(null)).toBeNull();
  });

  it("only flags multiplayer when real players metadata confirms 2+ players", () => {
    // Terranigma (SNES, singleplayer or unknown) must NOT get a Netplay badge
    const terranigmaUnknown = getBentoMultiplayerInfo(makeGame({ platform: "SNES", core_name: "snes9x", players: null }));
    expect(terranigmaUnknown.confirmedMultiplayer).toBe(false);
    expect(terranigmaUnknown.badgeLabel).toBeNull();

    const terranigmaSingle = getBentoMultiplayerInfo(makeGame({ platform: "SNES", core_name: "snes9x", players: "1" }));
    expect(terranigmaSingle.confirmedMultiplayer).toBe(false);
    expect(terranigmaSingle.confirmedSingleplayer).toBe(true);
    expect(terranigmaSingle.playersLabel).toBe("1 jugador");
    expect(terranigmaSingle.badgeLabel).toBeNull();

    // Super Mario Kart (SNES, 1-2 players) gets Netplay badge
    const smk = getBentoMultiplayerInfo(makeGame({ platform: "SNES", core_name: "snes9x", players: "1-2" }));
    expect(smk.mode).toBe("netplay");
    expect(smk.confirmedMultiplayer).toBe(true);
    expect(smk.badgeLabel).toBe("Netplay");
    expect(smk.playersLabel).toBe("1-2 jugadores");

    // Mario Kart 8 Deluxe (Switch, 1-4 players) gets Online / LAN badge
    const mk8 = getBentoMultiplayerInfo(makeGame({ platform: "SWITCH", core_name: "eden", players: "1-4" }));
    expect(mk8.mode).toBe("eden");
    expect(mk8.confirmedMultiplayer).toBe(true);
    expect(mk8.badgeLabel).toBe("Online / LAN");

    // PC game confirmed via Steam categories
    const pcCoop = getBentoMultiplayerInfo(makeGame({ platform: "PC", core_name: "pc" }), "Co-op");
    expect(pcCoop.mode).toBe("remote_coop");
    expect(pcCoop.confirmedMultiplayer).toBe(true);
    expect(pcCoop.badgeLabel).toBe("Multijugador");
  });

  it("computes longest streak, session insights, decade breakdown, and closest achievements", () => {
    const now = new Date(2026, 5, 10, 15, 0, 0);
    // 4-day streak in past (June 1..4), gap, then 1 day today (June 10)
    const sessions: PlaySession[] = [
      { game_id: "g1", started_at: Math.floor(new Date(2026, 5, 1, 9, 0, 0).getTime() / 1000), secs: 1800 }, // Mon morning
      { game_id: "g1", started_at: Math.floor(new Date(2026, 5, 2, 15, 0, 0).getTime() / 1000), secs: 3600 }, // Tue afternoon
      { game_id: "g2", started_at: Math.floor(new Date(2026, 5, 3, 21, 0, 0).getTime() / 1000), secs: 5400 }, // Wed evening
      { game_id: "g2", started_at: Math.floor(new Date(2026, 5, 4, 2, 0, 0).getTime() / 1000), secs: 1200 }, // Thu night
      { game_id: "g1", started_at: Math.floor(new Date(2026, 5, 10, 14, 0, 0).getTime() / 1000), secs: 2400 }, // Wed afternoon
    ];
    const grid = buildActivityGrid(sessions, [], 4, now);
    expect(computeStreak(grid)).toBe(1);
    expect(computeLongestStreak(grid)).toBe(4);

    const insights = computeSessionInsights(sessions);
    expect(insights.totalSessions).toBe(5);
    expect(insights.avgSessionSecs).toBe(2880);
    expect(insights.longestSession?.secs).toBe(5400);
    expect(insights.weekdays[2].secs).toBe(7800); // Wednesday (5400 + 2400)
    expect(insights.timeOfDay[0].secs).toBe(1800); // Morning
    expect(insights.timeOfDay[1].secs).toBe(6000); // Afternoon
    expect(insights.timeOfDay[2].secs).toBe(5400); // Evening
    expect(insights.timeOfDay[3].secs).toBe(1200); // Night

    const decades = computeDecadeBreakdown([
      makeGame({ id: "1", release_year: 1994, play_time_secs: 3600 }),
      makeGame({ id: "2", release_year: 1998, play_time_secs: 1800 }),
      makeGame({ id: "3", release_year: 2025, play_time_secs: 900 }),
      makeGame({ id: "4", release_year: null, play_time_secs: 500 }),
    ]);
    expect(decades).toEqual([
      { decade: 1990, label: "1990s", count: 2, secs: 5400 },
      { decade: 2020, label: "2020s", count: 1, secs: 900 },
    ]);

    const achProgress: GameAchievementProgress[] = [
      {
        ra_game_id: 1,
        game_title: "Mastered Game",
        console_name: "SNES",
        icon_url: "",
        total: 10,
        unlocked: 10,
        unlocked_hc: 0,
        completion_pct: 100,
        achievements: [{ id: 1, title: "A", description: "", points: 25, badge_name: "", date_earned: "2026-06-01 10:00:00", date_earned_hardcore: null }],
      },
      {
        ra_game_id: 2,
        game_title: "Almost Done",
        console_name: "GBA",
        icon_url: "",
        total: 10,
        unlocked: 8,
        unlocked_hc: 0,
        completion_pct: 80,
        achievements: [{ id: 2, title: "B", description: "", points: 10, badge_name: "", date_earned: "2026-06-02 10:00:00", date_earned_hardcore: null }],
      },
      {
        ra_game_id: 3,
        game_title: "Just Started",
        console_name: "NES",
        icon_url: "",
        total: 20,
        unlocked: 2,
        unlocked_hc: 0,
        completion_pct: 10,
        achievements: [],
      },
    ];
    const closest = extractClosestAchievements(achProgress, 4);
    expect(closest.map((c) => c.gameTitle)).toEqual(["Almost Done", "Just Started"]);
    expect(closest[0].completionPct).toBe(80);
    expect(computeAchievementTotals(achProgress)).toEqual({ earnedPoints: 35, masteredCount: 1 });
  });

  it("indexes per-day games, durations, last_played fallbacks, and achievements", () => {
    const g1 = makeGame({ id: "g1", name: "Super Mario World" });
    const g2 = makeGame({
      id: "g2",
      name: "Zelda OOT",
      last_played: new Date(2026, 11, 20, 15, 0, 0).toISOString(),
    });
    const sessions: PlaySession[] = [
      { game_id: "g1", started_at: Math.floor(new Date(2026, 11, 20, 10, 0, 0).getTime() / 1000), secs: 1200 },
      { game_id: "g1", started_at: Math.floor(new Date(2026, 11, 20, 18, 0, 0).getTime() / 1000), secs: 1800 },
    ];
    const achProgress: GameAchievementProgress[] = [
      {
        ra_game_id: 10,
        game_title: "Super Mario World",
        console_name: "SNES",
        icon_url: "",
        total: 10,
        unlocked: 1,
        unlocked_hc: 0,
        completion_pct: 10,
        achievements: [
          {
            id: 1,
            title: "First Star",
            description: "Find a star",
            points: 5,
            badge_name: "555",
            date_earned: new Date(2026, 11, 20, 18, 15, 0).toISOString(),
            date_earned_hardcore: null,
          },
        ],
      },
    ];

    const map = buildDayActivityMap(sessions, [g1, g2], achProgress);
    const day = map.get("2026-12-20");
    expect(day).toBeDefined();
    expect(day!.totalSecs).toBe(3000);
    expect(day!.games).toHaveLength(2);
    expect(day!.games[0].game.id).toBe("g1");
    expect(day!.games[0].secs).toBe(3000);
    expect(day!.games[0].sessions).toBe(2);
    expect(day!.games[0].approx).toBe(false);
    expect(day!.games[1].game.id).toBe("g2");
    expect(day!.games[1].approx).toBe(true);
    expect(day!.achievements).toHaveLength(1);
    expect(day!.achievements[0].title).toBe("First Star");
  });
});
