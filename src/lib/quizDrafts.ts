import type { QuizDraft } from '../components/quiz/quizUtils';
import type { QuizMode } from '../types/database';
import { queryPublicWithFallback, supabase } from './supabase';
import { cfAttempts, cfDrafts, isCfPrimaryActive } from './cfDataApi';

export const QUIZ_DRAFT_PREFIX = 'hnue-quiz-draft-';

export interface QuizDraftSummary {
  quizId: string;
  title: string;
  courseName: string;
  courseCode: string;
  mode: QuizMode;
  answeredCount: number;
  totalQuestions: number;
  updatedAt: string;
  source: 'cloud' | 'local';
}

export function getQuizDraftKey(quizId: string): string {
  return `${QUIZ_DRAFT_PREFIX}${quizId}`;
}

export function countDraftAnswered(draft: QuizDraft): number {
  const mcqCount = draft.answers ? Object.keys(draft.answers).length : 0;
  const tfCount = draft.tfAnswers
    ? Object.values(draft.tfAnswers).filter(
        (arr) => Array.isArray(arr) && arr.some((v) => v === true || v === false),
      ).length
    : 0;
  const shortCount = draft.shortAnswers
    ? Object.values(draft.shortAnswers).filter(
        (v) => typeof v === 'string' && v.trim().length > 0,
      ).length
    : 0;
  const multiCount = draft.multiSelectAnswers
    ? Object.values(draft.multiSelectAnswers).filter(
        (arr) => Array.isArray(arr) && arr.length > 0,
      ).length
    : 0;
  const dropdownCount = draft.dropdownMatchAnswers
    ? Object.values(draft.dropdownMatchAnswers).filter(
        (map) =>
          map &&
          typeof map === 'object' &&
          Object.values(map).some((val) => typeof val === 'string' && val.trim().length > 0),
      ).length
    : 0;
  return mcqCount + tfCount + shortCount + multiCount + dropdownCount;
}

export function loadLocalQuizDraft(quizId: string): QuizDraft | null {
  try {
    const raw = localStorage.getItem(getQuizDraftKey(quizId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as QuizDraft;
    if (!parsed || parsed.quizId !== quizId || !Array.isArray(parsed.questionOrders)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveLocalQuizDraft(draft: QuizDraft): void {
  if (countDraftAnswered(draft) <= 0) return;
  try {
    localStorage.setItem(getQuizDraftKey(draft.quizId), JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

export function clearLocalQuizDraft(quizId: string): void {
  try {
    localStorage.removeItem(getQuizDraftKey(quizId));
  } catch {
    // ignore storage errors
  }
}

export function listLocalQuizDrafts(): QuizDraft[] {
  const items: QuizDraft[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(QUIZ_DRAFT_PREFIX)) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as QuizDraft;
      if (!parsed || !parsed.quizId || !Array.isArray(parsed.questionOrders)) continue;
      if (parsed.questionOrders.length === 0 || countDraftAnswered(parsed) <= 0) continue;
      items.push(parsed);
    }
  } catch {
    // ignore
  }
  return items.sort(
    (a, b) => new Date(b.savedAt || 0).getTime() - new Date(a.savedAt || 0).getTime(),
  );
}

export async function fetchCloudQuizDraft(
  userId: string,
  quizId: string,
): Promise<QuizDraft | null> {
  try {
    if (isCfPrimaryActive()) {
      const cfRow = await cfDrafts.get(quizId);
      if (!cfRow || !cfRow.draft_payload) return null;
      const payload = cfRow.draft_payload as unknown as QuizDraft;
      if (!payload.quizId || !Array.isArray(payload.questionOrders)) return null;
      return {
        ...payload,
        savedAt: payload.savedAt || cfRow.updated_at || new Date().toISOString(),
      };
    }

    const { data, error } = await supabase
      .from('quiz_drafts')
      .select('draft_payload, updated_at')
      .eq('user_id', userId)
      .eq('quiz_id', quizId)
      .maybeSingle();

    if (error || !data || !data.draft_payload) return null;
    const payload = data.draft_payload as QuizDraft;
    if (!payload.quizId || !Array.isArray(payload.questionOrders)) return null;
    return {
      ...payload,
      savedAt: payload.savedAt || data.updated_at || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

const CLOUD_DRAFT_THROTTLE_MS = 180_000;
const CLOUD_DRAFT_D1_THROTTLE_MS = 300_000;
const CLOUD_DRAFT_MIN_STEP_MS = 300_000;
const lastCloudSyncByQuiz = new Map<string, { syncedAt: number; answeredCount: number }>();

export async function upsertCloudQuizDraft(
  userId: string,
  draft: QuizDraft,
  options?: { force?: boolean },
): Promise<void> {
  const answeredCount = countDraftAnswered(draft);
  if (answeredCount <= 0 || !userId || !draft.quizId) return;
  const now = Date.now();
  const prev = lastCloudSyncByQuiz.get(draft.quizId);
  const useCfPrimary = isCfPrimaryActive();
  const minThrottleMs = useCfPrimary ? CLOUD_DRAFT_D1_THROTTLE_MS : CLOUD_DRAFT_THROTTLE_MS;
  if (!options?.force && prev) {
    const elapsed = now - prev.syncedAt;
    const delta = Math.abs(answeredCount - prev.answeredCount);
    if (elapsed < minThrottleMs) return;
    if (!useCfPrimary && delta < 5 && elapsed < CLOUD_DRAFT_MIN_STEP_MS) return;
  }
  // Deduplicate immediate back-to-back forced flushes (e.g. handlePauseAndExit + unmount cleanup)
  if (options?.force && prev && now - prev.syncedAt < 2000 && prev.answeredCount === answeredCount) {
    return;
  }
  lastCloudSyncByQuiz.set(draft.quizId, { syncedAt: now, answeredCount });
  try {
    if (useCfPrimary) {
      await cfDrafts.upsert({
        quiz_id: draft.quizId,
        mode: draft.mode,
        draft_payload: draft,
        answered_count: answeredCount,
        total_questions: draft.questionOrders.length,
        updated_at: draft.savedAt || new Date().toISOString(),
      });
      return;
    }

    const { error } = await supabase.from('quiz_drafts').upsert(
      {
        user_id: userId,
        quiz_id: draft.quizId,
        mode: draft.mode,
        draft_payload: draft,
        answered_count: answeredCount,
        total_questions: draft.questionOrders.length,
        updated_at: draft.savedAt || new Date().toISOString(),
      },
      { onConflict: 'user_id,quiz_id' },
    );
    if (error?.code === '23503') {
      const fkHint = `${error.message ?? ''} ${error.details ?? ''}`;
      if (!fkHint.trim() || fkHint.includes('quiz_id')) {
        // Stale draft referencing a deleted quiz or an ID from an old database
        clearLocalQuizDraft(draft.quizId);
      }
    }
  } catch {
    // ignore transient network errors
  }
}

export async function deleteCloudQuizDraft(
  userId: string,
  quizId: string,
): Promise<void> {
  try {
    if (isCfPrimaryActive()) {
      await cfDrafts.remove(quizId);
      return;
    }

    await supabase
      .from('quiz_drafts')
      .delete()
      .eq('user_id', userId)
      .eq('quiz_id', quizId);
  } catch {
    // ignore transient network errors
  }
}

async function fetchLatestSubmittedAtByQuiz(
  userId: string,
  quizIds: string[],
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (!userId || quizIds.length === 0) return result;
  try {
    if (isCfPrimaryActive()) {
      const targetSet = new Set(quizIds);
      const rows = await cfAttempts.list({ limit: 200, excludeMode: 'mistakes' });
      for (const row of rows) {
        if (!row.quiz_id || !row.completed_at || !targetSet.has(row.quiz_id)) continue;
        const ts = new Date(row.completed_at).getTime();
        if (!Number.isFinite(ts)) continue;
        const prev = result.get(row.quiz_id) ?? -1;
        if (ts > prev) result.set(row.quiz_id, ts);
      }
      return result;
    }

    const { data, error } = await supabase
      .from('attempts')
      .select('quiz_id, completed_at')
      .eq('user_id', userId)
      .in('quiz_id', quizIds)
      .neq('mode', 'mistakes')
      .order('completed_at', { ascending: false });

    if (!error && Array.isArray(data)) {
      for (const row of data as Array<{ quiz_id?: string; completed_at?: string }>) {
        if (!row.quiz_id || !row.completed_at) continue;
        const ts = new Date(row.completed_at).getTime();
        if (!Number.isFinite(ts)) continue;
        const prev = result.get(row.quiz_id) ?? -1;
        if (ts > prev) {
          result.set(row.quiz_id, ts);
        }
      }
    }
  } catch {
    // ignore transient network errors
  }
  return result;
}

export async function resolveLatestQuizDraft(
  quizId: string,
  userId?: string,
): Promise<QuizDraft | null> {
  const local = loadLocalQuizDraft(quizId);
  if (!userId) return local;

  const cloud = await fetchCloudQuizDraft(userId, quizId);
  if (!cloud && !local) return null;
  if (!cloud) {
    const localTs = new Date(local!.savedAt || 0).getTime();
    const submittedByQuiz = await fetchLatestSubmittedAtByQuiz(userId, [quizId]);
    const latestSubmittedTs = submittedByQuiz.get(quizId) ?? -1;
    if (latestSubmittedTs > localTs) {
      clearLocalQuizDraft(quizId);
      return null;
    }
    return local;
  }
  if (!local) {
    saveLocalQuizDraft(cloud);
    return cloud;
  }

  const localTs = new Date(local.savedAt || 0).getTime();
  const cloudTs = new Date(cloud.savedAt || 0).getTime();
  if (cloudTs > localTs) {
    saveLocalQuizDraft(cloud);
    return cloud;
  }
  return local;
}

export async function clearAllQuizDraft(
  quizId: string,
  userId?: string,
): Promise<void> {
  clearLocalQuizDraft(quizId);
  if (userId) {
    await deleteCloudQuizDraft(userId, quizId);
  }
}

export async function fetchUserQuizDraftSummaries(
  userId?: string,
): Promise<QuizDraftSummary[]> {
  const localDrafts = listLocalQuizDrafts();
  const byQuizId = new Map<string, QuizDraftSummary>();

  if (userId) {
    try {
      if (isCfPrimaryActive()) {
        const cfRows = await cfDrafts.list(50);
        for (const row of cfRows) {
          byQuizId.set(row.quiz_id, {
            quizId: row.quiz_id,
            title: row.quiz?.title || 'Đề thi đang làm dở',
            courseName: row.quiz?.course?.name || '',
            courseCode: row.quiz?.course?.code || '',
            mode: (row.mode as QuizMode) || 'study',
            answeredCount: row.answered_count ?? 0,
            totalQuestions: row.total_questions ?? 0,
            updatedAt: row.updated_at,
            source: 'cloud',
          });
        }
      } else {
        const { data, error } = await supabase
          .from('quiz_drafts')
          .select(
            'quiz_id, mode, answered_count, total_questions, updated_at, quiz:quizzes(id, title, course:courses(name, code))',
          )
          .eq('user_id', userId)
          .order('updated_at', { ascending: false });

        if (!error && Array.isArray(data)) {
          for (const row of data as unknown as Array<{
            quiz_id: string;
            mode: QuizMode;
            answered_count: number;
            total_questions: number;
            updated_at: string;
            quiz?: {
              id: string;
              title: string;
              course?: { name?: string; code?: string } | null;
            } | null;
          }>) {
            byQuizId.set(row.quiz_id, {
              quizId: row.quiz_id,
              title: row.quiz?.title || 'Đề thi đang làm dở',
              courseName: row.quiz?.course?.name || '',
              courseCode: row.quiz?.course?.code || '',
              mode: row.mode || 'study',
              answeredCount: row.answered_count ?? 0,
              totalQuestions: row.total_questions ?? 0,
              updatedAt: row.updated_at,
              source: 'cloud',
            });
          }
        }
      }
    } catch {
      // fallback to local drafts
    }
  }

  // Check if any local draft's quiz was already submitted on another device more recently
  const latestSubmittedByQuiz =
    userId && localDrafts.length > 0
      ? await fetchLatestSubmittedAtByQuiz(
          userId,
          Array.from(new Set(localDrafts.map((d) => d.quizId))),
        )
      : new Map<string, number>();

  // Merge local drafts if newer or missing from cloud, and auto-migrate to Cloud
  const missingMetaIds: string[] = [];
  const draftsToSync: QuizDraft[] = [];
  for (const local of localDrafts) {
    const localTs = new Date(local.savedAt || 0).getTime();
    const submittedTs = latestSubmittedByQuiz.get(local.quizId) ?? -1;
    if (userId && submittedTs > localTs) {
      clearLocalQuizDraft(local.quizId);
      continue;
    }
    const answered = countDraftAnswered(local);
    if (answered <= 0) continue;
    const existing = byQuizId.get(local.quizId);
    const existingTs = existing ? new Date(existing.updatedAt || 0).getTime() : -1;
    if (!existing || localTs > existingTs) {
      if (!existing) missingMetaIds.push(local.quizId);
      if (userId) {
        draftsToSync.push(local);
      }
      byQuizId.set(local.quizId, {
        quizId: local.quizId,
        title: existing?.title || 'Đề thi đang làm dở',
        courseName: existing?.courseName || '',
        courseCode: existing?.courseCode || '',
        mode: local.mode || 'study',
        answeredCount: answered,
        totalQuestions: local.questionOrders.length,
        updatedAt: local.savedAt || new Date().toISOString(),
        source: userId ? 'cloud' : existing ? 'cloud' : 'local',
      });
    }
  }

  const missingMetaSet = new Set(missingMetaIds);
  const verifiedExistingIds = new Set<string>();
  let metaLookupSucceeded = missingMetaIds.length === 0;

  if (missingMetaIds.length > 0) {
    try {
      const metaRes = isCfPrimaryActive()
        ? await queryPublicWithFallback((client) =>
            client
              .from('quizzes')
              .select('id, title, course:courses(name, code)')
              .in('id', missingMetaIds),
          )
        : await supabase
            .from('quizzes')
            .select('id, title, course:courses(name, code)')
            .in('id', missingMetaIds);
      const { data, error } = metaRes;
      if (!error && Array.isArray(data)) {
        metaLookupSucceeded = true;
        for (const q of data as Array<{
          id: string;
          title: string;
          course?: { name?: string; code?: string } | null;
        }>) {
          verifiedExistingIds.add(q.id);
          const item = byQuizId.get(q.id);
          if (item) {
            item.title = q.title;
            item.courseName = q.course?.name || '';
            item.courseCode = q.course?.code || '';
          }
        }
        // Purge orphan local drafts (deleted quizzes or IDs from previous Supabase project)
        for (const missingId of missingMetaIds) {
          if (!verifiedExistingIds.has(missingId)) {
            clearLocalQuizDraft(missingId);
            byQuizId.delete(missingId);
          }
        }
      }
    } catch {
      // ignore transient metadata lookup failure
    }
  }

  if (userId && draftsToSync.length > 0) {
    const validDraftsToSync = draftsToSync.filter((d) => {
      if (!byQuizId.has(d.quizId)) return false;
      if (!missingMetaSet.has(d.quizId)) return true;
      return metaLookupSucceeded && verifiedExistingIds.has(d.quizId);
    });
    if (validDraftsToSync.length > 0) {
      await Promise.allSettled(validDraftsToSync.map((d) => upsertCloudQuizDraft(userId, d)));
    }
  }

  return Array.from(byQuizId.values())
    .filter((d) => d.answeredCount > 0)
    .sort(
      (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime(),
    );
}
