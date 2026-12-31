import { fetchWithCache, invalidateCache } from '../../lib/cache';
import { cfAttempts, cfContent, cfReports, isCfPrimaryActive } from '../../lib/cfDataApi';
import { fetchMyUnlockedCollectionIds } from '../../lib/collectionOrders';
import { getGuestAttempts, getGuestWrongQuestionIds, saveGuestAttempt } from '../../lib/guestStorage';
import {
  getOmrShortAnswerWarnings,
  OMR_MAX_DROPDOWN_QUESTIONS,
  OMR_MAX_QUESTIONS,
  OMR_MAX_SHORT_QUESTIONS,
  OMR_MAX_TF_QUESTIONS,
} from '../../lib/omrSpec';
import { buildDropdownPrintBank } from '../../lib/print';
import { fetchPublicCollections, isCollectionQuizLocked } from '../../lib/quizCollections';
import { resolveLatestQuizDraft, clearAllQuizDraft } from '../../lib/quizDrafts';
import {
  computeFivePartScalePointsFromQuestions,
  evaluateQuestionResult,
  getNormalizedMatchItems,
  getTrueFalseSubLabel,
  isDropdownMatchQuestion,
  isMcqQuestion,
  isMultiSelectQuestion,
  isShortAnswerQuestion,
  isTrueFalseQuestion,
  isWritingQuestion,
  normalizeTrueFalseSelection,
  orderQuestionsByPartAndShuffle,
} from '../../lib/scoring';
import {
  wrapWritingGradeForStorage,
  type WritingGradeResult,
} from '../../lib/writingTasks';
import {
  fetchFromR2Cdn,
  fetchPublicQuestionsFromWorkerFresh,
  queryPublicWithFallback,
  supabase,
} from '../../lib/supabase';
import { aggregateUserQuizProgress, type UserQuizProgress } from '../../lib/userQuizProgress';
import {
  fetchQuizWrongQuestionIds,
  resolveWrongBankTransition,
  syncUserWrongBankBatch,
} from '../../lib/wrongBank';
import type {
  Attempt,
  Question,
  Quiz,
  QuizMode,
  QuizRating,
  TrueFalseSelectionTuple,
} from '../../types/database';
import type { PreparedQuestion, QuizDraft } from './quizUtils';

const GUEST_AUTH_PROMPT_DISMISSED_KEY = 'hnue-guest-auth-prompt-dismissed';

export function isGuestAuthPromptDismissed(): boolean {
  try {
    return sessionStorage.getItem(GUEST_AUTH_PROMPT_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissGuestAuthPromptForSession(): void {
  try {
    sessionStorage.setItem(GUEST_AUTH_PROMPT_DISMISSED_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

export function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    el.isContentEditable
  );
}

export function orderPoolByPartAndShuffle(
  pool: Question[],
  shuffle: boolean,
  options?: { isEnglish?: boolean; referencePool?: ReadonlyArray<Question> },
): Question[] {
  return orderQuestionsByPartAndShuffle(pool, shuffle, options);
}

export function isBetterLeaderboardAttempt(candidate: Attempt, current: Attempt): boolean {
  const scoreDiff = Number(candidate.score) - Number(current.score);
  if (scoreDiff !== 0) return scoreDiff > 0;
  const durDiff = (candidate.duration_seconds ?? 0) - (current.duration_seconds ?? 0);
  if (durDiff !== 0) return durDiff < 0;
  return new Date(candidate.completed_at).getTime() > new Date(current.completed_at).getTime();
}

export function pickTopUniqueLeaderboard(
  rows: Attempt[],
  limit = 15,
  minTotalQuestions = 0,
): Attempt[] {
  const bestByUser = new Map<string, Attempt>();
  for (const row of rows) {
    if (row.mode === 'mistakes') continue;
    if (!Number.isFinite(Number(row.score)) || Number(row.score) < 4) continue;
    if (minTotalQuestions > 0 && (row.total_questions ?? 0) < minTotalQuestions) continue;
    const existing = bestByUser.get(row.user_id);
    if (!existing || isBetterLeaderboardAttempt(row, existing)) {
      bestByUser.set(row.user_id, row);
    }
  }
  return Array.from(bestByUser.values())
    .sort((a, b) =>
      isBetterLeaderboardAttempt(a, b) ? -1 : isBetterLeaderboardAttempt(b, a) ? 1 : 0,
    )
    .slice(0, limit);
}

export async function fetchQuizLeaderboardRaw(
  quizId: string,
  usePublicCache = false,
  bypassCfCache = false,
): Promise<Attempt[]> {
  if (isCfPrimaryActive()) {
    return await cfAttempts
      .getQuizLeaderboard(quizId, { bypassCache: bypassCfCache })
      .catch(() => []);
  }

  const run = (client: typeof supabase) =>
    client
      .from('attempts')
      .select(
        'id, quiz_id, user_id, mode, score, correct_count, total_questions, duration_seconds, completed_at, profile:profiles(id, full_name, student_class, avatar_url, equipped_badge_id)',
      )
      .eq('quiz_id', quizId)
      .in('mode', ['exam', 'study'])
      .gte('score', 4)
      .order('score', { ascending: false })
      .order('duration_seconds', { ascending: true })
      .order('completed_at', { ascending: false })
      .limit(45);

  const { data } = usePublicCache
    ? await queryPublicWithFallback(run)
    : await run(supabase);
  return (data as unknown as Attempt[]) || [];
}

export async function fetchQuizLeaderboard(
  quizId: string,
  minTotalQuestions = 0,
  usePublicCache = false,
  bypassCfCache = false,
): Promise<Attempt[]> {
  const rows = await fetchQuizLeaderboardRaw(quizId, usePublicCache, bypassCfCache);
  return pickTopUniqueLeaderboard(rows, 15, minTotalQuestions);
}

export function computeQuizPrintMeta(
  rawQuestions: Question[],
  isCambridgeExam: boolean,
  isEducationPsychQuiz: boolean,
  shortAnswerWeight?: number,
) {
  const hasTrueFalseQuestions = rawQuestions.some((q) => isTrueFalseQuestion(q));
  const hasMcqQuestions = rawQuestions.some((q) => isMcqQuestion(q));
  const hasMultiSelectQuestions = rawQuestions.some((q) => isMultiSelectQuestion(q));
  const hasShortAnswerQuestions = rawQuestions.some((q) => isShortAnswerQuestion(q));
  const hasDropdownQuestions = rawQuestions.some((q) => isDropdownMatchQuestion(q));
  const usesLinearPrintTrueFalse =
    isEducationPsychQuiz ||
    rawQuestions.some((q) => isTrueFalseQuestion(q) && q.options.length !== 4);

  const tfCounts = rawQuestions
    .filter((q) => isTrueFalseQuestion(q))
    .map((q) => q.options.length);
  const baseHint =
    tfCounts.length === 0
      ? 'mỗi ý a, b, c, d chọn Đúng hoặc Sai'
      : (() => {
          const minSub = Math.min(...tfCounts);
          const maxSub = Math.max(...tfCounts);
          if (maxSub <= 4) return 'mỗi ý a, b, c, d chọn Đúng hoặc Sai';
          if (minSub === maxSub) {
            return `mỗi câu ${maxSub} ý a–${getTrueFalseSubLabel(maxSub - 1)}, chọn Đúng hoặc Sai`;
          }
          return `mỗi câu ${minSub}–${maxSub} ý, chọn Đúng hoặc Sai`;
        })();
  const tfHeaderHint = usesLinearPrintTrueFalse
    ? `${baseHint}; chấm đều theo từng ý (không theo bậc thang THPT)`
    : baseHint;

  const rawMcqCount = rawQuestions.filter((q) => isMcqQuestion(q)).length;
  const rawMultiCount = rawQuestions.filter((q) => isMultiSelectQuestion(q)).length;
  const rawTfCount = rawQuestions.filter((q) => isTrueFalseQuestion(q)).length;
  const rawShortCount = rawQuestions.filter((q) => isShortAnswerQuestion(q)).length;
  const rawDropdownCount = rawQuestions.filter((q) => isDropdownMatchQuestion(q)).length;
  const printPartPoints = computeFivePartScalePointsFromQuestions(rawQuestions, {
    shortAnswerWeight,
  });
  const printOrderedQuestions = orderPoolByPartAndShuffle(rawQuestions, false, {
    isEnglish: isCambridgeExam,
  });
  const omrMcqCount = Math.min(rawMcqCount, OMR_MAX_QUESTIONS);
  const omrMultiCount = Math.min(rawMultiCount, Math.max(0, OMR_MAX_QUESTIONS - omrMcqCount));
  const omrTfCount = Math.min(rawTfCount, OMR_MAX_TF_QUESTIONS);
  const omrShortCount = Math.min(rawShortCount, OMR_MAX_SHORT_QUESTIONS);
  const omrDropdownCount = Math.min(rawDropdownCount, OMR_MAX_DROPDOWN_QUESTIONS);
  const omrMultiOptionCounts = printOrderedQuestions
    .filter((q) => isMultiSelectQuestion(q))
    .slice(0, omrMultiCount)
    .map((q) => Math.max(4, Math.min(6, q.options?.length || 4)));
  const omrDropdownSpecs = printOrderedQuestions
    .filter((q) => isDropdownMatchQuestion(q))
    .slice(0, OMR_MAX_DROPDOWN_QUESTIONS)
    .map((q) => {
      const items = getNormalizedMatchItems(q);
      const { bank } = buildDropdownPrintBank(items);
      return {
        subCount: Math.max(2, Math.min(6, items.length || 2)),
        choiceCount: Math.max(2, Math.min(9, bank.length || 2)),
      };
    });
  const omrTfStatementCounts = printOrderedQuestions
    .filter((q) => isTrueFalseQuestion(q))
    .slice(0, OMR_MAX_TF_QUESTIONS)
    .map((q) => Math.max(2, Math.min(10, q.options.length)));
  const omrShortWarnings = getOmrShortAnswerWarnings(printOrderedQuestions);
  const activePrintPartsCount =
    (hasMcqQuestions ? 1 : 0) +
    (hasMultiSelectQuestions ? 1 : 0) +
    (hasTrueFalseQuestions ? 1 : 0) +
    (hasShortAnswerQuestions ? 1 : 0) +
    (hasDropdownQuestions ? 1 : 0);
  const isMixedPrintFormat = activePrintPartsCount >= 2;
  const isLegacyThreePartPrint = !hasMultiSelectQuestions && !hasDropdownQuestions;

  return {
    hasTrueFalseQuestions,
    hasMcqQuestions,
    hasMultiSelectQuestions,
    hasShortAnswerQuestions,
    hasDropdownQuestions,
    tfHeaderHint,
    printPartPoints,
    printOrderedQuestions,
    omrMcqCount,
    omrMultiCount,
    omrTfCount,
    omrShortCount,
    omrDropdownCount,
    omrMultiOptionCounts,
    omrDropdownSpecs,
    omrTfStatementCounts,
    omrShortWarnings,
    isMixedPrintFormat,
    isLegacyThreePartPrint,
  };
}

export interface LoadedQuizBundle {
  quiz: Quiz | null;
  questions: Question[];
  lockedCollectionInfo: { id: string; title: string; price_vnd: number } | null;
  leaderboard: Attempt[];
  ratings: QuizRating[];
  userProgress: UserQuizProgress | null;
  hasUserAttempted: boolean;
  pendingDraft: QuizDraft | null;
  wrongQuestionIds: Set<string>;
  openReportsCount: number;
}

export async function loadQuizBundle(params: {
  quizId: string;
  userId?: string;
  isAdmin: boolean;
}): Promise<LoadedQuizBundle> {
  const { quizId: currentQuizId, userId, isAdmin } = params;
  const cdnBundle = await fetchFromR2Cdn<{ quiz: Quiz; questions: Question[] }>(
    `quizzes/${currentQuizId}.json`,
  );

  let loadedQuiz: Quiz | null = cdnBundle?.quiz ?? null;
  if (!loadedQuiz) {
    const runQuizMeta = (client: typeof supabase) =>
      client
        .from('quizzes')
        .select(
          'id, course_id, title, description, author_id, visibility, share_code, time_limit_minutes, shuffle_questions, shuffle_options, source_type, difficulty, language, purpose, is_official, is_archived, is_author_featured, created_at, updated_at, course:courses(id, code, name, category, icon, color, is_official, school), author:profiles!quizzes_author_id_fkey(id, full_name, student_class, faculty, school, avatar_url)',
        )
        .eq('id', currentQuizId)
        .maybeSingle();

    let qRes = await queryPublicWithFallback(runQuizMeta);
    if (!qRes.data && userId) {
      if (isCfPrimaryActive()) {
        const editRes = await cfContent.getQuizForEdit(currentQuizId).catch(() => null);
        if (editRes?.quiz) {
          qRes = { data: editRes.quiz as unknown as typeof qRes.data, error: null } as typeof qRes;
        }
      }
      if (!qRes.data) {
        qRes = await runQuizMeta(supabase);
      }
    }
    loadedQuiz = (qRes.data as unknown as Quiz) || null;
  }

  if (!loadedQuiz) {
    return {
      quiz: null,
      questions: [],
      lockedCollectionInfo: null,
      leaderboard: [],
      ratings: [],
      userProgress: null,
      hasUserAttempted: false,
      pendingDraft: null,
      wrongQuestionIds: new Set(),
      openReportsCount: 0,
    };
  }

  const cfPrimary = isCfPrimaryActive();
  const isRecentlyUpdated =
    Boolean(loadedQuiz.updated_at) &&
    Date.now() - new Date(loadedQuiz.updated_at).getTime() < 5 * 60 * 1000;
  const usePublicCache = loadedQuiz.visibility === 'public' && !isRecentlyUpdated;
  const hasMatchingCdnQuestions =
    Array.isArray(cdnBundle?.questions) &&
    cdnBundle.questions.length > 0 &&
    (!loadedQuiz.updated_at || cdnBundle?.quiz?.updated_at === loadedQuiz.updated_at);

  const QUESTION_COLS =
    'id, quiz_id, question_type, passage, content, options, option_images, correct_index, correct_indices, tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index, created_at';
  const LEGACY_QUESTION_COLS =
    'id, quiz_id, question_type, passage, content, options, correct_index, correct_indices, tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index, created_at';

  const runQuestions = (client: typeof supabase) =>
    client
      .from('questions')
      .select((client === supabase ? LEGACY_QUESTION_COLS : QUESTION_COLS) as '*')
      .eq('quiz_id', currentQuizId)
      .order('order_index');
  const runRatings = (client: typeof supabase) =>
    client
      .from('quiz_ratings')
      .select(
        'quiz_id, user_id, rating, comment, created_at, updated_at, profile:profiles(id, full_name, student_class, avatar_url)',
      )
      .eq('quiz_id', currentQuizId)
      .order('updated_at', { ascending: false })
      .limit(50);

  const loadQuestionsPromise = (async (): Promise<Question[]> => {
    let result: Question[] = [];
    if (usePublicCache && hasMatchingCdnQuestions) {
      result = cdnBundle!.questions;
    } else if (usePublicCache) {
      result = await fetchWithCache<Question[]>(
        `quiz:questions:${currentQuizId}:${loadedQuiz.updated_at || 'v0'}`,
        async () => {
          const res = await queryPublicWithFallback(runQuestions);
          if (res.error) throw res.error;
          return (res.data as Question[]) || [];
        },
        { ttlMs: 30 * 60 * 1000, persist: true },
      );
    } else if (cfPrimary) {
      try {
        const freshRows = await fetchPublicQuestionsFromWorkerFresh<Question>(
          currentQuizId,
          QUESTION_COLS,
          loadedQuiz.updated_at || String(Date.now()),
        );
        result = freshRows;
      } catch {
        result = [];
      }
      if (result.length === 0) {
        const pubRes = await queryPublicWithFallback(runQuestions);
        if (!pubRes.error && Array.isArray(pubRes.data)) {
          result = pubRes.data as Question[];
        }
      }
      if (result.length === 0 && hasMatchingCdnQuestions) {
        result = cdnBundle!.questions;
      }
    } else {
      const res = await runQuestions(supabase);
      result = (res.data as Question[]) || [];
    }

    if (
      result.length === 0 &&
      cfPrimary &&
      userId &&
      (loadedQuiz.author_id === userId || isAdmin)
    ) {
      const editRes = await cfContent.getQuizForEdit(currentQuizId).catch(() => null);
      if (editRes && Array.isArray(editRes.questions) && editRes.questions.length > 0) {
        invalidateCache(`quiz:questions:${currentQuizId}:`);
        result = editRes.questions;
      }
    }

    if (result.length === 0 && userId) {
      const authRes = await runQuestions(supabase);
      if (!authRes.error && Array.isArray(authRes.data) && authRes.data.length > 0) {
        invalidateCache(`quiz:questions:${currentQuizId}:`);
        result = authRes.data as Question[];
      }
    }

    if (
      result.length === 0 &&
      Array.isArray(cdnBundle?.questions) &&
      cdnBundle.questions.length > 0
    ) {
      result = cdnBundle.questions;
    }
    return result;
  })();

  const [qs, lbRawRows, ratingsRes, myAttRes] = await Promise.all([
    loadQuestionsPromise,
    fetchQuizLeaderboardRaw(currentQuizId, usePublicCache || cfPrimary, isRecentlyUpdated),
    usePublicCache || cfPrimary ? queryPublicWithFallback(runRatings) : runRatings(supabase),
    userId
      ? isCfPrimaryActive()
        ? cfAttempts
            .list({ quizId: currentQuizId, limit: 50, modes: ['exam', 'study'] })
            .then((data) => ({ data }))
            .catch(() => ({ data: null }))
        : supabase
            .from('attempts')
            .select('quiz_id, score, mode, completed_at')
            .eq('quiz_id', currentQuizId)
            .eq('user_id', userId)
            .in('mode', ['exam', 'study'])
            .order('completed_at', { ascending: false })
            .limit(50)
      : Promise.resolve({ data: null }),
  ]);

  const effectiveAttemptCount = Math.max(
    Number(loadedQuiz.attempt_count ?? 0),
    lbRawRows.length,
  );
  const finalQuiz =
    effectiveAttemptCount !== Number(loadedQuiz.attempt_count ?? 0)
      ? { ...loadedQuiz, attempt_count: effectiveAttemptCount }
      : loadedQuiz;

  let lockedCollectionInfo: { id: string; title: string; price_vnd: number } | null = null;
  if (qs.length === 0) {
    try {
      const [pubCols, unlocked] = await Promise.all([
        fetchPublicCollections(),
        userId ? fetchMyUnlockedCollectionIds(userId) : Promise.resolve(new Set<string>()),
      ]);
      for (const col of pubCols) {
        const idx = (col.items ?? []).findIndex((it) => it.quiz_id === currentQuizId);
        if (idx >= 0) {
          const locked = isCollectionQuizLocked({
            collection: col,
            index: idx,
            isUnlocked: unlocked.has(col.id),
            isAdmin,
            currentUserId: userId,
          });
          if (locked) {
            lockedCollectionInfo = {
              id: col.id,
              title: col.title,
              price_vnd: Math.max(0, Number(col.price_vnd ?? 0)),
            };
            break;
          }
        }
      }
    } catch {
      lockedCollectionInfo = null;
    }
  }

  const progressRows = userId
    ? ((myAttRes.data as Array<{
        quiz_id: string;
        score: number;
        mode?: string | null;
        completed_at: string;
      }> | null) ?? [])
    : getGuestAttempts().filter((a) => a.quiz_id === currentQuizId);
  const userProgress = aggregateUserQuizProgress(progressRows)[currentQuizId] ?? null;

  let pendingDraft: QuizDraft | null = null;
  if (qs.length > 0) {
    const saved = await resolveLatestQuizDraft(currentQuizId, userId);
    if (saved && saved.questionOrders.length > 0) {
      const qMap = new Set(qs.map((item) => item.id));
      const validCount = saved.questionOrders.filter((o) => qMap.has(o.id)).length;
      if (validCount > 0) {
        pendingDraft = saved;
      } else {
        void clearAllQuizDraft(currentQuizId, userId);
      }
    }
  }

  let wrongQuestionIds = new Set<string>();
  let openReportsCount = 0;

  if (userId && qs.length > 0 && finalQuiz.id) {
    const qIds = qs.map((q) => q.id);
    try {
      wrongQuestionIds = await fetchQuizWrongQuestionIds(userId, finalQuiz.id);
    } catch {
      wrongQuestionIds = new Set();
    }

    if (finalQuiz.author_id === userId) {
      if (isCfPrimaryActive()) {
        const byQuiz = await cfReports.getMyOpenCounts().catch(() => ({} as Record<string, number>));
        openReportsCount = byQuiz[finalQuiz.id] ?? 0;
      } else {
        const { count } = await supabase
          .from('question_reports')
          .select('*', { count: 'exact', head: true })
          .in('question_id', qIds)
          .eq('status', 'open');
        openReportsCount = count || 0;
      }
    }
  } else if (!userId && finalQuiz.id && qs.length > 0) {
    wrongQuestionIds = getGuestWrongQuestionIds(finalQuiz.id);
  }

  return {
    quiz: finalQuiz,
    questions: qs,
    lockedCollectionInfo,
    leaderboard: pickTopUniqueLeaderboard(lbRawRows, 15, qs.length),
    ratings: (ratingsRes.data as unknown as QuizRating[]) || [],
    userProgress,
    hasUserAttempted: Boolean(userProgress && userProgress.userAttempts > 0),
    pendingDraft,
    wrongQuestionIds,
    openReportsCount,
  };
}

export async function persistQuizSubmission(params: {
  quiz: Quiz | null;
  userId?: string;
  mode: QuizMode;
  sessionQuestions: PreparedQuestion[];
  rawQuestionsCount: number;
  answers: Record<string, number>;
  tfAnswers: Record<string, TrueFalseSelectionTuple>;
  shortAnswers: Record<string, string>;
  multiSelectAnswers: Record<string, number[]>;
  dropdownMatchAnswers: Record<string, Record<string, string>>;
  writingGrades?: Record<string, WritingGradeResult>;
  scoreOutOf10: number;
  correctCount: number;
  elapsedSeconds: number;
  finalTabSwitches: number;
  isEducationPsychQuiz: boolean;
  isMatrixTheoryQuiz: boolean;
  isThptMathQuiz: boolean;
  activeShortAnswerWeight: number;
  fallbackLeaderboard: Attempt[];
  onWrongTransition: (
    updates: Array<{ questionId: string; action: ReturnType<typeof resolveWrongBankTransition> }>,
  ) => void;
  onUserAttemptSaved: () => void;
}): Promise<{
  saveSyncWarning: string | null;
  nextLeaderboard?: Attempt[];
  savedAttemptId?: string;
}> {
  const {
    quiz,
    userId,
    mode,
    sessionQuestions,
    rawQuestionsCount,
    answers,
    tfAnswers,
    shortAnswers,
    multiSelectAnswers,
    dropdownMatchAnswers,
    writingGrades = {},
    scoreOutOf10,
    correctCount,
    elapsedSeconds,
    finalTabSwitches,
    isEducationPsychQuiz,
    isMatrixTheoryQuiz,
    isThptMathQuiz,
    activeShortAnswerWeight,
    fallbackLeaderboard,
    onWrongTransition,
    onUserAttemptSaved,
  } = params;

  const evaluatedList = sessionQuestions.map((q) => ({
    q,
    evalRes: evaluateQuestionResult(
      q,
      {
        selectedIndex: answers[q.id] ?? null,
        selectedIndices: multiSelectAnswers[q.id] ?? null,
        tfSelected: tfAnswers[q.id] ?? null,
        shortAnswerText: shortAnswers[q.id] ?? null,
        matchAnswers: dropdownMatchAnswers[q.id] ?? null,
        writingGrade: writingGrades[q.id] ?? null,
      },
      {
        isEducationPsych: isEducationPsychQuiz,
        isMatrixTheory: isMatrixTheoryQuiz,
        isThptMath: isThptMathQuiz,
        shortAnswerWeight: activeShortAnswerWeight,
        writingGrades,
      },
    ),
  }));

  const emitWrongUpdates = () => {
    onWrongTransition(
      evaluatedList.map(({ q, evalRes }) => ({
        questionId: q.id,
        action: resolveWrongBankTransition(mode, evalRes.isFullyCorrect, evalRes.isAnsweredAny),
      })),
    );
  };

  if (userId && quiz) {
    const syncEntries = evaluatedList.map(({ q, evalRes }) => ({
      questionId: q.id,
      quizId: quiz.id,
      isCorrect: evalRes.isFullyCorrect,
      isAnswered: evalRes.isAnsweredAny,
    }));

    const answerPayloads = evaluatedList.map(({ q, evalRes }) => {
      const isTf = isTrueFalseQuestion(q);
      const isShort = isShortAnswerQuestion(q);
      const isMulti = isMultiSelectQuestion(q);
      const isDropdown = isDropdownMatchQuestion(q);
      const isWriting = isWritingQuestion(q);
      const wGrade = isWriting ? writingGrades[q.id] : undefined;
      return {
        question_id: q.id,
        selected_index:
          isTf || isShort || isMulti || isDropdown || isWriting ? null : (answers[q.id] ?? null),
        selected_indices: isMulti ? (multiSelectAnswers[q.id] ?? []) : null,
        tf_selected: isTf
          ? normalizeTrueFalseSelection(tfAnswers[q.id], q.options.length)
          : null,
        short_answer_text: isWriting
          ? (shortAnswers[q.id] ?? null)
          : isShort
            ? (shortAnswers[q.id]?.trim() || null)
            : null,
        match_answers: isWriting
          ? wGrade
            ? wrapWritingGradeForStorage(wGrade)
            : null
          : isDropdown
            ? (dropdownMatchAnswers[q.id] ?? {})
            : null,
        earned_ratio: evalRes.earnedRatio,
        is_correct: evalRes.isFullyCorrect,
      };
    });

    let answersSaveFailed = false;
    let savedAttemptId: string | undefined;
    if (isCfPrimaryActive()) {
      try {
        const cfSaved = await cfAttempts.saveWithAnswers({
          quiz_id: quiz.id,
          mode,
          score: scoreOutOf10,
          correct_count: correctCount,
          total_questions: sessionQuestions.length,
          duration_seconds: elapsedSeconds,
          tab_switch_count: finalTabSwitches,
          answers: answerPayloads,
        });
        savedAttemptId = cfSaved?.id;
        onUserAttemptSaved();
      } catch {
        answersSaveFailed = true;
      }
    } else {
      const { data: attemptRow, error: aErr } = await supabase
        .from('attempts')
        .insert({
          quiz_id: quiz.id,
          user_id: userId,
          mode,
          score: scoreOutOf10,
          correct_count: correctCount,
          total_questions: sessionQuestions.length,
          duration_seconds: elapsedSeconds,
          tab_switch_count: finalTabSwitches,
        })
        .select('id')
        .single();

      if (aErr || !attemptRow) {
        answersSaveFailed = true;
      } else {
        savedAttemptId = attemptRow.id;
        onUserAttemptSaved();
        const answerRows = answerPayloads.map((row) => ({
          attempt_id: attemptRow.id,
          ...row,
        }));
        let { error: ansErr } = await supabase.from('attempt_answers').insert(answerRows);
        if (ansErr) {
          const retryRes = await supabase.from('attempt_answers').insert(answerRows);
          ansErr = retryRes.error;
        }
        if (ansErr) {
          answersSaveFailed = true;
        }
      }
    }

    let wrongBankFailed = false;
    try {
      await syncUserWrongBankBatch({
        userId,
        entries: syncEntries,
        mode,
      });
      emitWrongUpdates();
    } catch {
      wrongBankFailed = true;
    }

    let saveSyncWarning: string | null = null;
    if (answersSaveFailed && wrongBankFailed) {
      saveSyncWarning =
        'Không thể lưu kết quả bài làm và cập nhật Ngân hàng câu sai lên máy chủ. Vui lòng kiểm tra kết nối mạng.';
    } else if (answersSaveFailed) {
      saveSyncWarning =
        'Đã cập nhật Ngân hàng câu sai nhưng chưa lưu được chi tiết bài làm vào Lịch sử.';
    } else if (wrongBankFailed) {
      saveSyncWarning = 'Đã lưu lịch sử bài làm nhưng chưa đồng bộ được vào Ngân hàng câu sai.';
    }

    invalidateCache('leaderboard:');
    invalidateCache('dashboard:');
    invalidateCache('user-progress:');

    const lbRows = await fetchQuizLeaderboard(
      quiz.id,
      rawQuestionsCount,
      quiz.visibility === 'public',
      true,
    ).catch(() => fallbackLeaderboard);

    return { saveSyncWarning, nextLeaderboard: lbRows, savedAttemptId };
  }

  if (quiz) {
    saveGuestAttempt(
      {
        quiz_id: quiz.id,
        quiz_title: quiz.title,
        course_id: quiz.course?.id ?? quiz.course_id ?? null,
        course_code: quiz.course?.code,
        course_name: quiz.course?.name || 'Khác',
        course_category: quiz.course?.category,
        mode,
        score: scoreOutOf10,
        correct_count: correctCount,
        total_questions: sessionQuestions.length,
        duration_seconds: elapsedSeconds,
        tab_switch_count: finalTabSwitches,
        answers: evaluatedList.map(({ q, evalRes }) => {
          const isTf = isTrueFalseQuestion(q);
          const isShort = isShortAnswerQuestion(q);
          const isWriting = isWritingQuestion(q);
          const wGrade = isWriting ? writingGrades[q.id] : undefined;
          return {
            question_id: q.id,
            selected_index: isTf || isShort || isWriting ? null : (answers[q.id] ?? null),
            tf_selected: isTf
              ? normalizeTrueFalseSelection(tfAnswers[q.id], q.options.length)
              : null,
            short_answer_text: isWriting
              ? (shortAnswers[q.id] ?? null)
              : isShort
                ? (shortAnswers[q.id]?.trim() || null)
                : null,
            match_answers: isWriting && wGrade ? wrapWritingGradeForStorage(wGrade) : null,
            earned_ratio: evalRes.earnedRatio,
            is_correct: evalRes.isFullyCorrect,
            is_answered: evalRes.isAnsweredAny,
          };
        }),
      },
      { syncMode: mode },
    );

    emitWrongUpdates();
  }

  return { saveSyncWarning: null };
}
