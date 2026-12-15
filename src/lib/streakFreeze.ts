export const MAX_STREAK_SHIELDS = 2;

const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDateKeyUtcDay(key: string): number {
  const [yy, mm, dd] = key.split('-').map(Number);
  return Date.UTC(yy, mm - 1, dd);
}

function addDaysToKey(key: string, days: number): string {
  const utc = parseDateKeyUtcDay(key) + days * 86_400_000;
  const d = new Date(utc);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export interface ResolveStreakFreezeInput {
  activeDayKeys: Set<string>;
  persistedFreezeDates?: string[] | null;
  isPrevWeekTop5?: boolean;
  today?: Date;
}

export interface ResolveStreakFreezeResult {
  freezeDateKeys: string[];
  newlyFrozenDates: string[];
  availableShields: number;
  maxShields: number;
}

/**
 * Resolves earned & consumed Streak Shields (max 2 stored at a time):
 * - +1 shield for every 7 consecutive real study days.
 * - +1 shield for placing in Top 5 of the previous week (for current week).
 * - Auto-consumes 1 shield to bridge a single missed day (never 2+ consecutive missed days).
 */
export function resolveStreakFreezes({
  activeDayKeys,
  persistedFreezeDates,
  isPrevWeekTop5 = false,
  today = new Date(),
}: ResolveStreakFreezeInput): ResolveStreakFreezeResult {
  const todayLocal = new Date(today);
  todayLocal.setHours(0, 0, 0, 0);
  const todayKey = toLocalDateKey(todayLocal);
  const yesterdayKey = addDaysToKey(todayKey, -1);
  const twoDaysAgoKey = addDaysToKey(todayKey, -2);

  const persistedSet = new Set(
    (persistedFreezeDates ?? []).filter(
      (k) => DATE_KEY_REGEX.test(k) && !activeDayKeys.has(k) && k <= yesterdayKey,
    ),
  );

  // Current week Monday key (used to grant the Top 5 previous week shield once for this week)
  const dow = todayLocal.getDay();
  const diffToMonday = dow === 0 ? 6 : dow - 1;
  const currentWeekMonday = new Date(todayLocal);
  currentWeekMonday.setDate(todayLocal.getDate() - diffToMonday);
  const currentWeekMondayKey = toLocalDateKey(currentWeekMonday);

  // Walk chronologically from the earliest active/frozen day up to yesterday
  const allKeys = Array.from(new Set([...activeDayKeys, ...persistedSet])).sort();
  let shields = 0;
  let realStreakRun = 0;
  let grantedTop5ThisWeek = false;
  const newlyFrozen: string[] = [];

  if (allKeys.length > 0) {
    const startKey = allKeys[0];
    let cursorKey = startKey;

    while (cursorKey <= yesterdayKey) {
      if (isPrevWeekTop5 && !grantedTop5ThisWeek && cursorKey >= currentWeekMondayKey) {
        shields = Math.min(MAX_STREAK_SHIELDS, shields + 1);
        grantedTop5ThisWeek = true;
      }

      if (activeDayKeys.has(cursorKey)) {
        realStreakRun += 1;
        if (realStreakRun > 0 && realStreakRun % 7 === 0) {
          shields = Math.min(MAX_STREAK_SHIELDS, shields + 1);
        }
      } else if (persistedSet.has(cursorKey)) {
        shields = Math.max(0, shields - 1);
      } else {
        // Missed day: check if it is an isolated 1-day gap between two active/frozen days
        const prevKey = addDaysToKey(cursorKey, -1);
        const nextKey = addDaysToKey(cursorKey, 1);
        const prevAlive = activeDayKeys.has(prevKey) || persistedSet.has(prevKey);
        const nextIsActive = activeDayKeys.has(nextKey);
        const isYesterdaySingleGap =
          cursorKey === yesterdayKey &&
          (activeDayKeys.has(twoDaysAgoKey) || persistedSet.has(twoDaysAgoKey));

        if (prevAlive && (nextIsActive || isYesterdaySingleGap) && shields > 0) {
          persistedSet.add(cursorKey);
          newlyFrozen.push(cursorKey);
          shields = Math.max(0, shields - 1);
        } else {
          realStreakRun = 0;
        }
      }

      cursorKey = addDaysToKey(cursorKey, 1);
    }
  }

  // If today is active and we haven't checked Top 5 bonus yet (e.g. today is Monday & no keys before today)
  if (isPrevWeekTop5 && !grantedTop5ThisWeek) {
    shields = Math.min(MAX_STREAK_SHIELDS, shields + 1);
  }
  if (activeDayKeys.has(todayKey)) {
    const yAlive = activeDayKeys.has(yesterdayKey) || persistedSet.has(yesterdayKey);
    const nextRun = yAlive ? realStreakRun + 1 : 1;
    if (nextRun > 0 && nextRun % 7 === 0) {
      shields = Math.min(MAX_STREAK_SHIELDS, shields + 1);
    }
  }

  return {
    freezeDateKeys: Array.from(persistedSet).sort(),
    newlyFrozenDates: newlyFrozen,
    availableShields: Math.max(0, Math.min(MAX_STREAK_SHIELDS, shields)),
    maxShields: MAX_STREAK_SHIELDS,
  };
}
