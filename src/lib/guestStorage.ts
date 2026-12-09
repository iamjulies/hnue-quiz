import { supabase } from './supabase';
import type { Attempt, Question, QuizMode } from '../types/database';

export const GUEST_ATTEMPTS_KEY = 'hnue-guest-attempts';
export const GUEST_SYNCED_EVENT = 'hnue-guest-synced';
const MAX_GUEST_ATTEMPTS = 50;

export interface GuestAnswerEntry {
  question_id: string;
  selected_index: number | null;
  tf_selected?: (boolean | null)[] | null;
  short_answer_text?: string | null;
  earned_ratio?: number;
  is_correct: boolean;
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

export function saveGuestAttempt(
  entry: Omit<GuestAttemptRecord, 'id' | 'completed_at'> & {
    id?: string;
    completed_at?: string;
  },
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
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function getGuestWrongQuestionIds(quizId?: string): Set<string> {
  const attempts = getGuestAttempts();
  const latestStatus = new Map<string, boolean>();

  // Attempts are sorted newest -> oldest, so first occurrence per question_id is latest status
  for (const att of attempts) {
    if (quizId && att.quiz_id !== quizId) continue;
    for (const ans of att.answers || []) {
      if (!latestStatus.has(ans.question_id)) {
        latestStatus.set(ans.question_id, ans.is_correct);
      }
    }
  }

  const wrongSet = new Set<string>();
  latestStatus.forEach((isCorrect, qId) => {
    if (!isCorrect) wrongSet.add(qId);
  });
  return wrongSet;
}

export function getGuestLatestWrongEntries(): Array<{
  question_id: string;
  quiz_id: string;
  quiz_title: string;
  course_id?: string | null;
  course_code?: string;
  course_name?: string;
}> {
  const attempts = getGuestAttempts();
  const latestByQuestion = new Map<
    string,
    {
      is_correct: boolean;
      quiz_id: string;
      quiz_title: string;
      course_id?: string | null;
      course_code?: string;
      course_name?: string;
    }
  >();

  for (const att of attempts) {
    for (const ans of att.answers || []) {
      if (!latestByQuestion.has(ans.question_id)) {
        latestByQuestion.set(ans.question_id, {
          is_correct: ans.is_correct,
          quiz_id: att.quiz_id,
          quiz_title: att.quiz_title || 'Bộ đề trắc nghiệm',
          course_id: att.course_id ?? null,
          course_code: att.course_code,
          course_name: att.course_name,
        });
      }
    }
  }

  const list: Array<{
    question_id: string;
    quiz_id: string;
    quiz_title: string;
    course_id?: string | null;
    course_code?: string;
    course_name?: string;
  }> = [];
  latestByQuestion.forEach((val, question_id) => {
    if (!val.is_correct) {
      list.push({
        question_id,
        quiz_id: val.quiz_id,
        quiz_title: val.quiz_title,
        course_id: val.course_id,
        course_code: val.course_code,
        course_name: val.course_name,
      });
    }
  });
  return list;
}

/** Removes wrong answer entries for a question from guest localStorage once mastered in practice. */
export function markGuestQuestionMastered(questionId: string): void {
  try {
    const existing = getGuestAttempts();
    const updated = existing.map((att) => ({
      ...att,
      answers: (att.answers || []).filter(
        (ans) => !(ans.question_id === questionId && !ans.is_correct),
      ),
    }));
    localStorage.setItem(GUEST_ATTEMPTS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota or private mode errors
  }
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
    });
    return acc;
  }, []);
}

let activeSyncPromise: Promise<number> | null = null;

/**
 * Uploads any locally-stored guest attempts & answers into Supabase when a user logs in,
 * then clears `hnue-guest-attempts`. Uses an in-flight lock to avoid duplicate inserts.
 */
export async function syncGuestAttemptsToSupabase(userId: string): Promise<number> {
  if (!userId) return 0;
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    const records = getGuestAttempts();
    if (records.length === 0) return 0;

    let syncedCount = 0;
    // Sync oldest -> newest so chronological order and latest answer status match
    const ordered = [...records].reverse();

    for (const rec of ordered) {
      try {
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
