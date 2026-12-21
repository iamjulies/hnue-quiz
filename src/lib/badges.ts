import type { Attempt, Quiz } from '../types/database';

export type BadgeCategory = 'streak' | 'score' | 'habit' | 'community';
export type BadgeRarity = 'common' | 'rare' | 'epic' | 'secret';

export interface BadgeDefinition {
  id: string;
  category: BadgeCategory;
  rarity?: BadgeRarity;
  isSecret?: boolean;
  title: string;
  description: string;
  emoji: string;
  pillCls: string;
  accentCls: string;
}

export interface UserBadgeItem extends BadgeDefinition {
  unlocked: boolean;
  progressPct: number;
  progressLabel: string;
}

export const BADGE_CATEGORY_TABS: Array<{ id: 'all' | BadgeCategory; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'streak', label: 'Chăm chỉ & Streak' },
  { id: 'score', label: 'Điểm số & Phong độ' },
  { id: 'habit', label: 'Thói quen & Chế độ' },
  { id: 'community', label: 'Cộng đồng & Danh hiệu' },
];

export const BADGE_DEFINITIONS: BadgeDefinition[] = [
  // 1. Chăm chỉ & Streak (9)
  {
    id: 'starter',
    category: 'streak',
    rarity: 'common',
    title: 'Bước đầu',
    description: 'Hoàn thành lượt luyện đề đầu tiên',
    emoji: '🚀',
    pillCls:
      'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-300',
    accentCls:
      'border-indigo-300 bg-gradient-to-br from-indigo-50 to-white dark:border-indigo-700/70 dark:from-indigo-950/50 dark:to-slate-900',
  },
  {
    id: 'rookie_10',
    category: 'streak',
    rarity: 'common',
    title: 'Vào nhịp (15)',
    description: 'Hoàn thành ít nhất 15 lượt làm bài',
    emoji: '🎯',
    pillCls:
      'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300',
    accentCls:
      'border-sky-300 bg-gradient-to-br from-sky-50 to-white dark:border-sky-700/70 dark:from-sky-950/50 dark:to-slate-900',
  },
  {
    id: 'warrior_50',
    category: 'streak',
    rarity: 'rare',
    title: 'Bền bỉ (60)',
    description: 'Hoàn thành ít nhất 60 lượt làm bài',
    emoji: '⚔️',
    pillCls:
      'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/70 dark:bg-violet-950/60 dark:text-violet-300',
    accentCls:
      'border-violet-300 bg-gradient-to-br from-violet-50 to-white dark:border-violet-700/70 dark:from-violet-950/50 dark:to-slate-900',
  },
  {
    id: 'legend_100',
    category: 'streak',
    rarity: 'epic',
    title: 'Chuyên cần (150)',
    description: 'Hoàn thành ít nhất 150 lượt làm bài',
    emoji: '🏅',
    pillCls:
      'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 dark:border-fuchsia-800/70 dark:bg-fuchsia-950/60 dark:text-fuchsia-300',
    accentCls:
      'border-fuchsia-300 bg-gradient-to-br from-fuchsia-50 to-white dark:border-fuchsia-700/70 dark:from-fuchsia-950/50 dark:to-slate-900',
  },
  {
    id: 'rhythm_3',
    category: 'streak',
    rarity: 'common',
    title: 'Giữ nhịp (3 ngày)',
    description: 'Duy trì chuỗi học liên tiếp ≥ 3 ngày',
    emoji: '✨',
    pillCls:
      'border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-800/70 dark:bg-teal-950/60 dark:text-teal-300',
    accentCls:
      'border-teal-300 bg-gradient-to-br from-teal-50 to-white dark:border-teal-700/70 dark:from-teal-950/50 dark:to-slate-900',
  },
  {
    id: 'busy_bee',
    category: 'streak',
    rarity: 'common',
    title: 'Kỷ luật tuần',
    description: 'Duy trì chuỗi học liên tiếp ≥ 7 ngày',
    emoji: '📅',
    pillCls:
      'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300',
    accentCls:
      'border-amber-300 bg-gradient-to-br from-amber-50 to-white dark:border-amber-700/70 dark:from-amber-950/50 dark:to-slate-900',
  },
  {
    id: 'record_holder',
    category: 'streak',
    rarity: 'rare',
    title: 'Kiên định (14 ngày)',
    description: 'Duy trì chuỗi học liên tiếp ≥ 14 ngày',
    emoji: '🔥',
    pillCls:
      'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/70 dark:bg-orange-950/60 dark:text-orange-300',
    accentCls:
      'border-orange-300 bg-gradient-to-br from-orange-50 to-white dark:border-orange-700/70 dark:from-orange-950/50 dark:to-slate-900',
  },
  {
    id: 'immortal_30',
    category: 'streak',
    rarity: 'epic',
    title: 'Bất biến (30 ngày)',
    description: 'Duy trì chuỗi học liên tiếp ≥ 30 ngày',
    emoji: '💎',
    pillCls:
      'border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-800/70 dark:bg-cyan-950/60 dark:text-cyan-300',
    accentCls:
      'border-cyan-300 bg-gradient-to-br from-cyan-50 to-white dark:border-cyan-700/70 dark:from-cyan-950/50 dark:to-slate-900',
  },
  {
    id: 'daily_blitz',
    category: 'streak',
    rarity: 'rare',
    title: 'Tăng tốc',
    description: 'Hoàn thành ≥ 8 lượt làm bài trong cùng 1 ngày',
    emoji: '⚡',
    pillCls:
      'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/70 dark:bg-orange-950/60 dark:text-orange-300',
    accentCls:
      'border-orange-300 bg-gradient-to-br from-orange-50 to-white dark:border-orange-700/70 dark:from-orange-950/50 dark:to-slate-900',
  },

  // 2. Điểm số & Phong độ (7)
  {
    id: 'excellent_9',
    category: 'score',
    rarity: 'common',
    title: 'Ưu tú (9.0+)',
    description: 'Đạt từ 9.0 điểm trở lên ở một đề thi thử ≥ 20 câu',
    emoji: '⭐',
    pillCls:
      'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300',
    accentCls:
      'border-emerald-300 bg-gradient-to-br from-emerald-50 to-white dark:border-emerald-700/70 dark:from-emerald-950/50 dark:to-slate-900',
  },
  {
    id: 'perfect_10',
    category: 'score',
    rarity: 'epic',
    title: 'Tuyệt đối 10.0',
    description: 'Chinh phục điểm 10.00 tròn trĩnh ở chế độ Thi thử',
    emoji: '👑',
    pillCls:
      'border-yellow-300 bg-yellow-50 text-yellow-800 dark:border-yellow-700/70 dark:bg-yellow-950/60 dark:text-yellow-300',
    accentCls:
      'border-yellow-300 bg-gradient-to-br from-yellow-50 to-white dark:border-yellow-700/70 dark:from-yellow-950/50 dark:to-slate-900',
  },
  {
    id: 'steady_form',
    category: 'score',
    rarity: 'rare',
    title: 'Phong độ ổn định',
    description: '5 đề thi thử gần nhất đều đạt từ 8.5 điểm trở lên',
    emoji: '📈',
    pillCls:
      'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/60 dark:text-blue-300',
    accentCls:
      'border-blue-300 bg-gradient-to-br from-blue-50 to-white dark:border-blue-700/70 dark:from-blue-950/50 dark:to-slate-900',
  },
  {
    id: 'comeback_king',
    category: 'score',
    rarity: 'rare',
    title: 'Bứt phá',
    description: 'Làm lại cùng một bộ đề và cải thiện ít nhất +3.0 điểm',
    emoji: '📊',
    pillCls:
      'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300',
    accentCls:
      'border-sky-300 bg-gradient-to-br from-sky-50 to-white dark:border-sky-700/70 dark:from-sky-950/50 dark:to-slate-900',
  },
  {
    id: 'a_hunter',
    category: 'score',
    rarity: 'epic',
    title: 'Chinh phục điểm A',
    description: 'Đạt ≥ 8.5 điểm ở ít nhất 6 học phần khác nhau',
    emoji: '🎓',
    pillCls:
      'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/70 dark:bg-violet-950/60 dark:text-violet-300',
    accentCls:
      'border-violet-300 bg-gradient-to-br from-violet-50 to-white dark:border-violet-700/70 dark:from-violet-950/50 dark:to-slate-900',
  },
  {
    id: 'almost_perfect',
    category: 'score',
    rarity: 'secret',
    isSecret: true,
    title: 'Sát nút 10',
    description: 'Đạt từ 9.75 đến dưới 10.00 ở chế độ Thi thử',
    emoji: '🎯',
    pillCls:
      'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300',
    accentCls:
      'border-rose-300 bg-gradient-to-br from-rose-50 to-white dark:border-rose-700/70 dark:from-rose-950/50 dark:to-slate-900',
  },
  {
    id: 'barely_passed',
    category: 'score',
    rarity: 'secret',
    isSecret: true,
    title: 'Vừa đủ qua môn',
    description: 'Đạt đúng 4.00 – 4.25 điểm ở chế độ Thi thử',
    emoji: '🧭',
    pillCls:
      'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300',
    accentCls:
      'border-amber-300 bg-gradient-to-br from-amber-50 to-white dark:border-amber-700/70 dark:from-amber-950/50 dark:to-slate-900',
  },

  // 3. Thói quen & Chế độ (5)
  {
    id: 'night_owl',
    category: 'habit',
    rarity: 'common',
    title: 'Ca đêm',
    description: 'Hoàn thành bài làm trong khung giờ 23:00 – 04:00',
    emoji: '🦉',
    pillCls:
      'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-200',
    accentCls:
      'border-indigo-300 bg-gradient-to-br from-indigo-50 to-white dark:border-indigo-700/70 dark:from-indigo-950/50 dark:to-slate-900',
  },
  {
    id: 'early_bird',
    category: 'habit',
    rarity: 'common',
    title: 'Bình minh',
    description: 'Hoàn thành bài làm trong khung giờ 05:00 – 07:00',
    emoji: '🌅',
    pillCls:
      'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/70 dark:bg-orange-950/60 dark:text-orange-300',
    accentCls:
      'border-orange-300 bg-gradient-to-br from-orange-50 to-white dark:border-orange-700/70 dark:from-orange-950/50 dark:to-slate-900',
  },
  {
    id: 'light_speed',
    category: 'habit',
    rarity: 'rare',
    title: 'Tốc độ',
    description: 'Đề ≥ 25 câu làm trong < 40% thời gian với điểm ≥ 8.5',
    emoji: '⚡',
    pillCls:
      'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300',
    accentCls:
      'border-amber-300 bg-gradient-to-br from-amber-50 to-white dark:border-amber-700/70 dark:from-amber-950/50 dark:to-slate-900',
  },
  {
    id: 'mistake_slayer',
    category: 'habit',
    rarity: 'rare',
    title: 'Sửa sai triệt để',
    description: 'Hoàn thành ít nhất 10 lượt ôn tập từ Ngân hàng câu sai',
    emoji: '🛡️',
    pillCls:
      'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300',
    accentCls:
      'border-rose-300 bg-gradient-to-br from-rose-50 to-white dark:border-rose-700/70 dark:from-rose-950/50 dark:to-slate-900',
  },
  {
    id: 'omr_scanner',
    category: 'habit',
    rarity: 'common',
    title: 'Số hóa OMR',
    description: 'Chấm ít nhất 3 phiếu bài làm giấy qua Camera OMR',
    emoji: '📷',
    pillCls:
      'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200',
    accentCls:
      'border-slate-300 bg-gradient-to-br from-slate-100 to-white dark:border-slate-700 dark:from-slate-800/70 dark:to-slate-900',
  },

  // 4. Cộng đồng & Danh hiệu (5)
  {
    id: 'seed_sower',
    category: 'community',
    rarity: 'common',
    title: 'Người đóng góp',
    description: 'Chia sẻ ít nhất 3 bộ đề công khai cho cộng đồng',
    emoji: '✍️',
    pillCls:
      'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300',
    accentCls:
      'border-emerald-300 bg-gradient-to-br from-emerald-50 to-white dark:border-emerald-700/70 dark:from-emerald-950/50 dark:to-slate-900',
  },
  {
    id: 'favorite_author',
    category: 'community',
    rarity: 'rare',
    title: 'Tác giả nổi bật',
    description: 'Các đề công khai đạt tổng ≥ 100 lượt làm',
    emoji: '🌟',
    pillCls:
      'border-pink-200 bg-pink-50 text-pink-700 dark:border-pink-800/70 dark:bg-pink-950/60 dark:text-pink-300',
    accentCls:
      'border-pink-300 bg-gradient-to-br from-pink-50 to-white dark:border-pink-700/70 dark:from-pink-950/50 dark:to-slate-900',
  },
  {
    id: 'class_star',
    category: 'community',
    rarity: 'epic',
    title: 'Học liệu vàng',
    description: 'Các đề công khai đạt tổng ≥ 300 lượt làm',
    emoji: '📚',
    pillCls:
      'border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-800/70 dark:bg-purple-950/60 dark:text-purple-300',
    accentCls:
      'border-purple-300 bg-gradient-to-br from-purple-50 to-white dark:border-purple-700/70 dark:from-purple-950/50 dark:to-slate-900',
  },
  {
    id: 'viral_quiz',
    category: 'community',
    rarity: 'epic',
    title: 'Đề quốc dân',
    description: 'Có ít nhất 1 bộ đề công khai đạt ≥ 150 lượt làm',
    emoji: '💥',
    pillCls:
      'border-pink-200 bg-pink-50 text-pink-700 dark:border-pink-800/70 dark:bg-pink-950/60 dark:text-pink-300',
    accentCls:
      'border-pink-300 bg-gradient-to-br from-pink-50 to-white dark:border-pink-700/70 dark:from-pink-950/50 dark:to-slate-900',
  },
  {
    id: 'top3_week',
    category: 'community',
    rarity: 'epic',
    title: 'Top 3 Tuần',
    description: 'Góp mặt trong Top 3 Bảng xếp hạng Tuần',
    emoji: '🏆',
    pillCls:
      'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-300',
    accentCls:
      'border-amber-300 bg-gradient-to-br from-amber-50 to-white dark:border-amber-700/70 dark:from-amber-950/50 dark:to-slate-900',
  },
];

const BADGE_MAP = new Map<string, BadgeDefinition>(
  BADGE_DEFINITIONS.map((b) => [b.id, b]),
);

export function getBadgeById(badgeId?: string | null): BadgeDefinition | null {
  if (!badgeId) return null;
  return BADGE_MAP.get(badgeId) ?? null;
}

export function computeAllUserBadges(params: {
  attempts: Attempt[];
  myQuizzes: Quiz[];
  bestStreak: number;
  isTop3Week?: boolean;
  isTop3Month?: boolean;
}): UserBadgeItem[] {
  const { attempts, myQuizzes, bestStreak, isTop3Week = false } = params;
  const totalAttempts = attempts.length;

  let bestExamScore = 0;
  let bestExam20Score = 0;
  let hasNightAttempt = false;
  let hasEarlyAttempt = false;
  let hasLightSpeed = false;
  let hasAlmostPerfect = false;
  let hasBarelyPassed = false;
  let mistakesAttempts = 0;
  let omrCount = 0;

  const dayAttemptCounts = new Map<string, number>();
  const highScoreCourses = new Set<string>();
  const attemptsByQuiz = new Map<string, Array<{ score: number; ts: number }>>();

  for (const a of attempts) {
    if (a.mode === 'mistakes') mistakesAttempts += 1;
    if (a.omr_image_path) omrCount += 1;

    const scoreNum = Number(a.score) || 0;
    const totalQ = a.total_questions || 0;

    if (a.mode === 'exam') {
      if (scoreNum > bestExamScore) bestExamScore = scoreNum;
      if (totalQ >= 20 && scoreNum > bestExam20Score) bestExam20Score = scoreNum;
      if (scoreNum >= 9.75 && scoreNum < 10) hasAlmostPerfect = true;
      if (scoreNum >= 4.0 && scoreNum <= 4.25) hasBarelyPassed = true;
    }

    if (a.completed_at) {
      const dt = new Date(a.completed_at);
      const h = dt.getHours();
      const m = dt.getMinutes();
      if (h >= 23 || h < 4 || (h === 4 && m === 0)) hasNightAttempt = true;
      if ((h >= 5 && h < 7) || (h === 7 && m === 0)) hasEarlyAttempt = true;

      const dayKey = `${dt.getFullYear()}-${dt.getMonth() + 1}-${dt.getDate()}`;
      dayAttemptCounts.set(dayKey, (dayAttemptCounts.get(dayKey) ?? 0) + 1);
    }

    if (a.quiz_id && a.mode !== 'mistakes') {
      const list = attemptsByQuiz.get(a.quiz_id) ?? [];
      list.push({ score: scoreNum, ts: new Date(a.completed_at).getTime() || 0 });
      attemptsByQuiz.set(a.quiz_id, list);
    }

    const courseId = a.quiz?.course_id;
    if (courseId && scoreNum >= 8.5) {
      highScoreCourses.add(courseId);
    }

    const limitMinutes = a.quiz?.time_limit_minutes || 20;
    const limitSeconds = limitMinutes * 60;
    if (
      totalQ >= 25 &&
      scoreNum >= 8.5 &&
      a.duration_seconds > 0 &&
      a.duration_seconds < limitSeconds * 0.4
    ) {
      hasLightSpeed = true;
    }
  }

  let hasComebackKing = false;
  for (const list of attemptsByQuiz.values()) {
    if (list.length < 2) continue;
    list.sort((x, y) => x.ts - y.ts);
    let minSoFar = list[0].score;
    for (let i = 1; i < list.length; i++) {
      if (list[i].score - minSoFar >= 3.0) {
        hasComebackKing = true;
        break;
      }
      if (list[i].score < minSoFar) minSoFar = list[i].score;
    }
    if (hasComebackKing) break;
  }

  const maxDailyAttempts =
    dayAttemptCounts.size > 0 ? Math.max(...dayAttemptCounts.values()) : 0;

  // 5 đề thi thử gần nhất đều đạt >= 8.5
  const sortedRecentExam = [...attempts]
    .filter((a) => a.mode === 'exam')
    .sort((a, b) => new Date(b.completed_at).getTime() - new Date(a.completed_at).getTime())
    .slice(0, 5);
  const steadyQualifiedCount = sortedRecentExam.filter((a) => Number(a.score) >= 8.5).length;
  const hasSteadyForm = sortedRecentExam.length === 5 && steadyQualifiedCount === 5;

  const publicQuizzes = myQuizzes.filter((q) => q.visibility === 'public');
  const totalPublicAttempts = publicQuizzes.reduce(
    (sum, q) => sum + (q.attempt_count ?? 0),
    0,
  );
  const maxPublicQuizAttempts = publicQuizzes.reduce(
    (max, q) => Math.max(max, q.attempt_count ?? 0),
    0,
  );

  const progressMap: Record<
    string,
    { unlocked: boolean; progressPct: number; progressLabel: string }
  > = {
    starter: {
      unlocked: totalAttempts >= 1,
      progressPct: totalAttempts >= 1 ? 100 : 0,
      progressLabel: `${Math.min(1, totalAttempts)}/1 lượt`,
    },
    rookie_10: {
      unlocked: totalAttempts >= 15,
      progressPct: Math.min(100, Math.round((totalAttempts / 15) * 100)),
      progressLabel: `${Math.min(15, totalAttempts)}/15 lượt`,
    },
    warrior_50: {
      unlocked: totalAttempts >= 60,
      progressPct: Math.min(100, Math.round((totalAttempts / 60) * 100)),
      progressLabel: `${Math.min(60, totalAttempts)}/60 lượt`,
    },
    legend_100: {
      unlocked: totalAttempts >= 150,
      progressPct: Math.min(100, Math.round((totalAttempts / 150) * 100)),
      progressLabel: `${Math.min(150, totalAttempts)}/150 lượt`,
    },
    rhythm_3: {
      unlocked: bestStreak >= 3,
      progressPct: Math.min(100, Math.round((bestStreak / 3) * 100)),
      progressLabel: `${Math.min(3, bestStreak)}/3 ngày`,
    },
    busy_bee: {
      unlocked: bestStreak >= 7,
      progressPct: Math.min(100, Math.round((bestStreak / 7) * 100)),
      progressLabel: `${Math.min(7, bestStreak)}/7 ngày`,
    },
    record_holder: {
      unlocked: bestStreak >= 14,
      progressPct: Math.min(100, Math.round((bestStreak / 14) * 100)),
      progressLabel: `${Math.min(14, bestStreak)}/14 ngày`,
    },
    immortal_30: {
      unlocked: bestStreak >= 30,
      progressPct: Math.min(100, Math.round((bestStreak / 30) * 100)),
      progressLabel: `${Math.min(30, bestStreak)}/30 ngày`,
    },
    daily_blitz: {
      unlocked: maxDailyAttempts >= 8,
      progressPct: Math.min(100, Math.round((maxDailyAttempts / 8) * 100)),
      progressLabel: `${Math.min(8, maxDailyAttempts)}/8 lượt trong 1 ngày`,
    },
    excellent_9: {
      unlocked: bestExam20Score >= 9,
      progressPct: Math.min(100, Math.round((bestExam20Score / 9) * 100)),
      progressLabel: `${bestExam20Score.toFixed(1)}/9.0đ (thi ≥ 20 câu)`,
    },
    perfect_10: {
      unlocked: bestExamScore >= 10,
      progressPct: Math.min(100, Math.round((bestExamScore / 10) * 100)),
      progressLabel: `${bestExamScore.toFixed(1)}/10đ (Thi thử)`,
    },
    steady_form: {
      unlocked: hasSteadyForm,
      progressPct: Math.min(100, Math.round((steadyQualifiedCount / 5) * 100)),
      progressLabel: `${steadyQualifiedCount}/5 đề thi thử gần nhất ≥ 8.5đ`,
    },
    comeback_king: {
      unlocked: hasComebackKing,
      progressPct: hasComebackKing ? 100 : 0,
      progressLabel: hasComebackKing ? 'Đã mở khóa' : 'Tăng ≥ 3.0đ khi làm lại đề',
    },
    a_hunter: {
      unlocked: highScoreCourses.size >= 6,
      progressPct: Math.min(100, Math.round((highScoreCourses.size / 6) * 100)),
      progressLabel: `${Math.min(6, highScoreCourses.size)}/6 học phần ≥ 8.5đ`,
    },
    almost_perfect: {
      unlocked: hasAlmostPerfect,
      progressPct: hasAlmostPerfect ? 100 : 0,
      progressLabel: hasAlmostPerfect ? 'Đã mở khóa' : '???',
    },
    barely_passed: {
      unlocked: hasBarelyPassed,
      progressPct: hasBarelyPassed ? 100 : 0,
      progressLabel: hasBarelyPassed ? 'Đã mở khóa' : '???',
    },
    night_owl: {
      unlocked: hasNightAttempt,
      progressPct: hasNightAttempt ? 100 : 0,
      progressLabel: hasNightAttempt ? 'Đã mở khóa' : '0/1 lượt (23:00 – 04:00)',
    },
    early_bird: {
      unlocked: hasEarlyAttempt,
      progressPct: hasEarlyAttempt ? 100 : 0,
      progressLabel: hasEarlyAttempt ? 'Đã mở khóa' : '0/1 lượt (05:00 – 07:00)',
    },
    light_speed: {
      unlocked: hasLightSpeed,
      progressPct: hasLightSpeed ? 100 : 0,
      progressLabel: hasLightSpeed ? 'Đã mở khóa' : '≥ 25 câu • < 40% tgian • ≥ 8.5đ',
    },
    mistake_slayer: {
      unlocked: mistakesAttempts >= 10,
      progressPct: Math.min(100, Math.round((mistakesAttempts / 10) * 100)),
      progressLabel: `${Math.min(10, mistakesAttempts)}/10 lượt ôn sai`,
    },
    omr_scanner: {
      unlocked: omrCount >= 3,
      progressPct: Math.min(100, Math.round((omrCount / 3) * 100)),
      progressLabel: `${Math.min(3, omrCount)}/3 phiếu OMR`,
    },
    seed_sower: {
      unlocked: publicQuizzes.length >= 3,
      progressPct: Math.min(100, Math.round((publicQuizzes.length / 3) * 100)),
      progressLabel: `${Math.min(3, publicQuizzes.length)}/3 đề công khai`,
    },
    favorite_author: {
      unlocked: totalPublicAttempts >= 100,
      progressPct: Math.min(100, Math.round((totalPublicAttempts / 100) * 100)),
      progressLabel: `${Math.min(100, totalPublicAttempts)}/100 lượt`,
    },
    class_star: {
      unlocked: totalPublicAttempts >= 300,
      progressPct: Math.min(100, Math.round((totalPublicAttempts / 300) * 100)),
      progressLabel: `${Math.min(300, totalPublicAttempts)}/300 lượt`,
    },
    viral_quiz: {
      unlocked: maxPublicQuizAttempts >= 150,
      progressPct: Math.min(100, Math.round((maxPublicQuizAttempts / 150) * 100)),
      progressLabel: `${Math.min(150, maxPublicQuizAttempts)}/150 lượt làm`,
    },
    top3_week: {
      unlocked: isTop3Week,
      progressPct: isTop3Week ? 100 : 0,
      progressLabel: isTop3Week ? 'Đã đạt Top 3 Tuần' : 'Chưa lọt Top 3 Tuần',
    },
  };

  return BADGE_DEFINITIONS.map((def) => ({
    ...def,
    ...(progressMap[def.id] ?? {
      unlocked: false,
      progressPct: 0,
      progressLabel: 'Chưa mở',
    }),
  }));
}
