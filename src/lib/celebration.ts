import confetti from 'canvas-confetti';

const CELEBRATION_COLORS = ['#f59e0b', '#6366f1', '#10b981', '#ec4899', '#f97316', '#fbbf24'];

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

/**
 * Fires smooth 60fps celebration confetti without OffscreenCanvas worker flicker.
 * Returns a cleanup handler that cancels pending bursts and resets the confetti canvas.
 */
export function launchCelebrationFireworks(): () => void {
  const timers: number[] = [];
  let instance: ReturnType<typeof confetti.create> | null = null;

  try {
    instance = getConfettiInstance();
  } catch {
    return () => {};
  }

  const fire = (opts: confetti.Options) => {
    if (!instance) return;
    try {
      void instance({
        colors: CELEBRATION_COLORS,
        shapes: ['circle', 'square'],
        scalar: 1.05,
        ticks: 180,
        gravity: 0.95,
        zIndex: 9999,
        disableForReducedMotion: true,
        ...opts,
      });
    } catch {
      // Ignore if canvas context cannot be created in headless/test environments
    }
  };

  // Burst 1: immediate center + dual side cannons (145 particles)
  fire({
    particleCount: 65,
    spread: 80,
    startVelocity: 45,
    origin: { x: 0.5, y: 0.58 },
  });
  fire({
    particleCount: 40,
    angle: 60,
    spread: 58,
    startVelocity: 50,
    origin: { x: 0.06, y: 0.66 },
  });
  fire({
    particleCount: 40,
    angle: 120,
    spread: 58,
    startVelocity: 50,
    origin: { x: 0.94, y: 0.66 },
  });

  // Burst 2: aerial finale (55 particles, total ~200)
  timers.push(
    window.setTimeout(() => {
      fire({
        particleCount: 55,
        spread: 105,
        startVelocity: 38,
        origin: { x: 0.5, y: 0.34 },
      });
    }, 360),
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
