import { describe, it, expect } from "vitest";
import { buildGameKey, parseLastPlayedMs, sanitizeGameForCloud, mapProgressToAchievementSummary } from "../socialSync";
import { buildPresencePayload } from "../../hooks/useSocialPresence";
import type { Game, GameAchievementProgress } from "../../types";

describe("socialSync sanitization & keys", () => {
  it("builds stable normalized game keys across diacritics and casing", () => {
    expect(buildGameKey("Nintendo Switch", "Pokémon Legends: Arceus")).toBe(
      "nintendo-switch::pokemon-legends-arceus",
    );
    expect(buildGameKey("NINTENDO SWITCH", "Pokemon Legends Arceus")).toBe(
      "nintendo-switch::pokemon-legends-arceus",
    );
  });

  it("strips local filesystem paths and only keeps public metadata", () => {
    const game: Game = {
      id: "local-1",
      name: "Xenoblade.xci",
      display_name: "Xenoblade Chronicles X",
      platform: "Nintendo Switch",
      rom_path: "C:\\Users\\Stefano\\ROMs\\Switch\\Xenoblade.xci",
      core_name: "eden",
      cover_path: "C:\\Users\\Stefano\\data\\covers\\xeno.jpg",
      favorite: true,
      last_played: "2026-11-29T10:00:00Z",
      genre: "RPG",
      play_time_secs: 7240,
    };

    const row = sanitizeGameForCloud("user-123", game);
    expect(row.user_id).toBe("user-123");
    expect(row.title).toBe("Xenoblade Chronicles X");
    expect(row.platform).toBe("Nintendo Switch");
    expect(row.cover_url).toBeNull(); // local cover_path must NEVER leak
    expect(row.is_favorite).toBe(true);
    expect(row.play_time_secs).toBe(7240);
    expect("rom_path" in row).toBe(false);
    expect("cover_path" in row).toBe(false);
  });

  it("parses Rust Unix-seconds, milliseconds, and ISO last_played timestamps", () => {
    expect(parseLastPlayedMs("1732900000")).toBe(1732900000 * 1000);
    expect(parseLastPlayedMs("1732900000000")).toBe(1732900000000);
    expect(parseLastPlayedMs("2026-11-29T10:00:00Z")).toBe(Date.parse("2026-11-29T10:00:00Z"));
    expect(parseLastPlayedMs(null)).toBeNull();
    expect(parseLastPlayedMs("")).toBeNull();

    const row = sanitizeGameForCloud("user-123", {
      id: "local-2",
      name: "Chrono Trigger.sfc",
      display_name: "Chrono Trigger",
      platform: "SNES",
      rom_path: "C:\\ROMs\\ct.sfc",
      core_name: "snes9x",
      cover_path: null,
      favorite: false,
      last_played: "1732900000",
      genre: "RPG",
    });
    expect(row.last_played_at).toBe(new Date(1732900000 * 1000).toISOString());
  });

  it("maps RetroAchievements progress and sums earned points", () => {
    const progress: GameAchievementProgress = {
      ra_game_id: 1448,
      game_title: "Super Mario World",
      console_name: "SNES",
      icon_url: "https://media.retroachievements.org/Images/1.png",
      total: 10,
      unlocked: 2,
      unlocked_hc: 1,
      completion_pct: 20,
      achievements: [
        {
          id: 1,
          title: "First Star",
          description: "Get 1 star",
          points: 10,
          badge_name: "1",
          date_earned: "2026-11-28",
          date_earned_hardcore: null,
        },
        {
          id: 2,
          title: "Boss Clear",
          description: "Beat boss",
          points: 25,
          badge_name: "2",
          date_earned: "2026-11-29",
          date_earned_hardcore: "2026-11-29",
        },
        {
          id: 3,
          title: "Locked",
          description: "Not yet",
          points: 50,
          badge_name: "3",
          date_earned: null,
          date_earned_hardcore: null,
        },
      ],
    };

    const summary = mapProgressToAchievementSummary(progress);
    expect(summary.total_points).toBe(35);
    expect(summary.unlocked).toBe(2);
    expect(summary.unlocked_hc).toBe(1);
  });
});

describe("buildPresencePayload privacy enforcement", () => {
  const activeGame = {
    title: "The Legend of Zelda: Tears of the Kingdom",
    platform: "Nintendo Switch",
    started_at: "2026-11-29T10:00:00Z",
  };

  it("returns null when invisible or online visibility is nobody", () => {
    expect(
      buildPresencePayload(
        { id: "u1", status_mode: "invisible", vis_online_status: "friends", vis_current_game: "friends" },
        activeGame,
        false,
      ),
    ).toBeNull();

    expect(
      buildPresencePayload(
        { id: "u1", status_mode: "online", vis_online_status: "nobody", vis_current_game: "friends" },
        activeGame,
        false,
      ),
    ).toBeNull();
  });

  it("omits current_game when vis_current_game is nobody", () => {
    const payload = buildPresencePayload(
      { id: "u1", status_mode: "online", vis_online_status: "friends", vis_current_game: "nobody" },
      activeGame,
      false,
    );
    expect(payload?.status).toBe("online");
    expect(payload?.current_game).toBeNull();
  });

  it("includes active game when visibility allows friends", () => {
    const payload = buildPresencePayload(
      { id: "u1", status_mode: "online", vis_online_status: "friends", vis_current_game: "friends" },
      activeGame,
      false,
    );
    expect(payload?.status).toBe("online");
    expect(payload?.current_game?.title).toBe(activeGame.title);
  });
});
