// Shared Cinema Post-Processing & 4K Performance Helpers for Intro Canvases
// - Cached 128x128 anti-banding micro film grain pattern (zero per-frame allocation)
// - Adaptive optical perimeter vignette (dark cinema & light studio modes)
// - Cached tracked typography measurements for smooth 60/120 FPS at 4K

export interface TrackedGlyphMetric {
  ch: string;
  w: number;
  idx: number;
}

export interface MeasuredTrackedWord {
  glyphs: TrackedGlyphMetric[];
  rawWidth: number;
}

const grainPatternCache = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>();
const textMetricsCache = new Map<string, MeasuredTrackedWord>();
const MAX_TEXT_CACHE = 128;

/**
 * Generates (once per rendering context) a subtle 128x128 monochrome noise tile
 * to eliminate 8-bit gradient color banding on dark/OLED displays and add organic cinema texture.
 */
function getFilmGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (grainPatternCache.has(ctx)) {
    return grainPatternCache.get(ctx) ?? null;
  }

  try {
    if (typeof document === "undefined") {
      grainPatternCache.set(ctx, null);
      return null;
    }
    const size = 128;
    const tile = document.createElement("canvas");
    tile.width = size;
    tile.height = size;
    const tctx = tile.getContext("2d");
    if (!tctx) {
      grainPatternCache.set(ctx, null);
      return null;
    }
    const img = tctx.createImageData(size, size);
    const data = img.data;
    // Fast deterministic LCG so grain texture is crisp and reproducible
    let seed = 0x9e3779b9;
    for (let i = 0; i < data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const v = (seed >>> 24) & 0xff;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
    tctx.putImageData(img, 0, 0);
    const pattern = ctx.createPattern(tile, "repeat");
    grainPatternCache.set(ctx, pattern);
    return pattern;
  } catch {
    grainPatternCache.set(ctx, null);
    return null;
  }
}

/**
 * Applies a subtle optical vignette + anti-banding micro film grain pass over the completed frame.
 */
export function applyCinemaPostFx(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: {
    lightMode?: boolean;
    vignetteStrength?: number;
    grainAlpha?: number;
    frameTick?: number;
  } = {}
): void {
  const {
    lightMode = false,
    vignetteStrength = lightMode ? 0.12 : 0.48,
    grainAlpha = lightMode ? 0.016 : 0.026,
    frameTick = 0,
  } = options;

  const cx = width / 2;
  const cy = height / 2;

  // 1. Optical Perimeter Vignette
  if (vignetteStrength > 0.005) {
    const innerR = Math.min(width, height) * 0.34;
    const outerR = Math.hypot(cx, cy) * 1.06;
    const vig = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
    if (lightMode) {
      vig.addColorStop(0, "rgba(15,23,42,0)");
      vig.addColorStop(0.75, `rgba(15,23,42,${vignetteStrength * 0.25})`);
      vig.addColorStop(1, `rgba(15,23,42,${vignetteStrength})`);
    } else {
      vig.addColorStop(0, "rgba(0,0,0,0)");
      vig.addColorStop(0.68, `rgba(0,0,0,${vignetteStrength * 0.32})`);
      vig.addColorStop(1, `rgba(0,0,0,${vignetteStrength})`);
    }
    ctx.save();
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 2. Micro Film Grain (anti-banding dithering; shifts subtly every ~2 frames)
  if (grainAlpha > 0.002) {
    const pattern = getFilmGrainPattern(ctx);
    if (pattern) {
      const step = Math.floor(frameTick * 0.5);
      const ox = (step * 37) % 128;
      const oy = (step * 61) % 128;
      ctx.save();
      ctx.globalAlpha = grainAlpha;
      ctx.globalCompositeOperation = lightMode ? "multiply" : "overlay";
      ctx.translate(-ox, -oy);
      ctx.fillStyle = pattern;
      ctx.fillRect(ox, oy, width, height);
      ctx.restore();
    }
  }
}

/**
 * Caches individual glyph widths for a word + font spec so 60/120fps render loops
 * avoid repeated per-character ctx.measureText() calls.
 */
export function measureTrackedWordCached(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: string
): MeasuredTrackedWord {
  const cacheKey = `${font}::${text}`;
  const existing = textMetricsCache.get(cacheKey);
  if (existing) return existing;

  ctx.font = font;
  const chars = text.split("");
  const glyphs: TrackedGlyphMetric[] = [];
  let rawWidth = 0;
  for (let i = 0; i < chars.length; i++) {
    const w = ctx.measureText(chars[i]).width;
    glyphs.push({ ch: chars[i], w, idx: i });
    rawWidth += w;
  }

  const result: MeasuredTrackedWord = { glyphs, rawWidth };
  if (textMetricsCache.size >= MAX_TEXT_CACHE) {
    textMetricsCache.clear();
  }
  textMetricsCache.set(cacheKey, result);
  return result;
}
