import React, { useEffect, useState, useRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { playBootSound } from "../lib/bootSound";
import { applyCinemaPostFx, measureTrackedWordCached } from "../lib/cinemaPostFx";
import "./SplashScreen.css";

export const SPLASH_ANIMATION_MS = 3150;
export const SPLASH_AUTO_FINISH_MS = 3250;
export const SPLASH_EXIT_MS = 400;

interface Props {
  soundEnabled?: boolean;
  volume?: number;
  onFinish: () => void;
}

type RGB = [number, number, number];

interface ThemePalette {
  bg: string;
  hex: string;
  light: string;
  mid: string;
  deep: string;
  alt: string;
  rgb: RGB;
  altRgb: RGB;
  lightRgb: RGB;
}

const THEME_PALETTES: Record<string, ThemePalette> = {
  gold: {
    bg: "#07080e",
    hex: "#f59e0b",
    light: "#fef3c7",
    mid: "#fbbf24",
    deep: "#92400e",
    alt: "#ea580c",
    rgb: [245, 158, 11],
    altRgb: [234, 88, 12],
    lightRgb: [254, 243, 199],
  },
  arcade: {
    bg: "#050710",
    hex: "#00f0ff",
    light: "#cffafe",
    mid: "#38bdf8",
    deep: "#0369a1",
    alt: "#a855f7",
    rgb: [0, 240, 255],
    altRgb: [168, 85, 247],
    lightRgb: [207, 250, 254],
  },
  console: {
    bg: "#060a16",
    hex: "#3b82f6",
    light: "#dbeafe",
    mid: "#60a5fa",
    deep: "#1e3a8a",
    alt: "#06b6d4",
    rgb: [59, 130, 246],
    altRgb: [6, 182, 212],
    lightRgb: [219, 234, 254],
  },
  snes: {
    bg: "#0a0b13",
    hex: "#818cf8",
    light: "#ede9fe",
    mid: "#a5b4fc",
    deep: "#3730a3",
    alt: "#c084fc",
    rgb: [129, 140, 248],
    altRgb: [192, 132, 252],
    lightRgb: [237, 233, 254],
  },
  crimson: {
    bg: "#0a0709",
    hex: "#e50914",
    light: "#fee2e2",
    mid: "#f87171",
    deep: "#7f1d1d",
    alt: "#f97316",
    rgb: [229, 9, 20],
    altRgb: [249, 115, 22],
    lightRgb: [254, 226, 226],
  },
};

interface Tower {
  x: number;
  z: number;
  y: number;
  w: number;
  h: number;
}

interface CrystalArm {
  tx: number;
  ty: number;
  tz: number;
  sx: number;
  sy: number;
  sz: number;
  delay: number;
}

interface OrbitalMote {
  a: number;
  r: number;
  y: number;
  speed: number;
  size: number;
}

interface PrismaticRibbon {
  norm: number;
  baseW: number;
  zSpeed: number;
  delay: number;
  tone: number;
  alpha: number;
}

interface Ember {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
}

interface FusionScene {
  towers: Tower[];
  arms: CrystalArm[];
  orbs: OrbitalMote[];
  ribbons: PrismaticRibbon[];
  embers: Ember[];
}

const FONT_STACK = "'Space Grotesk Variable', 'Space Grotesk', system-ui, -apple-system, 'Segoe UI', sans-serif";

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
const easeSpring = (t: number) => {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 1 - Math.exp(-7.2 * t) * Math.cos(10.2 * t);
};
const rgba = (rgb: RGB, a: number) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${clamp(a)})`;

function resolveThemePalette(el: HTMLElement | null): ThemePalette {
  const themedAncestor = el?.closest("[data-theme]") as HTMLElement | null;
  const themeKey = themedAncestor?.getAttribute("data-theme") ?? "";
  if (themeKey && THEME_PALETTES[themeKey]) {
    return THEME_PALETTES[themeKey];
  }
  return THEME_PALETTES.gold;
}

function createFusionScene(): FusionScene {
  const towers: Tower[] = Array.from({ length: 24 }, (_, i) => {
    const angle = (i / 24) * Math.PI * 2 + (Math.random() - 0.5) * 0.16;
    const dist = 2.7 + (i % 3) * 1.05 + Math.random() * 0.55;
    return {
      x: Math.cos(angle) * dist,
      z: Math.sin(angle) * dist,
      y: -0.3 + (Math.random() - 0.5) * 0.85,
      w: 0.17 + Math.random() * 0.13,
      h: 1.2 + Math.random() * 1.6,
    };
  });

  const arms: CrystalArm[] = [
    { tx: 0,     ty: 0,     tz: 0, sx: 0,    sy: 0,    sz: -2.8, delay: 0.04 },
    { tx: 0,     ty: -0.60, tz: 0, sx: -1.6, sy: -2.2, sz: -1.3, delay: 0.08 },
    { tx: 0,     ty: 0.60,  tz: 0, sx: 1.6,  sy: 2.2,  sz: -1.2, delay: 0.11 },
    { tx: -0.60, ty: 0,     tz: 0, sx: -2.6, sy: 0.8,  sz: -1.5, delay: 0.14 },
    { tx: 0.60,  ty: 0,     tz: 0, sx: 2.6,  sy: -0.8, sz: -1.4, delay: 0.17 },
  ];

  const orbs: OrbitalMote[] = Array.from({ length: 38 }, (_, i) => ({
    a: (i / 38) * Math.PI * 2,
    r: 1.3 + Math.random() * 2.1,
    y: (Math.random() - 0.5) * 1.35,
    speed: 1.7 + Math.random() * 1.5,
    size: 1.2 + Math.random() * 2.1,
  }));

  const rCount = 72;
  const ribbons: PrismaticRibbon[] = Array.from({ length: rCount }, (_, i) => {
    const norm = (i / (rCount - 1)) * 2 - 1;
    const absN = Math.abs(norm);
    return {
      norm,
      baseW: 1.1 + Math.pow(absN, 1.35) * 7.2 + Math.random() * 2.2,
      zSpeed: 0.78 + absN * 0.95 + Math.random() * 0.42,
      delay: absN * 0.12 + Math.random() * 0.035,
      tone: Math.random(),
      alpha: 0.28 + (1 - absN * 0.32) * 0.72,
    };
  });

  const embers: Ember[] = Array.from({ length: 48 }, () => ({
    x: (Math.random() - 0.5) * 1.18,
    y: (Math.random() - 0.5) * 1.05,
    vx: (Math.random() - 0.5) * 0.07,
    vy: -0.05 - Math.random() * 0.14,
    r: 0.85 + Math.random() * 2.1,
    phase: Math.random() * Math.PI * 2,
  }));

  return { towers, arms, orbs, ribbons, embers };
}

function project3D(x: number, y: number, z: number, fov: number, cx: number, cy: number) {
  const depth = Math.max(0.25, z);
  const scale = fov / depth;
  return { x: cx + x * scale, y: cy + y * scale, s: scale, z: depth };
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
  theme: ThemePalette,
  alpha: number,
  solidStrength = 0.82,
  energyBoost = 0
) {
  if (alpha <= 0.008) return;
  const [hx, hy, hz] = half;
  const localVerts: Array<[number, number, number]> = [
    [-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz],
    [-hx, -hy, hz],  [hx, -hy, hz],  [hx, hy, hz],  [-hx, hy, hz],
  ];
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);
  const cosX = Math.cos(rotX);
  const sinX = Math.sin(rotX);

  const world = localVerts.map(([vx, vy, vz]) => {
    const x1 = vx * cosY - vz * sinY;
    const z1 = vx * sinY + vz * cosY;
    const y2 = vy * cosX - z1 * sinX;
    const z2 = vy * sinX + z1 * cosX;
    return [x1 + center[0], y2 + center[1], z2 + center[2] + camZ] as [number, number, number];
  });

  const faces: Array<{ idx: [number, number, number, number]; n: [number, number, number] }> = [
    { idx: [0, 1, 2, 3], n: [0, 0, -1] },
    { idx: [5, 4, 7, 6], n: [0, 0, 1] },
    { idx: [4, 0, 3, 7], n: [-1, 0, 0] },
    { idx: [1, 5, 6, 2], n: [1, 0, 0] },
    { idx: [4, 5, 1, 0], n: [0, -1, 0] },
    { idx: [3, 2, 6, 7], n: [0, 1, 0] },
  ];

  const lx = -0.45;
  const ly = -0.72;
  const lz = -0.52;

  const sorted = faces
    .map((f) => {
      const [nx, ny, nz] = f.n;
      const nx1 = nx * cosY - nz * sinY;
      const nz1 = nx * sinY + nz * cosY;
      const ny2 = ny * cosX - nz1 * sinX;
      const nz2 = ny * sinX + nz1 * cosX;
      const avgZ = (world[f.idx[0]][2] + world[f.idx[1]][2] + world[f.idx[2]][2] + world[f.idx[3]][2]) / 4;
      const light = clamp(nx1 * lx + ny2 * ly + nz2 * lz, 0, 1);
      return { idx: f.idx, avgZ, light };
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

    const spec = clamp(Math.pow(f.light, 2.0) + energyBoost * 0.85, 0, 1);
    const r = Math.round(lerp(theme.rgb[0] * 0.48, 255, spec * 0.78));
    const g = Math.round(lerp(theme.rgb[1] * 0.48, 255, spec * 0.78));
    const b = Math.round(lerp(theme.rgb[2] * 0.48, 255, spec * 0.78));
    ctx.fillStyle = `rgba(${r},${g},${b},${clamp(
      alpha * solidStrength * (0.3 + f.light * 0.54 + energyBoost * 0.3)
    )})`;
    ctx.fill();

    ctx.strokeStyle = rgba(theme.lightRgb, alpha * (0.24 + spec * 0.7));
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
  angle: number
) {
  if (alpha <= 0.01 || radius <= 0.5) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = clamp(alpha);

  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 0.72);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(0.35, color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.72, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  for (let i = 0; i < 2; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2);
    ctx.beginPath();
    ctx.moveTo(-radius, 0);
    ctx.quadraticCurveTo(0, -radius * 0.075, radius, 0);
    ctx.quadraticCurveTo(0, radius * 0.075, -radius, 0);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function measureBrand(ctx: CanvasRenderingContext2D, fontSize: number, letterSpacing = 0.062) {
  const font = `900 ${fontSize}px ${FONT_STACK}`;
  const sp = fontSize * letterSpacing;
  const word = measureTrackedWordCached(ctx, "NEWGAME", font);
  const plus = measureTrackedWordCached(ctx, "+", font);
  const wordW = word.rawWidth + sp * (word.glyphs.length - 1);
  const plusW = plus.rawWidth;
  const gap = sp * 0.55;
  const totalW = wordW + gap + plusW;

  const positions: Array<{ ch: string; x: number; w: number; idx: number }> = [];
  let x = -totalW / 2;
  for (const g of word.glyphs) {
    positions.push({ ch: g.ch, x: x + g.w / 2, w: g.w, idx: g.idx });
    x += g.w + sp;
  }
  const plusX = x - sp + gap + plusW / 2;
  return { positions, plusX, plusW, totalW };
}

function renderCinemaMonolith(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  p: number,
  theme: ThemePalette,
  scene: FusionScene,
  idleSec = 0,
  frameTick = 0
) {
  const cx = width / 2;
  const cy = height / 2;
  const fontSize = clamp(width * 0.072, 42, 108);
  const fov = Math.min(width, height) * 1.14;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, width, height);

  // Synced dual cinema camera micro-shake ("TA-" @ 0.225, "-DUM!" @ 0.320)
  const hit1 = clamp(1 - Math.abs(p - 0.225) / 0.038);
  const hit2 = clamp(1 - Math.abs(p - 0.32) / 0.062);
  const shakeAmt = hit1 * 2.4 + hit2 * 4.8;
  const shakeX = shakeAmt > 0.04 ? Math.sin(p * 460) * shakeAmt : 0;
  const shakeY = shakeAmt > 0.04 ? Math.cos(p * 410) * shakeAmt * 0.65 : 0;

  ctx.save();
  ctx.translate(shakeX, shakeY);

  // Volumetric nebula backlight surging on the "-DUM!" prismatic burst
  const burstPulse = Math.exp(-Math.pow((p - 0.34) * 7.5, 2));
  const envGlow = smoothstep(0.0, 0.25, p) * (0.78 + burstPulse * 0.75);
  const bgGrad = ctx.createRadialGradient(
    cx - Math.cos(p * 2.4) * width * 0.1,
    cy - Math.sin(p * 2.0) * height * 0.08,
    12,
    cx,
    cy,
    width * 0.64
  );
  bgGrad.addColorStop(0, rgba(theme.rgb, 0.26 * envGlow));
  bgGrad.addColorStop(0.42, rgba(theme.altRgb, 0.1 * envGlow));
  bgGrad.addColorStop(1, "rgba(6,7,12,0)");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(-16, -16, width + 32, height + 32);

  // Subtle mirror floor haze (oversized horizontally/bottom to stay seamless during micro-shake)
  const floorTop = cy + height * 0.14;
  const floor = ctx.createLinearGradient(0, floorTop, 0, height + 20);
  floor.addColorStop(0, "rgba(6,7,12,0)");
  floor.addColorStop(0.55, rgba(theme.rgb, 0.065 * envGlow));
  floor.addColorStop(1, "rgba(3,4,8,0.88)");
  ctx.fillStyle = floor;
  ctx.fillRect(-16, floorTop, width + 32, height - floorTop + 20);

  // Layer 1: 3D Crystal Cathedral Monoliths (continue gentle idle orbit during exit fade)
  const camOrbit = lerp(-0.48, 0.78, easeInOutCubic(p)) + idleSec * 0.14;
  const camDist = lerp(6.8, 4.1, easeOutQuart(clamp(p / 0.75)));
  const cathedralA = smoothstep(0.0, 0.18, p) * (1 - smoothstep(0.68, 0.96, p) * 0.62);

  const rotatedTowers = scene.towers
    .map((t) => ({
      ...t,
      rx: t.x * Math.cos(camOrbit) - t.z * Math.sin(camOrbit),
      rz: t.x * Math.sin(camOrbit) + t.z * Math.cos(camOrbit),
    }))
    .sort((a, b) => b.rz - a.rz);

  for (const t of rotatedTowers) {
    const zW = t.rz + camDist;
    if (zW < 1.1) continue;
    const depthFade = clamp(1 - (zW - 1.5) / 8.8);
    const a = depthFade * (0.5 + burstPulse * 0.3) * cathedralA;
    const refl = project3D(t.rx, t.y + t.h * 0.56, zW, fov, cx, cy);
    const reflW = t.w * refl.s;
    const reflH = Math.max(4, t.h * refl.s * 0.42);
    const reflGrad = ctx.createLinearGradient(refl.x, refl.y, refl.x, refl.y + reflH);
    reflGrad.addColorStop(0, rgba(theme.rgb, a * 0.14));
    reflGrad.addColorStop(0.45, rgba(theme.rgb, a * 0.04));
    reflGrad.addColorStop(1, rgba(theme.rgb, 0));
    ctx.fillStyle = reflGrad;
    ctx.fillRect(refl.x - reflW * 0.5, refl.y, reflW, reflH);
    drawShadedBox3D(
      ctx,
      [t.rx, t.y, t.rz],
      [t.w * 0.5, t.h * 0.5, t.w * 0.5],
      0.11,
      camOrbit * 0.65,
      camDist,
      fov,
      cx,
      cy,
      theme,
      a,
      0.54,
      burstPulse * 0.55
    );
  }

  // Layer 2: Orbital Light Trails Spiraling Into Center (0..0.38)
  const orbConv = easeInOutCubic(clamp(p / 0.28));
  const orbA = smoothstep(0.0, 0.08, p) * (1 - smoothstep(0.26, 0.38, p));
  if (orbA > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const o of scene.orbs) {
      const rad = lerp(o.r, 0.05, orbConv);
      const ang = o.a + p * o.speed * 5.2;
      const oy = o.y * (1 - orbConv * 0.88);
      const pt = project3D(Math.cos(ang) * rad, oy, Math.sin(ang) * rad + 3.2, fov, cx, cy);
      const ptPrev = project3D(
        Math.cos(ang - 0.24) * rad,
        oy,
        Math.sin(ang - 0.24) * rad + 3.2,
        fov,
        cx,
        cy
      );
      ctx.strokeStyle = rgba(theme.lightRgb, orbA * 0.52);
      ctx.lineWidth = Math.max(0.9, o.size * 0.85);
      ctx.beginPath();
      ctx.moveTo(ptPrev.x, ptPrev.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      ctx.fillStyle = rgba(theme.lightRgb, orbA * 0.92);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, o.size * 0.72, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Layer 3: 72 Perspective Prismatic Cinema Ribbons Bursting Out of 3D '+' (0.29..0.80)
  if (p > 0.29 && p < 0.8) {
    const t = clamp((p - 0.29) / 0.49);
    const masterFade = smoothstep(0.0, 0.1, t) * (1 - smoothstep(0.56, 1.0, t));
    const widthFactor = width / 640;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const r of scene.ribbons) {
      const rt = clamp((t - r.delay) / (1 - r.delay));
      if (rt <= 0) continue;
      const persp = Math.pow(easeOutQuart(rt), 0.9) + Math.pow(rt, 2.5) * 0.7;
      const x = cx + r.norm * persp * width * 0.76 * r.zSpeed;
      const w = r.baseW * widthFactor * (0.6 + persp * 3.9);
      const h = height * (0.44 + persp * 1.18);

      const colA = r.tone < 0.28 ? theme.light : r.tone < 0.72 ? theme.hex : theme.alt;
      const colB = r.tone < 0.5 ? theme.mid : theme.deep;

      const grad = ctx.createLinearGradient(x, cy - h / 2, x, cy + h / 2);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(0.22, colB);
      grad.addColorStop(0.46, colA);
      grad.addColorStop(0.5, "#ffffff");
      grad.addColorStop(0.54, colA);
      grad.addColorStop(0.78, colB);
      grad.addColorStop(1, "rgba(0,0,0,0)");

      const centerClear =
        smoothstep(0.3, 0.68, t) * (1 - clamp(Math.abs(x - cx) / (width * 0.38)));
      const baseAlpha = clamp(masterFade * r.alpha * (1 - centerClear * 0.88));
      ctx.fillStyle = grad;
      // Soft outer volumetric glow + narrower bright optical core (avoids hard flat bar edges)
      ctx.globalAlpha = baseAlpha * 0.18;
      ctx.fillRect(x - w * 0.65, cy - h / 2, w * 1.3, h);
      ctx.globalAlpha = baseAlpha * 0.36;
      ctx.fillRect(x - w * 0.24, cy - h / 2, w * 0.48, h);
    }
    ctx.restore();
  }

  // Radial Shockwave Ring on "-DUM!" burst (0.305..0.585)
  const shockT = clamp((p - 0.305) / 0.28);
  if (shockT > 0 && shockT < 1) {
    const sr = easeOutExpo(shockT) * width * 0.54;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = rgba(theme.lightRgb, (1 - shockT) * 0.82);
    ctx.lineWidth = lerp(6, 0.8, shockT);
    ctx.shadowColor = theme.hex;
    ctx.shadowBlur = 26;
    ctx.beginPath();
    ctx.arc(cx, cy, sr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Rising Cinema Bokeh Embers (0.33..1.0)
  if (p > 0.33) {
    const ea = smoothstep(0.33, 0.52, p);
    const scaleR = clamp(width / 800, 0.85, 1.8);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const e of scene.embers) {
      const dt = p - 0.33 + idleSec * 0.28;
      const ex = cx + (e.x + e.vx * dt) * width * 0.54;
      const ey = cy + (e.y + e.vy * dt) * height * 0.56;
      const tw = 0.38 + 0.62 * Math.sin((p + idleSec * 0.4) * 14 + e.phase);
      ctx.fillStyle = rgba(theme.lightRgb, ea * tw * 0.46);
      ctx.beginPath();
      ctx.arc(ex, ey, e.r * scaleR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Layer 4: Hero 5-Piece 3D Crystal '+' Core -> Charges -> Glides to Logo Handoff
  const trackT = easeOutExpo(clamp((p - 0.48) / 0.36));
  const layout = measureBrand(ctx, fontSize, lerp(0.16, 0.06, trackT));
  const finalLayout = measureBrand(ctx, fontSize, 0.06);

  const glideT = easeInOutCubic(clamp((p - 0.49) / 0.23));
  const heroX = lerp(cx, cx + finalLayout.plusX, glideT);
  const heroY = lerp(cy, cy - fontSize * 0.03, glideT);
  const burstScale = 1 + burstPulse * 0.24;
  // Scale the 3D crystal '+' cleanly to match the exact 2D '+' proportions at any viewport size
  const targetCrystalScale = (fontSize * 0.54) / Math.max(120, fov * 0.42);
  const heroScale = lerp(1.02, targetCrystalScale, glideT) * burstScale;
  const heroAlpha = smoothstep(0.02, 0.11, p) * (1 - smoothstep(0.67, 0.76, p));

  if (heroAlpha > 0.01) {
    const rotY = lerp(-Math.PI * 1.2, 0, easeOutQuart(clamp(p / 0.44)));
    const rotX = lerp(0.58, 0, easeOutQuart(clamp(p / 0.44)));
    const camZHero = 4.15 / Math.max(0.22, heroScale);
    const coreCharge = smoothstep(0.22, 0.31, p) * (1 - smoothstep(0.32, 0.46, p));

    const auraR = Math.max(24, Math.min(width, height) * 0.26 * heroScale);
    const ca = ctx.createRadialGradient(heroX, heroY, 2, heroX, heroY, auraR);
    ca.addColorStop(0, `rgba(255,255,255,${heroAlpha * (0.28 + coreCharge * 0.55)})`);
    ca.addColorStop(0.4, rgba(theme.rgb, heroAlpha * (0.35 + coreCharge * 0.45)));
    ca.addColorStop(1, "rgba(0,0,0,0)");
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = ca;
    ctx.beginPath();
    ctx.arc(heroX, heroY, auraR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const blocks = scene.arms
      .map((arm) => {
        const at = easeSpring(clamp((p - arm.delay) / 0.22));
        const x = lerp(arm.sx, arm.tx, at);
        const y = lerp(arm.sy, arm.ty, at);
        const z = lerp(arm.sz, arm.tz, at);
        const rx = x * Math.cos(rotY) - z * Math.sin(rotY);
        const rz = x * Math.sin(rotY) + z * Math.cos(rotY);
        const ry = y * Math.cos(rotX) - rz * Math.sin(rotX);
        const rz2 = y * Math.sin(rotX) + rz * Math.cos(rotX);
        return { rx, ry, rz: rz2, at };
      })
      .sort((a, b) => b.rz - a.rz);

    for (const b of blocks) {
      if (b.at <= 0.01) continue;
      drawShadedBox3D(
        ctx,
        [b.rx, b.ry, b.rz],
        [0.29, 0.29, 0.29],
        rotX,
        rotY,
        camZHero,
        fov,
        heroX,
        heroY,
        theme,
        heroAlpha * clamp(b.at * 1.5),
        0.94,
        coreCharge
      );
    }
  }

  // Layer 5: Anamorphic Lens Flare (closes cleanly before the final metallic sheen) + Wordmark
  const flareT = clamp((p - 0.44) / 0.26);
  if (flareT > 0 && flareT < 1) {
    const fa = Math.sin(flareT * Math.PI);
    const fw = width * (0.22 + 0.88 * easeOutExpo(flareT));
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const fg = ctx.createLinearGradient(cx - fw / 2, cy, cx + fw / 2, cy);
    fg.addColorStop(0, "rgba(0,0,0,0)");
    fg.addColorStop(0.3, rgba(theme.rgb, fa * 0.58));
    fg.addColorStop(0.5, `rgba(255,255,255,${fa * 0.95})`);
    fg.addColorStop(0.7, rgba(theme.rgb, fa * 0.58));
    fg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.shadowColor = theme.hex;
    ctx.shadowBlur = 14;
    ctx.fillStyle = fg;
    ctx.fillRect(cx - fw / 2, cy - 1, fw, 2);
    ctx.restore();
  }

  if (p > 0.48) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `900 ${fontSize}px ${FONT_STACK}`;

    for (const item of layout.positions) {
      const distCenter = Math.abs(item.idx - 3);
      const lt = clamp((p - (0.5 + distCenter * 0.028)) / 0.24);
      if (lt <= 0) continue;
      const e = easeOutExpo(lt);
      ctx.save();
      ctx.translate(item.x, lerp(14, 0, e));
      ctx.scale(lerp(0.84, 1.0, e), lerp(0.84, 1.0, e));
      ctx.globalAlpha = easeOutQuart(lt);

      const lg = ctx.createLinearGradient(0, -fontSize * 0.55, 0, fontSize * 0.55);
      lg.addColorStop(0, "#ffffff");
      lg.addColorStop(0.55, "#e2e8f0");
      lg.addColorStop(1, "#94a3b8");
      ctx.shadowColor = "rgba(0,0,0,0.88)";
      ctx.shadowBlur = 24;
      ctx.fillStyle = lg;
      ctx.fillText(item.ch, 0, 0);

      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 0.8;
      ctx.strokeText(item.ch, 0, 0);
      ctx.restore();
    }

    // Seamless 2D '+' lockup taking over from the gliding 3D crystal '+'
    const plusA = smoothstep(0.66, 0.75, p);
    if (plusA > 0) {
      ctx.save();
      ctx.translate(finalLayout.plusX, -fontSize * 0.03);
      ctx.globalAlpha = plusA;
      ctx.shadowColor = theme.hex;
      ctx.shadowBlur = 32;
      ctx.fillStyle = theme.hex;
      ctx.fillText("+", 0, 0);
      ctx.fillStyle = theme.light;
      ctx.globalAlpha = plusA * 0.55;
      ctx.fillText("+", 0, 0);
      ctx.restore();

      // Precision 4-point star glint on top-right of '+'
      const glintT = clamp((p - 0.69) / 0.24);
      if (glintT > 0 && glintT < 1) {
        drawStarGlint(
          ctx,
          finalLayout.plusX + finalLayout.plusW * 0.26,
          -fontSize * 0.24,
          Math.sin(glintT * Math.PI) * fontSize * 0.52,
          Math.sin(glintT * Math.PI),
          theme.light,
          glintT * 1.1
        );
      }
    }

    // Brushed-metal diagonal shimmer sweep clipped strictly to letter glyphs (no background box)
    if (p > 0.74 && p < 0.96) {
      const sw = clamp((p - 0.74) / 0.22);
      const sx = lerp(-finalLayout.totalW * 0.62, finalLayout.totalW * 0.62, easeInOutCubic(sw));
      const peak = Math.sin(sw * Math.PI) * 0.5;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.shadowBlur = 0;

      for (const item of layout.positions) {
        const distCenter = Math.abs(item.idx - 3);
        const lt = clamp((p - (0.5 + distCenter * 0.028)) / 0.24);
        if (lt <= 0) continue;
        const e = easeOutExpo(lt);
        const sc = lerp(0.84, 1.0, e);
        const localSx = (sx - item.x) / sc;
        ctx.save();
        ctx.translate(item.x, lerp(14, 0, e));
        ctx.scale(sc, sc);
        ctx.globalAlpha = easeOutQuart(lt);
        const sg = ctx.createLinearGradient(
          localSx - fontSize * 0.55,
          -fontSize * 0.5,
          localSx + fontSize * 0.55,
          fontSize * 0.5
        );
        sg.addColorStop(0, "rgba(255,255,255,0)");
        sg.addColorStop(0.5, `rgba(255,255,255,${peak})`);
        sg.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = sg;
        ctx.fillText(item.ch, 0, 0);
        ctx.restore();
      }

      if (plusA > 0) {
        const localPlusSx = sx - finalLayout.plusX;
        ctx.save();
        ctx.translate(finalLayout.plusX, -fontSize * 0.03);
        ctx.globalAlpha = plusA;
        const psg = ctx.createLinearGradient(
          localPlusSx - fontSize * 0.55,
          -fontSize * 0.5,
          localPlusSx + fontSize * 0.55,
          fontSize * 0.5
        );
        psg.addColorStop(0, "rgba(255,255,255,0)");
        psg.addColorStop(0.5, `rgba(255,255,255,${peak * 0.85})`);
        psg.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = psg;
        ctx.fillText("+", 0, 0);
        ctx.restore();
      }

      ctx.restore();
    }

    ctx.restore();
  }

  ctx.restore();

  // Cinema post-processing: anti-banding micro film grain + optical perimeter vignette
  applyCinemaPostFx(ctx, width, height, {
    lightMode: false,
    vignetteStrength: 0.44,
    grainAlpha: 0.024,
    frameTick,
  });
}

export const SplashScreen: React.FC<Props> = ({
  soundEnabled = true,
  volume = 0.4,
  onFinish,
}) => {
  const [isExiting, setIsExiting] = useState(false);
  const { t } = useTranslation();
  const containerRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const finishedRef = useRef(false);
  const exitTimeoutRef = useRef<number | null>(null);
  const autoFinishTimeoutRef = useRef<number | null>(null);
  const gamepadRafRef = useRef<number | null>(null);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;
  const initialSoundOptionsRef = useRef({ enabled: soundEnabled, volume });

  const handleFinish = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setIsExiting(true);

    exitTimeoutRef.current = window.setTimeout(() => {
      onFinishRef.current();
    }, SPLASH_EXIT_MS);
  }, []);

  // Trigger boot sound and automatic completion timer once per mount
  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const stopBootSound = playBootSound(initialSoundOptionsRef.current);

    autoFinishTimeoutRef.current = window.setTimeout(
      () => {
        handleFinish();
      },
      prefersReducedMotion ? 1400 : SPLASH_AUTO_FINISH_MS
    );

    return () => {
      if (autoFinishTimeoutRef.current) clearTimeout(autoFinishTimeoutRef.current);
      if (exitTimeoutRef.current) clearTimeout(exitTimeoutRef.current);
      if (gamepadRafRef.current) cancelAnimationFrame(gamepadRafRef.current);
      if (!finishedRef.current) stopBootSound();
    };
  }, [handleFinish]);

  // Cinema Monolith+ 60fps Canvas Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const theme = resolveThemePalette(container);
    const scene = createFusionScene();
    let width = Math.max(320, window.innerWidth || 1280);
    let height = Math.max(240, window.innerHeight || 720);
    let animRafId: number | null = null;
    let lastProgress = prefersReducedMotion ? 1 : 0;
    let lastIdleSec = 0;
    let frameTick = 0;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(320, rect.width || window.innerWidth || 1280);
      height = Math.max(240, rect.height || window.innerHeight || 720);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderCinemaMonolith(ctx, width, height, lastProgress, theme, scene, lastIdleSec, frameTick);
    };

    resize();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(resize);
      ro.observe(container);
    } else {
      window.addEventListener("resize", resize);
    }

    if (!prefersReducedMotion) {
      const startTs = performance.now();
      const tick = (ts: number) => {
        const elapsed = ts - startTs;
        const p = clamp(elapsed / SPLASH_ANIMATION_MS, 0, 1);
        const idleSec = Math.max(0, (elapsed - SPLASH_ANIMATION_MS) / 1000);
        lastProgress = p;
        lastIdleSec = idleSec;
        frameTick += 1;
        renderCinemaMonolith(ctx, width, height, p, theme, scene, idleSec, frameTick);
        // Keep subtle breathing motion alive until unmount (never freezes during exit fade)
        animRafId = requestAnimationFrame(tick);
      };
      animRafId = requestAnimationFrame(tick);
    }

    return () => {
      if (animRafId !== null) cancelAnimationFrame(animRafId);
      if (ro) ro.disconnect();
      else window.removeEventListener("resize", resize);
    };
  }, []);

  // Keyboard skip
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      handleFinish();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleFinish]);

  // Gamepad skip polling
  useEffect(() => {
    let active = true;

    const pollGamepad = () => {
      if (!active || finishedRef.current) return;

      const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (const gp of gamepads) {
        if (!gp) continue;
        const anyButtonPressed = gp.buttons.some((b) => b.pressed || b.value > 0.5);
        if (anyButtonPressed) {
          handleFinish();
          return;
        }
      }

      gamepadRafRef.current = requestAnimationFrame(pollGamepad);
    };

    gamepadRafRef.current = requestAnimationFrame(pollGamepad);

    return () => {
      active = false;
      if (gamepadRafRef.current) cancelAnimationFrame(gamepadRafRef.current);
    };
  }, [handleFinish]);

  return (
    <aside
      ref={containerRef}
      className={`splash-container ${isExiting ? "splash-exiting" : ""}`}
      onClick={handleFinish}
      role="dialog"
      aria-label="Pantalla de inicio"
      aria-modal="true"
    >
      <canvas ref={canvasRef} className="splash-canvas" aria-hidden="true" />

      <div className="splash-skip-hint">
        <span className="splash-skip-badge">{t("splash.skip")}</span>
        <span>para continuar</span>
      </div>
    </aside>
  );
};

export default SplashScreen;
