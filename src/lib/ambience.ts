import { useEffect, useState } from 'react';

export type AmbienceChannelId = 'rain' | 'lofi' | 'brown' | 'white' | 'fire';
export type AmbienceVolumes = Record<AmbienceChannelId, number>;
export type AmbienceTimerMinutes = 0 | 15 | 25 | 45 | 60;

export interface AmbiencePreset {
  id: string;
  name: string;
  emoji: string;
  desc: string;
  volumes: AmbienceVolumes;
}

export interface AmbienceChannelMeta {
  id: AmbienceChannelId;
  label: string;
  desc: string;
}

export const AMBIENCE_CHANNELS: readonly AmbienceChannelMeta[] = [
  { id: 'rain', label: 'Mưa rơi', desc: 'Tiếng mưa đều bên cửa sổ' },
  { id: 'lofi', label: 'Nhạc Chill Jazz', desc: 'Hợp âm Rhodes êm dịu (~68 BPM)' },
  { id: 'brown', label: 'Tiếng ồn nâu', desc: 'Âm trầm sâu giúp tập trung' },
  { id: 'white', label: 'Tiếng ồn trắng', desc: 'Lọc dải cao chói, êm tai' },
  { id: 'fire', label: 'Lửa trại ấm', desc: 'Tiếng củi ủ & lách tách nhẹ' },
] as const;

export const AMBIENCE_PRESETS: readonly AmbiencePreset[] = [
  {
    id: 'rainy_night',
    name: 'Đêm mưa ôn bài',
    emoji: '🌧️',
    desc: 'Mưa vừa + Chill Jazz nhẹ',
    volumes: { rain: 0.65, lofi: 0.3, brown: 0.15, white: 0, fire: 0 },
  },
  {
    id: 'jazz_cafe',
    name: 'Cà phê Jazz',
    emoji: '☕',
    desc: 'Chill Jazz + mưa khẽ & lửa ấm',
    volumes: { rain: 0.22, lofi: 0.68, brown: 0, white: 0, fire: 0.15 },
  },
  {
    id: 'deep_focus',
    name: 'Tập trung sâu',
    emoji: '🎧',
    desc: 'Ồn nâu chủ đạo + ồn trắng nhẹ',
    volumes: { rain: 0.2, lofi: 0, brown: 0.65, white: 0.18, fire: 0 },
  },
  {
    id: 'cozy_winter',
    name: 'Đêm đông ấm áp',
    emoji: '🔥',
    desc: 'Lửa trại ấm + mưa & Jazz nhẹ',
    volumes: { rain: 0.35, lofi: 0.28, brown: 0, white: 0, fire: 0.68 },
  },
] as const;

export interface AmbienceSnapshot {
  isPlaying: boolean;
  masterVolume: number;
  volumes: AmbienceVolumes;
  activePresetId: string | null;
  activeChannelCount: number;
  timerMinutes: AmbienceTimerMinutes;
  remainingSeconds: number;
  isDucked: boolean;
}

const STORAGE_KEY = 'hnue-ambience-prefs-v1';
const DEFAULT_VOLUMES: AmbienceVolumes = {
  rain: 0.55,
  lofi: 0,
  brown: 0,
  white: 0,
  fire: 0,
};

interface StoredPrefs {
  masterVolume: number;
  volumes: AmbienceVolumes;
  activePresetId: string | null;
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

function readStoredPrefs(): StoredPrefs {
  if (typeof window === 'undefined') {
    return {
      masterVolume: 0.7,
      volumes: { ...DEFAULT_VOLUMES },
      activePresetId: null,
    };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        masterVolume: 0.7,
        volumes: { ...DEFAULT_VOLUMES },
        activePresetId: null,
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
    const v = (parsed.volumes ?? {}) as Partial<AmbienceVolumes>;
    const volumes: AmbienceVolumes = {
      rain: clamp01(typeof v.rain === 'number' ? v.rain : DEFAULT_VOLUMES.rain),
      lofi: clamp01(typeof v.lofi === 'number' ? v.lofi : 0),
      brown: clamp01(typeof v.brown === 'number' ? v.brown : 0),
      white: clamp01(typeof v.white === 'number' ? v.white : 0),
      fire: clamp01(typeof v.fire === 'number' ? v.fire : 0),
    };
    const masterVolume = clamp01(
      typeof parsed.masterVolume === 'number' ? parsed.masterVolume : 0.7,
    );
    const activePresetId =
      typeof parsed.activePresetId === 'string' &&
      AMBIENCE_PRESETS.some((p) => p.id === parsed.activePresetId)
        ? parsed.activePresetId
        : null;
    return { masterVolume, volumes, activePresetId };
  } catch {
    return {
      masterVolume: 0.7,
      volumes: { ...DEFAULT_VOLUMES },
      activePresetId: null,
    };
  }
}

function persistPrefs(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        masterVolume: state.masterVolume,
        volumes: state.volumes,
        activePresetId: state.activePresetId,
      }),
    );
  } catch {
    // ignore quota / private mode
  }
}

const initialPrefs = readStoredPrefs();

const state = {
  // Always start stopped on page load to respect browser autoplay policies
  isPlaying: false,
  masterVolume: initialPrefs.masterVolume,
  volumes: { ...initialPrefs.volumes },
  activePresetId: initialPrefs.activePresetId,
  timerMinutes: 0 as AmbienceTimerMinutes,
  timerEndAtMs: null as number | null,
  remainingSeconds: 0,
  isDucked: false,
};

const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  });
}

function countActiveChannels(volumes: AmbienceVolumes): number {
  let count = 0;
  for (const ch of AMBIENCE_CHANNELS) {
    if (volumes[ch.id] > 0.005) count += 1;
  }
  return count;
}

export function getAmbienceSnapshot(): AmbienceSnapshot {
  return {
    isPlaying: state.isPlaying,
    masterVolume: state.masterVolume,
    volumes: { ...state.volumes },
    activePresetId: state.activePresetId,
    activeChannelCount: countActiveChannels(state.volumes),
    timerMinutes: state.timerMinutes,
    remainingSeconds: state.remainingSeconds,
    isDucked: state.isDucked,
  };
}

// ---------- Web Audio Engine & Resource Registry ----------

interface ChannelController {
  setVolume: (vol: number, immediate?: boolean) => void;
  dispose: () => void;
}

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let duckGain: GainNode | null = null;
let limiterNode: DynamicsCompressorNode | null = null;

const activeChannels = new Map<AmbienceChannelId, ChannelController>();
const cachedNoiseBuffers = new Map<'white' | 'pink' | 'brown', AudioBuffer>();

let sleepTickIntervalId: number | null = null;
let sleepFadeTimeoutId: number | null = null;
let sleepFadingOut = false;

function ensureAudioGraph(): { ctx: AudioContext; destination: GainNode } | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    audioCtx = new AudioCtx();

    masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(state.masterVolume, audioCtx.currentTime);

    duckGain = audioCtx.createGain();
    duckGain.gain.setValueAtTime(state.isDucked ? 0.3 : 1.0, audioCtx.currentTime);

    limiterNode = audioCtx.createDynamicsCompressor();
    limiterNode.threshold.setValueAtTime(-10, audioCtx.currentTime);
    limiterNode.knee.setValueAtTime(14, audioCtx.currentTime);
    limiterNode.ratio.setValueAtTime(4, audioCtx.currentTime);
    limiterNode.attack.setValueAtTime(0.01, audioCtx.currentTime);
    limiterNode.release.setValueAtTime(0.25, audioCtx.currentTime);

    masterGain.connect(duckGain);
    duckGain.connect(limiterNode);
    limiterNode.connect(audioCtx.destination);
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  if (!masterGain) return null;
  return { ctx: audioCtx, destination: masterGain };
}

/** Smooth crossfade at loop ends so looping buffers have zero audible seam clicks */
function crossfadeLoopTail(data: Float32Array, crossfadeSamples: number): void {
  const n = Math.min(crossfadeSamples, Math.floor(data.length / 4));
  if (n <= 1) return;
  for (let i = 0; i < n; i += 1) {
    const t = i / n;
    const head = data[i];
    const tail = data[data.length - n + i];
    data[i] = head * t + tail * (1 - t);
  }
}

function getOrCreateNoiseBuffer(
  ctx: AudioContext,
  kind: 'white' | 'pink' | 'brown',
): AudioBuffer {
  const cached = cachedNoiseBuffers.get(kind);
  if (cached && cached.sampleRate === ctx.sampleRate) {
    return cached;
  }

  const durationSec = 6;
  const length = Math.floor(ctx.sampleRate * durationSec);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  const fadeSamples = Math.floor(ctx.sampleRate * 0.12);

  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch);
    if (kind === 'white') {
      for (let i = 0; i < length; i += 1) {
        data[i] = (Math.random() * 2 - 1) * 0.48;
      }
    } else if (kind === 'pink') {
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < length; i += 1) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.085;
        b6 = w * 0.115926;
      }
    } else {
      // Brown noise via leaky integrator
      let lastOut = 0;
      for (let i = 0; i < length; i += 1) {
        const w = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * w) / 1.02;
        data[i] = lastOut * 2.2;
      }
    }
    crossfadeLoopTail(data, fadeSamples);
  }

  cachedNoiseBuffers.set(kind, buffer);
  return buffer;
}

// 1. Rain Channel
function createRainChannel(
  ctx: AudioContext,
  dest: AudioNode,
  initialVol: number,
): ChannelController {
  const chGain = ctx.createGain();
  chGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  chGain.gain.linearRampToValueAtTime(clamp01(initialVol) * 0.95, ctx.currentTime + 0.25);
  chGain.connect(dest);

  const pinkSrc = ctx.createBufferSource();
  pinkSrc.buffer = getOrCreateNoiseBuffer(ctx, 'pink');
  pinkSrc.loop = true;
  pinkSrc.loopStart = 0.12;

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(210, ctx.currentTime);

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(1950, ctx.currentTime);
  lp.Q.setValueAtTime(0.55, ctx.currentTime);

  const baseGain = ctx.createGain();
  baseGain.gain.setValueAtTime(0.72, ctx.currentTime);

  pinkSrc.connect(hp);
  hp.connect(lp);
  lp.connect(baseGain);
  baseGain.connect(chGain);
  pinkSrc.start(ctx.currentTime);

  // Subtle distant rain low wash
  const brownSrc = ctx.createBufferSource();
  brownSrc.buffer = getOrCreateNoiseBuffer(ctx, 'brown');
  brownSrc.loop = true;
  brownSrc.loopStart = 0.12;

  const brownLp = ctx.createBiquadFilter();
  brownLp.type = 'lowpass';
  brownLp.frequency.setValueAtTime(420, ctx.currentTime);

  const brownGain = ctx.createGain();
  brownGain.gain.setValueAtTime(0.32, ctx.currentTime);

  brownSrc.connect(brownLp);
  brownLp.connect(brownGain);
  brownGain.connect(chGain);
  brownSrc.start(ctx.currentTime);

  let disposed = false;
  let dropletTimeoutId: number | null = null;
  const activeOneShots = new Set<AudioBufferSourceNode>();

  const scheduleNextDroplet = () => {
    if (disposed) return;
    const delay = 110 + Math.random() * 290;
    dropletTimeoutId = window.setTimeout(() => {
      dropletTimeoutId = null;
      if (disposed || ctx.state !== 'running') {
        if (!disposed) scheduleNextDroplet();
        return;
      }

      const now = ctx.currentTime;
      const dur = 0.025 + Math.random() * 0.035;
      const src = ctx.createBufferSource();
      src.buffer = getOrCreateNoiseBuffer(ctx, 'pink');

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(950 + Math.random() * 2300, now);
      bp.Q.setValueAtTime(2.6 + Math.random() * 2.5, now);

      const g = ctx.createGain();
      const peak = 0.04 + Math.random() * 0.09;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(peak, now + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      src.connect(bp);
      bp.connect(g);
      g.connect(chGain);

      activeOneShots.add(src);
      src.onended = () => {
        activeOneShots.delete(src);
        try {
          src.disconnect();
          bp.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };

      const offset = Math.random() * 4.5;
      src.start(now, offset, dur + 0.02);
      scheduleNextDroplet();
    }, delay);
  };

  scheduleNextDroplet();

  return {
    setVolume(vol: number, immediate = false) {
      if (disposed) return;
      const target = clamp01(vol) * 0.95;
      if (immediate) {
        chGain.gain.setValueAtTime(target, ctx.currentTime);
      } else {
        chGain.gain.setTargetAtTime(target, ctx.currentTime, 0.05);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (dropletTimeoutId !== null) {
        window.clearTimeout(dropletTimeoutId);
        dropletTimeoutId = null;
      }
      for (const s of activeOneShots) {
        try {
          s.stop();
          s.disconnect();
        } catch {
          // ignore
        }
      }
      activeOneShots.clear();
      try {
        pinkSrc.stop();
        pinkSrc.disconnect();
        hp.disconnect();
        lp.disconnect();
        baseGain.disconnect();
        brownSrc.stop();
        brownSrc.disconnect();
        brownLp.disconnect();
        brownGain.disconnect();
        chGain.disconnect();
      } catch {
        // ignore
      }
    },
  };
}

// 2. Brown Noise Channel
function createNoiseChannel(
  ctx: AudioContext,
  dest: AudioNode,
  kind: 'brown' | 'white',
  initialVol: number,
): ChannelController {
  const chGain = ctx.createGain();
  const scale = kind === 'brown' ? 0.85 : 0.38;
  chGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  chGain.gain.linearRampToValueAtTime(clamp01(initialVol) * scale, ctx.currentTime + 0.25);
  chGain.connect(dest);

  const src = ctx.createBufferSource();
  src.buffer = getOrCreateNoiseBuffer(ctx, kind);
  src.loop = true;
  src.loopStart = 0.12;

  const nodesToDisconnect: AudioNode[] = [src, chGain];

  if (kind === 'brown') {
    const lowShelf = ctx.createBiquadFilter();
    lowShelf.type = 'lowshelf';
    lowShelf.frequency.setValueAtTime(140, ctx.currentTime);
    lowShelf.gain.setValueAtTime(2.5, ctx.currentTime);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, ctx.currentTime);
    lp.Q.setValueAtTime(0.6, ctx.currentTime);

    src.connect(lowShelf);
    lowShelf.connect(lp);
    lp.connect(chGain);
    nodesToDisconnect.push(lowShelf, lp);
  } else {
    // Soft white noise: filter out piercing >5.2kHz and mud <110Hz
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(110, ctx.currentTime);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(5000, ctx.currentTime);
    lp.Q.setValueAtTime(0.5, ctx.currentTime);

    src.connect(hp);
    hp.connect(lp);
    lp.connect(chGain);
    nodesToDisconnect.push(hp, lp);
  }

  src.start(ctx.currentTime);

  let disposed = false;

  return {
    setVolume(vol: number, immediate = false) {
      if (disposed) return;
      const target = clamp01(vol) * scale;
      if (immediate) {
        chGain.gain.setValueAtTime(target, ctx.currentTime);
      } else {
        chGain.gain.setTargetAtTime(target, ctx.currentTime, 0.05);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      try {
        src.stop();
      } catch {
        // ignore
      }
      for (const n of nodesToDisconnect) {
        try {
          n.disconnect();
        } catch {
          // ignore
        }
      }
    },
  };
}

// 3. Fire / Hearth Channel
function createFireChannel(
  ctx: AudioContext,
  dest: AudioNode,
  initialVol: number,
): ChannelController {
  const chGain = ctx.createGain();
  chGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  chGain.gain.linearRampToValueAtTime(clamp01(initialVol) * 0.9, ctx.currentTime + 0.25);
  chGain.connect(dest);

  const rumbleSrc = ctx.createBufferSource();
  rumbleSrc.buffer = getOrCreateNoiseBuffer(ctx, 'brown');
  rumbleSrc.loop = true;
  rumbleSrc.loopStart = 0.12;

  const rumbleFilter = ctx.createBiquadFilter();
  rumbleFilter.type = 'lowpass';
  rumbleFilter.frequency.setValueAtTime(290, ctx.currentTime);
  rumbleFilter.Q.setValueAtTime(0.9, ctx.currentTime);

  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.setValueAtTime(0.32, ctx.currentTime);
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.setValueAtTime(65, ctx.currentTime);
  lfo.connect(lfoDepth);
  lfoDepth.connect(rumbleFilter.frequency);

  const rumbleGain = ctx.createGain();
  rumbleGain.gain.setValueAtTime(0.65, ctx.currentTime);

  rumbleSrc.connect(rumbleFilter);
  rumbleFilter.connect(rumbleGain);
  rumbleGain.connect(chGain);
  rumbleSrc.start(ctx.currentTime);
  lfo.start(ctx.currentTime);

  let disposed = false;
  let crackleTimeoutId: number | null = null;
  const activeOneShots = new Set<AudioBufferSourceNode>();

  const scheduleCrackle = () => {
    if (disposed) return;
    const delay = 140 + Math.random() * 480;
    crackleTimeoutId = window.setTimeout(() => {
      crackleTimeoutId = null;
      if (disposed || ctx.state !== 'running') {
        if (!disposed) scheduleCrackle();
        return;
      }

      const now = ctx.currentTime;
      const dur = 0.012 + Math.random() * 0.024;
      const src = ctx.createBufferSource();
      src.buffer = getOrCreateNoiseBuffer(ctx, 'white');

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1700 + Math.random() * 3200, now);
      bp.Q.setValueAtTime(3.8 + Math.random() * 4.5, now);

      const g = ctx.createGain();
      const peak = 0.06 + Math.random() * 0.16;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(peak, now + 0.0025);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      src.connect(bp);
      bp.connect(g);
      g.connect(chGain);

      activeOneShots.add(src);
      src.onended = () => {
        activeOneShots.delete(src);
        try {
          src.disconnect();
          bp.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };

      src.start(now, Math.random() * 4.5, dur + 0.015);
      scheduleCrackle();
    }, delay);
  };

  scheduleCrackle();

  return {
    setVolume(vol: number, immediate = false) {
      if (disposed) return;
      const target = clamp01(vol) * 0.9;
      if (immediate) {
        chGain.gain.setValueAtTime(target, ctx.currentTime);
      } else {
        chGain.gain.setTargetAtTime(target, ctx.currentTime, 0.05);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (crackleTimeoutId !== null) {
        window.clearTimeout(crackleTimeoutId);
        crackleTimeoutId = null;
      }
      for (const s of activeOneShots) {
        try {
          s.stop();
          s.disconnect();
        } catch {
          // ignore
        }
      }
      activeOneShots.clear();
      try {
        lfo.stop();
        lfo.disconnect();
        lfoDepth.disconnect();
        rumbleSrc.stop();
        rumbleSrc.disconnect();
        rumbleFilter.disconnect();
        rumbleGain.disconnect();
        chGain.disconnect();
      } catch {
        // ignore
      }
    },
  };
}

// 4. Lofi Chill Jazz Channel (Rhodes Electric Piano + Bass + Vinyl Crackle)
interface JazzChordStep {
  bass: number;
  notes: number[];
  melodyPool: number[];
}

const JAZZ_PROGRESSION: readonly JazzChordStep[] = [
  // Dm9
  { bass: 73.42, notes: [174.61, 220.0, 261.63, 329.63], melodyPool: [329.63, 392.0, 440.0, 523.25] },
  // G13
  { bass: 98.0, notes: [174.61, 246.94, 329.63, 440.0], melodyPool: [293.66, 392.0, 440.0, 493.88] },
  // Cmaj9
  { bass: 130.81, notes: [164.81, 196.0, 246.94, 293.66], melodyPool: [329.63, 392.0, 493.88, 587.33] },
  // A7(alt/9)
  { bass: 110.0, notes: [196.0, 277.18, 329.63, 440.0], melodyPool: [329.63, 440.0, 493.88, 554.37] },
];

function createLofiChannel(
  ctx: AudioContext,
  dest: AudioNode,
  initialVol: number,
): ChannelController {
  const chGain = ctx.createGain();
  chGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  chGain.gain.linearRampToValueAtTime(clamp01(initialVol) * 0.72, ctx.currentTime + 0.3);
  chGain.connect(dest);

  // Warm master low-pass so Rhodes chords stay gentle & cozy
  const lofiBus = ctx.createBiquadFilter();
  lofiBus.type = 'lowpass';
  lofiBus.frequency.setValueAtTime(2100, ctx.currentTime);
  lofiBus.Q.setValueAtTime(0.65, ctx.currentTime);
  lofiBus.connect(chGain);

  // Soft vinyl texture underlay
  const vinylSrc = ctx.createBufferSource();
  vinylSrc.buffer = getOrCreateNoiseBuffer(ctx, 'pink');
  vinylSrc.loop = true;
  vinylSrc.loopStart = 0.12;

  const vinylHp = ctx.createBiquadFilter();
  vinylHp.type = 'highpass';
  vinylHp.frequency.setValueAtTime(2600, ctx.currentTime);

  const vinylLp = ctx.createBiquadFilter();
  vinylLp.type = 'lowpass';
  vinylLp.frequency.setValueAtTime(6200, ctx.currentTime);

  const vinylGain = ctx.createGain();
  vinylGain.gain.setValueAtTime(0.028, ctx.currentTime);

  vinylSrc.connect(vinylHp);
  vinylHp.connect(vinylLp);
  vinylLp.connect(vinylGain);
  vinylGain.connect(chGain);
  vinylSrc.start(ctx.currentTime);

  let disposed = false;
  const activeOscs = new Set<OscillatorNode>();

  const playRhodesNote = (freq: number, startTime: number, duration: number, gainPeak: number) => {
    if (disposed) return;
    const oscBody = ctx.createOscillator();
    oscBody.type = 'sine';
    oscBody.frequency.setValueAtTime(freq, startTime);
    // Tiny vintage pitch drift
    oscBody.detune.setValueAtTime((Math.random() - 0.5) * 6, startTime);

    const oscBell = ctx.createOscillator();
    oscBell.type = 'triangle';
    oscBell.frequency.setValueAtTime(freq * 2, startTime);

    const bellGain = ctx.createGain();
    bellGain.gain.setValueAtTime(0.0001, startTime);
    bellGain.gain.linearRampToValueAtTime(gainPeak * 0.16, startTime + 0.01);
    bellGain.gain.exponentialRampToValueAtTime(0.0001, startTime + Math.min(0.24, duration * 0.45));

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gainPeak, startTime + 0.032);
    env.gain.exponentialRampToValueAtTime(gainPeak * 0.35, startTime + duration * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    oscBody.connect(env);
    oscBell.connect(bellGain);
    bellGain.connect(env);
    env.connect(lofiBus);

    activeOscs.add(oscBody);
    activeOscs.add(oscBell);

    const stopAt = startTime + duration + 0.04;
    oscBody.onended = () => {
      activeOscs.delete(oscBody);
      activeOscs.delete(oscBell);
      try {
        oscBody.disconnect();
        oscBell.disconnect();
        bellGain.disconnect();
        env.disconnect();
      } catch {
        // ignore
      }
    };

    oscBody.start(startTime);
    oscBell.start(startTime);
    oscBody.stop(stopAt);
    oscBell.stop(stopAt);
  };

  const playSubBass = (freq: number, startTime: number, duration: number, gainPeak: number) => {
    if (disposed) return;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gainPeak, startTime + 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(env);
    env.connect(lofiBus);
    activeOscs.add(osc);
    osc.onended = () => {
      activeOscs.delete(osc);
      try {
        osc.disconnect();
        env.disconnect();
      } catch {
        // ignore
      }
    };
    osc.start(startTime);
    osc.stop(startTime + duration + 0.03);
  };

  // Lookahead scheduler at ~68 BPM (4 beats per chord)
  const beatSec = 60 / 68;
  let stepIndex = 0; // Each step = 1 beat
  let nextBeatTime = ctx.currentTime + 0.06;

  const scheduleStep = (step: number, t: number) => {
    const chordIdx = Math.floor(step / 4) % JAZZ_PROGRESSION.length;
    const beatInBar = step % 4;
    const chord = JAZZ_PROGRESSION[chordIdx];

    if (beatInBar === 0) {
      // Main strummed Rhodes chord + warm bass
      chord.notes.forEach((f, idx) => {
        playRhodesNote(f, t + idx * 0.022, beatSec * 3.6, 0.085);
      });
      playSubBass(chord.bass, t, beatSec * 2.4, 0.14);
    } else if (beatInBar === 2) {
      // Gentle bass pickup & sparse upper-voicing ghost hit
      playSubBass(chord.bass * (Math.random() < 0.35 ? 1.5 : 1), t + beatSec * 0.5, beatSec * 1.3, 0.09);
      if (Math.random() < 0.65) {
        const pick = chord.melodyPool[Math.floor(Math.random() * chord.melodyPool.length)];
        playRhodesNote(pick, t + 0.02, beatSec * 1.6, 0.055);
      }
    } else if (beatInBar === 3 && Math.random() < 0.5) {
      const pick = chord.melodyPool[Math.floor(Math.random() * chord.melodyPool.length)];
      playRhodesNote(pick, t + beatSec * 0.5, beatSec * 1.25, 0.048);
    }
  };

  const schedulerIntervalId = window.setInterval(() => {
    if (disposed || ctx.state !== 'running') return;
    if (nextBeatTime < ctx.currentTime - 0.5) {
      nextBeatTime = ctx.currentTime + 0.05;
    }
    while (nextBeatTime < ctx.currentTime + 0.35) {
      scheduleStep(stepIndex, nextBeatTime);
      stepIndex += 1;
      nextBeatTime += beatSec;
    }
  }, 120);

  return {
    setVolume(vol: number, immediate = false) {
      if (disposed) return;
      const target = clamp01(vol) * 0.72;
      if (immediate) {
        chGain.gain.setValueAtTime(target, ctx.currentTime);
      } else {
        chGain.gain.setTargetAtTime(target, ctx.currentTime, 0.06);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      window.clearInterval(schedulerIntervalId);
      for (const osc of activeOscs) {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // ignore
        }
      }
      activeOscs.clear();
      try {
        vinylSrc.stop();
        vinylSrc.disconnect();
        vinylHp.disconnect();
        vinylLp.disconnect();
        vinylGain.disconnect();
        lofiBus.disconnect();
        chGain.disconnect();
      } catch {
        // ignore
      }
    },
  };
}

function syncAudioGraphToState(): void {
  if (!state.isPlaying) {
    disposeAllActiveChannels();
    return;
  }

  const graph = ensureAudioGraph();
  if (!graph) return;
  const { ctx, destination } = graph;

  // Cancel any stale sleep fade ramp when resuming/adjusting
  if (!sleepFadingOut && masterGain) {
    masterGain.gain.cancelScheduledValues(ctx.currentTime);
    masterGain.gain.setTargetAtTime(state.masterVolume, ctx.currentTime, 0.05);
  }

  for (const ch of AMBIENCE_CHANNELS) {
    const vol = state.volumes[ch.id];
    const existing = activeChannels.get(ch.id);
    if (vol <= 0.005) {
      if (existing) {
        existing.dispose();
        activeChannels.delete(ch.id);
      }
      continue;
    }

    if (existing) {
      existing.setVolume(vol);
      continue;
    }

    let ctrl: ChannelController;
    if (ch.id === 'rain') ctrl = createRainChannel(ctx, destination, vol);
    else if (ch.id === 'lofi') ctrl = createLofiChannel(ctx, destination, vol);
    else if (ch.id === 'brown') ctrl = createNoiseChannel(ctx, destination, 'brown', vol);
    else if (ch.id === 'white') ctrl = createNoiseChannel(ctx, destination, 'white', vol);
    else ctrl = createFireChannel(ctx, destination, vol);

    activeChannels.set(ch.id, ctrl);
  }
}

function disposeAllActiveChannels(): void {
  for (const ctrl of activeChannels.values()) {
    ctrl.dispose();
  }
  activeChannels.clear();
  if (audioCtx && audioCtx.state === 'running') {
    void audioCtx.suspend().catch(() => {});
  }
}

function clearSleepTimerHandles(): void {
  if (sleepTickIntervalId !== null) {
    window.clearInterval(sleepTickIntervalId);
    sleepTickIntervalId = null;
  }
  if (sleepFadeTimeoutId !== null) {
    window.clearTimeout(sleepFadeTimeoutId);
    sleepFadeTimeoutId = null;
  }
  sleepFadingOut = false;
}

function resetSleepTimerState(): void {
  clearSleepTimerHandles();
  state.timerMinutes = 0;
  state.timerEndAtMs = null;
  state.remainingSeconds = 0;
}

function startSleepTimerTicker(): void {
  clearSleepTimerHandles();
  if (!state.isPlaying || state.timerEndAtMs === null) return;

  const updateRemaining = () => {
    if (!state.isPlaying || state.timerEndAtMs === null) {
      clearSleepTimerHandles();
      return;
    }
    const diffMs = state.timerEndAtMs - Date.now();
    const secs = Math.max(0, Math.ceil(diffMs / 1000));
    state.remainingSeconds = secs;

    if (diffMs <= 2000 && !sleepFadingOut) {
      sleepFadingOut = true;
      if (audioCtx && masterGain) {
        const now = audioCtx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
        masterGain.gain.linearRampToValueAtTime(0.0001, now + Math.max(0.2, diffMs / 1000));
      }
      sleepFadeTimeoutId = window.setTimeout(() => {
        sleepFadeTimeoutId = null;
        state.isPlaying = false;
        disposeAllActiveChannels();
        resetSleepTimerState();
        if (audioCtx && masterGain) {
          masterGain.gain.cancelScheduledValues(audioCtx.currentTime);
          masterGain.gain.setValueAtTime(state.masterVolume, audioCtx.currentTime);
        }
        notifyListeners();
      }, Math.max(250, diffMs));
    }

    notifyListeners();
  };

  updateRemaining();
  sleepTickIntervalId = window.setInterval(updateRemaining, 1000);
}

// ---------- Public Control API ----------

export function setAmbiencePlaying(nextPlaying: boolean): void {
  clearSleepTimerHandles();
  if (!nextPlaying) {
    state.isPlaying = false;
    state.timerMinutes = 0;
    state.timerEndAtMs = null;
    state.remainingSeconds = 0;
    disposeAllActiveChannels();
    notifyListeners();
    return;
  }

  // Ensure at least one audible channel if user hits Play with all sliders at 0
  if (countActiveChannels(state.volumes) === 0) {
    state.volumes = { ...state.volumes, rain: 0.55 };
    persistPrefs();
  }
  state.isPlaying = true;
  if (state.timerMinutes > 0 && state.timerEndAtMs === null) {
    state.timerEndAtMs = Date.now() + state.timerMinutes * 60_000;
  }
  syncAudioGraphToState();
  if (state.timerEndAtMs !== null) {
    startSleepTimerTicker();
  }
  notifyListeners();
}

export function toggleAmbiencePlaying(): void {
  setAmbiencePlaying(!state.isPlaying);
}

export function setAmbienceMasterVolume(vol: number): void {
  state.masterVolume = clamp01(vol);
  persistPrefs();
  if (audioCtx && masterGain && !sleepFadingOut) {
    masterGain.gain.setTargetAtTime(state.masterVolume, audioCtx.currentTime, 0.04);
  }
  notifyListeners();
}

export function setAmbienceChannelVolume(id: AmbienceChannelId, vol: number): void {
  const clean = clamp01(vol);
  state.volumes = { ...state.volumes, [id]: clean };
  state.activePresetId = null;
  persistPrefs();
  if (clean > 0.005 && !state.isPlaying) {
    clearSleepTimerHandles();
    state.isPlaying = true;
    if (state.timerMinutes > 0 && state.timerEndAtMs === null) {
      state.timerEndAtMs = Date.now() + state.timerMinutes * 60_000;
    }
    syncAudioGraphToState();
    if (state.timerEndAtMs !== null) {
      startSleepTimerTicker();
    }
  } else if (state.isPlaying) {
    syncAudioGraphToState();
    if (countActiveChannels(state.volumes) === 0) {
      state.isPlaying = false;
      resetSleepTimerState();
      if (audioCtx && audioCtx.state === 'running') {
        void audioCtx.suspend().catch(() => {});
      }
    }
  }
  notifyListeners();
}

export function applyAmbiencePreset(presetId: string): void {
  const preset = AMBIENCE_PRESETS.find((p) => p.id === presetId);
  if (!preset) return;
  state.volumes = { ...preset.volumes };
  state.activePresetId = preset.id;
  if (state.masterVolume < 0.05) {
    state.masterVolume = 0.7;
  }
  persistPrefs();
  clearSleepTimerHandles();
  state.isPlaying = true;
  if (state.timerMinutes > 0) {
    state.timerEndAtMs = Date.now() + state.timerMinutes * 60_000;
  }
  syncAudioGraphToState();
  if (state.timerEndAtMs !== null) {
    startSleepTimerTicker();
  }
  notifyListeners();
}

export function setAmbienceSleepTimer(minutes: AmbienceTimerMinutes): void {
  clearSleepTimerHandles();
  state.timerMinutes = minutes;
  if (minutes === 0) {
    state.timerEndAtMs = null;
    state.remainingSeconds = 0;
  } else {
    state.timerEndAtMs = Date.now() + minutes * 60_000;
    state.remainingSeconds = minutes * 60;
    if (state.isPlaying) {
      startSleepTimerTicker();
    }
  }
  notifyListeners();
}

export function resetAllAmbience(): void {
  clearSleepTimerHandles();
  state.isPlaying = false;
  state.volumes = { rain: 0, lofi: 0, brown: 0, white: 0, fire: 0 };
  state.activePresetId = null;
  state.timerMinutes = 0;
  state.timerEndAtMs = null;
  state.remainingSeconds = 0;
  disposeAllActiveChannels();
  persistPrefs();
  notifyListeners();
}

/**
 * Smoothly ducks background soundscape (~30% gain over ~250ms) while NotesPage AI voice is speaking.
 */
export function setAmbienceDucked(ducked: boolean): void {
  if (state.isDucked === ducked) return;
  state.isDucked = ducked;
  if (audioCtx && duckGain) {
    // timeConstant = 0.08s reaches ~95% of target in ~240ms
    duckGain.gain.setTargetAtTime(ducked ? 0.3 : 1.0, audioCtx.currentTime, 0.08);
  }
  notifyListeners();
}

export function useAmbience() {
  const [snapshot, setSnapshot] = useState<AmbienceSnapshot>(() => getAmbienceSnapshot());

  useEffect(() => {
    const update = () => setSnapshot(getAmbienceSnapshot());
    listeners.add(update);
    update();
    return () => {
      listeners.delete(update);
    };
  }, []);

  return {
    ...snapshot,
    togglePlay: toggleAmbiencePlaying,
    setPlaying: setAmbiencePlaying,
    setMasterVolume: setAmbienceMasterVolume,
    setChannelVolume: setAmbienceChannelVolume,
    applyPreset: applyAmbiencePreset,
    setSleepTimer: setAmbienceSleepTimer,
    resetAll: resetAllAmbience,
  };
}
