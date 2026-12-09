import { describe, expect, it } from "vitest";
import type { EdenRoom, Game } from "../../types";
import {
  filterEdenRooms,
  findBestSwitchGameForRoom,
  isSwitchGame,
  roomMatchesGame,
} from "../edenRooms";

const mk8Game: Game = {
  id: "switch-mk8",
  name: "Mario Kart 8 Deluxe (USA)",
  display_name: "Mario Kart 8 Deluxe",
  platform: "Switch",
  rom_path: "F:\\Roms\\Switch\\mk8.nsp",
  core_name: "eden",
  favorite: false,
  cover_path: null,
  last_played: null,
  genre: "Racing",
};

const smashGame: Game = {
  id: "switch-smash",
  name: "Super Smash Bros Ultimate",
  display_name: "Super Smash Bros. Ultimate",
  platform: "Switch",
  rom_path: "F:\\Roms\\Switch\\smash.nsp",
  core_name: "eden",
  favorite: false,
  cover_path: null,
  last_played: null,
  genre: "Fighting",
};

const mk8Room: EdenRoom = {
  address: "138.2.94.252",
  port: 24872,
  name: "MK8 Latam 150cc",
  description: "Sala abierta",
  hasPassword: false,
  maxPlayers: 8,
  netVersion: 1,
  owner: "MarioHost",
  preferredGameId: 1,
  preferredGameName: "Mario Kart 8 Deluxe",
  players: [
    {
      nickname: "Luigi",
      username: "luigi",
      gameId: 1,
      gameName: "Mario Kart 8 Deluxe",
      avatarUrl: "",
    },
  ],
};

const lockedFullRoom: EdenRoom = {
  address: "10.0.0.5",
  port: 24872,
  name: "Smash Private",
  description: "Solo amigos",
  hasPassword: true,
  maxPlayers: 2,
  netVersion: 1,
  owner: "Fox",
  preferredGameId: 2,
  preferredGameName: "Super Smash Bros. Ultimate",
  players: [
    { nickname: "P1", username: "p1", gameId: 2, gameName: "Super Smash Bros. Ultimate", avatarUrl: "" },
    { nickname: "P2", username: "p2", gameId: 2, gameName: "Super Smash Bros. Ultimate", avatarUrl: "" },
  ],
};

describe("edenRooms helpers", () => {
  it("detects Switch games by platform or eden core", () => {
    expect(isSwitchGame(mk8Game)).toBe(true);
    expect(isSwitchGame({ platform: "Nintendo Switch", core_name: "yuzu" })).toBe(true);
    expect(isSwitchGame({ platform: "SNES", core_name: "snes9x" })).toBe(false);
  });

  it("matches rooms against Switch games", () => {
    expect(roomMatchesGame(mk8Room, mk8Game)).toBe(true);
    expect(roomMatchesGame(mk8Room, smashGame)).toBe(false);
    expect(findBestSwitchGameForRoom(lockedFullRoom, [mk8Game, smashGame])?.id).toBe(
      "switch-smash"
    );
  });

  it("filters rooms by current game, search query, capacity and password", () => {
    const rooms = [mk8Room, lockedFullRoom];
    expect(
      filterEdenRooms(rooms, { game: mk8Game, onlyCurrentGame: true, query: "" })
    ).toHaveLength(1);
    expect(
      filterEdenRooms(rooms, { game: mk8Game, onlyCurrentGame: false, query: "smash" })
    ).toHaveLength(1);
    expect(
      filterEdenRooms(rooms, {
        game: null,
        onlyCurrentGame: false,
        query: "",
        hideFull: true,
        hidePassword: true,
      })
    ).toEqual([mk8Room]);
  });
});
