// Shared Spatial Web Audio Master Bus (100% offline, zero external assets)
// Provides procedural Stereo Hall Reverb, DynamicsCompressor soft-limiter,
// stereo panning support, and click-free fade-out ramps on skip/unmount.

export interface SpatialAudioBus {
  /** Direct dry signal path -> master compressor -> destination */
  dry: GainNode;
  /** Reverb send path -> procedural stereo ConvolverNode -> master compressor -> destination */
  wet: GainNode;
  /** Creates a stereo-panned node routed into dry + wet (gracefully falls back if StereoPannerNode is unavailable) */
  createPannedInput: (pan: number, wetAmount?: number) => AudioNode;
  /** Smoothly ramps master output to silence and cleans up scheduled sources */
  stop: (sources: AudioScheduledSourceNode[], fadeMs?: number) => void;
}

const impulseCache = new WeakMap<AudioContext, AudioBuffer>();

/**
 * Generates and caches a realistic stereo cinema/hall impulse response buffer
 * (~1.85s smooth exponential decay with natural high-frequency air damping).
 */
function getHallImpulseBuffer(ctx: AudioContext): AudioBuffer | null {
  const cached = impulseCache.get(ctx);
  if (cached) return cached;

  try {
    const sampleRate = ctx.sampleRate || 44100;
    const durationSec = 1.85;
    const length = Math.max(1, Math.floor(sampleRate * durationSec));
    const buffer = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        // Subtle 14ms pre-delay feel + smooth exponential tail
        const pre = i < sampleRate * 0.014 ? i / (sampleRate * 0.014) : 1;
        const env = pre * Math.pow(1 - t, 3.1);
        const white = Math.random() * 2 - 1;
        // Progressive low-pass damping so late reflections sound warm, never harsh
        const coeff = 0.22 + (1 - t) * 0.45;
        lp = lp + coeff * (white - lp);
        data[i] = lp * env;
      }
    }

    impulseCache.set(ctx, buffer);
    return buffer;
  } catch {
    return null;
  }
}

export function createSpatialAudioBus(
  ctx: AudioContext,
  volume: number,
  reverbMix = 0.32
): SpatialAudioBus {
  const now = ctx.currentTime;
  const clampedVol = Math.max(0.01, Math.min(1, volume));

  // Master output gain -> soft limiter compressor -> speakers
  const master = ctx.createGain();
  master.gain.setValueAtTime(clampedVol, now);

  let outputNode: AudioNode = ctx.destination;
  if (typeof ctx.createDynamicsCompressor === "function") {
    try {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.setValueAtTime(-10, now);
      comp.knee.setValueAtTime(16, now);
      comp.ratio.setValueAtTime(6, now);
      comp.attack.setValueAtTime(0.004, now);
      comp.release.setValueAtTime(0.18, now);
      comp.connect(ctx.destination);
      outputNode = comp;
    } catch {
      outputNode = ctx.destination;
    }
  }
  master.connect(outputNode);

  const dry = ctx.createGain();
  dry.gain.setValueAtTime(1.0, now);
  dry.connect(master);

  const wet = ctx.createGain();
  const safeMix = Math.max(0, Math.min(0.85, reverbMix));
  wet.gain.setValueAtTime(safeMix, now);

  const impulse =
    safeMix > 0.01 && typeof ctx.createConvolver === "function"
      ? getHallImpulseBuffer(ctx)
      : null;

  if (impulse) {
    try {
      const convolver = ctx.createConvolver();
      convolver.buffer = impulse;
      wet.connect(convolver);
      convolver.connect(master);
    } catch {
      wet.connect(master);
    }
  } else {
    wet.gain.setValueAtTime(0.0001, now);
    wet.connect(master);
  }

  const createPannedInput = (pan: number, wetAmount = 1.0): AudioNode => {
    const safePan = Math.max(-1, Math.min(1, pan));
    let entry: AudioNode;
    if (typeof ctx.createStereoPanner === "function") {
      try {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(safePan, now);
        entry = panner;
      } catch {
        entry = ctx.createGain();
      }
    } else {
      entry = ctx.createGain();
    }

    entry.connect(dry);
    if (wetAmount > 0.01 && impulse) {
      if (wetAmount >= 0.99) {
        entry.connect(wet);
      } else {
        const send = ctx.createGain();
        send.gain.setValueAtTime(wetAmount, now);
        entry.connect(send);
        send.connect(wet);
      }
    }
    return entry;
  };

  let stopped = false;
  const stop = (sources: AudioScheduledSourceNode[], fadeMs = 75) => {
    if (stopped) return;
    stopped = true;
    const t = ctx.currentTime;
    const fadeSec = Math.max(0.01, fadeMs / 1000);
    try {
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(Math.max(0.0001, master.gain.value || clampedVol), t);
      master.gain.exponentialRampToValueAtTime(0.0001, t + fadeSec);
    } catch {
      try {
        master.disconnect();
      } catch {
        // Ignore disconnect error
      }
    }

    const stopAt = t + fadeSec + 0.015;
    for (const source of sources) {
      try {
        source.stop(stopAt);
      } catch {
        try {
          source.stop();
        } catch {
          // Ignore already stopped
        }
      }
    }
  };

  return { dry, wet, createPannedInput, stop };
}
