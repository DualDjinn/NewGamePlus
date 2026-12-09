import React from "react";
import type { ControllerMapping } from "../../types";
import type { GamepadKey } from "../../lib/gamepadInput";

export type ControllerVisualId =
  | "pro"
  | "dualshock"
  | "snes"
  | "nes"
  | "n64"
  | "gamecube"
  | "gba"
  | "psp"
  | "genesis"
  | "dreamcast"
  | "arcade";

export const CONTROLLER_VISUAL_LABELS: Record<ControllerVisualId, string> = {
  pro: "Mando Pro / Estándar",
  dualshock: "PlayStation DualShock",
  snes: "Super Nintendo (SNES)",
  nes: "Nintendo NES",
  n64: "Nintendo 64",
  gamecube: "Nintendo GameCube",
  gba: "Game Boy Advance",
  psp: "PlayStation Portable (PSP)",
  genesis: "Sega Genesis / Mega Drive",
  dreamcast: "Sega Dreamcast",
  arcade: "Arcade Fightstick",
};

export interface ControllerVisualProps {
  mapping: ControllerMapping;
  highlightedKey: GamepadKey | string | null;
  livePressedKeys?: Set<GamepadKey>;
  onSelectKey?: (key: GamepadKey) => void;
  leftStick?: { x: number; y: number };
  rightStick?: { x: number; y: number };
  l2Value?: number;
  r2Value?: number;
  deadzonePct?: number;
  showRadars?: boolean;
  controllerStyle?: "xbox" | "playstation" | "nintendo" | "generic";
}

export function clampAxis(v: number | undefined): number {
  return Math.max(-1, Math.min(1, Number.isFinite(v) ? (v as number) : 0));
}

export function resolveControllerVisual(
  consoleScope?: string | null,
  profileName?: string | null
): ControllerVisualId {
  const scope = (consoleScope || "").trim().toUpperCase();

  if (scope && scope !== "__GLOBAL__" && scope !== "RETRO" && scope !== "RETROARCH") {
    if (scope === "PS1" || scope === "PS2" || scope === "PS3" || scope === "PS4" || scope === "PSX" || scope === "PLAYSTATION") {
      return "dualshock";
    }
    if (scope === "SNES" || scope === "SFC" || scope === "SUPER NINTENDO") return "snes";
    if (scope === "NES") return "nes";
    if (scope === "N64" || scope === "NINTENDO 64") return "n64";
    if (scope === "GAMECUBE" || scope === "GC" || scope === "NGC") return "gamecube";
    if (scope === "GBA" || scope === "GB" || scope === "GBC" || scope === "GAME BOY" || scope === "GAME BOY ADVANCE" || scope === "GAME BOY COLOR") {
      return "gba";
    }
    if (scope === "PSP") return "psp";
    if (scope === "GENESIS" || scope === "MEGA_DRIVE" || scope === "MEGADRIVE" || scope === "SEGA GENESIS" || scope === "32X" || scope === "SMS") {
      return "genesis";
    }
    if (scope === "DREAMCAST" || scope === "DC") return "dreamcast";
    if (scope === "ARCADE" || scope === "MAME" || scope === "FBNEO" || scope === "NEOGEO") {
      return "arcade";
    }
    // Switch, Wii, 3DS, NDS, Xbox, PC, unknown consoles -> modern white Pro Controller fallback
    return "pro";
  }

  const prof = (profileName || "").toLowerCase();
  if (prof.includes("nintendo") || prof.includes("snes")) return "snes";
  if (prof.includes("playstation") || prof.includes("dualshock") || prof.includes("ps")) return "dualshock";
  if (prof.includes("arcade") || prof.includes("lucha")) return "arcade";

  return "pro";
}

export function interactiveBindProps(
  key: GamepadKey,
  label: string,
  onSelectKey?: (key: GamepadKey) => void
) {
  return {
    role: "button" as const,
    tabIndex: 0,
    "aria-label": `Reasignar ${label}`,
    onClick: () => onSelectKey?.(key),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onSelectKey?.(key);
      }
    },
  };
}

export const DualStickRadars: React.FC<{
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  deadzonePct: number;
  leftActive: boolean;
  rightActive: boolean;
  y?: number;
}> = ({ lx, ly, rx, ry, deadzonePct, leftActive, rightActive, y = 336 }) => {
  const r = 31;
  const dzR = (Math.min(50, Math.max(5, deadzonePct)) / 100) * r;
  return (
    <g id="dual-stick-radars">
      {[
        { cx: 214, x: lx, yv: ly, active: leftActive, tag: "L" },
        { cx: 306, x: rx, yv: ry, active: rightActive, tag: "R" },
      ].map((s) => (
        <g key={s.tag} transform={`translate(${s.cx}, ${y})`}>
          <circle
            cx="0"
            cy="0"
            r={r}
            fill="rgba(10, 12, 20, 0.55)"
            stroke="rgba(148, 163, 184, 0.45)"
            strokeWidth="1.2"
            strokeDasharray="2.5 2.5"
          />
          <circle
            cx="0"
            cy="0"
            r={dzR}
            fill="rgba(16, 185, 129, 0.08)"
            stroke="rgba(16, 185, 129, 0.45)"
            strokeWidth="1"
          />
          <line x1={-r} y1="0" x2={r} y2="0" stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
          <line x1="0" y1={-r} x2="0" y2={r} stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
          <line
            x1="0"
            y1="0"
            x2={s.x * r}
            y2={s.yv * r}
            stroke="var(--accent, #10b981)"
            strokeWidth="1.6"
            opacity="0.7"
          />
          <circle
            cx={s.x * r}
            cy={s.yv * r}
            r="4.2"
            fill={s.active ? "var(--accent, #f59e0b)" : "#34d399"}
          />
          <text
            x="0"
            y="45"
            fill="#94a3b8"
            fontSize="9.5"
            fontWeight="700"
            fontFamily="var(--font-ui, Inter, sans-serif)"
            textAnchor="middle"
          >
            {s.tag} ({s.x.toFixed(1)}, {s.yv.toFixed(1)})
          </text>
        </g>
      ))}
    </g>
  );
};
