// Synthetic Cinematic Boot Sound for NewGame+ ("Cinema Monolith+")
// Powered by Web Audio API with Stereo Hall Reverb & Soft Limiter — 100% offline

import { createSpatialAudioBus } from "./audioFx";

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
    }
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export interface BootSoundOptions {
  volume?: number; // 0.0 to 1.0
  enabled?: boolean;
}

/**
 * Plays the unified "Cinema Monolith+" startup soundscape with stereo width & hall reverb:
 *  - Act I  (0.00–0.85s): Ethereal 3D crystal breath + 5 panned chimes + "TA-" lock impact
 *  - Act II (0.98s):      Deep cinema "-DUM!" sub-drop + prismatic whoosh + wide Major-9th chord swell
 *  - Act IV (2.15s):      High crystalline star-glint bell synced to the 3D-to-2D '+' handoff
 */
export function playBootSound(options: BootSoundOptions = {}): () => void {
  const noop = () => {};
  const { volume = 0.4, enabled = true } = options;
  if (!enabled || volume <= 0) return noop;

  const ctx = getAudioContext();
  if (!ctx) return noop;

  const now = ctx.currentTime;
  const bus = createSpatialAudioBus(ctx, volume, 0.34);
  const activeSources: AudioScheduledSourceNode[] = [];

  const scheduleTone = (
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    startOffset: number,
    duration: number,
    peak: number,
    attack = 0.015,
    detune = 0,
    pan = 0,
    wetAmount = 1.0
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    if (detune !== 0) {
      osc.detune.setValueAtTime(detune, now + startOffset);
    }
    osc.frequency.setValueAtTime(freqStart, now + startOffset);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + startOffset + duration);
    }
    gain.gain.setValueAtTime(0.0001, now + startOffset);
    gain.gain.linearRampToValueAtTime(peak, now + startOffset + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

    const dest = bus.createPannedInput(pan, wetAmount);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + duration + 0.05);
    activeSources.push(osc);
  };

  const scheduleWhoosh = (
    startOffset: number,
    duration: number,
    freqStart: number,
    freqEnd: number,
    q: number,
    peak: number,
    pan = 0
  ) => {
    try {
      const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.setValueAtTime(q, now + startOffset);
      filter.frequency.setValueAtTime(freqStart, now + startOffset);
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + startOffset + duration);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.linearRampToValueAtTime(peak, now + startOffset + duration * 0.28);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

      const dest = bus.createPannedInput(pan, 0.85);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(dest);

      noise.start(now + startOffset);
      noise.stop(now + startOffset + duration + 0.02);
      activeSources.push(noise);
    } catch (err) {
      console.warn("Boot sound whoosh error:", err);
    }
  };

  // Act I: Wide ethereal crystal pad breath + 5 stereo-panned ascending crystal lock chimes
  [
    { freq: 146.83, pan: -0.3 },
    { freq: 220.0, pan: 0.3 },
    { freq: 293.66, pan: 0 },
  ].forEach(({ freq, pan }, idx) => {
    scheduleTone("sine", freq, freq * 1.003, 0.02 + idx * 0.06, 1.3, 0.11, 0.3, idx % 2 ? 4 : -4, pan, 1.0);
  });

  const chimePans = [0, -0.45, 0.45, -0.25, 0.25];
  [587.33, 659.25, 880.0, 1174.66, 1318.51].forEach((freq, idx) => {
    scheduleTone("triangle", freq, freq, 0.16 + idx * 0.095, 0.55, 0.065, 0.008, 0, chimePans[idx], 1.0);
  });

  // First impact "TA-" dead-center dry punch as the 5 crystal blocks lock (~0.68s)
  scheduleTone("sine", 108, 52, 0.68, 0.34, 0.62, 0.008, 0, 0, 0.22);
  scheduleTone("triangle", 220, 146.83, 0.68, 0.22, 0.2, 0.008, 0, 0, 0.45);

  // Act II: Monumental "-DUM!" sub-drop + prismatic whoosh + wide stereo Major-9th swell (~0.98s)
  scheduleTone("sine", 86, 37, 0.98, 1.95, 0.88, 0.012, 0, 0, 0.18);
  scheduleWhoosh(0.95, 1.25, 240, 3200, 2.0, 0.14, 0);

  const chordNotes: Array<{ freq: number; type: OscillatorType; vol: number; detune: number; pan: number }> = [
    { freq: 146.83, type: "triangle", vol: 0.18, detune: -6, pan: -0.42 }, // D3 L
    { freq: 146.83, type: "triangle", vol: 0.18, detune: 6,  pan: 0.42 },  // D3 R
    { freq: 220.0,  type: "sine",     vol: 0.15, detune: -3, pan: -0.24 }, // A3
    { freq: 329.63, type: "sine",     vol: 0.14, detune: 4,  pan: 0.24 },  // E4
    { freq: 369.99, type: "sine",     vol: 0.12, detune: -2, pan: -0.15 }, // F#4
    { freq: 587.33, type: "sine",     vol: 0.09, detune: 3,  pan: 0.18 },  // D5
  ];
  chordNotes.forEach(({ freq, type, vol, detune, pan }, idx) => {
    scheduleTone(type, freq, freq, 1.0 + idx * 0.025, 2.05, vol, 0.07, detune, pan, 1.0);
  });

  // Act IV: High crystalline bell glint panned slightly right (matching '+' position!) (~2.15s)
  scheduleTone("sine", 1760.0, 1760.0, 2.15, 0.82, 0.06, 0.008, 0, 0.35, 1.0);
  scheduleTone("sine", 2349.3, 2349.3, 2.2, 0.72, 0.04, 0.008, 0, 0.42, 1.0);

  return () => {
    bus.stop(activeSources, 75);
  };
}

/**
 * Plays a mechanical/neon arcade wheel tick sound for HyperSpin/LaunchBox navigation.
 */
export function playWheelTick(volume = 0.25): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = "sine";
  osc.frequency.setValueAtTime(580, now);
  osc.frequency.exponentialRampToValueAtTime(160, now + 0.035);

  gain.gain.setValueAtTime(Math.min(0.5, Math.max(0.01, volume * 0.35)), now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + 0.045);
}
