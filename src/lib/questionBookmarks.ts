import type { Question } from '../types/database';
import { invalidateCache, setCached } from './cache';
import { queryPublicWithFallback, supabase } from './supabase';
import { cfBookmarks, isCfPrimaryActive } from './cfDataApi';

export const GUEST_QUESTION_BOOKMARKS_KEY = 'hnue-guest-question-bookmarks';
export const QUESTION_BOOKMARKS_CHANGED_EVENT = 'hnue:question-bookmarks-changed';

export interface GuestQuestionBookmarkEntry {
  questionId: string;
  quizId: string;
  createdAt: string;
}

export interface BookmarkedQuestionItem {
  question: Question;
  quizId: string;
  quizTitle: string;
  courseId?: string;
  courseCode?: string;
  courseName?: string;
  courseCategory?: string;
  createdAt: string;
}

export function getQuestionBookmarkCacheKey(userId?: string | null): string {
  return `question-bookmarks:${userId ?? 'guest'}`;
}

export function getGuestQuestionBookmarkEntries(): GuestQuestionBookmarkEntry[] {
  try {
    const raw = localStorage.getItem(GUEST_QUESTION_BOOKMARKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is GuestQuestionBookmarkEntry =>
        Boolean(item) &&
        typeof item.questionId === 'string' &&
        typeof item.quizId === 'string',
    );
  } catch {
    return [];
  }
}

export function setGuestQuestionBookmarkEntries(
  entries: GuestQuestionBookmarkEntry[],
): void {
  try {
    const seen = new Set<string>();
    const unique = entries.filter((e) => {
      if (seen.has(e.questionId)) return false;
      seen.add(e.questionId);
      return true;
    });
    localStorage.setItem(GUEST_QUESTION_BOOKMARKS_KEY, JSON.stringify(unique));
  } catch {
    // ignore storage quota errors
  }
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    (error.message?.includes('question_bookmarks') ?? false)
  );
}

async function syncGuestQuestionBookmarksToCloud(userId: string): Promise<void> {
  const entries = getGuestQuestionBookmarkEntries();
  if (entries.length === 0) return;
  if (isCfPrimaryActive()) {
    await Promise.allSettled(
      entries.map((e) => cfBookmarks.addQuestion(e.questionId, e.quizId)),
    );
    try {
      localStorage.removeItem(GUEST_QUESTION_BOOKMARKS_KEY);
    } catch {
      // ignore storage errors
    }
    return;
  }
  const rows = entries.map((e) => ({
    user_id: userId,
    question_id: e.questionId,
    quiz_id: e.quizId,
  }));
  const { error } = await supabase
    .from('question_bookmarks')
    .upsert(rows, { onConflict: 'user_id,question_id', ignoreDuplicates: true });
  if (!error) {
    try {
      localStorage.removeItem(GUEST_QUESTION_BOOKMARKS_KEY);
    } catch {
      // ignore storage errors
    }
  }
}

export async function fetchBookmarkedQuestionIds(
  userId?: string | null,
): Promise<string[]> {
  if (!userId) {
    return getGuestQuestionBookmarkEntries().map((e) => e.questionId);
  }
  await syncGuestQuestionBookmarksToCloud(userId).catch(() => {});
  if (isCfPrimaryActive()) {
    const rows = await cfBookmarks.listQuestions();
    return rows.map((r) => r.question_id);
  }
  const { data, error } = await supabase
    .from('question_bookmarks')
    .select('question_id')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      return getGuestQuestionBookmarkEntries().map((e) => e.questionId);
    }
    throw error;
  }
  return ((data as Array<{ question_id: string }>) ?? []).map((r) => r.question_id);
}

export async function toggleQuestionBookmark(params: {
  questionId: string;
  quizId: string;
  currentlyBookmarked: boolean;
  userId?: string | null;
}): Promise<boolean> {
  const { questionId, quizId, currentlyBookmarked, userId } = params;
  const nextState = !currentlyBookmarked;

  const toggleLocal = () => {
    const current = getGuestQuestionBookmarkEntries();
    const updated = nextState
      ? [
          { questionId, quizId, createdAt: new Date().toISOString() },
          ...current.filter((e) => e.questionId !== questionId),
        ]
      : current.filter((e) => e.questionId !== questionId);
    setGuestQuestionBookmarkEntries(updated);
    setCached(
      getQuestionBookmarkCacheKey(userId),
      updated.map((e) => e.questionId),
    );
  };

  if (userId) {
    if (isCfPrimaryActive()) {
      if (nextState) {
        await cfBookmarks.addQuestion(questionId, quizId);
      } else {
        await cfBookmarks.removeQuestion(questionId);
      }
    } else if (nextState) {
      const { error } = await supabase.from('question_bookmarks').upsert(
        {
          user_id: userId,
          question_id: questionId,
          quiz_id: quizId,
        },
        { onConflict: 'user_id,question_id' },
      );
      if (error) {
        if (isMissingTableError(error)) toggleLocal();
        else throw error;
      }
    } else {
      const { error } = await supabase
        .from('question_bookmarks')
        .delete()
        .eq('user_id', userId)
        .eq('question_id', questionId);
      if (error) {
        if (isMissingTableError(error)) toggleLocal();
        else throw error;
      }
    }
  } else {
    toggleLocal();
  }

  invalidateCache(`question-bookmarks:${userId ?? 'guest'}`);
  invalidateCache(`dashboard:${userId ?? 'guest'}`);
  window.dispatchEvent(new Event(QUESTION_BOOKMARKS_CHANGED_EVENT));
  return nextState;
}

export async function fetchBookmarkedQuestionItems(
  userId?: string | null,
): Promise<BookmarkedQuestionItem[]> {
  if (userId) {
    await syncGuestQuestionBookmarksToCloud(userId).catch(() => {});
    if (isCfPrimaryActive()) {
      const bmRows = await cfBookmarks.listQuestions();
      if (bmRows.length === 0) return [];
      const qIds = Array.from(new Set(bmRows.map((e) => e.question_id).filter(Boolean)));
      const quizIds = Array.from(new Set(bmRows.map((e) => e.quiz_id).filter(Boolean)));
      const qSelect =
        'id, quiz_id, question_type, passage, content, options, option_images, correct_index, correct_indices, tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index';
      const legacyQSelect =
        'id, quiz_id, question_type, passage, content, options, correct_index, correct_indices, tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index';
      const [pubQRes, pubQuizRes] = await Promise.all([
        queryPublicWithFallback((client) =>
          client
            .from('questions')
            .select((client === supabase ? legacyQSelect : qSelect) as '*')
            .in('id', qIds),
        ),
        queryPublicWithFallback((client) =>
          client
            .from('quizzes')
            .select('id, title, course:courses(id, code, name, category)')
            .in('id', quizIds),
        ),
      ]);
      const qMap = new Map<string, Question>();
      for (const q of ((pubQRes.data as Question[] | null) ?? [])) {
        qMap.set(q.id, q);
      }
      const quizMap = new Map<
        string,
        {
          id: string;
          title: string;
          course?: { id?: string; code?: string; name?: string; category?: string } | null;
        }
      >();
      for (const qz of ((pubQuizRes.data as unknown as Array<{
        id: string;
        title: string;
        course?: { id?: string; code?: string; name?: string; category?: string } | null;
      }>) ?? [])) {
        quizMap.set(qz.id, qz);
      }
      const missingQIds = qIds.filter((id) => !qMap.has(id));
      const missingQuizIds = quizIds.filter((id) => !quizMap.has(id));
      if (missingQIds.length > 0 || missingQuizIds.length > 0) {
        const [privQRes, privQuizRes] = await Promise.all([
          missingQIds.length > 0
            ? supabase.from('questions').select(legacyQSelect as '*').in('id', missingQIds)
            : Promise.resolve({ data: null }),
          missingQuizIds.length > 0
            ? supabase
                .from('quizzes')
                .select('id, title, course:courses(id, code, name, category)')
                .in('id', missingQuizIds)
            : Promise.resolve({ data: null }),
        ]);
        for (const q of ((privQRes.data as Question[] | null) ?? [])) {
          qMap.set(q.id, q);
        }
        for (const qz of ((privQuizRes.data as unknown as Array<{
          id: string;
          title: string;
          course?: { id?: string; code?: string; name?: string; category?: string } | null;
        }>) ?? [])) {
          quizMap.set(qz.id, qz);
        }
      }
      const results: BookmarkedQuestionItem[] = [];
      for (const row of bmRows) {
        const q = qMap.get(row.question_id);
        if (!q) continue;
        const qz = quizMap.get(row.quiz_id);
        results.push({
          question: q,
          quizId: row.quiz_id,
          quizTitle: qz?.title || 'Bộ đề trắc nghiệm',
          courseId: qz?.course?.id,
          courseCode: qz?.course?.code,
          courseName: qz?.course?.name,
          courseCategory: qz?.course?.category,
          createdAt: row.created_at,
        });
      }
      return results;
    }

    const { data, error } = await supabase
      .from('question_bookmarks')
      .select(
        'question_id, quiz_id, created_at, question:questions(id, quiz_id, question_type, passage, content, options, correct_index, correct_indices, tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index), quiz:quizzes(id, title, course:courses(id, code, name, category))',
      )
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (!error && Array.isArray(data)) {
      const items: BookmarkedQuestionItem[] = [];
      for (const row of data as unknown as Array<{
        question_id: string;
        quiz_id: string;
        created_at: string;
        question: Question | null;
        quiz: {
          id: string;
          title: string;
          course?: { id?: string; code?: string; name?: string; category?: string } | null;
        } | null;
      }>) {
        if (!row.question) continue;
        items.push({
          question: row.question,
          quizId: row.quiz_id,
          quizTitle: row.quiz?.title || 'Bộ đề trắc nghiệm',
          courseId: row.quiz?.course?.id,
          courseCode: row.quiz?.course?.code,
          courseName: row.quiz?.course?.name,
          courseCategory: row.quiz?.course?.category,
          createdAt: row.created_at,
        });
      }
      return items;
    }
    if (error && !isMissingTableError(error)) {
      throw error;
    }
  }

  // Guest fallback
  const entries = getGuestQuestionBookmarkEntries();
  if (entries.length === 0) return [];
  const qIds = entries.map((e) => e.questionId);
  const quizIds = Array.from(new Set(entries.map((e) => e.quizId)));

  const [qRes, quizRes] = await Promise.all([
    queryPublicWithFallback((client) =>
      client
        .from('questions')
        .select(
          (client === supabase
            ? 'id, quiz_id, question_type, passage, content, options, correct_index, correct_indices, tf_answers, short_answers, match_items, difficulty, image_url, order_index'
            : 'id, quiz_id, question_type, passage, content, options, option_images, correct_index, correct_indices, tf_answers, short_answers, match_items, difficulty, image_url, order_index') as '*',
        )
        .in('id', qIds),
    ),
    queryPublicWithFallback((client) =>
      client
        .from('quizzes')
        .select('id, title, course:courses(id, code, name, category)')
        .eq('visibility', 'public')
        .in('id', quizIds),
    ),
  ]);

  const qMap = new Map<string, Question>(
    (((qRes.data as Array<Omit<Question, 'explanation' | 'created_at'>>) ?? []).map((q) => [
      q.id,
      { ...q, explanation: '', created_at: '' } as Question,
    ])),
  );
  const quizMap = new Map<
    string,
    {
      id: string;
      title: string;
      course?: { id?: string; code?: string; name?: string; category?: string } | null;
    }
  >(
    (
      (quizRes.data as unknown as Array<{
        id: string;
        title: string;
        course?: { id?: string; code?: string; name?: string; category?: string } | null;
      }>) ?? []
    ).map((qz) => [qz.id, qz]),
  );

  const results: BookmarkedQuestionItem[] = [];
  for (const entry of entries) {
    const q = qMap.get(entry.questionId);
    if (!q) continue;
    const qz = quizMap.get(entry.quizId);
    results.push({
      question: q,
      quizId: entry.quizId,
      quizTitle: qz?.title || 'Bộ đề trắc nghiệm',
      courseId: qz?.course?.id,
      courseCode: qz?.course?.code,
      courseName: qz?.course?.name,
      courseCategory: qz?.course?.category,
      createdAt: entry.createdAt,
    });
  }
  return results;
}
