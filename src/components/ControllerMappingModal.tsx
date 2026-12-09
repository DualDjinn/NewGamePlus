import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { ControllerMapping, ControllerSyncStatus } from "../types";
import {
  getAllControllerMappings,
  saveAllControllerMappings,
  getControllerSyncStatus,
} from "../lib/tauri";
import {
  DEFAULT_MAPPING,
  normalizeMapping,
  captureAxisBaseline,
  isPadAtRest,
  detectCapturedInput,
  sampleGamepadTelemetry,
  formatPhysicalInput,
  testGamepadRumble,
  EMPTY_TELEMETRY,
  type GamepadKey,
  type GamepadTelemetry,
} from "../lib/gamepadInput";
import GamepadSvg from "./GamepadSvg";
import { CloseIcon, MoreHorizontalIcon } from "./icons";
import "./ControllerMappingModal.css";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: () => void;
  currentPlatform?: string;
  prefer2D?: boolean;
}

export const BUILTIN_PROFILES: Record<string, ControllerMapping> = {
  "Estándar (Xbox)": { ...DEFAULT_MAPPING },
  "Nintendo (Retro)": {
    ...DEFAULT_MAPPING,
    swap_ab_xy: true,
    analog_dpad_mode: "1",
  },
  "PlayStation (DualShock)": {
    ...DEFAULT_MAPPING,
    swap_ab_xy: false,
    analog_dpad_mode: "0",
  },
  "Arcade / Lucha": {
    ...DEFAULT_MAPPING,
    analog_dpad_mode: "0",
  },
};

const CONSOLE_SCOPES = [
  { id: "__global__", label: "Global (Todas las consolas)" },
  { id: "SNES", label: "Super Nintendo (SNES)" },
  { id: "NES", label: "NES" },
  { id: "GBA", label: "Game Boy Advance" },
  { id: "N64", label: "Nintendo 64" },
  { id: "GAMECUBE", label: "GameCube" },
  { id: "WII", label: "Nintendo Wii" },
  { id: "NDS", label: "Nintendo DS" },
  { id: "3DS", label: "Nintendo 3DS (Azahar)" },
  { id: "SWITCH", label: "Nintendo Switch (Eden)" },
  { id: "PS1", label: "PlayStation (PS1)" },
  { id: "PS2", label: "PlayStation 2 (PS2)" },
  { id: "PS3", label: "PlayStation 3 (RPCS3)" },
  { id: "PSP", label: "PSP" },
  { id: "DREAMCAST", label: "Dreamcast" },
  { id: "GENESIS", label: "Sega Genesis" },
  { id: "ARCADE", label: "Arcade / MAME / FBNeo" },
];

interface FieldMeta {
  key: GamepadKey;
  shortLabel: string;
  capture: "button" | "axis";
}

const ALL_FIELDS: Record<GamepadKey, FieldMeta> = {
  btn_x: { key: "btn_x", shortLabel: "X / △", capture: "button" },
  btn_y: { key: "btn_y", shortLabel: "Y / □", capture: "button" },
  btn_b: { key: "btn_b", shortLabel: "B / ✕", capture: "button" },
  btn_a: { key: "btn_a", shortLabel: "A / ○", capture: "button" },
  btn_l: { key: "btn_l", shortLabel: "L", capture: "button" },
  btn_r: { key: "btn_r", shortLabel: "R", capture: "button" },
  btn_l2: { key: "btn_l2", shortLabel: "ZL", capture: "button" },
  btn_r2: { key: "btn_r2", shortLabel: "ZR", capture: "button" },
  btn_select: { key: "btn_select", shortLabel: "Menos", capture: "button" },
  btn_start: { key: "btn_start", shortLabel: "Más", capture: "button" },
  btn_l3: { key: "btn_l3", shortLabel: "Presionado (L3)", capture: "button" },
  btn_r3: { key: "btn_r3", shortLabel: "Presionado (R3)", capture: "button" },
  dpad_left: { key: "dpad_left", shortLabel: "Izquierda", capture: "button" },
  dpad_up: { key: "dpad_up", shortLabel: "Arriba", capture: "button" },
  dpad_down: { key: "dpad_down", shortLabel: "Abajo", capture: "button" },
  dpad_right: { key: "dpad_right", shortLabel: "Derecha", capture: "button" },
  l_stick_x_minus: { key: "l_stick_x_minus", shortLabel: "Izquierda", capture: "axis" },
  l_stick_y_minus: { key: "l_stick_y_minus", shortLabel: "Arriba", capture: "axis" },
  l_stick_y_plus: { key: "l_stick_y_plus", shortLabel: "Abajo", capture: "axis" },
  l_stick_x_plus: { key: "l_stick_x_plus", shortLabel: "Derecha", capture: "axis" },
  r_stick_x_minus: { key: "r_stick_x_minus", shortLabel: "Izquierda", capture: "axis" },
  r_stick_y_minus: { key: "r_stick_y_minus", shortLabel: "Arriba", capture: "axis" },
  r_stick_y_plus: { key: "r_stick_y_plus", shortLabel: "Abajo", capture: "axis" },
  r_stick_x_plus: { key: "r_stick_x_plus", shortLabel: "Derecha", capture: "axis" },
};

const WIZARD_ORDER: GamepadKey[] = [
  "btn_x",
  "btn_y",
  "btn_b",
  "btn_a",
  "dpad_up",
  "dpad_down",
  "dpad_left",
  "dpad_right",
  "btn_l",
  "btn_r",
  "btn_l2",
  "btn_r2",
  "btn_select",
  "btn_start",
  "btn_l3",
  "l_stick_x_minus",
  "l_stick_x_plus",
  "l_stick_y_minus",
  "l_stick_y_plus",
  "btn_r3",
  "r_stick_x_minus",
  "r_stick_x_plus",
  "r_stick_y_minus",
  "r_stick_y_plus",
];

export default function ControllerMappingModal({ isOpen, onClose, onSaved }: Props) {
  const { t } = useTranslation();
  const [selectedPlayer, setSelectedPlayer] = useState<number>(1);
  const [consoleScope, setConsoleScope] = useState<string>("__global__");
  const [autoConsoleMapping, setAutoConsoleMapping] = useState<boolean>(true);

  const [playerMappings, setPlayerMappings] = useState<Record<number, ControllerMapping>>({
    1: DEFAULT_MAPPING,
    2: DEFAULT_MAPPING,
    3: DEFAULT_MAPPING,
    4: DEFAULT_MAPPING,
  });
  const [platformOverrides, setPlatformOverrides] = useState<Record<string, ControllerMapping>>({});
  const [mapping, setMapping] = useState<ControllerMapping>(DEFAULT_MAPPING);

  const [customProfiles, setCustomProfiles] = useState<Record<string, ControllerMapping>>(() => {
    try {
      const stored = localStorage.getItem("newgameplus_custom_controller_profiles");
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });
  const allProfiles: Record<string, ControllerMapping> = {
    ...BUILTIN_PROFILES,
    ...customProfiles,
  };

  const [playerProfiles, setPlayerProfiles] = useState<Record<number, string>>(() => {
    try {
      const stored = localStorage.getItem("newgameplus_player_active_profiles");
      return stored
        ? JSON.parse(stored)
        : { 1: "Estándar (Xbox)", 2: "Estándar (Xbox)", 3: "Estándar (Xbox)", 4: "Estándar (Xbox)" };
    } catch {
      return { 1: "Estándar (Xbox)", 2: "Estándar (Xbox)", 3: "Estándar (Xbox)", 4: "Estándar (Xbox)" };
    }
  });

  const [selectedKey, setSelectedKey] = useState<GamepadKey | null>(null);
  const [wizardIndex, setWizardIndex] = useState<number | null>(null);
  const [profileMenu, setProfileMenu] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [syncStatus, setSyncStatus] = useState<ControllerSyncStatus | null>(null);
  const [connectedSlots, setConnectedSlots] = useState<boolean[]>([false, false, false, false]);
  const [rumbling, setRumbling] = useState(false);

  const baseline = useRef("");
  const modalRef = useRef<HTMLDivElement>(null);
  const [telemetry, setTelemetry] = useState<GamepadTelemetry>(EMPTY_TELEMETRY);

  const [isCreatingProfile, setIsCreatingProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState("");
  const activeProfileName = playerProfiles[selectedPlayer] || "Estándar (Xbox)";

  const [listeningKey, setListeningKey] = useState<GamepadKey | null>(null);
  const listeningField = listeningKey ? ALL_FIELDS[listeningKey] : null;
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);

  const showToast = (msg: string, ms = 2500) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), ms);
  };

  const buildMergedState = () => {
    const nextPlayers =
      consoleScope === "__global__"
        ? { ...playerMappings, [selectedPlayer]: mapping }
        : playerMappings;
    const nextOverrides =
      consoleScope !== "__global__"
        ? { ...platformOverrides, [consoleScope]: mapping }
        : platformOverrides;
    return {
      players: nextPlayers,
      autoConsoleMapping,
      platformOverrides: nextOverrides,
      profiles: playerProfiles,
      custom: customProfiles,
    };
  };

  const dirty = loaded && JSON.stringify(buildMergedState()) !== baseline.current;

  const requestClose = () => {
    if (saving) return;
    if (dirty) setConfirmClose(true);
    else onClose();
  };

  const cancelCapture = () => {
    setListeningKey(null);
    setWizardIndex(null);
    setSelectedKey(null);
  };

  const selectField = (key: GamepadKey) => {
    if (!loaded || saving) return;
    setSelectedKey(key);
    setListeningKey(key);
  };

  const advanceWizard = () => {
    if (wizardIndex === null) {
      setListeningKey(null);
      setSelectedKey(null);
      return;
    }
    const next = wizardIndex + 1;
    if (next >= WIZARD_ORDER.length) {
      cancelCapture();
      showToast("Asistente completado. Guardá para aplicar los cambios.");
      return;
    }
    setWizardIndex(next);
    selectField(WIZARD_ORDER[next]);
  };

  // Load mappings bundle & emulator sync status from Rust backend
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoaded(false);
    setListeningKey(null);
    setWizardIndex(null);
    setSelectedKey(null);
    setConfirmClose(false);
    setProfileMenu(false);
    setIsCreatingProfile(false);
    setConsoleScope("__global__");

    Promise.all([getAllControllerMappings(), getControllerSyncStatus().catch(() => null)])
      .then(([bundle, sync]) => {
        if (cancelled) return;
        const normalizedPlayers: Record<number, ControllerMapping> = {
          1: normalizeMapping(bundle.players?.[1]),
          2: normalizeMapping(bundle.players?.[2]),
          3: normalizeMapping(bundle.players?.[3]),
          4: normalizeMapping(bundle.players?.[4]),
        };
        const normalizedOverrides: Record<string, ControllerMapping> = {};
        for (const [k, v] of Object.entries(bundle.platform_overrides || {})) {
          normalizedOverrides[k] = normalizeMapping(v);
        }

        const profiles =
          JSON.parse(localStorage.getItem("newgameplus_player_active_profiles") || "null") || {
            1: "Estándar (Xbox)",
            2: "Estándar (Xbox)",
            3: "Estándar (Xbox)",
            4: "Estándar (Xbox)",
          };
        const custom = JSON.parse(
          localStorage.getItem("newgameplus_custom_controller_profiles") || "{}"
        );

        setPlayerMappings(normalizedPlayers);
        setPlatformOverrides(normalizedOverrides);
        setAutoConsoleMapping(bundle.auto_console_mapping ?? true);
        setPlayerProfiles(profiles);
        setCustomProfiles(custom);
        setMapping(normalizedPlayers[1]);
        setSelectedPlayer(1);
        setSyncStatus(sync);

        baseline.current = JSON.stringify({
          players: normalizedPlayers,
          autoConsoleMapping: bundle.auto_console_mapping ?? true,
          platformOverrides: normalizedOverrides,
          profiles,
          custom,
        });
        setLoaded(true);
      })
      .catch((err) => {
        console.error("Error loading controller mappings:", err);
        if (!cancelled) {
          setLoaded(true);
          showToast(t("mapping.loadError", { defaultValue: "Error al cargar el mapeo" }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Universal capture loop (buttons, resting-baseline axes, hybrid DirectInput D-Pad & triggers)
  useEffect(() => {
    if (!isOpen || !listeningKey || !listeningField) {
      if (pollRef.current) cancelAnimationFrame(pollRef.current);
      return;
    }

    const captureMode = listeningField.capture;
    let baselineAxes: number[] | null = null;
    let armed = false;

    const poll = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = pads[selectedPlayer - 1] || pads.find((p) => p !== null);

      if (!pad) {
        cancelCapture();
        return;
      }

      if (!baselineAxes) {
        baselineAxes = captureAxisBaseline(pad);
      }

      if (!armed) {
        if (isPadAtRest(pad, baselineAxes)) armed = true;
      } else {
        const captured = detectCapturedInput(pad, baselineAxes, captureMode, true);
        if (captured) {
          setMapping((prev) => ({
            ...prev,
            [listeningKey]: captured.code,
          }));
          advanceWizard();
          return;
        }
      }

      pollRef.current = requestAnimationFrame(poll);
    };

    pollRef.current = requestAnimationFrame(poll);
    return () => {
      if (pollRef.current) cancelAnimationFrame(pollRef.current);
    };
  }, [isOpen, listeningKey, listeningField, selectedPlayer, wizardIndex]);

  // Live Telemetry Loop (~30 FPS UI updates for SVG sticks, radars, trigger bars, live buttons)
  useEffect(() => {
    if (!isOpen) return;
    let animId = 0;
    let lastUiSync = 0;

    const tick = (now: number) => {
      if (now - lastUiSync >= 33) {
        lastUiSync = now;
        const pads = navigator.getGamepads ? navigator.getGamepads() : [];
        const pad = pads[selectedPlayer - 1] || pads.find((p) => p !== null) || null;
        setTelemetry(sampleGamepadTelemetry(pad, mapping));
        setConnectedSlots([
          Boolean(pads[0]),
          Boolean(pads[1]),
          Boolean(pads[2]),
          Boolean(pads[3]),
        ]);
      }
      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, [isOpen, selectedPlayer, mapping]);

  // Keyboard Escape handler (gamepad B does NOT close the modal so users can freely test B!)
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (confirmClose) {
          setConfirmClose(false);
          return;
        }
        if (listeningKey) cancelCapture();
        else requestClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, listeningKey, dirty, saving, confirmClose]);

  const handlePlayerChange = (playerNum: number) => {
    cancelCapture();
    if (consoleScope === "__global__") {
      const updated = { ...playerMappings, [selectedPlayer]: mapping };
      setPlayerMappings(updated);
      setSelectedPlayer(playerNum);
      setMapping(updated[playerNum] || DEFAULT_MAPPING);
    } else {
      setSelectedPlayer(playerNum);
    }
  };

  const handleScopeChange = (nextScope: string) => {
    cancelCapture();
    if (consoleScope === "__global__") {
      setPlayerMappings((prev) => ({ ...prev, [selectedPlayer]: mapping }));
    } else {
      setPlatformOverrides((prev) => ({ ...prev, [consoleScope]: mapping }));
    }
    setConsoleScope(nextScope);
    if (nextScope === "__global__") {
      setMapping(playerMappings[selectedPlayer] || DEFAULT_MAPPING);
    } else {
      setMapping(platformOverrides[nextScope] || playerMappings[1] || DEFAULT_MAPPING);
    }
  };

  const handleClearConsoleOverride = () => {
    if (consoleScope === "__global__") return;
    const next = { ...platformOverrides };
    delete next[consoleScope];
    setPlatformOverrides(next);
    setConsoleScope("__global__");
    setMapping(playerMappings[selectedPlayer] || DEFAULT_MAPPING);
    showToast(`Override de ${consoleScope} eliminado.`);
  };

  const handleApplyProfile = (profileName: string) => {
    if (profileName === activeProfileName) return;
    const targetMap = allProfiles[profileName];
    if (!targetMap) return;
    const norm = normalizeMapping(targetMap);
    setMapping(norm);
    if (consoleScope === "__global__") {
      setPlayerMappings((prev) => ({ ...prev, [selectedPlayer]: norm }));
      setPlayerProfiles((prev) => ({ ...prev, [selectedPlayer]: profileName }));
    }
    showToast(t("mapping.profileApplied", { name: profileName, player: selectedPlayer }));
  };

  const handleCreateProfileSubmit = () => {
    const trimmed = newProfileName.trim();
    if (!trimmed) {
      showToast("Ingresá un nombre para el perfil", 2000);
      return;
    }
    if (BUILTIN_PROFILES[trimmed]) {
      showToast("Ese nombre está reservado", 2000);
      return;
    }
    setCustomProfiles((prev) => ({ ...prev, [trimmed]: { ...mapping } }));
    setPlayerProfiles((prev) => ({ ...prev, [selectedPlayer]: trimmed }));
    setIsCreatingProfile(false);
    setNewProfileName("");
    showToast(t("mapping.profileCreated", { name: trimmed, player: selectedPlayer }));
  };

  const handleDeleteProfile = (profileName: string) => {
    if (BUILTIN_PROFILES[profileName]) return;
    const updatedCustom = { ...customProfiles };
    delete updatedCustom[profileName];
    setCustomProfiles(updatedCustom);
    setPlayerProfiles((prev) => {
      const next = { ...prev };
      for (let p = 1; p <= 4; p++) {
        if (next[p] === profileName) next[p] = "Estándar (Xbox)";
      }
      return next;
    });
    if (activeProfileName === profileName) setMapping(DEFAULT_MAPPING);
    setProfileMenu(false);
    showToast(t("mapping.profileDeleted", { name: profileName }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const merged = buildMergedState();
      const status = await saveAllControllerMappings({
        players: merged.players,
        auto_console_mapping: merged.autoConsoleMapping,
        platform_overrides: merged.platformOverrides,
      });
      setPlayerMappings(merged.players);
      setPlatformOverrides(merged.platformOverrides);
      setSyncStatus(status);

      localStorage.setItem("newgameplus_player_mappings", JSON.stringify(merged.players));
      localStorage.setItem("newgameplus_player_active_profiles", JSON.stringify(merged.profiles));
      const savedCustom = customProfiles[activeProfileName]
        ? { ...customProfiles, [activeProfileName]: { ...mapping } }
        : customProfiles;
      localStorage.setItem("newgameplus_custom_controller_profiles", JSON.stringify(savedCustom));
      setCustomProfiles(savedCustom);
      baseline.current = JSON.stringify({ ...merged, custom: savedCustom });

      const syncedCount = status.emulators.filter((e) => e.available && e.synced).length;
      showToast(`Mapeo guardado y sincronizado en ${syncedCount} emulador(es).`);
      onSaved?.();
    } catch (err) {
      console.error(err);
      showToast(t("mapping.saveError", { err: String(err) }), 3200);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    cancelCapture();
    setMapping({ ...DEFAULT_MAPPING });
    setPlayerProfiles((prev) => ({ ...prev, [selectedPlayer]: "Estándar (Xbox)" }));
    showToast("Restablecido a valores por defecto", 2000);
  };

  const handleTestRumble = async () => {
    if (rumbling || !telemetry.connected) return;
    setRumbling(true);
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads[selectedPlayer - 1] || pads.find((p) => p !== null);
    const ok = await testGamepadRumble(pad);
    if (!ok) showToast("Este mando/driver no soporta vibración vía Web Gamepad API.", 2400);
    setTimeout(() => setRumbling(false), 320);
  };

  const renderBindCell = (key: GamepadKey, labelOverride?: string, analogPct?: number) => {
    const meta = ALL_FIELDS[key];
    const isListening = listeningKey === key;
    const isSelected = selectedKey === key;
    const isLive = telemetry.pressedKeys.has(key);
    const rawVal = mapping[key] as string | undefined;

    return (
      <div
        key={key}
        className={`eden-bind-cell ${isSelected ? "selected" : ""} ${isLive ? "live-active" : ""}`}
        onMouseEnter={() => !listeningKey && setSelectedKey(key)}
        onMouseLeave={() => !listeningKey && setSelectedKey((cur) => (cur === key ? null : cur))}
      >
        <span className="eden-cell-label">{labelOverride ?? meta.shortLabel}</span>
        <button
          type="button"
          className={`eden-bind-btn ${isListening ? "listening" : ""} ${isLive ? "live-active" : ""}`}
          disabled={!loaded || saving || (wizardIndex !== null && !isListening)}
          onClick={() => selectField(key)}
        >
          {isListening
            ? meta.capture === "axis"
              ? "Mové..."
              : "Pulsá..."
            : formatPhysicalInput(rawVal, telemetry.controllerType, telemetry.standardMapping)}
        </button>
        {typeof analogPct === "number" && (
          <div className="eden-analog-mini-track" aria-hidden="true">
            <div className="eden-analog-mini-fill" style={{ width: `${analogPct}%` }} />
          </div>
        )}
      </div>
    );
  };

  if (!isOpen) return null;

  const deadzonePct = mapping.deadzone_pct ?? 15;
  const l2Pct = Math.round(telemetry.l2Value * 100);
  const r2Pct = Math.round(telemetry.r2Value * 100);
  const controllerBadgeText = telemetry.connected
    ? `${telemetry.id?.replace(/\s*\(STANDARD GAMEPAD.*\)/i, "").slice(0, 36) || "Mando conectado"} · ${telemetry.controllerType.toUpperCase()}`
    : t("mapping.connectPad", { defaultValue: "Conectá un mando para probar y reasignar" });

  return (
    <div className="ctrl-map-backdrop" data-capture-gamepad="true" onClick={requestClose}>
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ctrl-title"
        className="ctrl-map-modal ctrl-eden-modal"
        data-capture-gamepad="true"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <header className="ctrl-map-header">
          <div className="ctrl-header-left">
            <div className="ctrl-title-wrap">
              <h2 id="ctrl-title">{t("mapping.title", { defaultValue: "Mapeo de Mando & RetroPad" })}</h2>
              <div className="ctrl-device-pill">
                <span className={`ctrl-status-dot ${telemetry.connected ? "online" : "offline"}`} />
                <span className="ctrl-device-name">{controllerBadgeText}</span>
              </div>
            </div>

            {/* Players J1..J4 */}
            <div className="ctrl-player-tabs" role="group" aria-label="Jugadores">
              {[1, 2, 3, 4].map((pNum) => (
                <button
                  key={pNum}
                  type="button"
                  className={`ctrl-player-btn ${selectedPlayer === pNum ? "active" : ""}`}
                  disabled={!loaded || saving || wizardIndex !== null || consoleScope !== "__global__"}
                  onClick={() => handlePlayerChange(pNum)}
                >
                  <span>J{pNum}</span>
                  {connectedSlots[pNum - 1] && <span className="ctrl-slot-live-dot" title="Conectado" />}
                </button>
              ))}
            </div>
          </div>

          <div className="ctrl-header-right">
            <div className="ctrl-scope-group">
              <span className="ctrl-profile-label">Consola:</span>
              <select
                aria-label="Alcance por consola"
                className="ctrl-profile-select"
                value={consoleScope}
                disabled={!loaded || saving || !!listeningKey}
                onChange={(e) => handleScopeChange(e.target.value)}
              >
                {CONSOLE_SCOPES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                    {c.id !== "__global__" && platformOverrides[c.id] ? " ★" : ""}
                  </option>
                ))}
              </select>
              {consoleScope !== "__global__" && platformOverrides[consoleScope] && (
                <button
                  type="button"
                  className="ctrl-profile-btn ctrl-profile-del-btn"
                  onClick={handleClearConsoleOverride}
                >
                  Usar Auto
                </button>
              )}
            </div>

            <div className="ctrl-profile-group">
              <span className="ctrl-profile-label">Perfil:</span>
              {!isCreatingProfile ? (
                <div className="ctrl-profile-select-wrap">
                  <select
                    aria-label="Perfil de control"
                    disabled={!loaded || saving || !!listeningKey}
                    className="ctrl-profile-select"
                    value={activeProfileName}
                    onChange={(e) => handleApplyProfile(e.target.value)}
                  >
                    <optgroup label="Predefinidos">
                      {Object.keys(BUILTIN_PROFILES).map((pName) => (
                        <option key={pName} value={pName}>
                          {pName}
                        </option>
                      ))}
                    </optgroup>
                    {Object.keys(customProfiles).length > 0 && (
                      <optgroup label="Personalizados">
                        {Object.keys(customProfiles).map((pName) => (
                          <option key={pName} value={pName}>
                            {pName}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>

                  <div className="ctrl-profile-menu-wrap">
                    <button
                      type="button"
                      className="ctrl-icon-btn"
                      aria-label="Acciones de perfil"
                      aria-expanded={profileMenu}
                      disabled={!loaded || saving || !!listeningKey}
                      onClick={() => setProfileMenu((v) => !v)}
                    >
                      <MoreHorizontalIcon size={16} />
                    </button>
                    {profileMenu && (
                      <div className="ctrl-profile-menu">
                        <button
                          type="button"
                          className="ctrl-profile-btn ctrl-profile-add-btn"
                          onClick={() => {
                            setIsCreatingProfile(true);
                            setProfileMenu(false);
                          }}
                        >
                          + Nuevo perfil
                        </button>
                        {customProfiles[activeProfileName] && (
                          <button
                            type="button"
                            className="ctrl-profile-btn ctrl-profile-del-btn"
                            onClick={() => handleDeleteProfile(activeProfileName)}
                          >
                            Eliminar perfil
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="ctrl-profile-create-inline">
                  <input
                    type="text"
                    className="ctrl-profile-input"
                    placeholder="Nombre del perfil..."
                    value={newProfileName}
                    onChange={(e) => setNewProfileName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleCreateProfileSubmit();
                      if (e.key === "Escape") {
                        setIsCreatingProfile(false);
                        setNewProfileName("");
                      }
                    }}
                    autoFocus
                  />
                  <button
                    type="button"
                    className="ctrl-profile-btn ctrl-profile-confirm-btn"
                    onClick={handleCreateProfileSubmit}
                  >
                    Crear
                  </button>
                  <button
                    type="button"
                    className="ctrl-profile-btn ctrl-profile-cancel-btn"
                    onClick={() => {
                      setIsCreatingProfile(false);
                      setNewProfileName("");
                    }}
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              className="ctrl-map-close-btn"
              onClick={requestClose}
              aria-label="Cerrar"
            >
              <CloseIcon size={15} />
            </button>
          </div>
        </header>

        {toast && <div className="ctrl-map-toast">{toast}</div>}

        {listeningField && (
          <div className="ctrl-capture-banner eden-capture-bar" role="status">
            <div className="ctrl-capture-info">
              <strong>
                Reasignando {listeningField.shortLabel}
                {wizardIndex !== null ? ` (${wizardIndex + 1}/${WIZARD_ORDER.length})` : ""}
              </strong>
              <span>
                {listeningField.capture === "axis"
                  ? "Mové la palanca hacia esa dirección (Esc para cancelar)"
                  : "Presioná cualquier botón o eje del mando (Esc para cancelar)"}
              </span>
            </div>
            <div className="ctrl-capture-actions">
              {wizardIndex !== null && (
                <button type="button" className="ctrl-cancel-listen-btn" onClick={advanceWizard}>
                  Omitir
                </button>
              )}
              <button type="button" className="ctrl-cancel-listen-btn" onClick={cancelCapture}>
                Cancelar
              </button>
            </div>
          </div>
        )}

        {/* ── EDEN-STYLE SPATIAL 3-COLUMN WORKSPACE (All controls visible at once!) ── */}
        <div className="eden-spatial-workspace">
          {/* LEFT COLUMN: Palanca izquierda + Cruceta */}
          <aside className="eden-side-col">
            <div className="eden-group-box">
              <h3 className="eden-group-title">Palanca izquierda</h3>
              <div className="eden-grid-2x2">
                {renderBindCell("l_stick_x_minus", "Izquierda")}
                {renderBindCell("l_stick_y_minus", "Arriba")}
                {renderBindCell("l_stick_y_plus", "Abajo")}
                {renderBindCell("l_stick_x_plus", "Derecha")}
              </div>
              <div className="eden-single-row">{renderBindCell("btn_l3", "Presionado (L3)")}</div>
              <div className="eden-deadzone-box">
                <div className="eden-deadzone-head">
                  <span>Punto muerto</span>
                  <strong>{deadzonePct}%</strong>
                </div>
                <input
                  type="range"
                  min={5}
                  max={40}
                  step={1}
                  value={deadzonePct}
                  onChange={(e) =>
                    setMapping((prev) => ({ ...prev, deadzone_pct: Number(e.target.value) }))
                  }
                  className="ctrl-deadzone-slider"
                />
              </div>
            </div>

            <div className="eden-group-box">
              <h3 className="eden-group-title">Cruceta</h3>
              <div className="eden-grid-2x2">
                {renderBindCell("dpad_left", "Izquierda")}
                {renderBindCell("dpad_up", "Arriba")}
                {renderBindCell("dpad_down", "Abajo")}
                {renderBindCell("dpad_right", "Derecha")}
              </div>
            </div>
          </aside>

          {/* CENTER COLUMN: Top Shoulders/Menu + Hero Pro Controller SVG + Radars + Bottom Quick Options */}
          <main className="eden-center-col">
            <div className="eden-top-shoulders">
              <div className="eden-shoulder-cluster">
                {renderBindCell("btn_l2", "ZL / L2", l2Pct)}
                {renderBindCell("btn_l", "L / L1")}
              </div>
              <div className="eden-shoulder-cluster">
                {renderBindCell("btn_select", "Menos / Select")}
                {renderBindCell("btn_start", "Más / Start")}
              </div>
              <div className="eden-shoulder-cluster">
                {renderBindCell("btn_r2", "ZR / R2", r2Pct)}
                {renderBindCell("btn_r", "R / R1")}
              </div>
            </div>

            <div className="eden-controller-stage">
              <GamepadSvg
                mapping={mapping}
                highlightedKey={selectedKey}
                livePressedKeys={telemetry.pressedKeys}
                onSelectKey={wizardIndex === null ? selectField : undefined}
                analogDpadMode={mapping.analog_dpad_mode}
                leftStick={telemetry.leftStick}
                rightStick={telemetry.rightStick}
                l2Value={telemetry.l2Value}
                r2Value={telemetry.r2Value}
                deadzonePct={deadzonePct}
                showRadars={true}
                controllerStyle={telemetry.controllerType}
                consoleScope={consoleScope}
                profileName={activeProfileName}
              />
            </div>

            <div className="eden-bottom-strip">
              {consoleScope === "__global__" && (
                <label className="eden-chip-toggle" title="Nintendo 2D usa Stick+Cruceta y layout Nintendo; PS/Sega/Arcade usan Estándar.">
                  <input
                    type="checkbox"
                    checked={autoConsoleMapping}
                    onChange={(e) => setAutoConsoleMapping(e.target.checked)}
                  />
                  <span>Auto por consola</span>
                </label>
              )}

              <label className="eden-chip-toggle">
                <input
                  type="checkbox"
                  checked={mapping.analog_dpad_mode === "1"}
                  onChange={(e) =>
                    setMapping((prev) => ({
                      ...prev,
                      analog_dpad_mode: e.target.checked ? "1" : "0",
                    }))
                  }
                />
                <span>Stick Izq. como Cruceta</span>
              </label>

              <label className="eden-chip-toggle">
                <input
                  type="checkbox"
                  checked={mapping.swap_ab_xy}
                  onChange={(e) =>
                    setMapping((prev) => ({ ...prev, swap_ab_xy: e.target.checked }))
                  }
                />
                <span>Layout Nintendo (Invertir A/B · X/Y)</span>
              </label>

              <button
                type="button"
                className={`eden-util-btn ${rumbling ? "pulsing" : ""}`}
                disabled={!telemetry.connected || !loaded || !!listeningKey}
                onClick={handleTestRumble}
              >
                {rumbling ? "Vibrando..." : "Probar vibración"}
              </button>

              <button
                type="button"
                className="eden-util-btn eden-util-accent"
                disabled={!loaded || !!listeningKey}
                onClick={() => {
                  setWizardIndex(0);
                  selectField(WIZARD_ORDER[0]);
                }}
              >
                Asistente guiado
              </button>
            </div>
          </main>

          {/* RIGHT COLUMN: Botones frontales + Palanca derecha */}
          <aside className="eden-side-col">
            <div className="eden-group-box">
              <h3 className="eden-group-title">Botones frontales</h3>
              <div className="eden-grid-2x2">
                {renderBindCell("btn_x", "X / △")}
                {renderBindCell("btn_a", "A / ○")}
                {renderBindCell("btn_y", "Y / □")}
                {renderBindCell("btn_b", "B / ✕")}
              </div>
            </div>

            <div className="eden-group-box">
              <h3 className="eden-group-title">Palanca derecha</h3>
              <div className="eden-grid-2x2">
                {renderBindCell("r_stick_x_minus", "Izquierda")}
                {renderBindCell("r_stick_y_minus", "Arriba")}
                {renderBindCell("r_stick_y_plus", "Abajo")}
                {renderBindCell("r_stick_x_plus", "Derecha")}
              </div>
              <div className="eden-single-row">{renderBindCell("btn_r3", "Presionado (R3)")}</div>
              <div className="eden-deadzone-box">
                <div className="eden-deadzone-head">
                  <span>Punto muerto</span>
                  <strong>{deadzonePct}%</strong>
                </div>
                <input
                  type="range"
                  min={5}
                  max={40}
                  step={1}
                  value={deadzonePct}
                  onChange={(e) =>
                    setMapping((prev) => ({ ...prev, deadzone_pct: Number(e.target.value) }))
                  }
                  className="ctrl-deadzone-slider"
                />
              </div>
            </div>
          </aside>
        </div>

        {/* Footer with Emulator Sync Status Pills & Actions */}
        <footer className="ctrl-studio-footer">
          <div className="ctrl-sync-pills" aria-label="Sincronización de emuladores">
            <span className="ctrl-sync-label">Sincronizado con:</span>
            {(syncStatus?.emulators || [
              { id: "retroarch", label: "RetroArch", available: true, synced: true },
              { id: "rpcs3", label: "RPCS3", available: false, synced: false },
              { id: "azahar", label: "Azahar", available: false, synced: false },
              { id: "eden", label: "Eden", available: false, synced: false },
            ]).map((emu) => (
              <span
                key={emu.id}
                className={`ctrl-sync-pill ${emu.available ? (emu.synced ? "synced" : "ready") : "missing"}`}
                title={
                  emu.available
                    ? `${emu.label} detectado y sincronizado automáticamente`
                    : `${emu.label} no instalado`
                }
              >
                {emu.label} {emu.available ? "✓" : "—"}
              </span>
            ))}
          </div>

          <div className="ctrl-footer-actions">
            <button
              type="button"
              className="ctrl-btn-ghost"
              disabled={!loaded || saving}
              onClick={handleReset}
            >
              Restablecer
            </button>
            <button
              type="button"
              className="ctrl-btn-ghost"
              disabled={saving}
              onClick={requestClose}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="ctrl-btn-primary"
              disabled={!loaded || saving}
              onClick={handleSave}
            >
              {saving ? "Guardando..." : dirty ? "Guardar Mapeo *" : "Guardar Mapeo"}
            </button>
          </div>
        </footer>

        {confirmClose && (
          <div className="ctrl-confirm-overlay" onClick={() => setConfirmClose(false)}>
            <div className="ctrl-confirm-dialog" onClick={(e) => e.stopPropagation()}>
              <h3>¿Descartar cambios sin guardar?</h3>
              <p>Tenés modificaciones pendientes en el mapeo del mando.</p>
              <div className="ctrl-confirm-actions">
                <button
                  type="button"
                  className="ctrl-btn-ghost"
                  onClick={() => setConfirmClose(false)}
                >
                  Seguir editando
                </button>
                <button
                  type="button"
                  className="ctrl-btn-danger"
                  onClick={() => {
                    setConfirmClose(false);
                    onClose();
                  }}
                >
                  Descartar
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
