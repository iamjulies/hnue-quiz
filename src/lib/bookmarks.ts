import { queryPublicWithFallback, supabase } from './supabase';
import { cfBookmarks, isCfPrimaryActive } from './cfDataApi';
import { invalidateCache, setCached } from './cache';
import { aggregateRatingsByQuiz } from './ratings';
import type { Quiz } from '../types/database';

export const GUEST_BOOKMARKS_KEY = 'hnue-guest-bookmarks';
export const BOOKMARKS_CHANGED_EVENT = 'hnue:bookmarks-changed';

export function getBookmarkCacheKey(userId?: string | null): string {
  return `bookmarks:${userId ?? 'guest'}`;
}

export function getGuestBookmarkIds(): string[] {
  try {
    const raw = localStorage.getItem(GUEST_BOOKMARKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function setGuestBookmarkIds(ids: string[]): void {
  try {
    const unique = Array.from(new Set(ids));
    localStorage.setItem(GUEST_BOOKMARKS_KEY, JSON.stringify(unique));
  } catch {
    // ignore storage quota errors
  }
}

function isMissingBookmarksTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    (error.message?.includes('quiz_bookmarks') ?? false)
  );
}

async function syncGuestBookmarksToCloud(userId: string): Promise<void> {
  const guestIds = getGuestBookmarkIds();
  if (guestIds.length === 0) return;

  if (isCfPrimaryActive()) {
    const publicRes = await queryPublicWithFallback((client) =>
      client.from('quizzes').select('id').in('id', guestIds),
    );
    const validIds = Array.isArray(publicRes.data)
      ? (publicRes.data as Array<{ id: string }>).map((q) => q.id)
      : guestIds;
    await Promise.allSettled(validIds.map((quizId) => cfBookmarks.addQuiz(quizId)));
    try {
      localStorage.removeItem(GUEST_BOOKMARKS_KEY);
    } catch {
      // ignore storage errors
    }
    return;
  }

  const { data: existingQuizzes, error: qErr } = await supabase
    .from('quizzes')
    .select('id')
    .in('id', guestIds);
  if (qErr || !Array.isArray(existingQuizzes)) return;

  const validIds = existingQuizzes.map((q: { id: string }) => q.id);
  if (validIds.length === 0) {
    try {
      localStorage.removeItem(GUEST_BOOKMARKS_KEY);
    } catch {
      // ignore storage errors
    }
    return;
  }

  const rows = validIds.map((quizId) => ({
    user_id: userId,
    quiz_id: quizId,
  }));
  const { error } = await supabase
    .from('quiz_bookmarks')
    .upsert(rows, { onConflict: 'user_id,quiz_id', ignoreDuplicates: true });
  if (!error) {
    try {
      localStorage.removeItem(GUEST_BOOKMARKS_KEY);
    } catch {
      // ignore storage errors
    }
  }
}

export async function fetchBookmarkIds(userId?: string | null): Promise<string[]> {
  if (!userId) {
    return getGuestBookmarkIds();
  }
  await syncGuestBookmarksToCloud(userId).catch(() => {});
  if (isCfPrimaryActive()) {
    const rows = await cfBookmarks.listQuizzes();
    return rows.map((row) => row.quiz_id);
  }
  const { data, error } = await supabase
    .from('quiz_bookmarks')
    .select('quiz_id')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingBookmarksTableError(error)) {
      return getGuestBookmarkIds();
    }
    throw error;
  }
  return ((data as Array<{ quiz_id: string }>) ?? []).map((row) => row.quiz_id);
}

/**
 * Toggle bookmark state for a quiz (Supabase when signed in, localStorage for guests).
 * Returns the updated bookmarked boolean.
 */
export async function toggleQuizBookmark(
  quizId: string,
  currentlyBookmarked: boolean,
  userId?: string | null,
): Promise<boolean> {
  const nextState = !currentlyBookmarked;

  const toggleLocal = () => {
    const current = getGuestBookmarkIds();
    const updated = nextState
      ? [quizId, ...current.filter((id) => id !== quizId)]
      : current.filter((id) => id !== quizId);
    setGuestBookmarkIds(updated);
    setCached(getBookmarkCacheKey(userId), updated);
  };

  if (userId) {
    if (isCfPrimaryActive()) {
      if (nextState) {
        await cfBookmarks.addQuiz(quizId);
      } else {
        await cfBookmarks.removeQuiz(quizId);
      }
    } else if (nextState) {
      const { error } = await supabase.from('quiz_bookmarks').upsert(
        {
          user_id: userId,
          quiz_id: quizId,
        },
        { onConflict: 'user_id,quiz_id' },
      );
      if (error) {
        if (isMissingBookmarksTableError(error)) {
          toggleLocal();
        } else {
          throw error;
        }
      }
    } else {
      const { error } = await supabase
        .from('quiz_bookmarks')
        .delete()
        .eq('user_id', userId)
        .eq('quiz_id', quizId);
      if (error) {
        if (isMissingBookmarksTableError(error)) {
          toggleLocal();
        } else {
          throw error;
        }
      }
    }
  } else {
    toggleLocal();
  }

  invalidateCache('bookmarks:');
  invalidateCache('dashboard:');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(BOOKMARKS_CHANGED_EVENT));
  }
  return nextState;
}

export async function fetchBookmarkedQuizzes(userId?: string | null): Promise<Quiz[]> {
  let rawQuizzes: Array<
    Quiz & { questions?: Array<{ count: number }>; attempts?: Array<{ count: number }> }
  > = [];
  let useLocalFallback = !userId;

  if (userId) {
    await syncGuestBookmarksToCloud(userId).catch(() => {});
    if (isCfPrimaryActive()) {
      const bmRows = await cfBookmarks.listQuizzes();
      const ids = bmRows.map((r) => r.quiz_id).filter(Boolean);
      if (ids.length === 0) return [];
      const selectCols =
        '*, course:courses(*), author:profiles!quizzes_author_id_fkey(id, full_name, student_class, avatar_url), questions(count), attempts(count)';
      const publicRes = await queryPublicWithFallback((client) =>
        client.from('quizzes').select(selectCols).in('id', ids),
      );
      const byId = new Map<
        string,
        Quiz & { questions?: Array<{ count: number }>; attempts?: Array<{ count: number }> }
      >();
      for (const q of ((publicRes.data as unknown as Array<
        Quiz & { questions?: Array<{ count: number }>; attempts?: Array<{ count: number }> }
      >) ?? [])) {
        byId.set(q.id, q);
      }
      const missingIds = ids.filter((id) => !byId.has(id));
      if (missingIds.length > 0) {
        const { data: privData } = await supabase
          .from('quizzes')
          .select(selectCols)
          .in('id', missingIds);
        for (const q of ((privData as unknown as Array<
          Quiz & { questions?: Array<{ count: number }>; attempts?: Array<{ count: number }> }
        >) ?? [])) {
          byId.set(q.id, q);
        }
      }
      rawQuizzes = ids
        .map((id) => byId.get(id))
        .filter(
          (
            q,
          ): q is Quiz & {
            questions?: Array<{ count: number }>;
            attempts?: Array<{ count: number }>;
          } => Boolean(q),
        );
    } else {
      const { data, error } = await supabase
        .from('quiz_bookmarks')
        .select(
          'quiz_id, created_at, quiz:quizzes(*, course:courses(*), author:profiles!quizzes_author_id_fkey(id, full_name, student_class, avatar_url), questions(count), attempts(count))',
        )
        .eq('user_id', userId)
        .order('created_at', { ascending: false });

      if (error) {
        if (isMissingBookmarksTableError(error)) {
          useLocalFallback = true;
        } else {
          throw error;
        }
      } else {
        rawQuizzes = (
          (data as unknown as Array<{
            quiz:
              | (Quiz & { questions?: Array<{ count: number }>; attempts?: Array<{ count: number }> })
              | null;
          }>) ?? []
        )
          .map((row) => row.quiz)
          .filter(
            (
              q,
            ): q is Quiz & {
              questions?: Array<{ count: number }>;
              attempts?: Array<{ count: number }>;
            } => Boolean(q),
          );
      }
    }
  }

  if (useLocalFallback) {
    const ids = getGuestBookmarkIds();
    if (ids.length === 0) return [];
    const { data, error } = await supabase
      .from('quizzes')
      .select(
        '*, course:courses(*), author:profiles!quizzes_author_id_fkey(id, full_name, student_class, avatar_url), questions(count), attempts(count)',
      )
      .in('id', ids);

    if (error) throw error;
    const byId = new Map(
      ((
        data as Array<
          Quiz & { questions?: Array<{ count: number }>; attempts?: Array<{ count: number }> }
        >
      ) ?? []).map((q) => [q.id, q]),
    );
    rawQuizzes = ids
      .map((id) => byId.get(id))
      .filter(
        (
          q,
        ): q is Quiz & {
          questions?: Array<{ count: number }>;
          attempts?: Array<{ count: number }>;
        } => Boolean(q),
      );
  }

  const quizIds = rawQuizzes.map((q) => q.id);
  let ratingMap = new Map<string, { avg: number; count: number }>();
  if (quizIds.length > 0) {
    const ratingRes = isCfPrimaryActive()
      ? await queryPublicWithFallback((client) =>
          client.from('quiz_ratings').select('quiz_id, rating').in('quiz_id', quizIds),
        )
      : await supabase.from('quiz_ratings').select('quiz_id, rating').in('quiz_id', quizIds);
    if (ratingRes.data) {
      ratingMap = aggregateRatingsByQuiz(ratingRes.data as Array<{ quiz_id: string; rating: number }>);
    }
  }

  return rawQuizzes.map((q) => {
    const r = ratingMap.get(q.id);
    return {
      ...q,
      question_count: q.questions?.[0]?.count ?? 0,
      attempt_count: q.attempts?.[0]?.count ?? 0,
      rating_avg: r?.avg ?? 0,
      rating_count: r?.count ?? 0,
    };
  });
}
