import type { GamepadKey } from "../../lib/gamepadInput";
import type { ControllerVisualId } from "./shared";

export interface Hotspot {
  key: GamepadKey;
  cx: number;
  cy: number;
  r: number;
  label: string;
}

export interface StickOverlay {
  key: GamepadKey;
  which: "left" | "right";
  cx: number;
  cy: number;
  r: number;
}

export interface ControllerLayoutSpec {
  image: string;
  hotspots: Hotspot[];
  sticks: StickOverlay[];
}

/**
 * Calibrated hotspot coordinates in the unified 760x480 PNG coordinate space.
 * Hotspots are invisible at rest (preserving clean photographic hardware) and
 * glow on hover, selection, or live physical button press.
 */
export const CONTROLLER_SPECS: Record<ControllerVisualId, ControllerLayoutSpec> = {
  pro: {
    image: "/controllers/pro.png",
    sticks: [
      { key: "btn_l3", which: "left", cx: 196, cy: 150, r: 42 },
      { key: "btn_r3", which: "right", cx: 468, cy: 238, r: 42 },
    ],
    hotspots: [
      { key: "btn_l", cx: 210, cy: 36, r: 30, label: "L / L1" },
      { key: "btn_r", cx: 550, cy: 36, r: 30, label: "R / R1" },
      { key: "btn_select", cx: 298, cy: 100, r: 17, label: "Menos / Select" },
      { key: "btn_start", cx: 462, cy: 100, r: 17, label: "Más / Start" },
      { key: "dpad_up", cx: 282, cy: 204, r: 18, label: "Cruceta Arriba" },
      { key: "dpad_down", cx: 282, cy: 274, r: 18, label: "Cruceta Abajo" },
      { key: "dpad_left", cx: 247, cy: 239, r: 18, label: "Cruceta Izquierda" },
      { key: "dpad_right", cx: 317, cy: 239, r: 18, label: "Cruceta Derecha" },
      { key: "btn_x", cx: 554, cy: 104, r: 23, label: "X" },
      { key: "btn_y", cx: 504, cy: 150, r: 23, label: "Y" },
      { key: "btn_b", cx: 554, cy: 196, r: 23, label: "B" },
      { key: "btn_a", cx: 604, cy: 150, r: 23, label: "A" },
    ],
  },

  dualshock: {
    image: "/controllers/dualshock.png",
    sticks: [
      { key: "btn_l3", which: "left", cx: 278, cy: 294, r: 46 },
      { key: "btn_r3", which: "right", cx: 482, cy: 294, r: 46 },
    ],
    hotspots: [
      { key: "btn_l", cx: 168, cy: 48, r: 30, label: "L1" },
      { key: "btn_r", cx: 592, cy: 48, r: 30, label: "R1" },
      { key: "btn_select", cx: 314, cy: 180, r: 18, label: "Select" },
      { key: "btn_start", cx: 446, cy: 180, r: 18, label: "Start" },
      { key: "dpad_up", cx: 168, cy: 140, r: 20, label: "Arriba" },
      { key: "dpad_down", cx: 168, cy: 218, r: 20, label: "Abajo" },
      { key: "dpad_left", cx: 128, cy: 180, r: 20, label: "Izquierda" },
      { key: "dpad_right", cx: 208, cy: 180, r: 20, label: "Derecha" },
      { key: "btn_x", cx: 592, cy: 126, r: 24, label: "△" },
      { key: "btn_y", cx: 534, cy: 180, r: 24, label: "□" },
      { key: "btn_b", cx: 592, cy: 234, r: 24, label: "✕" },
      { key: "btn_a", cx: 650, cy: 180, r: 24, label: "○" },
    ],
  },

  snes: {
    image: "/controllers/snes.png",
    sticks: [],
    hotspots: [
      { key: "btn_l", cx: 170, cy: 84, r: 28, label: "L" },
      { key: "btn_r", cx: 590, cy: 84, r: 28, label: "R" },
      { key: "btn_select", cx: 318, cy: 264, r: 22, label: "Select" },
      { key: "btn_start", cx: 396, cy: 264, r: 22, label: "Start" },
      { key: "dpad_up", cx: 170, cy: 196, r: 22, label: "Arriba" },
      { key: "dpad_down", cx: 170, cy: 286, r: 22, label: "Abajo" },
      { key: "dpad_left", cx: 125, cy: 241, r: 22, label: "Izquierda" },
      { key: "dpad_right", cx: 215, cy: 241, r: 22, label: "Derecha" },
      { key: "btn_x", cx: 592, cy: 186, r: 28, label: "X" },
      { key: "btn_y", cx: 522, cy: 242, r: 28, label: "Y" },
      { key: "btn_b", cx: 592, cy: 298, r: 28, label: "B" },
      { key: "btn_a", cx: 662, cy: 242, r: 28, label: "A" },
    ],
  },

  nes: {
    image: "/controllers/nes.png",
    sticks: [],
    hotspots: [
      { key: "dpad_up", cx: 146, cy: 216, r: 22, label: "Arriba" },
      { key: "dpad_down", cx: 146, cy: 314, r: 22, label: "Abajo" },
      { key: "dpad_left", cx: 98, cy: 265, r: 22, label: "Izquierda" },
      { key: "dpad_right", cx: 194, cy: 265, r: 22, label: "Derecha" },
      { key: "btn_select", cx: 316, cy: 306, r: 22, label: "Select" },
      { key: "btn_start", cx: 410, cy: 306, r: 22, label: "Start" },
      { key: "btn_b", cx: 536, cy: 304, r: 32, label: "B" },
      { key: "btn_a", cx: 632, cy: 304, r: 32, label: "A" },
    ],
  },

  n64: {
    image: "/controllers/n64.png",
    sticks: [{ key: "btn_l3", which: "left", cx: 380, cy: 282, r: 36 }],
    hotspots: [
      { key: "btn_l", cx: 220, cy: 64, r: 26, label: "L" },
      { key: "btn_r", cx: 540, cy: 64, r: 26, label: "R" },
      { key: "btn_start", cx: 380, cy: 186, r: 22, label: "Start" },
      { key: "dpad_up", cx: 222, cy: 140, r: 18, label: "Arriba" },
      { key: "dpad_down", cx: 222, cy: 198, r: 18, label: "Abajo" },
      { key: "dpad_left", cx: 192, cy: 169, r: 18, label: "Izquierda" },
      { key: "dpad_right", cx: 252, cy: 169, r: 18, label: "Derecha" },
      { key: "btn_b", cx: 478, cy: 184, r: 22, label: "B" },
      { key: "btn_a", cx: 512, cy: 218, r: 22, label: "A" },
      { key: "r_stick_y_minus", cx: 552, cy: 124, r: 16, label: "C-Arriba" },
      { key: "r_stick_y_plus", cx: 552, cy: 184, r: 16, label: "C-Abajo" },
      { key: "r_stick_x_minus", cx: 522, cy: 154, r: 16, label: "C-Izquierda" },
      { key: "r_stick_x_plus", cx: 582, cy: 154, r: 16, label: "C-Derecha" },
    ],
  },

  gamecube: {
    image: "/controllers/gamecube.png",
    sticks: [
      { key: "btn_l3", which: "left", cx: 196, cy: 172, r: 44 },
      { key: "btn_r3", which: "right", cx: 478, cy: 312, r: 36 },
    ],
    hotspots: [
      { key: "btn_l2", cx: 180, cy: 48, r: 28, label: "L" },
      { key: "btn_r2", cx: 580, cy: 48, r: 28, label: "R" },
      { key: "btn_r", cx: 598, cy: 76, r: 22, label: "Z" },
      { key: "btn_start", cx: 380, cy: 176, r: 18, label: "Start" },
      { key: "dpad_up", cx: 282, cy: 284, r: 16, label: "Arriba" },
      { key: "dpad_down", cx: 282, cy: 338, r: 16, label: "Abajo" },
      { key: "dpad_left", cx: 256, cy: 312, r: 16, label: "Izquierda" },
      { key: "dpad_right", cx: 308, cy: 312, r: 16, label: "Derecha" },
      { key: "btn_a", cx: 564, cy: 176, r: 34, label: "A" },
      { key: "btn_b", cx: 496, cy: 212, r: 22, label: "B" },
      { key: "btn_y", cx: 548, cy: 108, r: 22, label: "Y" },
      { key: "btn_x", cx: 632, cy: 164, r: 22, label: "X" },
    ],
  },

  gba: {
    image: "/controllers/gba.png",
    sticks: [],
    hotspots: [
      { key: "btn_l", cx: 106, cy: 68, r: 28, label: "L" },
      { key: "btn_r", cx: 654, cy: 68, r: 28, label: "R" },
      { key: "dpad_up", cx: 112, cy: 174, r: 20, label: "Arriba" },
      { key: "dpad_down", cx: 112, cy: 244, r: 20, label: "Abajo" },
      { key: "dpad_left", cx: 78, cy: 209, r: 20, label: "Izquierda" },
      { key: "dpad_right", cx: 146, cy: 209, r: 20, label: "Derecha" },
      { key: "btn_start", cx: 164, cy: 310, r: 16, label: "Start" },
      { key: "btn_select", cx: 164, cy: 350, r: 16, label: "Select" },
      { key: "btn_b", cx: 614, cy: 214, r: 24, label: "B" },
      { key: "btn_a", cx: 680, cy: 194, r: 24, label: "A" },
    ],
  },

  psp: {
    image: "/controllers/psp.png",
    sticks: [{ key: "btn_l3", which: "left", cx: 100, cy: 320, r: 28 }],
    hotspots: [
      { key: "btn_l", cx: 108, cy: 96, r: 28, label: "L" },
      { key: "btn_r", cx: 652, cy: 96, r: 28, label: "R" },
      { key: "dpad_up", cx: 98, cy: 184, r: 20, label: "Arriba" },
      { key: "dpad_down", cx: 98, cy: 256, r: 20, label: "Abajo" },
      { key: "dpad_left", cx: 62, cy: 220, r: 20, label: "Izquierda" },
      { key: "dpad_right", cx: 134, cy: 220, r: 20, label: "Derecha" },
      { key: "btn_x", cx: 668, cy: 178, r: 22, label: "△" },
      { key: "btn_y", cx: 624, cy: 220, r: 22, label: "□" },
      { key: "btn_b", cx: 668, cy: 262, r: 22, label: "✕" },
      { key: "btn_a", cx: 712, cy: 220, r: 22, label: "○" },
      { key: "btn_select", cx: 532, cy: 374, r: 18, label: "Select" },
      { key: "btn_start", cx: 582, cy: 374, r: 18, label: "Start" },
    ],
  },

  genesis: {
    image: "/controllers/genesis.png",
    sticks: [],
    hotspots: [
      { key: "dpad_up", cx: 186, cy: 192, r: 24, label: "Arriba" },
      { key: "dpad_down", cx: 186, cy: 288, r: 24, label: "Abajo" },
      { key: "dpad_left", cx: 138, cy: 240, r: 24, label: "Izquierda" },
      { key: "dpad_right", cx: 234, cy: 240, r: 24, label: "Derecha" },
      { key: "btn_start", cx: 380, cy: 232, r: 24, label: "Start" },
      { key: "btn_l", cx: 486, cy: 218, r: 24, label: "X" },
      { key: "btn_x", cx: 550, cy: 188, r: 24, label: "Y" },
      { key: "btn_r", cx: 616, cy: 168, r: 24, label: "Z" },
      { key: "btn_y", cx: 506, cy: 298, r: 28, label: "A" },
      { key: "btn_b", cx: 576, cy: 260, r: 28, label: "B" },
      { key: "btn_a", cx: 652, cy: 240, r: 28, label: "C" },
    ],
  },

  dreamcast: {
    image: "/controllers/dreamcast.png",
    sticks: [{ key: "btn_l3", which: "left", cx: 208, cy: 164, r: 36 }],
    hotspots: [
      { key: "dpad_up", cx: 238, cy: 240, r: 16, label: "Arriba" },
      { key: "dpad_down", cx: 238, cy: 288, r: 16, label: "Abajo" },
      { key: "dpad_left", cx: 214, cy: 264, r: 16, label: "Izquierda" },
      { key: "dpad_right", cx: 262, cy: 264, r: 16, label: "Derecha" },
      { key: "btn_start", cx: 380, cy: 344, r: 22, label: "Start" },
      { key: "btn_x", cx: 534, cy: 162, r: 20, label: "Y" },
      { key: "btn_y", cx: 494, cy: 202, r: 20, label: "X" },
      { key: "btn_b", cx: 534, cy: 240, r: 20, label: "A" },
      { key: "btn_a", cx: 574, cy: 202, r: 20, label: "B" },
    ],
  },

  arcade: {
    image: "/controllers/arcade.png",
    sticks: [{ key: "btn_l3", which: "left", cx: 210, cy: 242, r: 44 }],
    hotspots: [
      { key: "btn_select", cx: 612, cy: 102, r: 22, label: "Coin / Select" },
      { key: "btn_start", cx: 676, cy: 102, r: 22, label: "Start" },
      { key: "btn_y", cx: 400, cy: 218, r: 28, label: "LP / Y" },
      { key: "btn_x", cx: 470, cy: 188, r: 28, label: "MP / X" },
      { key: "btn_r", cx: 548, cy: 188, r: 28, label: "HP / R" },
      { key: "btn_l", cx: 624, cy: 206, r: 28, label: "L1" },
      { key: "btn_b", cx: 390, cy: 298, r: 28, label: "LK / B" },
      { key: "btn_a", cx: 460, cy: 270, r: 28, label: "MK / A" },
      { key: "btn_r2", cx: 536, cy: 270, r: 28, label: "HK / R2" },
      { key: "btn_l2", cx: 612, cy: 288, r: 28, label: "L2" },
    ],
  },
};
