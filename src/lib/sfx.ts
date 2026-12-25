import { useEffect, useState } from 'react';

const SFX_STORAGE_KEY = 'hnue-sfx-enabled';
export const SFX_CHANGED_EVENT = 'hnue-sfx-changed';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function isSfxEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return localStorage.getItem(SFX_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setSfxEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SFX_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(SFX_CHANGED_EVENT, { detail: enabled }));
}

export function useSfxEnabled(): [boolean, (next: boolean) => void] {
  const [enabled, setEnabledState] = useState<boolean>(() => isSfxEnabled());

  useEffect(() => {
    const onChanged = () => setEnabledState(isSfxEnabled());
    window.addEventListener(SFX_CHANGED_EVENT, onChanged);
    window.addEventListener('storage', onChanged);
    return () => {
      window.removeEventListener(SFX_CHANGED_EVENT, onChanged);
      window.removeEventListener('storage', onChanged);
    };
  }, []);

  const update = (next: boolean) => {
    setSfxEnabled(next);
    setEnabledState(next);
  };

  return [enabled, update];
}

function playTone(
  ctx: AudioContext,
  opts: {
    type?: OscillatorType;
    startFreq: number;
    endFreq?: number;
    startOffset?: number;
    duration: number;
    peakGain: number;
  },
): void {
  const t0 = ctx.currentTime + (opts.startOffset ?? 0);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(opts.startFreq, t0);
  if (opts.endFreq && opts.endFreq !== opts.startFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), t0 + opts.duration);
  }

  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(opts.peakGain, t0 + Math.min(0.012, opts.duration * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + opts.duration + 0.015);
}

/** Soft wooden/plastic tap when selecting an option or navigating questions */
export function playTap(): void {
  if (!isSfxEnabled()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    playTone(ctx, {
      type: 'sine',
      startFreq: 520,
      endFreq: 240,
      duration: 0.048,
      peakGain: 0.09,
    });
  } catch {
    // ignore Web Audio errors
  }
}

/** Gentle two-note chime (C5 -> E5) on correct answer in Study mode */
export function playCorrect(): void {
  if (!isSfxEnabled()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    playTone(ctx, { type: 'sine', startFreq: 523.25, duration: 0.14, peakGain: 0.1 });
    playTone(ctx, {
      type: 'sine',
      startFreq: 659.25,
      startOffset: 0.075,
      duration: 0.22,
      peakGain: 0.12,
    });
  } catch {
    // ignore
  }
}

/** Warm low thud (~150Hz -> 88Hz) on wrong answer in Study mode */
export function playWrong(): void {
  if (!isSfxEnabled()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    playTone(ctx, {
      type: 'triangle',
      startFreq: 155,
      endFreq: 88,
      duration: 0.15,
      peakGain: 0.12,
    });
  } catch {
    // ignore
  }
}

/** Soft paper swish/flip when flipping a flashcard */
export function playFlip(): void {
  if (!isSfxEnabled()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const duration = 0.075;
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1100, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(2400, ctx.currentTime + duration);
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.085, ctx.currentTime + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(ctx.currentTime);
  } catch {
    // ignore
  }
}

/** Uplifting short arpeggio chime on high score (>= 8.5) submission */
export function playCelebration(): void {
  if (!isSfxEnabled()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      playTone(ctx, {
        type: 'sine',
        startFreq: freq,
        startOffset: idx * 0.085,
        duration: idx === notes.length - 1 ? 0.34 : 0.18,
        peakGain: 0.11,
      });
    });
  } catch {
    // ignore
  }
}

/** Light bubbly pop for bookmarks, Hype, and reactions */
export function playPop(): void {
  if (!isSfxEnabled()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    playTone(ctx, {
      type: 'sine',
      startFreq: 420,
      endFreq: 780,
      duration: 0.055,
      peakGain: 0.09,
    });
  } catch {
    // ignore
  }
}
