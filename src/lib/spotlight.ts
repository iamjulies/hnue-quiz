/**
 * Global delegated pointer-tracking for `.hnue-spotlight-card` elements.
 * Runs only on hover-capable fine pointers with motion enabled; 0 React re-renders.
 */
export function initGlobalSpotlight(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const hoverQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
  const motionQuery = window.matchMedia('(prefers-reduced-motion: no-preference)');
  if (!hoverQuery.matches || !motionQuery.matches) {
    return () => {};
  }

  let rafId = 0;
  let pendingClientX = 0;
  let pendingClientY = 0;
  let pendingTarget: HTMLElement | null = null;

  const flush = () => {
    rafId = 0;
    const el = pendingTarget;
    if (!el || !el.isConnected) return;
    const rect = el.getBoundingClientRect();
    const x = pendingClientX - rect.left;
    const y = pendingClientY - rect.top;
    el.style.setProperty('--spot-x', `${x.toFixed(1)}px`);
    el.style.setProperty('--spot-y', `${y.toFixed(1)}px`);
  };

  const handlePointerMove = (event: PointerEvent) => {
    if (!hoverQuery.matches || !motionQuery.matches) return;
    const rawTarget = event.target as Element | null;
    const card = rawTarget?.closest?.('.hnue-spotlight-card') as HTMLElement | null;
    if (!card) return;
    pendingTarget = card;
    pendingClientX = event.clientX;
    pendingClientY = event.clientY;
    if (!rafId) {
      rafId = window.requestAnimationFrame(flush);
    }
  };

  document.addEventListener('pointermove', handlePointerMove, { passive: true });
  return () => {
    document.removeEventListener('pointermove', handlePointerMove);
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };
}
