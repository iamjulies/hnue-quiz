import { useEffect, useState } from 'react';
import { getCached, loadSWR } from './cache';
import { getQuestionMaxWeight } from './scoring';
import { fetchFromR2Cdn, queryPublicWithFallback } from './supabase';
import type { Profile, QuestionType } from '../types/database';

export type RankFrameKind = 'gold' | 'silver' | 'bronze' | 'sapphire' | 'amethyst';

export interface RewardAttemptRow {
  quiz_id: string;
  user_id: string;
  mode?: string | null;
  score: number;
  correct_count: number;
  total_questions: number;
  duration_seconds: number;
  completed_at?: string | null;
  profile?: Profile | null;
  quiz?: {
    id: string;
    course_id: string | null;
    visibility: string;
  } | null;
}

export interface UserPeriodReward {
  prevWeekRank: number | null;
  prevMonthRank: 1 | 2 | 3 | null;
  isPrevWeekTop5?: boolean;
  isPrevWeekTop10?: boolean;
  isTop3WeekAny?: boolean;
  isTop3MonthAny?: boolean;
  frame: RankFrameKind | null;
  titleBadge: string | null;
}

export interface PeriodChampion {
  userId: string;
  profile: Profile | null;
  totalXp: number;
  topCourseId: string | null;
}

export interface LeaderboardRewardsResult {
  rewardsByUser: Record<string, UserPeriodReward>;
  prevWeekChampion: PeriodChampion | null;
  prevMonthChampion: PeriodChampion | null;
  prevMonthNumber: number;
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const REWARDS_CACHE_KEY = 'leaderboard:rewards:v2';
const ATTEMPTS_PAGE_SIZE = 1000;
const ATTEMPTS_MAX_PAGES = 10;

export interface RawLeaderboardQuizMeta {
  id: string;
  course_id?: string | null;
  author_id?: string | null;
  visibility?: string;
  created_at?: string | null;
  questions?: Array<{ question_type?: QuestionType | null }>;
}

export interface R2LeaderboardAttemptsPayload {
  generatedAt?: string;
  attempts: RewardAttemptRow[];
  profiles: Record<string, Profile>;
}

/**
 * Reads pre-aggregated public attempts + profiles for Leaderboard & Rewards from R2 CDN.
 */
export async function fetchLeaderboardAttemptsFromR2(): Promise<R2LeaderboardAttemptsPayload | null> {
  const payload = await fetchFromR2Cdn<R2LeaderboardAttemptsPayload>(
    'catalog/leaderboard-attempts.json',
  );
  if (payload && Array.isArray(payload.attempts) && payload.attempts.length > 0) {
    return payload;
  }
  return null;
}

/**
 * Fetches all valid public exam/study attempts using PostgREST `.range()` pagination
 * to avoid the hard 1,000-row cap per request.
 */
export async function fetchAllPublicAttemptsPaged<T = RewardAttemptRow>(opts: {
  select: string;
  sinceIso?: string;
  maxPages?: number;
}): Promise<T[]> {
  const maxPages = opts.maxPages ?? ATTEMPTS_MAX_PAGES;
  const allRows: T[] = [];

  for (let page = 0; page < maxPages; page++) {
    const from = page * ATTEMPTS_PAGE_SIZE;
    const to = from + ATTEMPTS_PAGE_SIZE - 1;
    const res = await queryPublicWithFallback((client) => {
      let query = client
        .from('attempts')
        .select(opts.select)
        .eq('quiz.visibility', 'public')
        .in('mode', ['exam', 'study']);
      if (opts.sinceIso) {
        query = query.gte('completed_at', opts.sinceIso);
      }
      return query.order('completed_at', { ascending: false }).range(from, to);
    });

    if (res.error) throw res.error;
    const batch = (res.data as unknown as T[] | null) ?? [];
    allRows.push(...batch);
    if (batch.length < ATTEMPTS_PAGE_SIZE) break;
  }

  return allRows;
}

/**
 * Reads public quizzes metadata from R2 CDN first, falling back to Supabase/Worker only on failure.
 */
export async function fetchPublicQuizzesForLeaderboard(): Promise<RawLeaderboardQuizMeta[]> {
  const cdnQuizzes = await fetchFromR2Cdn<RawLeaderboardQuizMeta[]>('catalog/quizzes.json');
  if (Array.isArray(cdnQuizzes) && cdnQuizzes.length > 0) {
    return cdnQuizzes;
  }

  const res = await queryPublicWithFallback((client) =>
    client
      .from('quizzes')
      .select('id, course_id, author_id, visibility, created_at, questions(question_type)')
      .eq('visibility', 'public')
      .limit(1000),
  );
  if (res.error) throw res.error;
  return (res.data as unknown as RawLeaderboardQuizMeta[] | null) ?? [];
}

export function computeQuizWeightsAndCounts(quizzes: RawLeaderboardQuizMeta[]): {
  quizTotalWeights: Record<string, number>;
  quizQuestionCounts: Record<string, number>;
} {
  const quizTotalWeights: Record<string, number> = {};
  const quizQuestionCounts: Record<string, number> = {};

  for (const q of quizzes) {
    const qs = q.questions ?? [];
    if (qs.length > 0) {
      quizQuestionCounts[q.id] = qs.length;
      quizTotalWeights[q.id] = qs.reduce(
        (sum, item) =>
          sum +
          getQuestionMaxWeight({
            question_type: item.question_type ?? undefined,
          }),
        0,
      );
    }
  }

  return { quizTotalWeights, quizQuestionCounts };
}

export function getVietnamPeriodBounds(now = new Date()): {
  prevWeekStartMs: number;
  prevWeekEndMs: number;
  currWeekStartMs: number;
  currWeekEndMs: number;
  prevMonthStartMs: number;
  prevMonthEndMs: number;
  currMonthStartMs: number;
  currMonthEndMs: number;
  prevMonthNumber: number;
} {
  const vnNow = new Date(now.getTime() + VN_OFFSET_MS);
  const y = vnNow.getUTCFullYear();
  const m = vnNow.getUTCMonth();
  const d = vnNow.getUTCDate();
  const dow = vnNow.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = dow === 0 ? 6 : dow - 1;

  // Current VN week Monday 00:00 in UTC ms
  const currentWeekMondayMs = Date.UTC(y, m, d - diffToMonday) - VN_OFFSET_MS;
  const prevWeekStartMs = currentWeekMondayMs - 7 * 24 * 60 * 60 * 1000;
  const prevWeekEndMs = currentWeekMondayMs;
  const currWeekEndMs = now.getTime() + 1;

  const prevM = m === 0 ? 11 : m - 1;
  const prevY = m === 0 ? y - 1 : y;
  const prevMonthStartMs = Date.UTC(prevY, prevM, 1) - VN_OFFSET_MS;
  const prevMonthEndMs = Date.UTC(y, m, 1) - VN_OFFSET_MS;
  const currMonthStartMs = prevMonthEndMs;
  const currMonthEndMs = now.getTime() + 1;

  return {
    prevWeekStartMs,
    prevWeekEndMs,
    currWeekStartMs: currentWeekMondayMs,
    currWeekEndMs,
    prevMonthStartMs,
    prevMonthEndMs,
    currMonthStartMs,
    currMonthEndMs,
    prevMonthNumber: prevM + 1,
  };
}

function rankToFrame(rank: number | null): RankFrameKind | null {
  if (rank === 1) return 'gold';
  if (rank === 2) return 'silver';
  if (rank === 3) return 'bronze';
  if (rank === 4 || rank === 5) return 'sapphire';
  if (rank !== null && rank >= 6 && rank <= 10) return 'amethyst';
  return null;
}

function aggregatePeriodTop(
  attempts: RewardAttemptRow[],
  startMs: number,
  endMs: number,
  quizTotalWeights: Record<string, number>,
  quizQuestionCounts: Record<string, number>,
  limit = 3,
): Array<PeriodChampion & { rank: number }> {
  const bestByUserQuiz = new Map<
    string,
    {
      quizId: string;
      courseId: string | null;
      userId: string;
      profile: Profile | null;
      bestScore: number;
      bestCorrectCount: number;
      bestDuration: number;
    }
  >();

  for (const row of attempts) {
    if (!row.quiz || row.quiz.visibility !== 'public') continue;
    if (row.mode === 'mistakes') continue;
    if (!row.completed_at) continue;
    const ts = new Date(row.completed_at).getTime();
    if (!Number.isFinite(ts) || ts < startMs || ts >= endMs) continue;

    const expectedCount = quizQuestionCounts[row.quiz_id] ?? 0;
    if (expectedCount > 0 && (Number(row.total_questions) || 0) < expectedCount) continue;

    const key = `${row.user_id}::${row.quiz_id}`;
    const score = Number(row.score) || 0;
    const correct = Number(row.correct_count) || 0;
    const duration = Number(row.duration_seconds) || 0;
    const existing = bestByUserQuiz.get(key);

    if (!existing) {
      bestByUserQuiz.set(key, {
        quizId: row.quiz_id,
        courseId: row.quiz.course_id ?? null,
        userId: row.user_id,
        profile: row.profile ?? null,
        bestScore: score,
        bestCorrectCount: correct,
        bestDuration: duration,
      });
    } else {
      const isBetter =
        score > existing.bestScore ||
        (score === existing.bestScore && correct > existing.bestCorrectCount) ||
        (score === existing.bestScore &&
          correct === existing.bestCorrectCount &&
          duration < existing.bestDuration);
      if (isBetter) {
        bestByUserQuiz.set(key, {
          quizId: row.quiz_id,
          courseId: row.quiz.course_id ?? existing.courseId,
          userId: row.user_id,
          profile: row.profile || existing.profile,
          bestScore: score,
          bestCorrectCount: correct,
          bestDuration: duration,
        });
      }
    }
  }

  const byUser = new Map<
    string,
    {
      profile: Profile | null;
      totalXp: number;
      scoreSum: number;
      quizzesCompleted: number;
      courseXp: Map<string, number>;
    }
  >();

  for (const item of bestByUserQuiz.values()) {
    const totalWeight = quizTotalWeights[item.quizId] ?? 0;
    const weightedCorrect =
      totalWeight > 0 ? (item.bestScore / 10) * totalWeight : item.bestCorrectCount;
    const xp = Math.round(item.bestScore * weightedCorrect * 10);

    const prev = byUser.get(item.userId);
    if (!prev) {
      const courseXp = new Map<string, number>();
      if (item.courseId) courseXp.set(item.courseId, xp);
      byUser.set(item.userId, {
        profile: item.profile,
        totalXp: xp,
        scoreSum: item.bestScore,
        quizzesCompleted: 1,
        courseXp,
      });
    } else {
      prev.totalXp += xp;
      prev.scoreSum += item.bestScore;
      prev.quizzesCompleted += 1;
      if (!prev.profile && item.profile) prev.profile = item.profile;
      if (item.courseId) {
        prev.courseXp.set(item.courseId, (prev.courseXp.get(item.courseId) ?? 0) + xp);
      }
    }
  }

  return Array.from(byUser.entries())
    .filter(([, val]) => val.quizzesCompleted > 0 && val.scoreSum / val.quizzesCompleted >= 4)
    .sort((a, b) => b[1].totalXp - a[1].totalXp)
    .slice(0, limit)
    .map(([userId, val], idx) => {
      let topCourseId: string | null = null;
      let maxCourseXp = -1;
      for (const [cid, cxp] of val.courseXp.entries()) {
        if (cxp > maxCourseXp) {
          maxCourseXp = cxp;
          topCourseId = cid;
        }
      }
      return {
        rank: idx + 1,
        userId,
        profile: val.profile,
        totalXp: val.totalXp,
        topCourseId,
      };
    });
}

export function computeLeaderboardRewards(
  attempts: RewardAttemptRow[],
  quizTotalWeights: Record<string, number>,
  quizQuestionCounts: Record<string, number> = {},
  now = new Date(),
): LeaderboardRewardsResult {
  const {
    prevWeekStartMs,
    prevWeekEndMs,
    currWeekStartMs,
    currWeekEndMs,
    prevMonthStartMs,
    prevMonthEndMs,
    currMonthStartMs,
    currMonthEndMs,
    prevMonthNumber,
  } = getVietnamPeriodBounds(now);

  const weekTop10 = aggregatePeriodTop(
    attempts,
    prevWeekStartMs,
    prevWeekEndMs,
    quizTotalWeights,
    quizQuestionCounts,
    10,
  );
  const weekTop = weekTop10.slice(0, 3);
  const monthTop = aggregatePeriodTop(
    attempts,
    prevMonthStartMs,
    prevMonthEndMs,
    quizTotalWeights,
    quizQuestionCounts,
    3,
  );
  const currWeekTop3Set = new Set(
    aggregatePeriodTop(
      attempts,
      currWeekStartMs,
      currWeekEndMs,
      quizTotalWeights,
      quizQuestionCounts,
      3,
    ).map((item) => item.userId),
  );
  const currMonthTop3Set = new Set(
    aggregatePeriodTop(
      attempts,
      currMonthStartMs,
      currMonthEndMs,
      quizTotalWeights,
      quizQuestionCounts,
      3,
    ).map((item) => item.userId),
  );

  const rewardsByUser: Record<string, UserPeriodReward> = {};
  const weekRankMap = new Map<string, number>();
  const monthRankMap = new Map<string, 1 | 2 | 3>();

  for (const item of weekTop10) weekRankMap.set(item.userId, item.rank);
  for (const item of monthTop) monthRankMap.set(item.userId, item.rank as 1 | 2 | 3);

  const allUserIds = new Set([
    ...weekRankMap.keys(),
    ...monthRankMap.keys(),
    ...currWeekTop3Set,
    ...currMonthTop3Set,
  ]);
  for (const userId of allUserIds) {
    const prevWeekRank = weekRankMap.get(userId) ?? null;
    const prevMonthRank = monthRankMap.get(userId) ?? null;
    const isPrevWeekTop5 = Boolean(prevWeekRank && prevWeekRank <= 5);
    const isPrevWeekTop10 = Boolean(prevWeekRank && prevWeekRank <= 10);
    const isTop3WeekAny = Boolean(
      (prevWeekRank && prevWeekRank <= 3) || currWeekTop3Set.has(userId),
    );
    const isTop3MonthAny = Boolean(prevMonthRank || currMonthTop3Set.has(userId));

    let frame: RankFrameKind | null = null;
    if (prevMonthRank && prevWeekRank) {
      frame = rankToFrame(Math.min(prevMonthRank, prevWeekRank));
    } else {
      frame = rankToFrame(prevMonthRank ?? prevWeekRank);
    }

    let titleBadge: string | null = null;
    if (prevMonthRank === 1) titleBadge = `👑 Quán quân Tháng ${prevMonthNumber}`;
    else if (prevMonthRank === 2) titleBadge = `🥈 Á quân Tháng ${prevMonthNumber}`;
    else if (prevMonthRank === 3) titleBadge = `🥉 Quý quân Tháng ${prevMonthNumber}`;
    else if (prevWeekRank === 1) titleBadge = '🥇 Quán quân Tuần trước';
    else if (prevWeekRank === 2) titleBadge = '🥈 Á quân Tuần';
    else if (prevWeekRank === 3) titleBadge = '🥉 Quý quân Tuần';
    else if (prevWeekRank === 4 || prevWeekRank === 5) titleBadge = '💎 Top 5 Tuần';
    else if (prevWeekRank !== null && prevWeekRank >= 6 && prevWeekRank <= 10) {
      titleBadge = '✨ Top 10 Tuần';
    }

    rewardsByUser[userId] = {
      prevWeekRank,
      prevMonthRank,
      isPrevWeekTop5,
      isPrevWeekTop10,
      isTop3WeekAny,
      isTop3MonthAny,
      frame,
      titleBadge,
    };
  }

  return {
    rewardsByUser,
    prevWeekChampion: weekTop[0]
      ? {
          userId: weekTop[0].userId,
          profile: weekTop[0].profile,
          totalXp: weekTop[0].totalXp,
          topCourseId: weekTop[0].topCourseId,
        }
      : null,
    prevMonthChampion: monthTop[0]
      ? {
          userId: monthTop[0].userId,
          profile: monthTop[0].profile,
          totalXp: monthTop[0].totalXp,
          topCourseId: monthTop[0].topCourseId,
        }
      : null,
    prevMonthNumber,
  };
}

export async function fetchLeaderboardRewardsSnapshot(
  onUpdate?: (res: LeaderboardRewardsResult) => void,
): Promise<LeaderboardRewardsResult | null> {
  const cached = getCached<LeaderboardRewardsResult>(REWARDS_CACHE_KEY, 5 * 60 * 1000, {
    persist: true,
  });
  if (cached?.data && onUpdate) {
    onUpdate(cached.data);
  }

  return loadSWR<LeaderboardRewardsResult>(
    REWARDS_CACHE_KEY,
    async () => {
      const { prevWeekStartMs, prevMonthStartMs } = getVietnamPeriodBounds();
      const earliestIso = new Date(Math.min(prevWeekStartMs, prevMonthStartMs)).toISOString();

      const [r2Leaderboard, quizzes] = await Promise.all([
        fetchLeaderboardAttemptsFromR2(),
        fetchPublicQuizzesForLeaderboard(),
      ]);

      const attempts = r2Leaderboard
        ? r2Leaderboard.attempts
        : await fetchAllPublicAttemptsPaged<RewardAttemptRow>({
            select:
              'quiz_id, user_id, mode, score, correct_count, total_questions, duration_seconds, completed_at, quiz:quizzes!inner(id, course_id, visibility)',
            sinceIso: earliestIso,
          });

      const { quizTotalWeights, quizQuestionCounts } = computeQuizWeightsAndCounts(quizzes);
      return computeLeaderboardRewards(attempts, quizTotalWeights, quizQuestionCounts);
    },
    (res) => {
      onUpdate?.(res);
    },
    { ttlMs: 5 * 60 * 1000, persist: true },
  );
}

export function useLeaderboardRewards(enabled = true): LeaderboardRewardsResult | null {
  const [rewards, setRewards] = useState<LeaderboardRewardsResult | null>(
    () =>
      getCached<LeaderboardRewardsResult>(REWARDS_CACHE_KEY, 5 * 60 * 1000, {
        persist: true,
      })?.data ?? null,
  );

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void fetchLeaderboardRewardsSnapshot((res) => {
      if (active) setRewards(res);
    })
      .then((res) => {
        if (active) setRewards(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [enabled]);

  return rewards;
}

export type RankDeltaValue = 'NEW' | number;

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;

/**
 * Returns the UTC timestamp (ms) of the daily Vietnam-time (UTC+7) 00:00 reference milestone
 * for rank delta comparison.
 * If less than 1 hour has elapsed since today's 00:00, steps back 24 hours to yesterday's 00:00
 * so there is always a meaningful comparison window.
 */
export function getDailyComparisonMilestoneMs(now = new Date()): number {
  const nowMs = now.getTime();
  const vnNow = new Date(nowMs + VN_OFFSET_MS);
  const todayStartMs =
    Date.UTC(
      vnNow.getUTCFullYear(),
      vnNow.getUTCMonth(),
      vnNow.getUTCDate(),
      0,
      0,
      0,
      0,
    ) - VN_OFFSET_MS;

  if (nowMs - todayStartMs < ONE_HOUR_MS) {
    return todayStartMs - ONE_DAY_MS;
  }
  return todayStartMs;
}

export function computeRankDeltaMap(
  currentIds: string[],
  previousIds: string[],
): Record<string, RankDeltaValue> {
  const prevRankById = new Map<string, number>();
  previousIds.forEach((id, idx) => {
    if (!prevRankById.has(id)) {
      prevRankById.set(id, idx + 1);
    }
  });

  const deltaById: Record<string, RankDeltaValue> = {};
  currentIds.forEach((id, idx) => {
    const currentRank = idx + 1;
    const prevRank = prevRankById.get(id);
    if (prevRank === undefined) {
      deltaById[id] = 'NEW';
    } else {
      deltaById[id] = prevRank - currentRank;
    }
  });

  return deltaById;
}
