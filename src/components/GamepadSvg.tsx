import React from "react";
import type { GamepadKey } from "../lib/gamepadInput";
import {
  clampAxis,
  interactiveBindProps,
  resolveControllerVisual,
  type ControllerVisualId,
  type ControllerVisualProps,
} from "./controllers/shared";
import { CONTROLLER_SPECS } from "./controllers/hotspots";

export type { GamepadKey, ControllerVisualId };
export { resolveControllerVisual };

interface Props extends ControllerVisualProps {
  analogDpadMode?: string;
  consoleScope?: string | null;
  profileName?: string | null;
  visualId?: ControllerVisualId;
}

export const GamepadSvg: React.FC<Props> = ({
  highlightedKey,
  livePressedKeys,
  onSelectKey,
  leftStick = { x: 0, y: 0 },
  rightStick = { x: 0, y: 0 },
  l2Value = 0,
  r2Value = 0,
  deadzonePct = 15,
  showRadars = true,
  consoleScope,
  profileName,
  visualId,
}) => {
  const activeId = visualId ?? resolveControllerVisual(consoleScope, profileName);
  const spec = CONTROLLER_SPECS[activeId] || CONTROLLER_SPECS.pro;

  const isActive = (key: GamepadKey) =>
    highlightedKey === key || Boolean(livePressedKeys?.has(key));

  const lx = clampAxis(leftStick.x);
  const ly = clampAxis(leftStick.y);
  const rx = clampAxis(rightStick.x);
  const ry = clampAxis(rightStick.y);

  const leftActive =
    isActive("btn_l3") || Math.hypot(lx, ly) > deadzonePct / 100;
  const rightActive =
    isActive("btn_r3") || Math.hypot(rx, ry) > deadzonePct / 100;
  const l2Active = isActive("btn_l2") || l2Value > 0.15;
  const r2Active = isActive("btn_r2") || r2Value > 0.15;

  const radarR = 44;
  const dzR = (Math.min(50, Math.max(5, deadzonePct)) / 100) * radarR;

  return (
    <div className="gamepad-visual-container pro-visual-container" data-controller-visual={activeId}>
      <div key={activeId} className="gp-visual-swap-anim">
        <svg
          className="gamepad-svg pro-controller-svg"
          viewBox={showRadars ? "0 0 760 610" : "0 0 760 480"}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="group"
          aria-label="Diagrama interactivo del mando"
        >
          <defs>
            <filter id="gpHotspotGlow" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="7" result="blur" />
              <feComposite in="SourceGraphic" in2="blur" operator="over" />
            </filter>
          </defs>

          {/* High-fidelity transparent orthographic controller PNG */}
          <image
            href={spec.image}
            x="0"
            y="0"
            width="760"
            height="480"
            preserveAspectRatio="xMidYMid meet"
            className="gp-hardware-png"
          />

          {/* Interactive Stick Overlays (live moving dot on stick dome) */}
          {spec.sticks.map((s) => {
            const sx = s.which === "left" ? lx : rx;
            const sy = s.which === "left" ? ly : ry;
            const active = s.which === "left" ? leftActive : rightActive;
            const moveRange = s.r * 0.42;
            return (
              <g
                key={s.key}
                className={`gp-hotspot ${active ? "is-active" : ""}`}
                {...interactiveBindProps(s.key, s.which === "left" ? "Stick Izquierdo" : "Stick Derecho", onSelectKey)}
              >
                <circle
                  cx={s.cx}
                  cy={s.cy}
                  r={s.r}
                  fill={active ? "color-mix(in srgb, var(--accent, #f59e0b) 20%, transparent)" : "transparent"}
                  stroke={active ? "var(--accent, #f59e0b)" : "transparent"}
                  strokeWidth="3"
                  filter={active ? "url(#gpHotspotGlow)" : undefined}
                />
                {active && (
                  <circle
                    cx={s.cx + sx * moveRange}
                    cy={s.cy + sy * moveRange}
                    r="8"
                    fill="var(--accent, #f59e0b)"
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                )}
              </g>
            );
          })}

          {/* Precision Button / D-Pad / Shoulder Interactive Hotspots */}
          {spec.hotspots.map((h) => {
            const active =
              isActive(h.key) ||
              (h.key === "btn_l2" && l2Active) ||
              (h.key === "btn_r2" && r2Active);
            return (
              <g
                key={h.key}
                className={`gp-hotspot ${active ? "is-active" : ""}`}
                {...interactiveBindProps(h.key, h.label, onSelectKey)}
              >
                <circle
                  cx={h.cx}
                  cy={h.cy}
                  r={h.r}
                  fill={active ? "color-mix(in srgb, var(--accent, #f59e0b) 34%, transparent)" : "transparent"}
                  stroke={active ? "var(--accent, #f59e0b)" : "transparent"}
                  strokeWidth="3.2"
                  filter={active ? "url(#gpHotspotGlow)" : undefined}
                />
              </g>
            );
          })}

          {/* Dual Live Stick Radars directly beneath the controller */}
          {showRadars && (
            <g id="dual-stick-radars">
              {[
                { cx: 312, x: lx, yv: ly, active: leftActive, tag: "L" },
                { cx: 448, x: rx, yv: ry, active: rightActive, tag: "R" },
              ].map((r) => (
                <g key={r.tag} transform={`translate(${r.cx}, 538)`}>
                  <circle
                    cx="0"
                    cy="0"
                    r={radarR}
                    fill="rgba(10, 12, 20, 0.55)"
                    stroke="rgba(148, 163, 184, 0.45)"
                    strokeWidth="1.6"
                    strokeDasharray="3.5 3.5"
                  />
                  <circle
                    cx="0"
                    cy="0"
                    r={dzR}
                    fill="rgba(16, 185, 129, 0.09)"
                    stroke="rgba(16, 185, 129, 0.48)"
                    strokeWidth="1.2"
                  />
                  <line x1={-radarR} y1="0" x2={radarR} y2="0" stroke="rgba(255,255,255,0.08)" strokeWidth="1.2" />
                  <line x1="0" y1={-radarR} x2="0" y2={radarR} stroke="rgba(255,255,255,0.08)" strokeWidth="1.2" />
                  <line
                    x1="0"
                    y1="0"
                    x2={r.x * radarR}
                    y2={r.yv * radarR}
                    stroke="var(--accent, #10b981)"
                    strokeWidth="2.2"
                    opacity="0.75"
                  />
                  <circle
                    cx={r.x * radarR}
                    cy={r.yv * radarR}
                    r="5.8"
                    fill={r.active ? "var(--accent, #f59e0b)" : "#34d399"}
                  />
                  <text
                    x="0"
                    y="62"
                    fill="#94a3b8"
                    fontSize="13.5"
                    fontWeight="700"
                    fontFamily="var(--font-ui, Inter, sans-serif)"
                    textAnchor="middle"
                  >
                    {r.tag} ({r.x.toFixed(1)}, {r.yv.toFixed(1)})
                  </text>
                </g>
              ))}
            </g>
          )}
        </svg>
      </div>
    </div>
  );
};

export default GamepadSvg;
