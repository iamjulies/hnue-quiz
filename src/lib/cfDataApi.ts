import { PUBLIC_CACHE_URL, SUPABASE_URL, markR2CatalogJustUpdated, supabase } from './supabase';
import type {
  AdminCollectionOrderRow,
  Attempt,
  AttemptAnswer,
  CollectionOrder,
  Course,
  Donation,
  FriendMessage,
  NotificationItem,
  Profile,
  Question,
  QuestionReport,
  QuestionType,
  Quiz,
  QuizCollection,
  QuizMode,
  QuizRating,
  StudyNote,
} from '../types/database';
import type { StudyTrack } from './studyTrack';
import type { WrongBankSyncEntry, WrongBankSyncMode } from './wrongBank';

export type CfMigrationPhase = 'off' | 'shadow' | 'd1_primary';

const RAW_PHASE = String(import.meta.env.VITE_CF_MIGRATION_PHASE || 'd1_primary')
  .trim()
  .toLowerCase();

/**
 * Feature flag controlling Cloudflare D1 user-data migration rollout:
 * - `'off'`: emergency kill-switch to read/write directly with Supabase.
 * - `'shadow'`: callers may mirror writes or verify reads against Worker `/api/cf/*` in background.
 * - `'d1_primary'` (default): Worker `/api/cf/*` is the primary store for migrated user modules.
 */
export const CF_MIGRATION_PHASE: CfMigrationPhase =
  RAW_PHASE === 'off' || RAW_PHASE === 'shadow' ? RAW_PHASE : 'd1_primary';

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
    const err = new Error(msg) as Error & { code?: string; status?: number; retryAfter?: number };
    err.status = res.status;
    if (payload && typeof payload === 'object' && 'code' in payload && payload.code) {
      err.code = String((payload as { code: unknown }).code);
    }
    const headerRetryAfter = Number(res.headers.get('Retry-After'));
    const payloadRetryAfter =
      payload && typeof payload === 'object' && 'retryAfter' in payload
        ? Number((payload as { retryAfter: unknown }).retryAfter)
        : NaN;
    if (Number.isFinite(payloadRetryAfter) && payloadRetryAfter > 0) {
      err.retryAfter = payloadRetryAfter;
    } else if (Number.isFinite(headerRetryAfter) && headerRetryAfter > 0) {
      err.retryAfter = headerRetryAfter;
    }
    throw err;
  }
  return payload as T;
}

export interface WeeklyLeaderboardLearnerEntry {
  rank: number;
  userId: string;
  quizzesCompleted: number;
  avgScore: number;
  totalXp: number;
  full_name: string;
  avatar_url: string;
  student_class?: string;
  faculty?: string;
  school?: string;
  equipped_badge_id?: string | null;
}

export interface WeeklyLeaderboardCreatorEntry {
  rank: number;
  authorId: string;
  publicQuizzesCount: number;
  uniqueLearnersCount: number;
  otherAttemptsCount: number;
  full_name: string;
  avatar_url: string;
  student_class?: string;
  faculty?: string;
  school?: string;
  equipped_badge_id?: string | null;
}

export interface WeeklyLeaderboardSnapshot {
  week_key: string;
  week_label: string;
  period_start: string;
  period_end: string;
  total_attempts: number;
  top_learners: WeeklyLeaderboardLearnerEntry[];
  top_creators: WeeklyLeaderboardCreatorEntry[];
  created_at?: string;
}

export interface AdminMetricsSummaryResponse {
  generatedAt?: string;
  source?: 'r2-cache' | 'd1-live';
  profiles: Array<{ id: string; created_at: string; last_seen_at: string | null }>;
  donations: Array<{ amount: number; status: string; created_at: string }>;
  activeDraftsCount: number;
  activeDrafts: Array<{ user_id: string; updated_at: string }>;
  reportsSummary?: { openCount: number; totalCount: number };
}

export interface AdminRealtimePulseResponse {
  generatedAt: string;
  liveOnlineNow: number;
  liveInExamNow: number;
  countsByQuiz: Record<string, number>;
  todayAttemptsCount: number;
  todayXp: number;
  todayNewUsers: number;
  activeDrafts30m: number;
  online5m: number;
  online15m: number;
  online1h: number;
  online24h: number;
  hourlyAttempts24h: Array<{
    idx: number;
    hour: number;
    nextHour: number;
    dateLabel: string;
    attempts: number;
    xp: number;
    users: number;
  }>;
}

export const cfAdmin = {
  async getActiveDrafts(): Promise<{
    count: number;
    drafts: Array<{ user_id: string; updated_at: string }>;
  }> {
    return await cfRequest('/api/cf/admin/active-drafts', { method: 'GET' });
  },

  async getMetricsSummary(opts?: { fresh?: boolean }): Promise<AdminMetricsSummaryResponse> {
    const qs = opts?.fresh ? '?fresh=1' : '';
    return await cfRequest(`/api/cf/admin/metrics-summary${qs}`, { method: 'GET' });
  },

  async getRealtimePulse(): Promise<AdminRealtimePulseResponse> {
    return await cfRequest('/api/cf/admin/realtime-pulse', { method: 'GET' });
  },

  async captureWeeklySnapshot(payload?: {
    targetWeekOffset?: number;
    sendNotifications?: boolean;
  }): Promise<{
    ok: boolean;
    week_key: string;
    week_label: string;
    total_attempts: number;
    learners_count: number;
    creators_count: number;
    already_existed: boolean;
    notificationsSent: number;
  }> {
    return await cfRequest('/api/cf/admin/weekly-snapshot', {
      method: 'POST',
      body: JSON.stringify(payload ?? { targetWeekOffset: -1, sendNotifications: false }),
    });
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

  async getQuizLeaderboard(
    quizId: string,
    options?: { bypassCache?: boolean },
  ): Promise<Attempt[]> {
    if (!isCfUserApiConfigured() || !quizId) return [];
    const qs = new URLSearchParams({ quiz_id: quizId });
    if (options?.bypassCache) qs.set('fresh', '1');
    const res = await fetch(`${PUBLIC_CACHE_URL}/quiz-leaderboard?${qs.toString()}`, {
      method: 'GET',
      cache: options?.bypassCache ? 'no-store' : 'default',
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => []);
    return Array.isArray(data) ? (data as Attempt[]) : [];
  },
};

export interface CfFollowMember {
  id: string;
  full_name: string;
  avatar_url: string;
  school: string;
  faculty?: string;
  student_class: string;
  last_seen_at?: string | null;
  show_active_status?: boolean;
}

export const cfFollows = {
  async getIds(userId?: string): Promise<{ followingIds: string[]; followerIds: string[] }> {
    const q = userId ? `&user_id=${encodeURIComponent(userId)}` : '';
    return await cfRequest(`/api/cf/follows?mode=ids${q}`, { method: 'GET' });
  },

  async getCounts(userId?: string): Promise<{
    followersCount: number;
    followingCount: number;
    isFollowing: boolean;
    targetFollowsMe: boolean;
  }> {
    const q = userId ? `&user_id=${encodeURIComponent(userId)}` : '';
    return await cfRequest(`/api/cf/follows?mode=counts${q}`, { method: 'GET' });
  },

  async getFull(userId?: string): Promise<{
    followers: CfFollowMember[];
    following: CfFollowMember[];
    myFollowingIds: string[];
  }> {
    const q = userId ? `&user_id=${encodeURIComponent(userId)}` : '';
    return await cfRequest(`/api/cf/follows?mode=full${q}`, { method: 'GET' });
  },

  async follow(followingId: string): Promise<void> {
    await cfRequest('/api/cf/follows', {
      method: 'POST',
      body: JSON.stringify({ following_id: followingId }),
    });
  },

  async unfollow(followingId: string): Promise<void> {
    await cfRequest(`/api/cf/follows?following_id=${encodeURIComponent(followingId)}`, {
      method: 'DELETE',
    });
  },
};

export interface CfQuestionErrorStatRow {
  question_id: string;
  order_index: number;
  question_type: QuestionType;
  content: string;
  total_attempts: number;
  wrong_count: number;
  error_rate: number;
  most_common_wrong_answer: string | null;
  open_reports_count: number;
}

export const cfReports = {
  async listByQuiz(quizId: string): Promise<QuestionReport[]> {
    const data = await cfRequest<{ reports: QuestionReport[] }>(
      `/api/cf/reports?quiz_id=${encodeURIComponent(quizId)}`,
      { method: 'GET' },
    );
    return Array.isArray(data.reports) ? data.reports : [];
  },

  async getMyOpenCounts(): Promise<Record<string, number>> {
    const data = await cfRequest<{ byQuizId: Record<string, number> }>(
      '/api/cf/reports?action=my_open_counts',
      { method: 'GET' },
    );
    return data.byQuizId ?? {};
  },

  async getAdminList(): Promise<
    Array<{
      id: string;
      status: string;
      reason?: string | null;
      created_at?: string | null;
      question?: {
        id: string;
        content: string;
        order_index: number;
        quiz_id: string;
        quiz?: { id: string; title: string; share_code?: string | null } | null;
      } | null;
      reporter?: { id: string; full_name?: string | null } | null;
    }>
  > {
    const data = await cfRequest<{ reports: unknown[] }>('/api/cf/reports?action=admin_list', {
      method: 'GET',
    });
    return (Array.isArray(data.reports) ? data.reports : []) as never;
  },

  async getQuizQuestionErrorStats(quizId: string): Promise<CfQuestionErrorStatRow[]> {
    const data = await cfRequest<{ stats: CfQuestionErrorStatRow[] }>(
      `/api/cf/reports?action=error_stats&quiz_id=${encodeURIComponent(quizId)}`,
      { method: 'GET' },
    );
    return Array.isArray(data.stats) ? data.stats : [];
  },

  async submit(questionId: string, reason: string): Promise<void> {
    await cfRequest('/api/cf/reports', {
      method: 'POST',
      body: JSON.stringify({ question_id: questionId, reason }),
    });
  },

  async resolve(reportId: string, resolutionNote?: string | null): Promise<void> {
    await cfRequest('/api/cf/reports', {
      method: 'PATCH',
      body: JSON.stringify({
        id: reportId,
        status: 'resolved',
        resolution_note: resolutionNote?.trim() || null,
      }),
    });
  },
};

export const cfOrders = {
  async getMyUnlocks(): Promise<string[]> {
    const data = await cfRequest<{ unlockedIds: string[] }>('/api/cf/orders?action=my_unlocks', {
      method: 'GET',
    });
    return Array.isArray(data.unlockedIds) ? data.unlockedIds : [];
  },

  async checkUnlock(collectionId: string): Promise<boolean> {
    const data = await cfRequest<{ unlocked: boolean }>(
      `/api/cf/orders?action=check_unlock&collection_id=${encodeURIComponent(collectionId)}`,
      { method: 'GET' },
    );
    return Boolean(data.unlocked);
  },

  async createOrReuse(collectionId: string): Promise<CollectionOrder> {
    const data = await cfRequest<{ order: CollectionOrder }>('/api/cf/orders', {
      method: 'POST',
      body: JSON.stringify({ action: 'create_or_reuse', collection_id: collectionId }),
    });
    return data.order;
  },

  async buyerConfirm(orderId: string): Promise<CollectionOrder> {
    const data = await cfRequest<{ order: CollectionOrder }>('/api/cf/orders', {
      method: 'PATCH',
      body: JSON.stringify({ action: 'buyer_confirm', order_id: orderId }),
    });
    return data.order;
  },

  async adminListOrders(): Promise<AdminCollectionOrderRow[]> {
    const data = await cfRequest<{ orders: AdminCollectionOrderRow[] }>(
      '/api/cf/orders?action=admin_orders',
      { method: 'GET' },
    );
    return Array.isArray(data.orders) ? data.orders : [];
  },

  async adminListUnlocks(): Promise<
    Array<{
      collection_id: string;
      collection_title: string;
      user_id: string;
      buyer_name: string;
      buyer_email: string;
      order_id: string | null;
      unlocked_at: string;
    }>
  > {
    const data = await cfRequest<{ unlocks: unknown[] }>('/api/cf/orders?action=admin_unlocks', {
      method: 'GET',
    });
    return (Array.isArray(data.unlocks) ? data.unlocks : []) as never;
  },

  async adminActivate(orderId: string): Promise<void> {
    await cfRequest('/api/cf/orders', {
      method: 'PATCH',
      body: JSON.stringify({ action: 'admin_activate', order_id: orderId }),
    });
  },

  async adminCancel(orderId: string): Promise<void> {
    await cfRequest('/api/cf/orders', {
      method: 'PATCH',
      body: JSON.stringify({ action: 'admin_cancel', order_id: orderId }),
    });
  },

  async adminRestore(orderId: string): Promise<void> {
    await cfRequest('/api/cf/orders', {
      method: 'PATCH',
      body: JSON.stringify({ action: 'admin_restore', order_id: orderId }),
    });
  },

  async adminGrantUnlock(
    email: string,
    collectionId: string,
  ): Promise<{
    ok: boolean;
    user_id: string;
    buyer_email: string;
    buyer_name: string;
    already_unlocked: boolean;
  }> {
    return await cfRequest('/api/cf/orders', {
      method: 'POST',
      body: JSON.stringify({
        action: 'admin_grant_unlock',
        email,
        collection_id: collectionId,
      }),
    });
  },
};

export const cfAiSettings = {
  async get(): Promise<{ gemini_api_key: string | null; updated_at: string | null }> {
    return await cfRequest('/api/cf/ai-settings', { method: 'GET' });
  },

  async save(geminiApiKey: string): Promise<void> {
    await cfRequest('/api/cf/ai-settings', {
      method: 'PUT',
      body: JSON.stringify({ gemini_api_key: geminiApiKey }),
    });
  },
};

export const cfFriendStats = {
  async get(
    targetUserId: string,
    track?: StudyTrack,
  ): Promise<{
    allowed: boolean;
    overview?: {
      totalAttempts: number;
      examCount: number;
      studyCount: number;
      mistakesCount: number;
      avgScore: number;
      bestScore: number;
      totalCorrect: number;
      totalQuestions: number;
      accuracyPct: number;
      totalDurationSec: number;
    };
    recent10?: Array<{ id: string; score: number; completed_at: string; title: string }>;
    courseStats?: Array<{
      key: string;
      code: string;
      name: string;
      count: number;
      avg: number;
      best: number;
      accuracy: number;
    }>;
  }> {
    const trackQs = track ? `&track=${encodeURIComponent(track)}` : '';
    return await cfRequest(
      `/api/cf/friend-stats?target_user_id=${encodeURIComponent(targetUserId)}${trackQs}`,
      { method: 'GET' },
    );
  },
};

export const cfMessages = {
  async list(params?: { friendId?: string; before?: string; limit?: number }): Promise<FriendMessage[]> {
    const qs = new URLSearchParams();
    if (params?.friendId) qs.set('friend_id', params.friendId);
    if (params?.before) qs.set('before', params.before);
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const data = await cfRequest<{ messages: FriendMessage[] }>(`/api/cf/messages${suffix}`, {
      method: 'GET',
    });
    return Array.isArray(data.messages) ? data.messages : [];
  },

  async sendPing(params: {
    targetUserId: string;
    msgCode?: number | null;
    quizId?: string | null;
    customText?: string | null;
    replyToId?: string | null;
  }): Promise<FriendMessage | null> {
    const data = await cfRequest<{ ok: boolean; message: FriendMessage | null }>('/api/cf/messages', {
      method: 'POST',
      body: JSON.stringify({
        target_user_id: params.targetUserId,
        msg_code: params.msgCode ?? null,
        quiz_id: params.quizId ?? null,
        custom_text: params.customText ?? null,
        reply_to_id: params.replyToId ?? null,
      }),
    });
    return data.message ?? null;
  },

  async markRead(senderId: string): Promise<void> {
    await cfRequest('/api/cf/messages', {
      method: 'PATCH',
      body: JSON.stringify({ action: 'mark_read', sender_id: senderId }),
    });
  },

  async setReaction(messageId: string, reaction: string | null): Promise<void> {
    await cfRequest('/api/cf/messages', {
      method: 'PATCH',
      body: JSON.stringify({ action: 'reaction', id: messageId, reaction }),
    });
  },

  async recall(messageId: string): Promise<void> {
    await cfRequest('/api/cf/messages', {
      method: 'PATCH',
      body: JSON.stringify({ action: 'recall', id: messageId }),
    });
  },

  async edit(messageId: string, newText: string): Promise<void> {
    await cfRequest('/api/cf/messages', {
      method: 'PATCH',
      body: JSON.stringify({ action: 'edit', id: messageId, custom_text: newText }),
    });
  },
};

export const cfContent = {
  async getQuizForEdit(quizId: string): Promise<{ quiz: Quiz; questions: Question[] }> {
    return await cfRequest(
      `/api/cf/content?entity=quiz&action=get_for_edit&id=${encodeURIComponent(quizId)}`,
      { method: 'GET' },
    );
  },

  async listMyQuizzes(limit = 200): Promise<Quiz[]> {
    const data = await cfRequest<{ quizzes: Quiz[] }>(
      `/api/cf/content?entity=quiz&action=list_mine&limit=${encodeURIComponent(String(limit))}`,
      { method: 'GET' },
    );
    return Array.isArray(data.quizzes) ? data.quizzes : [];
  },

  async saveQuizWithQuestions(payload: {
    quiz: Record<string, unknown>;
    questions: Array<Record<string, unknown>>;
  }): Promise<{ ok: boolean; id: string }> {
    const res = await cfRequest<{ ok: boolean; id: string }>('/api/cf/content', {
      method: 'POST',
      body: JSON.stringify({
        entity: 'quiz',
        action: 'save_with_questions',
        quiz: payload.quiz,
        questions: payload.questions,
      }),
    });
    markR2CatalogJustUpdated();
    return res;
  },

  async hypeQuiz(quizId: string, isAuthorFeatured: boolean): Promise<void> {
    await cfRequest('/api/cf/content', {
      method: 'PATCH',
      body: JSON.stringify({
        entity: 'quiz',
        action: 'hype',
        quiz_id: quizId,
        is_author_featured: isAuthorFeatured,
      }),
    });
    markR2CatalogJustUpdated();
  },

  async bulkUpdateQuizzes(quizIds: string[], patch: Record<string, unknown>): Promise<void> {
    await cfRequest('/api/cf/content', {
      method: 'PATCH',
      body: JSON.stringify({
        entity: 'quiz',
        action: 'bulk_update',
        quiz_ids: quizIds,
        patch,
      }),
    });
    markR2CatalogJustUpdated();
  },

  async deleteQuizzes(quizIds: string[]): Promise<void> {
    await cfRequest('/api/cf/content', {
      method: 'DELETE',
      body: JSON.stringify({
        entity: 'quiz',
        quiz_ids: quizIds,
      }),
    });
    markR2CatalogJustUpdated();
  },

  async saveStudyNote(payload: Record<string, unknown>): Promise<StudyNote> {
    const data = await cfRequest<{ ok: boolean; note: StudyNote }>('/api/cf/content', {
      method: payload.id ? 'PATCH' : 'POST',
      body: JSON.stringify({ entity: 'study_note', ...payload }),
    });
    markR2CatalogJustUpdated();
    return data.note;
  },

  async deleteStudyNote(id: string): Promise<void> {
    await cfRequest(`/api/cf/content?entity=study_note&id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    markR2CatalogJustUpdated();
  },

  async saveCourse(payload: Record<string, unknown>): Promise<Course> {
    const data = await cfRequest<{ ok: boolean; course: Course }>('/api/cf/content', {
      method: payload.id ? 'PATCH' : 'POST',
      body: JSON.stringify({ entity: 'course', ...payload }),
    });
    markR2CatalogJustUpdated();
    return data.course;
  },

  async deleteCourse(id: string): Promise<void> {
    await cfRequest(`/api/cf/content?entity=course&id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    markR2CatalogJustUpdated();
  },

  async listMyCollections(): Promise<QuizCollection[]> {
    const data = await cfRequest<{ collections: QuizCollection[] }>(
      '/api/cf/content?entity=collection&action=list_mine',
      { method: 'GET' },
    );
    return Array.isArray(data.collections) ? data.collections : [];
  },

  async saveCollection(payload: Record<string, unknown>): Promise<{ ok: boolean; id: string }> {
    const res = await cfRequest<{ ok: boolean; id: string }>('/api/cf/content', {
      method: payload.id ? 'PATCH' : 'POST',
      body: JSON.stringify({ entity: 'collection', ...payload }),
    });
    markR2CatalogJustUpdated();
    return res;
  },

  async deleteCollection(id: string): Promise<void> {
    await cfRequest(`/api/cf/content?entity=collection&id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    markR2CatalogJustUpdated();
  },

  async upsertQuizRating(payload: {
    quiz_id: string;
    rating: number;
    comment: string;
  }): Promise<QuizRating | null> {
    const data = await cfRequest<{ ok: boolean; rating: QuizRating | null }>('/api/cf/content', {
      method: 'POST',
      body: JSON.stringify({ entity: 'quiz_rating', ...payload }),
    });
    return data.rating ?? null;
  },

  async deleteQuizRating(quizId: string): Promise<void> {
    await cfRequest(`/api/cf/content?entity=quiz_rating&quiz_id=${encodeURIComponent(quizId)}`, {
      method: 'DELETE',
    });
  },

  async upsertAppReview(payload: {
    rating: number;
    tags: string[];
    comment: string;
  }): Promise<void> {
    await cfRequest('/api/cf/content', {
      method: 'POST',
      body: JSON.stringify({ entity: 'app_review', ...payload }),
    });
  },

  async listAdminDonations(): Promise<Donation[]> {
    const data = await cfRequest<{ donations: Donation[] }>(
      '/api/cf/content?entity=donations_admin',
      { method: 'GET', cache: 'no-store' },
    );
    return Array.isArray(data.donations) ? data.donations : [];
  },

  async listPaidDonationsFresh(): Promise<Donation[]> {
    if (!isCfUserApiConfigured()) {
      throw new Error('Cloudflare Worker URL (VITE_SUPABASE_PUBLIC_CACHE_URL) is not configured.');
    }
    const res = await fetch(
      `${PUBLIC_CACHE_URL}/api/cf/content?entity=donations_paid&_t=${Date.now()}`,
      {
        method: 'GET',
        cache: 'no-store',
      },
    );
    const payload = await res.json().catch(() => null);
    if (!res.ok) {
      const msg =
        payload && typeof payload === 'object' && 'error' in payload
          ? String((payload as { error: unknown }).error)
          : `CF Worker HTTP ${res.status}`;
      throw new Error(msg);
    }
    const list = (payload as { donations?: Donation[] } | null)?.donations;
    return Array.isArray(list) ? list : [];
  },

  async createDonation(payload: Record<string, unknown>): Promise<void> {
    await cfRequest('/api/cf/content', {
      method: 'POST',
      body: JSON.stringify({ entity: 'donation', ...payload }),
    });
  },

  async approveDonation(id: string): Promise<void> {
    await cfRequest('/api/cf/content', {
      method: 'PATCH',
      body: JSON.stringify({ entity: 'donation', id }),
    });
  },

  async deleteDonation(id: string): Promise<void> {
    await cfRequest(`/api/cf/content?entity=donation&id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async sendAdminNotification(payload: {
    user_id: string;
    quiz_id?: string | null;
    metadata: Record<string, unknown>;
  }): Promise<void> {
    await cfRequest('/api/cf/content', {
      method: 'POST',
      body: JSON.stringify({ entity: 'admin_notification', ...payload }),
    });
  },
};

export interface CfMediaItem {
  key: string;
  url: string;
  name: string;
  prompt?: string;
  size: number;
  uploadedAt: string;
  contentType?: string;
  source?: 'ai' | 'upload';
}

export interface CfMediaListResponse {
  ok: boolean;
  kind: 'image' | 'audio';
  scope: 'mine' | 'all';
  isAdmin: boolean;
  items: CfMediaItem[];
}

export const cfMedia = {
  async upload(params: {
    bucket: 'question-images' | 'omr-scans' | 'listening-audio';
    blob: Blob;
    ext: string;
    attemptId?: string;
    name?: string;
  }): Promise<{
    ok: boolean;
    key: string;
    publicUrl?: string;
    storagePath?: string;
  }> {
    if (!isCfUserApiConfigured()) {
      throw new Error('Cloudflare Worker URL (VITE_SUPABASE_PUBLIC_CACHE_URL) is not configured.');
    }
    const token = await getSupabaseAccessToken();
    if (!token) {
      throw new Error('Vui lòng đăng nhập để tải ảnh lên.');
    }

    const qs = new URLSearchParams({
      bucket: params.bucket,
      ext: params.ext,
    });
    if (params.attemptId) {
      qs.set('attempt_id', params.attemptId);
    }
    if (params.name?.trim()) {
      qs.set('name', params.name.trim().slice(0, 140));
    }

    const res = await fetch(`${PUBLIC_CACHE_URL}/api/cf/media/upload?${qs.toString()}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': params.blob.type || 'application/octet-stream',
      },
      body: params.blob,
    });

    const payload = await res.json().catch(() => null);
    if (!res.ok) {
      const msg =
        payload && typeof payload === 'object' && 'error' in payload
          ? String((payload as { error: unknown }).error)
          : `Upload R2 lỗi (HTTP ${res.status})`;
      throw new Error(msg);
    }
    return payload as {
      ok: boolean;
      key: string;
      publicUrl?: string;
      storagePath?: string;
    };
  },

  async getSignedViewUrl(storagePathOrKey: string): Promise<string> {
    const cleanKey = storagePathOrKey.replace(/^r2:/i, '').replace(/^\/+/, '');
    const data = await cfRequest<{ ok: boolean; signedUrl: string }>(
      `/api/cf/media/view?key=${encodeURIComponent(cleanKey)}&sign=1`,
      { method: 'GET' },
    );
    if (!data?.signedUrl) {
      throw new Error('Không thể tạo liên kết xem ảnh từ R2.');
    }
    return data.signedUrl;
  },

  async list(params: {
    kind: 'image' | 'audio';
    scope?: 'mine' | 'all';
    limit?: number;
  }): Promise<CfMediaListResponse> {
    const qs = new URLSearchParams({
      action: 'list',
      kind: params.kind,
    });
    if (params.scope) qs.set('scope', params.scope);
    if (params.limit) qs.set('limit', String(params.limit));
    return await cfRequest<CfMediaListResponse>(`/api/cf/media?${qs.toString()}`, {
      method: 'GET',
    });
  },

  async removeKeys(keysOrUrls: string[]): Promise<void> {
    const clean = Array.from(new Set(keysOrUrls.map((k) => k?.trim()).filter(Boolean) as string[]));
    if (clean.length === 0) return;
    await cfRequest('/api/cf/media', {
      method: 'DELETE',
      body: JSON.stringify({ keys: clean }),
    });
  },
};

export type AiImageEngine = 'cf-workers-ai' | 'azure-flux2-pro' | 'azure-flux2-flex';

export const AI_IMAGE_ENGINE_OPTIONS: ReadonlyArray<{
  id: AiImageEngine;
  label: string;
  shortLabel: string;
  tier: 'free' | 'vip';
}> = [
  {
    id: 'cf-workers-ai',
    label: 'Cloudflare FLUX.1 (Miễn phí)',
    shortLabel: 'CF FLUX.1 (Free)',
    tier: 'free',
  },
  {
    id: 'azure-flux2-pro',
    label: 'Azure FLUX.2 Pro',
    shortLabel: 'FLUX.2 Pro',
    tier: 'vip',
  },
  {
    id: 'azure-flux2-flex',
    label: 'Azure FLUX.2 Flex',
    shortLabel: 'FLUX.2 Flex',
    tier: 'vip',
  },
];

export interface CfAiImageResponse {
  ok: boolean;
  key: string;
  model?: string;
  engine?: AiImageEngine | string;
  url: string;
}

export const cfAiImage = {
  async generate(payload: {
    prompt: string;
    engine?: AiImageEngine | 'auto';
  }): Promise<CfAiImageResponse> {
    return await cfRequest<CfAiImageResponse>('/api/cf/ai-image', {
      method: 'POST',
      body: JSON.stringify({
        prompt: payload.prompt,
        ...(payload.engine ? { engine: payload.engine } : {}),
      }),
    });
  },
};

export interface CfAiGenerateTextResponse {
  ok: boolean;
  text: string;
  modelUsed: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    total_tokens?: number;
  } | null;
}

export const cfAi = {
  async generateText(payload: {
    prompt: string;
    instructions?: string;
    mode?: string;
    taskType?: 'fast' | 'complex';
    maxOutputTokens?: number;
    jsonMode?: boolean;
  }): Promise<CfAiGenerateTextResponse> {
    return await cfRequest<CfAiGenerateTextResponse>('/api/cf/ai-generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

export interface CfListeningTtsResponse {
  ok: boolean;
  cached: boolean;
  key: string;
  publicUrl: string;
  provider: string;
  byteLength: number;
  accent: string;
  voice: string;
  rate: string;
  breakMs: number;
  multiSpeaker: boolean;
  turnCount: number;
  speakers: Array<{ name: string; voice: string }>;
}

export const cfTts = {
  async generateListeningAudio(payload: {
    script: string;
    accent?: 'en-US' | 'en-GB' | 'vi-VN';
    voice?: string;
    maleVoice?: string;
    femaleVoice?: string;
    rate?: string | number;
    breakMs?: number;
    title?: string;
  }): Promise<CfListeningTtsResponse> {
    return await cfRequest('/api/cf/tts/listening', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

export interface SemanticSearchHit {
  kind: 'quiz' | 'note' | 'question';
  id: string;
  quizId?: string;
  noteId?: string;
  score: number;
  title: string;
  snippet: string;
  description?: string;
  fullContent?: string;
  options?: string[];
  courseId: string | null;
  courseCode: string | null;
  courseName: string | null;
  courseCategory?: string | null;
  authorId?: string | null;
  authorName?: string | null;
  difficulty?: 'easy' | 'medium' | 'hard' | string;
  purpose?: 'exam' | 'learn_new' | string;
  language?: 'vi' | 'en' | string;
  gradeLevel?: string | null;
  questionCount?: number;
  timeLimitMinutes?: number;
  attemptCount?: number;
  ratingAvg?: number;
  ratingCount?: number;
  shareCode?: string | null;
  isOfficial?: boolean;
}

export interface SemanticSearchResponse {
  ok: boolean;
  query: string;
  type: 'all' | 'quiz' | 'note' | 'question';
  results: SemanticSearchHit[];
  unavailable?: boolean;
}

export interface SemanticRecommendQuiz {
  id: string;
  title: string;
  description: string;
  share_code: string | null;
  course_id: string | null;
  course_code: string | null;
  course_name: string | null;
  question_count: number;
  time_limit_minutes: number;
  difficulty: string;
  is_official: boolean;
  score: number;
  matchedSnippet?: string;
}

export interface VectorizeSyncBatchResult {
  ok: boolean;
  scope: 'quizzes' | 'notes' | 'questions';
  offset: number;
  limit: number;
  fetched: number;
  processed: number;
  nextOffset: number | null;
  hasMore: boolean;
  total: number;
}

export const cfSemantic = {
  async search(
    q: string,
    type: 'all' | 'quiz' | 'note' | 'question' = 'all',
    topK = 12,
    signal?: AbortSignal,
    track?: StudyTrack,
  ): Promise<SemanticSearchResponse> {
    const cleanQ = q.trim();
    if (cleanQ.length < 3) {
      return { ok: true, query: cleanQ, type, results: [] };
    }
    const qs = new URLSearchParams({
      q: cleanQ,
      type,
      topK: String(topK),
    });
    if (track) qs.set('track', track);
    const res = await fetch(`${PUBLIC_CACHE_URL}/api/cf/semantic-search?${qs.toString()}`, {
      method: 'GET',
      signal,
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok) {
      const msg =
        payload && typeof payload === 'object' && 'error' in payload
          ? String((payload as { error: unknown }).error)
          : `Semantic search HTTP ${res.status}`;
      throw new Error(msg);
    }
    return payload as SemanticSearchResponse;
  },

  async recommend(payload: {
    texts?: string[];
    questionIds?: string[];
    excludeQuizIds?: string[];
    courseId?: string | null;
    limit?: number;
  }): Promise<{ ok: boolean; recommendations: SemanticRecommendQuiz[]; unavailable?: boolean }> {
    return await cfRequest('/api/cf/semantic-recommend', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async adminVectorizeSync(
    scope: 'quizzes' | 'notes' | 'questions',
    offset = 0,
    limit = 25,
  ): Promise<VectorizeSyncBatchResult> {
    return await cfRequest('/api/cf/admin/vectorize-sync', {
      method: 'POST',
      body: JSON.stringify({ scope, offset, limit }),
    });
  },
};

export const LIVE_QUIZ_COUNTS_CACHE_KEY = 'live:quiz-counts:v1';

export interface LiveQuizCountsPayload {
  counts: Record<string, number>;
  totalOnline: number;
  updatedAt?: string;
}

export async function fetchLiveQuizCounts(): Promise<LiveQuizCountsPayload> {
  try {
    const res = await fetch(`${PUBLIC_CACHE_URL}/live-quiz-counts`, { method: 'GET' });
    if (!res.ok) return { counts: {}, totalOnline: 0 };
    const json = (await res.json()) as Partial<LiveQuizCountsPayload> | null;
    return {
      counts: json?.counts && typeof json.counts === 'object' ? json.counts : {},
      totalOnline: Number(json?.totalOnline ?? 0),
      updatedAt: json?.updatedAt,
    };
  } catch {
    return { counts: {}, totalOnline: 0 };
  }
}

export function getOrCreateLiveQuizSessionId(): string {
  const key = 'hnue:live-quiz-session-id';
  try {
    const existing = sessionStorage.getItem(key);
    if (existing && existing.length >= 6) return existing;
    const generated = crypto.randomUUID();
    sessionStorage.setItem(key, generated);
    return generated;
  } catch {
    return `sess-${Math.random().toString(36).slice(2, 12)}`;
  }
}

export async function pingLiveQuizActivity(
  sessionId: string,
  quizId: string | null,
): Promise<void> {
  if (!sessionId) return;
  try {
    await fetch(`${PUBLIC_CACHE_URL}/live-quiz-ping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, quizId }),
      keepalive: true,
    });
  } catch {
    // non-fatal live activity ping failure
  }
}

export function beaconLeaveLiveQuiz(sessionId: string): void {
  if (!sessionId || typeof window === 'undefined') return;
  const endpoint = `${PUBLIC_CACHE_URL}/live-quiz-ping`;
  const payload = JSON.stringify({ sessionId, quizId: null });
  if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    try {
      const ok = navigator.sendBeacon(
        endpoint,
        new Blob([payload], { type: 'text/plain;charset=UTF-8' }),
      );
      if (ok) return;
    } catch {
      // fall through to keepalive fetch
    }
  }
  void fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: payload,
    keepalive: true,
  }).catch(() => {});
}

export type ArenaMode = 'kahoot' | 'race';
export type ArenaRoomStatus = 'lobby' | 'question' | 'reveal' | 'racing' | 'finished';

export interface ArenaQuestion {
  index: number;
  id: string;
  question_type: 'mcq' | 'true_false' | 'short_answer' | 'multi_select' | 'dropdown_match' | string;
  passage: string;
  content: string;
  options: string[];
  option_images?: (string | null)[] | null;
  tf_count: number;
  match_prompts: Array<{ key: string; label: string }>;
  match_choices: string[];
  image_url: string | null;
  difficulty: string;
  correct_index?: number;
  correct_indices?: number[];
  tf_answers?: boolean[];
  short_answers?: string[];
  match_items?: Array<{ label: string; answer: string }>;
  explanation?: string;
}

export type ArenaPowerUpType =
  | 'double_points'
  | 'fifty_fifty'
  | 'streak_saver'
  | 'mirror_shield'
  | 'freeze'
  | 'ink_blur'
  | 'steal_points';

export type ArenaPowerUpKind = 'buff' | 'attack';

export interface ArenaPowerUpCard {
  id: string;
  type: ArenaPowerUpType;
  kind: ArenaPowerUpKind;
  label: string;
}

export interface ArenaPrivatePowerUpState {
  mysteryBoxes: number;
  powerUps: ArenaPowerUpCard[];
  doubleNextActive: boolean;
  streakSaverActive: boolean;
  shieldUntilMs: number;
  bonusScore: number;
}

export interface ArenaPowerUpEvent {
  id: string;
  skillType: ArenaPowerUpType;
  actorId: string;
  actorName: string;
  targetId?: string;
  targetName?: string;
  reflected?: boolean;
  amount?: number;
  atMs: number;
}

export interface ArenaAttackEffect {
  skillType: 'freeze' | 'ink_blur';
  durationMs: number;
  expiresAtMs: number;
  fromName: string;
  reflected?: boolean;
}

export interface ArenaPlayer {
  id: string;
  name: string;
  avatarUrl: string | null;
  isGuest: boolean;
  isHost: boolean;
  connected: boolean;
  score: number;
  bonusScore?: number;
  correctCount: number;
  scoreHidden?: boolean;
  answeredCount: number;
  streak: number;
  lastDeltaPoints: number;
  lastCorrect: boolean | null;
  mysteryBoxes?: number;
  powerUpCount?: number;
  doubleNextActive?: boolean;
  streakSaverActive?: boolean;
  finishedAtMs: number | null;
  joinedAtMs: number;
}

export interface ArenaLobbyChatMessage {
  id: string;
  pid: string;
  name: string;
  avatarUrl: string | null;
  isHost?: boolean;
  text: string;
  createdAtMs: number;
}

export type ArenaVisibility = 'public' | 'private';

export interface ArenaRoomState {
  roomCode: string;
  status: ArenaRoomStatus;
  mode: ArenaMode;
  visibility: ArenaVisibility;
  quizId: string;
  quizTitle: string;
  courseCode: string;
  courseName: string;
  hostId: string;
  hostName: string;
  hostAvatar: string | null;
  guestAllowed: boolean;
  allowLateJoin: boolean;
  enablePowerUps?: boolean;
  timePerQuestionSec: number;
  raceMinutes: number;
  questionCount: number;
  totalQuestionCount?: number;
  questionLimit?: number;
  currentIndex: number;
  questionStartedAtMs: number;
  questionEndsAtMs: number;
  revealEndsAtMs: number;
  raceStartedAtMs: number;
  raceEndsAtMs: number;
  createdAtMs: number;
  serverNowMs: number;
  players: ArenaPlayer[];
  currentQuestion: ArenaQuestion | null;
  lockedPlayerIds: string[];
  readyPlayerIds: string[];
  roundDistribution: number[] | null;
  raceQuestions: ArenaQuestion[] | null;
  reviewQuestions: ArenaQuestion[] | null;
  lobbyMessages?: ArenaLobbyChatMessage[];
}

export interface ArenaPublicRoomItem {
  roomCode: string;
  quizId: string;
  quizTitle: string;
  courseCode: string;
  courseName: string;
  studyTrack?: StudyTrack;
  hostName: string;
  mode: ArenaMode;
  status: ArenaRoomStatus;
  currentIndex: number;
  questionCount: number;
  playerCount: number;
  guestAllowed: boolean;
  allowLateJoin: boolean;
  enablePowerUps?: boolean;
  questionEndsAtMs: number;
  raceEndsAtMs: number;
  updatedAtMs: number;
}

export interface ArenaCreateResponse {
  ok: boolean;
  roomCode: string;
  mode: ArenaMode;
  quizId: string;
  quizTitle: string;
  questionCount: number;
}

export const cfArena = {
  async createRoom(payload: {
    quizId: string;
    mode?: ArenaMode;
    visibility?: ArenaVisibility;
    timePerQuestionSec?: number;
    raceMinutes?: number;
    guestAllowed?: boolean;
    allowLateJoin?: boolean;
    enablePowerUps?: boolean;
    questionLimit?: number;
    maxQuestions?: number;
  }): Promise<ArenaCreateResponse> {
    return await cfRequest('/api/cf/arena/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async listPublicRooms(
    track?: StudyTrack,
  ): Promise<{ rooms: ArenaPublicRoomItem[]; serverNowMs: number }> {
    try {
      const qs = track ? `?track=${encodeURIComponent(track)}` : '';
      const res = await fetch(`${PUBLIC_CACHE_URL}/api/cf/arena/public${qs}`, {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) return { rooms: [], serverNowMs: Date.now() };
      return (await res.json()) as { rooms: ArenaPublicRoomItem[]; serverNowMs: number };
    } catch {
      return { rooms: [], serverNowMs: Date.now() };
    }
  },

  async getRoomState(roomCode: string): Promise<ArenaRoomState | null> {
    const clean = roomCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(clean)) return null;
    try {
      const res = await fetch(`${PUBLIC_CACHE_URL}/api/cf/arena/${encodeURIComponent(clean)}`, {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) return null;
      return (await res.json()) as ArenaRoomState;
    } catch {
      return null;
    }
  },

  buildWsUrl(
    roomCode: string,
    opts: { token?: string | null; name?: string | null; guestId?: string | null },
  ): string {
    const wsBase = PUBLIC_CACHE_URL.replace(/^https:\/\//i, 'wss://').replace(
      /^http:\/\//i,
      'ws://',
    );
    const params = new URLSearchParams();
    if (opts.token) params.set('token', opts.token);
    if (opts.name) params.set('name', opts.name.trim().slice(0, 32));
    if (opts.guestId) params.set('guestId', opts.guestId.trim().slice(0, 48));
    const qs = params.toString();
    return `${wsBase}/api/cf/arena/${encodeURIComponent(roomCode.trim().toUpperCase())}/ws${qs ? `?${qs}` : ''}`;
  },
};
