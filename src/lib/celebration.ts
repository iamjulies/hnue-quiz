import confetti, { type Shape } from 'canvas-confetti';

const CELEBRATION_COLORS = ['#f59e0b', '#6366f1', '#10b981', '#ec4899', '#f97316', '#fbbf24'];

function getCelebrationShapes(): Shape[] {
  try {
    if (typeof confetti.shapeFromPath === 'function') {
      const ribbonWave = confetti.shapeFromPath({
        path: 'M0 8 C3 2, 7 2, 10 8 C13 14, 17 14, 20 8 L20 11 C17 17, 13 17, 10 11 C7 5, 3 5, 0 11 Z',
      });
      const ribbonCurl = confetti.shapeFromPath({
        path: 'M2 12 C2 4, 10 2, 14 7 C17 11, 12 16, 8 13 C5 11, 8 6, 13 6 C18 6, 22 10, 22 16 L19 16 C19 12, 16 9, 13 9 C10 9, 9 11, 10 12 C12 13, 13 10, 11 8 C9 6, 5 7, 5 12 Z',
      });
      return [ribbonWave, ribbonCurl, 'circle', 'square'];
    }
  } catch {
    // Fallback cleanly to built-in shapes when Path2D is unavailable
  }
  return ['circle', 'square'];
}

/**
 * Fires multi-burst fireworks and curly ribbon confetti from center and both sides.
 * Returns a cleanup handler that cancels pending bursts and resets the confetti canvas.
 */
export function launchCelebrationFireworks(): () => void {
  const timers: number[] = [];
  const shapes = getCelebrationShapes();

  const fire = (opts: confetti.Options) => {
    try {
      void confetti({
        colors: CELEBRATION_COLORS,
        shapes,
        scalar: 1.15,
        ticks: 220,
        gravity: 0.95,
        ...opts,
      });
    } catch {
      // Ignore if canvas context cannot be created in headless/test environments
    }
  };

  // Burst 1: immediate center + dual side cannons
  fire({
    particleCount: 85,
    spread: 85,
    startVelocity: 48,
    origin: { x: 0.5, y: 0.58 },
  });
  fire({
    particleCount: 55,
    angle: 60,
    spread: 62,
    startVelocity: 54,
    origin: { x: 0.06, y: 0.66 },
  });
  fire({
    particleCount: 55,
    angle: 120,
    spread: 62,
    startVelocity: 54,
    origin: { x: 0.94, y: 0.66 },
  });

  // Burst 2: aerial left & right bursts
  timers.push(
    window.setTimeout(() => {
      fire({
        particleCount: 55,
        spread: 100,
        startVelocity: 36,
        origin: { x: 0.25, y: 0.34 },
      });
      fire({
        particleCount: 55,
        spread: 100,
        startVelocity: 36,
        origin: { x: 0.75, y: 0.34 },
      });
    }, 380),
  );

  // Burst 3: grand finale crown + side ribbons
  timers.push(
    window.setTimeout(() => {
      fire({
        particleCount: 80,
        spread: 120,
        startVelocity: 42,
        scalar: 1.25,
        origin: { x: 0.5, y: 0.3 },
      });
      fire({
        particleCount: 38,
        angle: 55,
        spread: 55,
        startVelocity: 46,
        origin: { x: 0.08, y: 0.52 },
      });
      fire({
        particleCount: 38,
        angle: 125,
        spread: 55,
        startVelocity: 46,
        origin: { x: 0.92, y: 0.52 },
      });
    }, 820),
  );

  return () => {
    for (const id of timers) {
      window.clearTimeout(id);
    }
    try {
      confetti.reset();
    } catch {
      // Ignore cleanup errors
    }
  };
}
