import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useLocalGamePresence } from "../useSocialPresence";
import type { Game } from "../../types";

describe("useLocalGamePresence", () => {
  const sampleGames: Game[] = [
    {
      id: "kof-xi",
      name: "kofxi.iso",
      display_name: "The King of Fighters XI",
      platform: "PS2",
      rom_path: "C:\\ROMs\\PS2\\kofxi.iso",
      core_name: "pcsx2",
      cover_path: null,
      favorite: false,
      last_played: null,
      genre: "Fighting",
    },
  ];

  it("publishes active game synchronously on game-launched (by romPath) and clears on game-closed", () => {
    const gamesRef = { current: sampleGames };
    const onActiveGameChange = vi.fn();

    const { result } = renderHook(() =>
      useLocalGamePresence({ gamesRef, onActiveGameChange }),
    );

    expect(result.current.activeGame).toBeNull();

    act(() => {
      window.dispatchEvent(
        new CustomEvent("game-launched", {
          detail: { romPath: "C:\\ROMs\\PS2\\kofxi.iso" },
        }),
      );
    });

    expect(onActiveGameChange).toHaveBeenCalledTimes(1);
    expect(onActiveGameChange.mock.calls[0][0]).toMatchObject({
      title: "The King of Fighters XI",
      platform: "PS2",
    });
    expect(result.current.activeGame).toMatchObject({
      title: "The King of Fighters XI",
      platform: "PS2",
    });

    act(() => {
      window.dispatchEvent(new CustomEvent("game-closed"));
    });

    expect(onActiveGameChange).toHaveBeenLastCalledWith(null);
    expect(result.current.activeGame).toBeNull();
  });
});
