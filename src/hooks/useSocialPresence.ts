import { useEffect, useRef, useState, type RefObject } from "react";
import { listen } from "@tauri-apps/api/event";
import type { Game } from "../types";
import type { CloudProfile, LiveGamePresence, LivePresenceState } from "../types/social";

export interface GameStartedEventPayload {
  game_id: string;
  title: string;
  platform: string;
}

interface GameLaunchedEventDetail {
  romPath?: string;
  game_id?: string;
  title?: string;
  platform?: string;
}

export interface UseLocalGamePresenceOptions {
  gamesRef?: RefObject<Game[]>;
  onActiveGameChange?: (game: LiveGamePresence | null) => void;
}

/**
 * Computes the presence payload to broadcast to friends, strictly honoring
 * the user's status_mode and privacy visibility preferences.
 * Returns `null` when the user should appear completely offline.
 */
export function buildPresencePayload(
  profile: Pick<CloudProfile, "id" | "status_mode" | "vis_online_status" | "vis_current_game"> | null,
  activeGame: LiveGamePresence | null,
  isIdle: boolean,
): LivePresenceState | null {
  if (!profile) return null;
  if (profile.status_mode === "invisible" || profile.vis_online_status === "nobody") {
    return null;
  }

  const effectiveStatus: "online" | "away" =
    profile.status_mode === "away" || (isIdle && !activeGame) ? "away" : "online";

  const visibleGame =
    profile.vis_current_game === "friends" ? activeGame : null;

  return {
    user_id: profile.id,
    status: effectiveStatus,
    current_game: visibleGame,
    updated_at: new Date().toISOString(),
  };
}

const IDLE_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * Tracks the currently running game via both immediate DOM launch events
 * (`game-launched`, `game-closed`) and Tauri backend events (`game-started`,
 * `retroarch-exited`) plus user inactivity so SocialContext can publish
 * accurate real-time presence even before the main window hides.
 */
export function useLocalGamePresence(options?: UseLocalGamePresenceOptions) {
  const [activeGame, setActiveGame] = useState<LiveGamePresence | null>(null);
  const [isIdle, setIsIdle] = useState(false);

  const activeGameRef = useRef<LiveGamePresence | null>(null);
  const onChangeRef = useRef(options?.onActiveGameChange);
  const gamesRef = options?.gamesRef;
  onChangeRef.current = options?.onActiveGameChange;

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const applyActiveGame = (title: string, platform: string) => {
      const prev = activeGameRef.current;
      const next: LiveGamePresence =
        prev && prev.title === title && prev.platform === platform
          ? prev
          : {
              title,
              platform,
              started_at: new Date().toISOString(),
            };
      activeGameRef.current = next;
      setActiveGame(next);
      onChangeRef.current?.(next);
    };

    const clearActiveGame = () => {
      if (activeGameRef.current === null) return;
      activeGameRef.current = null;
      setActiveGame(null);
      onChangeRef.current?.(null);
    };

    // Synchronous DOM events fired by launchGame() BEFORE invoke("launch_game") hides the window
    const handleGameLaunched = (event: Event) => {
      const detail = (event as CustomEvent<GameLaunchedEventDetail>).detail;
      if (!detail) return;
      if (detail.title) {
        applyActiveGame(detail.title, detail.platform || "");
        return;
      }
      if (detail.romPath && gamesRef?.current) {
        const matched = gamesRef.current.find((g) => g.rom_path === detail.romPath);
        if (matched) {
          applyActiveGame(matched.display_name || matched.name, matched.platform || "");
        }
      }
    };

    const handleGameClosed = () => {
      clearActiveGame();
    };

    window.addEventListener("game-launched", handleGameLaunched);
    window.addEventListener("game-closed", handleGameClosed);

    let disposed = false;
    const unlisteners: Array<() => void> = [];

    if ("__TAURI_INTERNALS__" in window) {
      void listen<GameStartedEventPayload>("game-started", (event) => {
        if (disposed) return;
        const p = event.payload;
        if (p?.title) {
          applyActiveGame(p.title, p.platform || "");
        }
      }).then((unlisten) => {
        if (disposed) unlisten();
        else unlisteners.push(unlisten);
      });

      void listen<string>("retroarch-exited", () => {
        if (disposed) return;
        clearActiveGame();
      }).then((unlisten) => {
        if (disposed) unlisten();
        else unlisteners.push(unlisten);
      });
    }

    return () => {
      disposed = true;
      window.removeEventListener("game-launched", handleGameLaunched);
      window.removeEventListener("game-closed", handleGameClosed);
      for (const fn of unlisteners) fn();
    };
  }, [gamesRef]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const resetIdle = () => {
      setIsIdle(false);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setIsIdle(true), IDLE_TIMEOUT_MS);
    };

    resetIdle();
    const events: Array<keyof WindowEventMap> = ["mousemove", "keydown", "mousedown"];
    for (const ev of events) {
      window.addEventListener(ev, resetIdle, { passive: true });
    }

    return () => {
      if (timer) clearTimeout(timer);
      for (const ev of events) {
        window.removeEventListener(ev, resetIdle);
      }
    };
  }, []);

  return { activeGame, isIdle };
}
