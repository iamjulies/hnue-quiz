import { PUBLIC_CACHE_URL, SUPABASE_URL, supabase } from './supabase';
import type {
  Attempt,
  AttemptAnswer,
  NotificationItem,
  Profile,
  QuizMode,
} from '../types/database';
import type { WrongBankSyncEntry, WrongBankSyncMode } from './wrongBank';

export type CfMigrationPhase = 'off' | 'shadow' | 'd1_primary';

const RAW_PHASE = String(import.meta.env.VITE_CF_MIGRATION_PHASE || 'off')
  .trim()
  .toLowerCase();

/**
 * Feature flag controlling Cloudflare D1 user-data migration rollout:
 * - `'off'` (default): live app continues reading/writing directly with Supabase.
 * - `'shadow'`: callers may mirror writes or verify reads against Worker `/api/cf/*` in background.
 * - `'d1_primary'`: Worker `/api/cf/*` becomes primary store for migrated user modules.
 */
export const CF_MIGRATION_PHASE: CfMigrationPhase =
  RAW_PHASE === 'shadow' || RAW_PHASE === 'd1_primary' ? RAW_PHASE : 'off';

export function isCfUserApiConfigured(): boolean {
  return Boolean(PUBLIC_CACHE_URL && PUBLIC_CACHE_URL !== SUPABASE_URL);
}

export function isCfUserApiActive(): boolean {
  return CF_MIGRATION_PHASE !== 'off' && isCfUserApiConfigured();
}

export function isCfPrimaryActive(): boolean {
  return CF_MIGRATION_PHASE === 'd1_primary' && isCfUserApiConfigured();
}

async function getSupabaseAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

async function cfRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  if (!isCfUserApiConfigured()) {
    throw new Error('Cloudflare Worker URL (VITE_SUPABASE_PUBLIC_CACHE_URL) is not configured.');
  }
  const token = await getSupabaseAccessToken();
  if (!token) {
    throw new Error('Missing authenticated Supabase session token for /api/cf/* request.');
  }

  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${PUBLIC_CACHE_URL}${cleanPath}`, {
    ...init,
    headers,
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const msg =
      payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : `CF Worker HTTP ${res.status}`;
    throw new Error(msg);
  }
  return payload as T;
}

export const cfAdmin = {
  async getActiveDrafts(): Promise<{
    count: number;
    drafts: Array<{ user_id: string; updated_at: string }>;
  }> {
    return await cfRequest('/api/cf/admin/active-drafts', { method: 'GET' });
  },
};

export interface CfQuizDraftRecord {
  user_id: string;
  quiz_id: string;
  mode: string;
  draft_payload: Record<string, unknown>;
  answered_count: number;
  total_questions: number;
  updated_at: string;
  quiz?: {
    id: string;
    title: string;
    course?: { name?: string; code?: string } | null;
  } | null;
}

export const cfDrafts = {
  async get(quizId: string): Promise<CfQuizDraftRecord | null> {
    const data = await cfRequest<{ draft: CfQuizDraftRecord | null }>(
      `/api/cf/drafts?quiz_id=${encodeURIComponent(quizId)}`,
      { method: 'GET' },
    );
    return data.draft ?? null;
  },

  async list(limit = 20): Promise<CfQuizDraftRecord[]> {
    const data = await cfRequest<{ drafts: CfQuizDraftRecord[] }>(
      `/api/cf/drafts?limit=${encodeURIComponent(String(limit))}`,
      { method: 'GET' },
    );
    return Array.isArray(data.drafts) ? data.drafts : [];
  },

  async upsert(payload: {
    quiz_id: string;
    mode: QuizMode | string;
    draft_payload: unknown;
    answered_count: number;
    total_questions: number;
    updated_at?: string;
  }): Promise<CfQuizDraftRecord> {
    const data = await cfRequest<{ ok: boolean; draft: CfQuizDraftRecord }>('/api/cf/drafts', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return data.draft;
  },

  async remove(quizId: string): Promise<void> {
    await cfRequest(`/api/cf/drafts?quiz_id=${encodeURIComponent(quizId)}`, {
      method: 'DELETE',
    });
  },
};

export interface CfWrongBankRecord {
  id: string;
  user_id: string;
  question_id: string;
  quiz_id: string;
  wrong_count: number;
  is_mastered: boolean;
  last_wrong_at: string;
  last_practiced_at: string | null;
  updated_at: string;
}

export const cfWrongBank = {
  async list(params?: {
    quizId?: string;
    includeMastered?: boolean;
    limit?: number;
    offset?: number;
  }): Promise<CfWrongBankRecord[]> {
    const qs = new URLSearchParams();
    if (params?.quizId) qs.set('quiz_id', params.quizId);
    if (params?.includeMastered) qs.set('include_mastered', '1');
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.offset) qs.set('offset', String(params.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const data = await cfRequest<{ items: CfWrongBankRecord[] }>(`/api/cf/wrong-bank${suffix}`, {
      method: 'GET',
    });
    return Array.isArray(data.items) ? data.items : [];
  },

  async syncBatch(
    entries: WrongBankSyncEntry[],
    mode: WrongBankSyncMode,
  ): Promise<{ wrongAddedCount: number; masteredCount: number }> {
    return await cfRequest<{ ok: boolean; wrongAddedCount: number; masteredCount: number }>(
      '/api/cf/wrong-bank',
      {
        method: 'POST',
        body: JSON.stringify({ entries, mode }),
      },
    );
  },

  async markMastered(questionId: string): Promise<void> {
    await cfRequest('/api/cf/wrong-bank', {
      method: 'POST',
      body: JSON.stringify({ action: 'master', question_id: questionId }),
    });
  },

  async removeByQuestion(questionId: string): Promise<void> {
    await cfRequest(`/api/cf/wrong-bank?question_id=${encodeURIComponent(questionId)}`, {
      method: 'DELETE',
    });
  },

  async removeByQuiz(quizId: string): Promise<void> {
    await cfRequest(`/api/cf/wrong-bank?quiz_id=${encodeURIComponent(quizId)}`, {
      method: 'DELETE',
    });
  },

  async clearAll(): Promise<void> {
    await cfRequest('/api/cf/wrong-bank?all=1', {
      method: 'DELETE',
    });
  },
};

export const cfNotifications = {
  async list(params?: {
    limit?: number;
    offset?: number;
    unreadOnly?: boolean;
  }): Promise<{ items: NotificationItem[]; unreadCount: number }> {
    const qs = new URLSearchParams();
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.offset) qs.set('offset', String(params.offset));
    if (params?.unreadOnly) qs.set('unread_only', '1');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return await cfRequest<{ items: NotificationItem[]; unreadCount: number }>(
      `/api/cf/notifications${suffix}`,
      { method: 'GET' },
    );
  },

  async markRead(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await cfRequest('/api/cf/notifications', {
      method: 'PATCH',
      body: JSON.stringify({ ids, is_read: true }),
    });
  },

  async markAllRead(): Promise<void> {
    await cfRequest('/api/cf/notifications', {
      method: 'PATCH',
      body: JSON.stringify({ mark_all: true, is_read: true }),
    });
  },

  async remove(notificationId: string): Promise<void> {
    await cfRequest(`/api/cf/notifications?id=${encodeURIComponent(notificationId)}`, {
      method: 'DELETE',
    });
  },
};

export interface CfQuizBookmarkRow {
  user_id: string;
  quiz_id: string;
  created_at: string;
}

export interface CfQuestionBookmarkRow {
  id: string;
  user_id: string;
  question_id: string;
  quiz_id: string;
  created_at: string;
}

export const cfBookmarks = {
  async listAll(): Promise<{
    quizBookmarks: CfQuizBookmarkRow[];
    questionBookmarks: CfQuestionBookmarkRow[];
  }> {
    return await cfRequest('/api/cf/bookmarks?type=all', { method: 'GET' });
  },

  async listQuizzes(): Promise<CfQuizBookmarkRow[]> {
    const data = await cfRequest<{ quizBookmarks: CfQuizBookmarkRow[] }>(
      '/api/cf/bookmarks?type=quiz',
      { method: 'GET' },
    );
    return Array.isArray(data.quizBookmarks) ? data.quizBookmarks : [];
  },

  async listQuestions(quizId?: string): Promise<CfQuestionBookmarkRow[]> {
    const q = quizId ? `&quiz_id=${encodeURIComponent(quizId)}` : '';
    const data = await cfRequest<{ questionBookmarks: CfQuestionBookmarkRow[] }>(
      `/api/cf/bookmarks?type=question${q}`,
      { method: 'GET' },
    );
    return Array.isArray(data.questionBookmarks) ? data.questionBookmarks : [];
  },

  async addQuiz(quizId: string): Promise<void> {
    await cfRequest('/api/cf/bookmarks', {
      method: 'POST',
      body: JSON.stringify({ type: 'quiz', quiz_id: quizId }),
    });
  },

  async removeQuiz(quizId: string): Promise<void> {
    await cfRequest(`/api/cf/bookmarks?type=quiz&quiz_id=${encodeURIComponent(quizId)}`, {
      method: 'DELETE',
    });
  },

  async addQuestion(questionId: string, quizId: string): Promise<void> {
    await cfRequest('/api/cf/bookmarks', {
      method: 'POST',
      body: JSON.stringify({ type: 'question', question_id: questionId, quiz_id: quizId }),
    });
  },

  async removeQuestion(questionId: string): Promise<void> {
    await cfRequest(
      `/api/cf/bookmarks?type=question&question_id=${encodeURIComponent(questionId)}`,
      { method: 'DELETE' },
    );
  },
};

export const cfProfile = {
  async get(userId?: string): Promise<Profile | null> {
    const q = userId ? `?id=${encodeURIComponent(userId)}` : '';
    const data = await cfRequest<{ profile: Profile | null }>(`/api/cf/profile${q}`, {
      method: 'GET',
    });
    return data.profile ?? null;
  },

  async update(patch: Partial<Omit<Profile, 'id' | 'created_at'>>): Promise<Profile> {
    const data = await cfRequest<{ ok: boolean; profile: Profile }>('/api/cf/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return data.profile;
  },
};

export type CfAttemptAnswerInput = Omit<AttemptAnswer, 'id' | 'attempt_id' | 'created_at'> & {
  id?: string;
  created_at?: string;
};

export interface CfSaveAttemptPayload {
  id?: string;
  quiz_id: string;
  mode: QuizMode;
  score: number;
  correct_count: number;
  total_questions: number;
  duration_seconds: number;
  tab_switch_count?: number;
  omr_image_path?: string | null;
  completed_at?: string;
  answers?: CfAttemptAnswerInput[];
}

export interface CfUpdateAttemptPayload {
  score?: number;
  correct_count?: number;
  total_questions?: number;
  completed_at?: string;
  omr_image_path?: string | null;
  answers?: CfAttemptAnswerInput[];
}

export const cfAttempts = {
  async list(params?: {
    quizId?: string;
    limit?: number;
    offset?: number;
    includeAnswers?: boolean;
    excludeMode?: string;
    modes?: QuizMode[];
    hasOmrImage?: boolean;
  }): Promise<Array<Attempt & { answers?: AttemptAnswer[] }>> {
    const qs = new URLSearchParams();
    if (params?.quizId) qs.set('quiz_id', params.quizId);
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.offset) qs.set('offset', String(params.offset));
    if (params?.includeAnswers) qs.set('include_answers', '1');
    if (params?.excludeMode) qs.set('exclude_mode', params.excludeMode);
    if (params?.modes && params.modes.length > 0) qs.set('modes', params.modes.join(','));
    if (params?.hasOmrImage) qs.set('has_omr_image', '1');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const data = await cfRequest<{ attempts: Array<Attempt & { answers?: AttemptAnswer[] }> }>(
      `/api/cf/attempts${suffix}`,
      { method: 'GET' },
    );
    return Array.isArray(data.attempts) ? data.attempts : [];
  },

  async getWithAnswers(
    attemptId: string,
  ): Promise<{ attempt: Attempt; answers: AttemptAnswer[] }> {
    return await cfRequest<{ attempt: Attempt; answers: AttemptAnswer[] }>(
      `/api/cf/attempts?attempt_id=${encodeURIComponent(attemptId)}`,
      { method: 'GET' },
    );
  },

  async saveWithAnswers(
    payload: CfSaveAttemptPayload,
  ): Promise<{ ok: boolean; id: string; answersSaved: number }> {
    return await cfRequest<{ ok: boolean; id: string; answersSaved: number }>(
      '/api/cf/attempts',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  async update(attemptId: string, payload: CfUpdateAttemptPayload): Promise<{ ok: boolean; id: string }> {
    return await cfRequest<{ ok: boolean; id: string }>('/api/cf/attempts', {
      method: 'PATCH',
      body: JSON.stringify({ id: attemptId, ...payload }),
    });
  },

  async clearOmrImagePaths(attemptIds: string[]): Promise<void> {
    if (attemptIds.length === 0) return;
    await cfRequest('/api/cf/attempts', {
      method: 'PATCH',
      body: JSON.stringify({ clear_omr_ids: attemptIds }),
    });
  },

  async remove(attemptId: string): Promise<void> {
    await cfRequest(`/api/cf/attempts?id=${encodeURIComponent(attemptId)}`, {
      method: 'DELETE',
    });
  },

  async removeAll(): Promise<void> {
    await cfRequest('/api/cf/attempts?all=1', {
      method: 'DELETE',
    });
  },
};
