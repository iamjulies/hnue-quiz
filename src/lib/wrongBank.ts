import { queryPublicWithFallback, supabase } from './supabase';
import { cfWrongBank, isCfPrimaryActive } from './cfDataApi';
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

interface RawWrongBankMetaRow {
  question_id: string;
  quiz_id: string;
  wrong_count: number;
  last_wrong_at: string;
}

interface RawWrongQuizMeta {
  id: string;
  title: string;
  visibility?: string;
  course?: { id: string; code: string; name: string } | null;
}

const WRONG_BANK_QUESTION_COLS =
  'id, quiz_id, question_type, passage, content, options, option_images, correct_index, correct_indices, tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index';
const LEGACY_WRONG_BANK_QUESTION_COLS =
  'id, quiz_id, question_type, passage, content, options, correct_index, correct_indices, tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index';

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

  if (isCfPrimaryActive()) {
    const res = await cfWrongBank.syncBatch(Array.from(deduped.values()), mode);
    return {
      wrongAddedCount: res.wrongAddedCount ?? 0,
      masteredCount: res.masteredCount ?? 0,
    };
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
 * Fetches all active (unmastered) wrong questions for a user across all quizzes:
 * 1) Reads lightweight IDs/counts from `wrong_bank` via `supabase`.
 * 2) Routes public quiz & question details through `queryPublicWithFallback` (Cloudflare cache),
 *    falling back to `supabase` only for private/unlisted quizzes.
 */
export async function fetchUserWrongBankItems(userId: string): Promise<WrongQuestionItem[]> {
  if (!userId) return [];

  const collected: RawWrongBankMetaRow[] = [];

  if (isCfPrimaryActive()) {
    const cfRows = await cfWrongBank.list({ includeMastered: false, limit: 1000 });
    for (const row of cfRows) {
      collected.push({
        question_id: row.question_id,
        quiz_id: row.quiz_id,
        wrong_count: Number(row.wrong_count) || 1,
        last_wrong_at: row.last_wrong_at,
      });
    }
  } else {
    const PAGE_SIZE = 500;
    for (let offset = 0; offset < 5000; offset += PAGE_SIZE) {
      const { data, error } = await supabase
        .from('wrong_bank')
        .select('question_id, quiz_id, wrong_count, last_wrong_at')
        .eq('user_id', userId)
        .eq('is_mastered', false)
        .order('last_wrong_at', { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) throw error;
      const rows = (data as RawWrongBankMetaRow[] | null) ?? [];
      collected.push(...rows);
      if (rows.length < PAGE_SIZE) break;
    }
  }

  if (collected.length === 0) return [];

  const uniqueQuizIds = Array.from(
    new Set(collected.map((r) => r.quiz_id).filter(Boolean)),
  ).sort();
  const quizMap = new Map<string, RawWrongQuizMeta>();

  if (uniqueQuizIds.length > 0) {
    const publicQuizRes = await Promise.all(
      chunkArray(uniqueQuizIds, 100).map((chunk) =>
        queryPublicWithFallback((client) =>
          client
            .from('quizzes')
            .select('id, title, visibility, course:courses(id, code, name)')
            .eq('visibility', 'public')
            .in('id', chunk),
        ),
      ),
    );
    for (const res of publicQuizRes) {
      for (const qz of (res.data as unknown as RawWrongQuizMeta[] | null) ?? []) {
        quizMap.set(qz.id, qz);
      }
    }

    const privateOrUnlistedQuizIds = uniqueQuizIds.filter((id) => !quizMap.has(id));
    if (privateOrUnlistedQuizIds.length > 0) {
      const privateQuizRes = await Promise.all(
        chunkArray(privateOrUnlistedQuizIds, 100).map((chunk) =>
          supabase
            .from('quizzes')
            .select('id, title, visibility, course:courses(id, code, name)')
            .in('id', chunk),
        ),
      );
      for (const res of privateQuizRes) {
        for (const qz of (res.data as unknown as RawWrongQuizMeta[] | null) ?? []) {
          quizMap.set(qz.id, qz);
        }
      }
    }
  }

  const publicQIds: string[] = [];
  const privateQIds: string[] = [];
  const seenQIds = new Set<string>();

  for (const row of collected) {
    if (!row.question_id || seenQIds.has(row.question_id)) continue;
    seenQIds.add(row.question_id);
    const quizMeta = quizMap.get(row.quiz_id);
    if (quizMeta?.visibility === 'public') {
      publicQIds.push(row.question_id);
    } else {
      privateQIds.push(row.question_id);
    }
  }

  publicQIds.sort();
  privateQIds.sort();

  const questionMap = new Map<string, Question>();
  const [publicQResList, privateQResList] = await Promise.all([
    Promise.all(
      chunkArray(publicQIds, 100).map((chunk) =>
        queryPublicWithFallback((client) =>
          client
            .from('questions')
            .select((client === supabase ? LEGACY_WRONG_BANK_QUESTION_COLS : WRONG_BANK_QUESTION_COLS) as '*')
            .in('id', chunk)
            .order('id'),
        ),
      ),
    ),
    Promise.all(
      chunkArray(privateQIds, 100).map((chunk) =>
        supabase
          .from('questions')
          .select(LEGACY_WRONG_BANK_QUESTION_COLS as '*')
          .in('id', chunk)
          .order('id'),
      ),
    ),
  ]);

  for (const res of [...publicQResList, ...privateQResList]) {
    if (res.error) throw res.error;
    for (const q of (res.data as Question[] | null) ?? []) {
      questionMap.set(q.id, q);
    }
  }

  return collected.reduce<WrongQuestionItem[]>((acc, row) => {
    const q = questionMap.get(row.question_id);
    if (!q) return acc;
    const quizMeta = quizMap.get(row.quiz_id || q.quiz_id);
    acc.push({
      question: q,
      quizTitle: quizMeta?.title || 'Bộ đề trắc nghiệm',
      quizId: quizMeta?.id || row.quiz_id || q.quiz_id,
      courseId: quizMeta?.course?.id ?? null,
      courseCode: quizMeta?.course?.code,
      courseName: quizMeta?.course?.name,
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

  if (isCfPrimaryActive()) {
    const rows = await cfWrongBank.list({ quizId, includeMastered: false, limit: 500 });
    return new Set(rows.map((r) => r.question_id).filter(Boolean));
  }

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
  if (isCfPrimaryActive()) {
    await cfWrongBank.markMastered(questionId);
    return;
  }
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
  if (isCfPrimaryActive()) {
    await cfWrongBank.clearAll();
    return;
  }
  const { error } = await supabase.from('wrong_bank').delete().eq('user_id', userId);
  if (error) throw error;
}
