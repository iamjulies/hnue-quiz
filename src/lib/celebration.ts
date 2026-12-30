import confetti from 'canvas-confetti';

const CELEBRATION_COLORS = ['#f59e0b', '#6366f1', '#10b981', '#ec4899', '#f97316', '#fbbf24'];
const TET_CELEBRATION_COLORS = ['#fbbf24', '#f59e0b', '#fde68a', '#dc2626', '#e11d48', '#fef08a'];

let sharedConfettiInstance: ReturnType<typeof confetti.create> | null = null;

function getConfettiInstance() {
  if (sharedConfettiInstance) return sharedConfettiInstance;
  // Tắt OffscreenCanvas worker (useWorker: false) để tránh xung đột GPU compositor gây nhấp nháy màn hình
  sharedConfettiInstance = confetti.create(undefined as unknown as HTMLCanvasElement, {
    resize: true,
    useWorker: false,
  });
  return sharedConfettiInstance;
}

export interface CelebrationOptions {
  theme?: string;
  colors?: string[];
  mini?: boolean;
}

/**
 * Fires smooth 60fps celebration confetti without OffscreenCanvas worker flicker.
 * Returns a cleanup handler that cancels pending bursts and resets the confetti canvas.
 */
export function launchCelebrationFireworks(options?: CelebrationOptions): () => void {
  const timers: number[] = [];
  let instance: ReturnType<typeof confetti.create> | null = null;

  try {
    instance = getConfettiInstance();
  } catch {
    return () => {};
  }

  const isTetTheme =
    options?.theme === 'tet' ||
    (typeof document !== 'undefined' && document.documentElement.classList.contains('theme-tet'));
  const colors = options?.colors ?? (isTetTheme ? TET_CELEBRATION_COLORS : CELEBRATION_COLORS);
  const isMini = Boolean(options?.mini || isTetTheme);

  const fire = (opts: confetti.Options) => {
    if (!instance) return;
    try {
      void instance({
        colors,
        shapes: ['circle', 'square'],
        scalar: isMini ? 0.92 : 1.05,
        ticks: isMini ? 150 : 180,
        gravity: 0.95,
        zIndex: 9999,
        disableForReducedMotion: true,
        ...opts,
      });
    } catch {
      // Ignore if canvas context cannot be created in headless/test environments
    }
  };

  // Burst 1: immediate center + dual side cannons
  fire({
    particleCount: isMini ? 42 : 65,
    spread: isMini ? 68 : 80,
    startVelocity: isMini ? 38 : 45,
    origin: { x: 0.5, y: 0.58 },
  });
  fire({
    particleCount: isMini ? 24 : 40,
    angle: 60,
    spread: 54,
    startVelocity: isMini ? 42 : 50,
    origin: { x: 0.06, y: 0.66 },
  });
  fire({
    particleCount: isMini ? 24 : 40,
    angle: 120,
    spread: 54,
    startVelocity: isMini ? 42 : 50,
    origin: { x: 0.94, y: 0.66 },
  });

  // Burst 2: aerial finale
  timers.push(
    window.setTimeout(() => {
      fire({
        particleCount: isMini ? 32 : 55,
        spread: isMini ? 88 : 105,
        startVelocity: isMini ? 32 : 38,
        origin: { x: 0.5, y: 0.34 },
      });
    }, 340),
  );

  return () => {
    for (const id of timers) {
      window.clearTimeout(id);
    }
    try {
      instance?.reset();
    } catch {
      // Ignore cleanup errors
    }
  };
}
