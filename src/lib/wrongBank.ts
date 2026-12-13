import { supabase } from './supabase';
import type { Question, QuizMode } from '../types/database';

export type WrongBankSyncMode = QuizMode | 'omr';

export interface WrongBankSyncEntry {
  questionId: string;
  quizId: string;
  isCorrect: boolean;
  isAnswered?: boolean;
}

export interface WrongQuestionItem {
  question: Question;
  quizTitle: string;
  quizId: string;
  courseId?: string | null;
  courseCode?: string;
  courseName?: string;
  wrongCount?: number;
  lastWrongAt?: string;
}

interface RawWrongBankRow {
  question_id: string;
  quiz_id: string;
  wrong_count: number;
  last_wrong_at: string;
  question:
    | (Question & {
        quiz?: {
          id: string;
          title: string;
          course?: { id: string; code: string; name: string } | null;
        } | null;
      })
    | null;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Resolves how a single question result should affect the user's Wrong Bank:
 * - `'wrong'`: add/reactivate in wrong_bank (`is_mastered = false`) and increment `wrong_count`.
 * - `'master'`: if already active in wrong_bank, mark `is_mastered = true`.
 * - `'ignore'`: untouched question in `'study'` or `'mistakes'` mode — leave existing wrong_bank state unchanged.
 */
export function resolveWrongBankTransition(
  mode: WrongBankSyncMode,
  isCorrect: boolean,
  isAnswered = true,
): 'wrong' | 'master' | 'ignore' {
  if (isCorrect) {
    return 'master';
  }
  if (mode === 'exam' || mode === 'omr') {
    return 'wrong';
  }
  return isAnswered ? 'wrong' : 'ignore';
}

/**
 * Synchronizes a completed quiz/OMR session's answers into `public.wrong_bank`
 * without altering historical `attempt_answers` rows.
 */
export async function syncUserWrongBankBatch(params: {
  userId: string;
  entries: WrongBankSyncEntry[];
  mode: WrongBankSyncMode;
}): Promise<{ wrongAddedCount: number; masteredCount: number }> {
  const { userId, entries, mode } = params;
  if (!userId || entries.length === 0) {
    return { wrongAddedCount: 0, masteredCount: 0 };
  }

  const deduped = new Map<string, WrongBankSyncEntry>();
  for (const entry of entries) {
    if (entry.questionId && entry.quizId) {
      deduped.set(entry.questionId, entry);
    }
  }
  if (deduped.size === 0) {
    return { wrongAddedCount: 0, masteredCount: 0 };
  }

  const wrongEntries: WrongBankSyncEntry[] = [];
  const masterIds: string[] = [];

  deduped.forEach((entry) => {
    const action = resolveWrongBankTransition(mode, entry.isCorrect, entry.isAnswered ?? true);
    if (action === 'wrong') wrongEntries.push(entry);
    else if (action === 'master') masterIds.push(entry.questionId);
  });

  if (wrongEntries.length === 0 && masterIds.length === 0) {
    return { wrongAddedCount: 0, masteredCount: 0 };
  }

  const allTargetIds = Array.from(
    new Set([...wrongEntries.map((e) => e.questionId), ...masterIds]),
  );

  const existingByQid = new Map<
    string,
    { wrong_count: number; is_mastered: boolean }
  >();

  for (const idChunk of chunkArray(allTargetIds, 100)) {
    const { data, error } = await supabase
      .from('wrong_bank')
      .select('question_id, wrong_count, is_mastered')
      .eq('user_id', userId)
      .in('question_id', idChunk);

    if (error) {
      throw error;
    }
    if (Array.isArray(data)) {
      for (const row of data) {
        existingByQid.set(row.question_id, {
          wrong_count: Number(row.wrong_count) || 1,
          is_mastered: Boolean(row.is_mastered),
        });
      }
    }
  }

  const nowIso = new Date().toISOString();

  if (wrongEntries.length > 0) {
    const upsertRows = wrongEntries.map((entry) => {
      const prev = existingByQid.get(entry.questionId);
      return {
        user_id: userId,
        question_id: entry.questionId,
        quiz_id: entry.quizId,
        wrong_count: prev ? prev.wrong_count + 1 : 1,
        is_mastered: false,
        last_wrong_at: nowIso,
        last_practiced_at: nowIso,
        updated_at: nowIso,
      };
    });

    for (const rowChunk of chunkArray(upsertRows, 100)) {
      const { error } = await supabase
        .from('wrong_bank')
        .upsert(rowChunk, { onConflict: 'user_id,question_id' });
      if (error) throw error;
    }
  }

  const idsToMaster = masterIds.filter((qid) => {
    const prev = existingByQid.get(qid);
    return Boolean(prev && !prev.is_mastered);
  });

  if (idsToMaster.length > 0) {
    for (const idChunk of chunkArray(idsToMaster, 100)) {
      const { error } = await supabase
        .from('wrong_bank')
        .update({
          is_mastered: true,
          last_practiced_at: nowIso,
          updated_at: nowIso,
        })
        .eq('user_id', userId)
        .in('question_id', idChunk);
      if (error) throw error;
    }
  }

  return {
    wrongAddedCount: wrongEntries.length,
    masteredCount: idsToMaster.length,
  };
}

/**
 * Fetches all active (unmastered) wrong questions for a user across all quizzes,
 * paginating beyond PostgREST's 1000-row cap so older mistakes are never silently dropped.
 */
export async function fetchUserWrongBankItems(userId: string): Promise<WrongQuestionItem[]> {
  if (!userId) return [];

  const PAGE_SIZE = 500;
  const collected: RawWrongBankRow[] = [];

  for (let offset = 0; offset < 5000; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('wrong_bank')
      .select(
        'question_id, quiz_id, wrong_count, last_wrong_at, question:questions(*, quiz:quizzes(id, title, course:courses(id, code, name)))',
      )
      .eq('user_id', userId)
      .eq('is_mastered', false)
      .order('last_wrong_at', { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) throw error;
    const rows = (data as unknown as RawWrongBankRow[] | null) ?? [];
    collected.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }

  return collected.reduce<WrongQuestionItem[]>((acc, row) => {
    if (!row.question) return acc;
    acc.push({
      question: row.question,
      quizTitle: row.question.quiz?.title || 'Bộ đề trắc nghiệm',
      quizId: row.question.quiz?.id || row.quiz_id || row.question.quiz_id,
      courseId: row.question.quiz?.course?.id ?? null,
      courseCode: row.question.quiz?.course?.code,
      courseName: row.question.quiz?.course?.name,
      wrongCount: row.wrong_count,
      lastWrongAt: row.last_wrong_at,
    });
    return acc;
  }, []);
}

export async function fetchQuizWrongQuestionIds(
  userId: string,
  quizId: string,
): Promise<Set<string>> {
  if (!userId || !quizId) return new Set();

  const { data, error } = await supabase
    .from('wrong_bank')
    .select('question_id')
    .eq('user_id', userId)
    .eq('quiz_id', quizId)
    .eq('is_mastered', false);

  if (error) throw error;

  const set = new Set<string>();
  if (Array.isArray(data)) {
    for (const row of data) {
      if (row.question_id) set.add(row.question_id);
    }
  }
  return set;
}

export async function markWrongBankMastered(userId: string, questionId: string): Promise<void> {
  if (!userId || !questionId) return;
  const nowIso = new Date().toISOString();
  const { error } = await supabase
    .from('wrong_bank')
    .update({
      is_mastered: true,
      last_practiced_at: nowIso,
      updated_at: nowIso,
    })
    .eq('user_id', userId)
    .eq('question_id', questionId);

  if (error) throw error;
}

export async function clearUserWrongBank(userId: string): Promise<void> {
  if (!userId) return;
  const { error } = await supabase.from('wrong_bank').delete().eq('user_id', userId);
  if (error) throw error;
}
