import { useEffect, useRef, useState } from 'react';

/**
 * Suspends non-essential Supabase Realtime subscriptions after the browser tab
 * stays continuously hidden for `idleMs` (default 60s), and resumes immediately
 * when the tab becomes visible or regains window focus.
 */
export function useRealtimeIdleSuspend(idleMs = 60_000): boolean {
  const [isSuspended, setIsSuspended] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const scheduleSuspend = () => {
      if (timerRef.current !== null) return;
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (document.visibilityState === 'hidden') {
          setIsSuspended(true);
        }
      }, idleMs);
    };

    const resumeNow = () => {
      clearTimer();
      setIsSuspended(false);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        scheduleSuspend();
      } else {
        resumeNow();
      }
    };

    const onFocus = () => {
      if (document.visibilityState !== 'hidden') {
        resumeNow();
      }
    };

    if (document.visibilityState === 'hidden') {
      scheduleSuspend();
    }

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);

    return () => {
      clearTimer();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
    };
  }, [idleMs]);

  return isSuspended;
}
