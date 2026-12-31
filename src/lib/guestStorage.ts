import { queryPublicWithFallback, supabase } from './supabase';
import { cfAttempts, cfWrongBank, isCfPrimaryActive } from './cfDataApi';
import type { Attempt, Question, QuizMode } from '../types/database';
import {
  resolveWrongBankTransition,
  type WrongBankSyncMode,
} from './wrongBank';

export const GUEST_ATTEMPTS_KEY = 'hnue-guest-attempts';
export const GUEST_WRONG_BANK_KEY = 'hnue-guest-wrong-bank';
export const GUEST_SYNCED_EVENT = 'hnue-guest-synced';
const MAX_GUEST_ATTEMPTS = 50;

export interface GuestAnswerEntry {
  question_id: string;
  selected_index: number | null;
  tf_selected?: (boolean | null)[] | null;
  short_answer_text?: string | null;
  match_answers?: Record<string, string> | null;
  earned_ratio?: number;
  is_correct: boolean;
  is_answered?: boolean;
}

export interface GuestAttemptRecord {
  id: string;
  quiz_id: string;
  quiz_title: string;
  course_id?: string | null;
  course_code?: string;
  course_name: string;
  course_category?: string;
  mode: QuizMode;
  score: number;
  correct_count: number;
  total_questions: number;
  duration_seconds: number;
  tab_switch_count: number;
  completed_at: string;
  answers: GuestAnswerEntry[];
}

export interface GuestWrongBankRecord {
  question_id: string;
  quiz_id: string;
  quiz_title: string;
  course_id?: string | null;
  course_code?: string;
  course_name?: string;
  wrong_count: number;
  is_mastered: boolean;
  last_wrong_at: string;
  updated_at: string;
}

export function getGuestAttempts(): GuestAttemptRecord[] {
  try {
    const raw = localStorage.getItem(GUEST_ATTEMPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is GuestAttemptRecord => Boolean(item && item.quiz_id && item.completed_at))
      .sort((a, b) => new Date(b.completed_at).getTime() - new Date(a.completed_at).getTime());
  } catch {
    return [];
  }
}

function writeGuestWrongBank(records: GuestWrongBankRecord[]): void {
  try {
    localStorage.setItem(GUEST_WRONG_BANK_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

function readRawGuestWrongBank(): GuestWrongBankRecord[] {
  try {
    const raw = localStorage.getItem(GUEST_WRONG_BANK_KEY);
    if (raw === null) {
      // One-time lazy backfill from existing localStorage attempts so legacy guest mistakes persist
      const attempts = getGuestAttempts();
      if (attempts.length === 0) return [];
      const byQid = new Map<string, GuestWrongBankRecord>();
      // Iterate oldest -> newest so wrong_count & latest mastered status match history
      for (const att of [...attempts].reverse()) {
        for (const ans of att.answers || []) {
          if (!ans.question_id) continue;
          const prev = byQid.get(ans.question_id);
          if (!ans.is_correct) {
            byQid.set(ans.question_id, {
              question_id: ans.question_id,
              quiz_id: att.quiz_id,
              quiz_title: att.quiz_title || 'Bộ đề trắc nghiệm',
              course_id: att.course_id ?? null,
              course_code: att.course_code,
              course_name: att.course_name,
              wrong_count: prev ? prev.wrong_count + 1 : 1,
              is_mastered: false,
              last_wrong_at: att.completed_at,
              updated_at: att.completed_at,
            });
          } else if (prev && !prev.is_mastered) {
            byQid.set(ans.question_id, {
              ...prev,
              is_mastered: true,
              updated_at: att.completed_at,
            });
          }
        }
      }
      const seeded = Array.from(byQid.values());
      writeGuestWrongBank(seeded);
      return seeded;
    }

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is GuestWrongBankRecord => Boolean(item && item.question_id && item.quiz_id),
    );
  } catch {
    return [];
  }
}

export function syncGuestWrongBankBatch(params: {
  quizId: string;
  quizTitle: string;
  courseId?: string | null;
  courseCode?: string;
  courseName?: string;
  mode: WrongBankSyncMode;
  entries: Array<{
    questionId: string;
    isCorrect: boolean;
    isAnswered?: boolean;
  }>;
}): void {
  const { quizId, quizTitle, courseId, courseCode, courseName, mode, entries } = params;
  if (!quizId || entries.length === 0) return;

  const existing = readRawGuestWrongBank();
  const byQid = new Map(existing.map((item) => [item.question_id, item]));
  const nowIso = new Date().toISOString();

  for (const entry of entries) {
    if (!entry.questionId) continue;
    const action = resolveWrongBankTransition(mode, entry.isCorrect, entry.isAnswered ?? true);
    const prev = byQid.get(entry.questionId);
    if (action === 'wrong') {
      byQid.set(entry.questionId, {
        question_id: entry.questionId,
        quiz_id: quizId,
        quiz_title: quizTitle || prev?.quiz_title || 'Bộ đề trắc nghiệm',
        course_id: courseId ?? prev?.course_id ?? null,
        course_code: courseCode ?? prev?.course_code,
        course_name: courseName ?? prev?.course_name,
        wrong_count: prev ? prev.wrong_count + 1 : 1,
        is_mastered: false,
        last_wrong_at: nowIso,
        updated_at: nowIso,
      });
    } else if (action === 'master' && prev && !prev.is_mastered) {
      byQid.set(entry.questionId, {
        ...prev,
        is_mastered: true,
        updated_at: nowIso,
      });
    }
  }

  writeGuestWrongBank(Array.from(byQid.values()));
}

export function saveGuestAttempt(
  entry: Omit<GuestAttemptRecord, 'id' | 'completed_at'> & {
    id?: string;
    completed_at?: string;
  },
  options?: { syncMode?: WrongBankSyncMode },
): GuestAttemptRecord {
  const record: GuestAttemptRecord = {
    ...entry,
    id: entry.id || `guest-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    completed_at: entry.completed_at || new Date().toISOString(),
  };

  try {
    const existing = getGuestAttempts();
    const next = [record, ...existing.filter((item) => item.id !== record.id)].slice(
      0,
      MAX_GUEST_ATTEMPTS,
    );
    localStorage.setItem(GUEST_ATTEMPTS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private mode errors
  }

  if (Array.isArray(record.answers) && record.answers.length > 0) {
    syncGuestWrongBankBatch({
      quizId: record.quiz_id,
      quizTitle: record.quiz_title,
      courseId: record.course_id,
      courseCode: record.course_code,
      courseName: record.course_name,
      mode: options?.syncMode ?? record.mode,
      entries: record.answers.map((ans) => ({
        questionId: ans.question_id,
        isCorrect: ans.is_correct,
        isAnswered:
          typeof ans.is_answered === 'boolean'
            ? ans.is_answered
            : ans.selected_index !== null ||
              Boolean(ans.short_answer_text?.trim()) ||
              (Array.isArray(ans.tf_selected) && ans.tf_selected.some((v) => v !== null)),
      })),
    });
  }

  return record;
}

export function deleteGuestAttempt(id: string) {
  try {
    const existing = getGuestAttempts();
    const next = existing.filter((item) => item.id !== id);
    localStorage.setItem(GUEST_ATTEMPTS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function clearGuestAttempts(): void {
  try {
    localStorage.removeItem(GUEST_ATTEMPTS_KEY);
    localStorage.removeItem(GUEST_WRONG_BANK_KEY);
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function getGuestWrongQuestionIds(quizId?: string): Set<string> {
  const records = readRawGuestWrongBank();
  const wrongSet = new Set<string>();
  for (const item of records) {
    if (item.is_mastered) continue;
    if (quizId && item.quiz_id !== quizId) continue;
    wrongSet.add(item.question_id);
  }
  return wrongSet;
}

export function getGuestLatestWrongEntries(): Array<{
  question_id: string;
  quiz_id: string;
  quiz_title: string;
  course_id?: string | null;
  course_code?: string;
  course_name?: string;
  wrong_count?: number;
  last_wrong_at?: string;
}> {
  return readRawGuestWrongBank()
    .filter((item) => !item.is_mastered)
    .sort((a, b) => new Date(b.last_wrong_at).getTime() - new Date(a.last_wrong_at).getTime())
    .map((item) => ({
      question_id: item.question_id,
      quiz_id: item.quiz_id,
      quiz_title: item.quiz_title || 'Bộ đề trắc nghiệm',
      course_id: item.course_id ?? null,
      course_code: item.course_code,
      course_name: item.course_name,
      wrong_count: item.wrong_count,
      last_wrong_at: item.last_wrong_at,
    }));
}

/** Marks a guest wrong-bank question as mastered without deleting historical attempt_answers. */
export function markGuestQuestionMastered(questionId: string): void {
  if (!questionId) return;
  const records = readRawGuestWrongBank();
  const nowIso = new Date().toISOString();
  const updated = records.map((item) =>
    item.question_id === questionId ? { ...item, is_mastered: true, updated_at: nowIso } : item,
  );
  writeGuestWrongBank(updated);
}

export function guestRecordsToAttempts(records: GuestAttemptRecord[]): Attempt[] {
  return records.map((r) => ({
    id: r.id,
    quiz_id: r.quiz_id,
    user_id: 'guest',
    mode: r.mode,
    score: r.score,
    correct_count: r.correct_count,
    total_questions: r.total_questions,
    duration_seconds: r.duration_seconds,
    tab_switch_count: r.tab_switch_count,
    completed_at: r.completed_at,
    quiz: {
      id: r.quiz_id,
      course_id: r.course_id ?? null,
      title: r.quiz_title,
      description: '',
      author_id: null,
      visibility: 'public',
      share_code: '',
      time_limit_minutes: 0,
      shuffle_questions: true,
      shuffle_options: true,
      source_type: 'manual',
      is_official: false,
      created_at: r.completed_at,
      updated_at: r.completed_at,
      course: r.course_name
        ? {
            id: r.course_id || r.course_name,
            code: r.course_code || '',
            name: r.course_name,
            category: r.course_category || '',
            description: '',
            icon: '',
            color: '',
            is_official: false,
            created_by: null,
            created_at: r.completed_at,
          }
        : null,
    },
  }));
}

export interface GuestWrongItem {
  question: Question;
  quizTitle: string;
  quizId: string;
  courseId?: string | null;
  courseCode?: string;
  courseName?: string;
  wrongCount?: number;
  lastWrongAt?: string;
}

export async function loadGuestWrongItems(): Promise<GuestWrongItem[]> {
  const entries = getGuestLatestWrongEntries();
  if (entries.length === 0) return [];

  const qIds = entries.map((e) => e.question_id);
  const { data } = await supabase.from('questions').select('*').in('id', qIds);
  if (!data) return [];

  const byId = new Map((data as Question[]).map((q) => [q.id, q]));
  return entries.reduce<GuestWrongItem[]>((acc, e) => {
    const q = byId.get(e.question_id);
    if (!q) return acc;
    acc.push({
      question: q,
      quizTitle: e.quiz_title,
      quizId: e.quiz_id,
      courseId: e.course_id,
      courseCode: e.course_code,
      courseName: e.course_name,
      wrongCount: e.wrong_count,
      lastWrongAt: e.last_wrong_at,
    });
    return acc;
  }, []);
}

let activeSyncPromise: Promise<number> | null = null;

/**
 * Uploads any locally-stored guest attempts, answers & wrong_bank items into Supabase
 * when a user logs in, then clears local guest caches.
 */
export async function syncGuestAttemptsToSupabase(userId: string): Promise<number> {
  if (!userId) return 0;
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    const records = getGuestAttempts();
    const guestWrongRows = readRawGuestWrongBank();
    if (records.length === 0 && guestWrongRows.length === 0) return 0;

    let syncedCount = 0;
    const ordered = [...records].reverse();
    const useCfPrimary = isCfPrimaryActive();

    for (const rec of ordered) {
      try {
        if (useCfPrimary) {
          await cfAttempts.saveWithAnswers({
            quiz_id: rec.quiz_id,
            mode: rec.mode,
            score: rec.score,
            correct_count: rec.correct_count,
            total_questions: rec.total_questions,
            duration_seconds: rec.duration_seconds,
            tab_switch_count: rec.tab_switch_count,
            completed_at: rec.completed_at,
            answers: Array.isArray(rec.answers)
              ? rec.answers.map((ans) => ({
                  question_id: ans.question_id,
                  selected_index: ans.selected_index,
                  selected_indices: null,
                  tf_selected: ans.tf_selected ?? null,
                  short_answer_text: ans.short_answer_text ?? null,
                  match_answers: null,
                  earned_ratio:
                    typeof ans.earned_ratio === 'number'
                      ? ans.earned_ratio
                      : ans.is_correct
                        ? 1
                        : 0,
                  is_correct: ans.is_correct,
                }))
              : [],
          });
          syncedCount += 1;
          continue;
        }

        const { data: attemptRow, error: aErr } = await supabase
          .from('attempts')
          .insert({
            quiz_id: rec.quiz_id,
            user_id: userId,
            mode: rec.mode,
            score: rec.score,
            correct_count: rec.correct_count,
            total_questions: rec.total_questions,
            duration_seconds: rec.duration_seconds,
            tab_switch_count: rec.tab_switch_count,
            completed_at: rec.completed_at,
          })
          .select('id')
          .single();

        if (aErr || !attemptRow) {
          continue;
        }

        if (Array.isArray(rec.answers) && rec.answers.length > 0) {
          await supabase.from('attempt_answers').insert(
            rec.answers.map((ans) => ({
              attempt_id: attemptRow.id,
              question_id: ans.question_id,
              selected_index: ans.selected_index,
              tf_selected: ans.tf_selected ?? null,
              short_answer_text: ans.short_answer_text ?? null,
              earned_ratio:
                typeof ans.earned_ratio === 'number'
                  ? ans.earned_ratio
                  : ans.is_correct
                    ? 1
                    : 0,
              is_correct: ans.is_correct,
            })),
          );
        }

        syncedCount += 1;
      } catch {
        // Ignore stale quizzes/questions that may no longer exist in Supabase
      }
    }

    if (guestWrongRows.length > 0) {
      try {
        const qIds = guestWrongRows.map((item) => item.question_id);
        const validQRes = useCfPrimary
          ? await queryPublicWithFallback((client) =>
              client.from('questions').select('id, quiz_id').in('id', qIds),
            )
          : await supabase.from('questions').select('id, quiz_id').in('id', qIds);
        const validQuestions = validQRes.data as Array<{ id: string; quiz_id: string }> | null;
        const validByQid = new Map(
          (validQuestions || []).map((q) => [q.id, q.quiz_id]),
        );

        if (useCfPrimary) {
          const cfEntries = guestWrongRows
            .filter((item) => validByQid.has(item.question_id))
            .map((item) => ({
              questionId: item.question_id,
              quizId: validByQid.get(item.question_id)!,
              isCorrect: Boolean(item.is_mastered),
              isAnswered: true,
            }));
          if (cfEntries.length > 0) {
            await cfWrongBank.syncBatch(cfEntries, 'study');
            syncedCount = Math.max(syncedCount, 1);
          }
        } else {
          const wrongUpserts = guestWrongRows
            .filter((item) => validByQid.has(item.question_id))
            .map((item) => ({
              user_id: userId,
              question_id: item.question_id,
              quiz_id: validByQid.get(item.question_id)!,
              wrong_count: Math.max(1, item.wrong_count || 1),
              is_mastered: Boolean(item.is_mastered),
              last_wrong_at: item.last_wrong_at || new Date().toISOString(),
              last_practiced_at: item.updated_at || item.last_wrong_at || new Date().toISOString(),
              updated_at: new Date().toISOString(),
            }));

          if (wrongUpserts.length > 0) {
            await supabase
              .from('wrong_bank')
              .upsert(wrongUpserts, { onConflict: 'user_id,question_id' });
            syncedCount = Math.max(syncedCount, 1);
          }
        }
      } catch {
        // Ignore stale questions that may have been removed
      }
    }

    clearGuestAttempts();

    if (syncedCount > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new Event(GUEST_SYNCED_EVENT));
    }

    return syncedCount;
  })();

  try {
    return await activeSyncPromise;
  } finally {
    activeSyncPromise = null;
  }
}
