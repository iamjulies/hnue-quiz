import type { Attempt, Quiz } from '../types/database';

export type BadgeCategory = 'streak' | 'score' | 'habit' | 'community';

export interface BadgeDefinition {
  id: string;
  category: BadgeCategory;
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
  { id: 'community', label: 'Cộng đồng & Đặc biệt' },
];

export const BADGE_DEFINITIONS: BadgeDefinition[] = [
  // 1. Chăm chỉ & Streak (8)
  {
    id: 'starter',
    category: 'streak',
    title: 'Khởi động',
    description: 'Hoàn thành ít nhất 1 lượt làm bài',
    emoji: '🚀',
    pillCls: 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-300',
    accentCls: 'border-indigo-300 bg-gradient-to-br from-indigo-50 to-white dark:border-indigo-700/70 dark:from-indigo-950/50 dark:to-slate-900',
  },
  {
    id: 'rookie_10',
    category: 'streak',
    title: 'Tân binh',
    description: 'Hoàn thành ít nhất 10 lượt làm bài',
    emoji: '🎯',
    pillCls: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300',
    accentCls: 'border-sky-300 bg-gradient-to-br from-sky-50 to-white dark:border-sky-700/70 dark:from-sky-950/50 dark:to-slate-900',
  },
  {
    id: 'warrior_50',
    category: 'streak',
    title: 'Chiến thần luyện đề',
    description: 'Hoàn thành ít nhất 50 lượt làm bài',
    emoji: '⚔️',
    pillCls: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/70 dark:bg-violet-950/60 dark:text-violet-300',
    accentCls: 'border-violet-300 bg-gradient-to-br from-violet-50 to-white dark:border-violet-700/70 dark:from-violet-950/50 dark:to-slate-900',
  },
  {
    id: 'legend_100',
    category: 'streak',
    title: 'Huyền thoại 100',
    description: 'Hoàn thành ít nhất 100 lượt làm bài',
    emoji: '🏅',
    pillCls: 'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 dark:border-fuchsia-800/70 dark:bg-fuchsia-950/60 dark:text-fuchsia-300',
    accentCls: 'border-fuchsia-300 bg-gradient-to-br from-fuchsia-50 to-white dark:border-fuchsia-700/70 dark:from-fuchsia-950/50 dark:to-slate-900',
  },
  {
    id: 'rhythm_3',
    category: 'streak',
    title: 'Giữ nhịp',
    description: 'Đạt chuỗi học liên tiếp ≥ 3 ngày',
    emoji: '✨',
    pillCls: 'border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-800/70 dark:bg-teal-950/60 dark:text-teal-300',
    accentCls: 'border-teal-300 bg-gradient-to-br from-teal-50 to-white dark:border-teal-700/70 dark:from-teal-950/50 dark:to-slate-900',
  },
  {
    id: 'busy_bee',
    category: 'streak',
    title: 'Ong chăm chỉ',
    description: 'Đạt chuỗi học liên tiếp ≥ 7 ngày',
    emoji: '🐝',
    pillCls: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300',
    accentCls: 'border-amber-300 bg-gradient-to-br from-amber-50 to-white dark:border-amber-700/70 dark:from-amber-950/50 dark:to-slate-900',
  },
  {
    id: 'record_holder',
    category: 'streak',
    title: 'Kỷ lục gia',
    description: 'Đạt chuỗi học liên tiếp ≥ 14 ngày',
    emoji: '🔥',
    pillCls: 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/70 dark:bg-orange-950/60 dark:text-orange-300',
    accentCls: 'border-orange-300 bg-gradient-to-br from-orange-50 to-white dark:border-orange-700/70 dark:from-orange-950/50 dark:to-slate-900',
  },
  {
    id: 'immortal_30',
    category: 'streak',
    title: 'Bất diệt',
    description: 'Đạt chuỗi học liên tiếp ≥ 30 ngày',
    emoji: '💎',
    pillCls: 'border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-800/70 dark:bg-cyan-950/60 dark:text-cyan-300',
    accentCls: 'border-cyan-300 bg-gradient-to-br from-cyan-50 to-white dark:border-cyan-700/70 dark:from-cyan-950/50 dark:to-slate-900',
  },

  // 2. Điểm số & Phong độ (4)
  {
    id: 'excellent_9',
    category: 'score',
    title: 'Xuất sắc',
    description: 'Đạt tối thiểu 9.0 điểm ở một bộ đề',
    emoji: '⭐',
    pillCls: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300',
    accentCls: 'border-emerald-300 bg-gradient-to-br from-emerald-50 to-white dark:border-emerald-700/70 dark:from-emerald-950/50 dark:to-slate-900',
  },
  {
    id: 'valedictorian_95',
    category: 'score',
    title: 'Thủ khoa',
    description: 'Đạt tối thiểu 9.5 điểm ở một bộ đề',
    emoji: '🌟',
    pillCls: 'border-lime-300 bg-lime-50 text-lime-800 dark:border-lime-800/70 dark:bg-lime-950/60 dark:text-lime-300',
    accentCls: 'border-lime-300 bg-gradient-to-br from-lime-50 to-white dark:border-lime-700/70 dark:from-lime-950/50 dark:to-slate-900',
  },
  {
    id: 'perfect_10',
    category: 'score',
    title: 'Tuyệt đối 10đ',
    description: 'Chinh phục điểm 10.00 tròn trĩnh',
    emoji: '👑',
    pillCls: 'border-yellow-300 bg-yellow-50 text-yellow-800 dark:border-yellow-700/70 dark:bg-yellow-950/60 dark:text-yellow-300',
    accentCls: 'border-yellow-300 bg-gradient-to-br from-yellow-50 to-white dark:border-yellow-700/70 dark:from-yellow-950/50 dark:to-slate-900',
  },
  {
    id: 'steady_form',
    category: 'score',
    title: 'Phong độ ổn định',
    description: '3 đề gần nhất đều đạt từ 8.5 điểm trở lên',
    emoji: '📈',
    pillCls: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/60 dark:text-blue-300',
    accentCls: 'border-blue-300 bg-gradient-to-br from-blue-50 to-white dark:border-blue-700/70 dark:from-blue-950/50 dark:to-slate-900',
  },

  // 3. Thói quen & Chế độ (4)
  {
    id: 'night_owl',
    category: 'habit',
    title: 'Cú đêm',
    description: 'Nộp bài trong khung giờ 23h – 04h',
    emoji: '🦉',
    pillCls: 'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-200',
    accentCls: 'border-indigo-300 bg-gradient-to-br from-indigo-50 to-white dark:border-indigo-700/70 dark:from-indigo-950/50 dark:to-slate-900',
  },
  {
    id: 'early_bird',
    category: 'habit',
    title: 'Chim sớm',
    description: 'Nộp bài trong khung giờ 05h – 07h',
    emoji: '🌅',
    pillCls: 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/70 dark:bg-orange-950/60 dark:text-orange-300',
    accentCls: 'border-orange-300 bg-gradient-to-br from-orange-50 to-white dark:border-orange-700/70 dark:from-orange-950/50 dark:to-slate-900',
  },
  {
    id: 'light_speed',
    category: 'habit',
    title: 'Tốc độ ánh sáng',
    description: 'Đề ≥ 20 câu làm trong < 50% thời gian với điểm ≥ 8.0',
    emoji: '⚡',
    pillCls: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300',
    accentCls: 'border-amber-300 bg-gradient-to-br from-amber-50 to-white dark:border-amber-700/70 dark:from-amber-950/50 dark:to-slate-900',
  },
  {
    id: 'mistake_slayer',
    category: 'habit',
    title: 'Diệt câu sai',
    description: 'Hoàn thành ít nhất 5 lượt ôn tập câu sai',
    emoji: '🛡️',
    pillCls: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300',
    accentCls: 'border-rose-300 bg-gradient-to-br from-rose-50 to-white dark:border-rose-700/70 dark:from-rose-950/50 dark:to-slate-900',
  },

  // 4. Cộng đồng & Đặc biệt (4)
  {
    id: 'seed_sower',
    category: 'community',
    title: 'Người gieo hạt',
    description: 'Chia sẻ ít nhất 1 bộ đề công khai',
    emoji: '🌱',
    pillCls: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300',
    accentCls: 'border-emerald-300 bg-gradient-to-br from-emerald-50 to-white dark:border-emerald-700/70 dark:from-emerald-950/50 dark:to-slate-900',
  },
  {
    id: 'favorite_author',
    category: 'community',
    title: 'Tác giả được yêu thích',
    description: 'Các đề công khai đạt tổng ≥ 25 lượt làm',
    emoji: '💖',
    pillCls: 'border-pink-200 bg-pink-50 text-pink-700 dark:border-pink-800/70 dark:bg-pink-950/60 dark:text-pink-300',
    accentCls: 'border-pink-300 bg-gradient-to-br from-pink-50 to-white dark:border-pink-700/70 dark:from-pink-950/50 dark:to-slate-900',
  },
  {
    id: 'class_star',
    category: 'community',
    title: 'Ngôi sao lớp học',
    description: 'Các đề công khai đạt tổng ≥ 100 lượt làm',
    emoji: '🌠',
    pillCls: 'border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-800/70 dark:bg-purple-950/60 dark:text-purple-300',
    accentCls: 'border-purple-300 bg-gradient-to-br from-purple-50 to-white dark:border-purple-700/70 dark:from-purple-950/50 dark:to-slate-900',
  },
  {
    id: 'omr_scanner',
    category: 'community',
    title: 'Quét thủ OMR',
    description: 'Có ít nhất 1 lượt chấm phiếu giấy qua Camera OMR',
    emoji: '📷',
    pillCls: 'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200',
    accentCls: 'border-slate-300 bg-gradient-to-br from-slate-100 to-white dark:border-slate-700 dark:from-slate-800/70 dark:to-slate-900',
  },
  {
    id: 'top3_week',
    category: 'community',
    title: 'Top 3 Tuần',
    description: 'Lọt Top 3 Bảng xếp hạng Tuần trước hoặc Tuần hiện tại',
    emoji: '🏆',
    pillCls: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-300',
    accentCls: 'border-amber-300 bg-gradient-to-br from-amber-50 to-white dark:border-amber-700/70 dark:from-amber-950/50 dark:to-slate-900',
  },
  {
    id: 'top3_month',
    category: 'community',
    title: 'Top 3 Tháng',
    description: 'Lọt Top 3 Bảng xếp hạng Tháng trước hoặc Tháng hiện tại',
    emoji: '👑',
    pillCls: 'border-yellow-400 bg-yellow-50 text-yellow-900 dark:border-yellow-700/70 dark:bg-yellow-950/60 dark:text-yellow-300',
    accentCls: 'border-yellow-400 bg-gradient-to-br from-yellow-50 to-white dark:border-yellow-700/70 dark:from-yellow-950/50 dark:to-slate-900',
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
  const { attempts, myQuizzes, bestStreak, isTop3Week = false, isTop3Month = false } = params;
  const totalAttempts = attempts.length;
  const bestScore =
    totalAttempts > 0 ? Math.max(...attempts.map((a) => Number(a.score) || 0)) : 0;

  let hasNightAttempt = false;
  let hasEarlyAttempt = false;
  let hasLightSpeed = false;
  let mistakesAttempts = 0;
  let omrCount = 0;

  for (const a of attempts) {
    if (a.mode === 'mistakes') mistakesAttempts += 1;
    if (a.omr_image_path) omrCount += 1;

    if (a.completed_at) {
      const h = new Date(a.completed_at).getHours();
      if (h >= 23 || h < 5) hasNightAttempt = true;
      if (h >= 5 && h < 8) hasEarlyAttempt = true;
    }

    const totalQ = a.total_questions || 0;
    const limitMinutes = a.quiz?.time_limit_minutes || 20;
    if (
      totalQ >= 20 &&
      Number(a.score) >= 8 &&
      a.duration_seconds > 0 &&
      a.duration_seconds < limitMinutes * 60 * 0.5
    ) {
      hasLightSpeed = true;
    }
  }

  // 3 đề gần nhất (loại trừ chế độ mistakes nếu cần, hoặc tính 3 lượt chính thức gần nhất)
  const sortedRecent = [...attempts]
    .filter((a) => a.mode !== 'mistakes')
    .sort((a, b) => new Date(b.completed_at).getTime() - new Date(a.completed_at).getTime())
    .slice(0, 3);
  const steadyQualifiedCount = sortedRecent.filter((a) => Number(a.score) >= 8.5).length;
  const hasSteadyForm = sortedRecent.length === 3 && steadyQualifiedCount === 3;

  const publicQuizzes = myQuizzes.filter((q) => q.visibility === 'public');
  const totalPublicAttempts = publicQuizzes.reduce(
    (sum, q) => sum + (q.attempt_count ?? 0),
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
      unlocked: totalAttempts >= 10,
      progressPct: Math.min(100, Math.round((totalAttempts / 10) * 100)),
      progressLabel: `${Math.min(10, totalAttempts)}/10 lượt`,
    },
    warrior_50: {
      unlocked: totalAttempts >= 50,
      progressPct: Math.min(100, Math.round((totalAttempts / 50) * 100)),
      progressLabel: `${Math.min(50, totalAttempts)}/50 lượt`,
    },
    legend_100: {
      unlocked: totalAttempts >= 100,
      progressPct: Math.min(100, Math.round((totalAttempts / 100) * 100)),
      progressLabel: `${Math.min(100, totalAttempts)}/100 lượt`,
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
    excellent_9: {
      unlocked: bestScore >= 9,
      progressPct: Math.min(100, Math.round((bestScore / 9) * 100)),
      progressLabel: `${bestScore.toFixed(1)}/9.0đ`,
    },
    valedictorian_95: {
      unlocked: bestScore >= 9.5,
      progressPct: Math.min(100, Math.round((bestScore / 9.5) * 100)),
      progressLabel: `${bestScore.toFixed(1)}/9.5đ`,
    },
    perfect_10: {
      unlocked: bestScore >= 10,
      progressPct: Math.min(100, Math.round((bestScore / 10) * 100)),
      progressLabel: `${bestScore.toFixed(1)}/10đ`,
    },
    steady_form: {
      unlocked: hasSteadyForm,
      progressPct: Math.min(100, Math.round((steadyQualifiedCount / 3) * 100)),
      progressLabel: `${steadyQualifiedCount}/3 đề gần nhất ≥ 8.5đ`,
    },
    night_owl: {
      unlocked: hasNightAttempt,
      progressPct: hasNightAttempt ? 100 : 0,
      progressLabel: hasNightAttempt ? 'Đã mở khóa' : '0/1 lượt đêm',
    },
    early_bird: {
      unlocked: hasEarlyAttempt,
      progressPct: hasEarlyAttempt ? 100 : 0,
      progressLabel: hasEarlyAttempt ? 'Đã mở khóa' : '0/1 lượt sáng sớm',
    },
    light_speed: {
      unlocked: hasLightSpeed,
      progressPct: hasLightSpeed ? 100 : 0,
      progressLabel: hasLightSpeed ? 'Đã mở khóa' : '0/1 lượt siêu tốc',
    },
    mistake_slayer: {
      unlocked: mistakesAttempts >= 5,
      progressPct: Math.min(100, Math.round((mistakesAttempts / 5) * 100)),
      progressLabel: `${Math.min(5, mistakesAttempts)}/5 lượt ôn sai`,
    },
    seed_sower: {
      unlocked: publicQuizzes.length >= 1,
      progressPct: publicQuizzes.length >= 1 ? 100 : 0,
      progressLabel: `${Math.min(1, publicQuizzes.length)}/1 đề công khai`,
    },
    favorite_author: {
      unlocked: totalPublicAttempts >= 25,
      progressPct: Math.min(100, Math.round((totalPublicAttempts / 25) * 100)),
      progressLabel: `${Math.min(25, totalPublicAttempts)}/25 lượt`,
    },
    class_star: {
      unlocked: totalPublicAttempts >= 100,
      progressPct: Math.min(100, Math.round((totalPublicAttempts / 100) * 100)),
      progressLabel: `${Math.min(100, totalPublicAttempts)}/100 lượt`,
    },
    omr_scanner: {
      unlocked: omrCount >= 1,
      progressPct: omrCount >= 1 ? 100 : 0,
      progressLabel: `${Math.min(1, omrCount)}/1 lượt OMR`,
    },
    top3_week: {
      unlocked: isTop3Week,
      progressPct: isTop3Week ? 100 : 0,
      progressLabel: isTop3Week ? 'Đã đạt Top 3 Tuần' : 'Chưa lọt Top 3 Tuần',
    },
    top3_month: {
      unlocked: isTop3Month,
      progressPct: isTop3Month ? 100 : 0,
      progressLabel: isTop3Month ? 'Đã đạt Top 3 Tháng' : 'Chưa lọt Top 3 Tháng',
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
