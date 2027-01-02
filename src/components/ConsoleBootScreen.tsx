import React, { useEffect, useRef, useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  COMPANY_INTRO_MAP,
  type CompanyIntroKey,
  type ConsoleIntroVideoFit,
  playCompanyBootSound,
} from "../lib/consoleIntros";
import { applyCinemaPostFx, measureTrackedWordCached } from "../lib/cinemaPostFx";
import "./ConsoleBootScreen.css";

export const CONSOLE_BOOT_EXIT_MS = 320;

export interface ConsoleBootScreenProps {
  company: CompanyIntroKey;
  videoSrc?: string | null;
  videoFit?: ConsoleIntroVideoFit;
  soundEnabled?: boolean;
  volume?: number;
  /** When true (game launch), fades content to pure black and keeps black backdrop until parent unmounts */
  holdBlackOnFinish?: boolean;
  onFinish: () => void;
}

const FONT =
  "'Space Grotesk Variable', 'Space Grotesk', system-ui, -apple-system, 'Segoe UI', sans-serif";

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const easeOutQuart = (t: number) => 1 - Math.pow(1 - t, 4);
const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOutBack = (t: number, s = 1.45) =>
  1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);
const easeSpring = (t: number) =>
  t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.exp(-7.2 * t) * Math.cos(10.5 * t);

type RGB = [number, number, number];

interface Tower {
  x: number;
  z: number;
  y: number;
  w: number;
  h: number;
}
interface Ribbon {
  norm: number;
  baseW: number;
  zSpeed: number;
  delay: number;
  tone: number;
  alpha: number;
}
interface Star {
  x: number;
  y: number;
  z: number;
}
interface Particle {
  x: number;
  y: number;
  a: number;
  dist: number;
  vx: number;
  vy: number;
  r: number;
  ph: number;
  colorIdx: number;
}
interface PcbTrace {
  x1: number;
  y1: number;
  mx: number;
  my: number;
  x2: number;
  y2: number;
  delay: number;
  speed: number;
}
interface CompanyScene {
  towers: Tower[];
  ribbons: Ribbon[];
  stars: Star[];
  particles: Particle[];
  traces: PcbTrace[];
}

function createCompanyScene(): CompanyScene {
  const towers: Tower[] = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2 + (Math.random() - 0.5) * 0.16;
    const d = 2.6 + (i % 3) * 1.05 + Math.random() * 0.5;
    return {
      x: Math.cos(a) * d,
      z: Math.sin(a) * d,
      y: -0.25 + (Math.random() - 0.5) * 0.85,
      w: 0.18 + Math.random() * 0.1,
      h: 1.25 + Math.random() * 1.5,
    };
  });

  const rCount = 56;
  const ribbons: Ribbon[] = Array.from({ length: rCount }, (_, i) => {
    const norm = (i / (rCount - 1)) * 2 - 1;
    const absN = Math.abs(norm);
    return {
      norm,
      baseW: 1.2 + Math.pow(absN, 1.3) * 6.5 + Math.random() * 2,
      zSpeed: 0.8 + absN * 0.9 + Math.random() * 0.4,
      delay: absN * 0.12 + Math.random() * 0.03,
      tone: Math.random(),
      alpha: 0.3 + (1 - absN * 0.3) * 0.7,
    };
  });

  const stars: Star[] = Array.from({ length: 110 }, () => ({
    x: (Math.random() - 0.5) * 2.4,
    y: (Math.random() - 0.5) * 1.8,
    z: 0.15 + Math.random() * 1.85,
  }));

  const particles: Particle[] = Array.from({ length: 68 }, (_, i) => {
    const a = (i / 68) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
    return {
      x: (Math.random() - 0.5) * 1.25,
      y: (Math.random() - 0.5) * 1.1,
      a,
      dist: 0.25 + Math.random() * 0.95,
      vx: (Math.random() - 0.5) * 0.08,
      vy: -0.05 - Math.random() * 0.15,
      r: 1 + Math.random() * 2.4,
      ph: Math.random() * Math.PI * 2,
      colorIdx: i % 4,
    };
  });

  const traces: PcbTrace[] = Array.from({ length: 28 }, (_, i) => {
    const q = i % 4;
    const sx = q === 0 || q === 3 ? 1 : -1;
    const sy = q < 2 ? -1 : 1;
    const ring = 0.12 + ((i >> 2) / 7) * 0.42;
    const x1 = sx * (0.04 + Math.random() * 0.08);
    const y1 = sy * (0.04 + Math.random() * 0.08);
    const horizFirst = i % 2 === 0;
    const x2 = sx * (ring + 0.16 + Math.random() * 0.26);
    const y2 = sy * (ring + 0.12 + Math.random() * 0.28);
    const mx = horizFirst ? x2 * 0.65 : x1;
    const my = horizFirst ? y1 : y2 * 0.65;
    return { x1, y1, mx, my, x2, y2, delay: (i % 7) * 0.03, speed: 0.8 + Math.random() * 0.7 };
  });

  return { towers, ribbons, stars, particles, traces };
}

function project3D(x: number, y: number, z: number, fov: number, cx: number, cy: number) {
  const depth = Math.max(0.25, z);
  const s = fov / depth;
  return { x: cx + x * s, y: cy + y * s, s, z: depth };
}

function drawShadedBox3D(
  ctx: CanvasRenderingContext2D,
  center: [number, number, number],
  half: [number, number, number],
  rotX: number,
  rotY: number,
  camZ: number,
  fov: number,
  cx: number,
  cy: number,
  rgb: RGB,
  alpha: number,
  energyBoost = 0,
  faceColors?: RGB[]
) {
  if (alpha <= 0.01) return;
  const [hx, hy, hz] = half;
  const lv: Array<[number, number, number]> = [
    [-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz],
    [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz],
  ];
  const cY = Math.cos(rotY);
  const sY = Math.sin(rotY);
  const cX = Math.cos(rotX);
  const sX = Math.sin(rotX);

  const world = lv.map(([vx, vy, vz]) => {
    const x1 = vx * cY - vz * sY;
    const z1 = vx * sY + vz * cY;
    const y2 = vy * cX - z1 * sX;
    const z2 = vy * sX + z1 * cX;
    return [x1 + center[0], y2 + center[1], z2 + center[2] + camZ] as [number, number, number];
  });

  const faces: Array<{ idx: [number, number, number, number]; n: [number, number, number]; fIdx: number }> = [
    { idx: [0, 1, 2, 3], n: [0, 0, -1], fIdx: 0 },
    { idx: [5, 4, 7, 6], n: [0, 0, 1], fIdx: 1 },
    { idx: [4, 0, 3, 7], n: [-1, 0, 0], fIdx: 2 },
    { idx: [1, 5, 6, 2], n: [1, 0, 0], fIdx: 3 },
    { idx: [4, 5, 1, 0], n: [0, -1, 0], fIdx: 4 },
    { idx: [3, 2, 6, 7], n: [0, 1, 0], fIdx: 5 },
  ];

  const sorted = faces
    .map((f) => {
      const [nx, ny, nz] = f.n;
      const nx1 = nx * cY - nz * sY;
      const nz1 = nx * sY + nz * cY;
      const ny2 = ny * cX - nz1 * sX;
      const nz2 = ny * sX + nz1 * cX;
      const avgZ =
        (world[f.idx[0]][2] + world[f.idx[1]][2] + world[f.idx[2]][2] + world[f.idx[3]][2]) / 4;
      const light = clamp(nx1 * -0.45 + ny2 * -0.72 + nz2 * -0.52, 0, 1);
      return { idx: f.idx, avgZ, light, fIdx: f.fIdx };
    })
    .sort((a, b) => b.avgZ - a.avgZ);

  for (const f of sorted) {
    if (f.avgZ < 0.35) continue;
    const pts = f.idx.map((i) => project3D(world[i][0], world[i][1], world[i][2], fov, cx, cy));
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.lineTo(pts[3].x, pts[3].y);
    ctx.closePath();

    const baseRgb = faceColors ? faceColors[f.fIdx % faceColors.length] : rgb;
    const sp = clamp(Math.pow(f.light, 2) + energyBoost * 0.75, 0, 1);
    const r = Math.round(lerp(baseRgb[0] * 0.5, 255, sp * 0.68));
    const g = Math.round(lerp(baseRgb[1] * 0.5, 255, sp * 0.68));
    const b = Math.round(lerp(baseRgb[2] * 0.5, 255, sp * 0.68));
    ctx.fillStyle = `rgba(${r},${g},${b},${clamp(alpha * (faceColors ? 0.88 : 0.28 + f.light * 0.54 + energyBoost * 0.25))})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(255,255,255,${clamp(alpha * (0.24 + sp * 0.68))})`;
    ctx.lineWidth = 0.95;
    ctx.stroke();
  }
}

function drawStarGlint(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  alpha: number,
  color: string,
  angle: number,
  lightBg = false
) {
  if (alpha <= 0.01 || radius <= 0.5) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  if (!lightBg) ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = clamp(alpha);

  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 0.72);
  if (lightBg) {
    g.addColorStop(0, color);
    g.addColorStop(0.35, "rgba(251,191,36,0.55)");
    g.addColorStop(1, "rgba(230,0,18,0)");
  } else {
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.35, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.72, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = lightBg ? color : "#ffffff";
  for (let i = 0; i < 2; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2);
    ctx.beginPath();
    ctx.moveTo(-radius, 0);
    ctx.quadraticCurveTo(0, -radius * 0.08, radius, 0);
    ctx.quadraticCurveTo(0, radius * 0.08, -radius, 0);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawLightningArc(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  jag: number,
  seed: number,
  color: string,
  alpha: number
) {
  if (alpha <= 0.01) return;
  const steps = 7;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.lineWidth = 2;
  ctx.globalAlpha = clamp(alpha);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const n = Math.sin(seed * 47.3 + i * 19.7) * Math.cos(seed * 23.1 + i * 11.3);
    const dx = -(y2 - y1);
    const dy = x2 - x1;
    const len = Math.hypot(dx, dy) || 1;
    const px = lerp(x1, x2, t) + (dx / len) * n * jag;
    const py = lerp(y1, y2, t) + (dy / len) * n * jag;
    ctx.lineTo(px, py);
  }
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

/**
 * Dual-pass neon crystal rendering for PlayStation's iconic geometric symbols (△ ○ × □).
 */
function drawPlayStationSymbol(
  ctx: CanvasRenderingContext2D,
  type: number,
  x: number,
  y: number,
  size: number,
  color: string,
  alpha: number,
  rot = 0,
  lineWidth = 2.6
) {
  if (alpha <= 0.01 || size <= 0.5) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const tracePath = () => {
    ctx.beginPath();
    if (type === 0) {
      ctx.moveTo(0, -size);
      ctx.lineTo(size * 0.92, size * 0.78);
      ctx.lineTo(-size * 0.92, size * 0.78);
      ctx.closePath();
    } else if (type === 1) {
      ctx.arc(0, 0, size * 0.88, 0, Math.PI * 2);
    } else if (type === 2) {
      const s = size * 0.76;
      ctx.moveTo(-s, -s);
      ctx.lineTo(s, s);
      ctx.moveTo(s, -s);
      ctx.lineTo(-s, s);
    } else {
      const s = size * 0.78;
      ctx.rect(-s, -s, s * 2, s * 2);
    }
  };

  // Pass 1: Vivid outer neon halo
  ctx.globalAlpha = clamp(alpha);
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  ctx.lineWidth = lineWidth * 1.15;
  tracePath();
  ctx.stroke();

  // Pass 2: Fine white-hot crystal tube core
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = clamp(alpha * 0.82);
  ctx.strokeStyle = "#ffffff";
  ctx.shadowBlur = 4;
  ctx.lineWidth = Math.max(1, lineWidth * 0.38);
  tracePath();
  ctx.stroke();

  ctx.restore();
}

function drawXboxSphere(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  slashProg: number,
  charge: number,
  alpha: number
) {
  if (alpha <= 0.01 || radius <= 1) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = clamp(alpha);

  const aura = ctx.createRadialGradient(0, 0, radius * 0.4, 0, 0, radius * 1.9);
  aura.addColorStop(0, `rgba(134,239,172,${0.32 + charge * 0.45})`);
  aura.addColorStop(0.5, `rgba(22,163,74,${0.26 + charge * 0.35})`);
  aura.addColorStop(1, "rgba(0,0,0,0)");
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const sphereGrad = ctx.createRadialGradient(
    -radius * 0.32,
    -radius * 0.34,
    radius * 0.08,
    0,
    0,
    radius
  );
  sphereGrad.addColorStop(0, "#4b5563");
  sphereGrad.addColorStop(0.28, "#1f2937");
  sphereGrad.addColorStop(0.7, "#0b140e");
  sphereGrad.addColorStop(1, "#030a05");
  ctx.fillStyle = sphereGrad;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.985, 0, Math.PI * 2);
  ctx.clip();

  const dome = ctx.createRadialGradient(0, -radius * 0.65, 2, 0, -radius * 0.4, radius * 0.9);
  dome.addColorStop(0, "rgba(255,255,255,0.28)");
  dome.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = dome;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  if (slashProg > 0.01) {
    const s = easeOutExpo(clamp(slashProg));
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";

    const drawSlash = (flipX: number) => {
      ctx.strokeStyle = "rgba(34,197,94,0.85)";
      ctx.shadowColor = "#22c55e";
      ctx.shadowBlur = 22;
      ctx.lineWidth = radius * 0.28 * s;
      ctx.beginPath();
      ctx.moveTo(flipX * -radius * 0.86, -radius * 0.82);
      ctx.quadraticCurveTo(flipX * radius * 0.02, -radius * 0.06, flipX * radius * 0.84, radius * 0.84);
      ctx.stroke();

      ctx.strokeStyle = "rgba(236,253,245,0.95)";
      ctx.shadowBlur = 8;
      ctx.lineWidth = radius * 0.11 * s;
      ctx.beginPath();
      ctx.moveTo(flipX * -radius * 0.82, -radius * 0.78);
      ctx.quadraticCurveTo(flipX * radius * 0.02, -radius * 0.06, flipX * radius * 0.8, radius * 0.8);
      ctx.stroke();
    };

    drawSlash(1);
    drawSlash(-1);
  }
  ctx.restore();

  ctx.strokeStyle = `rgba(134,239,172,${0.32 + slashProg * 0.35})`;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

interface PureBrandOpts {
  topColor?: string;
  midColor?: string;
  botColor?: string;
  chromeSplit?: boolean;
  glow?: string | null;
  spacingStart?: number;
  spacingEnd?: number;
  weight?: number;
  sweepStart?: number;
  sweepDur?: number;
  darkBg?: boolean;
  rgbSplitPx?: number;
}

/**
 * Staggered sculpted wordmark with cached glyph metrics and strictly glyph-clipped shimmer.
 */
function drawPureBrand(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  size: number,
  p: number,
  startP: number,
  opts: PureBrandOpts = {}
): { totalW: number } {
  const {
    topColor = "#ffffff",
    midColor = "#e2e8f0",
    botColor = "#94a3b8",
    chromeSplit = false,
    glow = "#3b82f6",
    spacingStart = 0.22,
    spacingEnd = 0.11,
    weight = 900,
    sweepStart = 0.72,
    sweepDur = 0.22,
    darkBg = true,
    rgbSplitPx = 0,
  } = opts;
  if (p < startP) return { totalW: 0 };

  const trackT = easeOutExpo(clamp((p - startP) / 0.34));
  const sp = size * lerp(spacingStart, spacingEnd, trackT);
  const font = `${weight} ${Math.round(size)}px ${FONT}`;
  const measured = measureTrackedWordCached(ctx, text, font);
  const totalW = measured.rawWidth + sp * (measured.glyphs.length - 1);
  const centerIdx = (measured.glyphs.length - 1) / 2;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = font;

  const items: Array<{ ch: string; x: number; idx: number }> = [];
  let x = -totalW / 2;
  for (const g of measured.glyphs) {
    items.push({ ch: g.ch, x: x + g.w / 2, idx: g.idx });
    x += g.w + sp;
  }

  // Reusable vertical metallic gradient for all glyphs
  const lg = ctx.createLinearGradient(0, -size * 0.5, 0, size * 0.5);
  if (chromeSplit) {
    lg.addColorStop(0.0, topColor);
    lg.addColorStop(0.46, midColor);
    lg.addColorStop(0.51, botColor);
    lg.addColorStop(0.56, midColor);
    lg.addColorStop(1.0, topColor);
  } else {
    lg.addColorStop(0, topColor);
    lg.addColorStop(0.55, midColor);
    lg.addColorStop(1, botColor);
  }

  for (const item of items) {
    const dist = Math.abs(item.idx - centerIdx);
    const lt = clamp((p - (startP + dist * 0.022)) / 0.24);
    if (lt <= 0) continue;
    const e = easeOutExpo(lt);
    const sc = lerp(0.82, 1, e);
    const alpha = easeOutQuart(lt);

    ctx.save();
    ctx.translate(item.x, lerp(16, 0, e));
    ctx.scale(sc, sc);
    ctx.globalAlpha = alpha;

    // Optional kinetic RGB chromatic aberration fringe (used on SEGA Sonic Boom impact)
    if (rgbSplitPx > 0.15) {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = alpha * 0.55;
      ctx.fillStyle = "#f43f5e";
      ctx.fillText(item.ch, -rgbSplitPx, 0);
      ctx.fillStyle = "#00f0ff";
      ctx.fillText(item.ch, rgbSplitPx, 0);
      ctx.restore();
    }

    if (glow) {
      ctx.shadowColor = glow;
      ctx.shadowBlur = darkBg ? 28 : 10;
    }
    ctx.fillStyle = lg;
    ctx.fillText(item.ch, 0, 0);

    if (darkBg) {
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 0.8;
      ctx.strokeText(item.ch, 0, 0);
    }
    ctx.restore();
  }

  // Strictly glyph-clipped diagonal specular sweep
  if (p > sweepStart && p < sweepStart + sweepDur) {
    const sw = clamp((p - sweepStart) / sweepDur);
    const sx = lerp(-totalW * 0.62, totalW * 0.62, easeInOutCubic(sw));
    const peak = Math.sin(sw * Math.PI) * (darkBg ? 0.54 : 0.44);
    ctx.save();
    if (darkBg) ctx.globalCompositeOperation = "lighter";
    ctx.shadowBlur = 0;
    for (const item of items) {
      const dist = Math.abs(item.idx - centerIdx);
      const lt = clamp((p - (startP + dist * 0.022)) / 0.24);
      if (lt <= 0) continue;
      const e = easeOutExpo(lt);
      const sc = lerp(0.82, 1, e);
      const localSx = (sx - item.x) / sc;
      ctx.save();
      ctx.translate(item.x, lerp(16, 0, e));
      ctx.scale(sc, sc);
      ctx.globalAlpha = easeOutQuart(lt);
      const sg = ctx.createLinearGradient(
        localSx - size * 0.55,
        -size * 0.5,
        localSx + size * 0.55,
        size * 0.5
      );
      sg.addColorStop(0, "rgba(255,255,255,0)");
      sg.addColorStop(0.5, `rgba(255,255,255,${peak})`);
      sg.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = sg;
      ctx.fillText(item.ch, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  ctx.restore();
  return { totalW };
}

function renderCompanyFrame(
  ctx: CanvasRenderingContext2D,
  company: CompanyIntroKey,
  width: number,
  height: number,
  p: number,
  scene: CompanyScene,
  idleSec = 0,
  frameTick = 0
) {
  const cx = width / 2;
  const cy = height / 2;
  const fs = clamp(width * 0.066, 36, 98);
  const fov = Math.min(width, height) * 1.12;
  const tFlow = p + idleSec * 0.25;

  // =========================================================================
  // 1. PLAYSTATION — Cathedral of Light, Dual-Pass Sacred Symbols & XMB Aurora
  // =========================================================================
  if (company === "playstation") {
    ctx.fillStyle = "#030612";
    ctx.fillRect(0, 0, width, height);

    const burst = Math.exp(-Math.pow((p - 0.32) * 7.5, 2));
    const shake = burst * 3.6;
    ctx.save();
    ctx.translate(Math.sin(p * 440) * shake, Math.cos(p * 390) * shake * 0.6);

    const env = smoothstep(0, 0.25, p) * (0.82 + burst * 0.65);
    const bg = ctx.createRadialGradient(
      cx - Math.cos(tFlow * 2.2) * width * 0.1,
      cy - Math.sin(tFlow * 1.8) * height * 0.08,
      12,
      cx,
      cy,
      width * 0.68
    );
    bg.addColorStop(0, `rgba(37,99,235,${0.36 * env})`);
    bg.addColorStop(0.45, `rgba(14,165,233,${0.12 * env})`);
    bg.addColorStop(1, "rgba(3,6,18,0)");
    ctx.fillStyle = bg;
    ctx.fillRect(-16, -16, width + 32, height + 32);

    const camOrb = lerp(-0.48, 0.72, easeInOutCubic(p)) + idleSec * 0.12;
    const camZ = lerp(6.8, 4.1, easeOutQuart(clamp(p / 0.74)));
    const catA = smoothstep(0, 0.18, p) * (1 - smoothstep(0.68, 0.98, p) * 0.55);
    const sorted = scene.towers
      .map((t) => ({
        ...t,
        rx: t.x * Math.cos(camOrb) - t.z * Math.sin(camOrb),
        rz: t.x * Math.sin(camOrb) + t.z * Math.cos(camOrb),
      }))
      .sort((a, b) => b.rz - a.rz);

    for (const t of sorted) {
      const zW = t.rz + camZ;
      if (zW < 1.1) continue;
      const a = clamp(1 - (zW - 1.4) / 8.8) * (0.5 + burst * 0.3) * catA;
      const refl = project3D(t.rx, t.y + t.h * 0.56, zW, fov, cx, cy);
      const rH = Math.max(4, t.h * refl.s * 0.38);
      const rg = ctx.createLinearGradient(refl.x, refl.y, refl.x, refl.y + rH);
      rg.addColorStop(0, `rgba(59,130,246,${a * 0.14})`);
      rg.addColorStop(1, "rgba(59,130,246,0)");
      ctx.fillStyle = rg;
      ctx.fillRect(refl.x - t.w * refl.s * 0.5, refl.y, t.w * refl.s, rH);
      drawShadedBox3D(
        ctx,
        [t.rx, t.y, t.rz],
        [t.w * 0.5, t.h * 0.5, t.w * 0.5],
        0.12,
        camOrb * 0.62,
        camZ,
        fov,
        cx,
        cy,
        [59, 130, 246],
        a,
        burst * 0.55
      );
    }

    if (p > 0.28) {
      const auA = smoothstep(0.28, 0.48, p) * (1 - smoothstep(0.8, 1.0, p) * 0.35);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (let w = 0; w < 4; w++) {
        ctx.beginPath();
        for (let x = -16; x <= width + 16; x += 18) {
          const nx = x / width;
          const y =
            cy +
            Math.sin(nx * 4.4 + tFlow * 3.8 + w * 0.65) * (height * 0.14) +
            Math.cos(nx * 2.5 - tFlow * 2.6 + w) * (height * 0.05) +
            (w - 1.5) * 18;
          if (x === -16) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(186,230,253,${auA * (0.14 + (w === 1 ? 0.18 : 0.06))})`;
        ctx.lineWidth = w === 1 ? 2.2 : 1.2;
        ctx.stroke();

        ctx.lineTo(width + 16, cy + height * 0.38);
        ctx.lineTo(-16, cy + height * 0.38);
        ctx.closePath();
        const ag = ctx.createLinearGradient(0, cy - height * 0.18, 0, cy + height * 0.38);
        ag.addColorStop(0, `rgba(56,189,248,${auA * 0.075})`);
        ag.addColorStop(0.45, `rgba(37,99,235,${auA * 0.035})`);
        ag.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = ag;
        ctx.fill();
      }
      ctx.restore();
    }

    const shT = clamp((p - 0.305) / 0.3);
    if (shT > 0 && shT < 1) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = `rgba(186,230,253,${(1 - shT) * 0.85})`;
      ctx.lineWidth = lerp(5.5, 0.8, shT);
      ctx.shadowColor = "#38bdf8";
      ctx.shadowBlur = 24;
      ctx.beginPath();
      ctx.arc(cx, cy, easeOutExpo(shT) * width * 0.52, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (p > 0.32) {
      const ea = smoothstep(0.32, 0.5, p);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const pt of scene.particles) {
        const dt = tFlow - 0.32;
        const ex = cx + (pt.x + pt.vx * dt) * width * 0.54;
        const ey = cy + (pt.y + pt.vy * dt) * height * 0.56;
        const tw = 0.4 + 0.6 * Math.sin(tFlow * 14 + pt.ph);
        ctx.fillStyle = `rgba(186,230,253,${ea * tw * 0.42})`;
        ctx.beginPath();
        ctx.arc(ex, ey, pt.r * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    const symColors = ["#34d399", "#fb7185", "#60a5fa", "#e879f9"];
    const crownGap = clamp(fs * 0.95, 36, 86);
    const crownY = cy - fs * 0.92;
    const crownSize = clamp(fs * 0.24, 10, 22);

    for (let i = 0; i < 4; i++) {
      let sx = cx;
      let sy = cy;
      let sSize = crownSize * 1.4;
      let rot = 0;
      const a = smoothstep(0.03 + i * 0.03, 0.14 + i * 0.03, p);

      if (p < 0.34) {
        const t = easeInOutCubic(clamp((p - i * 0.025) / 0.3));
        const ang = (i / 4) * Math.PI * 2 + lerp(0, Math.PI * 1.65, t);
        const rad = lerp(Math.min(width, height) * 0.44, 0, t);
        sx = cx + Math.cos(ang) * rad;
        sy = cy + Math.sin(ang) * rad * 0.65;
        sSize = lerp(crownSize * 1.5, crownSize * 1.8, t);
        rot = lerp(-1.4, 0, t);
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.strokeStyle = symColors[i];
        ctx.globalAlpha = a * 0.45 * (1 - t * 0.6);
        ctx.lineWidth = 3;
        ctx.beginPath();
        const prevAng = ang - 0.35;
        ctx.moveTo(cx + Math.cos(prevAng) * (rad + 22), cy + Math.sin(prevAng) * (rad + 22) * 0.65);
        ctx.lineTo(sx, sy);
        ctx.stroke();
        ctx.restore();
      } else {
        const fan = easeSpring(clamp((p - (0.34 + i * 0.03)) / 0.32));
        const targetX = cx + (i - 1.5) * crownGap;
        sx = lerp(cx, targetX, fan);
        sy = lerp(cy, crownY, fan) + Math.sin(idleSec * 2.2 + i * 1.1) * 1.5;
        sSize = lerp(crownSize * 1.5, crownSize, clamp(fan));
        rot = lerp(0.5, 0, clamp(fan));
      }
      drawPlayStationSymbol(
        ctx,
        i,
        sx,
        sy,
        sSize,
        symColors[i],
        a,
        rot,
        Math.max(2.2, crownSize * 0.16)
      );
    }

    const fT = clamp((p - 0.42) / 0.28);
    if (fT > 0 && fT < 1) {
      const fa = Math.sin(fT * Math.PI);
      const fw = width * (0.2 + 0.85 * easeOutExpo(fT));
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.shadowColor = "#3b82f6";
      ctx.shadowBlur = 16;
      const fg = ctx.createLinearGradient(cx - fw / 2, cy + fs * 0.14, cx + fw / 2, cy + fs * 0.14);
      fg.addColorStop(0, "rgba(0,0,0,0)");
      fg.addColorStop(0.5, `rgba(224,242,254,${fa * 0.9})`);
      fg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = fg;
      ctx.fillRect(cx - fw / 2, cy + fs * 0.14 - 1, fw, 2);
      ctx.restore();
    }

    const { totalW } = drawPureBrand(ctx, "PLAYSTATION", cx, cy + fs * 0.14, fs * 0.88, p, 0.46, {
      topColor: "#ffffff",
      midColor: "#dbeafe",
      botColor: "#93c5fd",
      glow: "#3b82f6",
      spacingStart: 0.24,
      spacingEnd: 0.13,
      sweepStart: 0.72,
    });

    const gT = clamp((p - 0.72) / 0.22);
    if (gT > 0 && gT < 1 && totalW > 0) {
      drawStarGlint(
        ctx,
        cx + totalW * 0.48,
        cy - fs * 0.14,
        Math.sin(gT * Math.PI) * fs * 0.48,
        Math.sin(gT * Math.PI),
        "#bae6fd",
        gT
      );
    }
    ctx.restore();

    applyCinemaPostFx(ctx, width, height, { lightMode: false, vignetteStrength: 0.48, grainAlpha: 0.024, frameTick });
    return;
  }

  // =========================================================================
  // 2. NINTENDO — Timeless Multi-Era Studio: 4-Color 3D Prism + Ribbon Orbit -> White Capsule
  // =========================================================================
  if (company === "nintendo") {
    const burstP = 0.31;
    const burstT = clamp((p - burstP) / 0.25);
    const bounceY =
      burstT > 0 && burstT < 0.55 ? Math.sin(burstT * 38) * (1 - burstT / 0.55) * 4.0 : 0;

    ctx.save();
    ctx.translate(0, bounceY);

    const crimGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, width * 0.72);
    crimGrad.addColorStop(0, "#ff2233");
    crimGrad.addColorStop(0.55, "#e60012");
    crimGrad.addColorStop(1, "#94000c");
    ctx.fillStyle = crimGrad;
    ctx.fillRect(-16, -16, width + 32, height + 32);

    if (burstT > 0) {
      const maxR = Math.hypot(width, height) * 0.62;
      const whiteRad = easeOutExpo(burstT) * maxR;
      const whiteBg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(2, whiteRad));
      whiteBg.addColorStop(0, "#ffffff");
      whiteBg.addColorStop(0.84, "#f8fafc");
      whiteBg.addColorStop(1, "#f1f5f9");
      ctx.fillStyle = whiteBg;
      ctx.beginPath();
      ctx.arc(cx, cy, whiteRad, 0, Math.PI * 2);
      ctx.fill();
    }

    const ninCols = ["#facc15", "#22c55e", "#38bdf8", "#ffffff"];
    if (p < 0.36) {
      const t = clamp(p / burstP);
      const fade = 1 - smoothstep(0.29, 0.36, p);
      ctx.save();
      ctx.lineCap = "round";
      for (let c = 0; c < 4; c++) {
        const baseA = (c / 4) * Math.PI * 2;
        const segs = 20;
        for (let k = 0; k < segs; k++) {
          const t0 = Math.max(0, t - (segs - k) * 0.011);
          const t1 = Math.max(0, t - (segs - k - 1) * 0.011);
          const a0 = baseA + t0 * Math.PI * 3.1;
          const a1 = baseA + t1 * Math.PI * 3.1;
          const r0 = lerp(Math.min(width, height) * 0.44, 0, easeInOutCubic(t0));
          const r1 = lerp(Math.min(width, height) * 0.44, 0, easeInOutCubic(t1));
          ctx.strokeStyle = ninCols[c];
          ctx.globalAlpha = (k / segs) * 0.85 * fade;
          ctx.lineWidth = 2 + (k / segs) * 7.5;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0 * 0.68);
          ctx.lineTo(cx + Math.cos(a1) * r1, cy + Math.sin(a1) * r1 * 0.68);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    if (p >= burstP && p < 0.68) {
      const bt = clamp((p - burstP) / 0.36);
      const sparkCols = ["#e60012", "#facc15", "#22c55e", "#38bdf8"];
      ctx.save();
      for (let i = 0; i < 28; i++) {
        const pt = scene.particles[i];
        const d = easeOutExpo(bt) * Math.min(width, height) * (0.26 + pt.dist * 0.44);
        const x = cx + Math.cos(pt.a) * d;
        const y = cy + Math.sin(pt.a) * d;
        ctx.fillStyle = i % 2 === 0 ? "#e60012" : sparkCols[i % 4];
        ctx.globalAlpha = (1 - bt) * 0.85;
        ctx.beginPath();
        ctx.arc(x, y, lerp(pt.r * 2.1, 0.7, bt), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 4-Color Iconic Nintendo 3D Prism Cube (SNES / N64 / GameCube heritage)
    if (p < 0.42) {
      const enter = easeOutBack(clamp(p / 0.22), 1.15);
      const fadeOut = 1 - smoothstep(0.31, 0.41, p);
      const cubeSize = lerp(0.56 * enter, 0.82, clamp((p - 0.24) / 0.14));
      const hopY = -Math.abs(Math.sin(p * Math.PI * 6.5)) * 0.22 * (1 - clamp(p / 0.31));
      const nintendoFaceColors: RGB[] = [
        [230, 0, 18],
        [250, 204, 21],
        [34, 197, 94],
        [56, 189, 248],
        [255, 255, 255],
        [230, 0, 18],
      ];
      drawShadedBox3D(
        ctx,
        [0, hopY, 0],
        [cubeSize, cubeSize, cubeSize],
        lerp(0.9, 0.45, clamp(p / 0.34)) + p * 4.2,
        p * 5.4,
        4.6,
        fov,
        cx,
        cy,
        [255, 255, 255],
        smoothstep(0, 0.08, p) * fadeOut,
        smoothstep(0.22, 0.31, p) * 0.65,
        nintendoFaceColors
      );
    }

    for (let r = 0; r < 2; r++) {
      const ringT = clamp((p - (0.32 + r * 0.07)) / 0.36);
      if (ringT > 0 && ringT < 1) {
        ctx.strokeStyle = `rgba(230,0,18,${(1 - ringT) * (r === 0 ? 0.34 : 0.18)})`;
        ctx.lineWidth = lerp(r === 0 ? 5 : 2.5, 0.8, ringT);
        ctx.beginPath();
        ctx.arc(cx, cy, easeOutExpo(ringT) * width * (0.42 + r * 0.08), 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    const capT = clamp((p - 0.38) / 0.28);
    const capW = Math.min(width * 0.62, fs * 7.6);
    const capH = fs * 2.02;
    if (capT > 0) {
      const scX = easeSpring(capT);
      const scY = easeOutBack(clamp(capT * 1.15), 1.1);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(lerp(0.24, 1, scX), lerp(0.84, 1, scY));
      ctx.shadowColor = "rgba(230,0,18,0.18)";
      ctx.shadowBlur = 24;
      ctx.strokeStyle = "#e60012";
      ctx.lineWidth = Math.max(5, fs * 0.12);
      ctx.beginPath();
      ctx.roundRect(-capW / 2, -capH / 2, capW, capH, capH / 2);
      ctx.stroke();
      ctx.restore();
    }

    drawPureBrand(ctx, "NINTENDO", cx, cy, fs * 0.88, p, 0.42, {
      topColor: "#e60012",
      midColor: "#e60012",
      botColor: "#c4000f",
      glow: null,
      spacingStart: 0.2,
      spacingEnd: 0.11,
      sweepStart: 0.72,
      darkBg: false,
    });

    // High-contrast crimson-gold star sparkle designed specifically for white studio background
    const gT = clamp((p - 0.72) / 0.22);
    if (gT > 0 && gT < 1) {
      drawStarGlint(
        ctx,
        cx + capW * 0.43,
        cy - capH * 0.42,
        Math.sin(gT * Math.PI) * fs * 0.44,
        Math.sin(gT * Math.PI) * 0.92,
        "#e60012",
        gT * 0.9,
        true
      );
    }
    ctx.restore();

    applyCinemaPostFx(ctx, width, height, {
      lightMode: p >= burstP + 0.08,
      vignetteStrength: p >= burstP + 0.08 ? 0.11 : 0.36,
      grainAlpha: 0.015,
      frameTick,
    });
    return;
  }

  // =========================================================================
  // 3. SEGA — Mach-5 Star-Tunnel + Comet Spiral -> Sonic Boom Ribbons + RGB Chromatic Impact
  // =========================================================================
  if (company === "sega") {
    ctx.fillStyle = "#030610";
    ctx.fillRect(0, 0, width, height);

    const boom = Math.exp(-Math.pow((p - 0.32) * 7.5, 2));
    const shake = boom * 5.2;
    ctx.save();
    ctx.translate(Math.sin(p * 480) * shake, Math.cos(p * 430) * shake * 0.65);

    const bg = ctx.createRadialGradient(cx, cy, 8, cx, cy, width * 0.68);
    bg.addColorStop(0, `rgba(2,132,199,${(0.28 + boom * 0.52) * smoothstep(0, 0.2, p)})`);
    bg.addColorStop(0.5, `rgba(30,58,138,${0.18 * smoothstep(0, 0.2, p)})`);
    bg.addColorStop(1, "rgba(3,6,16,0)");
    ctx.fillStyle = bg;
    ctx.fillRect(-16, -16, width + 32, height + 32);

    const speed =
      p < 0.32
        ? lerp(0.018, 0.088, p / 0.32)
        : lerp(0.088, 0.005, easeOutExpo(clamp((p - 0.32) / 0.45)));
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const s of scene.stars) {
      const prevZ = s.z;
      s.z -= speed;
      if (s.z <= 0.08) s.z = 1.9;
      const x1 = cx + (s.x / prevZ) * width * 0.38;
      const y1 = cy + (s.y / prevZ) * height * 0.44;
      const x2 = cx + (s.x / s.z) * width * 0.38;
      const y2 = cy + (s.y / s.z) * height * 0.44;
      const a = clamp(1 - s.z / 1.9) * 0.85;
      ctx.strokeStyle = `rgba(56,189,248,${a})`;
      ctx.lineWidth = Math.max(1, (1 - s.z / 1.9) * 2.4);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();

    if (p < 0.36) {
      const ct = clamp(p / 0.31);
      const fade = 1 - smoothstep(0.3, 0.36, p);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      const segs = 28;
      for (let k = 0; k < segs; k++) {
        const t0 = Math.max(0, ct - (segs - k) * 0.009);
        const t1 = Math.max(0, ct - (segs - k - 1) * 0.009);
        const a0 = t0 * Math.PI * 4.2;
        const a1 = t1 * Math.PI * 4.2;
        const r0 = lerp(Math.min(width, height) * 0.44, 0, easeInOutCubic(t0));
        const r1 = lerp(Math.min(width, height) * 0.44, 0, easeInOutCubic(t1));
        ctx.strokeStyle = `rgba(125,211,252,${(k / segs) * 0.9 * fade})`;
        ctx.lineWidth = 2 + (k / segs) * 10;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0 * 0.65);
        ctx.lineTo(cx + Math.cos(a1) * r1, cy + Math.sin(a1) * r1 * 0.65);
        ctx.stroke();
      }
      const headA = ct * Math.PI * 4.2;
      const headR = lerp(Math.min(width, height) * 0.44, 0, easeInOutCubic(ct));
      ctx.fillStyle = `rgba(255,255,255,${fade})`;
      ctx.shadowColor = "#38bdf8";
      ctx.shadowBlur = 24;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(headA) * headR, cy + Math.sin(headA) * headR * 0.65, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const shT = clamp((p - 0.305) / 0.32);
    if (shT > 0 && shT < 1) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = `rgba(186,230,253,${(1 - shT) * 0.92})`;
      ctx.lineWidth = lerp(7, 0.8, shT);
      ctx.shadowColor = "#0284c7";
      ctx.shadowBlur = 26;
      ctx.beginPath();
      ctx.arc(cx, cy, easeOutExpo(shT) * width * 0.56, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (p > 0.3 && p < 0.76) {
      const t = clamp((p - 0.3) / 0.46);
      const mFade = smoothstep(0, 0.1, t) * (1 - smoothstep(0.54, 1, t));
      const wf = width / 640;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const r of scene.ribbons) {
        const rt = clamp((t - r.delay) / (1 - r.delay));
        if (rt <= 0) continue;
        const persp = Math.pow(easeOutQuart(rt), 0.9) + Math.pow(rt, 2.4) * 0.65;
        const x = cx + r.norm * persp * width * 0.76 * r.zSpeed;
        const w = r.baseW * wf * (0.6 + persp * 3.6);
        const h = height * (0.42 + persp * 1.15);
        const colA = r.tone < 0.3 ? "#bae6fd" : r.tone < 0.7 ? "#0284c7" : "#38bdf8";
        const g = ctx.createLinearGradient(x, cy - h / 2, x, cy + h / 2);
        g.addColorStop(0, "rgba(0,0,0,0)");
        g.addColorStop(0.28, "#1e3a8a");
        g.addColorStop(0.5, colA);
        g.addColorStop(0.72, "#1e3a8a");
        g.addColorStop(1, "rgba(0,0,0,0)");
        const clear = smoothstep(0.28, 0.65, t) * (1 - clamp(Math.abs(x - cx) / (width * 0.38)));
        const ba = clamp(mFade * r.alpha * (1 - clear * 0.88));
        ctx.fillStyle = g;
        ctx.globalAlpha = ba * 0.18;
        ctx.fillRect(x - w * 0.65, cy - h / 2, w * 1.3, h);
        ctx.globalAlpha = ba * 0.38;
        ctx.fillRect(x - w * 0.22, cy - h / 2, w * 0.44, h);
      }
      ctx.restore();
    }

    if (p > 0.31 && p < 0.52) {
      const la = Math.sin(clamp((p - 0.31) / 0.21) * Math.PI) * 0.8;
      drawLightningArc(ctx, cx - width * 0.36, cy, cx + width * 0.36, cy, 24, Math.floor(p * 35), "#7dd3fc", la);
    }

    // Kinetic RGB chromatic split decaying over 180ms right after Sonic Boom impact!
    const rgbDecay = (1 - smoothstep(0.38, 0.56, p)) * smoothstep(0.37, 0.41, p);
    const { totalW } = drawPureBrand(ctx, "SEGA", cx, cy, fs * 1.32, p, 0.38, {
      topColor: "#ffffff",
      midColor: "#7dd3fc",
      botColor: "#0369a1",
      chromeSplit: true,
      glow: "#0284c7",
      spacingStart: 0.3,
      spacingEnd: 0.16,
      sweepStart: 0.66,
      rgbSplitPx: rgbDecay * 5.0,
    });

    const gT = clamp((p - 0.68) / 0.22);
    if (gT > 0 && gT < 1 && totalW > 0) {
      drawStarGlint(
        ctx,
        cx + totalW * 0.46,
        cy - fs * 0.42,
        Math.sin(gT * Math.PI) * fs * 0.55,
        Math.sin(gT * Math.PI),
        "#bae6fd",
        gT * 1.2
      );
    }
    ctx.restore();

    applyCinemaPostFx(ctx, width, height, { lightMode: false, vignetteStrength: 0.46, grainAlpha: 0.024, frameTick });
    return;
  }

  // =========================================================================
  // 4. XBOX — Bio-Plasma Singularity + 3D Sphere Supernova + Closed 360° 3D Rings
  // =========================================================================
  if (company === "xbox") {
    ctx.fillStyle = "#020703";
    ctx.fillRect(0, 0, width, height);

    const nova = Math.exp(-Math.pow((p - 0.34) * 7, 2));
    const shake = nova * 5.5;
    ctx.save();
    ctx.translate(Math.sin(p * 470) * shake, Math.cos(p * 410) * shake * 0.65);

    const bg = ctx.createRadialGradient(cx, cy, 6, cx, cy, width * (0.36 + nova * 0.4));
    bg.addColorStop(0, `rgba(187,247,208,${(0.28 + nova * 0.6) * smoothstep(0, 0.32, p)})`);
    bg.addColorStop(0.35, `rgba(22,163,74,${(0.28 + nova * 0.45) * smoothstep(0, 0.32, p)})`);
    bg.addColorStop(0.7, `rgba(5,46,22,${0.25 * smoothstep(0, 0.3, p)})`);
    bg.addColorStop(1, "rgba(2,7,3,0)");
    ctx.fillStyle = bg;
    ctx.fillRect(-16, -16, width + 32, height + 32);

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const pt of scene.particles) {
      if (p < 0.36) {
        const t = easeInOutCubic(clamp(p / 0.33));
        const rad = lerp(Math.min(width, height) * (0.28 + pt.dist * 0.38), 10, t);
        const ang = pt.a + p * 7.5;
        ctx.fillStyle = `rgba(134,239,172,${smoothstep(0, 0.1, p) * (1 - t * 0.5) * 0.85})`;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad * 0.78, pt.r * 1.15, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const dt = tFlow - 0.36;
        const ex = cx + (pt.x + pt.vx * dt) * width * 0.54;
        const ey = cy + (pt.y + pt.vy * dt) * height * 0.56;
        const tw = 0.35 + 0.65 * Math.sin(tFlow * 14 + pt.ph);
        ctx.fillStyle = `rgba(134,239,172,${smoothstep(0.36, 0.52, p) * tw * 0.5})`;
        ctx.beginPath();
        ctx.arc(ex, ey, pt.r * 0.95, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    const shT = clamp((p - 0.325) / 0.34);
    if (shT > 0 && shT < 1) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = `rgba(187,247,208,${(1 - shT) * 0.9})`;
      ctx.lineWidth = lerp(7.5, 0.8, shT);
      ctx.shadowColor = "#22c55e";
      ctx.shadowBlur = 28;
      ctx.beginPath();
      ctx.arc(cx, cy, easeOutExpo(shT) * width * 0.55, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = 0; i < 36; i++) {
        const ang = (i / 36) * Math.PI * 2;
        const r0 = easeOutExpo(shT) * width * 0.1;
        const r1 = easeOutExpo(shT) * width * (0.28 + (i % 3) * 0.12);
        const rg = ctx.createLinearGradient(
          cx + Math.cos(ang) * r0,
          cy + Math.sin(ang) * r0,
          cx + Math.cos(ang) * r1,
          cy + Math.sin(ang) * r1
        );
        rg.addColorStop(0, `rgba(187,247,208,${(1 - shT) * 0.55})`);
        rg.addColorStop(1, "rgba(22,163,74,0)");
        ctx.strokeStyle = rg;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
        ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
        ctx.stroke();
      }
      ctx.restore();
    }

    const glideT = easeInOutCubic(clamp((p - 0.52) / 0.24));
    const sphereX = cx;
    const sphereY = lerp(cy, cy - fs * 0.96, glideT);
    const baseR = Math.min(width, height) * 0.175;
    const sphereR =
      lerp(baseR * easeOutBack(clamp(p / 0.26), 1.15), clamp(fs * 0.52, 24, 50), glideT) *
      (1 + nova * 0.16);
    const slashProg = clamp((p - 0.3) / 0.18);
    const charge = smoothstep(0.14, 0.32, p) * (1 - smoothstep(0.35, 0.52, p));

    const ringA = smoothstep(0.08, 0.24, p) * (1 - smoothstep(0.62, 0.88, p) * 0.65);
    const ringConfigs = [
      { tilt: 0.42 + tFlow * 0.55, scaleY: 0.34, radMult: lerp(1.42, 1.28, glideT), orbSpeed: 5.2 },
      { tilt: -0.58 - tFlow * 0.42, scaleY: 0.32, radMult: lerp(1.66, 1.44, glideT), orbSpeed: -4.4 },
    ];

    const drawRingHalf = (isFront: boolean) => {
      if (ringA <= 0.01) return;
      ctx.save();
      ctx.translate(sphereX, sphereY);
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < ringConfigs.length; i++) {
        const rc = ringConfigs[i];
        const r = sphereR * rc.radMult;
        ctx.save();
        ctx.rotate(rc.tilt);
        ctx.scale(1, rc.scaleY);
        ctx.strokeStyle = isFront
          ? `rgba(134,239,172,${0.62 * ringA})`
          : `rgba(34,197,94,${0.28 * ringA})`;
        ctx.lineWidth = isFront ? lerp(2.8, 1.6, glideT) : lerp(2.0, 1.2, glideT);
        ctx.shadowColor = "#22c55e";
        ctx.shadowBlur = isFront ? 14 : 6;
        ctx.beginPath();
        ctx.arc(0, 0, r, isFront ? 0 : Math.PI, isFront ? Math.PI : Math.PI * 2);
        ctx.stroke();

        const orbAng = (tFlow * rc.orbSpeed + i * 2.1) % (Math.PI * 2);
        const normAng = orbAng < 0 ? orbAng + Math.PI * 2 : orbAng;
        const orbInFront = normAng >= 0 && normAng <= Math.PI;
        if (orbInFront === isFront) {
          ctx.scale(1, 1 / rc.scaleY);
          const ox = Math.cos(normAng) * r;
          const oy = Math.sin(normAng) * r * rc.scaleY;
          ctx.fillStyle = `rgba(236,253,245,${0.9 * ringA})`;
          ctx.shadowBlur = 16;
          ctx.beginPath();
          ctx.arc(ox, oy, isFront ? 3.2 : 2.1, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      ctx.restore();
    };

    drawRingHalf(false);

    if (p > 0.1 && p < 0.42) {
      const boltA = smoothstep(0.1, 0.25, p) * (1 - smoothstep(0.34, 0.42, p));
      const seed = Math.floor(p * 42);
      for (let b = 0; b < 4; b++) {
        const a1 = b * 1.57 + p * 4;
        const a2 = a1 + 1.2;
        drawLightningArc(
          ctx,
          sphereX + Math.cos(a1) * sphereR * 1.25,
          sphereY + Math.sin(a1) * sphereR * 1.25,
          sphereX + Math.cos(a2) * sphereR * 1.25,
          sphereY + Math.sin(a2) * sphereR * 1.25,
          14,
          seed + b * 7,
          "#86efac",
          boltA * 0.9
        );
      }
    }

    drawXboxSphere(ctx, sphereX, sphereY, sphereR, slashProg, charge, smoothstep(0.02, 0.14, p));
    drawRingHalf(true);

    const { totalW } = drawPureBrand(ctx, "XBOX", cx, cy + fs * 0.32, fs * 1.12, p, 0.52, {
      topColor: "#ffffff",
      midColor: "#dcfce7",
      botColor: "#4ade80",
      glow: "#16a34a",
      spacingStart: 0.32,
      spacingEnd: 0.22,
      sweepStart: 0.74,
    });

    const gT = clamp((p - 0.74) / 0.22);
    if (gT > 0 && gT < 1 && totalW > 0) {
      drawStarGlint(
        ctx,
        sphereX + sphereR * 0.58,
        sphereY - sphereR * 0.58,
        Math.sin(gT * Math.PI) * fs * 0.46,
        Math.sin(gT * Math.PI),
        "#bbf7d0",
        gT
      );
    }
    ctx.restore();

    applyCinemaPostFx(ctx, width, height, { lightMode: false, vignetteStrength: 0.5, grainAlpha: 0.024, frameTick });
    return;
  }

  // =========================================================================
  // 5. ARCADE — CRT Snap + Clipped Segmented Sun + Synth Grid + Chasing Marquee
  // =========================================================================
  if (company === "arcade") {
    ctx.fillStyle = "#060409";
    ctx.fillRect(0, 0, width, height);

    const openY = easeOutExpo(clamp(p / 0.14));
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, cy - (height / 2) * openY, width, height * openY);
    ctx.clip();

    const burst = Math.exp(-Math.pow((p - 0.3) * 7.5, 2));
    const shake = burst * 4.2;
    ctx.translate(Math.sin(p * 450) * shake, Math.cos(p * 400) * shake * 0.6);

    const hy = cy + height * 0.14;
    const sky = ctx.createLinearGradient(0, 0, 0, hy);
    sky.addColorStop(0, "#090414");
    sky.addColorStop(0.6, "#1f0b2e");
    sky.addColorStop(1, "#451026");
    ctx.fillStyle = sky;
    ctx.fillRect(-16, -16, width + 32, hy + 20);

    const sunR = Math.min(width, height) * 0.23 * easeOutExpo(clamp(p / 0.34));
    const sunY = hy - sunR * 0.22;
    if (sunR > 2) {
      ctx.save();
      const halo = ctx.createRadialGradient(cx, sunY, sunR * 0.55, cx, sunY, sunR * 1.55);
      halo.addColorStop(0, "rgba(251,191,36,0.34)");
      halo.addColorStop(0.55, "rgba(244,63,94,0.14)");
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, sunY, sunR * 1.55, Math.PI, 0, false);
      ctx.lineTo(cx + sunR * 1.55, hy);
      ctx.lineTo(cx - sunR * 1.55, hy);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, sunY, sunR, Math.PI, 0, false);
      ctx.lineTo(cx + sunR, hy);
      ctx.lineTo(cx - sunR, hy);
      ctx.closePath();
      ctx.clip();

      const sg = ctx.createLinearGradient(cx, sunY - sunR, cx, hy);
      sg.addColorStop(0, "#fef08a");
      sg.addColorStop(0.5, "#f59e0b");
      sg.addColorStop(1, "#e11d48");
      ctx.fillStyle = sg;

      const sliceZoneTop = hy - sunR * 0.68;
      ctx.fillRect(cx - sunR, sunY - sunR, sunR * 2, Math.max(0, sliceZoneTop - (sunY - sunR)));

      const bands = 5;
      const zoneH = hy - sliceZoneTop;
      let cursorY = sliceZoneTop;
      for (let b = 0; b < bands; b++) {
        cursorY += zoneH * (0.025 + b * 0.022);
        const nextY = b === bands - 1 ? hy : sliceZoneTop + ((b + 1) / bands) * zoneH;
        ctx.fillRect(cx - sunR, cursorY, sunR * 2, Math.max(1.5, nextY - cursorY));
        cursorY = nextY;
      }
      ctx.restore();
    }

    const beamA = smoothstep(0.08, 0.3, p) * (1 - smoothstep(0.68, 0.96, p) * 0.5);
    ctx.save();
    ctx.translate(cx, hy);
    ctx.globalCompositeOperation = "lighter";
    for (let r = 0; r < 14; r++) {
      const ang = -Math.PI + ((r + 0.5) / 14) * Math.PI + Math.sin(tFlow * 2.2 + r) * 0.12;
      const len = Math.max(width, height) * 0.72;
      const rg = ctx.createLinearGradient(0, 0, Math.cos(ang) * len, Math.sin(ang) * len);
      rg.addColorStop(
        0,
        r % 2 === 0 ? `rgba(251,191,36,${0.22 * beamA})` : `rgba(244,63,94,${0.18 * beamA})`
      );
      rg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.strokeStyle = rg;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(ang) * len, Math.sin(ang) * len);
      ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = "#08040e";
    ctx.fillRect(-16, hy, width + 32, height - hy + 20);
    const gridA = smoothstep(0.05, 0.25, p) * 0.48;
    ctx.save();
    ctx.strokeStyle = `rgba(245,158,11,${gridA})`;
    ctx.lineWidth = 1.2;
    for (let i = -9; i <= 9; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * 20, hy);
      ctx.lineTo(cx + i * 175, height + 20);
      ctx.stroke();
    }
    const scroll = (tFlow * 4.8) % 1;
    for (let j = 0; j < 8; j++) {
      const d = (j + scroll) / 8;
      const y = hy + d * d * (height - hy + 16);
      ctx.strokeStyle = `rgba(244,63,94,${gridA * d * 1.6})`;
      ctx.beginPath();
      ctx.moveTo(-16, y);
      ctx.lineTo(width + 16, y);
      ctx.stroke();
    }
    ctx.strokeStyle = `rgba(254,240,138,${0.85 * smoothstep(0.05, 0.25, p)})`;
    ctx.shadowColor = "#f59e0b";
    ctx.shadowBlur = 14;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-16, hy);
    ctx.lineTo(width + 16, hy);
    ctx.stroke();
    ctx.restore();

    const mqT = clamp((p - 0.27) / 0.26);
    const mqW = Math.min(width * 0.72, fs * 6.8);
    const mqH = fs * 2.15;
    if (mqT > 0) {
      const sc = easeSpring(mqT);
      ctx.save();
      ctx.translate(cx, cy - 6);
      ctx.scale(sc, sc);
      ctx.globalAlpha = smoothstep(0, 0.2, mqT);
      ctx.fillStyle = "rgba(10,5,18,0.68)";
      ctx.beginPath();
      ctx.roundRect(-mqW / 2, -mqH / 2, mqW, mqH, 16);
      ctx.fill();

      ctx.strokeStyle = "#f43f5e";
      ctx.shadowColor = "#f43f5e";
      ctx.shadowBlur = 18;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-mqW / 2, -mqH / 2, mqW, mqH, 16);
      ctx.stroke();

      ctx.strokeStyle = "#fbbf24";
      ctx.shadowColor = "#f59e0b";
      ctx.shadowBlur = 12;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(-mqW / 2 + 7, -mqH / 2 + 7, mqW - 14, mqH - 14, 11);
      ctx.stroke();

      const bulbCount = 14;
      const phaseIdx = Math.floor(tFlow * 26);
      for (let b = 0; b < bulbCount; b++) {
        const bx = lerp(-mqW / 2 + 22, mqW / 2 - 22, b / (bulbCount - 1));
        const litTop = (b + phaseIdx) % 3 === 0;
        const litBot = (bulbCount - b + phaseIdx) % 3 === 0;
        ctx.shadowBlur = litTop ? 10 : 0;
        ctx.fillStyle = litTop ? "#fef08a" : "rgba(251,191,36,0.28)";
        ctx.beginPath();
        ctx.arc(bx, -mqH / 2 + 3.5, litTop ? 2.6 : 1.7, 0, Math.PI * 2);
        ctx.fill();

        ctx.shadowBlur = litBot ? 10 : 0;
        ctx.fillStyle = litBot ? "#fef08a" : "rgba(251,191,36,0.28)";
        ctx.beginPath();
        ctx.arc(bx, mqH / 2 - 3.5, litBot ? 2.6 : 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (p > 0.28 && p < 0.72) {
      const spT = clamp((p - 0.28) / 0.44);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < 32; i++) {
        const pt = scene.particles[i];
        const d = easeOutExpo(spT) * Math.min(width, height) * (0.24 + pt.dist * 0.36);
        const sx = cx + Math.cos(pt.a) * d;
        const sy = cy - 6 + Math.sin(pt.a) * d;
        ctx.fillStyle =
          i % 2 === 0 ? `rgba(254,240,138,${(1 - spT) * 0.95})` : `rgba(244,63,94,${(1 - spT) * 0.85})`;
        ctx.fillRect(Math.round(sx), Math.round(sy), 3.5, 3.5);
      }
      ctx.restore();
    }

    const { totalW } = drawPureBrand(ctx, "ARCADE", cx, cy - 6, fs * 1.06, p, 0.34, {
      topColor: "#ffffff",
      midColor: "#fde047",
      botColor: "#f97316",
      chromeSplit: true,
      glow: "#f59e0b",
      spacingStart: 0.24,
      spacingEnd: 0.14,
      sweepStart: 0.68,
    });

    const gT = clamp((p - 0.68) / 0.22);
    if (gT > 0 && gT < 1 && totalW > 0) {
      drawStarGlint(ctx, cx + totalW * 0.46, cy - fs * 0.44, Math.sin(gT * Math.PI) * fs * 0.5, Math.sin(gT * Math.PI), "#fef08a", gT);
      drawStarGlint(ctx, cx - totalW * 0.46, cy + fs * 0.24, Math.sin(gT * Math.PI) * fs * 0.34, Math.sin(gT * Math.PI) * 0.85, "#fda4af", -gT);
    }

    ctx.fillStyle = "rgba(0,0,0,0.16)";
    for (let y = 0; y < height; y += 4) {
      ctx.fillRect(0, y, width, 1);
    }
    ctx.restore();

    applyCinemaPostFx(ctx, width, height, { lightMode: false, vignetteStrength: 0.52, grainAlpha: 0.022, frameTick });
    return;
  }

  // =========================================================================
  // 6. PC — Quantum Silicon PCB Matrix + Hex Glow + 3D Prism + Optical Laser Scan
  // =========================================================================
  ctx.fillStyle = "#04070f";
  ctx.fillRect(0, 0, width, height);

  const lockPulse = Math.exp(-Math.pow((p - 0.32) * 7.5, 2));
  const shake = lockPulse * 3.0;
  ctx.save();
  ctx.translate(Math.sin(p * 440) * shake, Math.cos(p * 400) * shake * 0.6);

  const bg = ctx.createRadialGradient(cx, cy, 8, cx, cy, width * 0.62);
  bg.addColorStop(0, `rgba(0,164,239,${(0.24 + lockPulse * 0.38) * smoothstep(0, 0.26, p)})`);
  bg.addColorStop(0.5, `rgba(99,102,241,${0.1 * smoothstep(0, 0.3, p)})`);
  bg.addColorStop(1, "rgba(4,7,15,0)");
  ctx.fillStyle = bg;
  ctx.fillRect(-16, -16, width + 32, height + 32);

  // Subtle glowing hexagonal silicon lattice pulsing behind HUD aperture
  const hexA = smoothstep(0.14, 0.42, p) * 0.16;
  if (hexA > 0.005) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = `rgba(56,189,248,${hexA})`;
    ctx.lineWidth = 1;
    const hr = Math.min(width, height) * 0.068;
    const hexOffsets: Array<[number, number]> = [
      [0, 0],
      [-1.5, -0.86],
      [1.5, -0.86],
      [-1.5, 0.86],
      [1.5, 0.86],
      [0, -1.73],
      [0, 1.73],
    ];
    for (const [hx, hy] of hexOffsets) {
      const x0 = hx * hr;
      const y0 = hy * hr;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2;
        const px = x0 + Math.cos(ang) * hr * 0.92;
        const py = y0 + Math.sin(ang) * hr * 0.92;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
  }

  const traceFade = smoothstep(0, 0.16, p) * (1 - smoothstep(0.68, 0.98, p) * 0.55);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < scene.traces.length; i++) {
    const tr = scene.traces[i];
    const prog = easeOutExpo(clamp((p - tr.delay) / 0.36));
    if (prog <= 0.01) continue;
    const ax = cx + tr.x1 * width;
    const ay = cy + tr.y1 * height;
    const bx = cx + tr.mx * width;
    const by = cy + tr.my * height;
    const ex = cx + tr.x2 * width;
    const ey = cy + tr.y2 * height;

    ctx.strokeStyle =
      i % 3 === 0 ? `rgba(129,140,248,${0.28 * traceFade})` : `rgba(56,189,248,${0.3 * traceFade})`;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    if (prog < 0.5) {
      const t = prog * 2;
      ctx.lineTo(lerp(ax, bx, t), lerp(ay, by, t));
    } else {
      const t = (prog - 0.5) * 2;
      ctx.lineTo(bx, by);
      ctx.lineTo(lerp(bx, ex, t), lerp(by, ey, t));
    }
    ctx.stroke();

    if (prog > 0.92) {
      ctx.fillStyle = `rgba(125,211,252,${0.55 * traceFade})`;
      ctx.beginPath();
      ctx.arc(ex, ey, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    const pkt = (tFlow * tr.speed * 1.9 + tr.delay * 3) % 1;
    const px = pkt < 0.5 ? lerp(ax, bx, pkt * 2) : lerp(bx, ex, (pkt - 0.5) * 2);
    const py = pkt < 0.5 ? lerp(ay, by, pkt * 2) : lerp(by, ey, (pkt - 0.5) * 2);
    ctx.fillStyle = i % 3 === 0 ? `rgba(199,210,254,${0.85 * traceFade})` : `rgba(224,242,254,${0.85 * traceFade})`;
    ctx.beginPath();
    ctx.arc(px, py, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  if (p < 0.56) {
    const coreEnter = easeOutBack(clamp(p / 0.24), 1.1);
    const coreFade = smoothstep(0, 0.08, p) * (1 - smoothstep(0.36, 0.54, p));
    const coreS = lerp(0.56 * coreEnter, 0.92, clamp((p - 0.28) / 0.22));
    drawShadedBox3D(
      ctx,
      [0, 0, 0],
      [coreS, coreS, coreS],
      p * 2.8,
      p * 3.6,
      4.4,
      fov,
      cx,
      cy,
      [0, 164, 239],
      coreFade * 0.9,
      lockPulse * 0.85
    );
  }

  const shT = clamp((p - 0.305) / 0.32);
  if (shT > 0 && shT < 1) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = `rgba(186,230,253,${(1 - shT) * 0.85})`;
    ctx.lineWidth = lerp(5, 0.8, shT);
    ctx.shadowColor = "#00a4ef";
    ctx.shadowBlur = 22;
    ctx.beginPath();
    ctx.arc(cx, cy, easeOutExpo(shT) * width * 0.48, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const pt of scene.particles) {
    const ex = cx + (pt.x + pt.vx * tFlow) * width * 0.54;
    const ey = cy + (pt.y + pt.vy * tFlow) * height * 0.56;
    const tw = 0.38 + 0.62 * Math.sin(tFlow * 12 + pt.ph);
    ctx.fillStyle = `rgba(125,211,252,${0.36 * smoothstep(0.08, 0.3, p) * tw})`;
    ctx.beginPath();
    ctx.arc(ex, ey, pt.r * 0.88, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const bT = easeSpring(clamp((p - 0.24) / 0.34));
  const bw = lerp(width * 0.52, Math.min(width * 0.34, fs * 4.2), bT);
  const bh = lerp(height * 0.48, fs * 1.9, bT);
  const arm = Math.max(22, fs * 0.44);
  ctx.save();
  ctx.strokeStyle = `rgba(56,189,248,${0.8 * smoothstep(0.2, 0.34, p)})`;
  ctx.shadowColor = "#00a4ef";
  ctx.shadowBlur = 12;
  ctx.lineWidth = 2.4;
  const corners: Array<[number, number]> = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (const [sx, sy] of corners) {
    const bx = cx + (sx * bw) / 2;
    const by = cy + (sy * bh) / 2;
    ctx.beginPath();
    ctx.moveTo(bx, by - sy * arm);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx - sx * arm, by);
    ctx.stroke();
  }
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = `rgba(186,230,253,${0.48 * smoothstep(0.32, 0.5, p)})`;
  ctx.beginPath();
  ctx.moveTo(cx - bw / 2 - 14, cy);
  ctx.lineTo(cx - bw / 2 - 4, cy);
  ctx.moveTo(cx + bw / 2 + 4, cy);
  ctx.lineTo(cx + bw / 2 + 14, cy);
  ctx.stroke();
  ctx.restore();

  // Precision cyan optical laser scanline sweeping vertically through the HUD frame (0.34..0.60)
  const scanT = clamp((p - 0.34) / 0.26);
  if (scanT > 0 && scanT < 1) {
    const scanY = lerp(cy - bh * 0.46, cy + bh * 0.46, easeInOutCubic(scanT));
    const scanA = Math.sin(scanT * Math.PI);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const sg = ctx.createLinearGradient(cx - bw * 0.48, scanY, cx + bw * 0.48, scanY);
    sg.addColorStop(0, "rgba(0,164,239,0)");
    sg.addColorStop(0.5, `rgba(224,242,254,${scanA * 0.92})`);
    sg.addColorStop(1, "rgba(0,164,239,0)");
    ctx.shadowColor = "#00a4ef";
    ctx.shadowBlur = 14;
    ctx.fillStyle = sg;
    ctx.fillRect(cx - bw * 0.48, scanY - 1, bw * 0.96, 2);
    ctx.restore();
  }

  const { totalW } = drawPureBrand(ctx, "PC", cx, cy, fs * 1.32, p, 0.36, {
    topColor: "#ffffff",
    midColor: "#e0f2fe",
    botColor: "#38bdf8",
    glow: "#00a4ef",
    spacingStart: 0.34,
    spacingEnd: 0.2,
    sweepStart: 0.68,
  });

  const gT = clamp((p - 0.68) / 0.22);
  if (gT > 0 && gT < 1 && totalW > 0) {
    drawStarGlint(
      ctx,
      cx + totalW * 0.45,
      cy - fs * 0.42,
      Math.sin(gT * Math.PI) * fs * 0.48,
      Math.sin(gT * Math.PI),
      "#e0f2fe",
      gT
    );
  }
  ctx.restore();

  applyCinemaPostFx(ctx, width, height, { lightMode: false, vignetteStrength: 0.46, grainAlpha: 0.024, frameTick });
}

export const ConsoleBootScreen: React.FC<ConsoleBootScreenProps> = ({
  company,
  videoSrc = null,
  videoFit = "contain",
  soundEnabled = true,
  volume = 0.5,
  holdBlackOnFinish = false,
  onFinish,
}) => {
  const { t } = useTranslation();
  const meta = COMPANY_INTRO_MAP[company] || COMPANY_INTRO_MAP.pc;
  const [useVideo, setUseVideo] = useState<boolean>(Boolean(videoSrc));
  const [videoReady, setVideoReady] = useState<boolean>(false);
  const [isExiting, setIsExiting] = useState(false);
  const [lightHint, setLightHint] = useState(false);

  const containerRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const finishedRef = useRef(false);
  const stopAudioRef = useRef<(() => void) | null>(null);
  const exitTimeoutRef = useRef<number | null>(null);
  const autoTimeoutRef = useRef<number | null>(null);
  const lightHintTimeoutRef = useRef<number | null>(null);
  const videoFadeRafRef = useRef<number | null>(null);
  const gamepadRafRef = useRef<number | null>(null);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const fadeOutVideoAudio = useCallback((vid: HTMLVideoElement, durationMs = 180) => {
    const startVol = vid.muted ? 0 : vid.volume;
    if (startVol <= 0.01) {
      try {
        vid.pause();
      } catch {
        // Ignore pause error
      }
      return;
    }
    const startTs = performance.now();
    const step = (ts: number) => {
      const t = clamp((ts - startTs) / durationMs, 0, 1);
      try {
        vid.volume = Math.max(0, startVol * (1 - t));
      } catch {
        // Ignore volume error
      }
      if (t < 1) {
        videoFadeRafRef.current = requestAnimationFrame(step);
      } else {
        try {
          vid.pause();
        } catch {
          // Ignore pause error
        }
      }
    };
    videoFadeRafRef.current = requestAnimationFrame(step);
  }, []);

  const triggerFinish = useCallback(
    (immediateSkip = false) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      setIsExiting(true);

      if (immediateSkip && stopAudioRef.current) {
        stopAudioRef.current();
        stopAudioRef.current = null;
      }
      if (videoRef.current) {
        fadeOutVideoAudio(videoRef.current, immediateSkip ? 140 : 200);
      }

      exitTimeoutRef.current = window.setTimeout(() => {
        onFinishRef.current();
      }, CONSOLE_BOOT_EXIT_MS);
    },
    [fadeOutVideoAudio]
  );

  // Procedural mode: play spatial synth sound + auto-finish timer + 60fps canvas loop with idle breathing
  useEffect(() => {
    if (useVideo) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const stopSound = playCompanyBootSound(company, {
      enabled: soundEnabled,
      volume,
    });
    stopAudioRef.current = stopSound;

    const durationMs = prefersReducedMotion ? 1100 : meta.durationMs;
    if (company === "nintendo") {
      if (prefersReducedMotion) {
        setLightHint(true);
      } else {
        lightHintTimeoutRef.current = window.setTimeout(() => {
          setLightHint(true);
        }, Math.round(durationMs * 0.34));
      }
    } else {
      setLightHint(false);
    }

    autoTimeoutRef.current = window.setTimeout(() => {
      triggerFinish(false);
    }, durationMs + 100);

    const canvas = canvasRef.current;
    const container = containerRef.current;
    let animRafId: number | null = null;
    let ro: ResizeObserver | null = null;
    let resizeHandler: (() => void) | null = null;

    if (canvas && container) {
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const scene = createCompanyScene();
        let width = Math.max(320, window.innerWidth || 1280);
        let height = Math.max(240, window.innerHeight || 720);
        let lastP = prefersReducedMotion ? 1 : 0;
        let lastIdle = 0;
        let frameTick = 0;

        const resize = () => {
          const rect = container.getBoundingClientRect();
          width = Math.max(320, rect.width || window.innerWidth || 1280);
          height = Math.max(240, rect.height || window.innerHeight || 720);
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          canvas.width = Math.round(width * dpr);
          canvas.height = Math.round(height * dpr);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          renderCompanyFrame(ctx, company, width, height, lastP, scene, lastIdle, frameTick);
        };

        resize();

        if (typeof ResizeObserver !== "undefined") {
          ro = new ResizeObserver(resize);
          ro.observe(container);
        } else {
          resizeHandler = resize;
          window.addEventListener("resize", resize);
        }

        if (!prefersReducedMotion) {
          const startTs = performance.now();
          const tick = (ts: number) => {
            const elapsed = ts - startTs;
            const p = clamp(elapsed / meta.durationMs, 0, 1);
            const idleSec = Math.max(0, (elapsed - meta.durationMs) / 1000);
            lastP = p;
            lastIdle = idleSec;
            frameTick += 1;
            renderCompanyFrame(ctx, company, width, height, p, scene, idleSec, frameTick);
            // Keep smooth idle breathing alive during exit transition
            animRafId = requestAnimationFrame(tick);
          };
          animRafId = requestAnimationFrame(tick);
        }
      }
    }

    return () => {
      if (animRafId !== null) cancelAnimationFrame(animRafId);
      if (ro) ro.disconnect();
      if (resizeHandler) window.removeEventListener("resize", resizeHandler);
      if (autoTimeoutRef.current) clearTimeout(autoTimeoutRef.current);
      if (lightHintTimeoutRef.current) clearTimeout(lightHintTimeoutRef.current);
      if (exitTimeoutRef.current) clearTimeout(exitTimeoutRef.current);
      if (!finishedRef.current) stopSound();
    };
  }, [useVideo, company, meta.durationMs, soundEnabled, volume, triggerFinish]);

  // Custom video mode setup
  useEffect(() => {
    if (!useVideo) return;
    setLightHint(false);
    setVideoReady(false);
    const vid = videoRef.current;
    if (!vid) return;

    vid.muted = !soundEnabled;
    vid.volume = Math.max(0, Math.min(1, volume));

    autoTimeoutRef.current = window.setTimeout(() => {
      triggerFinish(false);
    }, 25000);

    try {
      const playPromise = vid.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {
          setUseVideo(false);
        });
      }
    } catch {
      setUseVideo(false);
    }

    return () => {
      if (autoTimeoutRef.current) clearTimeout(autoTimeoutRef.current);
      if (exitTimeoutRef.current) clearTimeout(exitTimeoutRef.current);
      if (videoFadeRafRef.current !== null) cancelAnimationFrame(videoFadeRafRef.current);
    };
  }, [useVideo, soundEnabled, volume, triggerFinish]);

  // Keyboard skip
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      triggerFinish(true);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [triggerFinish]);

  // Gamepad skip (brief 280ms grace period so launch button press doesn't skip frame 1)
  useEffect(() => {
    let active = true;
    const mountTs = performance.now();

    const poll = () => {
      if (!active || finishedRef.current) return;
      if (performance.now() - mountTs > 280) {
        const gps = navigator.getGamepads ? navigator.getGamepads() : [];
        for (const gp of gps) {
          if (!gp) continue;
          if (gp.buttons.some((b) => b.pressed || b.value > 0.5)) {
            triggerFinish(true);
            return;
          }
        }
      }
      gamepadRafRef.current = requestAnimationFrame(poll);
    };

    gamepadRafRef.current = requestAnimationFrame(poll);
    return () => {
      active = false;
      if (gamepadRafRef.current) cancelAnimationFrame(gamepadRafRef.current);
    };
  }, [triggerFinish]);

  const exitClass = isExiting
    ? holdBlackOnFinish
      ? "console-boot--to-black"
      : "console-boot--exiting"
    : "";

  return (
    <aside
      ref={containerRef}
      className={`console-boot-container ${exitClass}`}
      onClick={() => triggerFinish(true)}
      role="dialog"
      aria-label={t("consoleBoot.ariaLabel", "Animación de arranque de consola")}
      aria-modal="true"
    >
      <div className="console-boot-stage">
        {useVideo && videoSrc ? (
          <video
            ref={videoRef}
            className={`console-boot-video console-boot-video--${videoFit} ${
              videoReady ? "is-ready" : ""
            }`}
            src={videoSrc}
            playsInline
            onPlaying={() => setVideoReady(true)}
            onEnded={() => triggerFinish(false)}
            onError={() => setUseVideo(false)}
          />
        ) : (
          <canvas ref={canvasRef} className="console-boot-canvas" aria-hidden="true" />
        )}

        <div
          className={`console-boot-skip-hint ${
            lightHint ? "console-boot-skip-hint--light" : ""
          }`}
        >
          <span className="console-boot-skip-badge">{t("splash.skip")}</span>
          <span>{t("consoleBoot.toSkip", "para saltar")}</span>
        </div>
      </div>
    </aside>
  );
};

export default ConsoleBootScreen;
