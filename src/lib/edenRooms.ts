import type { EdenRoom, Game } from "../types";

export function isSwitchGame(game: Pick<Game, "platform" | "core_name">): boolean {
  const plat = (game.platform || "").trim().toLowerCase();
  const core = (game.core_name || "").trim().toLowerCase();
  return plat === "switch" || plat === "nintendo switch" || plat === "ns" || core === "eden";
}

export function normalizeRoomTitle(raw: string): string {
  return (raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function titleTokens(raw: string): string[] {
  const stop = new Set(["the", "of", "and", "de", "la", "el", "del", "for", "switch", "nintendo"]);
  return normalizeRoomTitle(raw)
    .split(" ")
    .filter((w) => w.length >= 2 && !stop.has(w));
}

export function titlesMatch(a: string, b: string): boolean {
  const na = normalizeRoomTitle(a);
  const nb = normalizeRoomTitle(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;

  const ta = titleTokens(a);
  const tb = titleTokens(b);
  if (ta.length === 0 || tb.length === 0) return false;
  const setB = new Set(tb);
  const overlap = ta.filter((t) => setB.has(t)).length;
  const minLen = Math.min(ta.length, tb.length);
  return overlap >= 2 || (minLen === 1 && overlap === 1);
}

export function roomMatchesGame(room: EdenRoom, game: Game): boolean {
  const gameTitle = game.display_name || game.name;
  if (room.preferredGameName && titlesMatch(room.preferredGameName, gameTitle)) {
    return true;
  }
  if (room.name && titlesMatch(room.name, gameTitle)) {
    return true;
  }
  return room.players.some((p) => p.gameName && titlesMatch(p.gameName, gameTitle));
}

export function findBestSwitchGameForRoom(room: EdenRoom, switchGames: Game[]): Game | null {
  if (switchGames.length === 0) return null;
  // 1. Prefer exact/strong match against preferredGameName
  if (room.preferredGameName) {
    const byPref = switchGames.find((g) =>
      titlesMatch(room.preferredGameName, g.display_name || g.name)
    );
    if (byPref) return byPref;
  }
  // 2. Match against any active player's gameName
  for (const player of room.players) {
    if (!player.gameName) continue;
    const byPlayer = switchGames.find((g) =>
      titlesMatch(player.gameName, g.display_name || g.name)
    );
    if (byPlayer) return byPlayer;
  }
  // 3. Match against room name
  if (room.name) {
    const byRoomName = switchGames.find((g) =>
      titlesMatch(room.name, g.display_name || g.name)
    );
    if (byRoomName) return byRoomName;
  }
  return null;
}

export interface EdenRoomFilterOptions {
  game?: Game | null;
  onlyCurrentGame: boolean;
  query: string;
  hideFull?: boolean;
  hidePassword?: boolean;
}

export function filterEdenRooms(
  rooms: EdenRoom[],
  opts: EdenRoomFilterOptions
): EdenRoom[] {
  const q = normalizeRoomTitle(opts.query);
  return rooms.filter((room) => {
    if (opts.game && opts.onlyCurrentGame && !roomMatchesGame(room, opts.game)) {
      return false;
    }
    if (opts.hideFull && room.maxPlayers > 0 && room.players.length >= room.maxPlayers) {
      return false;
    }
    if (opts.hidePassword && room.hasPassword) {
      return false;
    }
    if (q) {
      const hay = normalizeRoomTitle(
        [
          room.name,
          room.preferredGameName,
          room.description,
          room.owner,
          ...room.players.map((p) => `${p.nickname} ${p.gameName}`),
        ].join(" ")
      );
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
