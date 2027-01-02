import { convertFileSrc } from "@tauri-apps/api/core";
import { getPlatformCompany } from "./platforms";
import { createSpatialAudioBus } from "./audioFx";

export type CompanyIntroKey =
  | "playstation"
  | "nintendo"
  | "sega"
  | "xbox"
  | "arcade"
  | "pc";

export interface CompanyIntroMeta {
  key: CompanyIntroKey;
  label: string;
  color: string;
  durationMs: number;
  coversEs: string;
  coversEn: string;
}

export const COMPANY_INTROS: CompanyIntroMeta[] = [
  {
    key: "playstation",
    label: "PlayStation",
    color: "#2563eb",
    durationMs: 3600,
    coversEs: "PS1 · PS2 · PS3 · PS4 · PSP · futuras",
    coversEn: "PS1 · PS2 · PS3 · PS4 · PSP · future",
  },
  {
    key: "nintendo",
    label: "Nintendo",
    color: "#e60012",
    durationMs: 3400,
    coversEs: "NES · SNES · N64 · NGC · Wii · GB/A · DS/3DS · Switch",
    coversEn: "NES · SNES · N64 · NGC · Wii · GB/A · DS/3DS · Switch",
  },
  {
    key: "sega",
    label: "SEGA",
    color: "#0284c7",
    durationMs: 3450,
    coversEs: "Mega Drive · SMS · Game Gear · Saturn · Dreamcast",
    coversEn: "Genesis · SMS · Game Gear · Saturn · Dreamcast",
  },
  {
    key: "xbox",
    label: "Xbox",
    color: "#16a34a",
    durationMs: 3650,
    coversEs: "Xbox · Xbox 360 · One · Series · futuras",
    coversEn: "Xbox · Xbox 360 · One · Series · future",
  },
  {
    key: "arcade",
    label: "Arcade",
    color: "#f59e0b",
    durationMs: 3500,
    coversEs: "MAME · Neo Geo · FBNeo · SNK · recreativas",
    coversEn: "MAME · Neo Geo · FBNeo · SNK · arcade",
  },
  {
    key: "pc",
    label: "PC",
    color: "#00a4ef",
    durationMs: 3300,
    coversEs: "Juegos de PC · Steam · independientes · custom",
    coversEn: "PC Games · Steam · indie · custom",
  },
];

export const COMPANY_INTRO_MAP: Record<CompanyIntroKey, CompanyIntroMeta> =
  COMPANY_INTROS.reduce((acc, item) => {
    acc[item.key] = item;
    return acc;
  }, {} as Record<CompanyIntroKey, CompanyIntroMeta>);

export const CONSOLE_INTRO_ENABLED_KEY = "newgameplus_console_intro_enabled";
export const CONSOLE_INTRO_VIDEOS_KEY = "newgameplus_console_intro_videos";
export const CONSOLE_INTRO_VIDEO_FIT_KEY = "newgameplus_console_intro_video_fit";

export type ConsoleIntroVideoFit = "contain" | "cover";

export function getConsoleIntroVideoFit(): ConsoleIntroVideoFit {
  if (typeof window === "undefined") return "contain";
  try {
    return localStorage.getItem(CONSOLE_INTRO_VIDEO_FIT_KEY) === "cover" ? "cover" : "contain";
  } catch {
    return "contain";
  }
}

export function setConsoleIntroVideoFit(fit: ConsoleIntroVideoFit): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CONSOLE_INTRO_VIDEO_FIT_KEY, fit);
  } catch {
    // Ignore storage errors
  }
}

export interface ConsoleIntroVideoConfig {
  companies: Partial<Record<CompanyIntroKey, string>>;
  platforms: Record<string, string>;
}

const EMPTY_VIDEO_CONFIG: ConsoleIntroVideoConfig = {
  companies: {},
  platforms: {},
};

export function isConsoleIntroEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(CONSOLE_INTRO_ENABLED_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setConsoleIntroEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CONSOLE_INTRO_ENABLED_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage quota errors
  }
}

export function getConsoleIntroVideos(): ConsoleIntroVideoConfig {
  if (typeof window === "undefined") return { companies: {}, platforms: {} };
  try {
    const raw = localStorage.getItem(CONSOLE_INTRO_VIDEOS_KEY);
    if (!raw) return { companies: {}, platforms: {} };
    const parsed = JSON.parse(raw) as Partial<ConsoleIntroVideoConfig>;
    return {
      companies: parsed.companies && typeof parsed.companies === "object" ? { ...parsed.companies } : {},
      platforms: parsed.platforms && typeof parsed.platforms === "object" ? { ...parsed.platforms } : {},
    };
  } catch {
    return { ...EMPTY_VIDEO_CONFIG, companies: {}, platforms: {} };
  }
}

function saveConsoleIntroVideos(config: ConsoleIntroVideoConfig): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CONSOLE_INTRO_VIDEOS_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors
  }
}

export function setCompanyIntroVideo(
  company: CompanyIntroKey,
  filePath: string | null
): ConsoleIntroVideoConfig {
  const cfg = getConsoleIntroVideos();
  if (filePath && filePath.trim()) {
    cfg.companies[company] = filePath.trim();
  } else {
    delete cfg.companies[company];
  }
  saveConsoleIntroVideos(cfg);
  return cfg;
}

export function setPlatformIntroVideo(
  platform: string,
  filePath: string | null
): ConsoleIntroVideoConfig {
  const key = platform.trim().toUpperCase();
  const cfg = getConsoleIntroVideos();
  if (!key) return cfg;
  if (filePath && filePath.trim()) {
    cfg.platforms[key] = filePath.trim();
  } else {
    delete cfg.platforms[key];
  }
  saveConsoleIntroVideos(cfg);
  return cfg;
}

export function getCompanyIntroKey(platform: string): CompanyIntroKey {
  const company = getPlatformCompany(platform).trim().toLowerCase();
  if (company.includes("playstation") || company.includes("sony")) return "playstation";
  if (company.includes("nintendo")) return "nintendo";
  if (company.includes("sega")) return "sega";
  if (company.includes("xbox") || company.includes("microsoft")) return "xbox";
  if (company.includes("arcade") || company.includes("snk")) return "arcade";
  return "pc";
}

export interface ResolvedBootIntro {
  company: CompanyIntroKey;
  platform: string;
  videoPath: string | null;
  videoSrc: string | null;
  videoSource: "platform" | "company" | null;
}

/**
 * Resolves which intro should play for a platform:
 *   1. Exact platform custom video (highest priority, e.g. PS2)
 *   2. Company custom video (e.g. PlayStation)
 *   3. Built-in procedural Company animation (videoSrc === null)
 */
export function resolveBootIntroForPlatform(
  platform: string,
  overrideCompany?: CompanyIntroKey
): ResolvedBootIntro {
  const platformKey = platform.trim().toUpperCase();
  const company = overrideCompany ?? getCompanyIntroKey(platformKey);
  const cfg = getConsoleIntroVideos();

  const platformPath = platformKey ? cfg.platforms[platformKey] : undefined;
  const companyPath = cfg.companies[company];

  let videoPath: string | null = null;
  let videoSource: "platform" | "company" | null = null;

  if (platformPath) {
    videoPath = platformPath;
    videoSource = "platform";
  } else if (companyPath) {
    videoPath = companyPath;
    videoSource = "company";
  }

  let videoSrc: string | null = null;
  if (videoPath) {
    try {
      videoSrc = convertFileSrc(videoPath);
    } catch {
      videoSrc = videoPath;
    }
  }

  return {
    company,
    platform: platformKey,
    videoPath,
    videoSrc,
    videoSource,
  };
}

export function getVideoFileBasename(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || filePath;
}

// =========================================================================
// Synthesized Web Audio Boot Soundscapes for the 6 Companies (100% offline)
// =========================================================================

let companyAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!companyAudioCtx) {
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AC) companyAudioCtx = new AC();
  }
  if (companyAudioCtx && companyAudioCtx.state === "suspended") {
    companyAudioCtx.resume().catch(() => {});
  }
  return companyAudioCtx;
}

export function playCompanyBootSound(
  company: CompanyIntroKey,
  options: { volume?: number; enabled?: boolean } = {}
): () => void {
  const noop = () => {};
  const { volume = 0.45, enabled = true } = options;
  if (!enabled || volume <= 0) return noop;

  const ctx = getAudioContext();
  if (!ctx) return noop;

  const now = ctx.currentTime;
  const reverbByCompany: Record<CompanyIntroKey, number> = {
    playstation: 0.42,
    xbox: 0.34,
    sega: 0.28,
    nintendo: 0.24,
    pc: 0.26,
    arcade: 0.18,
  };
  const bus = createSpatialAudioBus(ctx, volume, reverbByCompany[company] ?? 0.28);
  const nodes: AudioScheduledSourceNode[] = [];

  const tone = (
    type: OscillatorType,
    f0: number,
    f1: number,
    start: number,
    dur: number,
    peak: number,
    atk = 0.015,
    detune = 0,
    pan = 0,
    wetAmount = 1.0
  ) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    if (detune) o.detune.setValueAtTime(detune, now + start);
    o.frequency.setValueAtTime(f0, now + start);
    if (f1 !== f0) {
      o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + start + dur);
    }
    g.gain.setValueAtTime(0.0001, now + start);
    g.gain.linearRampToValueAtTime(peak, now + start + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
    o.connect(g);
    g.connect(bus.createPannedInput(pan, wetAmount));
    o.start(now + start);
    o.stop(now + start + dur + 0.05);
    nodes.push(o);
  };

  const whoosh = (
    start: number,
    dur: number,
    f0: number,
    f1: number,
    q: number,
    peak: number,
    pan = 0
  ) => {
    try {
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const flt = ctx.createBiquadFilter();
      flt.type = "bandpass";
      flt.Q.setValueAtTime(q, now + start);
      flt.frequency.setValueAtTime(f0, now + start);
      flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), now + start + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + start);
      g.gain.linearRampToValueAtTime(peak, now + start + dur * 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(bus.createPannedInput(pan, 0.8));
      src.start(now + start);
      src.stop(now + start + dur + 0.02);
      nodes.push(src);
    } catch {
      // Ignore Web Audio noise fallback errors
    }
  };

  if (company === "playstation") {
    // Cathedral breath + 4 stereo-panned sacred symbol chimes + deep vortex bloom + wide XMB shimmer
    whoosh(0.05, 1.4, 180, 1400, 1.9, 0.14, 0);
    const symPans = [-0.55, -0.18, 0.18, 0.55];
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      tone("triangle", f, f, 0.22 + i * 0.14, 0.65, 0.08, 0.01, 0, symPans[i], 1.0)
    );
    tone("sine", 92, 44, 1.08, 1.8, 0.62, 0.02, 0, 0, 0.22);
    whoosh(1.06, 1.35, 260, 2900, 2.1, 0.13, 0);
    [130.81, 196.0, 261.63, 329.63, 392.0, 523.25].forEach((f, i) =>
      tone(
        "sine",
        f,
        f * 1.004,
        1.1 + i * 0.06,
        2.35,
        0.15 - i * 0.015,
        0.32,
        i % 2 ? 5 : -5,
        i % 2 ? 0.36 : -0.36,
        1.0
      )
    );
    tone("sine", 1567.98, 1567.98, 2.45, 0.9, 0.06, 0.01, 0, 0.3, 1.0);
    tone("sine", 2093.0, 2093.0, 2.52, 0.8, 0.04, 0.01, 0, -0.3, 1.0);
  } else if (company === "nintendo") {
    // Timeless Nintendo signature: stereo marimba arpeggio -> crisp ba-ding pop -> bright major-9th studio bloom
    const hopPans = [-0.4, -0.14, 0.14, 0.4];
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      tone("triangle", f, f * 0.995, 0.14 + i * 0.15, 0.22, 0.15, 0.006, 0, hopPans[i], 0.7)
    );
    whoosh(0.75, 0.42, 700, 3200, 1.8, 0.1, 0);
    tone("sine", 130, 56, 1.0, 0.35, 0.48, 0.008, 0, 0, 0.2);
    tone("triangle", 987.77, 987.77, 1.0, 0.13, 0.16, 0.005, 0, -0.12, 0.8);
    tone("triangle", 1318.51, 1318.51, 1.12, 0.9, 0.18, 0.006, 0, 0.12, 0.95);
    tone("sine", 2637.02, 2637.02, 1.12, 0.72, 0.075, 0.006, 0, 0.24, 1.0);
    [261.63, 392.0, 523.25, 659.25, 783.99, 1174.66].forEach((f, i) =>
      tone("sine", f, f, 1.14 + i * 0.035, 1.75, 0.12 - i * 0.012, 0.03, 0, i % 2 ? 0.3 : -0.3, 0.9)
    );
    tone("sine", 2093.0, 2093.0, 2.38, 0.8, 0.055, 0.008, 0, 0.35, 1.0);
  } else if (company === "sega") {
    // Mach-5 stereo riser -> Sonic Boom sub-drop -> wide 16-bit FM choral brass chord
    tone("sawtooth", 70, 380, 0.06, 0.92, 0.07, 0.25, 0, -0.25, 0.7);
    whoosh(0.08, 0.98, 280, 4200, 2.4, 0.16, 0.2);
    tone("sine", 115, 38, 1.04, 1.45, 0.78, 0.01, 0, 0, 0.2);
    whoosh(1.04, 0.95, 480, 3200, 1.8, 0.14, 0);
    [146.83, 220.0, 293.66, 369.99, 440.0, 587.33].forEach((f, i) => {
      tone("sawtooth", f, f, 1.08 + i * 0.035, 1.95, 0.055, 0.03, i % 2 ? 8 : -8, i % 2 ? 0.45 : -0.45, 0.9);
      tone("triangle", f, f, 1.08 + i * 0.035, 1.95, 0.08, 0.03, i % 2 ? -4 : 4, i % 2 ? -0.3 : 0.3, 0.85);
    });
    tone("sine", 1760.0, 1760.0, 2.35, 0.75, 0.06, 0.008, 0, 0.35, 1.0);
  } else if (company === "xbox") {
    // Bio-plasma charging hum + stereo lightning crackles -> nuclear emerald sub-drop -> wide synth bloom
    tone("sawtooth", 55, 165, 0.05, 1.08, 0.065, 0.35, 0, 0, 0.65);
    whoosh(0.08, 1.1, 160, 2600, 3.0, 0.15, 0);
    [0.32, 0.56, 0.78, 0.94].forEach((t, i) =>
      whoosh(t, 0.06, 1800 + i * 600, 4600, 2.2, 0.12, i % 2 ? 0.55 : -0.55)
    );
    tone("sine", 110, 34, 1.16, 2.1, 0.88, 0.012, 0, 0, 0.18);
    tone("triangle", 220, 110, 1.16, 0.45, 0.25, 0.01, 0, 0, 0.4);
    whoosh(1.16, 1.25, 220, 3400, 1.9, 0.16, 0);
    [110.0, 164.81, 220.0, 277.18, 329.63, 440.0].forEach((f, i) =>
      tone(
        i % 2 ? "sawtooth" : "sine",
        f,
        f,
        1.2 + i * 0.04,
        2.15,
        i % 2 ? 0.048 : 0.13,
        0.09,
        i % 2 ? 6 : -6,
        i % 2 ? 0.42 : -0.42,
        1.0
      )
    );
    tone("sine", 1318.5, 1318.5, 2.55, 0.85, 0.055, 0.01, 0, 0.22, 1.0);
  } else if (company === "arcade") {
    // Coin-drop double ping -> punchy synth kick -> triumphant stereo Neo Geo / arcade brass fanfare
    tone("square", 987.77, 987.77, 0.12, 0.09, 0.1, 0.004, 0, -0.15, 0.45);
    tone("square", 1318.51, 1318.51, 0.21, 0.24, 0.11, 0.004, 0, 0.15, 0.55);
    tone("sine", 120, 42, 0.98, 0.4, 0.65, 0.008, 0, 0, 0.18);
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    const times = [1.02, 1.16, 1.3, 1.46, 1.66, 1.82];
    notes.forEach((f, i) => {
      const isLast = i === 5;
      tone("sawtooth", f, f, times[i], isLast ? 1.45 : 0.15, 0.075, 0.008, isLast ? 6 : 0, -0.28, 0.75);
      tone("sawtooth", f, f, times[i], isLast ? 1.45 : 0.15, 0.06, 0.008, isLast ? -6 : 0, 0.28, 0.75);
      tone("triangle", f * 0.5, f * 0.5, times[i], isLast ? 1.45 : 0.15, 0.12, 0.008, 0, 0, 0.5);
    });
  } else {
    // PC Quantum Silicon: stereo micro-data pulses -> hardware sub-lock -> futuristic glass major chord
    [0.14, 0.24, 0.34, 0.44, 0.54, 0.64].forEach((t, i) =>
      tone("sine", 620 + i * 140, 620 + i * 140, t, 0.055, 0.055, 0.004, 0, (i % 2 ? 1 : -1) * 0.42, 0.7)
    );
    whoosh(0.75, 0.85, 380, 3200, 2.2, 0.11, 0);
    tone("sine", 95, 44, 0.92, 1.65, 0.62, 0.012, 0, 0, 0.2);
    [220.0, 329.63, 440.0, 554.37, 659.25, 880.0].forEach((f, i) =>
      tone("sine", f, f, 0.95 + i * 0.05, 1.9, 0.13 - i * 0.014, 0.03, i % 2 ? 3 : -3, i % 2 ? 0.35 : -0.35, 1.0)
    );
    tone("sine", 1760.0, 1760.0, 1.95, 0.9, 0.06, 0.01, 0, 0.25, 1.0);
  }

  return () => {
    bus.stop(nodes, 75);
  };
}
