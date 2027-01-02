import React, { useState, useEffect, useCallback, useRef } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { GamepadIcon, GearIcon, PlayIcon, SaveIcon, ZapIcon } from "./icons";
import {
  runningGame,
  listSlots,
  saveSlot,
  loadSlot,
  deleteSlot,
  ingameContinue,
  ingameReset,
  ingameGetPauseFrame,
  ingameQuit,
  ingameVolume,
  ingameMute,
  ingameApplyMappingSeamless,
  getControllerMapping,
  saveControllerMapping,
  getGraphicsSettings,
  saveGraphicsSettings,
  getSettings,
  launchGame,
  isGameRunning,
  type GraphicsSettings,
  type SaveSlot,
  type RunningGameInfo,
} from "../lib/tauri";
import type { ControllerMapping } from "../types";
import {
  DEFAULT_MAPPING,
  normalizeMapping,
  sampleGamepadTelemetry,
  type GamepadKey,
} from "../lib/gamepadInput";
import ControllerMappingModal, { BUILTIN_PROFILES } from "./ControllerMappingModal";
import GamepadSvg from "./GamepadSvg";
import "./IngameMenu.css";

type TopTab = "game" | "slots" | "settings";
type SettingsCategory = "audio" | "video" | "controls";
type InputMode = "keyboard" | "gamepad";
type TransitionPhase =
  | "idle"
  | "entering-init"
  | "entering"
  | "exiting-flip-init"
  | "exiting-flip"
  | "exiting-fade";

interface FlipTarget {
  left: number;
  top: number;
  sx: number;
  sy: number;
  radiusX: number;
  radiusY: number;
}

const TOP_TABS: TopTab[] = ["game", "slots", "settings"];
const SETTINGS_CATEGORIES: SettingsCategory[] = ["audio", "video", "controls"];
const ASPECT_RATIO_OPTIONS: { value: string; label: string }[] = [
  { value: "auto", label: "Automática (Core)" },
  { value: "4:3", label: "4:3 (Clásica)" },
  { value: "16:9", label: "16:9 (Panorámica)" },
  { value: "full", label: "Pantalla completa" },
];

/** Helper to identify platform name from ROM path */
function getPlatformInfo(romPath?: string): { name: string; tag: string } {
  if (!romPath) return { name: "RetroArch", tag: "RETRO" };
  const lower = romPath.toLowerCase().replace(/\\/g, "/");

  if (lower.includes("/nds/") || lower.endsWith(".nds")) {
    return { name: "Nintendo DS", tag: "NDS" };
  }
  if (lower.includes("/gba/") || lower.endsWith(".gba")) {
    return { name: "Game Boy Advance", tag: "GBA" };
  }
  if (lower.includes("/gbc/") || lower.endsWith(".gbc")) {
    return { name: "Game Boy Color", tag: "GBC" };
  }
  if (lower.includes("/gb/") || lower.endsWith(".gb")) {
    return { name: "Game Boy", tag: "GB" };
  }
  if (lower.includes("/snes/") || lower.endsWith(".sfc") || lower.endsWith(".smc")) {
    return { name: "Super Nintendo", tag: "SNES" };
  }
  if (lower.includes("/nes/") || lower.endsWith(".nes")) {
    return { name: "NES", tag: "NES" };
  }
  if (lower.includes("/n64/") || lower.endsWith(".z64") || lower.endsWith(".n64")) {
    return { name: "Nintendo 64", tag: "N64" };
  }
  if (
    lower.includes("/psx/") ||
    lower.includes("/ps1/") ||
    lower.endsWith(".cue") ||
    lower.endsWith(".chd") ||
    lower.endsWith(".pbp")
  ) {
    return { name: "PlayStation", tag: "PS1" };
  }
  if (lower.includes("/ps2/") || lower.endsWith(".iso")) {
    return { name: "PlayStation 2", tag: "PS2" };
  }
  if (lower.includes("/psp/") || lower.endsWith(".cso")) {
    return { name: "PSP", tag: "PSP" };
  }
  if (
    lower.includes("/megadrive/") ||
    lower.includes("/genesis/") ||
    lower.endsWith(".md") ||
    lower.endsWith(".gen")
  ) {
    return { name: "Sega Genesis", tag: "GENESIS" };
  }
  if (lower.includes("/arcade/") || lower.includes("/mame/") || lower.includes("/fbneo/")) {
    return { name: "Arcade", tag: "ARCADE" };
  }
  if (lower.includes("/gamecube/") || lower.includes("/gc/")) {
    return { name: "GameCube", tag: "GAMECUBE" };
  }
  if (lower.includes("/wii/") || lower.includes("nintendo wii")) {
    return { name: "Nintendo Wii", tag: "WII" };
  }
  if (lower.includes("/dreamcast/") || lower.endsWith(".cdi") || lower.endsWith(".gdi")) {
    return { name: "Dreamcast", tag: "DC" };
  }
  return { name: "RetroArch", tag: "RETRO" };
}

/** Format timestamp to a human-friendly relative or calendar date */
function formatSlotDate(timestampSecs: number): string {
  if (!timestampSecs) return "";
  const d = new Date(timestampSecs * 1000);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday = d.toDateString() === yesterday.toDateString();

  const timeStr = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (isToday) return `Hoy ${timeStr}`;
  if (isYesterday) return `Ayer ${timeStr}`;
  return `${d.toLocaleDateString([], { day: "2-digit", month: "2-digit" })} ${timeStr}`;
}

/** Format file size in KB or MB */
function formatSlotSize(bytes: number): string {
  if (!bytes) return "";
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.round(bytes / 1024)} KB`;
}

export const IngameMenu: React.FC = () => {
  const [theme, setTheme] = useState<string>("gold");
  const [game, setGame] = useState<RunningGameInfo | null>(null);
  const [pauseFrame, setPauseFrame] = useState<string | null>(null);
  const [slots, setSlots] = useState<SaveSlot[]>([]);
  const [activeTab, setActiveTab] = useState<TopTab>("game");
  const [settingsCategory, setSettingsCategory] = useState<SettingsCategory>("audio");
  const [inputMode, setInputMode] = useState<InputMode>("keyboard");

  // Focus states for console-grade keyboard & gamepad navigation
  const [gameFocusArea, setGameFocusArea] = useState<"hero" | "actions">("hero");
  const [gameActionIdx, setGameActionIdx] = useState<number>(0); // 0: Continue, 1: Quick Save, 2: Reset, 3: Quit
  const [focusedSlot, setFocusedSlot] = useState<number>(1);

  // Confirmations
  const [confirmOverwriteSlot, setConfirmOverwriteSlot] = useState<number | null>(null);
  const [confirmDeleteSlot, setConfirmDeleteSlot] = useState<number | null>(null);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);
  const [confirmQuit, setConfirmQuit] = useState<boolean>(false);

  // Audio & Graphics state
  const [volume, setVolume] = useState<number>(80);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [graphics, setGraphics] = useState<GraphicsSettings>({
    video_smooth: false,
    video_scale_integer: false,
    aspect_ratio: "auto",
    core_options: {},
  });
  const [graphicsDirty, setGraphicsDirty] = useState<boolean>(false);

  // Operation state
  const [busy, setBusy] = useState<boolean>(false);
  const [busySlot, setBusySlot] = useState<number | null>(null);
  const [showMapping, setShowMapping] = useState<boolean>(false);
  const [mappingSaved, setMappingSaved] = useState<boolean>(false);
  const [confirmRelaunch, setConfirmRelaunch] = useState<boolean>(false);
  const [relaunching, setRelaunching] = useState<boolean>(false);
  const [quickMapping, setQuickMapping] = useState<ControllerMapping>(DEFAULT_MAPPING);
  const [livePressedKeys, setLivePressedKeys] = useState<Set<GamepadKey>>(new Set());
  const [connectedPadName, setConnectedPadName] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState<string>(() =>
    new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }),
  );
  const [status, setStatus] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);
  const [transitionPhase, setTransitionPhase] = useState<TransitionPhase>("idle");
  const [flipTarget, setFlipTarget] = useState<FlipTarget | null>(null);

  const prevVolRef = useRef<number>(80);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevPadButtonsRef = useRef<Record<number, boolean>>({});
  const lastStickNavRef = useRef<number>(0);
  const openedAtRef = useRef<number>(Date.now());
  const heroCardRef = useRef<HTMLButtonElement | null>(null);
  const transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const raf1Ref = useRef<number>(0);
  const raf2Ref = useRef<number>(0);
  const isClosingRef = useRef<boolean>(false);
  const handleContinueRef = useRef<() => Promise<void>>(async () => {});

  const clearTransitionTimers = useCallback(() => {
    if (transitionTimerRef.current) {
      clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    if (raf1Ref.current) {
      cancelAnimationFrame(raf1Ref.current);
      raf1Ref.current = 0;
    }
    if (raf2Ref.current) {
      cancelAnimationFrame(raf2Ref.current);
      raf2Ref.current = 0;
    }
  }, []);

  const measureHeroFlipTarget = useCallback((): FlipTarget | null => {
    const el = heroCardRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    if (rect.width <= 0 || rect.height <= 0) return null;
    const sx = rect.width / vw;
    const sy = rect.height / vh;
    return {
      left: rect.left,
      top: rect.top,
      sx,
      sy,
      radiusX: 22 / sx,
      radiusY: 22 / sy,
    };
  }, []);

  const startEnterTransition = useCallback(() => {
    clearTransitionTimers();
    isClosingRef.current = false;
    openedAtRef.current = Date.now();
    setCurrentTime(
      new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }),
    );
    setActiveTab("game");
    setGameFocusArea("hero");
    setGameActionIdx(0);
    setBusy(false);
    setBusySlot(null);
    setConfirmOverwriteSlot(null);
    setConfirmDeleteSlot(null);
    setConfirmReset(false);
    setConfirmQuit(false);
    setConfirmRelaunch(false);
    setRelaunching(false);
    setGraphicsDirty(false);
    setPauseFrame(null);

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      setFlipTarget(null);
      setTransitionPhase("idle");
      return;
    }

    // Frame 0: fullscreen FLIP layer starts at 100vw x 100vh with chrome hidden
    setFlipTarget(null);
    setTransitionPhase("entering-init");

    raf1Ref.current = requestAnimationFrame(() => {
      raf2Ref.current = requestAnimationFrame(() => {
        const target = measureHeroFlipTarget();
        if (!target) {
          setTransitionPhase("idle");
          return;
        }
        setFlipTarget(target);
        setTransitionPhase("entering");
        transitionTimerRef.current = setTimeout(() => {
          setTransitionPhase("idle");
          setFlipTarget(null);
        }, 295);
      });
    });
  }, [clearTransitionTimers, measureHeroFlipTarget]);

  // Live wall-clock time (HH:MM)
  useEffect(() => {
    const updateClock = () => {
      setCurrentTime(
        new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }),
      );
    };
    updateClock();
    const timer = setInterval(updateClock, 10_000);
    return () => clearInterval(timer);
  }, []);

  const showStatus = useCallback(
    (text: string, type: "success" | "error" | "info" = "info", duration = 3400) => {
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
      }
      setStatus({ type, text });
      statusTimerRef.current = setTimeout(() => {
        setStatus(null);
      }, duration);
    },
    [],
  );

  const refreshData = useCallback(async () => {
    try {
      const [activeGame, frame, appSettings, gfx, cfg] = await Promise.all([
        runningGame().catch(() => null),
        ingameGetPauseFrame().catch(() => null),
        getSettings().catch(() => null),
        getGraphicsSettings().catch(() => null),
        getControllerMapping().catch(() => null),
      ]);

      setGame(activeGame);
      if (frame) {
        setPauseFrame(frame);
      }

      if (appSettings?.theme) {
        setTheme(appSettings.theme);
      }
      if (gfx) {
        setGraphics(gfx);
        if (typeof gfx.audio_volume === "number") {
          setVolume(gfx.audio_volume);
          prevVolRef.current = gfx.audio_volume;
        }
      }
      if (cfg) {
        setQuickMapping(normalizeMapping(cfg));
      }
      if (activeGame) {
        const loadedSlots = await listSlots(activeGame.game_id).catch(() => []);
        setSlots(loadedSlots);
      }
    } catch (err) {
      console.error("Error refreshing in-game data:", err);
    }
  }, []);

  // Listen to explicit open/close events from Rust + live pause screenshot events
  useEffect(() => {
    refreshData();

    const unlistenOpened = listen("ingame-opened", () => {
      startEnterTransition();
      refreshData();
    });

    const unlistenCloseReq = listen("ingame-close-request", () => {
      handleContinueRef.current();
    });

    const unlistenFrame = listen<string>("ingame-pause-frame", (event) => {
      if (event.payload) {
        setPauseFrame(event.payload);
      }
    });

    return () => {
      clearTransitionTimers();
      unlistenOpened.then((fn) => fn());
      unlistenCloseReq.then((fn) => fn());
      unlistenFrame.then((fn) => fn());
    };
  }, [clearTransitionTimers, refreshData, startEnterTransition]);

  const finishResumeNow = useCallback(async () => {
    try {
      await ingameContinue();
      try {
        await getCurrentWindow().hide();
      } catch {}
    } catch (err) {
      console.error("Error continuing game:", err);
    } finally {
      isClosingRef.current = false;
      setTransitionPhase("idle");
      setFlipTarget(null);
    }
  }, []);

  const handleContinue = useCallback(async () => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    clearTransitionTimers();

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      await finishResumeNow();
      return;
    }

    // Reverse FLIP expand from Hero Card back to fullscreen when on the "Juego" tab
    if (activeTab === "game") {
      const target = measureHeroFlipTarget();
      if (target) {
        setFlipTarget(target);
        setTransitionPhase("exiting-flip-init");
        raf1Ref.current = requestAnimationFrame(() => {
          raf2Ref.current = requestAnimationFrame(() => {
            setTransitionPhase("exiting-flip");
            transitionTimerRef.current = setTimeout(() => {
              void finishResumeNow();
            }, 215);
          });
        });
        return;
      }
    }

    // Clean fast fade-out when resuming from "Estados" or "Ajustes" (no tab jump)
    setFlipTarget(null);
    setTransitionPhase("exiting-fade");
    transitionTimerRef.current = setTimeout(() => {
      void finishResumeNow();
    }, 155);
  }, [activeTab, clearTransitionTimers, finishResumeNow, measureHeroFlipTarget]);

  useEffect(() => {
    handleContinueRef.current = handleContinue;
  }, [handleContinue]);

  const handleResetGame = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await ingameReset();
      setConfirmReset(false);
      try {
        await getCurrentWindow().hide();
      } catch {}
    } catch (err: any) {
      showStatus(`Error al reiniciar: ${err?.toString() || err}`, "error");
    } finally {
      setBusy(false);
    }
  }, [busy, showStatus]);

  const handleQuitGame = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    showStatus("Cerrando emulador de manera limpia...", "info", 5000);
    try {
      await ingameQuit();
    } catch (err) {
      console.error("Error quitting in-game:", err);
    } finally {
      setBusy(false);
    }
  }, [busy, showStatus]);

  const handleSaveToSlot = useCallback(
    async (slotNum: number) => {
      if (busy || !game) return;
      setBusy(true);
      setBusySlot(slotNum);
      showStatus(`Guardando partida en Ranura ${slotNum}...`, "info", 5000);
      try {
        await saveSlot(slotNum);
        await refreshData();
        setConfirmOverwriteSlot(null);
        showStatus(`Partida guardada en Ranura ${slotNum}`, "success");
      } catch (err: any) {
        showStatus(`Error al guardar: ${err?.toString() || err}`, "error");
      } finally {
        setBusy(false);
        setBusySlot(null);
      }
    },
    [busy, game, refreshData, showStatus],
  );

  const handleLoadSlot = useCallback(
    async (slotNum: number, file: string) => {
      if (busy || !game) return;
      setBusy(true);
      setBusySlot(slotNum);
      try {
        await loadSlot(game.game_id, file);
        await ingameContinue();
        try {
          await getCurrentWindow().hide();
        } catch {}
      } catch (err: any) {
        showStatus(`Error al cargar: ${err?.toString() || err}`, "error");
      } finally {
        setBusy(false);
        setBusySlot(null);
      }
    },
    [busy, game, showStatus],
  );

  const handleDeleteSlot = useCallback(
    async (slotNum: number, file: string) => {
      if (busy || !game) return;
      setBusy(true);
      try {
        await deleteSlot(game.game_id, file);
        await refreshData();
        setConfirmDeleteSlot(null);
        showStatus(`Partida de la Ranura ${slotNum} eliminada`, "info");
      } catch (err: any) {
        showStatus(`Error al eliminar: ${err?.toString() || err}`, "error");
      } finally {
        setBusy(false);
        setBusySlot(null);
      }
    },
    [busy, game, refreshData, showStatus],
  );

  const applyVolume = useCallback(async (newVol: number) => {
    const clamped = Math.max(0, Math.min(100, newVol));
    const prevVol = prevVolRef.current;
    setVolume(clamped);
    const diff = clamped - prevVol;
    const steps = Math.trunc(diff / 2);
    if (steps !== 0) {
      prevVolRef.current = clamped;
      try {
        await ingameVolume(steps);
      } catch (err) {
        console.error("Error setting volume:", err);
      }
    }
  }, []);

  const handleToggleMute = useCallback(async () => {
    try {
      await ingameMute();
      setIsMuted((m) => !m);
    } catch (err) {
      console.error("Error toggling mute:", err);
    }
  }, []);

  const handleGraphicsPatch = useCallback(
    async (patch: Partial<GraphicsSettings>) => {
      const next: GraphicsSettings = { ...graphics, ...patch };
      setGraphics(next);
      try {
        await saveGraphicsSettings(next);
        setGraphicsDirty(true);
        showStatus("Ajuste de pantalla guardado", "success", 2400);
      } catch (err: any) {
        showStatus(`Error al guardar pantalla: ${err?.toString() || err}`, "error");
      }
    },
    [graphics, showStatus],
  );

  const handleQuickMappingPatch = useCallback(
    async (patch: Partial<ControllerMapping>) => {
      const next = normalizeMapping({ ...quickMapping, ...patch });
      setQuickMapping(next);
      try {
        await saveControllerMapping(next);
        setMappingSaved(true);
        setConfirmRelaunch(false);
      } catch (err: any) {
        showStatus(`Error al guardar mapeo: ${err?.toString() || err}`, "error");
      }
    },
    [quickMapping, showStatus],
  );

  const handleApplySeamless = useCallback(async () => {
    if (busy || relaunching || !game) return;
    setRelaunching(true);
    setBusy(true);
    showStatus("Guardando punto exacto y aplicando cambios...", "info", 10000);
    try {
      const result = await ingameApplyMappingSeamless();
      if (result === "fallback_restart_required") {
        setConfirmRelaunch(true);
        showStatus(
          "Este core no permitió savestate automático. Podés reiniciar desde el inicio o aplicar más tarde.",
          "info",
          5500,
        );
      } else {
        setMappingSaved(false);
        setGraphicsDirty(false);
        setConfirmRelaunch(false);
        try {
          await getCurrentWindow().hide();
        } catch {}
      }
    } catch (err: any) {
      showStatus(`Error al aplicar cambios: ${err?.toString() || err}`, "error");
    } finally {
      setRelaunching(false);
      setBusy(false);
    }
  }, [busy, relaunching, game, showStatus]);

  const handleRelaunchToApply = useCallback(async () => {
    if (busy || relaunching || !game) return;
    setRelaunching(true);
    setBusy(true);
    showStatus("Reiniciando el juego para aplicar los cambios...", "info", 10000);
    try {
      await ingameQuit();
      const deadline = Date.now() + 9000;
      let stopped = false;
      while (Date.now() < deadline) {
        try {
          if (!(await isGameRunning())) {
            stopped = true;
            break;
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 250));
      }
      if (!stopped) {
        throw new Error("El emulador no se cerró a tiempo.");
      }
      await launchGame(game.rom_path, { skipIntro: true });
      setConfirmRelaunch(false);
      setMappingSaved(false);
      setGraphicsDirty(false);
      try {
        await getCurrentWindow().hide();
      } catch {}
    } catch (err: any) {
      showStatus(`Error al reiniciar: ${err?.toString() || err}`, "error");
    } finally {
      setRelaunching(false);
      setBusy(false);
    }
  }, [busy, relaunching, game, showStatus]);

  const cycleTopTab = useCallback((dir: -1 | 1) => {
    setActiveTab((prev) => {
      const idx = TOP_TABS.indexOf(prev);
      const nextIdx = (idx + dir + TOP_TABS.length) % TOP_TABS.length;
      return TOP_TABS[nextIdx];
    });
  }, []);

  const triggerGameAction = useCallback(
    (idx: number) => {
      if (idx === 0) {
        handleContinue();
      } else if (idx === 1) {
        handleSaveToSlot(focusedSlot);
      } else if (idx === 2) {
        if (confirmReset) {
          handleResetGame();
        } else {
          setConfirmQuit(false);
          setConfirmReset(true);
        }
      } else if (idx === 3) {
        if (confirmQuit) {
          handleQuitGame();
        } else {
          setConfirmReset(false);
          setConfirmQuit(true);
        }
      }
    },
    [
      confirmQuit,
      confirmReset,
      focusedSlot,
      handleContinue,
      handleQuitGame,
      handleResetGame,
      handleSaveToSlot,
    ],
  );

  // Detect keyboard/mouse usage -> switch inputMode to "keyboard"
  useEffect(() => {
    const onPointer = () => setInputMode("keyboard");
    window.addEventListener("mousemove", onPointer, { passive: true });
    window.addEventListener("mousedown", onPointer, { passive: true });
    return () => {
      window.removeEventListener("mousemove", onPointer);
      window.removeEventListener("mousedown", onPointer);
    };
  }, []);

  // Keyboard navigation & global shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      setInputMode("keyboard");

      if (showMapping) return;

      const targetTag = (e.target as HTMLElement | null)?.tagName;
      const isFormInput = targetTag === "INPUT" || targetTag === "TEXTAREA" || targetTag === "SELECT";

      if (e.key === "Escape") {
        e.preventDefault();
        // Prevent the opening Escape press from immediately closing the menu
        if (Date.now() - openedAtRef.current < 420) {
          return;
        }
        if (confirmQuit) {
          setConfirmQuit(false);
          return;
        }
        if (confirmReset) {
          setConfirmReset(false);
          return;
        }
        if (confirmRelaunch) {
          setConfirmRelaunch(false);
          return;
        }
        if (confirmOverwriteSlot !== null) {
          setConfirmOverwriteSlot(null);
          return;
        }
        if (confirmDeleteSlot !== null) {
          setConfirmDeleteSlot(null);
          return;
        }
        handleContinue();
        return;
      }

      if (e.key === "F9") {
        e.preventDefault();
        handleContinue();
        return;
      }

      // Top tab switching with Q / E
      if (!isFormInput && (e.key === "q" || e.key === "Q")) {
        e.preventDefault();
        cycleTopTab(-1);
        return;
      }
      if (!isFormInput && (e.key === "e" || e.key === "E")) {
        e.preventDefault();
        cycleTopTab(1);
        return;
      }

      if (activeTab === "game") {
        if (e.key === "ArrowRight") {
          e.preventDefault();
          setGameFocusArea("actions");
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          setGameFocusArea("hero");
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          setGameFocusArea("actions");
          setGameActionIdx((prev) => (prev < 3 ? prev + 1 : 0));
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          setGameFocusArea("actions");
          setGameActionIdx((prev) => (prev > 0 ? prev - 1 : 3));
        } else if (e.key === "Enter") {
          e.preventDefault();
          if (gameFocusArea === "hero") {
            handleContinue();
          } else {
            triggerGameAction(gameActionIdx);
          }
        }
        return;
      }

      if (activeTab === "slots") {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          setFocusedSlot((prev) => (prev > 1 ? prev - 1 : 5));
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          setFocusedSlot((prev) => (prev < 5 ? prev + 1 : 1));
        } else if (["1", "2", "3", "4", "5"].includes(e.key)) {
          setFocusedSlot(parseInt(e.key, 10));
        }
        return;
      }

      if (activeTab === "settings" && !isFormInput) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setSettingsCategory((prev) => {
            const i = SETTINGS_CATEGORIES.indexOf(prev);
            return SETTINGS_CATEGORIES[(i + 1) % SETTINGS_CATEGORIES.length];
          });
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          setSettingsCategory((prev) => {
            const i = SETTINGS_CATEGORIES.indexOf(prev);
            return SETTINGS_CATEGORIES[(i - 1 + SETTINGS_CATEGORIES.length) % SETTINGS_CATEGORIES.length];
          });
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    activeTab,
    confirmDeleteSlot,
    confirmOverwriteSlot,
    confirmQuit,
    confirmRelaunch,
    confirmReset,
    cycleTopTab,
    gameActionIdx,
    gameFocusArea,
    handleContinue,
    showMapping,
    triggerGameAction,
  ]);

  // Unified Gamepad polling: input-mode detection + console navigation + live tester in Controles
  useEffect(() => {
    if (showMapping) {
      setLivePressedKeys(new Set());
      return;
    }

    let animId = 0;
    let lastTick = 0;

    const tick = (now: number) => {
      if (now - lastTick >= 40) {
        lastTick = now;
        const pads = navigator.getGamepads ? navigator.getGamepads() : [];
        const pad = pads[0] || pads.find((p) => p !== null) || null;

        if (pad) {
          // Live schematic telemetry when viewing Controles
          if (activeTab === "settings" && settingsCategory === "controls") {
            const sample = sampleGamepadTelemetry(pad, quickMapping);
            setConnectedPadName(sample.connected ? sample.id : null);
            setLivePressedKeys(sample.pressedKeys);
          } else {
            setConnectedPadName(pad.id);
          }

          const isDown = (idx: number) => Boolean(pad.buttons[idx]?.pressed);
          const wasDown = (idx: number) => Boolean(prevPadButtonsRef.current[idx]);
          const justPressed = (idx: number) => isDown(idx) && !wasDown(idx);

          const lx = pad.axes[0] ?? 0;
          const ly = pad.axes[1] ?? 0;
          const anyButtonDown = pad.buttons.some((b) => b.pressed);
          const anyStickMoved = Math.abs(lx) > 0.45 || Math.abs(ly) > 0.45;

          if (anyButtonDown || anyStickMoved) {
            setInputMode("gamepad");
          }

          // Bumpers LB (4) / RB (5) switch top tabs
          if (justPressed(4)) {
            cycleTopTab(-1);
          } else if (justPressed(5)) {
            cycleTopTab(1);
          }

          // B (1) -> dismiss confirmation or resume game
          if (justPressed(1)) {
            if (confirmQuit) setConfirmQuit(false);
            else if (confirmReset) setConfirmReset(false);
            else if (confirmRelaunch) setConfirmRelaunch(false);
            else if (confirmOverwriteSlot !== null) setConfirmOverwriteSlot(null);
            else if (confirmDeleteSlot !== null) setConfirmDeleteSlot(null);
            else handleContinue();
          }

          // A (0) -> confirm/activate focused item
          if (justPressed(0)) {
            if (activeTab === "game") {
              if (gameFocusArea === "hero") handleContinue();
              else triggerGameAction(gameActionIdx);
            } else if (activeTab === "slots") {
              const fileName = `slot_${focusedSlot}.state`;
              const slotData = slots.find((s) => s.file === fileName);
              if (slotData) handleLoadSlot(focusedSlot, fileName);
              else handleSaveToSlot(focusedSlot);
            }
          }

          // Directional navigation (D-pad 12..15 or left stick with repeat cooldown)
          const canStickNav = now - lastStickNavRef.current > 220;
          const navUp = justPressed(12) || (canStickNav && ly < -0.55);
          const navDown = justPressed(13) || (canStickNav && ly > 0.55);
          const navLeft = justPressed(14) || (canStickNav && lx < -0.55);
          const navRight = justPressed(15) || (canStickNav && lx > 0.55);

          if (navUp || navDown || navLeft || navRight) {
            lastStickNavRef.current = now;
            if (activeTab === "game") {
              if (navLeft) setGameFocusArea("hero");
              else if (navRight) setGameFocusArea("actions");
              else if (navDown) {
                setGameFocusArea("actions");
                setGameActionIdx((prev) => (prev < 3 ? prev + 1 : 0));
              } else if (navUp) {
                setGameFocusArea("actions");
                setGameActionIdx((prev) => (prev > 0 ? prev - 1 : 3));
              }
            } else if (activeTab === "slots") {
              if (navLeft) setFocusedSlot((prev) => (prev > 1 ? prev - 1 : 5));
              else if (navRight) setFocusedSlot((prev) => (prev < 5 ? prev + 1 : 1));
            } else if (activeTab === "settings") {
              if (navDown) {
                setSettingsCategory((prev) => {
                  const i = SETTINGS_CATEGORIES.indexOf(prev);
                  return SETTINGS_CATEGORIES[(i + 1) % SETTINGS_CATEGORIES.length];
                });
              } else if (navUp) {
                setSettingsCategory((prev) => {
                  const i = SETTINGS_CATEGORIES.indexOf(prev);
                  return SETTINGS_CATEGORIES[
                    (i - 1 + SETTINGS_CATEGORIES.length) % SETTINGS_CATEGORIES.length
                  ];
                });
              } else if (settingsCategory === "audio") {
                if (navLeft) applyVolume(volume - 5);
                else if (navRight) applyVolume(volume + 5);
              }
            }
          }

          const nextPrev: Record<number, boolean> = {};
          for (let i = 0; i < pad.buttons.length; i++) {
            nextPrev[i] = Boolean(pad.buttons[i]?.pressed);
          }
          prevPadButtonsRef.current = nextPrev;
        } else {
          setConnectedPadName(null);
          setLivePressedKeys(new Set());
        }
      }
      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [
    activeTab,
    applyVolume,
    confirmDeleteSlot,
    confirmOverwriteSlot,
    confirmQuit,
    confirmRelaunch,
    confirmReset,
    cycleTopTab,
    focusedSlot,
    gameActionIdx,
    gameFocusArea,
    handleContinue,
    handleLoadSlot,
    handleSaveToSlot,
    quickMapping,
    settingsCategory,
    showMapping,
    slots,
    triggerGameAction,
    volume,
  ]);

  const platform = getPlatformInfo(game?.rom_path);
  const allSlots = [1, 2, 3, 4, 5];
  const currentAspectIdx = Math.max(
    0,
    ASPECT_RATIO_OPTIONS.findIndex((o) => o.value === (graphics.aspect_ratio || "auto")),
  );

  const cycleAspectRatio = (dir: -1 | 1) => {
    const nextIdx =
      (currentAspectIdx + dir + ASPECT_RATIO_OPTIONS.length) % ASPECT_RATIO_OPTIONS.length;
    handleGraphicsPatch({ aspect_ratio: ASPECT_RATIO_OPTIONS[nextIdx].value });
  };

  const resolveMediaSrc = (path?: string | null): string | null => {
    if (!path) return null;
    if (path.startsWith("http://") || path.startsWith("https://") || path.startsWith("data:")) {
      return path;
    }
    try {
      return convertFileSrc(path);
    } catch {
      return null;
    }
  };

  const fallbackArtworkSrc =
    resolveMediaSrc(game?.hero_path) || resolveMediaSrc(game?.cover_path) || null;
  const heroVisualSrc = pauseFrame || fallbackArtworkSrc;
  const logoSrc = resolveMediaSrc(game?.logo_path);

  const heroMetaParts = [
    game?.game_name || "Juego en ejecución",
    game?.platform || platform.name,
    game?.release_year ? String(game.release_year) : null,
    game?.developer || null,
  ].filter(Boolean) as string[];

  const isFlipActive =
    transitionPhase === "entering-init" ||
    transitionPhase === "entering" ||
    transitionPhase === "exiting-flip-init" ||
    transitionPhase === "exiting-flip";

  const flipLayerStyle: React.CSSProperties | undefined = (() => {
    if (!isFlipActive) return undefined;
    const atCard =
      (transitionPhase === "entering" || transitionPhase === "exiting-flip-init") && flipTarget;
    if (atCard && flipTarget) {
      return {
        transform: `translate3d(${flipTarget.left}px, ${flipTarget.top}px, 0) scale(${flipTarget.sx}, ${flipTarget.sy})`,
        borderRadius: `${flipTarget.radiusX}px / ${flipTarget.radiusY}px`,
      };
    }
    return {
      transform: "translate3d(0px, 0px, 0) scale(1, 1)",
      borderRadius: "0px",
    };
  })();

  return (
    <div
      className={`ingame-backdrop phase-${transitionPhase}`}
      data-theme={theme}
    >
      {/* Translucent blurred live game / artwork ambient backdrop */}
      {heroVisualSrc && (
        <img
          src={heroVisualSrc}
          alt=""
          aria-hidden="true"
          className="ingame-ambient-bg"
        />
      )}
      <div className="ingame-ambient-veil" aria-hidden="true" />

      {/* GPU-composited FLIP transition layer (fullscreen <-> Hero Card) */}
      {isFlipActive && (
        <div
          className={`ingame-flip-layer phase-${transitionPhase}`}
          style={flipLayerStyle}
          aria-hidden="true"
        >
          {fallbackArtworkSrc ? (
            <img src={fallbackArtworkSrc} alt="" className="ingame-hero-img" />
          ) : (
            <div className="ingame-hero-fallback">
              <div className="ingame-hero-play-glyph">
                <PlayIcon size={64} />
              </div>
            </div>
          )}
          {pauseFrame && (
            <img
              src={pauseFrame}
              alt=""
              className="ingame-hero-img ingame-hero-img-live"
            />
          )}
        </div>
      )}

      <div className="ingame-shell">
        {/* Top Console Navigation Bar */}
        <header className="ingame-topbar">
          <div className="ingame-topbar-tabs" role="tablist" aria-label="Menú de pausa">
            <button
              type="button"
              className="ingame-bumper-pill"
              onClick={() => cycleTopTab(-1)}
              title="Pestaña anterior"
              disabled={busy}
            >
              {inputMode === "gamepad" ? "LB" : "Q"}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "game"}
              className={`ingame-top-tab ${activeTab === "game" ? "active" : ""}`}
              onClick={() => setActiveTab("game")}
              disabled={busy}
            >
              <PlayIcon size={18} />
              <span>Juego</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "slots"}
              className={`ingame-top-tab ${activeTab === "slots" ? "active" : ""}`}
              onClick={() => setActiveTab("slots")}
              disabled={busy}
            >
              <SaveIcon size={18} />
              <span>Estados</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "settings"}
              className={`ingame-top-tab ${activeTab === "settings" ? "active" : ""}`}
              onClick={() => setActiveTab("settings")}
              disabled={busy}
            >
              <GearIcon size={18} />
              <span>Ajustes</span>
            </button>

            <button
              type="button"
              className="ingame-bumper-pill"
              onClick={() => cycleTopTab(1)}
              title="Siguiente pestaña"
              disabled={busy}
            >
              {inputMode === "gamepad" ? "RB" : "E"}
            </button>
          </div>

          <div className="ingame-topbar-brand">
            <span className="ingame-wordmark">
              NewGame<span className="ingame-wordmark-plus">+</span>
            </span>
            <span className="ingame-brand-pill">{platform.tag}</span>
            <span className="ingame-session-clock">{currentTime}</span>
          </div>
        </header>

        {/* Floating Status Toast */}
        {status && (
          <div className={`ingame-status-toast ${status.type}`} role="status">
            <span className="ingame-status-dot" />
            <span>{status.text}</span>
          </div>
        )}

        {/* Main View Area */}
        <main className="ingame-stage">
          {/* ================= TAB 1: JUEGO ================= */}
          {activeTab === "game" && (
            <div className="ingame-game-split">
              {/* Left Column: Giant 16:9 Hero Resume Card */}
              <div className="ingame-hero-col">
                <button
                  ref={heroCardRef}
                  type="button"
                  className={`ingame-hero-card ${gameFocusArea === "hero" ? "is-focused" : ""} ${
                    isFlipActive ? "is-flip-hidden" : ""
                  }`}
                  onClick={handleContinue}
                  onMouseEnter={() => setGameFocusArea("hero")}
                  disabled={busy}
                >
                  {fallbackArtworkSrc ? (
                    <img
                      src={fallbackArtworkSrc}
                      alt={game?.game_name || "Juego en pausa"}
                      className="ingame-hero-img"
                    />
                  ) : !pauseFrame ? (
                    <div className="ingame-hero-fallback">
                      <div className="ingame-hero-play-glyph">
                        <PlayIcon size={64} />
                      </div>
                    </div>
                  ) : null}

                  {pauseFrame && (
                    <img
                      src={pauseFrame}
                      alt={game?.game_name || "Juego en pausa"}
                      className="ingame-hero-img ingame-hero-img-live"
                    />
                  )}

                  <div className="ingame-hero-scrim" />

                  {logoSrc && (
                    <img
                      src={logoSrc}
                      alt={game?.game_name || ""}
                      className="ingame-hero-logo"
                    />
                  )}

                  <span className="ingame-live-badge">
                    <span className="ingame-live-dot" />
                    En el juego
                  </span>

                  <div className="ingame-hero-overlay-copy">
                    <span className="ingame-hero-cta">Volver al juego</span>
                  </div>
                </button>

                <div className="ingame-hero-meta">
                  {heroMetaParts.map((part, idx) => (
                    <React.Fragment key={`${part}-${idx}`}>
                      {idx > 0 && <span className="ingame-hero-sep">·</span>}
                      <span className={idx === 0 ? "ingame-hero-game-name" : ""}>{part}</span>
                    </React.Fragment>
                  ))}
                </div>
              </div>

              {/* Right Column: Translucent Dark Glass Actions Panel */}
              <div className="ingame-actions-panel">
                <button
                  type="button"
                  className={`ingame-action-row ${
                    gameFocusArea === "actions" && gameActionIdx === 0 ? "is-focused" : ""
                  }`}
                  onClick={handleContinue}
                  onMouseEnter={() => {
                    setGameFocusArea("actions");
                    setGameActionIdx(0);
                  }}
                  disabled={busy}
                >
                  <span className="ingame-action-icon">
                    <PlayIcon size={22} />
                  </span>
                  <span className="ingame-action-label">Continuar</span>
                </button>

                <button
                  type="button"
                  className={`ingame-action-row ${
                    gameFocusArea === "actions" && gameActionIdx === 1 ? "is-focused" : ""
                  }`}
                  onClick={() => handleSaveToSlot(focusedSlot)}
                  onMouseEnter={() => {
                    setGameFocusArea("actions");
                    setGameActionIdx(1);
                  }}
                  disabled={busy}
                >
                  <span className="ingame-action-icon">
                    <SaveIcon size={22} />
                  </span>
                  <span className="ingame-action-label">
                    Guardar rápido <span className="ingame-action-meta">(Ranura {focusedSlot})</span>
                  </span>
                </button>

                {confirmReset ? (
                  <div className="ingame-action-confirm">
                    <span>¿Reiniciar el juego?</span>
                    <div className="ingame-action-confirm-btns">
                      <button
                        type="button"
                        className="ingame-confirm-primary"
                        onClick={handleResetGame}
                        disabled={busy}
                      >
                        Sí, reiniciar
                      </button>
                      <button
                        type="button"
                        className="ingame-confirm-cancel"
                        onClick={() => setConfirmReset(false)}
                        disabled={busy}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={`ingame-action-row ${
                      gameFocusArea === "actions" && gameActionIdx === 2 ? "is-focused" : ""
                    }`}
                    onClick={() => {
                      setConfirmQuit(false);
                      setConfirmReset(true);
                    }}
                    onMouseEnter={() => {
                      setGameFocusArea("actions");
                      setGameActionIdx(2);
                    }}
                    disabled={busy}
                  >
                    <span className="ingame-action-icon">
                      <svg
                        viewBox="0 0 24 24"
                        width="22"
                        height="22"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                        <path d="M3 3v5h5" />
                      </svg>
                    </span>
                    <span className="ingame-action-label">Reiniciar el juego</span>
                  </button>
                )}

                {confirmQuit ? (
                  <div className="ingame-action-confirm danger">
                    <span>¿Salir al menú principal?</span>
                    <div className="ingame-action-confirm-btns">
                      <button
                        type="button"
                        className="ingame-confirm-danger"
                        onClick={handleQuitGame}
                        disabled={busy}
                      >
                        Sí, salir
                      </button>
                      <button
                        type="button"
                        className="ingame-confirm-cancel"
                        onClick={() => setConfirmQuit(false)}
                        disabled={busy}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={`ingame-action-row danger ${
                      gameFocusArea === "actions" && gameActionIdx === 3 ? "is-focused" : ""
                    }`}
                    onClick={() => {
                      setConfirmReset(false);
                      setConfirmQuit(true);
                    }}
                    onMouseEnter={() => {
                      setGameFocusArea("actions");
                      setGameActionIdx(3);
                    }}
                    disabled={busy}
                  >
                    <span className="ingame-action-icon">
                      <svg
                        viewBox="0 0 24 24"
                        width="22"
                        height="22"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M18.36 6.64a9 9 0 1 1-12.73 0" />
                        <line x1="12" y1="2" x2="12" y2="12" />
                      </svg>
                    </span>
                    <span className="ingame-action-label">Salir del juego</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ================= TAB 2: ESTADOS ================= */}
          {activeTab === "slots" && (
            <div className="ingame-slots-section">
              <div className="ingame-section-head">
                <h2>Ranuras de Guardado</h2>
                <span>Guarda o retoma tu partida al instante en cualquiera de las 5 ranuras</span>
              </div>

              <div className="ingame-slots-grid" role="region" aria-label="Ranuras de guardado">
                {allSlots.map((num) => {
                  const fileName = `slot_${num}.state`;
                  const slotData = slots.find((s) => s.file === fileName);
                  const hasSave = !!slotData;
                  const isFocused = focusedSlot === num;
                  const isSlotBusy = busy && busySlot === num;
                  const isOverwriting = confirmOverwriteSlot === num;
                  const isDeleting = confirmDeleteSlot === num;

                  return (
                    <div
                      key={num}
                      className={`igm-slot-card ${hasSave ? "occupied" : "empty"} ${
                        isFocused ? "focused" : ""
                      } ${isSlotBusy ? "busy" : ""}`}
                      onClick={() => setFocusedSlot(num)}
                      onMouseEnter={() => setFocusedSlot(num)}
                      role="group"
                      aria-label={`Ranura ${num}`}
                    >
                      <div className="igm-card-header">
                        <span className="igm-slot-badge">Ranura {num}</span>
                        {hasSave && !isDeleting && (
                          <button
                            type="button"
                            className="igm-btn-trash"
                            title={`Eliminar guardado de ranura ${num}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteSlot(num);
                            }}
                            disabled={busy}
                          >
                            <svg
                              viewBox="0 0 24 24"
                              width="14"
                              height="14"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <polyline points="3 6 5 6 21 6" />
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            </svg>
                          </button>
                        )}
                      </div>

                      <div className="igm-thumb-area">
                        {hasSave ? (
                          slotData?.thumbnail ? (
                            <img
                              src={slotData.thumbnail}
                              alt={`Captura de Ranura ${num}`}
                              className="igm-thumb-img"
                              loading="lazy"
                            />
                          ) : (
                            <div className="igm-thumb-fallback">
                              <GamepadIcon size={26} />
                              <span>Partida guardada</span>
                            </div>
                          )
                        ) : (
                          <div className="igm-empty-dashbox">
                            <span className="igm-empty-plus">+</span>
                            <span>Vacía</span>
                          </div>
                        )}
                      </div>

                      <div className="igm-meta-row">
                        {hasSave ? (
                          <>
                            <span
                              className="igm-meta-date"
                              title={
                                slotData.modified
                                  ? new Date(slotData.modified * 1000).toLocaleString()
                                  : ""
                              }
                            >
                              {formatSlotDate(slotData.modified)}
                            </span>
                            <span className="igm-meta-size">{formatSlotSize(slotData.size)}</span>
                          </>
                        ) : (
                          <span className="igm-meta-available">Disponible</span>
                        )}
                      </div>

                      <div className="igm-actions-zone" onClick={(e) => e.stopPropagation()}>
                        {!hasSave && (
                          <button
                            type="button"
                            className="igm-btn-save-here"
                            onClick={() => handleSaveToSlot(num)}
                            disabled={busy}
                          >
                            {isSlotBusy ? "Guardando..." : "+ Guardar aquí"}
                          </button>
                        )}

                        {hasSave && !isOverwriting && !isDeleting && (
                          <div className="igm-action-buttons">
                            <button
                              type="button"
                              className="igm-btn-load"
                              onClick={() => handleLoadSlot(num, fileName)}
                              disabled={busy}
                            >
                              {isSlotBusy ? (
                                "Cargando..."
                              ) : (
                                <>
                                  <ZapIcon size={13} />
                                  <span>Cargar</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              className="igm-btn-overwrite"
                              onClick={() => setConfirmOverwriteSlot(num)}
                              disabled={busy}
                            >
                              <span>Sobrescribir</span>
                            </button>
                          </div>
                        )}

                        {isOverwriting && (
                          <div className="igm-confirm-box overwrite">
                            <span>¿Sobrescribir?</span>
                            <div className="igm-confirm-buttons">
                              <button
                                type="button"
                                className="igm-btn-confirm-yes"
                                onClick={() => handleSaveToSlot(num)}
                                disabled={busy}
                              >
                                Sí
                              </button>
                              <button
                                type="button"
                                className="igm-btn-confirm-no"
                                onClick={() => setConfirmOverwriteSlot(null)}
                                disabled={busy}
                              >
                                No
                              </button>
                            </div>
                          </div>
                        )}

                        {isDeleting && (
                          <div className="igm-confirm-box delete">
                            <span>¿Eliminar?</span>
                            <div className="igm-confirm-buttons">
                              <button
                                type="button"
                                className="igm-btn-confirm-delete"
                                onClick={() => handleDeleteSlot(num, fileName)}
                                disabled={busy}
                              >
                                Sí
                              </button>
                              <button
                                type="button"
                                className="igm-btn-confirm-no"
                                onClick={() => setConfirmDeleteSlot(null)}
                                disabled={busy}
                              >
                                No
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ================= TAB 3: AJUSTES ================= */}
          {activeTab === "settings" && (
            <div className="ingame-settings-split">
              {/* Left Category Rail */}
              <aside className="ingame-settings-rail" aria-label="Categorías de ajustes">
                <button
                  type="button"
                  className={`ingame-rail-item ${settingsCategory === "audio" ? "active" : ""}`}
                  onClick={() => setSettingsCategory("audio")}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                  </svg>
                  <span>Sonido</span>
                </button>

                <button
                  type="button"
                  className={`ingame-rail-item ${settingsCategory === "video" ? "active" : ""}`}
                  onClick={() => setSettingsCategory("video")}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="2" y="3" width="20" height="14" rx="2" />
                    <line x1="8" y1="21" x2="16" y2="21" />
                    <line x1="12" y1="17" x2="12" y2="21" />
                  </svg>
                  <span>Pantalla</span>
                </button>

                <button
                  type="button"
                  className={`ingame-rail-item ${settingsCategory === "controls" ? "active" : ""}`}
                  onClick={() => setSettingsCategory("controls")}
                >
                  <GamepadIcon size={18} />
                  <span>Controles</span>
                </button>
              </aside>

              {/* Right Settings Panel */}
              <section className="ingame-settings-pane">
                {settingsCategory === "audio" && (
                  <div className="ingame-settings-list">
                    <div className="ingame-setting-row">
                      <div className="ingame-setting-copy">
                        <strong>Volumen del juego</strong>
                        <span>Ajuste inmediato en tiempo real sobre RetroArch</span>
                      </div>
                      <div className="ingame-volume-control">
                        <button
                          type="button"
                          className="ingame-stepper-btn"
                          onClick={() => applyVolume(volume - 5)}
                          disabled={busy}
                          aria-label="Bajar volumen"
                        >
                          −
                        </button>
                        <input
                          type="range"
                          min="0"
                          max="100"
                          value={volume}
                          onChange={(e) => applyVolume(parseInt(e.target.value, 10))}
                          className="ingame-range-slider"
                          disabled={busy}
                          aria-label="Volumen del juego"
                        />
                        <button
                          type="button"
                          className="ingame-stepper-btn"
                          onClick={() => applyVolume(volume + 5)}
                          disabled={busy}
                          aria-label="Subir volumen"
                        >
                          +
                        </button>
                        <span className="ingame-setting-value">{volume}%</span>
                      </div>
                    </div>

                    <label className="ingame-setting-row clickable">
                      <div className="ingame-setting-copy">
                        <strong>Silenciar sonido</strong>
                        <span>Activa o desactiva el audio del emulador</span>
                      </div>
                      <div className="ingame-switch-wrap">
                        <input
                          type="checkbox"
                          checked={isMuted}
                          onChange={handleToggleMute}
                          disabled={busy}
                        />
                        <span className="ingame-switch-track" />
                      </div>
                    </label>
                  </div>
                )}

                {settingsCategory === "video" && (
                  <div className="ingame-settings-list">
                    <label className="ingame-setting-row clickable">
                      <div className="ingame-setting-copy">
                        <strong>Suavizado bilinear</strong>
                        <span>Difumina píxeles duros para un aspecto más suave</span>
                      </div>
                      <div className="ingame-switch-wrap">
                        <input
                          type="checkbox"
                          checked={graphics.video_smooth}
                          onChange={(e) => handleGraphicsPatch({ video_smooth: e.target.checked })}
                          disabled={busy}
                        />
                        <span className="ingame-switch-track" />
                      </div>
                    </label>

                    <label className="ingame-setting-row clickable">
                      <div className="ingame-setting-copy">
                        <strong>Escala entera (Pixel Perfect)</strong>
                        <span>Mantiene píxeles nítidos sin distorsión</span>
                      </div>
                      <div className="ingame-switch-wrap">
                        <input
                          type="checkbox"
                          checked={graphics.video_scale_integer}
                          onChange={(e) =>
                            handleGraphicsPatch({ video_scale_integer: e.target.checked })
                          }
                          disabled={busy}
                        />
                        <span className="ingame-switch-track" />
                      </div>
                    </label>

                    <div className="ingame-setting-row">
                      <div className="ingame-setting-copy">
                        <strong>Proporción de la imagen</strong>
                        <span>Relación de aspecto para el emulador</span>
                      </div>
                      <div className="ingame-stepper-select">
                        <button
                          type="button"
                          className="ingame-stepper-btn"
                          onClick={() => cycleAspectRatio(-1)}
                          disabled={busy}
                          aria-label="Proporción anterior"
                        >
                          ‹
                        </button>
                        <span className="ingame-stepper-val">
                          {ASPECT_RATIO_OPTIONS[currentAspectIdx]?.label || graphics.aspect_ratio}
                        </span>
                        <button
                          type="button"
                          className="ingame-stepper-btn"
                          onClick={() => cycleAspectRatio(1)}
                          disabled={busy}
                          aria-label="Proporción siguiente"
                        >
                          ›
                        </button>
                      </div>
                    </div>

                    {graphicsDirty && (
                      <div className="ingame-seamless-banner">
                        <div className="ingame-seamless-copy">
                          <strong>Cambios de pantalla guardados</strong>
                          <span>
                            Aplicá ahora sin perder tu progreso o se activarán en el próximo inicio.
                          </span>
                        </div>
                        <div className="ingame-seamless-actions">
                          <button
                            type="button"
                            className="ingame-btn-seamless"
                            onClick={handleApplySeamless}
                            disabled={busy}
                          >
                            {relaunching ? "Aplicando..." : "Aplicar ahora"}
                          </button>
                          <button
                            type="button"
                            className="ingame-confirm-cancel"
                            onClick={() => setGraphicsDirty(false)}
                            disabled={busy}
                          >
                            Más tarde
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {settingsCategory === "controls" && (
                  <div className="ingame-gamepad-grid">
                    <div className="ingame-gamepad-visual-card">
                      <div className="ingame-gamepad-device-row">
                        <span className={`ingame-pad-dot ${connectedPadName ? "online" : ""}`} />
                        <span className="ingame-pad-name">
                          {connectedPadName
                            ? `${connectedPadName.replace(/\s*\(STANDARD GAMEPAD.*\)/i, "").slice(0, 32)} · P1`
                            : "Conectá un mando para probar"}
                        </span>
                      </div>
                      <GamepadSvg
                        mapping={quickMapping}
                        highlightedKey={null}
                        livePressedKeys={livePressedKeys}
                        analogDpadMode={quickMapping.analog_dpad_mode}
                        consoleScope={platform.tag}
                        showRadars={false}
                      />
                    </div>

                    <div className="ingame-gamepad-controls-card">
                      <div className="ingame-quick-profiles">
                        {Object.entries(BUILTIN_PROFILES).map(([name, prof]) => {
                          const isActive =
                            quickMapping.swap_ab_xy === prof.swap_ab_xy &&
                            quickMapping.analog_dpad_mode === prof.analog_dpad_mode;
                          return (
                            <button
                              key={name}
                              type="button"
                              className={`ingame-profile-pill ${isActive ? "active" : ""}`}
                              onClick={() => handleQuickMappingPatch(prof)}
                              disabled={busy}
                            >
                              {name}
                            </button>
                          );
                        })}
                      </div>

                      <div className="ingame-settings-list compact">
                        <label className="ingame-setting-row clickable">
                          <div className="ingame-setting-copy">
                            <strong>Stick Izq. como Cruceta</strong>
                            <span>Usá el analógico izquierdo en juegos 2D</span>
                          </div>
                          <div className="ingame-switch-wrap">
                            <input
                              type="checkbox"
                              checked={quickMapping.analog_dpad_mode === "1"}
                              disabled={busy}
                              onChange={(e) =>
                                handleQuickMappingPatch({
                                  analog_dpad_mode: e.target.checked ? "1" : "0",
                                })
                              }
                            />
                            <span className="ingame-switch-track" />
                          </div>
                        </label>

                        <label className="ingame-setting-row clickable">
                          <div className="ingame-setting-copy">
                            <strong>Invertir A/B · X/Y (Nintendo)</strong>
                            <span>Intercambia botones frontales</span>
                          </div>
                          <div className="ingame-switch-wrap">
                            <input
                              type="checkbox"
                              checked={quickMapping.swap_ab_xy}
                              disabled={busy}
                              onChange={(e) =>
                                handleQuickMappingPatch({ swap_ab_xy: e.target.checked })
                              }
                            />
                            <span className="ingame-switch-track" />
                          </div>
                        </label>
                      </div>

                      {mappingSaved && !confirmRelaunch && (
                        <div className="ingame-seamless-banner">
                          <div className="ingame-seamless-copy">
                            <strong>Mapeo listo para aplicar</strong>
                            <span>Se guardará tu punto exacto antes de recargar el mando.</span>
                          </div>
                          <div className="ingame-seamless-actions">
                            <button
                              type="button"
                              className="ingame-btn-seamless"
                              onClick={handleApplySeamless}
                              disabled={busy}
                            >
                              {relaunching ? "Aplicando..." : "Aplicar sin perder progreso"}
                            </button>
                            <button
                              type="button"
                              className="ingame-confirm-cancel"
                              onClick={() => {
                                setMappingSaved(false);
                                showStatus("Mapeo guardado para el próximo inicio.", "info");
                              }}
                              disabled={busy}
                            >
                              Más tarde
                            </button>
                          </div>
                        </div>
                      )}

                      {confirmRelaunch && (
                        <div className="ingame-action-confirm danger">
                          <span>
                            Este core no permitió savestate automático. ¿Reiniciar desde el inicio?
                          </span>
                          <div className="ingame-action-confirm-btns">
                            <button
                              type="button"
                              className="ingame-confirm-danger"
                              onClick={handleRelaunchToApply}
                              disabled={busy}
                            >
                              {relaunching ? "Reiniciando..." : "Sí, reiniciar"}
                            </button>
                            <button
                              type="button"
                              className="ingame-confirm-cancel"
                              onClick={() => setConfirmRelaunch(false)}
                              disabled={busy}
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        className="ingame-btn-edit-full"
                        onClick={() => setShowMapping(true)}
                        disabled={busy}
                      >
                        <GamepadIcon size={17} />
                        <span>Editar mapeo completo (P1–P4, sticks y ejes)</span>
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}
        </main>

        {/* Persistent Console Footer Bar */}
        <footer className="ingame-footer">
          <div className="ingame-input-indicator" title={inputMode === "gamepad" ? "Modo Mando" : "Modo Teclado"}>
            {inputMode === "gamepad" ? (
              <GamepadIcon size={20} />
            ) : (
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="2" y="5" width="20" height="14" rx="2" />
                <line x1="6" y1="9" x2="6.01" y2="9" />
                <line x1="10" y1="9" x2="10.01" y2="9" />
                <line x1="14" y1="9" x2="14.01" y2="9" />
                <line x1="18" y1="9" x2="18.01" y2="9" />
                <line x1="6" y1="13" x2="6.01" y2="13" />
                <line x1="18" y1="13" x2="18.01" y2="13" />
                <line x1="9" y1="15" x2="15" y2="15" />
              </svg>
            )}
          </div>

          <div className="ingame-footer-prompts">
            <span className="ingame-prompt">
              <kbd className={inputMode === "gamepad" ? "round" : ""}>
                {inputMode === "gamepad" ? "B" : "Esc"}
              </kbd>
              <span>Continuar</span>
            </span>
            <span className="ingame-prompt">
              <kbd className={inputMode === "gamepad" ? "round" : ""}>
                {inputMode === "gamepad" ? "A" : "Enter"}
              </kbd>
              <span>Aceptar</span>
            </span>
          </div>
        </footer>

        {/* Full Controller Mapping Modal */}
        <ControllerMappingModal
          isOpen={showMapping}
          onClose={() => setShowMapping(false)}
          currentPlatform={platform.name}
          prefer2D={true}
          onSaved={() => {
            setShowMapping(false);
            setMappingSaved(true);
            setConfirmRelaunch(false);
            refreshData();
          }}
        />
      </div>
    </div>
  );
};

export default IngameMenu;
