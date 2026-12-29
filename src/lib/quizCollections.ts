import { invalidateCache, setCached } from './cache';
import { getQuestionMaxWeight } from './scoring';
import {
  fetchFromR2Cdn,
  markR2CatalogJustUpdated,
  queryPublicWithFallback,
  supabase,
  syncRecordToD1,
} from './supabase';
import { cfContent, isCfPrimaryActive } from './cfDataApi';
import type {
  CollectionVisibility,
  Course,
  QuestionType,
  Quiz,
  QuizCollection,
  QuizCollectionItem,
} from '../types/database';

export const PUBLIC_COLLECTIONS_CACHE_KEY = 'collections:public';
export const PUBLIC_COLLECTIONS_CACHE_TTL_MS = 60 * 1000;
export const COLLECTIONS_CHANGED_EVENT = 'hnue:collections-changed';

function emitCollectionsChanged(collections?: QuizCollection[] | null): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<QuizCollection[] | undefined>(COLLECTIONS_CHANGED_EVENT, {
      detail: Array.isArray(collections) ? collections : undefined,
    }),
  );
}

/**
 * Invalidates collection cache, fetches fresh public collections straight from Supabase,
 * persists to localStorage, and broadcasts COLLECTIONS_CHANGED_EVENT.
 */
export async function refreshPublicCollectionsCache(): Promise<QuizCollection[] | null> {
  invalidateCache('collections:');
  try {
    const freshPublic = await fetchPublicCollections({ bypassCache: true });
    setCached(PUBLIC_COLLECTIONS_CACHE_KEY, freshPublic, { persist: true });
    emitCollectionsChanged(freshPublic);
    return freshPublic;
  } catch {
    emitCollectionsChanged();
    return null;
  }
}

export function getUserCollectionsCacheKey(userId: string): string {
  return `collections:mine:${userId}`;
}

export function getAuthorCollectionsCacheKey(authorId: string): string {
  return `collections:author:${authorId}`;
}

const COLLECTION_SELECT =
  'id, title, description, course_id, author_id, visibility, is_official, price_vnd, preview_quiz_count, created_at, updated_at, course:courses(id, code, name, category, icon, color, school), author:profiles(id, full_name, student_class, school, avatar_url)';

const COLLECTION_ITEM_SELECT =
  'collection_id, quiz_id, sort_order, added_at, quiz:quizzes(id, title, description, course_id, author_id, visibility, share_code, time_limit_minutes, difficulty, language, purpose, is_official, is_archived, is_author_featured, created_at, updated_at, course:courses(id, code, name, category, icon, color, school), author:profiles!quizzes_author_id_fkey(id, full_name, student_class, school, avatar_url), questions(question_type), attempts(count))';

export interface EnrichedCollectionQuiz extends Quiz {
  total_weight?: number;
  has_mcq?: boolean;
  has_true_false?: boolean;
  has_short_answer?: boolean;
}

/**
 * Normalizes a collection item's quiz metadata (`question_count`, `total_weight`,
 * `attempt_count`, question type flags, and resolved course metadata).
 */
export function enrichCollectionQuiz(
  rawQuiz: Quiz,
  allCourses?: Course[],
): EnrichedCollectionQuiz {
  const qWithMeta = rawQuiz as Quiz & {
    questions?: Array<{ question_type?: QuestionType | null }>;
    question_types_summary?: Record<string, number> | null;
    attempts?: Array<{ count: number }>;
    total_weight?: number;
    has_mcq?: boolean;
    has_true_false?: boolean;
    has_short_answer?: boolean;
  };
  const qRows = Array.isArray(qWithMeta.questions) ? qWithMeta.questions : [];
  const summary = qWithMeta.question_types_summary;
  let qCount = Number(qWithMeta.question_count ?? 0);
  let totalWeight = Number(qWithMeta.total_weight ?? 0);
  let hasMcq = Boolean(qWithMeta.has_mcq);
  let hasTf = Boolean(qWithMeta.has_true_false);
  let hasShort = Boolean(qWithMeta.has_short_answer);

  if (qRows.length > 0) {
    let computedWeight = 0;
    for (const qItem of qRows) {
      computedWeight += getQuestionMaxWeight({
        question_type: qItem?.question_type ?? undefined,
      });
      if (qItem?.question_type === 'true_false') hasTf = true;
      else if (qItem?.question_type === 'short_answer') hasShort = true;
      else hasMcq = true;
    }
    if (qRows.length > qCount) qCount = qRows.length;
    if (computedWeight > totalWeight) totalWeight = computedWeight;
  } else if (summary && typeof summary === 'object') {
    let summaryTotal = 0;
    let computedWeight = 0;
    for (const [qType, rawCnt] of Object.entries(summary)) {
      const cnt = Number(rawCnt ?? 0);
      if (cnt <= 0) continue;
      summaryTotal += cnt;
      computedWeight += cnt * getQuestionMaxWeight({ question_type: qType as QuestionType });
      if (qType === 'true_false') hasTf = true;
      else if (qType === 'short_answer') hasShort = true;
      else hasMcq = true;
    }
    if (summaryTotal > qCount) qCount = summaryTotal;
    if (computedWeight > totalWeight) totalWeight = computedWeight;
  }

  const resolvedCourse =
    (rawQuiz.course_id && allCourses?.length
      ? allCourses.find((c) => c.id === rawQuiz.course_id)
      : undefined) ?? rawQuiz.course;

  const attemptCount = Math.max(
    Number(qWithMeta.attempt_count ?? 0),
    Number(qWithMeta.attempts?.[0]?.count ?? 0),
  );

  return {
    ...rawQuiz,
    course: resolvedCourse,
    question_count: qCount,
    total_weight: totalWeight || qCount,
    has_mcq: hasMcq,
    has_true_false: hasTf,
    has_short_answer: hasShort,
    attempt_count: attemptCount,
    rating_avg: Number(rawQuiz.rating_avg ?? 0),
    rating_count: Number(rawQuiz.rating_count ?? 0),
  };
}

function normalizeCollectionRows(
  collectionsRaw: unknown[],
  itemsRaw: unknown[],
): QuizCollection[] {
  const itemsByCollection = new Map<string, QuizCollectionItem[]>();
  for (const row of itemsRaw as QuizCollectionItem[]) {
    if (!row?.collection_id || !row?.quiz_id) continue;
    const list = itemsByCollection.get(row.collection_id) ?? [];
    list.push({
      collection_id: row.collection_id,
      quiz_id: row.quiz_id,
      sort_order: Number(row.sort_order ?? 0),
      added_at: row.added_at,
      quiz: row.quiz ? enrichCollectionQuiz(row.quiz) : null,
    });
    itemsByCollection.set(row.collection_id, list);
  }

  return (collectionsRaw as QuizCollection[]).map((col) => {
    const items = (itemsByCollection.get(col.id) ?? []).sort((a, b) => {
      if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
      return new Date(a.added_at).getTime() - new Date(b.added_at).getTime();
    });
    return {
      ...col,
      description: col.description ?? '',
      price_vnd: Math.max(0, Number(col.price_vnd ?? 0)),
      preview_quiz_count: Math.max(0, Number(col.preview_quiz_count ?? 1)),
      items,
    };
  });
}

async function fetchCollectionItemsForIds(
  collectionIds: string[],
  options?: { bypassCache?: boolean },
): Promise<QuizCollectionItem[]> {
  if (collectionIds.length === 0) return [];
  const runQuery = (client: typeof supabase) =>
    client
      .from('quiz_collection_items')
      .select(COLLECTION_ITEM_SELECT)
      .in('collection_id', collectionIds)
      .order('sort_order', { ascending: true })
      .order('added_at', { ascending: true });

  const { data, error } = options?.bypassCache
    ? await runQuery(supabase)
    : await queryPublicWithFallback(runQuery);

  if (error) throw error;
  return (data as unknown as QuizCollectionItem[]) ?? [];
}

/** Normalize CDN-loaded collections so every nested item.quiz carries question/attempt counts. */
function normalizeCdnCollections(cols: QuizCollection[]): QuizCollection[] {
  return cols.map((col) => ({
    ...col,
    description: col.description ?? '',
    price_vnd: Math.max(0, Number(col.price_vnd ?? 0)),
    preview_quiz_count: Math.max(0, Number(col.preview_quiz_count ?? 1)),
    items: (col.items ?? []).map((it) => ({
      ...it,
      quiz: it.quiz ? enrichCollectionQuiz(it.quiz) : null,
    })),
  }));
}

/** Fetch all public quiz collections via R2 CDN -> Cloudflare D1/Worker cache -> Supabase. */
export async function fetchPublicCollections(options?: {
  bypassCache?: boolean;
}): Promise<QuizCollection[]> {
  if (!options?.bypassCache || isCfPrimaryActive()) {
    const cdnCollections = await fetchFromR2Cdn<QuizCollection[]>(
      'catalog/collections.json',
      options?.bypassCache ? String(Date.now()) : undefined,
    );
    if (Array.isArray(cdnCollections)) {
      return normalizeCdnCollections(cdnCollections);
    }
  }

  const runQuery = (client: typeof supabase) =>
    client
      .from('quiz_collections')
      .select(COLLECTION_SELECT)
      .eq('visibility', 'public')
      .order('is_official', { ascending: false })
      .order('updated_at', { ascending: false })
      .limit(120);

  const { data, error } = options?.bypassCache
    ? await runQuery(supabase)
    : await queryPublicWithFallback(runQuery);

  if (error) throw error;
  const cols = (data as unknown as QuizCollection[]) ?? [];
  const items = await fetchCollectionItemsForIds(
    cols.map((c) => c.id),
    options,
  );
  return normalizeCollectionRows(cols, items);
}

/** Fetch all collections created by the authenticated user (including private). */
export async function fetchUserCollections(userId: string): Promise<QuizCollection[]> {
  if (isCfPrimaryActive()) {
    const cols = await cfContent.listMyCollections();
    return normalizeCdnCollections(cols);
  }
  const { data, error } = await supabase
    .from('quiz_collections')
    .select(COLLECTION_SELECT)
    .eq('author_id', userId)
    .order('is_official', { ascending: false })
    .order('updated_at', { ascending: false });

  if (error) throw error;
  const cols = (data as unknown as QuizCollection[]) ?? [];
  const items = await fetchCollectionItemsForIds(
    cols.map((c) => c.id),
    { bypassCache: true },
  );
  return normalizeCollectionRows(cols, items);
}

/** Fetch public collections by a specific author via R2 CDN / Cloudflare Worker cache. */
export async function fetchAuthorPublicCollections(authorId: string): Promise<QuizCollection[]> {
  const cdnCollections = await fetchFromR2Cdn<QuizCollection[]>('catalog/collections.json');
  if (Array.isArray(cdnCollections)) {
    return normalizeCdnCollections(cdnCollections.filter((c) => c.author_id === authorId));
  }

  const { data, error } = await queryPublicWithFallback((client) =>
    client
      .from('quiz_collections')
      .select(COLLECTION_SELECT)
      .eq('author_id', authorId)
      .eq('visibility', 'public')
      .order('is_official', { ascending: false })
      .order('updated_at', { ascending: false })
      .limit(40),
  );

  if (error) throw error;
  const cols = (data as unknown as QuizCollection[]) ?? [];
  const items = await fetchCollectionItemsForIds(cols.map((c) => c.id));
  return normalizeCollectionRows(cols, items);
}

/** Search public quizzes across all authors (used by Admin when curating collections). */
export async function searchPublicQuizzesForCollection(
  searchText: string,
  courseId?: string | null,
): Promise<Quiz[]> {
  const trimmed = searchText.trim();
  const { data, error } = await queryPublicWithFallback((client) => {
    let q = client
      .from('quizzes')
      .select(
        'id, title, description, course_id, author_id, visibility, share_code, time_limit_minutes, difficulty, language, purpose, is_official, is_archived, created_at, updated_at, course:courses(id, code, name, category, icon, color), author:profiles!quizzes_author_id_fkey(id, full_name, student_class, school, avatar_url)',
      )
      .eq('visibility', 'public')
      .eq('is_archived', false)
      .order('updated_at', { ascending: false })
      .limit(40);

    if (courseId) {
      q = q.eq('course_id', courseId);
    }
    if (trimmed) {
      q = q.ilike('title', `%${trimmed}%`);
    }
    return q;
  });

  if (error) throw error;
  return (data as unknown as Quiz[]) ?? [];
}

/** Fetch current user's own quizzes (minimal columns) for building collections. */
export async function fetchMyQuizzesForCollection(userId: string): Promise<Quiz[]> {
  if (isCfPrimaryActive()) {
    return await cfContent.listMyQuizzes(200);
  }
  const { data, error } = await supabase
    .from('quizzes')
    .select(
      'id, title, description, course_id, author_id, visibility, share_code, time_limit_minutes, difficulty, language, purpose, is_official, is_archived, created_at, updated_at, course:courses(id, code, name, category, icon, color)',
    )
    .eq('author_id', userId)
    .order('updated_at', { ascending: false })
    .limit(200);

  if (error) throw error;
  return (data as unknown as Quiz[]) ?? [];
}

export interface PaidCollectionQuizInfo {
  id: string;
  title: string;
  price_vnd: number;
  isPreview: boolean;
  isUnlocked: boolean;
  ownerCount?: number;
}

/**
 * Builds a Map<quizId, PaidCollectionQuizInfo> from cached public collections + user's unlocked collection IDs.
 * Prefers unlocked > preview > locked if a quiz appears in multiple paid collections.
 */
export function buildPaidCollectionInfoMap(
  collections: QuizCollection[],
  unlockedIds: Set<string>,
  ownerCountsByCollection?: Record<string, number>,
): Map<string, PaidCollectionQuizInfo> {
  const map = new Map<string, PaidCollectionQuizInfo>();

  for (const col of collections) {
    const priceVnd = Math.max(0, Number(col.price_vnd ?? 0));
    if (priceVnd <= 0) continue;

    const previewCount = Math.max(0, Number(col.preview_quiz_count ?? 1));
    const isUnlocked = unlockedIds.has(col.id);
    const ownerCount =
      ownerCountsByCollection && col.id in ownerCountsByCollection
        ? ownerCountsByCollection[col.id]
        : undefined;
    const items = col.items ?? [];

    for (let idx = 0; idx < items.length; idx++) {
      const quizId = items[idx]?.quiz_id;
      if (!quizId) continue;

      const isPreview = idx < previewCount;
      const candidate: PaidCollectionQuizInfo = {
        id: col.id,
        title: col.title,
        price_vnd: priceVnd,
        isPreview,
        isUnlocked,
        ownerCount,
      };

      const existing = map.get(quizId);
      if (!existing) {
        map.set(quizId, candidate);
        continue;
      }

      const existingScore = (existing.isUnlocked ? 2 : 0) + (existing.isPreview ? 1 : 0);
      const nextScore = (candidate.isUnlocked ? 2 : 0) + (candidate.isPreview ? 1 : 0);
      if (nextScore > existingScore) {
        map.set(quizId, candidate);
      }
    }
  }

  return map;
}

export function isCollectionQuizLocked(params: {
  collection: Pick<QuizCollection, 'price_vnd' | 'preview_quiz_count' | 'author_id'>;
  index: number;
  isUnlocked: boolean;
  isAdmin?: boolean;
  currentUserId?: string | null;
}): boolean {
  const { collection, index, isUnlocked, isAdmin = false, currentUserId = null } = params;
  const priceVnd = Math.max(0, Number(collection.price_vnd ?? 0));
  if (priceVnd <= 0) return false;
  if (isAdmin || isUnlocked) return false;
  if (currentUserId && collection.author_id === currentUserId) return false;
  const previewCount = Math.max(0, Number(collection.preview_quiz_count ?? 1));
  return index >= previewCount;
}

export interface SaveQuizCollectionInput {
  id?: string;
  title: string;
  description: string;
  course_id: string | null;
  author_id: string;
  visibility: CollectionVisibility;
  is_official: boolean;
  price_vnd?: number;
  preview_quiz_count?: number;
  quizIds: string[];
  canSetOfficial: boolean;
}

/** Create or update a collection + its ordered quiz items, then refresh local cache. */
export async function saveQuizCollection(
  input: SaveQuizCollectionInput,
): Promise<QuizCollection> {
  const title = input.title.trim();
  const description = input.description.trim();
  const isOfficial = input.canSetOfficial ? Boolean(input.is_official) : false;
  const priceVnd = input.canSetOfficial ? Math.max(0, Math.round(Number(input.price_vnd ?? 0))) : 0;
  const previewQuizCount = input.canSetOfficial
    ? Math.max(0, Math.round(Number(input.preview_quiz_count ?? 1)))
    : 1;

  let collectionId = input.id;
  const uniqueQuizIds = Array.from(new Set(input.quizIds.filter(Boolean)));

  if (isCfPrimaryActive()) {
    const res = await cfContent.saveCollection({
      ...(collectionId ? { id: collectionId } : {}),
      title,
      description,
      course_id: input.course_id || null,
      visibility: input.visibility,
      is_official: isOfficial,
      price_vnd: priceVnd,
      preview_quiz_count: previewQuizCount,
      quizIds: uniqueQuizIds,
    });
    collectionId = res.id;
  } else {
    if (collectionId) {
      const updatePayload: Record<string, unknown> = {
        title,
        description,
        course_id: input.course_id || null,
        visibility: input.visibility,
        is_official: isOfficial,
      };
      if (input.canSetOfficial) {
        updatePayload.price_vnd = priceVnd;
        updatePayload.preview_quiz_count = previewQuizCount;
      }
      const { error: updateErr } = await supabase
        .from('quiz_collections')
        .update(updatePayload)
        .eq('id', collectionId);

      if (updateErr) throw updateErr;
    } else {
      const insertPayload: Record<string, unknown> = {
        title,
        description,
        course_id: input.course_id || null,
        author_id: input.author_id,
        visibility: input.visibility,
        is_official: isOfficial,
      };
      if (input.canSetOfficial) {
        insertPayload.price_vnd = priceVnd;
        insertPayload.preview_quiz_count = previewQuizCount;
      }
      const { data: inserted, error: insertErr } = await supabase
        .from('quiz_collections')
        .insert(insertPayload)
        .select('id')
        .single();

      if (insertErr || !inserted?.id) {
        throw insertErr ?? new Error('Không thể tạo tuyển tập mới.');
      }
      collectionId = inserted.id as string;
    }

    // Replace items cleanly to preserve exact sort_order without stale rows
    const { error: deleteItemsErr } = await supabase
      .from('quiz_collection_items')
      .delete()
      .eq('collection_id', collectionId);

    if (deleteItemsErr) throw deleteItemsErr;

    if (uniqueQuizIds.length > 0) {
      const rows = uniqueQuizIds.map((quizId, index) => ({
        collection_id: collectionId!,
        quiz_id: quizId,
        sort_order: index,
      }));
      const { error: insertItemsErr } = await supabase
        .from('quiz_collection_items')
        .insert(rows);

      if (insertItemsErr) throw insertItemsErr;
    }

    await syncRecordToD1('quiz_collections', collectionId);
  }
  markR2CatalogJustUpdated();
  invalidateCache('collections:');
  invalidateCache('quizzes:');
  invalidateCache('courses:material-counts');
  const [freshPublic, freshMine] = await Promise.all([
    fetchPublicCollections({ bypassCache: true }).catch(() => null),
    fetchUserCollections(input.author_id).catch(() => null),
  ]);
  if (freshPublic) {
    setCached(PUBLIC_COLLECTIONS_CACHE_KEY, freshPublic, { persist: true });
  }
  if (freshMine) {
    setCached(getUserCollectionsCacheKey(input.author_id), freshMine, { persist: true });
  }
  emitCollectionsChanged(freshPublic);

  const found =
    freshMine?.find((c) => c.id === collectionId) ??
    freshPublic?.find((c) => c.id === collectionId);
  if (found) return found;

  return {
    id: collectionId,
    title,
    description,
    course_id: input.course_id || null,
    author_id: input.author_id,
    visibility: input.visibility,
    is_official: isOfficial,
    price_vnd: priceVnd,
    preview_quiz_count: previewQuizCount,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    items: [],
  };
}

/** Delete a collection and invalidate cached collections. */
export async function deleteQuizCollection(
  collectionId: string,
  userId?: string | null,
): Promise<void> {
  if (isCfPrimaryActive()) {
    await cfContent.deleteCollection(collectionId);
  } else {
    const { error } = await supabase
      .from('quiz_collections')
      .delete()
      .eq('id', collectionId);

    if (error) throw error;

    await syncRecordToD1('quiz_collections', collectionId);
  }
  markR2CatalogJustUpdated();
  invalidateCache('collections:');
  invalidateCache('quizzes:');
  invalidateCache('courses:material-counts');
  const freshPublic = await fetchPublicCollections({ bypassCache: true }).catch(() => null);
  if (freshPublic) {
    setCached(PUBLIC_COLLECTIONS_CACHE_KEY, freshPublic, { persist: true });
  }
  if (userId) {
    const freshMine = await fetchUserCollections(userId).catch(() => null);
    if (freshMine) {
      setCached(getUserCollectionsCacheKey(userId), freshMine, { persist: true });
    }
  }
  emitCollectionsChanged(freshPublic);
}
