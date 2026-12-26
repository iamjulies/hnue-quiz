import { computeAllUserBadges, type UserBadgeItem } from '../../lib/badges';
import { resolveStreakFreezes, toLocalDateKey } from '../../lib/streakFreeze';
import type { Attempt, Quiz } from '../../types/database';

export type { UserBadgeItem };

export interface HeatmapCell {
  dateKey: string;
  label: string;
  weekdayLabel: string;
  fullDateLabel: string;
  monthIndex: number;
  dayOfMonth: number;
  count: number;
  questionCount: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
  isFuture: boolean;
  isFrozen: boolean;
}

export interface CurrentWeekDayStatus {
  dateKey: string;
  shortLabel: string;
  active: boolean;
  frozen: boolean;
  isToday: boolean;
  isFuture: boolean;
}

export interface StreakHeatmapResult {
  currentStreak: number;
  bestStreak: number;
  weeks: HeatmapCell[][];
  totalActiveDays: number;
  todayActive: boolean;
  yesterdayActive: boolean;
  yesterdayFrozen: boolean;
  currentWeekDays: CurrentWeekDayStatus[];
  freezeDateKeys: string[];
  newlyFrozenDates: string[];
  availableShields: number;
  maxShields: number;
}

export interface WrappedCourseSummary {
  name: string;
  code: string;
  attemptsCount: number;
  avgScore: number;
  sharePct: number;
}

export interface WrappedStats {
  period: 'month' | 'year';
  periodLabel: string;
  attemptCount: number;
  totalQuestionsConquered: number;
  totalDurationSec: number;
  bestScore: number;
  avgScore: number;
  maxStreak: number;
  favoriteCourse: WrappedCourseSummary | null;
  personaTitle: string;
  personaSubtitle: string;
  peakHourLabel: string;
  mistakesReviewedQuestions: number;
  weeklyBars: number[];
  unlockedBadges: UserBadgeItem[];
}

export interface ComputeStreakOptions {
  persistedFreezeDates?: string[] | null;
  isPrevWeekTop5?: boolean;
}

const WEEKDAY_FULL_LABELS = [
  'Thứ Hai',
  'Thứ Ba',
  'Thứ Tư',
  'Thứ Năm',
  'Thứ Sáu',
  'Thứ Bảy',
  'Chủ Nhật',
] as const;

const WEEKDAY_SHORT_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;

function computeHeatmapLevel(attemptsCount: number, questionsCount: number): 0 | 1 | 2 | 3 | 4 {
  if (attemptsCount <= 0 && questionsCount <= 0) return 0;
  if (questionsCount > 60) return 4;
  if (questionsCount >= 36) return 3;
  if (questionsCount >= 16) return 2;
  return 1;
}

export function computeStreaksAndHeatmap(
  attempts: Attempt[],
  options?: ComputeStreakOptions,
): StreakHeatmapResult {
  const countsByDay = new Map<string, number>();
  const questionsByDay = new Map<string, number>();
  for (const a of attempts) {
    if (!a.completed_at) continue;
    const d = new Date(a.completed_at);
    if (Number.isNaN(d.getTime())) continue;
    const key = toLocalDateKey(d);
    countsByDay.set(key, (countsByDay.get(key) ?? 0) + 1);
    const qCount = Math.max(0, Number(a.total_questions) || 0);
    questionsByDay.set(key, (questionsByDay.get(key) ?? 0) + qCount);
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayKey = toLocalDateKey(today);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const yesterdayKey = toLocalDateKey(yesterday);

  const activeDayKeys = new Set(countsByDay.keys());
  const freezeRes = resolveStreakFreezes({
    activeDayKeys,
    persistedFreezeDates: options?.persistedFreezeDates,
    isPrevWeekTop5: options?.isPrevWeekTop5,
    today,
  });
  const freezeSet = new Set(freezeRes.freezeDateKeys);

  const todayActive = countsByDay.has(todayKey);
  const yesterdayActive = countsByDay.has(yesterdayKey);
  const yesterdayFrozen = freezeSet.has(yesterdayKey) && !yesterdayActive;

  // Current streak (today or yesterday backwards, bridged by freezeSet; counts real active days)
  let currentStreak = 0;
  const cursor = new Date(today);
  if (!countsByDay.has(toLocalDateKey(cursor)) && !freezeSet.has(toLocalDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (countsByDay.has(toLocalDateKey(cursor)) || freezeSet.has(toLocalDateKey(cursor))) {
    if (countsByDay.has(toLocalDateKey(cursor))) {
      currentStreak += 1;
    }
    cursor.setDate(cursor.getDate() - 1);
  }

  // Best streak across all active + frozen days (counts real active days in each unbroken chain)
  const allStreakKeys = Array.from(new Set([...countsByDay.keys(), ...freezeSet])).sort();
  let bestStreak = 0;
  let running = 0;
  let prevTime: number | null = null;
  for (const key of allStreakKeys) {
    const [yy, mm, dd] = key.split('-').map(Number);
    const utcDay = Date.UTC(yy, mm - 1, dd);
    const isReal = countsByDay.has(key);
    if (prevTime !== null && utcDay - prevTime === 86_400_000) {
      if (isReal) running += 1;
    } else {
      running = isReal ? 1 : 0;
    }
    if (running > bestStreak) bestStreak = running;
    prevTime = utcDay;
  }

  // 52-week (1 year) heatmap ending on today's week Sunday (aligned Mon-Sun)
  const todayDow = today.getDay(); // 0=Sun..6=Sat
  const diffToMonday = todayDow === 0 ? 6 : todayDow - 1;
  const currentWeekMonday = new Date(today);
  currentWeekMonday.setDate(today.getDate() - diffToMonday);

  const TOTAL_WEEKS = 52;
  const startMonday = new Date(currentWeekMonday);
  startMonday.setDate(currentWeekMonday.getDate() - (TOTAL_WEEKS - 1) * 7);

  const weeks: HeatmapCell[][] = [];
  for (let w = 0; w < TOTAL_WEEKS; w++) {
    const col: HeatmapCell[] = [];
    for (let r = 0; r < 7; r++) {
      const cellDate = new Date(startMonday);
      cellDate.setDate(startMonday.getDate() + w * 7 + r);
      const dateKey = toLocalDateKey(cellDate);
      const count = countsByDay.get(dateKey) ?? 0;
      const questionCount = questionsByDay.get(dateKey) ?? 0;
      const isFrozen = freezeSet.has(dateKey) && count === 0;
      const dd = String(cellDate.getDate()).padStart(2, '0');
      const mm = String(cellDate.getMonth() + 1).padStart(2, '0');
      const yyyy = cellDate.getFullYear();
      col.push({
        dateKey,
        label: `${dd}/${mm}`,
        weekdayLabel: WEEKDAY_FULL_LABELS[r],
        fullDateLabel: `${dd}/${mm}/${yyyy}`,
        monthIndex: cellDate.getMonth() + 1,
        dayOfMonth: cellDate.getDate(),
        count,
        questionCount,
        level: computeHeatmapLevel(count, questionCount),
        isToday: dateKey === todayKey,
        isFuture: cellDate.getTime() > today.getTime(),
        isFrozen,
      });
    }
    weeks.push(col);
  }

  const currentWeekDays: CurrentWeekDayStatus[] = Array.from({ length: 7 }, (_, r) => {
    const d = new Date(currentWeekMonday);
    d.setDate(currentWeekMonday.getDate() + r);
    const key = toLocalDateKey(d);
    const active = countsByDay.has(key);
    return {
      dateKey: key,
      shortLabel: WEEKDAY_SHORT_LABELS[r],
      active,
      frozen: freezeSet.has(key) && !active,
      isToday: key === todayKey,
      isFuture: d.getTime() > today.getTime(),
    };
  });

  return {
    currentStreak,
    bestStreak,
    weeks,
    totalActiveDays: countsByDay.size,
    todayActive,
    yesterdayActive,
    yesterdayFrozen,
    currentWeekDays,
    freezeDateKeys: freezeRes.freezeDateKeys,
    newlyFrozenDates: freezeRes.newlyFrozenDates,
    availableShields: freezeRes.availableShields,
    maxShields: freezeRes.maxShields,
  };
}

export function computeUserBadges(params: {
  attempts: Attempt[];
  myQuizzes: Quiz[];
  bestStreak: number;
  isTop3Week?: boolean;
  isTop3Month?: boolean;
}): UserBadgeItem[] {
  return computeAllUserBadges(params);
}

export interface WrappedWindowInfo {
  isOpen: boolean;
  periodLabel: string;
  dataStart: Date;
  dataEnd: Date;
  daysRemaining: number;
  daysUntilOpen: number;
  nextOpenLabel: string;
}

export interface WrappedAvailability {
  month: WrappedWindowInfo;
  year: WrappedWindowInfo;
  anyOpen: boolean;
  defaultPeriod: 'month' | 'year';
  bannerLabel: string;
}

export function getWrappedAvailability(now = new Date()): WrappedAvailability {
  const y = now.getFullYear();
  const m = now.getMonth(); // 0..11
  const d = now.getDate(); // 1..31
  const todayStart = new Date(y, m, d, 0, 0, 0, 0);

  // 1. Wrapped Tháng (tổng kết tháng vừa qua, mở ngày 01..07 tháng hiện tại)
  const prevMonthYear = m === 0 ? y - 1 : y;
  const prevMonthIdx = m === 0 ? 11 : m - 1;
  const monthDataStart = new Date(prevMonthYear, prevMonthIdx, 1, 0, 0, 0, 0);
  const monthDataEnd = new Date(prevMonthYear, prevMonthIdx + 1, 0, 23, 59, 59, 999);
  const monthIsOpen = d >= 1 && d <= 7;
  const monthDaysRemaining = monthIsOpen ? 7 - d + 1 : 0;

  const nextMonthOpenYear = m === 11 ? y + 1 : y;
  const nextMonthOpenIdx = m === 11 ? 0 : m + 1;
  const nextMonthOpenDate = new Date(nextMonthOpenYear, nextMonthOpenIdx, 1, 0, 0, 0, 0);
  const monthDaysUntilOpen = monthIsOpen
    ? 0
    : Math.max(1, Math.round((nextMonthOpenDate.getTime() - todayStart.getTime()) / 86_400_000));
  const monthNextOpenLabel = `01/${String(nextMonthOpenIdx + 1).padStart(2, '0')}/${nextMonthOpenYear}`;

  const monthInfo: WrappedWindowInfo = {
    isOpen: monthIsOpen,
    periodLabel: `Tháng ${prevMonthIdx + 1}/${prevMonthYear}`,
    dataStart: monthDataStart,
    dataEnd: monthDataEnd,
    daysRemaining: monthDaysRemaining,
    daysUntilOpen: monthDaysUntilOpen,
    nextOpenLabel: monthNextOpenLabel,
  };

  // 2. Wrapped Năm Y: tổng kết trọn năm dương lịch (01/01/Y -> 31/12/Y),
  //    mở từ 31/12/Y đến hết 07/01/(Y+1) để kịp xem & tải poster dịp Giao thừa và tuần đầu năm mới
  const isYearEveOpen = m === 11 && d === 31;
  const isYearNewWeekOpen = m === 0 && d <= 7;
  const targetWrappedYear = isYearNewWeekOpen ? y - 1 : y;
  const yearDataStart = new Date(targetWrappedYear, 0, 1, 0, 0, 0, 0);
  const yearDataEnd = new Date(targetWrappedYear, 11, 31, 23, 59, 59, 999);
  const yearIsOpen = isYearEveOpen || isYearNewWeekOpen;
  const yearDaysRemaining = isYearEveOpen ? 8 : isYearNewWeekOpen ? 7 - d + 1 : 0;
  const nextYearOpenDate = new Date(targetWrappedYear, 11, 31, 0, 0, 0, 0);
  const yearDaysUntilOpen = yearIsOpen
    ? 0
    : Math.max(1, Math.round((nextYearOpenDate.getTime() - todayStart.getTime()) / 86_400_000));
  const yearNextOpenLabel = `31/12/${targetWrappedYear}`;

  const yearInfo: WrappedWindowInfo = {
    isOpen: yearIsOpen,
    periodLabel: `Năm ${targetWrappedYear}`,
    dataStart: yearDataStart,
    dataEnd: yearDataEnd,
    daysRemaining: yearDaysRemaining,
    daysUntilOpen: yearDaysUntilOpen,
    nextOpenLabel: yearNextOpenLabel,
  };

  const anyOpen = monthInfo.isOpen || yearInfo.isOpen;
  const defaultPeriod: 'month' | 'year' =
    monthInfo.isOpen ? 'month' : yearInfo.isOpen ? 'year' : 'month';

  let bannerLabel: string;
  if (monthInfo.isOpen && yearInfo.isOpen) {
    bannerLabel = `Wrapped ${yearInfo.periodLabel} & ${monthInfo.periodLabel} đang mở`;
  } else if (monthInfo.isOpen) {
    bannerLabel = `Wrapped ${monthInfo.periodLabel} đã mở (còn ${monthInfo.daysRemaining} ngày)`;
  } else if (yearInfo.isOpen) {
    bannerLabel = `Wrapped ${yearInfo.periodLabel} đang mở (còn ${yearInfo.daysRemaining} ngày)`;
  } else {
    const minWait = Math.min(monthInfo.daysUntilOpen, yearInfo.daysUntilOpen);
    bannerLabel = `Wrapped sắp mở (còn ${minWait} ngày)`;
  }

  return {
    month: monthInfo,
    year: yearInfo,
    anyOpen,
    defaultPeriod,
    bannerLabel,
  };
}

export function computeWrappedStats(params: {
  attempts: Attempt[];
  myQuizzes: Quiz[];
  period: 'month' | 'year';
  now?: Date;
}): WrappedStats {
  const { attempts, myQuizzes, period, now = new Date() } = params;
  const availability = getWrappedAvailability(now);
  const windowInfo = period === 'year' ? availability.year : availability.month;
  const startMs = windowInfo.dataStart.getTime();
  const endMs = windowInfo.dataEnd.getTime();

  const periodAttempts = attempts.filter((a) => {
    if (!a.completed_at) return false;
    const t = new Date(a.completed_at).getTime();
    return t >= startMs && t <= endMs;
  });

  const periodLabel = windowInfo.periodLabel;

  const attemptCount = periodAttempts.length;
  const totalQuestionsConquered = periodAttempts.reduce(
    (sum, a) => sum + (a.total_questions || 0),
    0,
  );
  const totalDurationSec = periodAttempts.reduce(
    (sum, a) => sum + (a.duration_seconds || 0),
    0,
  );
  const scores = periodAttempts.map((a) => Number(a.score) || 0);
  const bestScore = attemptCount > 0 ? Math.max(...scores) : 0;
  const avgScore =
    attemptCount > 0 ? scores.reduce((s, v) => s + v, 0) / attemptCount : 0;

  const { bestStreak } = computeStreaksAndHeatmap(periodAttempts);

  // Favorite course
  const courseMap = new Map<
    string,
    { name: string; code: string; count: number; scoreSum: number }
  >();
  for (const a of periodAttempts) {
    const c = a.quiz?.course;
    const key = c?.id || 'general';
    const cur = courseMap.get(key) || {
      name: c?.name || 'Học phần tổng hợp',
      code: c?.code || 'HNUE',
      count: 0,
      scoreSum: 0,
    };
    cur.count += 1;
    cur.scoreSum += Number(a.score) || 0;
    courseMap.set(key, cur);
  }
  let favoriteCourse: WrappedCourseSummary | null = null;
  for (const entry of courseMap.values()) {
    if (!favoriteCourse || entry.count > favoriteCourse.attemptsCount) {
      favoriteCourse = {
        name: entry.name,
        code: entry.code,
        attemptsCount: entry.count,
        avgScore: entry.scoreSum / entry.count,
        sharePct: attemptCount > 0 ? Math.round((entry.count / attemptCount) * 100) : 0,
      };
    }
  }

  // Peak study hour & persona
  const hourBuckets = new Array<number>(24).fill(0);
  let nightCount = 0;
  let morningCount = 0;
  let mistakesAttempts = 0;
  let mistakesReviewedQuestions = 0;

  for (const a of periodAttempts) {
    if (a.mode === 'mistakes') {
      mistakesAttempts += 1;
      mistakesReviewedQuestions += a.correct_count || 0;
    }
    const h = new Date(a.completed_at).getHours();
    hourBuckets[h] += 1;
    if (h >= 22 || h < 5) nightCount += 1;
    if (h >= 5 && h < 9) morningCount += 1;
  }

  let peakHour = 20;
  let peakCount = -1;
  hourBuckets.forEach((cnt, h) => {
    if (cnt > peakCount) {
      peakCount = cnt;
      peakHour = h;
    }
  });
  const peakHourLabel =
    attemptCount > 0
      ? `${String(peakHour).padStart(2, '0')}:00 – ${String((peakHour + 1) % 24).padStart(2, '0')}:00`
      : 'Chưa xác định';

  let personaTitle = 'Chiến thần ôn thi';
  let personaSubtitle = 'Ôn luyện đều đặn, giữ nhịp độ ổn định suốt kỳ.';
  if (attemptCount > 0) {
    if (nightCount / attemptCount >= 0.35) {
      personaTitle = 'Cú đêm chăm chỉ';
      personaSubtitle = 'Càng về khuya não càng sáng, cày đề xuyên màn đêm.';
    } else if (mistakesAttempts / attemptCount >= 0.25) {
      personaTitle = 'Thợ săn câu sai';
      personaSubtitle = 'Sai ở đâu gỡ ngay ở đó, không bỏ sót lỗ hổng kiến thức.';
    } else if (morningCount / attemptCount >= 0.35) {
      personaTitle = 'Chiến binh bình minh';
      personaSubtitle = 'Khởi động ngày mới bằng những bộ đề chất lượng.';
    } else if (avgScore >= 8.5) {
      personaTitle = 'Học bá toàn diện';
      personaSubtitle = 'Phong độ cực cao với điểm trung bình ấn tượng.';
    }
  }

  // 4-week mini bar chart (last 4 weeks of periodAttempts)
  const weeklyBars = [0, 0, 0, 0];
  const nowMs = now.getTime();
  for (const a of periodAttempts) {
    const diffDays = Math.floor((nowMs - new Date(a.completed_at).getTime()) / 86_400_000);
    if (diffDays >= 0 && diffDays < 28) {
      const weekIdx = 3 - Math.floor(diffDays / 7);
      if (weekIdx >= 0 && weekIdx < 4) {
        weeklyBars[weekIdx] += a.total_questions || 1;
      }
    }
  }

  const overallStreaks = computeStreaksAndHeatmap(attempts);
  const allBadges = computeUserBadges({
    attempts,
    myQuizzes,
    bestStreak: overallStreaks.bestStreak,
  });

  return {
    period,
    periodLabel,
    attemptCount,
    totalQuestionsConquered,
    totalDurationSec,
    bestScore,
    avgScore,
    maxStreak: bestStreak,
    favoriteCourse,
    personaTitle,
    personaSubtitle,
    peakHourLabel,
    mistakesReviewedQuestions,
    weeklyBars,
    unlockedBadges: allBadges.filter((b) => b.unlocked),
  };
}
