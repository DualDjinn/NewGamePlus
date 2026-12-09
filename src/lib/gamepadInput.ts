import type { ControllerMapping } from "../types";
import { detectControllerType, type ControllerType } from "../hooks/useGamepad";

export type GamepadKey =
  | "btn_a"
  | "btn_b"
  | "btn_x"
  | "btn_y"
  | "btn_l"
  | "btn_r"
  | "btn_l2"
  | "btn_r2"
  | "btn_select"
  | "btn_start"
  | "btn_l3"
  | "btn_r3"
  | "dpad_up"
  | "dpad_down"
  | "dpad_left"
  | "dpad_right"
  | "l_stick_x_minus"
  | "l_stick_x_plus"
  | "l_stick_y_minus"
  | "l_stick_y_plus"
  | "r_stick_x_minus"
  | "r_stick_x_plus"
  | "r_stick_y_minus"
  | "r_stick_y_plus";

export const DEFAULT_MAPPING: ControllerMapping = {
  btn_a: "1",
  btn_b: "0",
  btn_x: "3",
  btn_y: "2",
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
  r_stick_x_plus: "+2",
  r_stick_x_minus: "-2",
  r_stick_y_plus: "+3",
  r_stick_y_minus: "-3",
  analog_dpad_mode: "0",
  swap_ab_xy: false,
  deadzone_pct: 15,
};

export function normalizeMapping(partial?: Partial<ControllerMapping> | null): ControllerMapping {
  return {
    ...DEFAULT_MAPPING,
    ...(partial || {}),
    r_stick_x_plus: partial?.r_stick_x_plus || DEFAULT_MAPPING.r_stick_x_plus,
    r_stick_x_minus: partial?.r_stick_x_minus || DEFAULT_MAPPING.r_stick_x_minus,
    r_stick_y_plus: partial?.r_stick_y_plus || DEFAULT_MAPPING.r_stick_y_plus,
    r_stick_y_minus: partial?.r_stick_y_minus || DEFAULT_MAPPING.r_stick_y_minus,
    deadzone_pct:
      typeof partial?.deadzone_pct === "number"
        ? Math.min(50, Math.max(5, Math.round(partial.deadzone_pct)))
        : 15,
  };
}

export const ALL_MAPPING_KEYS: GamepadKey[] = [
  "btn_x",
  "btn_y",
  "btn_b",
  "btn_a",
  "btn_l",
  "btn_r",
  "btn_l2",
  "btn_r2",
  "btn_select",
  "btn_start",
  "btn_l3",
  "btn_r3",
  "dpad_up",
  "dpad_down",
  "dpad_left",
  "dpad_right",
  "l_stick_x_minus",
  "l_stick_x_plus",
  "l_stick_y_minus",
  "l_stick_y_plus",
  "r_stick_x_minus",
  "r_stick_x_plus",
  "r_stick_y_minus",
  "r_stick_y_plus",
];

const CAPTURE_DELTA_THRESHOLD = 0.55;
const REST_DELTA_THRESHOLD = 0.25;
const BUTTON_VALUE_THRESHOLD = 0.5;

export function captureAxisBaseline(pad: Pick<Gamepad, "axes">): number[] {
  return Array.from(pad.axes || [], (v) => (Number.isFinite(v) ? v : 0));
}

export function isPadAtRest(
  pad: Pick<Gamepad, "buttons" | "axes">,
  baselineAxes: number[]
): boolean {
  for (let b = 0; b < pad.buttons.length; b++) {
    const btn = pad.buttons[b];
    if (btn && (btn.pressed || btn.value > BUTTON_VALUE_THRESHOLD)) {
      return false;
    }
  }
  for (let a = 0; a < pad.axes.length; a++) {
    const v = pad.axes[a] ?? 0;
    const base = baselineAxes[a] ?? 0;
    if (Math.abs(v - base) >= REST_DELTA_THRESHOLD) {
      return false;
    }
  }
  return true;
}

export interface CapturedInput {
  code: string;
  kind: "button" | "axis";
}

/**
 * Universal input capture supporting:
 * - Standard buttons (`pad.buttons[b].pressed || value > 0.5`)
 * - Axes with non-zero resting baselines (e.g. triggers resting at `-1.0`)
 * - Hybrid button+axis capture so DirectInput D-Pads and analog triggers can be bound to button slots
 */
export function detectCapturedInput(
  pad: Pick<Gamepad, "buttons" | "axes">,
  baselineAxes: number[],
  mode: "button" | "axis",
  allowAxisForButton = true
): CapturedInput | null {
  if (mode === "button") {
    for (let b = 0; b < pad.buttons.length; b++) {
      const btn = pad.buttons[b];
      if (btn && (btn.pressed || btn.value > BUTTON_VALUE_THRESHOLD)) {
        return { code: String(b), kind: "button" };
      }
    }
    if (!allowAxisForButton) return null;
  }

  let bestAxis = -1;
  let bestDelta = 0;
  let bestVal = 0;
  let bestBase = 0;

  for (let a = 0; a < pad.axes.length; a++) {
    const v = pad.axes[a] ?? 0;
    const base = baselineAxes[a] ?? 0;
    const delta = Math.abs(v - base);
    if (delta >= CAPTURE_DELTA_THRESHOLD && delta > bestDelta) {
      bestAxis = a;
      bestDelta = delta;
      bestVal = v;
      bestBase = base;
    }
  }

  if (bestAxis >= 0) {
    // If axis rests near -1.0 (typical DirectInput trigger), pulling toward +1.0 is "+"
    const sign = bestBase < -0.5 ? "+" : bestVal - bestBase >= 0 ? "+" : "-";
    return { code: `${sign}${bestAxis}`, kind: "axis" };
  }

  return null;
}

export interface GamepadTelemetry {
  connected: boolean;
  id: string | null;
  controllerType: ControllerType;
  standardMapping: boolean;
  leftStick: { x: number; y: number };
  rightStick: { x: number; y: number };
  l2Value: number;
  r2Value: number;
  pressedKeys: Set<GamepadKey>;
}

export const EMPTY_TELEMETRY: GamepadTelemetry = {
  connected: false,
  id: null,
  controllerType: "xbox",
  standardMapping: false,
  leftStick: { x: 0, y: 0 },
  rightStick: { x: 0, y: 0 },
  l2Value: 0,
  r2Value: 0,
  pressedKeys: new Set(),
};

function parseAxisIdx(code: string | undefined, fallback: number): number {
  if (!code) return fallback;
  const n = parseInt(code.trim().replace(/^[+-]/, ""), 10);
  return Number.isFinite(n) ? n : fallback;
}

function readAnalogTrigger(
  pad: Pick<Gamepad, "buttons" | "axes">,
  code: string | undefined,
  fallbackBtn: number
): number {
  const c = (code ?? String(fallbackBtn)).trim();
  if (c.startsWith("+") || c.startsWith("-")) {
    const idx = parseInt(c.slice(1), 10);
    const raw = pad.axes[idx] ?? 0;
    // Map either 0..1 or -1..1 triggers gracefully
    if (raw < 0 && c.startsWith("+")) return 0;
    return Math.min(1, Math.max(0, Math.abs(raw)));
  }
  const btnIdx = parseInt(c, 10);
  const btn = pad.buttons[Number.isFinite(btnIdx) ? btnIdx : fallbackBtn];
  if (!btn) return 0;
  return Math.min(1, Math.max(0, btn.value > 0 ? btn.value : btn.pressed ? 1 : 0));
}

export function sampleGamepadTelemetry(
  pad: Gamepad | null | undefined,
  mapping: ControllerMapping
): GamepadTelemetry {
  if (!pad) return EMPTY_TELEMETRY;

  const deadzone = Math.max(0.05, Math.min(0.5, (mapping.deadzone_pct ?? 15) / 100));
  const pressedKeys = new Set<GamepadKey>();

  for (const key of ALL_MAPPING_KEYS) {
    const raw = mapping[key];
    if (!raw || typeof raw !== "string") continue;
    const code = raw.trim();
    if (code.startsWith("+") || code.startsWith("-")) {
      const idx = parseInt(code.slice(1), 10);
      const val = pad.axes[idx] ?? 0;
      const threshold = Math.max(deadzone, 0.35);
      if ((code.startsWith("+") && val >= threshold) || (code.startsWith("-") && val <= -threshold)) {
        pressedKeys.add(key);
      }
    } else {
      const idx = parseInt(code, 10);
      const btn = pad.buttons[idx];
      if (btn && (btn.pressed || btn.value > 0.25)) {
        pressedKeys.add(key);
      }
    }
  }

  const lxIdx = parseAxisIdx(mapping.l_stick_x_plus, 0);
  const lyIdx = parseAxisIdx(mapping.l_stick_y_plus, 1);
  const rxIdx = parseAxisIdx(mapping.r_stick_x_plus, 2);
  const ryIdx = parseAxisIdx(mapping.r_stick_y_plus, 3);

  const clampAxis = (v: number | undefined) => {
    const n = Number.isFinite(v) ? (v as number) : 0;
    return Math.max(-1, Math.min(1, n));
  };

  return {
    connected: true,
    id: pad.id,
    controllerType: detectControllerType(pad.id),
    standardMapping: pad.mapping === "standard",
    leftStick: { x: clampAxis(pad.axes[lxIdx]), y: clampAxis(pad.axes[lyIdx]) },
    rightStick: { x: clampAxis(pad.axes[rxIdx]), y: clampAxis(pad.axes[ryIdx]) },
    l2Value: readAnalogTrigger(pad, mapping.btn_l2, 6),
    r2Value: readAnalogTrigger(pad, mapping.btn_r2, 7),
    pressedKeys,
  };
}

const GLYPHS: Record<ControllerType, Record<string, string>> = {
  xbox: {
    "0": "A",
    "1": "B",
    "2": "X",
    "3": "Y",
    "4": "LB",
    "5": "RB",
    "6": "LT",
    "7": "RT",
    "8": "View",
    "9": "Menu",
    "10": "LS",
    "11": "RS",
    "12": "D-Pad ↑",
    "13": "D-Pad ↓",
    "14": "D-Pad ←",
    "15": "D-Pad →",
  },
  playstation: {
    "0": "✕",
    "1": "○",
    "2": "□",
    "3": "△",
    "4": "L1",
    "5": "R1",
    "6": "L2",
    "7": "R2",
    "8": "Share",
    "9": "Options",
    "10": "L3",
    "11": "R3",
    "12": "D-Pad ↑",
    "13": "D-Pad ↓",
    "14": "D-Pad ←",
    "15": "D-Pad →",
  },
  nintendo: {
    "0": "B",
    "1": "A",
    "2": "Y",
    "3": "X",
    "4": "L",
    "5": "R",
    "6": "ZL",
    "7": "ZR",
    "8": "−",
    "9": "+",
    "10": "L3",
    "11": "R3",
    "12": "D-Pad ↑",
    "13": "D-Pad ↓",
    "14": "D-Pad ←",
    "15": "D-Pad →",
  },
  generic: {
    "0": "Btn 0",
    "1": "Btn 1",
    "2": "Btn 2",
    "3": "Btn 3",
    "4": "L1",
    "5": "R1",
    "6": "L2",
    "7": "R2",
    "8": "Select",
    "9": "Start",
    "10": "L3",
    "11": "R3",
    "12": "D-Pad ↑",
    "13": "D-Pad ↓",
    "14": "D-Pad ←",
    "15": "D-Pad →",
  },
};

export function formatPhysicalInput(
  code: string | undefined,
  controllerType: ControllerType,
  standardPad: boolean
): string {
  if (!code) return "—";
  const c = code.trim();
  if (c.startsWith("+") || c.startsWith("-")) {
    const sign = c[0];
    const idx = c.slice(1);
    if (idx === "0") return sign === "+" ? "Stick L →" : "Stick L ←";
    if (idx === "1") return sign === "+" ? "Stick L ↓" : "Stick L ↑";
    if (idx === "2") return sign === "+" ? "Stick R →" : "Stick R ←";
    if (idx === "3") return sign === "+" ? "Stick R ↓" : "Stick R ↑";
    return `Eje ${idx}${sign}`;
  }
  if (standardPad || controllerType !== "generic") {
    const label = GLYPHS[controllerType]?.[c];
    if (label) return label;
  }
  return `Botón ${c}`;
}

export async function testGamepadRumble(pad: Gamepad | null | undefined): Promise<boolean> {
  if (!pad) return false;
  const actuator = (pad as Gamepad & {
    vibrationActuator?: {
      playEffect?: (type: string, params: Record<string, number>) => Promise<string>;
    };
  }).vibrationActuator;
  if (!actuator?.playEffect) return false;
  try {
    await actuator.playEffect("dual-rumble", {
      startDelay: 0,
      duration: 240,
      weakMagnitude: 0.65,
      strongMagnitude: 0.85,
    });
    return true;
  } catch {
    return false;
  }
}
