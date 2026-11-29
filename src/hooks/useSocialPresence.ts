import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type { CloudProfile, LiveGamePresence, LivePresenceState } from "../types/social";

export interface GameStartedEventPayload {
  game_id: string;
  title: string;
  platform: string;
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
 * Tracks the currently running game via Tauri events (`game-started`, `retroarch-exited`)
 * and user inactivity so SocialContext can publish accurate real-time presence.
 */
export function useLocalGamePresence() {
  const [activeGame, setActiveGame] = useState<LiveGamePresence | null>(null);
  const [isIdle, setIsIdle] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      return;
    }

    let disposed = false;
    const unlisteners: Array<() => void> = [];

    void listen<GameStartedEventPayload>("game-started", (event) => {
      if (disposed) return;
      const p = event.payload;
      if (p?.title) {
        setActiveGame({
          title: p.title,
          platform: p.platform || "",
          started_at: new Date().toISOString(),
        });
      }
    }).then((unlisten) => {
      if (disposed) unlisten();
      else unlisteners.push(unlisten);
    });

    void listen<string>("retroarch-exited", () => {
      if (disposed) return;
      setActiveGame(null);
    }).then((unlisten) => {
      if (disposed) unlisten();
      else unlisteners.push(unlisten);
    });

    return () => {
      disposed = true;
      for (const fn of unlisteners) fn();
    };
  }, []);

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
