import type { Attempt, Quiz } from '../../types/database';

export interface HeatmapCell {
  dateKey: string;
  label: string;
  count: number;
  level: 0 | 1 | 2 | 3;
}

export interface StreakHeatmapResult {
  currentStreak: number;
  bestStreak: number;
  weeks: HeatmapCell[][];
  totalActiveDays: number;
}

export interface UserBadgeItem {
  id: string;
  title: string;
  description: string;
  emoji: string;
  unlocked: boolean;
  progressPct: number;
  progressLabel: string;
  accentCls: string;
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

function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeStreaksAndHeatmap(attempts: Attempt[]): StreakHeatmapResult {
  const countsByDay = new Map<string, number>();
  for (const a of attempts) {
    if (!a.completed_at) continue;
    const d = new Date(a.completed_at);
    if (Number.isNaN(d.getTime())) continue;
    const key = toLocalDateKey(d);
    countsByDay.set(key, (countsByDay.get(key) ?? 0) + 1);
  }

  // Current streak (today or yesterday backwards)
  let currentStreak = 0;
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  if (!countsByDay.has(toLocalDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (countsByDay.has(toLocalDateKey(cursor))) {
    currentStreak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Best streak across all active days
  const sortedKeys = Array.from(countsByDay.keys()).sort();
  let bestStreak = 0;
  let running = 0;
  let prevTime: number | null = null;
  for (const key of sortedKeys) {
    const [yy, mm, dd] = key.split('-').map(Number);
    const utcDay = Date.UTC(yy, mm - 1, dd);
    if (prevTime !== null && utcDay - prevTime === 86_400_000) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > bestStreak) bestStreak = running;
    prevTime = utcDay;
  }

  // 12-week (84 days) heatmap ending on today's week Sunday (or aligned Mon-Sun)
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayDow = today.getDay(); // 0=Sun..6=Sat
  const diffToMonday = todayDow === 0 ? 6 : todayDow - 1;
  const currentWeekMonday = new Date(today);
  currentWeekMonday.setDate(today.getDate() - diffToMonday);

  const startMonday = new Date(currentWeekMonday);
  startMonday.setDate(currentWeekMonday.getDate() - 11 * 7);

  const weeks: HeatmapCell[][] = [];
  for (let w = 0; w < 12; w++) {
    const col: HeatmapCell[] = [];
    for (let r = 0; r < 7; r++) {
      const cellDate = new Date(startMonday);
      cellDate.setDate(startMonday.getDate() + w * 7 + r);
      const dateKey = toLocalDateKey(cellDate);
      const count = countsByDay.get(dateKey) ?? 0;
      const level: 0 | 1 | 2 | 3 =
        count >= 3 ? 3 : count === 2 ? 2 : count === 1 ? 1 : 0;
      col.push({
        dateKey,
        label: `${String(cellDate.getDate()).padStart(2, '0')}/${String(
          cellDate.getMonth() + 1,
        ).padStart(2, '0')}`,
        count,
        level,
      });
    }
    weeks.push(col);
  }

  return {
    currentStreak,
    bestStreak,
    weeks,
    totalActiveDays: countsByDay.size,
  };
}

export function computeUserBadges(params: {
  attempts: Attempt[];
  myQuizzes: Quiz[];
  bestStreak: number;
}): UserBadgeItem[] {
  const { attempts, myQuizzes, bestStreak } = params;
  const totalAttempts = attempts.length;
  const bestScore =
    totalAttempts > 0 ? Math.max(...attempts.map((a) => Number(a.score) || 0)) : 0;

  let hasNightAttempt = false;
  for (const a of attempts) {
    if (!a.completed_at) continue;
    const h = new Date(a.completed_at).getHours();
    if (h >= 23 || h < 5) {
      hasNightAttempt = true;
      break;
    }
  }

  const maxOtherQuizAttempts = myQuizzes.reduce((maxVal, q) => {
    if (q.visibility !== 'public') return maxVal;
    return Math.max(maxVal, q.attempt_count ?? 0);
  }, 0);

  return [
    {
      id: 'starter',
      title: 'Khởi động',
      description: 'Hoàn thành ít nhất 1 lượt làm bài',
      emoji: '🚀',
      unlocked: totalAttempts >= 1,
      progressPct: totalAttempts >= 1 ? 100 : 0,
      progressLabel: `${Math.min(1, totalAttempts)}/1 lượt`,
      accentCls:
        'border-indigo-300 bg-gradient-to-br from-indigo-50 to-white dark:border-indigo-700/70 dark:from-indigo-950/50 dark:to-slate-900',
    },
    {
      id: 'busy_bee',
      title: 'Ong chăm chỉ',
      description: 'Đạt chuỗi học liên tiếp ≥ 7 ngày',
      emoji: '🐝',
      unlocked: bestStreak >= 7,
      progressPct: Math.min(100, Math.round((bestStreak / 7) * 100)),
      progressLabel: `${Math.min(7, bestStreak)}/7 ngày`,
      accentCls:
        'border-amber-300 bg-gradient-to-br from-amber-50 to-white dark:border-amber-700/70 dark:from-amber-950/50 dark:to-slate-900',
    },
    {
      id: 'record_holder',
      title: 'Kỷ lục gia',
      description: 'Đạt chuỗi học liên tiếp ≥ 14 ngày',
      emoji: '🔥',
      unlocked: bestStreak >= 14,
      progressPct: Math.min(100, Math.round((bestStreak / 14) * 100)),
      progressLabel: `${Math.min(14, bestStreak)}/14 ngày`,
      accentCls:
        'border-orange-300 bg-gradient-to-br from-orange-50 to-white dark:border-orange-700/70 dark:from-orange-950/50 dark:to-slate-900',
    },
    {
      id: 'score_95',
      title: 'Điểm 9.5+',
      description: 'Đạt tối thiểu 9.5 điểm ở một bộ đề',
      emoji: '🌟',
      unlocked: bestScore >= 9.5,
      progressPct: Math.min(100, Math.round((bestScore / 9.5) * 100)),
      progressLabel: `${bestScore.toFixed(1)}/9.5đ`,
      accentCls:
        'border-emerald-300 bg-gradient-to-br from-emerald-50 to-white dark:border-emerald-700/70 dark:from-emerald-950/50 dark:to-slate-900',
    },
    {
      id: 'perfect_10',
      title: 'Tuyệt đối 10đ',
      description: 'Chinh phục điểm 10 tròn trĩnh',
      emoji: '👑',
      unlocked: bestScore >= 10,
      progressPct: Math.min(100, Math.round((bestScore / 10) * 100)),
      progressLabel: `${bestScore.toFixed(1)}/10đ`,
      accentCls:
        'border-yellow-300 bg-gradient-to-br from-yellow-50 to-white dark:border-yellow-700/70 dark:from-yellow-950/50 dark:to-slate-900',
    },
    {
      id: 'night_owl',
      title: 'Cú đêm',
      description: 'Nộp bài trong khung giờ 23h – 04h',
      emoji: '🦉',
      unlocked: hasNightAttempt,
      progressPct: hasNightAttempt ? 100 : 0,
      progressLabel: hasNightAttempt ? 'Đã mở khóa' : '0/1 lượt đêm',
      accentCls:
        'border-violet-300 bg-gradient-to-br from-violet-50 to-white dark:border-violet-700/70 dark:from-violet-950/50 dark:to-slate-900',
    },
    {
      id: 'community_author',
      title: 'Tác giả cộng đồng',
      description: 'Có đề công khai đạt ≥ 10 lượt làm',
      emoji: '✍️',
      unlocked: maxOtherQuizAttempts >= 10,
      progressPct: Math.min(100, Math.round((maxOtherQuizAttempts / 10) * 100)),
      progressLabel: `${Math.min(10, maxOtherQuizAttempts)}/10 lượt`,
      accentCls:
        'border-sky-300 bg-gradient-to-br from-sky-50 to-white dark:border-sky-700/70 dark:from-sky-950/50 dark:to-slate-900',
    },
  ];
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

  // 2. Wrapped Năm Y: dữ liệu 01/12/(Y-1) -> 30/11/Y, mở từ 01/12/Y -> 31/12/Y
  const yearDataStart = new Date(y - 1, 11, 1, 0, 0, 0, 0);
  const yearDataEnd = new Date(y, 10, 30, 23, 59, 59, 999);
  const yearIsOpen = m === 11; // Tháng 12
  const yearDaysRemaining = yearIsOpen ? 31 - d + 1 : 0;
  const nextYearOpenDate = new Date(y, 11, 1, 0, 0, 0, 0);
  const yearDaysUntilOpen = yearIsOpen
    ? 0
    : Math.max(1, Math.round((nextYearOpenDate.getTime() - todayStart.getTime()) / 86_400_000));
  const yearNextOpenLabel = `01/12/${y}`;

  const yearInfo: WrappedWindowInfo = {
    isOpen: yearIsOpen,
    periodLabel: `Năm ${y}`,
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
