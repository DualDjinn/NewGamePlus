import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { ControllerMapping } from "../types";
import { getControllerMapping, saveControllerMapping } from "../lib/tauri";
import GamepadSvg, { type GamepadKey } from "./GamepadSvg";
import "./ControllerMappingModal.css";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: () => void;
  currentPlatform?: string;
}

const DEFAULT_MAPPING: ControllerMapping = {
  btn_a: "0",
  btn_b: "1",
  btn_x: "2",
  btn_y: "3",
  btn_start: "9",
  btn_select: "8",
  btn_l: "4",
  btn_r: "5",
  btn_l2: "6",
  btn_r2: "7",
  btn_l3: "10",
  btn_r3: "11",
  dpad_up: "12",
  dpad_down: "13",
  dpad_left: "14",
  dpad_right: "15",
  l_stick_x_plus: "+0",
  l_stick_x_minus: "-0",
  l_stick_y_plus: "+1",
  l_stick_y_minus: "-1",
  analog_dpad_mode: "0",
  swap_ab_xy: false,
};

export const BUILTIN_PROFILES: Record<string, ControllerMapping> = {
  "Estándar (Xbox)": {
    ...DEFAULT_MAPPING,
  },
  "Nintendo (Retro)": {
    ...DEFAULT_MAPPING,
    swap_ab_xy: true,
    analog_dpad_mode: "1",
  },
  "Arcade / Lucha": {
    ...DEFAULT_MAPPING,
    analog_dpad_mode: "0",
  },
};

interface ButtonField {
  key: GamepadKey;
  labelKey: string;
  badge: string;
  category: "actions" | "triggers" | "menu" | "sticks" | "dpad" | "stick";
  capture: "button" | "axis";
}

const FIELDS: ButtonField[] = [
  { key: "btn_x", labelKey: "mapping.fieldBtnX", badge: "X / △", category: "actions", capture: "button" },
  { key: "btn_y", labelKey: "mapping.fieldBtnY", badge: "Y / □", category: "actions", capture: "button" },
  { key: "btn_b", labelKey: "mapping.fieldBtnB", badge: "B / ✕", category: "actions", capture: "button" },
  { key: "btn_a", labelKey: "mapping.fieldBtnA", badge: "A / ○", category: "actions", capture: "button" },
  { key: "btn_l", labelKey: "mapping.fieldBtnL", badge: "L1 / LB", category: "triggers", capture: "button" },
  { key: "btn_r", labelKey: "mapping.fieldBtnR", badge: "R1 / RB", category: "triggers", capture: "button" },
  { key: "btn_l2", labelKey: "mapping.fieldBtnL2", badge: "L2 / LT", category: "triggers", capture: "button" },
  { key: "btn_r2", labelKey: "mapping.fieldBtnR2", badge: "R2 / RT", category: "triggers", capture: "button" },
  { key: "btn_select", labelKey: "mapping.fieldSelect", badge: "Select", category: "menu", capture: "button" },
  { key: "btn_start", labelKey: "mapping.fieldStart", badge: "Start", category: "menu", capture: "button" },
  { key: "btn_l3", labelKey: "mapping.fieldL3", badge: "L3", category: "sticks", capture: "button" },
  { key: "btn_r3", labelKey: "mapping.fieldR3", badge: "R3", category: "sticks", capture: "button" },
  { key: "dpad_up", labelKey: "mapping.fieldUp", badge: "↑", category: "dpad", capture: "button" },
  { key: "dpad_down", labelKey: "mapping.fieldDown", badge: "↓", category: "dpad", capture: "button" },
  { key: "dpad_left", labelKey: "mapping.fieldLeft", badge: "←", category: "dpad", capture: "button" },
  { key: "dpad_right", labelKey: "mapping.fieldRight", badge: "→", category: "dpad", capture: "button" },
  { key: "l_stick_x_minus", labelKey: "mapping.fieldLxMinus", badge: "LX−", category: "stick", capture: "axis" },
  { key: "l_stick_x_plus", labelKey: "mapping.fieldLxPlus", badge: "LX+", category: "stick", capture: "axis" },
  { key: "l_stick_y_minus", labelKey: "mapping.fieldLyMinus", badge: "LY−", category: "stick", capture: "axis" },
  { key: "l_stick_y_plus", labelKey: "mapping.fieldLyPlus", badge: "LY+", category: "stick", capture: "axis" },
];

const GROUPS = ["actions", "dpad", "sticks", "triggers", "menu"] as const;
type Group = typeof GROUPS[number];
const fieldGroup = (field: ButtonField): Group => field.category === "stick" ? "sticks" : field.category;
const WIZARD_FIELDS = GROUPS.flatMap(group => FIELDS.filter(field => fieldGroup(field) === group));
const AXIS_THRESHOLD = 0.5;

function fieldValueLabel(field: ButtonField, mapping: ControllerMapping, t: TFunction): string {
  const v = mapping[field.key];
  if (field.capture === "axis") {
    return t("mapping.axisLabel", { v: v ?? "?" });
  }
  return t("mapping.buttonLabel", { v: v ?? "?" });
}

function getKeycapBadgeClass(key: string): string {
  switch (key) {
    case "btn_a":
      return "keycap-a";
    case "btn_b":
      return "keycap-b";
    case "btn_x":
      return "keycap-x";
    case "btn_y":
      return "keycap-y";
    case "btn_l":
    case "btn_r":
    case "btn_l2":
    case "btn_r2":
      return "keycap-trigger";
    case "dpad_up":
    case "dpad_down":
    case "dpad_left":
    case "dpad_right":
      return "keycap-dpad";
    default:
      return "keycap-default";
  }
}

export default function ControllerMappingModal({ isOpen, onClose, onSaved, currentPlatform }: Props) {
  const { t } = useTranslation();
  const [selectedPlayer, setSelectedPlayer] = useState<number>(1);
  const [playerMappings, setPlayerMappings] = useState<Record<number, ControllerMapping>>({
    1: DEFAULT_MAPPING,
    2: DEFAULT_MAPPING,
    3: DEFAULT_MAPPING,
    4: DEFAULT_MAPPING,
  });
  const [mapping, setMapping] = useState<ControllerMapping>(DEFAULT_MAPPING);

  const [customProfiles, setCustomProfiles] = useState<Record<string, ControllerMapping>>(() => {
    try {
      const stored = localStorage.getItem("gameflix_custom_controller_profiles");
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
      const stored = localStorage.getItem("gameflix_player_active_profiles");
      return stored
        ? JSON.parse(stored)
        : { 1: "Estándar (Xbox)", 2: "Estándar (Xbox)", 3: "Estándar (Xbox)", 4: "Estándar (Xbox)" };
    } catch {
      return { 1: "Estándar (Xbox)", 2: "Estándar (Xbox)", 3: "Estándar (Xbox)", 4: "Estándar (Xbox)" };
    }
  });

  const [group, setGroup] = useState<Group>("actions");
  const [selectedKey, setSelectedKey] = useState<GamepadKey>("btn_a");
  const [wizardIndex, setWizardIndex] = useState<number | null>(null);
  const [profileMenu, setProfileMenu] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [standardPad, setStandardPad] = useState(false);
  const baseline = useRef("");
  const modalRef = useRef<HTMLDivElement>(null);
  const [isCreatingProfile, setIsCreatingProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState("");
  const activeProfileName = playerProfiles[selectedPlayer] || "Estándar (Xbox)";

  const [listeningKey, setListeningKey] = useState<ButtonField["key"] | null>(null);
  const listeningField = listeningKey ? FIELDS.find((f) => f.key === listeningKey) ?? null : null;
  const [gamepadName, setGamepadName] = useState<string | null>(null);
  const [livePressedKeys, setLivePressedKeys] = useState<Set<GamepadKey>>(new Set());
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);

  const snapshot = JSON.stringify({ mappings: { ...playerMappings, [selectedPlayer]: mapping }, profiles: playerProfiles, custom: customProfiles });
  const dirty = loaded && snapshot !== baseline.current;
  const requestClose = () => { if (saving) return; if (dirty) setConfirmClose(true); else onClose(); };
  const cancelCapture = () => { setListeningKey(null); setWizardIndex(null); };
  const selectField = (key: GamepadKey) => {
    if (!loaded || saving) return;
    const field = FIELDS.find(f => f.key === key)!;
    setSelectedKey(key); setGroup(fieldGroup(field)); setListeningKey(key);
  };
  const changeGroup = (next: Group) => {
    cancelCapture(); setGroup(next);
    setSelectedKey(FIELDS.find(f => fieldGroup(f) === next)!.key);
  };
  const advanceWizard = () => {
    if (wizardIndex === null) { setListeningKey(null); return; }
    const next = wizardIndex + 1;
    if (next >= WIZARD_FIELDS.length) { cancelCapture(); return; }
    setWizardIndex(next); selectField(WIZARD_FIELDS[next].key);
  };
  const isRetroPlatform = Boolean(
    currentPlatform &&
      ["snes", "super nintendo", "nes", "gba", "gbc", "gb", "game boy", "genesis", "megadrive", "arcade", "mame", "fbneo"].some((p) =>
        currentPlatform.toLowerCase().includes(p)
      )
  );

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    setLoaded(false); setListeningKey(null); setWizardIndex(null); setConfirmClose(false); setProfileMenu(false); setIsCreatingProfile(false);
    // Load initial mapping from backend and local storage player profiles
    getControllerMapping()
      .then((cfg) => {
        let initialMap: Record<number, ControllerMapping> = {
          1: DEFAULT_MAPPING,
          2: DEFAULT_MAPPING,
          3: DEFAULT_MAPPING,
          4: DEFAULT_MAPPING,
        };
        const stored = localStorage.getItem("gameflix_player_mappings");
        if (stored) {
          try {
            initialMap = { ...initialMap, ...JSON.parse(stored) };
          } catch (e) {
            console.error(e);
          }
        }
        if (cfg) {
          initialMap[1] = { ...DEFAULT_MAPPING, ...cfg };
        }
        if (cancelled) return;
        for (const player of [1, 2, 3, 4]) initialMap[player] = { ...DEFAULT_MAPPING, ...initialMap[player] };
        const profiles = JSON.parse(localStorage.getItem("gameflix_player_active_profiles") || "null") || {1:"Estándar (Xbox)",2:"Estándar (Xbox)",3:"Estándar (Xbox)",4:"Estándar (Xbox)"};
        const custom = JSON.parse(localStorage.getItem("gameflix_custom_controller_profiles") || "{}");
        setPlayerProfiles(profiles); setCustomProfiles(custom);
        baseline.current = JSON.stringify({ mappings: initialMap, profiles, custom });
        setLoaded(true);
        setPlayerMappings(initialMap);
        setMapping(initialMap[selectedPlayer] || DEFAULT_MAPPING);
      })
      .catch((err) => { console.error("Error loading controller mapping:", err); if (!cancelled) setToast(t("mapping.loadError")); });

    return () => { cancelled = true; };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    // Detect connected gamepads
    const checkGamepads = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const currentPad = pads[selectedPlayer - 1] || pads.find((p) => p !== null);
      if (currentPad) {
        setGamepadName(currentPad.id);
        setStandardPad(currentPad.mapping === "standard");
      } else {
        setGamepadName(null);
        cancelCapture();
      }
    };

    checkGamepads();
    window.addEventListener("gamepadconnected", checkGamepads);
    window.addEventListener("gamepaddisconnected", checkGamepads);

    return () => {
      window.removeEventListener("gamepadconnected", checkGamepads);
      window.removeEventListener("gamepaddisconnected", checkGamepads);
    };
  }, [isOpen, selectedPlayer]);

  // Gamepad polling loop when listening for a button press or stick deflection
  useEffect(() => {
    if (!isOpen || !listeningKey || !listeningField) {
      if (pollRef.current) cancelAnimationFrame(pollRef.current);
      return;
    }

    const captureMode = listeningField.capture;
    let initialActive = true;

    const poll = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = pads[selectedPlayer - 1] || pads.find((p) => p !== null);

      if (!pad) { cancelCapture(); return; }
      if (pad) {
        if (captureMode === "axis") {
          let anyDeflected = false;
          for (let a = 0; a < pad.axes.length; a++) {
            const v = pad.axes[a] ?? 0;
            if (Math.abs(v) >= AXIS_THRESHOLD) {
              anyDeflected = true;
              if (!initialActive) {
                // Assigned!
                const newCode = `${v > 0 ? "+" : "-"}${a}`;
                setMapping((prev) => ({
                  ...prev,
                  [listeningKey]: newCode,
                }));
                advanceWizard();
                return;
              }
            }
          }
          if (!anyDeflected) initialActive = false;
        } else {
          let anyPressed = false;
          for (let b = 0; b < pad.buttons.length; b++) {
            if (pad.buttons[b].pressed) {
              anyPressed = true;
              if (!initialActive) {
                // Assigned!
                setMapping((prev) => ({
                  ...prev,
                  [listeningKey]: b.toString(),
                }));
                advanceWizard();
                return;
              }
            }
          }
          if (!anyPressed) initialActive = false;
        }
      }

      pollRef.current = requestAnimationFrame(poll);
    };

    pollRef.current = requestAnimationFrame(poll);

    return () => {
      if (pollRef.current) cancelAnimationFrame(pollRef.current);
    };
  }, [isOpen, listeningKey, listeningField, selectedPlayer, wizardIndex]);

  // Live Input Visualizer loop (illuminates buttons on the SVG when pressed physically)
  useEffect(() => {
    if (!isOpen || listeningKey) {
      setLivePressedKeys(new Set());
      return;
    }

    let animId: number;
    const checkLiveInput = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = pads[selectedPlayer - 1] || pads.find((p) => p !== null);

      if (pad) {
        const pressed = new Set<GamepadKey>();

        // Check active buttons
        for (let b = 0; b < pad.buttons.length; b++) {
          const btn = pad.buttons[b];
          if (btn && (btn.pressed || btn.value > 0.25)) {
            const bStr = b.toString();
            for (const f of FIELDS) {
              if (f.capture === "button" && mapping[f.key] === bStr) {
                pressed.add(f.key);
              }
            }
          }
        }

        // Check active axes
        for (let a = 0; a < pad.axes.length; a++) {
          const v = pad.axes[a] ?? 0;
          if (Math.abs(v) >= AXIS_THRESHOLD) {
            const code = `${v > 0 ? "+" : "-"}${a}`;
            for (const f of FIELDS) {
              if (mapping[f.key] === code) {
                pressed.add(f.key);
              }
            }
          }
        }

        setLivePressedKeys((prev) => {
          if (prev.size === pressed.size && [...pressed].every((k) => prev.has(k))) {
            return prev;
          }
          return pressed;
        });
      } else {
        setLivePressedKeys((prev) => (prev.size === 0 ? prev : new Set()));
      }

      animId = requestAnimationFrame(checkLiveInput);
    };

    animId = requestAnimationFrame(checkLiveInput);
    return () => cancelAnimationFrame(animId);
  }, [isOpen, listeningKey, selectedPlayer, mapping]);

  // Keyboard escape listener to cancel listening mode or close modal
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault(); e.stopPropagation();
        if (confirmClose) { setConfirmClose(false); return; }
        if (listeningKey) {
          e.stopPropagation();
          cancelCapture();
        } else {
          requestClose();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, listeningKey, onClose, dirty, saving, confirmClose]);

  useEffect(() => {
    if (!isOpen) return;
    const controls = () => Array.from(modalRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled), input:not(:disabled), summary, [tabindex="0"]') || []).filter(el => el.getClientRects().length > 0);
    const trap = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const elements = controls(); if (!elements.length) return;
      const index = elements.indexOf(document.activeElement as HTMLElement);
      if ((event.shiftKey && index <= 0) || (!event.shiftKey && index === elements.length - 1)) { event.preventDefault(); elements[event.shiftKey ? elements.length - 1 : 0].focus(); }
    };
    window.addEventListener("keydown", trap);
    let frame = 0, armed = false;
    const poll = () => {
      const pads = navigator.getGamepads?.() || [];
      const pad = pads[selectedPlayer - 1] || pads.find(Boolean);
      if (pad) {
        const active = pad.buttons.some(b => b.pressed) || pad.axes.some(a => Math.abs(a) > AXIS_THRESHOLD);
        if (!listeningKey && armed && active) {
          const elements = controls(); const index = elements.indexOf(document.activeElement as HTMLElement);
          const direction = pad.buttons[12]?.pressed || pad.buttons[14]?.pressed || pad.axes[1] < -AXIS_THRESHOLD || pad.axes[0] < -AXIS_THRESHOLD ? -1 : pad.buttons[13]?.pressed || pad.buttons[15]?.pressed || pad.axes[1] > AXIS_THRESHOLD || pad.axes[0] > AXIS_THRESHOLD ? 1 : 0;
          if (direction && elements.length) elements[(index + direction + elements.length) % elements.length].focus();
          else if (pad.buttons[0]?.pressed) {
            const focused = document.activeElement;
            if (focused instanceof HTMLSelectElement) handleApplyProfile(focused.options[(focused.selectedIndex + 1) % focused.options.length].value);
            else focused?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
          }
          else if (pad.buttons[1]?.pressed) requestClose();
        }
        armed = !active;
      }
      frame = requestAnimationFrame(poll);
    };
    frame = requestAnimationFrame(poll);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("keydown", trap); };
  }, [isOpen, selectedPlayer, listeningKey, dirty, saving, mapping, customProfiles, playerProfiles]);

  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    modalRef.current?.querySelector<HTMLElement>("button")?.focus();
    return () => previous?.focus();
  }, [isOpen]);

  const handlePlayerChange = (playerNum: number) => {
    cancelCapture();
    const updatedMap = {
      ...playerMappings,
      [selectedPlayer]: mapping,
    };
    setPlayerMappings(updatedMap);
    setSelectedPlayer(playerNum);
    setMapping(updatedMap[playerNum] || DEFAULT_MAPPING);
  };

  const handleApplyProfile = (profileName: string) => {
    if (profileName === activeProfileName) return;
    if (customProfiles[activeProfileName]) {
      setCustomProfiles(prev => ({ ...prev, [activeProfileName]: { ...mapping } }));
    }
    const targetMap = allProfiles[profileName];
    if (!targetMap) return;
    setMapping(targetMap);
    setPlayerMappings((prev) => ({ ...prev, [selectedPlayer]: targetMap }));
    setPlayerProfiles((prev) => {
      const updated = { ...prev, [selectedPlayer]: profileName };
      return updated;
    });
    setToast(t("mapping.profileApplied", { name: profileName, player: selectedPlayer }));
    setTimeout(() => setToast(null), 2500);
  };

  const handleCreateProfileSubmit = () => {
    const trimmed = newProfileName.trim();
    if (!trimmed) {
      setToast(t("mapping.nameRequired"));
      setTimeout(() => setToast(null), 2000);
      return;
    }
    if (BUILTIN_PROFILES[trimmed]) {
      setToast(t("mapping.reservedName"));
      setTimeout(() => setToast(null), 2000);
      return;
    }
    const updatedCustom = {
      ...customProfiles,
      [trimmed]: { ...mapping },
    };
    setCustomProfiles(updatedCustom);

    setPlayerProfiles((prev) => {
      const updated = { ...prev, [selectedPlayer]: trimmed };
      return updated;
    });

    setIsCreatingProfile(false);
    setNewProfileName("");
    setToast(t("mapping.profileCreated", { name: trimmed, player: selectedPlayer }));
    setTimeout(() => setToast(null), 2500);
  };

  const handleSaveCurrentToProfile = () => {
    if (!customProfiles[activeProfileName]) {
      setToast(t("mapping.reservedName"));
      setTimeout(() => setToast(null), 2500);
      return;
    }
    const updatedCustom = {
      ...customProfiles,
      [activeProfileName]: { ...mapping },
    };
    setCustomProfiles(updatedCustom);
    setToast(t("mapping.profileUpdated", { name: activeProfileName }));
    setTimeout(() => setToast(null), 2500);
  };

  const handleDeleteProfile = (profileName: string) => {
    if (BUILTIN_PROFILES[profileName]) return;
    const updatedCustom = { ...customProfiles };
    delete updatedCustom[profileName];
    setCustomProfiles(updatedCustom);

    setPlayerProfiles((prev) => {
      const nextProfiles = { ...prev };
      for (let p = 1; p <= 4; p++) {
        if (nextProfiles[p] === profileName) {
          nextProfiles[p] = "Estándar (Xbox)";
        }
      }
      return nextProfiles;
    });

    if (activeProfileName === profileName) {
      const fallback = BUILTIN_PROFILES["Estándar (Xbox)"];
      setMapping(fallback);
      setPlayerMappings((prev) => ({ ...prev, [selectedPlayer]: fallback }));
    }
    setToast(t("mapping.profileDeleted", { name: profileName }));
    setTimeout(() => setToast(null), 2500);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updatedMap = {
        ...playerMappings,
        [selectedPlayer]: mapping,
      };
      await saveControllerMapping(updatedMap[1]);
      setPlayerMappings(updatedMap);
      localStorage.setItem("gameflix_player_mappings", JSON.stringify(updatedMap));
      localStorage.setItem("gameflix_player_active_profiles", JSON.stringify(playerProfiles));
      const savedCustom = customProfiles[activeProfileName] ? { ...customProfiles, [activeProfileName]: { ...mapping } } : customProfiles;
      localStorage.setItem("gameflix_custom_controller_profiles", JSON.stringify(savedCustom));
      baseline.current = JSON.stringify({ mappings: updatedMap, profiles: playerProfiles, custom: savedCustom });

      // If active profile is custom, also persist mapping to that custom profile
      if (customProfiles[activeProfileName]) {
        const updatedCustom = {
          ...customProfiles,
          [activeProfileName]: { ...mapping },
        };
        setCustomProfiles(updatedCustom);
      }


      setToast(t("mapping.savedOk"));
      setTimeout(() => setToast(null), 2500);
      onSaved?.();
    } catch (err) {
      console.error(err);
      setToast(t("mapping.saveError", { err: String(err) }));
      setTimeout(() => setToast(null), 3000);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    cancelCapture();
    setMapping(DEFAULT_MAPPING);
    setPlayerProfiles((prev) => {
      const updated = { ...prev, [selectedPlayer]: "Estándar (Xbox)" };
      return updated;
    });
    setToast(t("mapping.resetOk"));
    setTimeout(() => setToast(null), 2000);
  };

  const renderFieldRow = (fieldKey: ButtonField["key"]) => {
    const field = FIELDS.find((f) => f.key === fieldKey);
    if (!field) return null;
    const isLiveActive = livePressedKeys.has(field.key);

    return (
      <div
        key={field.key}
        className={`ctrl-field-row ${selectedKey === field.key ? "selected" : ""} ${isLiveActive ? "live-active" : ""}`}
        title={t(field.labelKey)}
      >
        <div className="ctrl-field-info">
          <span className={`ctrl-field-badge ${getKeycapBadgeClass(field.key)}`}>{field.badge}</span>
          <span className="ctrl-field-label" title={t(field.labelKey)}>
            {t(field.labelKey)}
          </span>
        </div>
        <button
          type="button"
          className={`ctrl-bind-btn ${listeningKey === field.key ? "listening" : ""} ${isLiveActive ? "live-active" : ""}`}
          disabled={!loaded || saving || wizardIndex !== null}
          onClick={() => selectField(field.key)}
          title={t("mapping.reassign", { label: t(field.labelKey) })}
        >
          {listeningKey === field.key
            ? field.capture === "axis"
              ? t("mapping.moveHint")
              : t("mapping.pressHint")
            : standardPad && field.capture === "button" && !String(mapping[field.key]).startsWith("+") && !String(mapping[field.key]).startsWith("-")
              ? t("mapping.physical." + mapping[field.key], { defaultValue: fieldValueLabel(field, mapping, t) })
              : fieldValueLabel(field, mapping, t)}
        </button>
      </div>
    );
  };

  if (!isOpen) return null;

  return (
    <div className="ctrl-map-backdrop" data-capture-gamepad="true" onClick={requestClose}>
      <div ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="ctrl-title" className="ctrl-map-modal ctrl-modal-expanded ctrl-redesign" data-capture-gamepad="true" onClick={(e) => e.stopPropagation()}>
        {/* Header with Player Selector, Profile / Preset Selector, and Device Tag */}
        <div className="ctrl-map-header">
          <div className="ctrl-header-main">
            <div className="ctrl-title-wrap">
              <h2 id="ctrl-title">{t("mapping.title")}</h2>
              <div className="ctrl-device-pill">
                <span className={`ctrl-status-dot ${gamepadName ? "online" : "offline"}`} />
                <span className="ctrl-device-name">
                  {gamepadName ?? t("mapping.connectPad")}
                </span>
              </div>
            </div>

            {/* Multi-Player Slots (1, 2, 3, 4) */}
            <div className="ctrl-player-group">
              <span className="ctrl-player-label">{t("mapping.player")}:</span>
              <div className="ctrl-player-tabs">
                {[1, 2, 3, 4].map((pNum) => (
                  <button
                    key={pNum}
                    type="button"
                    className={`ctrl-player-btn ${selectedPlayer === pNum ? "active" : ""}`}
                    disabled={!loaded || saving || wizardIndex !== null}
                    onClick={() => handlePlayerChange(pNum)}
                  >
                    {t("mapping.player")} {pNum}
                  </button>
                ))}
              </div>
            </div>

            {/* Named Controller Profiles (Presets / Perfiles de Control) */}
            <div className="ctrl-profile-group">
              <span className="ctrl-profile-label">{t("mapping.profile")}:</span>
              {!isCreatingProfile ? (
                <div className="ctrl-profile-select-wrap">
                  <select
                    aria-label={t("mapping.profile")} disabled={!loaded || saving || !!listeningKey}
                    className="ctrl-profile-select"
                    value={activeProfileName}
                    onChange={(e) => handleApplyProfile(e.target.value)}
                  >
                    <optgroup label={t("mapping.builtinProfiles")}>
                      {Object.keys(BUILTIN_PROFILES).map((pName) => (
                        <option key={pName} value={pName}>
                          {pName}
                        </option>
                      ))}
                    </optgroup>
                    {Object.keys(customProfiles).length > 0 && (
                      <optgroup label={t("mapping.customProfiles")}>
                        {Object.keys(customProfiles).map((pName) => (
                          <option key={pName} value={pName}>
                            {pName}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>

                  <div className="ctrl-profile-menu-wrap"><button type="button" className="ctrl-secondary" aria-label={t("mapping.profileActions")} aria-expanded={profileMenu} disabled={!loaded || saving || !!listeningKey} onClick={() => setProfileMenu(!profileMenu)}>•••</button>
                  {profileMenu && <div className="ctrl-profile-menu">                  <button
                    type="button"
                    className="ctrl-profile-btn ctrl-profile-add-btn"
                    onClick={() => { setIsCreatingProfile(true); setProfileMenu(false); }}
                    title={t("mapping.newProfile")}
                  >{t("mapping.newProfile")}</button>

                  {customProfiles[activeProfileName] && (
                    <button
                      type="button"
                      className="ctrl-profile-btn ctrl-profile-save-btn"
                      onClick={handleSaveCurrentToProfile}
                      title={t("mapping.updateProfile")}
                    >{t("mapping.updateProfile")}</button>
                  )}

                  {customProfiles[activeProfileName] && (
                    <button
                      type="button"
                      className="ctrl-profile-btn ctrl-profile-del-btn"
                      onClick={() => handleDeleteProfile(activeProfileName)}
                      title={t("mapping.deleteProfile")}
                    >{t("mapping.deleteProfile")}</button>
                  )}</div>}</div>
                </div>
              ) : (
                <div className="ctrl-profile-create-inline">
                  <input
                    type="text"
                    className="ctrl-profile-input"
                    placeholder={t("mapping.profileName")}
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
                  >{t("mapping.createProfile")}</button>
                  <button
                    type="button"
                    className="ctrl-profile-btn ctrl-profile-cancel-btn"
                    onClick={() => {
                      setIsCreatingProfile(false);
                      setNewProfileName("");
                    }}
                  >{t("mapping.cancel")}</button>
                </div>
              )}
            </div>
          </div>

          <button type="button" className="ctrl-map-close-btn" onClick={requestClose} aria-label={t("mapping.close")}>
            ✕
          </button>
        </div>

        {toast && <div className="ctrl-map-toast">{toast}</div>}

        <div className="ctrl-workspace">
          <section className={`ctrl-diagram ${listeningKey ? "is-capturing" : ""}`} aria-label={t("mapping.svgDiagram")}>
            <GamepadSvg mapping={mapping} highlightedKey={selectedKey} livePressedKeys={livePressedKeys} onSelectKey={wizardIndex === null ? selectField : undefined} analogDpadMode={mapping.analog_dpad_mode} />
            <p>{t("mapping.diagramHint")}</p>
            <button type="button" className="ctrl-secondary" disabled={!loaded || !!listeningKey} onClick={() => { setWizardIndex(0); selectField(WIZARD_FIELDS[0].key); }}>{t("mapping.configureAll")}</button>
            <span className="ctrl-muted">{t("mapping.wizardHint")}</span>
          </section>
          <section className="ctrl-editor">
            <div className="ctrl-group-tabs" role="tablist" aria-label={t("mapping.groupsLabel")}>
              {GROUPS.map(g => <button type="button" key={g} id={`ctrl-tab-${g}`} role="tab" aria-selected={group === g} aria-controls="ctrl-fields" disabled={wizardIndex !== null} onClick={() => { changeGroup(g); }} onKeyDown={e => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); const next = GROUPS[(GROUPS.indexOf(g) + (e.key === "ArrowRight" ? 1 : 4)) % 5]; changeGroup(next); document.getElementById(`ctrl-tab-${next}`)?.focus(); } }}>{t(`mapping.groups.${g}`)}</button>)}
            </div>
            <div id="ctrl-fields" role="tabpanel" aria-labelledby={`ctrl-tab-${group}`}>
              <h3>{t(`mapping.groups.${group}`)}</h3>
              <p className="ctrl-muted">{t("mapping.editHint")}</p>
              <div className="ctrl-column-labels"><span>{t("mapping.destination")}</span><span>{t("mapping.physicalInput")}</span></div>
              <div className="ctrl-fields-list">{FIELDS.filter(f => fieldGroup(f) === group).map(f => renderFieldRow(f.key))}</div>
            </div>
            {listeningField ? <div className="ctrl-capture" role="status">
              <strong>{t("mapping.reassign", { label: listeningField.badge })}</strong>
              {wizardIndex !== null && <span>{wizardIndex + 1} / {WIZARD_FIELDS.length}</span>}
              <p>{t(listeningField.capture === "axis" ? "mapping.moveHint" : "mapping.pressHint")}</p>
              {wizardIndex !== null && <button type="button" className="ctrl-secondary" onClick={advanceWizard}>{t("mapping.skip")}</button>}
              <button type="button" className="ctrl-secondary" onClick={cancelCapture}>{t("mapping.cancelCapture")}</button>
            </div> : <p className="ctrl-muted ctrl-editor-hint">{t("mapping.selectHint")}</p>}
          </section>
          <details className="ctrl-extra"><summary>{t("mapping.extraOptions")}</summary><div className="ctrl-extra-content">            {/* Movement Mode (Cruceta vs Stick Izq.) - Clean 2-tile selector */}
            <div className="ctrl-movement-card">
              <div className="ctrl-movement-header">
                <div className="ctrl-map-preset-info">
                  <span className="ctrl-map-preset-title">{t("mapping.moveTitle")}</span>
                  <span className="ctrl-map-preset-desc">{t("mapping.moveDesc")}</span>
                </div>
              </div>

              {currentPlatform && (
                <div className="ctrl-platform-tip">
                  <div className="ctrl-platform-tip-text">
                    <span className="ctrl-tip-prefix">{t("mapping.console")}:</span>
                    <span>
                      <strong>{currentPlatform}</strong>.
                      {isRetroPlatform && mapping.analog_dpad_mode !== "1"
                        ? ` ${t("mapping.retroTip")}`
                        : ` ${t("mapping.readyTip")}`}
                    </span>
                  </div>
                  {isRetroPlatform && mapping.analog_dpad_mode !== "1" && (
                    <button
                      type="button"
                      disabled={!loaded || saving || !!listeningKey}
                      className="ctrl-platform-quick-btn"
                      onClick={() => setMapping((prev) => ({ ...prev, analog_dpad_mode: "1" }))}
                    >
                      {t("mapping.enableLeftStick")}
                    </button>
                  )}
                </div>
              )}

              <div className="ctrl-analog-modes-container ctrl-analog-2modes">
                <button
                  type="button"
                  disabled={!loaded || saving || !!listeningKey}
                  className={`ctrl-analog-tile ${mapping.analog_dpad_mode === "0" ? "active" : ""}`}
                  onClick={() => setMapping((prev) => ({ ...prev, analog_dpad_mode: "0" }))}
                >
                  <div className="ctrl-analog-tile-header">
                    <span className="ctrl-analog-tile-title">{t("mapping.dpadOnly")}</span>
                  </div>
                  <span className="ctrl-analog-tile-desc">{t("mapping.dpadOnlyDesc")}</span>
                </button>

                <button
                  type="button"
                  className={`ctrl-analog-tile ${mapping.analog_dpad_mode === "1" ? "active" : ""}`}
                  onClick={() => setMapping((prev) => ({ ...prev, analog_dpad_mode: "1" }))}
                >
                  <div className="ctrl-analog-tile-header">
                    <span className="ctrl-analog-tile-title">{t("mapping.leftStick")}</span>
                  </div>
                  <span className="ctrl-analog-tile-desc">{t("mapping.leftStickDesc")}</span>
                </button>
              </div>
            </div>

            {/* Nintendo Layout Switch */}
            <div className="ctrl-map-preset-card">
              <div className="ctrl-map-preset-info">
                <span className="ctrl-map-preset-title">{t("mapping.nintendoLayout")}</span>
                <span className="ctrl-map-preset-desc">{t("mapping.nintendoLayoutDesc")}</span>
              </div>
              <label className="ctrl-switch-wrapper">
                <input
                  type="checkbox"
                  disabled={!loaded || saving || !!listeningKey}
                  checked={mapping.swap_ab_xy}
                  onChange={(e) => setMapping((prev) => ({ ...prev, swap_ab_xy: e.target.checked }))}
                />
                <span className="ctrl-switch-slider" />
              </label>
            </div></div></details>
        </div>

        {confirmClose && <div className="ctrl-discard" role="alert"><span>{t("mapping.discardQuestion")}</span><button type="button" className="ctrl-secondary" onClick={() => setConfirmClose(false)}>{t("mapping.keepEditing")}</button><button type="button" className="ctrl-secondary" onClick={onClose}>{t("mapping.discard")}</button></div>}
        <div className="ctrl-map-footer"><span className="ctrl-dirty" role="status">{dirty ? t("mapping.unsaved") : t("mapping.savedState")}</span>
          <button type="button" className="ctrl-btn-secondary" disabled={!loaded || saving || !!listeningKey} onClick={handleReset}>
            {t("mapping.resetDefault")}
          </button>
          <div className="ctrl-footer-right">
            <button type="button" className="ctrl-btn-cancel" onClick={requestClose}>
              {t("mapping.cancel")}
            </button>
            <button
              type="button"
              className="ctrl-btn-primary"
              onClick={handleSave}
              disabled={saving || !loaded || !!listeningKey}
            >
              {saving ? t("mapping.saving") : t("mapping.saveMapping")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
