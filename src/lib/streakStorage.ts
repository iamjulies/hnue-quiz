export const HNUE_STREAK_UPDATED_EVENT = 'hnue-streak-updated';

function getTodayVnDateKey(): string {
  const vnNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return vnNow.toISOString().slice(0, 10);
}

function getStorageKey(userId: string): string {
  return `hnue_streak_cache_v1:${userId}`;
}

export function readCachedUserStreak(userId?: string | null): number {
  if (!userId || typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId));
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { streak?: number; dateKey?: string } | null;
    if (!parsed || typeof parsed.streak !== 'number' || parsed.streak <= 0) return 0;
    return Math.max(0, Math.floor(parsed.streak));
  } catch {
    return 0;
  }
}

export function saveCachedUserStreak(userId: string | undefined | null, streak: number): void {
  if (!userId || typeof window === 'undefined') return;
  const safeStreak = Math.max(0, Math.floor(Number(streak) || 0));
  try {
    window.localStorage.setItem(
      getStorageKey(userId),
      JSON.stringify({ streak: safeStreak, dateKey: getTodayVnDateKey() }),
    );
    window.dispatchEvent(
      new CustomEvent(HNUE_STREAK_UPDATED_EVENT, {
        detail: { userId, streak: safeStreak },
      }),
    );
  } catch {
    // ignore storage errors
  }
}
