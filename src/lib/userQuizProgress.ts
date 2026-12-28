import { supabase } from './supabase';
import { getGuestAttempts } from './guestStorage';
import { cfAttempts, isCfPrimaryActive } from './cfDataApi';

export interface UserQuizProgress {
  bestScore: number;
  latestScore: number;
  userAttempts: number;
  latestAt: string;
}

export function getUserQuizProgressCacheKey(userId?: string | null): string {
  return `user-progress:${userId ?? 'guest'}`;
}

export function aggregateUserQuizProgress(
  rows: ReadonlyArray<{
    quiz_id: string;
    score: number;
    mode?: string | null;
    completed_at: string;
  }>,
): Record<string, UserQuizProgress> {
  const map: Record<string, UserQuizProgress> = {};

  for (const row of rows) {
    if (!row.quiz_id || row.mode === 'mistakes') continue;
    const score = Number(row.score) || 0;
    const completedAt = row.completed_at || '';
    const existing = map[row.quiz_id];

    if (!existing) {
      map[row.quiz_id] = {
        bestScore: score,
        latestScore: score,
        userAttempts: 1,
        latestAt: completedAt,
      };
    } else {
      const nextBest = Math.max(existing.bestScore, score);
      const isNewer =
        new Date(completedAt).getTime() >= new Date(existing.latestAt).getTime();
      map[row.quiz_id] = {
        bestScore: nextBest,
        latestScore: isNewer ? score : existing.latestScore,
        userAttempts: existing.userAttempts + 1,
        latestAt: isNewer ? completedAt : existing.latestAt,
      };
    }
  }

  return map;
}

export async function fetchUserQuizProgress(
  userId?: string | null,
): Promise<Record<string, UserQuizProgress>> {
  if (!userId) {
    return aggregateUserQuizProgress(getGuestAttempts());
  }

  if (isCfPrimaryActive()) {
    try {
      const cfRows = await cfAttempts.list({ limit: 400, modes: ['exam', 'study'] });
      return aggregateUserQuizProgress(cfRows);
    } catch {
      return {};
    }
  }

  const { data, error } = await supabase
    .from('attempts')
    .select('quiz_id, score, mode, completed_at')
    .eq('user_id', userId)
    .in('mode', ['exam', 'study'])
    .order('completed_at', { ascending: false })
    .limit(400);

  if (error || !data) {
    return {};
  }

  return aggregateUserQuizProgress(
    data as Array<{
      quiz_id: string;
      score: number;
      mode?: string | null;
      completed_at: string;
    }>,
  );
}
