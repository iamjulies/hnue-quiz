import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Link,
  useBlocker,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  EyeOff,
  Flag,
  HelpCircle,
  Lock,
  LockOpen,
  LogIn,
  PauseCircle,
  Play,
  Trophy,
  X,
} from 'lucide-react';
import {
  fetchFromR2Cdn,
  fetchPublicQuestionsFromWorkerFresh,
  queryPublicWithFallback,
  supabase,
  syncRecordToD1,
} from '../lib/supabase';
import {
  beaconLeaveLiveQuiz,
  cfAttempts,
  cfContent,
  cfReports,
  getOrCreateLiveQuizSessionId,
  isCfPrimaryActive,
  pingLiveQuizActivity,
} from '../lib/cfDataApi';
import { useAuth } from '../lib/auth';
import { isAdminEmail } from '../lib/admin';
import {
  formatGradeLevelLabel,
  getBrandConfig,
  isCourseThpt,
  useStudyTrack,
} from '../lib/studyTrack';
import { formatVnd } from '../lib/donations';
import { fetchMyUnlockedCollectionIds } from '../lib/collectionOrders';
import { fetchPublicCollections, isCollectionQuizLocked } from '../lib/quizCollections';
import { usePageMeta } from '../lib/pageMeta';
import {
  getOmrShortAnswerWarnings,
  OMR_MAX_QUESTIONS,
  OMR_MAX_SHORT_QUESTIONS,
  OMR_MAX_DROPDOWN_QUESTIONS,
  OMR_MAX_TF_QUESTIONS,
} from '../lib/omrSpec';
import { fetchWithCache, invalidateCache, loadSWR } from '../lib/cache';
import {
  BOOKMARKS_CHANGED_EVENT,
  fetchBookmarkIds,
  getBookmarkCacheKey,
  toggleQuizBookmark,
} from '../lib/bookmarks';
import { useQuizSession } from '../lib/quizSession';
import { usePresence } from '../lib/presence';
import { getGuestAttempts, getGuestWrongQuestionIds, saveGuestAttempt } from '../lib/guestStorage';
import { applyQuizHypeState, canQuizBeHyped, toggleQuizAuthorHype } from '../lib/quizHype';
import { aggregateUserQuizProgress, type UserQuizProgress } from '../lib/userQuizProgress';
import {
  fetchQuizWrongQuestionIds,
  resolveWrongBankTransition,
  syncUserWrongBankBatch,
} from '../lib/wrongBank';
import { launchCelebrationFireworks } from '../lib/celebration';
import { playCelebration, playCorrect, playTap, playWrong } from '../lib/sfx';
import { isEnglishQuizContext, isMatrixCourseContext } from '../lib/ai';
import {
  buildDropdownPrintBank,
  getPrintPartHeaderLabel,
  printWithKatexReady,
  sanitizeFileTitle,
} from '../lib/print';
import {
  computeFivePartScalePointsFromQuestions,
  computePartScalePoints,
  createEmptyTrueFalseSelection,
  evaluateQuestionResult,
  formatPoints,
  formatShortAnswerKey,
  formatTrueFalseKeySummary,
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
  getTrueFalseSubLabel,
  isDropdownMatchQuestion,
  isEducationPsychCourseContext,
  isMatrixTheoryCourseContext,
  isMcqQuestion,
  isMultiSelectQuestion,
  isShortAnswerQuestion,
  isThptCourseContext,
  isThptMathCourseContext,
  isTrueFalseQuestion,
  normalizeTrueFalseSelection,
  orderQuestionsByPartAndShuffle,
  shuffleArray,
  summarizeSessionResults,
} from '../lib/scoring';
import type {
  Attempt,
  Question,
  Quiz,
  QuizMode,
  QuizRating,
  TrueFalseSelectionTuple,
} from '../types/database';
import { MathChemRenderer } from '../components/MathChemRenderer';
import {
  HighlightableContent,
  mergeHighlightIntervals,
  type HighlightColor,
  type TextHighlight,
} from '../components/HighlightableContent';

function shouldCenterPrintOption(opt: string): boolean {
  return /\\begin\{(?:pmatrix|bmatrix|vmatrix|matrix|Bmatrix|Vmatrix)\}|\\(?:d|c)?frac\{/.test(opt);
}

const REDUNDANT_QUESTION_PREFIX_RE =
  /^\s*(?:\*{1,2}|_{1,2})?\s*(?:Question|Câu)\s*(?:\(\s*\d+\s*\)|#?\d+)\s*[:.)\-–—]+\s*(?:\*{1,2}|_{1,2})?\s*/i;

function formatPrintQuestionContent(content: string): {
  showNumberLabel: boolean;
  cleanContent: string;
} {
  const stripped = content.replace(REDUNDANT_QUESTION_PREFIX_RE, '').trimStart();
  if (stripped !== content && stripped.length === 0) {
    return { showNumberLabel: false, cleanContent: content };
  }
  return {
    showNumberLabel: true,
    cleanContent: stripped !== content ? stripped : content,
  };
}

function isBetterLeaderboardAttempt(candidate: Attempt, current: Attempt): boolean {
  const scoreDiff = Number(candidate.score) - Number(current.score);
  if (scoreDiff !== 0) return scoreDiff > 0;
  const durDiff = (candidate.duration_seconds ?? 0) - (current.duration_seconds ?? 0);
  if (durDiff !== 0) return durDiff < 0;
  return new Date(candidate.completed_at).getTime() > new Date(current.completed_at).getTime();
}

function pickTopUniqueLeaderboard(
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

async function fetchQuizLeaderboardRaw(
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

async function fetchQuizLeaderboard(
  quizId: string,
  minTotalQuestions = 0,
  usePublicCache = false,
  bypassCfCache = false,
): Promise<Attempt[]> {
  const rows = await fetchQuizLeaderboardRaw(quizId, usePublicCache, bypassCfCache);
  return pickTopUniqueLeaderboard(rows, 15, minTotalQuestions);
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    el.isContentEditable
  );
}
import { generateQuizQrDataUrl, QuizQrModal } from '../components/QuizQrModal';
import { generateOmrQrDataUrl, OmrAnswerSheet } from '../components/OmrAnswerSheet';
import { QuizIntroView } from '../components/quiz/QuizIntroView';
import { QuizQuestionCard } from '../components/quiz/QuizQuestionCard';
import { QuizSidebarNav } from '../components/quiz/QuizSidebarNav';
import { QuizResultView } from '../components/quiz/QuizResultView';
import {
  clearAllQuizDraft,
  countDraftAnswered,
  resolveLatestQuizDraft,
  saveLocalQuizDraft,
  upsertCloudQuizDraft,
} from '../lib/quizDrafts';
import {
  fetchBookmarkedQuestionIds,
  QUESTION_BOOKMARKS_CHANGED_EVENT,
  toggleQuestionBookmark,
} from '../lib/questionBookmarks';
import {
  formatDuration,
  formatPassageScope,
  getPassageRangeAtIndex,
  isShortOrMediumPassage,
  type PreparedQuestion,
  type QuizDraft,
} from '../components/quiz/quizUtils';

function orderPoolByPartAndShuffle(
  pool: Question[],
  shuffle: boolean,
  options?: { isEnglish?: boolean; referencePool?: ReadonlyArray<Question> },
): Question[] {
  return orderQuestionsByPartAndShuffle(pool, shuffle, options);
}

  const GUEST_AUTH_PROMPT_DISMISSED_KEY = 'hnue-guest-auth-prompt-dismissed';

function isGuestAuthPromptDismissed(): boolean {
  try {
    return sessionStorage.getItem(GUEST_AUTH_PROMPT_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function dismissGuestAuthPromptForSession(): void {
  try {
    sessionStorage.setItem(GUEST_AUTH_PROMPT_DISMISSED_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

export const QuizPage: React.FC = () => {
  const { quizId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const autoPrintedRef = useRef(false);
  const location = useLocation();
  const { user } = useAuth();
  const { setSession, clearSession } = useQuizSession();
  const { setActiveQuizActivity } = usePresence();

  const { isThpt: trackIsThpt } = useStudyTrack();
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const effectiveIsThpt = trackIsThpt || isCourseThpt(quiz?.course);
  const activeBrand = getBrandConfig(effectiveIsThpt ? 'thpt' : 'university');
  usePageMeta(
    quiz ? `${quiz.title} - ${activeBrand.name}` : undefined,
    quiz
      ? `Ôn thi và làm đề ${quiz.title}${quiz.course?.name ? ` (${quiz.course.name})` : ''} miễn phí trên ${activeBrand.name}.`
      : undefined,
  );
  const [rawQuestions, setRawQuestions] = useState<Question[]>([]);
  const [leaderboard, setLeaderboard] = useState<Attempt[]>([]);
  const [wrongQuestionIds, setWrongQuestionIds] = useState<Set<string>>(new Set());
  const [openReportsCount, setOpenReportsCount] = useState(0);
  const [ratings, setRatings] = useState<QuizRating[]>([]);
  const [hasUserAttempted, setHasUserAttempted] = useState(false);
  const [userQuizProgress, setUserQuizProgress] = useState<UserQuizProgress | null>(null);
  const [togglingHype, setTogglingHype] = useState(false);
  const [deletingQuiz, setDeletingQuiz] = useState(false);
  const [loading, setLoading] = useState(true);

  // Quiz session state
  const [phase, setPhase] = useState<'lobby' | 'running' | 'result'>('lobby');
  const [mode, setMode] = useState<QuizMode>('exam');
  const [sessionQuestions, setSessionQuestions] = useState<PreparedQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  /** Map questionId -> selected ORIGINAL option index */
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [tfAnswers, setTfAnswers] = useState<Record<string, TrueFalseSelectionTuple>>({});
  const [checkedTfMap, setCheckedTfMap] = useState<Record<string, boolean>>({});
  const [shortAnswers, setShortAnswers] = useState<Record<string, string>>({});
  const [checkedShortMap, setCheckedShortMap] = useState<Record<string, boolean>>({});
  const [multiSelectAnswers, setMultiSelectAnswers] = useState<Record<string, number[]>>({});
  const [checkedMultiMap, setCheckedMultiMap] = useState<Record<string, boolean>>({});
  const [dropdownMatchAnswers, setDropdownMatchAnswers] = useState<Record<string, Record<string, string>>>({});
  const [checkedDropdownMap, setCheckedDropdownMap] = useState<Record<string, boolean>>({});
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [tabWarning, setTabWarning] = useState<string | null>(null);
  const [pendingDraft, setPendingDraft] = useState<QuizDraft | null>(null);
  const [pendingDraftConflictMode, setPendingDraftConflictMode] = useState<'exam' | 'study' | null>(
    null,
  );
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [pendingGuestMode, setPendingGuestMode] = useState<'exam' | 'study' | null>(null);
  const [skipGuestPromptSession, setSkipGuestPromptSession] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saveSyncWarning, setSaveSyncWarning] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [printQrDataUrl, setPrintQrDataUrl] = useState('');
  const autoSaveTimerRef = useRef<number | null>(null);
  const latestDraftRef = useRef<QuizDraft | null>(null);
  const isSubmittedRef = useRef(false);
  const celebratedResultRef = useRef(false);
  const celebrationCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!quiz?.id) {
      setPrintQrDataUrl('');
      setOmrQrDataUrl('');
      return;
    }
    setOmrQrDataUrl('');
    let active = true;
    generateQuizQrDataUrl(quiz.id, 400, '#000000')
      .then((url) => {
        if (active) setPrintQrDataUrl(url);
      })
      .catch(() => {
        if (active) setPrintQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [quiz?.id]);
  const [bookmarked, setBookmarked] = useState(false);
  const [bookmarkedQuestionIds, setBookmarkedQuestionIds] = useState<Set<string>>(new Set());
  const [bookmarkBusy, setBookmarkBusy] = useState(false);
  const [showPrintMenu, setShowPrintMenu] = useState(false);
  const [printIncludeAnswers, setPrintIncludeAnswers] = useState(false);
  const [printIncludeOmr, setPrintIncludeOmr] = useState(false);
  const [printOmrOnly, setPrintOmrOnly] = useState(false);
  const [omrQrDataUrl, setOmrQrDataUrl] = useState('');
  const [preparingPrint, setPreparingPrint] = useState(false);
  const printMenuRef = useRef<HTMLDivElement | null>(null);
  const wasHiddenRef = useRef(false);

  // Highlighting, strikethrough & scratchpad state (per session)
  const [highlightsByKey, setHighlightsByKey] = useState<Record<string, TextHighlight[]>>({});
  const [highlightColor, setHighlightColor] = useState<HighlightColor>('yellow');
  const [eliminatedByQuestion, setEliminatedByQuestion] = useState<Record<string, number[]>>({});
  const [scratchpadText, setScratchpadText] = useState('');
  const [isScratchpadOpen, setIsScratchpadOpen] = useState(false);

  // Report modal/inline
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportSent, setReportSent] = useState<Record<string, boolean>>({});
  const [lockedCollectionInfo, setLockedCollectionInfo] = useState<{
    id: string;
    title: string;
    price_vnd: number;
  } | null>(null);

  useEffect(() => {
    if (!quizId) return;
    let active = true;

    const refreshBookmark = () => {
      void loadSWR<string[]>(
        getBookmarkCacheKey(user?.id),
        () => fetchBookmarkIds(user?.id),
        (ids) => setBookmarked(ids.includes(quizId)),
        { isActive: () => active },
      );
    };

    refreshBookmark();
    window.addEventListener(BOOKMARKS_CHANGED_EVENT, refreshBookmark);
    return () => {
      active = false;
      window.removeEventListener(BOOKMARKS_CHANGED_EVENT, refreshBookmark);
    };
  }, [quizId, user?.id]);

  useEffect(() => {
    let active = true;
    const loadQBookmarks = () => {
      fetchBookmarkedQuestionIds(user?.id)
        .then((ids) => {
          if (active) setBookmarkedQuestionIds(new Set(ids));
        })
        .catch(() => {});
    };
    loadQBookmarks();
    window.addEventListener(QUESTION_BOOKMARKS_CHANGED_EVENT, loadQBookmarks);
    return () => {
      active = false;
      window.removeEventListener(QUESTION_BOOKMARKS_CHANGED_EVENT, loadQBookmarks);
    };
  }, [user?.id]);

  const handleToggleQuestionBookmark = async (questionId: string) => {
    if (!quiz?.id) return;
    const currently = bookmarkedQuestionIds.has(questionId);
    setBookmarkedQuestionIds((prev) => {
      const next = new Set(prev);
      if (currently) next.delete(questionId);
      else next.add(questionId);
      return next;
    });
    try {
      await toggleQuestionBookmark({
        questionId,
        quizId: quiz.id,
        currentlyBookmarked: currently,
        userId: user?.id,
      });
    } catch {
      setBookmarkedQuestionIds((prev) => {
        const next = new Set(prev);
        if (currently) next.add(questionId);
        else next.delete(questionId);
        return next;
      });
    }
  };

  useEffect(() => {
    if (!showPrintMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (printMenuRef.current && !printMenuRef.current.contains(e.target as Node)) {
        setShowPrintMenu(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowPrintMenu(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showPrintMenu]);

  useEffect(() => {
    if (!quizId) return;
    const currentQuizId = quizId;
    let active = true;

    async function load() {
      setLoading(true);
      // Try R2 JSON CDN first (0 Supabase egress, 0 D1 reads, 0 Worker requests); fall back to Worker/Supabase
      const cdnBundle = await fetchFromR2Cdn<{ quiz: Quiz; questions: Question[] }>(
        `quizzes/${currentQuizId}.json`,
      );

      let loadedQuiz: Quiz | null = cdnBundle?.quiz ?? null;
      if (!loadedQuiz) {
        const runQuizMeta = (client: typeof supabase) =>
          client
            .from('quizzes')
            .select('id, course_id, title, description, author_id, visibility, share_code, time_limit_minutes, shuffle_questions, shuffle_options, source_type, difficulty, language, purpose, is_official, is_archived, is_author_featured, created_at, updated_at, course:courses(id, code, name, category, icon, color, is_official, school), author:profiles!quizzes_author_id_fkey(id, full_name, student_class, faculty, school, avatar_url)')
            .eq('id', currentQuizId)
            .maybeSingle();

        let qRes = await queryPublicWithFallback(runQuizMeta);
        if (!qRes.data && user) {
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

      if (!active) return;
      setQuiz(loadedQuiz);

      if (!loadedQuiz) {
        setRawQuestions([]);
        setLeaderboard([]);
        setRatings([]);
        setHasUserAttempted(false);
        setUserQuizProgress(null);
        setLoading(false);
        return;
      }

      const cfPrimary = isCfPrimaryActive();
      const isRecentlyUpdated =
        Boolean(loadedQuiz.updated_at) &&
        Date.now() - new Date(loadedQuiz.updated_at).getTime() < 5 * 60 * 1000;
      const usePublicCache =
        loadedQuiz.visibility === 'public' &&
        !isRecentlyUpdated;
      const hasMatchingCdnQuestions =
        Array.isArray(cdnBundle?.questions) &&
        cdnBundle.questions.length > 0 &&
        (!loadedQuiz.updated_at || cdnBundle?.quiz?.updated_at === loadedQuiz.updated_at);

      const QUESTION_COLS =
        'id, quiz_id, question_type, passage, content, options, correct_index, correct_indices, tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index, created_at';

      const runQuestions = (client: typeof supabase) =>
        client
          .from('questions')
          .select(QUESTION_COLS)
          .eq('quiz_id', currentQuizId)
          .order('order_index');
      const runRatings = (client: typeof supabase) =>
        client
          .from('quiz_ratings')
          .select('quiz_id, user_id, rating, comment, created_at, updated_at, profile:profiles(id, full_name, student_class, avatar_url)')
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
          // Never drop back to empty Supabase origin when recently updated or private under d1_primary:
          // Query Worker D1 fresh (cache-busted by updated_at) first; keep R2 bundle as fallback.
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

        // Author / Admin fallback for private or paid-collection quizzes on D1
        if (
          result.length === 0 &&
          cfPrimary &&
          user &&
          (loadedQuiz.author_id === user.id || isAdminEmail(user.email))
        ) {
          const editRes = await cfContent.getQuizForEdit(currentQuizId).catch(() => null);
          if (editRes && Array.isArray(editRes.questions) && editRes.questions.length > 0) {
            invalidateCache(`quiz:questions:${currentQuizId}:`);
            result = editRes.questions;
          }
        }

        // Authenticated fallback so buyers unlocked via collection_unlocks always receive questions
        if (result.length === 0 && user) {
          const authRes = await runQuestions(supabase);
          if (!authRes.error && Array.isArray(authRes.data) && authRes.data.length > 0) {
            invalidateCache(`quiz:questions:${currentQuizId}:`);
            result = authRes.data as Question[];
          }
        }

        // Final safety net: never return 0 questions if R2 already gave us valid questions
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
        user
          ? isCfPrimaryActive()
            ? cfAttempts
                .list({ quizId: currentQuizId, limit: 50, modes: ['exam', 'study'] })
                .then((data) => ({ data }))
                .catch(() => ({ data: null }))
            : supabase
                .from('attempts')
                .select('quiz_id, score, mode, completed_at')
                .eq('quiz_id', currentQuizId)
                .eq('user_id', user.id)
                .in('mode', ['exam', 'study'])
                .order('completed_at', { ascending: false })
                .limit(50)
          : Promise.resolve({ data: null }),
      ]);

      if (!active) return;
      const effectiveAttemptCount = Math.max(
        Number(loadedQuiz.attempt_count ?? 0),
        lbRawRows.length,
      );
      if (effectiveAttemptCount !== Number(loadedQuiz.attempt_count ?? 0)) {
        setQuiz((prev) =>
          prev ? { ...prev, attempt_count: effectiveAttemptCount } : prev,
        );
      }
      setRawQuestions(qs);
      if (qs.length === 0) {
        try {
          const [pubCols, unlocked] = await Promise.all([
            fetchPublicCollections(),
            user?.id ? fetchMyUnlockedCollectionIds(user.id) : Promise.resolve(new Set<string>()),
          ]);
          const isAdm = isAdminEmail(user?.email);
          let foundLocked: { id: string; title: string; price_vnd: number } | null = null;
          for (const col of pubCols) {
            const idx = (col.items ?? []).findIndex((it) => it.quiz_id === currentQuizId);
            if (idx >= 0) {
              const locked = isCollectionQuizLocked({
                collection: col,
                index: idx,
                isUnlocked: unlocked.has(col.id),
                isAdmin: isAdm,
                currentUserId: user?.id,
              });
              if (locked) {
                foundLocked = {
                  id: col.id,
                  title: col.title,
                  price_vnd: Math.max(0, Number(col.price_vnd ?? 0)),
                };
                break;
              }
            }
          }
          if (active) setLockedCollectionInfo(foundLocked);
        } catch {
          if (active) setLockedCollectionInfo(null);
        }
      } else {
        setLockedCollectionInfo(null);
      }
      setLeaderboard(pickTopUniqueLeaderboard(lbRawRows, 15, qs.length));
      setRatings((ratingsRes.data as unknown as QuizRating[]) || []);
      const progressRows = user
        ? ((myAttRes.data as Array<{
            quiz_id: string;
            score: number;
            mode?: string | null;
            completed_at: string;
          }> | null) ?? [])
        : getGuestAttempts().filter((a) => a.quiz_id === currentQuizId);
      const nextProgress = aggregateUserQuizProgress(progressRows)[currentQuizId] ?? null;
      setUserQuizProgress(nextProgress);
      setHasUserAttempted(Boolean(nextProgress && nextProgress.userAttempts > 0));

      if (quizId && qs.length > 0) {
        const saved = await resolveLatestQuizDraft(quizId, user?.id);
        if (!active) return;
        if (saved && saved.questionOrders.length > 0) {
          const qMap = new Set(qs.map((item) => item.id));
          const validCount = saved.questionOrders.filter((o) => qMap.has(o.id)).length;
          if (validCount > 0) {
            setPendingDraft(saved);
          } else {
            void clearAllQuizDraft(quizId, user?.id);
          }
        }
      }

      if (user && qs.length > 0 && loadedQuiz.id) {
        const qIds = qs.map((q) => q.id);
        try {
          const wrongSet = await fetchQuizWrongQuestionIds(user.id, loadedQuiz.id);
          if (active) setWrongQuestionIds(wrongSet);
        } catch {
          if (active) setWrongQuestionIds(new Set());
        }

        if (loadedQuiz.author_id === user.id) {
          if (isCfPrimaryActive()) {
            const byQuiz = await cfReports.getMyOpenCounts().catch(() => ({} as Record<string, number>));
            if (active) setOpenReportsCount(byQuiz[loadedQuiz.id] ?? 0);
          } else {
            const { count } = await supabase
              .from('question_reports')
              .select('*', { count: 'exact', head: true })
              .in('question_id', qIds)
              .eq('status', 'open');
            if (active) setOpenReportsCount(count || 0);
          }
        }
      } else if (!user && loadedQuiz.id && qs.length > 0) {
        if (active) setWrongQuestionIds(getGuestWrongQuestionIds(loadedQuiz.id));
      }

      setLoading(false);
    }

    load();
    return () => {
      active = false;
    };
  }, [quizId, user?.id]);

  // Timer effect when running
  useEffect(() => {
    if (phase !== 'running') return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      if (mode === 'exam') {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            window.clearInterval(timer);
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, mode]);

  // Auto-submit when timer hits 0 in exam mode
  useEffect(() => {
    if (phase === 'running' && mode === 'exam' && secondsLeft === 0 && elapsedSeconds > 0) {
      submitQuiz();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft, phase, mode]);

  // Warn user before leaving/reloading page while quiz is running
  useEffect(() => {
    if (phase !== 'running') return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [phase]);

  const allowRouteLeaveRef = useRef(false);
  useEffect(() => {
    if (phase !== 'running') {
      allowRouteLeaveRef.current = false;
    }
  }, [phase]);

  const leaveBlocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (allowRouteLeaveRef.current) return false;
    if (phase !== 'running') return false;
    return (
      currentLocation.pathname !== nextLocation.pathname ||
      currentLocation.search !== nextLocation.search
    );
  });

  useEffect(() => {
    if (leaveBlocker.state !== 'blocked') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        leaveBlocker.reset();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [leaveBlocker]);

  const buildCurrentDraftSnapshot = (): QuizDraft | null => {
    if (!quizId || sessionQuestions.length === 0) return null;
    return {
      quizId,
      mode,
      questionOrders: sessionQuestions.map((q) => ({ id: q.id, optionOrder: q.optionOrder })),
      currentIndex,
      answers,
      tfAnswers,
      checkedTfIds: Object.keys(checkedTfMap).filter((id) => checkedTfMap[id]),
      shortAnswers,
      checkedShortIds: Object.keys(checkedShortMap).filter((id) => checkedShortMap[id]),
      multiSelectAnswers,
      checkedMultiIds: Object.keys(checkedMultiMap).filter((id) => checkedMultiMap[id]),
      dropdownMatchAnswers,
      checkedDropdownIds: Object.keys(checkedDropdownMap).filter((id) => checkedDropdownMap[id]),
      flagged,
      secondsLeft,
      elapsedSeconds,
      tabSwitchCount,
      savedAt: new Date().toISOString(),
    };
  };

  // Auto-save progress draft to localStorage (instant) and keep latestDraftRef updated
  useEffect(() => {
    if (phase !== 'running' || isSubmittedRef.current || !quizId || sessionQuestions.length === 0) {
      latestDraftRef.current = null;
      return;
    }
    const snapshot = buildCurrentDraftSnapshot();
    if (!snapshot || countDraftAnswered(snapshot) <= 0) {
      latestDraftRef.current = null;
      return;
    }
    latestDraftRef.current = snapshot;
    saveLocalQuizDraft(snapshot);
  }, [
    phase,
    quizId,
    mode,
    sessionQuestions,
    currentIndex,
    answers,
    tfAnswers,
    checkedTfMap,
    shortAnswers,
    checkedShortMap,
    multiSelectAnswers,
    checkedMultiMap,
    dropdownMatchAnswers,
    checkedDropdownMap,
    flagged,
    secondsLeft,
    elapsedSeconds,
    tabSwitchCount,
  ]);

  const lastCloudSyncedAnsweredRef = useRef<number>(0);

  // Debounced cloud sync when answers change (localStorage saves immediately; DB syncs every 45s or on tab hide/pause/exit)
  useEffect(() => {
    if (phase !== 'running' || isSubmittedRef.current || !user?.id || !quizId || sessionQuestions.length === 0) return;
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }

    const draft = latestDraftRef.current;
    const answeredNow = draft ? countDraftAnswered(draft) : 0;
    if (answeredNow <= 0) return;

    autoSaveTimerRef.current = window.setTimeout(() => {
      if (
        !isSubmittedRef.current &&
        latestDraftRef.current &&
        countDraftAnswered(latestDraftRef.current) > 0
      ) {
        lastCloudSyncedAnsweredRef.current = countDraftAnswered(latestDraftRef.current);
        void upsertCloudQuizDraft(user.id, latestDraftRef.current);
      }
    }, 45000);
    return () => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [
    phase,
    user?.id,
    quizId,
    mode,
    sessionQuestions,
    answers,
    tfAnswers,
    checkedTfMap,
    shortAnswers,
    checkedShortMap,
    multiSelectAnswers,
    checkedMultiMap,
    dropdownMatchAnswers,
    checkedDropdownMap,
  ]);

  // Flush cloud draft when hiding tab or leaving page while running (only if not submitted & answered >= 1)
  useEffect(() => {
    if (phase !== 'running' || !user?.id) return;
    const handleFlush = () => {
      if (isSubmittedRef.current || !latestDraftRef.current) return;
      const cnt = countDraftAnswered(latestDraftRef.current);
      if (cnt <= 0) return;
      lastCloudSyncedAnsweredRef.current = cnt;
      void upsertCloudQuizDraft(user.id, latestDraftRef.current, { force: true });
    };
    const handleVisibilityFlush = () => {
      if (document.visibilityState === 'hidden') {
        handleFlush();
      }
    };
    window.addEventListener('pagehide', handleFlush);
    document.addEventListener('visibilitychange', handleVisibilityFlush);
    return () => {
      window.removeEventListener('pagehide', handleFlush);
      document.removeEventListener('visibilitychange', handleVisibilityFlush);
      handleFlush();
    };
  }, [phase, user?.id]);

  // Track tab switches / window minimization in exam mode
  useEffect(() => {
    if (phase !== 'running' || mode !== 'exam') {
      wasHiddenRef.current = false;
      return;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        wasHiddenRef.current = true;
        setTabSwitchCount((prev) => prev + 1);
      } else if (document.visibilityState === 'visible' && wasHiddenRef.current) {
        wasHiddenRef.current = false;
        setTabSwitchCount((latest) => {
          setTabWarning(
            `Phát hiện bạn vừa rời tab hoặc ẩn cửa sổ thi (tổng ${latest} lần). Số lần chuyển tab sẽ được lưu kèm kết quả.`,
          );
          return latest;
        });
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [phase, mode]);

  // Share running session status with Navbar for exam focus guard & Discord-style live presence
  useEffect(() => {
    setSession({
      active: phase === 'running',
      mode,
      quizTitle: quiz?.title,
    });
    if (phase === 'running' && quiz && quiz.visibility === 'public') {
      setActiveQuizActivity({
        id: quiz.id,
        title: quiz.title,
        courseCode: quiz.course?.code ?? null,
      });

      // Signed-in users track strictly via RealtimeHub WebSocket (instant cleanup on exit/close)
      if (user?.id) {
        return () => {
          setActiveQuizActivity(null);
        };
      }

      // Guests use lightweight HTTP ping (60s) + instant sendBeacon cleanup on pagehide
      const sessionId = getOrCreateLiveQuizSessionId();
      void pingLiveQuizActivity(sessionId, quiz.id);
      const pingTimer = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          void pingLiveQuizActivity(sessionId, quiz.id);
        }
      }, 60_000);
      const handlePageHide = () => {
        beaconLeaveLiveQuiz(sessionId);
      };
      window.addEventListener('pagehide', handlePageHide);

      return () => {
        window.clearInterval(pingTimer);
        window.removeEventListener('pagehide', handlePageHide);
        setActiveQuizActivity(null);
        void pingLiveQuizActivity(sessionId, null);
      };
    }
    setActiveQuizActivity(null);
    return undefined;
  }, [phase, mode, quiz, user?.id, setSession, setActiveQuizActivity]);

  useEffect(() => {
    return () => {
      clearSession();
      setActiveQuizActivity(null);
    };
  }, [clearSession, setActiveQuizActivity]);

  const flushCurrentQuizDraft = (): QuizDraft | null => {
    if (phase !== 'running') return null;
    const snapshot = buildCurrentDraftSnapshot();
    if (snapshot && countDraftAnswered(snapshot) > 0) {
      latestDraftRef.current = snapshot;
      saveLocalQuizDraft(snapshot);
      if (user?.id) {
        void upsertCloudQuizDraft(user.id, snapshot, { force: true });
      }
      return snapshot;
    }
    latestDraftRef.current = null;
    return null;
  };

  const handlePauseAndExit = () => {
    if (phase !== 'running' || !quizId || sessionQuestions.length === 0) return;
    const saved = flushCurrentQuizDraft();
    setPendingDraft(saved);
    setTabWarning(null);
    setPhase('lobby');
  };

  const handleConfirmLeaveRoute = () => {
    flushCurrentQuizDraft();
    allowRouteLeaveRef.current = true;
    if (leaveBlocker.state === 'blocked') {
      leaveBlocker.proceed();
    }
  };

  const restoreSavedDraft = () => {
    if (!pendingDraft || rawQuestions.length === 0) return;
    const byId = new Map(rawQuestions.map((q) => [q.id, q]));
    const restoredQuestions: PreparedQuestion[] = [];
    for (const item of pendingDraft.questionOrders) {
      const base = byId.get(item.id);
      if (!base) continue;
      const validOrder =
        isMcqQuestion(base) &&
        Array.isArray(item.optionOrder) &&
        item.optionOrder.length === base.options.length
          ? item.optionOrder
          : base.options.map((_, i) => i);
      restoredQuestions.push({ ...base, optionOrder: validOrder });
    }
    if (restoredQuestions.length === 0) {
      if (quizId) void clearAllQuizDraft(quizId, user?.id);
      setPendingDraft(null);
      return;
    }

    isSubmittedRef.current = false;
    setMode(pendingDraft.mode);
    setSessionQuestions(restoredQuestions);
    setCurrentIndex(Math.min(pendingDraft.currentIndex || 0, restoredQuestions.length - 1));
    setAnswers(pendingDraft.answers || {});
    const restoredTf: Record<string, TrueFalseSelectionTuple> = {};
    if (pendingDraft.tfAnswers) {
      for (const [qid, vals] of Object.entries(pendingDraft.tfAnswers)) {
        const matchedQ = restoredQuestions.find((item) => item.id === qid);
        restoredTf[qid] = normalizeTrueFalseSelection(vals, matchedQ?.options.length);
      }
    }
    setTfAnswers(restoredTf);
    const restoredChecked: Record<string, boolean> = {};
    for (const qid of pendingDraft.checkedTfIds || []) {
      restoredChecked[qid] = true;
    }
    setCheckedTfMap(restoredChecked);
    setShortAnswers(pendingDraft.shortAnswers || {});
    const restoredShortChecked: Record<string, boolean> = {};
    for (const qid of pendingDraft.checkedShortIds || []) {
      restoredShortChecked[qid] = true;
    }
    setCheckedShortMap(restoredShortChecked);
    setMultiSelectAnswers(pendingDraft.multiSelectAnswers || {});
    const restoredMultiChecked: Record<string, boolean> = {};
    for (const qid of pendingDraft.checkedMultiIds || []) {
      restoredMultiChecked[qid] = true;
    }
    setCheckedMultiMap(restoredMultiChecked);
    setDropdownMatchAnswers(pendingDraft.dropdownMatchAnswers || {});
    const restoredDropdownChecked: Record<string, boolean> = {};
    for (const qid of pendingDraft.checkedDropdownIds || []) {
      restoredDropdownChecked[qid] = true;
    }
    setCheckedDropdownMap(restoredDropdownChecked);
    setFlagged(pendingDraft.flagged || {});
    setSecondsLeft(pendingDraft.secondsLeft ?? (quiz?.time_limit_minutes || 20) * 60);
    setElapsedSeconds(pendingDraft.elapsedSeconds || 0);
    setTabSwitchCount(pendingDraft.tabSwitchCount || 0);
    setTabWarning(null);
    setShowSubmitConfirm(false);
    setHighlightsByKey({});
    setEliminatedByQuestion({});
    setScratchpadText('');
    setIsScratchpadOpen(false);
    setPendingDraft(null);
    setPhase('running');
  };

  const discardSavedDraft = () => {
    if (quizId) void clearAllQuizDraft(quizId, user?.id);
    setPendingDraft(null);
  };

  useEffect(() => {
    if (!pendingGuestMode) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingGuestMode(null);
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [pendingGuestMode]);

  useEffect(() => {
    if (!pendingDraftConflictMode) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingDraftConflictMode(null);
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [pendingDraftConflictMode]);

  const startSession = (chosenMode: QuizMode, customSubset?: Question[]) => {
    if (!quiz) return;
    let pool = customSubset || rawQuestions;

    if (chosenMode === 'mistakes' && !customSubset) {
      pool = rawQuestions.filter((q) => wrongQuestionIds.has(q.id));
    }
    if (pool.length === 0) return;

    isSubmittedRef.current = false;
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    latestDraftRef.current = null;
    void clearAllQuizDraft(quiz.id, user?.id);
    setPendingDraft(null);

    const orderedQuestions = orderPoolByPartAndShuffle(pool, quiz.shuffle_questions, {
      isEnglish: isCambridgeExam,
      referencePool: rawQuestions,
    });
    const prepared: PreparedQuestion[] = orderedQuestions.map((q) => {
      const indices = q.options.map((_, i) => i);
      return {
        ...q,
        optionOrder:
          isMcqQuestion(q) && quiz.shuffle_options ? shuffleArray(indices) : indices,
      };
    });

    setMode(chosenMode);
    setSessionQuestions(prepared);
    setCurrentIndex(0);
    setAnswers({});
    setTfAnswers({});
    setCheckedTfMap({});
    setShortAnswers({});
    setCheckedShortMap({});
    setMultiSelectAnswers({});
    setCheckedMultiMap({});
    setDropdownMatchAnswers({});
    setCheckedDropdownMap({});
    setFlagged({});
    setElapsedSeconds(0);
    setTabSwitchCount(0);
    setTabWarning(null);
    setShowSubmitConfirm(false);
    setHighlightsByKey({});
    setEliminatedByQuestion({});
    setScratchpadText('');
    setIsScratchpadOpen(false);
    setSaveSyncWarning(null);
    setSecondsLeft((quiz.time_limit_minutes || 20) * 60);
    setPhase('running');
  };

  const proceedStartMode = (chosenMode: 'exam' | 'study') => {
    if (!user && !isGuestAuthPromptDismissed()) {
      setSkipGuestPromptSession(false);
      setPendingGuestMode(chosenMode);
      return;
    }
    startSession(chosenMode);
  };

  const handleRequestStartMode = (chosenMode: 'exam' | 'study') => {
    if (pendingDraft) {
      setPendingDraftConflictMode(chosenMode);
      return;
    }
    proceedStartMode(chosenMode);
  };

  const handleSelectOption = (questionId: string, originalIndex: number) => {
    if (phase !== 'running') return;
    // In study mode, lock answer once selected so instant explanation shows clearly
    if (mode === 'study' && answers[questionId] !== undefined) return;
    setAnswers((prev) => ({ ...prev, [questionId]: originalIndex }));
    if (mode === 'study') {
      const q = sessionQuestions.find((item) => item.id === questionId);
      if (q) {
        if (originalIndex === q.correct_index) playCorrect();
        else playWrong();
      } else {
        playTap();
      }
    } else {
      playTap();
    }
  };

  const handleSelectTrueFalseSub = (questionId: string, subIndex: number, value: boolean) => {
    if (phase !== 'running') return;
    if (mode === 'study' && checkedTfMap[questionId]) return;
    playTap();
    const subCount =
      sessionQuestions.find((item) => item.id === questionId)?.options.length ?? 4;
    setTfAnswers((prev) => {
      const current = prev[questionId]
        ? normalizeTrueFalseSelection(prev[questionId], subCount)
        : createEmptyTrueFalseSelection(subCount);
      current[subIndex] = current[subIndex] === value ? null : value;
      return {
        ...prev,
        [questionId]: current as TrueFalseSelectionTuple,
      };
    });
  };

  const handleCheckTrueFalseQuestion = (questionId: string) => {
    if (phase !== 'running') return;
    setCheckedTfMap((prev) => ({ ...prev, [questionId]: true }));
    const q = sessionQuestions.find((item) => item.id === questionId);
    if (q) {
      const res = evaluateQuestionResult(
        q,
        { tfSelected: tfAnswers[questionId] ?? null },
        {
          isEducationPsych: isEducationPsychQuiz,
          isMatrixTheory: isMatrixTheoryQuiz,
          isThptMath: isThptMathQuiz,
          shortAnswerWeight: activeShortAnswerWeight,
        },
      );
      if (res.isFullyCorrect) playCorrect();
      else playWrong();
    }
  };

  const handleChangeShortAnswer = (questionId: string, val: string) => {
    if (phase !== 'running') return;
    if (mode === 'study' && checkedShortMap[questionId]) return;
    setShortAnswers((prev) => ({ ...prev, [questionId]: val }));
  };

  const handleCheckShortAnswerQuestion = (questionId: string) => {
    if (phase !== 'running') return;
    setCheckedShortMap((prev) => ({ ...prev, [questionId]: true }));
    const q = sessionQuestions.find((item) => item.id === questionId);
    if (q) {
      const res = evaluateQuestionResult(
        q,
        { shortAnswerText: shortAnswers[questionId] ?? null },
        {
          isEducationPsych: isEducationPsychQuiz,
          isMatrixTheory: isMatrixTheoryQuiz,
          isThptMath: isThptMathQuiz,
          shortAnswerWeight: activeShortAnswerWeight,
        },
      );
      if (res.isFullyCorrect) playCorrect();
      else playWrong();
    }
  };

  const handleToggleMultiSelectOption = (questionId: string, originalIndex: number) => {
    if (phase !== 'running') return;
    if (mode === 'study' && checkedMultiMap[questionId]) return;
    playTap();
    setMultiSelectAnswers((prev) => {
      const curr = new Set(prev[questionId] ?? []);
      if (curr.has(originalIndex)) curr.delete(originalIndex);
      else curr.add(originalIndex);
      return { ...prev, [questionId]: Array.from(curr).sort((a, b) => a - b) };
    });
  };

  const handleCheckMultiSelectQuestion = (questionId: string) => {
    if (phase !== 'running') return;
    setCheckedMultiMap((prev) => ({ ...prev, [questionId]: true }));
    const q = sessionQuestions.find((item) => item.id === questionId);
    if (q) {
      const res = evaluateQuestionResult(
        q,
        { selectedIndices: multiSelectAnswers[questionId] ?? null },
        {
          isEducationPsych: isEducationPsychQuiz,
          isMatrixTheory: isMatrixTheoryQuiz,
          isThptMath: isThptMathQuiz,
          shortAnswerWeight: activeShortAnswerWeight,
        },
      );
      if (res.isFullyCorrect) playCorrect();
      else playWrong();
    }
  };

  const handleSelectDropdownMatchItem = (
    questionId: string,
    itemIdx: number,
    value: string,
  ) => {
    if (phase !== 'running') return;
    if (mode === 'study' && checkedDropdownMap[questionId]) return;
    playTap();
    setDropdownMatchAnswers((prev) => ({
      ...prev,
      [questionId]: {
        ...(prev[questionId] ?? {}),
        [String(itemIdx)]: value,
      },
    }));
  };

  const handleCheckDropdownMatchQuestion = (questionId: string) => {
    if (phase !== 'running') return;
    setCheckedDropdownMap((prev) => ({ ...prev, [questionId]: true }));
    const q = sessionQuestions.find((item) => item.id === questionId);
    if (q) {
      const res = evaluateQuestionResult(
        q,
        { matchAnswers: dropdownMatchAnswers[questionId] ?? null },
        {
          isEducationPsych: isEducationPsychQuiz,
          isMatrixTheory: isMatrixTheoryQuiz,
          isThptMath: isThptMathQuiz,
          shortAnswerWeight: activeShortAnswerWeight,
        },
      );
      if (res.isFullyCorrect) playCorrect();
      else playWrong();
    }
  };

  // Keyboard shortcuts during quiz session: 1-4 / A-D select option, ArrowLeft/ArrowRight navigate
  useEffect(() => {
    if (phase !== 'running' || showSubmitConfirm || sessionQuestions.length === 0) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const activeQuestion = sessionQuestions[currentIndex];
      if (!activeQuestion) return;

      if (isMcqQuestion(activeQuestion)) {
        const keyLower = e.key.toLowerCase();
        let dispIdx = -1;
        if (keyLower >= '1' && keyLower <= '4') {
          dispIdx = Number(keyLower) - 1;
        } else if (keyLower === 'a' || keyLower === 'b' || keyLower === 'c' || keyLower === 'd') {
          dispIdx = keyLower.charCodeAt(0) - 97;
        }

        if (dispIdx >= 0 && dispIdx < activeQuestion.optionOrder.length) {
          e.preventDefault();
          const origIdx = activeQuestion.optionOrder[dispIdx];
          if (origIdx !== undefined) {
            handleSelectOption(activeQuestion.id, origIdx);
          }
          return;
        }
      }

      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFlagged((prev) => ({ ...prev, [activeQuestion.id]: !prev[activeQuestion.id] }));
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurrentIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCurrentIndex((i) => Math.min(sessionQuestions.length - 1, i + 1));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [phase, showSubmitConfirm, sessionQuestions, currentIndex, mode, answers]);

  // Anti-copy / anti-print keyboard guard in Exam mode
  useEffect(() => {
    if (phase !== 'running' || mode !== 'exam') return;

    const handleExamKeyGuard = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === 'c' || k === 'x' || k === 'a' || k === 'p') {
          e.preventDefault();
        }
      }
    };

    window.addEventListener('keydown', handleExamKeyGuard);
    return () => window.removeEventListener('keydown', handleExamKeyGuard);
  }, [phase, mode]);

  const handleAddHighlight = (targetKey: string, hl: TextHighlight) => {
    setHighlightsByKey((prev) => ({
      ...prev,
      [targetKey]: mergeHighlightIntervals(prev[targetKey] ?? [], hl),
    }));
  };

  const handleRequestRemoveHighlight = (
    targetKey: string,
    highlightId: string,
  ) => {
    setHighlightsByKey((prev) => ({
      ...prev,
      [targetKey]: (prev[targetKey] ?? []).filter((h) => h.id !== highlightId),
    }));
  };

  const handleClearQuestionHighlights = (questionId: string) => {
    const key = `question:${questionId}`;
    setHighlightsByKey((prev) => {
      if (!prev[key]?.length) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleToggleEliminateOption = (questionId: string, origIdx: number) => {
    setEliminatedByQuestion((prev) => {
      const current = prev[questionId] ?? [];
      const exists = current.includes(origIdx);
      return {
        ...prev,
        [questionId]: exists ? current.filter((i) => i !== origIdx) : [...current, origIdx],
      };
    });
  };

  const isEducationPsychQuiz = isEducationPsychCourseContext({
    courseCode: quiz?.course?.code,
    courseName: quiz?.course?.name,
    title: quiz?.title,
  });
  const isMatrixTheoryQuiz = isMatrixTheoryCourseContext({
    courseCode: quiz?.course?.code,
    courseName: quiz?.course?.name,
    title: quiz?.title,
  });
  const isThptQuiz = isThptCourseContext({
    courseSchool: quiz?.course?.school,
    courseCode: quiz?.course?.code,
    courseName: quiz?.course?.name,
  });
  const isThptMathQuiz = isThptMathCourseContext({
    courseSchool: quiz?.course?.school,
    courseCode: quiz?.course?.code,
    courseName: quiz?.course?.name,
  });
  const activeShortAnswerWeight = isThptMathQuiz ? 2 : 1;

  const scoreSummary = useMemo(
    () =>
      summarizeSessionResults(sessionQuestions, answers, tfAnswers, {
        isEducationPsych: isEducationPsychQuiz,
        isMatrixTheory: isMatrixTheoryQuiz,
        isThptMath: isThptMathQuiz,
        shortAnswerWeight: activeShortAnswerWeight,
        shortAnswers,
        multiSelectAnswers,
        dropdownMatchAnswers,
      }),
    [
      sessionQuestions,
      answers,
      tfAnswers,
      shortAnswers,
      multiSelectAnswers,
      dropdownMatchAnswers,
      isEducationPsychQuiz,
      isMatrixTheoryQuiz,
      isThptMathQuiz,
      activeShortAnswerWeight,
    ],
  );
  const sessionPartPoints = useMemo(
    () =>
      computePartScalePoints(
        scoreSummary.mcqCount + scoreSummary.multiSelectCount,
        scoreSummary.tfCount,
        scoreSummary.tfTotalSubCount,
        scoreSummary.shortAnswerCount + scoreSummary.dropdownMatchCount,
        activeShortAnswerWeight,
      ),
    [
      scoreSummary.mcqCount,
      scoreSummary.multiSelectCount,
      scoreSummary.tfCount,
      scoreSummary.tfTotalSubCount,
      scoreSummary.shortAnswerCount,
      scoreSummary.dropdownMatchCount,
      activeShortAnswerWeight,
    ],
  );

  const correctCount = scoreSummary.fullCorrectCount;
  const scoreOutOf10 = scoreSummary.scoreOutOf10;

  const isCambridgeExam = isEnglishQuizContext({
    courseName: quiz?.course?.name,
    courseCode: quiz?.course?.code,
    title: quiz?.title,
  });

  const hasTrueFalseQuestions = useMemo(
    () => rawQuestions.some((q) => isTrueFalseQuestion(q)),
    [rawQuestions],
  );
  const hasMcqQuestions = useMemo(
    () => rawQuestions.some((q) => isMcqQuestion(q)),
    [rawQuestions],
  );
  const hasMultiSelectQuestions = useMemo(
    () => rawQuestions.some((q) => isMultiSelectQuestion(q)),
    [rawQuestions],
  );
  const hasShortAnswerQuestions = useMemo(
    () => rawQuestions.some((q) => isShortAnswerQuestion(q)),
    [rawQuestions],
  );
  const hasDropdownQuestions = useMemo(
    () => rawQuestions.some((q) => isDropdownMatchQuestion(q)),
    [rawQuestions],
  );
  const usesLinearPrintTrueFalse = useMemo(
    () =>
      isEducationPsychQuiz ||
      rawQuestions.some((q) => isTrueFalseQuestion(q) && q.options.length !== 4),
    [isEducationPsychQuiz, rawQuestions],
  );
  const tfHeaderHint = useMemo(() => {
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
    return usesLinearPrintTrueFalse
      ? `${baseHint}; chấm đều theo từng ý (không theo bậc thang THPT)`
      : baseHint;
  }, [rawQuestions, usesLinearPrintTrueFalse]);
  const rawMcqCount = useMemo(
    () => rawQuestions.filter((q) => isMcqQuestion(q)).length,
    [rawQuestions],
  );
  const rawMultiCount = useMemo(
    () => rawQuestions.filter((q) => isMultiSelectQuestion(q)).length,
    [rawQuestions],
  );
  const rawTfCount = useMemo(
    () => rawQuestions.filter((q) => isTrueFalseQuestion(q)).length,
    [rawQuestions],
  );
  const rawShortCount = useMemo(
    () => rawQuestions.filter((q) => isShortAnswerQuestion(q)).length,
    [rawQuestions],
  );
  const rawDropdownCount = useMemo(
    () => rawQuestions.filter((q) => isDropdownMatchQuestion(q)).length,
    [rawQuestions],
  );
  const printPartPoints = useMemo(
    () => computeFivePartScalePointsFromQuestions(rawQuestions),
    [rawQuestions],
  );
  const printOrderedQuestions = useMemo(
    () => orderPoolByPartAndShuffle(rawQuestions, false, { isEnglish: isCambridgeExam }),
    [rawQuestions, isCambridgeExam],
  );
  const omrMcqCount = Math.min(rawMcqCount, OMR_MAX_QUESTIONS);
  const omrMultiCount = Math.min(rawMultiCount, Math.max(0, OMR_MAX_QUESTIONS - omrMcqCount));
  const omrTfCount = Math.min(rawTfCount, OMR_MAX_TF_QUESTIONS);
  const omrShortCount = Math.min(rawShortCount, OMR_MAX_SHORT_QUESTIONS);
  const omrDropdownCount = Math.min(rawDropdownCount, OMR_MAX_DROPDOWN_QUESTIONS);
  const omrMultiOptionCounts = useMemo(
    () =>
      printOrderedQuestions
        .filter((q) => isMultiSelectQuestion(q))
        .slice(0, omrMultiCount)
        .map((q) => Math.max(4, Math.min(6, q.options?.length || 4))),
    [printOrderedQuestions, omrMultiCount],
  );
  const omrDropdownSpecs = useMemo(
    () =>
      printOrderedQuestions
        .filter((q) => isDropdownMatchQuestion(q))
        .slice(0, OMR_MAX_DROPDOWN_QUESTIONS)
        .map((q) => {
          const items = getNormalizedMatchItems(q);
          const { bank } = buildDropdownPrintBank(items);
          return {
            subCount: Math.max(2, Math.min(6, items.length || 2)),
            choiceCount: Math.max(2, Math.min(9, bank.length || 2)),
          };
        }),
    [printOrderedQuestions],
  );
  const omrTfStatementCounts = useMemo(
    () =>
      printOrderedQuestions
        .filter((q) => isTrueFalseQuestion(q))
        .slice(0, OMR_MAX_TF_QUESTIONS)
        .map((q) => Math.max(2, Math.min(10, q.options.length))),
    [printOrderedQuestions],
  );
  const omrShortWarnings = useMemo(
    () => getOmrShortAnswerWarnings(printOrderedQuestions),
    [printOrderedQuestions],
  );
  const activePrintPartsCount =
    (hasMcqQuestions ? 1 : 0) +
    (hasMultiSelectQuestions ? 1 : 0) +
    (hasTrueFalseQuestions ? 1 : 0) +
    (hasShortAnswerQuestions ? 1 : 0) +
    (hasDropdownQuestions ? 1 : 0);
  const isMixedPrintFormat = activePrintPartsCount >= 2;
  const isLegacyThreePartPrint = !hasMultiSelectQuestions && !hasDropdownQuestions;

  useEffect(() => {
    if (phase !== 'result') {
      celebratedResultRef.current = false;
      celebrationCleanupRef.current?.();
      celebrationCleanupRef.current = null;
      return;
    }
    if (scoreOutOf10 < 8.5 || celebratedResultRef.current) {
      return;
    }
    celebratedResultRef.current = true;
    playCelebration();
    celebrationCleanupRef.current = launchCelebrationFireworks();
  }, [phase, scoreOutOf10]);

  useEffect(() => {
    return () => {
      celebrationCleanupRef.current?.();
      celebrationCleanupRef.current = null;
    };
  }, []);

  const submitQuiz = async () => {
    if (submitting || phase !== 'running') return;
    isSubmittedRef.current = true;
    latestDraftRef.current = null;
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    if (quiz) void clearAllQuizDraft(quiz.id, user?.id);
    setPendingDraft(null);
    setShowSubmitConfirm(false);
    setSubmitting(true);
    setSaveSyncWarning(null);
    setPhase('result');
    setTabWarning(null);

    const finalTabSwitches = mode === 'exam' ? tabSwitchCount : 0;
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
        },
        {
          isEducationPsych: isEducationPsychQuiz,
          isMatrixTheory: isMatrixTheoryQuiz,
          isThptMath: isThptMathQuiz,
          shortAnswerWeight: activeShortAnswerWeight,
        },
      ),
    }));

    const applyLocalWrongSetUpdate = () => {
      setWrongQuestionIds((prev) => {
        const next = new Set(prev);
        for (const { q, evalRes } of evaluatedList) {
          const action = resolveWrongBankTransition(
            mode,
            evalRes.isFullyCorrect,
            evalRes.isAnsweredAny,
          );
          if (action === 'wrong') next.add(q.id);
          else if (action === 'master') next.delete(q.id);
        }
        return next;
      });
    };

    if (user && quiz) {
      try {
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
          return {
            question_id: q.id,
            selected_index: isTf || isShort || isMulti || isDropdown ? null : (answers[q.id] ?? null),
            selected_indices: isMulti ? (multiSelectAnswers[q.id] ?? []) : null,
            tf_selected: isTf
              ? normalizeTrueFalseSelection(tfAnswers[q.id], q.options.length)
              : null,
            short_answer_text: isShort ? (shortAnswers[q.id]?.trim() || null) : null,
            match_answers: isDropdown ? (dropdownMatchAnswers[q.id] ?? {}) : null,
            earned_ratio: evalRes.earnedRatio,
            is_correct: evalRes.isFullyCorrect,
          };
        });

        let answersSaveFailed = false;
        if (isCfPrimaryActive()) {
          try {
            await cfAttempts.saveWithAnswers({
              quiz_id: quiz.id,
              mode,
              score: scoreOutOf10,
              correct_count: correctCount,
              total_questions: sessionQuestions.length,
              duration_seconds: elapsedSeconds,
              tab_switch_count: finalTabSwitches,
              answers: answerPayloads,
            });
            setHasUserAttempted(true);
            if (mode === 'exam' || mode === 'study') {
              setUserQuizProgress((prev) => ({
                bestScore: prev ? Math.max(prev.bestScore, scoreOutOf10) : scoreOutOf10,
                latestScore: scoreOutOf10,
                userAttempts: (prev?.userAttempts ?? 0) + 1,
                latestAt: new Date().toISOString(),
              }));
            }
          } catch {
            answersSaveFailed = true;
          }
        } else {
          const { data: attemptRow, error: aErr } = await supabase
            .from('attempts')
            .insert({
              quiz_id: quiz.id,
              user_id: user.id,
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
            setHasUserAttempted(true);
            if (mode === 'exam' || mode === 'study') {
              setUserQuizProgress((prev) => ({
                bestScore: prev ? Math.max(prev.bestScore, scoreOutOf10) : scoreOutOf10,
                latestScore: scoreOutOf10,
                userAttempts: (prev?.userAttempts ?? 0) + 1,
                latestAt: new Date().toISOString(),
              }));
            }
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
            userId: user.id,
            entries: syncEntries,
            mode,
          });
          applyLocalWrongSetUpdate();
        } catch {
          wrongBankFailed = true;
        }

        if (answersSaveFailed && wrongBankFailed) {
          setSaveSyncWarning(
            'Không thể lưu kết quả bài làm và cập nhật Ngân hàng câu sai lên máy chủ. Vui lòng kiểm tra kết nối mạng.',
          );
        } else if (answersSaveFailed) {
          setSaveSyncWarning(
            'Đã cập nhật Ngân hàng câu sai nhưng chưa lưu được chi tiết bài làm vào Lịch sử.',
          );
        } else if (wrongBankFailed) {
          setSaveSyncWarning(
            'Đã lưu lịch sử bài làm nhưng chưa đồng bộ được vào Ngân hàng câu sai.',
          );
        }

        invalidateCache('leaderboard:');
        invalidateCache('dashboard:');
        invalidateCache('user-progress:');
        const lbRows = await fetchQuizLeaderboard(
          quiz.id,
          rawQuestions.length,
          quiz.visibility === 'public',
          true,
        ).catch(
          () => leaderboard,
        );
        setLeaderboard(lbRows);
      } finally {
        setSubmitting(false);
      }
    } else if (quiz) {
      try {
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
              return {
                question_id: q.id,
                selected_index: isTf || isShort ? null : (answers[q.id] ?? null),
                tf_selected: isTf
                  ? normalizeTrueFalseSelection(tfAnswers[q.id], q.options.length)
                  : null,
                short_answer_text: isShort ? (shortAnswers[q.id]?.trim() || null) : null,
                earned_ratio: evalRes.earnedRatio,
                is_correct: evalRes.isFullyCorrect,
                is_answered: evalRes.isAnsweredAny,
              };
            }),
          },
          { syncMode: mode },
        );

        applyLocalWrongSetUpdate();
      } finally {
        setSubmitting(false);
      }
    } else {
      setSubmitting(false);
    }
  };

  const handleCopyShareLink = () => {
    if (!quiz) return;
    navigator.clipboard.writeText(`${window.location.origin}${import.meta.env.BASE_URL}quiz/${quiz.id}`);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleToggleBookmark = async () => {
    if (!quiz || bookmarkBusy) return;
    setBookmarkBusy(true);
    try {
      const next = await toggleQuizBookmark(quiz.id, bookmarked, user?.id);
      setBookmarked(next);
    } finally {
      setBookmarkBusy(false);
    }
  };

  const handlePrintExam = async (includeAnswers: boolean, omrOnly = false) => {
    if (preparingPrint || !quiz) return;
    const safeOmrOnly = omrOnly;
    const safeIncludeOmr = !safeOmrOnly && printIncludeOmr;
    setPrintOmrOnly(safeOmrOnly);
    setPrintIncludeAnswers(safeOmrOnly ? false : includeAnswers);
    setShowPrintMenu(false);

    const needsOmr = safeOmrOnly || safeIncludeOmr;

    if (!omrOnly && !printQrDataUrl) {
      try {
        const dataUrl = await generateQuizQrDataUrl(quiz.id, 400, '#000000');
        setPrintQrDataUrl(dataUrl);
      } catch {
        // proceed with print even if QR generation fails
      }
    }

    if (needsOmr && !omrQrDataUrl) {
      try {
        const omrUrl = await generateOmrQrDataUrl({
          quizId: quiz.id,
          shareCode: quiz.share_code,
          totalQuestions: omrMcqCount + omrMultiCount + omrTfCount + omrShortCount + omrDropdownCount,
          mcqCount: omrMcqCount,
          multiCount: omrMultiCount,
          tfCount: omrTfCount,
          shortCount: omrShortCount,
          dropdownCount: omrDropdownCount,
          multiOptionCounts: omrMultiOptionCounts,
          tfStatementCounts: omrTfStatementCounts,
          dropdownSpecs: omrDropdownSpecs,
        });
        setOmrQrDataUrl(omrUrl);
      } catch {
        // proceed with print even if OMR QR generation fails
      }
    }

    const sanitizePart = (val: string) => sanitizeFileTitle(val);
    const coursePart = sanitizePart(quiz.course?.name || 'Tong hop') || 'Tong hop';
    const codePart = sanitizePart(quiz.share_code || quiz.id) || 'DE';

    await printWithKatexReady({
      fileTitle: omrOnly
        ? `${activeBrand.name} - OMR - ${coursePart} - ${codePart}`
        : `${activeBrand.name} - ${coursePart} - ${codePart}`,
      printMode: omrOnly ? 'omr' : 'exam',
      onBefore: () => setPreparingPrint(true),
      onAfter: () => {
        setPreparingPrint(false);
        setPrintOmrOnly(false);
      },
    });
  };

  useEffect(() => {
    if (
      autoPrintedRef.current ||
      loading ||
      !quiz ||
      rawQuestions.length === 0 ||
      searchParams.get('print') !== '1'
    ) {
      return;
    }
    autoPrintedRef.current = true;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('print');
    setSearchParams(nextParams, { replace: true });
    void handlePrintExam(false, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, quiz, rawQuestions.length, searchParams]);

  const handleSubmitReport = async (questionId: string) => {
    if (!user || !reportReason.trim()) return;
    let ok = false;
    if (isCfPrimaryActive()) {
      try {
        await cfReports.submit(questionId, reportReason.trim());
        ok = true;
      } catch {
        ok = false;
      }
    } else {
      const { error } = await supabase.from('question_reports').insert({
        question_id: questionId,
        reporter_id: user.id,
        reason: reportReason.trim(),
      });
      ok = !error;
    }
    if (ok) {
      setReportSent((prev) => ({ ...prev, [questionId]: true }));
      setReportingId(null);
      setReportReason('');
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12">
        <div className="h-64 animate-pulse rounded-3xl bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  if (!quiz) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
          <HelpCircle className="mx-auto mb-3 h-10 w-10 text-slate-400" />
          <h1 className="text-lg font-bold">Không tìm thấy bộ đề</h1>
          <p className="mt-1 text-sm text-slate-500">
            Bộ đề có thể đã bị xóa hoặc đang ở chế độ riêng tư.
          </p>
          <Link
            to="/courses"
            className="mt-4 inline-block rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
          >
            Quay lại kho đề
          </Link>
        </div>
      </div>
    );
  }

  const ratingAvg =
    ratings.length > 0
      ? Number((ratings.reduce((sum, r) => sum + Number(r.rating), 0) / ratings.length).toFixed(1))
      : 0;

  const isMatrixExam = isMatrixCourseContext({
    courseName: quiz.course?.name,
    courseCode: quiz.course?.code,
    topic: quiz.title,
  });

  // ==================== LOBBY SCREEN ====================
  const handleToggleHype = async () => {
    if (!quiz || !user || togglingHype) return;
    const isAdmin = isAdminEmail(user.email);
    if (quiz.author_id !== user.id && !isAdmin) return;
    const nextFeatured = !Boolean(quiz.is_author_featured);
    if (nextFeatured && !canQuizBeHyped(quiz)) return;

    const prevQuiz = quiz;
    setTogglingHype(true);
    setQuiz((cur) => (cur ? applyQuizHypeState([cur], cur, nextFeatured)[0] ?? cur : cur));
    try {
      await toggleQuizAuthorHype(quiz, quiz.author_id || user.id);
    } catch {
      setQuiz(prevQuiz);
    } finally {
      setTogglingHype(false);
    }
  };

  const handleDeleteQuiz = async () => {
    if (!quiz || !user || deletingQuiz) return;
    const isAdmin = isAdminEmail(user.email);
    if (quiz.author_id !== user.id && !isAdmin) return;
    if (
      !window.confirm(
        'Bạn chắc chắn muốn xóa bộ đề này? Mọi câu hỏi và lịch sử làm bài của đề sẽ bị xóa.',
      )
    ) {
      return;
    }
    setDeletingQuiz(true);
    let ok = false;
    if (isCfPrimaryActive()) {
      try {
        await cfContent.deleteQuizzes([quiz.id]);
        ok = true;
      } catch {
        ok = false;
      }
    } else {
      const { error } = await supabase.from('quizzes').delete().eq('id', quiz.id);
      ok = !error;
      if (ok) syncRecordToD1('quizzes', quiz.id);
    }
    if (ok) {
      invalidateCache('quizzes:');
      invalidateCache('courses:material-counts');
      invalidateCache('omr:');
      invalidateCache('leaderboard:');
      invalidateCache('dashboard:');
      navigate('/courses');
      return;
    }
    setDeletingQuiz(false);
  };

  if (phase === 'lobby' && rawQuestions.length === 0 && lockedCollectionInfo) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-3xl border border-amber-200/80 bg-white p-8 shadow-sm dark:border-amber-900/50 dark:bg-slate-900">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
            <Lock className="h-7 w-7" />
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-3 py-1 text-xs font-extrabold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
            Tuyển tập trả phí • {formatVnd(lockedCollectionInfo.price_vnd)}
          </span>
          <h1 className="mt-3 text-xl font-extrabold text-slate-900 dark:text-white">
            {quiz.title}
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Bộ đề này nằm trong phần mở khóa trọn bộ của tuyển tập{' '}
            <strong>{lockedCollectionInfo.title}</strong>. Bạn có thể học thử các đề miễn phí
            đầu tiên hoặc mở khóa trọn bộ để truy cập toàn bộ đề thi trong series.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              to={`/courses?tab=collections&collection=${lockedCollectionInfo.id}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-indigo-700"
            >
              <LockOpen className="h-4 w-4" />
              Mở khóa trọn bộ ({formatVnd(lockedCollectionInfo.price_vnd)})
            </Link>
            <Link
              to="/courses?tab=collections"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Quay lại Tuyển tập
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'lobby') {
    const printSchoolLabel = effectiveIsThpt
      ? 'THPT QUIZ • ÔN THI THPT QUỐC GIA'
      : 'HNUE QUIZ • ÔN THI CỘNG ĐỒNG';
    const printGradeLabel = formatGradeLevelLabel(quiz.grade_level);

    return (
      <>
        <QuizIntroView
          quiz={quiz}
          rawQuestionCount={rawQuestions.length}
          userId={user?.id}
          userProgress={userQuizProgress}
          pendingDraft={pendingDraft}
          onDiscardDraft={discardSavedDraft}
          onRestoreDraft={restoreSavedDraft}
          bookmarked={bookmarked}
          bookmarkBusy={bookmarkBusy}
          onToggleBookmark={handleToggleBookmark}
          onToggleHype={handleToggleHype}
          togglingHype={togglingHype}
          onDeleteQuiz={handleDeleteQuiz}
          deletingQuiz={deletingQuiz}
          printMenuRef={printMenuRef}
          showPrintMenu={showPrintMenu}
          onTogglePrintMenu={() => setShowPrintMenu((v) => !v)}
          preparingPrint={preparingPrint}
          printIncludeOmr={printIncludeOmr}
          onChangePrintIncludeOmr={setPrintIncludeOmr}
          onPrintExam={handlePrintExam}
          omrMcqCount={omrMcqCount}
          omrTfCount={omrTfCount}
          omrShortCount={omrShortCount}
          omrShortWarnings={omrShortWarnings}
          copiedLink={copiedLink}
          onCopyShareLink={handleCopyShareLink}
          onOpenQrModal={() => setShowQrModal(true)}
          openReportsCount={openReportsCount}
          saveSyncWarning={saveSyncWarning}
          onRequestStartMode={handleRequestStartMode}
          onStartMistakes={() => startSession('mistakes')}
          wrongQuestionCount={wrongQuestionIds.size}
          ratings={ratings}
          ratingAvg={ratingAvg}
          hasUserAttempted={hasUserAttempted}
          onRatingsChange={setRatings}
          leaderboard={leaderboard}
        />

      {/* Dedicated Printable Exam Paper (off-screen preloaded while preparingPrint, visible on print) */}
      {!printOmrOnly && (
        <div
          className={`print-exam-sheet ${isCambridgeExam ? 'cambridge-exam' : ''} ${
            preparingPrint
              ? 'fixed top-0 -left-[9999px] opacity-0 pointer-events-none print:static print:left-0 print:opacity-100 print:block'
              : 'hidden print:block'
          }`}
        >
        <header className="mb-5 grid grid-cols-2 items-start gap-6 border-b-2 border-black pb-3">
          <div className="flex items-start gap-3 text-left">
            <img
              src={`${import.meta.env.BASE_URL}${activeBrand.logoFile}`}
              alt={activeBrand.name}
              className="h-10 w-10 shrink-0 rounded-lg border border-slate-300 object-cover"
            />
            <div className="min-w-0 flex-1">
              <h1 className="cambridge-title text-[14pt] font-bold uppercase leading-snug text-balance">
                {quiz.title.normalize('NFC')}
              </h1>
              <div className="cambridge-label mt-1 text-[11pt]">
                <span className="font-bold">Mã đề: {quiz.share_code}</span> • Số câu:{' '}
                {rawQuestions.length} câu
              </div>
            </div>
          </div>

          <div className="text-center">
            <div className="cambridge-title font-bold uppercase leading-snug">
              {printSchoolLabel.normalize('NFC')}
            </div>
            <div className="cambridge-label mt-0.5 text-[11pt] text-balance">
              {effectiveIsThpt ? 'Môn học:' : 'Học phần:'}{' '}
              <strong>
                {(quiz.course ? `${quiz.course.code} — ${quiz.course.name}` : 'Tổng hợp').normalize(
                  'NFC',
                )}
              </strong>
              {printGradeLabel && (
                <span className="ml-1.5 text-[10pt] font-semibold">• {printGradeLabel}</span>
              )}
            </div>
            <div className="cambridge-label mt-0.5 text-[11pt] italic">
              Thời gian làm bài: {quiz.time_limit_minutes} phút
            </div>
          </div>
        </header>

        <div className="space-y-4">
          {printOrderedQuestions.map((q, idx) => {
            const isTf = isTrueFalseQuestion(q);
            const isShort = isShortAnswerQuestion(q);
            const isMulti = isMultiSelectQuestion(q);
            const isDropdown = isDropdownMatchQuestion(q);
            const prevQ = idx > 0 ? printOrderedQuestions[idx - 1] : null;
            const prevIsMcq = prevQ ? isMcqQuestion(prevQ) : false;
            const prevIsMulti = prevQ ? isMultiSelectQuestion(prevQ) : false;
            const prevIsTf = prevQ ? isTrueFalseQuestion(prevQ) : false;
            const prevIsShort = prevQ ? isShortAnswerQuestion(prevQ) : false;
            const prevIsDropdown = prevQ ? isDropdownMatchQuestion(prevQ) : false;
            const showPart1Header = isMixedPrintFormat && !isMulti && !isTf && !isShort && !isDropdown && (idx === 0 || !prevIsMcq);
            const showPart2MultiHeader = hasMultiSelectQuestions && isMulti && (idx === 0 || !prevIsMulti);
            const showPart3TfHeader = hasTrueFalseQuestions && isTf && (idx === 0 || !prevIsTf);
            const showPart4ShortHeader = hasShortAnswerQuestions && isShort && (idx === 0 || !prevIsShort);
            const showPart5DropdownHeader = hasDropdownQuestions && isDropdown && (idx === 0 || !prevIsDropdown);

            const trimmedPassage = q.passage?.trim() || '';
            const prevPassage =
              idx > 0 ? printOrderedQuestions[idx - 1].passage?.trim() || '' : '';
            const showPassageHeader = Boolean(trimmedPassage) && trimmedPassage !== prevPassage;
            const passageRange = showPassageHeader
              ? getPassageRangeAtIndex(printOrderedQuestions, idx, trimmedPassage)
              : null;
            const isSharedPassage = Boolean(
              showPassageHeader && passageRange && passageRange.endNum > passageRange.startNum,
            );
            const isSingleQuestionPassage = Boolean(
              showPassageHeader && passageRange && passageRange.startNum === passageRange.endNum,
            );
            const isLongPassage =
              showPassageHeader && !isShortOrMediumPassage(trimmedPassage);
            const hasPartHeader =
              showPart1Header ||
              showPart2MultiHeader ||
              showPart3TfHeader ||
              showPart4ShortHeader ||
              showPart5DropdownHeader;
            const { showNumberLabel, cleanContent } = formatPrintQuestionContent(q.content);
            const primaryShortPrintAns = isShort ? getNormalizedShortAnswers(q)[0] || '' : '';

            const partHeaderNode = hasPartHeader ? (
              <>
                {showPart1Header && (
                  <div className="cambridge-title border-b border-black/40 pb-1 text-[11.5pt] font-bold uppercase print:break-after-avoid">
                    {getPrintPartHeaderLabel('mcq', {
                      isMixed: isMixedPrintFormat,
                      isLegacyThreePart: isLegacyThreePartPrint,
                      pointsFormatted: formatPoints(printPartPoints.part1Points),
                    })}
                  </div>
                )}
                {showPart2MultiHeader && (
                  <div className="cambridge-title mt-3 border-b border-black/40 pb-1 text-[11.5pt] font-bold uppercase print:break-after-avoid">
                    {getPrintPartHeaderLabel('multi_select', {
                      isMixed: isMixedPrintFormat,
                      isLegacyThreePart: isLegacyThreePartPrint,
                      pointsFormatted: formatPoints(printPartPoints.part2Points),
                    })}
                  </div>
                )}
                {showPart3TfHeader && (
                  <div className="cambridge-title mt-3 border-b border-black/40 pb-1 text-[11.5pt] font-bold uppercase print:break-after-avoid">
                    {getPrintPartHeaderLabel('true_false', {
                      isMixed: isMixedPrintFormat,
                      isLegacyThreePart: isLegacyThreePartPrint,
                      pointsFormatted: formatPoints(printPartPoints.part3Points),
                      tfHeaderHint,
                    })}
                  </div>
                )}
                {showPart4ShortHeader && (
                  <div className="cambridge-title mt-3 border-b border-black/40 pb-1 text-[11.5pt] font-bold uppercase print:break-after-avoid">
                    {getPrintPartHeaderLabel('short_answer', {
                      isMixed: isMixedPrintFormat,
                      isLegacyThreePart: isLegacyThreePartPrint,
                      pointsFormatted: formatPoints(printPartPoints.part4Points),
                    })}
                  </div>
                )}
                {showPart5DropdownHeader && (
                  <div className="cambridge-title mt-3 border-b border-black/40 pb-1 text-[11.5pt] font-bold uppercase print:break-after-avoid">
                    {getPrintPartHeaderLabel('dropdown_match', {
                      isMixed: isMixedPrintFormat,
                      isLegacyThreePart: isLegacyThreePartPrint,
                      pointsFormatted: formatPoints(printPartPoints.part5Points),
                    })}
                  </div>
                )}
              </>
            ) : null;

            const passageNode =
              isSharedPassage && passageRange ? (
                <div
                  className={`mb-2 border border-black p-3 print:break-after-avoid ${
                    !isLongPassage ? 'print:break-inside-avoid' : ''
                  }`}
                >
                  <div className="cambridge-label mb-1 font-bold">
                    Đoạn văn / Dữ kiện tham khảo (
                    {formatPassageScope(
                      passageRange.startNum,
                      passageRange.endNum,
                      isCambridgeExam
                    )}
                    ):
                  </div>
                  <div className="cambridge-reading">
                    <MathChemRenderer content={trimmedPassage} />
                  </div>
                </div>
              ) : null;

            const allowListSplit = isTf && q.options.length >= 6;

            const stemNode = isSingleQuestionPassage ? (
              <div className="mb-1.5 print:break-inside-avoid print:break-after-avoid">
                {showNumberLabel && (
                  <div className="mb-1 print:break-inside-avoid print:break-after-avoid">
                    <strong className="cambridge-label">Câu {idx + 1}:</strong>
                  </div>
                )}
                <div className="mb-1.5 border border-black/50 px-2.5 py-2 print:break-inside-avoid print:break-after-avoid">
                  <div className="cambridge-reading">
                    <MathChemRenderer content={trimmedPassage} />
                  </div>
                </div>
                {cleanContent.trim() && (
                  <div className="print:break-inside-avoid print:break-after-avoid">
                    <MathChemRenderer
                      content={cleanContent}
                      inline
                      className="cambridge-question-text"
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="mb-1.5 print:break-inside-avoid print:break-after-avoid">
                {showNumberLabel && (
                  <strong className="cambridge-label mr-1.5">Câu {idx + 1}:</strong>
                )}
                <MathChemRenderer
                  content={cleanContent}
                  inline
                  className="cambridge-question-text"
                />
              </div>
            );

            const renderTfOptionRow = (opt: string, optIdx: number) => (
              <div
                key={optIdx}
                className="flex items-start gap-2 print:break-inside-avoid"
              >
                <span
                  aria-hidden="true"
                  className="mt-[3px] inline-block h-3.5 w-3.5 shrink-0 border border-black"
                />
                <strong className="shrink-0">{getTrueFalseSubLabel(optIdx)})</strong>
                <div className="min-w-0 flex-1">
                  <MathChemRenderer content={opt} inline />
                </div>
              </div>
            );

            if (allowListSplit) {
              const firstOpt = q.options[0];
              const restOpts = q.options.slice(1);
              return (
                <div key={q.id}>
                  {isSharedPassage && isLongPassage && (
                    <div className="mb-3 space-y-3">
                      {partHeaderNode}
                      {passageNode}
                    </div>
                  )}
                  <div className="print:break-inside-avoid">
                    {!(isSharedPassage && isLongPassage) && (partHeaderNode || passageNode) && (
                      <div className="mb-3 space-y-3">
                        {partHeaderNode}
                        {passageNode}
                      </div>
                    )}
                    {stemNode}
                    {firstOpt !== undefined && (
                      <div className="mt-1.5 pl-4 text-[10.5pt]">
                        {renderTfOptionRow(firstOpt, 0)}
                      </div>
                    )}
                  </div>
                  {restOpts.length > 0 && (
                    <div className="mt-1.5 space-y-1.5 pl-4 text-[10.5pt]">
                      {restOpts.map((opt, idxOffset) => renderTfOptionRow(opt, idxOffset + 1))}
                    </div>
                  )}
                </div>
              );
            }

            const dropdownBank = isDropdown
              ? buildDropdownPrintBank(getNormalizedMatchItems(q))
              : null;

            const questionNode = (
              <div className="print:break-inside-avoid">
                {stemNode}
                {isDropdown && dropdownBank ? (
                  <div className="mt-1.5 space-y-2 pl-4 text-[10.5pt]">
                    <div className="space-y-1">
                      {getNormalizedMatchItems(q).map((mItem, mIdx) => (
                        <div key={mIdx} className="flex items-baseline gap-2">
                          <MathChemRenderer content={mItem.label} inline />
                          <span className="inline-block min-w-[110px] border-b border-black/70" />
                        </div>
                      ))}
                    </div>
                    {dropdownBank.bank.length > 0 && (
                      <div className="rounded border border-black/50 px-2.5 py-1.5 text-[9.5pt]">
                        <span className="font-bold">Ngân hàng lựa chọn: </span>
                        {dropdownBank.bank.map((choice, cIdx) => (
                          <span key={cIdx} className="mr-3 inline-block">
                            <strong>({cIdx + 1})</strong> <MathChemRenderer content={choice} inline />
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : isMulti ? (
                  <div className="mt-1 space-y-1.5 pl-4">
                    <div className="text-[9.5pt] italic">(Chọn tất cả các đáp án đúng)</div>
                    <div className="grid grid-cols-2 gap-x-6 gap-y-1">
                      {q.options.map((opt, optIdx) => (
                        <div
                          key={optIdx}
                          className={`cambridge-option flex gap-1.5 ${
                            shouldCenterPrintOption(opt) ? 'items-center' : 'items-start'
                          }`}
                        >
                          <span className="shrink-0">☐</span>
                          <strong className="shrink-0">{String.fromCharCode(65 + optIdx)}.</strong>
                          <div className="min-w-0 flex-1">
                            <MathChemRenderer content={opt} inline />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : isShort ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2 pl-4 text-[10.5pt]">
                    <span className="cambridge-label font-bold">Đáp án:</span>
                    <div className="inline-flex items-center gap-1" aria-hidden="true">
                      {Array.from({ length: 4 }, (_, boxIdx) => (
                        <span
                          key={boxIdx}
                          className="inline-block h-6 w-6 border border-black"
                        />
                      ))}
                    </div>
                    {primaryShortPrintAns.length > 4 && (
                      <span
                        aria-hidden="true"
                        className="inline-block min-w-[72px] border-b border-dotted border-black pb-0.5"
                      />
                    )}
                  </div>
                ) : isTf ? (
                  <div className="mt-1.5 space-y-1.5 pl-4 text-[10.5pt]">
                    {q.options.map((opt, optIdx) => renderTfOptionRow(opt, optIdx))}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-x-6 gap-y-1 pl-4">
                    {q.options.map((opt, optIdx) => (
                      <div
                        key={optIdx}
                        className={`cambridge-option flex gap-1.5 ${
                          shouldCenterPrintOption(opt) ? 'items-center' : 'items-start'
                        }`}
                      >
                        <strong className="shrink-0">{String.fromCharCode(65 + optIdx)}.</strong>
                        <div className="min-w-0 flex-1">
                          <MathChemRenderer content={opt} inline />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );

            if (hasPartHeader && !(isSharedPassage && isLongPassage)) {
              return (
                <div key={q.id} className="space-y-3 print:break-inside-avoid">
                  {partHeaderNode}
                  {passageNode}
                  {questionNode}
                </div>
              );
            }

            return (
              <React.Fragment key={q.id}>
                {partHeaderNode}
                {passageNode}
                {questionNode}
              </React.Fragment>
            );
          })}
        </div>

        <div className="mt-8 text-center print:break-inside-avoid">
          <div className="cambridge-label font-bold">--- HẾT ---</div>
          <p className="mt-1 italic">
            Đề ôn tập mô phỏng miễn phí trên {activeBrand.name} • Chỉ mang tính tham khảo học tập,{' '}
            {effectiveIsThpt
              ? 'không phải đề thi chính thức của Bộ GD&ĐT / nhà trường.'
              : 'không phải đề thi chính thức của nhà trường.'}
          </p>
          {isMatrixExam && (
            <p className="mt-0.5 font-bold">
              Thí sinh không được sử dụng máy tính cầm tay.
            </p>
          )}
          {printQrDataUrl && (
            <div className="mt-4 inline-flex items-center gap-3 rounded border border-black/30 px-3 py-2 text-left">
              <img
                src={printQrDataUrl}
                alt={`Mã QR đề ${quiz.share_code}`}
                className="h-[68px] w-[68px] shrink-0"
              />
              <p className="max-w-[340px] text-[9.5pt] leading-snug italic">
                Quét mã QR để làm bài trực tuyến &amp; xem giải thích chi tiết trên {activeBrand.name} (Mã đề:{' '}
                <strong className="not-italic">{quiz.share_code}</strong>)
              </p>
            </div>
          )}
        </div>

        {printIncludeAnswers && printOrderedQuestions.length > 0 && (
          <section className="print:break-before-page pt-2">
            <h2 className="cambridge-title mb-3 border-b border-black pb-1.5 text-center text-[13pt] font-bold uppercase">
              Đáp án & Hướng dẫn giải chi tiết — {quiz.title} (Mã đề: {quiz.share_code})
            </h2>

            <div className="cambridge-label mb-5 grid grid-cols-4 gap-1.5 border border-black p-2.5 text-[10.5pt]">
              {printOrderedQuestions.map((q, idx) => (
                <div key={`key-${q.id}`}>
                  <strong>Câu {idx + 1}:</strong>{' '}
                  {isTrueFalseQuestion(q)
                    ? formatTrueFalseKeySummary(q, true)
                    : isShortAnswerQuestion(q)
                      ? formatShortAnswerKey(q, false)
                      : isMultiSelectQuestion(q)
                        ? getNormalizedCorrectIndices(q)
                            .map((i) => String.fromCharCode(65 + i))
                            .join(', ')
                        : isDropdownMatchQuestion(q)
                          ? buildDropdownPrintBank(getNormalizedMatchItems(q)).compactSummary
                          : String.fromCharCode(65 + q.correct_index)}
                </div>
              ))}
            </div>

            <div className="space-y-3">
              {printOrderedQuestions.map((q, idx) => {
                const isTf = isTrueFalseQuestion(q);
                const isShort = isShortAnswerQuestion(q);
                const isMulti = isMultiSelectQuestion(q);
                const isDropdown = isDropdownMatchQuestion(q);
                return (
                  <div key={`exp-${q.id}`} className="print:break-inside-avoid">
                    <div>
                      <strong className="cambridge-label">
                        Câu {idx + 1} — Đáp án đúng:{' '}
                        {isTf
                          ? formatTrueFalseKeySummary(q, false)
                          : isShort
                            ? formatShortAnswerKey(q, true)
                            : isMulti
                              ? getNormalizedCorrectIndices(q)
                                  .map((i) => String.fromCharCode(65 + i))
                                  .join(', ')
                              : isDropdown
                                ? ''
                                : `${String.fromCharCode(65 + q.correct_index)}.`}
                      </strong>{' '}
                      {isDropdown ? (
                        <div className="mt-1 space-y-0.5 pl-4">
                          {getNormalizedMatchItems(q).map((item, itemIdx) => (
                            <div
                              key={itemIdx}
                              className="cambridge-option flex flex-wrap items-baseline gap-1"
                            >
                              <span className="font-semibold">
                                • {String.fromCharCode(97 + itemIdx)})
                              </span>
                              <MathChemRenderer content={item.label} inline />
                              <span>→</span>
                              <span className="font-semibold">
                                <MathChemRenderer content={item.answer} inline />
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        !isTf &&
                        !isShort &&
                        !isMulti && (
                          <MathChemRenderer
                            content={q.options[q.correct_index] || ''}
                            inline
                            className="cambridge-option"
                          />
                        )
                      )}
                    </div>
                    {q.explanation?.trim() && (
                      <div className="cambridge-explanation mt-1 pl-4">
                        <span className="cambridge-label italic underline">Giải thích:</span>{' '}
                        <MathChemRenderer content={q.explanation} inline />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
        </div>
      )}

      {(printOmrOnly || printIncludeOmr) && rawQuestions.length > 0 && (
        <div
          className={`${
            preparingPrint
              ? 'fixed top-0 -left-[9999px] opacity-0 pointer-events-none print:static print:left-0 print:opacity-100 print:block'
              : 'hidden print:block'
          }`}
        >
          <OmrAnswerSheet
            quiz={quiz}
            totalQuestions={omrMcqCount + omrMultiCount + omrTfCount + omrShortCount + omrDropdownCount}
            mcqCount={omrMcqCount}
            multiCount={omrMultiCount}
            tfCount={omrTfCount}
            shortCount={omrShortCount}
            dropdownCount={omrDropdownCount}
            multiOptionCounts={omrMultiOptionCounts}
            tfStatementCounts={omrTfStatementCounts}
            dropdownSpecs={omrDropdownSpecs}
            qrDataUrl={omrQrDataUrl}
            schoolLabel={printSchoolLabel}
            isThpt={effectiveIsThpt}
            breakBeforePage={!printOmrOnly}
          />
        </div>
      )}
      <QuizQrModal open={showQrModal} onClose={() => setShowQrModal(false)} quiz={quiz} />

      {pendingDraftConflictMode && pendingDraft && (() => {
        const draftAnsweredCount = new Set([
          ...Object.keys(pendingDraft.answers || {}),
          ...Object.entries(pendingDraft.tfAnswers || {})
            .filter(([, vals]) => Array.isArray(vals) && vals.some((v) => v !== null))
            .map(([id]) => id),
          ...Object.entries(pendingDraft.shortAnswers || {})
            .filter(([, val]) => Boolean(String(val ?? '').trim()))
            .map(([id]) => id),
          ...Object.entries(pendingDraft.multiSelectAnswers || {})
            .filter(([, vals]) => Array.isArray(vals) && vals.length > 0)
            .map(([id]) => id),
          ...Object.entries(pendingDraft.dropdownMatchAnswers || {})
            .filter(([, vals]) =>
              Array.isArray(vals) && vals.some((v) => Boolean(String(v ?? '').trim())),
            )
            .map(([id]) => id),
        ]).size;
        const draftModeLabel =
          pendingDraft.mode === 'exam'
            ? 'Thi thử'
            : pendingDraft.mode === 'study'
              ? 'Ôn luyện'
              : 'Ôn câu sai';

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs print:hidden"
            onClick={() => setPendingDraftConflictMode(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Xác nhận bài làm dở chưa nộp"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                      Bạn đang có bài làm dở chưa nộp
                    </h3>
                    <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                      Bản nháp: {draftModeLabel}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingDraftConflictMode(null)}
                  aria-label="Đóng thông báo"
                  className="shrink-0 rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3.5 space-y-2 rounded-2xl border border-amber-200/80 bg-amber-50/70 p-3.5 text-xs text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-amber-800/90 dark:text-amber-300">Tiến độ đã làm:</span>
                  <strong>
                    {draftAnsweredCount}/{pendingDraft.questionOrders.length} câu
                  </strong>
                </div>
                {pendingDraft.mode === 'exam' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-amber-800/90 dark:text-amber-300">Thời gian còn lại:</span>
                    <strong>{formatDuration(pendingDraft.secondsLeft)}</strong>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-amber-800/90 dark:text-amber-300">Lưu gần nhất:</span>
                  <strong>{new Date(pendingDraft.savedAt).toLocaleTimeString('vi-VN')}</strong>
                </div>
              </div>

              <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Nếu bạn bắt đầu lượt{' '}
                <strong className="text-slate-900 dark:text-white">
                  {pendingDraftConflictMode === 'exam' ? 'Thi thử' : 'Ôn luyện'}
                </strong>{' '}
                mới, bản nháp đang lưu ở trên sẽ bị xóa.
              </p>

              <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const targetMode = pendingDraftConflictMode;
                    setPendingDraftConflictMode(null);
                    if (targetMode) proceedStartMode(targetMode);
                  }}
                  className="min-w-0 rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-2.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/60"
                >
                  Xóa nháp &amp; Làm bài mới
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingDraftConflictMode(null);
                    restoreSavedDraft();
                  }}
                  className="inline-flex min-w-0 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-amber-600"
                >
                  <Play className="h-3.5 w-3.5 shrink-0" />
                  Khôi phục làm tiếp
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {pendingGuestMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs print:hidden"
          onClick={() => setPendingGuestMode(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Nhắc đăng nhập trước khi làm bài"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                  <Trophy className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Đăng nhập để lưu Bảng vàng?
                  </h3>
                  <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                    Chế độ: {pendingGuestMode === 'exam' ? 'Thi thử' : 'Ôn luyện'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingGuestMode(null)}
                aria-label="Đóng thông báo"
                className="shrink-0 rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3.5 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <p>
                Để <strong className="text-slate-900 dark:text-white">ghi danh lên Bảng vàng (Bảng xếp hạng)</strong> và đồng bộ lịch sử làm bài / Ngân hàng câu sai giữa các thiết bị, bạn cần <strong className="text-slate-900 dark:text-white">đăng nhập trước khi làm và nộp bài</strong>.
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                Nếu làm ở chế độ Khách, kết quả vẫn được chấm bình thường nhưng chỉ lưu tạm trên trình duyệt này.
              </p>
            </div>

            <label className="mt-4 flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-700 select-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              <input
                type="checkbox"
                checked={skipGuestPromptSession}
                onChange={(e) => setSkipGuestPromptSession(e.target.checked)}
                className="h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:border-slate-700"
              />
              <span>Không nhắc lại trong phiên này</span>
            </label>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => {
                  const targetMode = pendingGuestMode;
                  if (skipGuestPromptSession) {
                    dismissGuestAuthPromptForSession();
                  }
                  setPendingGuestMode(null);
                  if (targetMode) startSession(targetMode);
                }}
                className="min-w-0 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Tiếp tục làm với tư cách Khách
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingGuestMode(null);
                  navigate('/login', { state: { from: location.pathname } });
                }}
                className="inline-flex min-w-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700"
              >
                <LogIn className="h-3.5 w-3.5 shrink-0" />
                Đăng nhập ngay
              </button>
            </div>
          </div>
        </div>
      )}
      </>
    );
  }

  // ==================== RESULT SUMMARY SCREEN ====================
  if (phase === 'result') {
    return (
      <QuizResultView
        quiz={quiz}
        userId={user?.id}
        mode={mode}
        isCambridgeExam={isCambridgeExam}
        isEducationPsychQuiz={isEducationPsychQuiz}
        isThptQuiz={isThptQuiz}
        shortAnswerWeight={activeShortAnswerWeight}
        scoreOutOf10={scoreOutOf10}
        correctCount={correctCount}
        elapsedSeconds={elapsedSeconds}
        tabSwitchCount={tabSwitchCount}
        scoreSummary={scoreSummary}
        sessionPartPoints={sessionPartPoints}
        saveSyncWarning={saveSyncWarning}
        hasUserAttempted={hasUserAttempted}
        submitting={submitting}
        ratings={ratings}
        onRatingsChange={setRatings}
        sessionQuestions={sessionQuestions}
        answers={answers}
        tfAnswers={tfAnswers}
        shortAnswers={shortAnswers}
        multiSelectAnswers={multiSelectAnswers}
        dropdownMatchAnswers={dropdownMatchAnswers}
        reportingId={reportingId}
        reportReason={reportReason}
        reportSent={reportSent}
        onToggleReport={(qId) => setReportingId((prev) => (prev === qId ? null : qId))}
        onChangeReportReason={setReportReason}
        onSubmitReport={handleSubmitReport}
        onRetry={() => startSession(mode)}
        onPracticeWrong={(wrongOnes) => startSession('mistakes', wrongOnes)}
        onBackToLobby={() => setPhase('lobby')}
        bookmarkedQuestionIds={bookmarkedQuestionIds}
        onToggleBookmarkQuestion={(qId) => void handleToggleQuestionBookmark(qId)}
      />
    );
  }

  // ==================== RUNNING QUIZ SCREEN ====================
  const activeQ = sessionQuestions[currentIndex];
  const activeIsTf = isTrueFalseQuestion(activeQ);
  const activeIsShort = isShortAnswerQuestion(activeQ);
  const activeIsMulti = isMultiSelectQuestion(activeQ);
  const activeIsDropdown = isDropdownMatchQuestion(activeQ);
  const selectedOrig = answers[activeQ.id];
  const activeTfPicked = normalizeTrueFalseSelection(tfAnswers[activeQ.id], activeQ.options.length);
  const activeTfExpected = getNormalizedTrueFalseAnswers(activeQ);
  const activeShortText = shortAnswers[activeQ.id] ?? '';
  const activeMultiPicked = multiSelectAnswers[activeQ.id] ?? [];
  const activeMultiExpected = getNormalizedCorrectIndices(activeQ);
  const activeDropdownPicked = dropdownMatchAnswers[activeQ.id] ?? {};
  const activeDropdownItems = getNormalizedMatchItems(activeQ);
  const activeEval = evaluateQuestionResult(
    activeQ,
    {
      selectedIndex: selectedOrig ?? null,
      selectedIndices: activeMultiPicked,
      tfSelected: activeTfPicked,
      shortAnswerText: activeShortText,
      matchAnswers: activeDropdownPicked,
    },
    {
      isEducationPsych: isEducationPsychQuiz,
      isMatrixTheory: isMatrixTheoryQuiz,
      isThptMath: isThptMathQuiz,
      shortAnswerWeight: activeShortAnswerWeight,
    },
  );
  const showInstantFeedback = activeIsTf
    ? mode === 'study' && Boolean(checkedTfMap[activeQ.id])
    : activeIsShort
      ? mode === 'study' && Boolean(checkedShortMap[activeQ.id])
      : activeIsMulti
        ? mode === 'study' && Boolean(checkedMultiMap[activeQ.id])
        : activeIsDropdown
          ? mode === 'study' && Boolean(checkedDropdownMap[activeQ.id])
          : mode === 'study' && selectedOrig !== undefined;

  const isQuestionComplete = (q: PreparedQuestion) => {
    if (isTrueFalseQuestion(q)) {
      return normalizeTrueFalseSelection(tfAnswers[q.id], q.options.length).every((v) => v !== null);
    }
    if (isShortAnswerQuestion(q)) {
      return Boolean((shortAnswers[q.id] ?? '').trim());
    }
    if (isMultiSelectQuestion(q)) {
      return (multiSelectAnswers[q.id]?.length ?? 0) > 0;
    }
    if (isDropdownMatchQuestion(q)) {
      const items = getNormalizedMatchItems(q);
      const map = dropdownMatchAnswers[q.id] ?? {};
      return items.length > 0 && items.every((_, mIdx) => Boolean((map[String(mIdx)] ?? '').trim()));
    }
    return answers[q.id] !== undefined;
  };

  const answeredCount = sessionQuestions.filter(isQuestionComplete).length;
  const unansweredCount = sessionQuestions.length - answeredCount;
  const flaggedCount = sessionQuestions.filter((q) => flagged[q.id]).length;
  const firstUnansweredIdx = sessionQuestions.findIndex((q) => !isQuestionComplete(q));
  const firstFlaggedIdx = sessionQuestions.findIndex((q) => flagged[q.id]);

  const handleReviewFromModal = () => {
    setShowSubmitConfirm(false);
    if (firstUnansweredIdx >= 0) {
      setCurrentIndex(firstUnansweredIdx);
    } else if (firstFlaggedIdx >= 0) {
      setCurrentIndex(firstFlaggedIdx);
    }
  };
  const activePassage = activeQ.passage?.trim() || '';
  const activePassageRange = activePassage
    ? getPassageRangeAtIndex(sessionQuestions, currentIndex, activePassage)
    : null;

  const questionCard = (
    <QuizQuestionCard
      activeQ={activeQ}
      currentIndex={currentIndex}
      totalQuestions={sessionQuestions.length}
      mode={mode}
      activeIsTf={activeIsTf}
      activeIsShort={activeIsShort}
      activeIsMulti={activeIsMulti}
      activeIsDropdown={activeIsDropdown}
      selectedOrig={selectedOrig}
      activeTfPicked={activeTfPicked}
      activeTfExpected={activeTfExpected}
      activeShortText={activeShortText}
      activeMultiPicked={activeMultiPicked}
      activeMultiExpected={activeMultiExpected}
      activeDropdownPicked={activeDropdownPicked}
      activeDropdownItems={activeDropdownItems}
      activeEval={activeEval}
      showInstantFeedback={showInstantFeedback}
      scoreSummary={scoreSummary}
      sessionPartPoints={sessionPartPoints}
      isFlagged={Boolean(flagged[activeQ.id])}
      onToggleFlag={(qId) => setFlagged((prev) => ({ ...prev, [qId]: !prev[qId] }))}
      isBookmarked={bookmarkedQuestionIds.has(activeQ.id)}
      onToggleBookmark={(qId) => void handleToggleQuestionBookmark(qId)}
      canReport={Boolean(user)}
      reportingId={reportingId}
      reportReason={reportReason}
      isReportSent={Boolean(reportSent[activeQ.id])}
      onToggleReport={(qId) => setReportingId((prev) => (prev === qId ? null : qId))}
      onChangeReportReason={setReportReason}
      onSubmitReport={handleSubmitReport}
      highlights={highlightsByKey[`question:${activeQ.id}`] ?? []}
      activeHighlightColor={highlightColor}
      onChangeHighlightColor={setHighlightColor}
      onClearQuestionHighlights={handleClearQuestionHighlights}
      onAddHighlight={handleAddHighlight}
      onRequestRemoveHighlight={handleRequestRemoveHighlight}
      eliminatedOrigIndices={eliminatedByQuestion[activeQ.id] ?? []}
      onToggleEliminateOption={handleToggleEliminateOption}
      scratchpadText={scratchpadText}
      onChangeScratchpad={setScratchpadText}
      isScratchpadOpen={isScratchpadOpen}
      onToggleScratchpad={() => setIsScratchpadOpen((v) => !v)}
      onSelectOption={handleSelectOption}
      onSelectTrueFalseSub={handleSelectTrueFalseSub}
      onCheckTrueFalseQuestion={handleCheckTrueFalseQuestion}
      onChangeShortAnswer={handleChangeShortAnswer}
      onCheckShortAnswerQuestion={handleCheckShortAnswerQuestion}
      onToggleMultiSelectOption={handleToggleMultiSelectOption}
      onCheckMultiSelectQuestion={handleCheckMultiSelectQuestion}
      onSelectDropdownMatchItem={handleSelectDropdownMatchItem}
      onCheckDropdownMatchQuestion={handleCheckDropdownMatchQuestion}
      onPrev={() => setCurrentIndex((i) => Math.max(0, i - 1))}
      onNext={() => setCurrentIndex((i) => Math.min(sessionQuestions.length - 1, i + 1))}
      onRequestSubmit={() => setShowSubmitConfirm(true)}
    />
  );

  const paletteCard = (
    <QuizSidebarNav
      sessionQuestions={sessionQuestions}
      currentIndex={currentIndex}
      onSelectIndex={setCurrentIndex}
      mode={mode}
      answers={answers}
      tfAnswers={tfAnswers}
      checkedTfMap={checkedTfMap}
      shortAnswers={shortAnswers}
      checkedShortMap={checkedShortMap}
      multiSelectAnswers={multiSelectAnswers}
      checkedMultiMap={checkedMultiMap}
      dropdownMatchAnswers={dropdownMatchAnswers}
      checkedDropdownMap={checkedDropdownMap}
      flagged={flagged}
      isEducationPsychQuiz={isEducationPsychQuiz}
      isQuestionComplete={isQuestionComplete}
    />
  );

  return (
    <div
      className={`mx-auto max-w-7xl px-4 py-6 sm:px-6 ${isCambridgeExam ? 'cambridge-exam' : ''}`}
      onCopy={(e) => {
        if (mode === 'exam' && !isEditableTarget(e.target)) {
          e.preventDefault();
        }
      }}
      onCut={(e) => {
        if (mode === 'exam' && !isEditableTarget(e.target)) {
          e.preventDefault();
        }
      }}
      onContextMenu={(e) => {
        const markEl = (e.target as HTMLElement | null)?.closest('mark[data-hl-id]');
        if (markEl) return;
        if (mode === 'exam' && !isEditableTarget(e.target)) {
          e.preventDefault();
        }
      }}
    >
      {/* Top Sticky Session Bar + Focus Sanctuary Progress Bar */}
      <div className="sticky top-1.5 z-30 -mx-1 mb-3 rounded-xl bg-slate-50/90 px-1 pt-0.5 pb-1 backdrop-blur-md sm:top-2 sm:mb-5 sm:rounded-2xl dark:bg-slate-950/90">
        <div className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-white/95 px-2.5 py-1.5 shadow-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:rounded-2xl sm:px-4 sm:py-3 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="min-w-0 sm:flex-1">
            <span className="hidden text-[11px] font-bold tracking-wide text-indigo-600 uppercase sm:block dark:text-indigo-400">
              {mode === 'exam' ? 'Chế độ Thi thử' : mode === 'study' ? 'Chế độ Ôn tập' : 'Ôn lại câu sai'}
            </span>
            <h1 className="cambridge-title truncate text-xs font-bold text-slate-900 sm:text-sm dark:text-white">
              {quiz.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1.5 sm:justify-end sm:gap-3">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <div className="rounded-xl bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-700 tabular-nums sm:px-3 sm:py-1.5 sm:text-xs dark:bg-slate-800 dark:text-slate-200">
                <span className="hidden sm:inline">Đã làm: </span>
                {answeredCount}/{sessionQuestions.length}
              </div>
              {mode === 'exam' ? (
                <>
                  <div
                    className={`inline-flex items-center gap-1 rounded-xl px-2 py-1 font-mono text-[11px] font-bold tabular-nums sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-xs ${
                      secondsLeft < 120
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                        : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                    }`}
                  >
                    <Clock className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />
                    {formatDuration(secondsLeft)}
                  </div>
                  {tabSwitchCount > 0 && (
                    <div
                      title="Số lần chuyển tab hoặc ẩn cửa sổ trong bài thi"
                      className="inline-flex items-center gap-1 rounded-xl bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-800 tabular-nums sm:px-2.5 sm:py-1.5 sm:text-xs dark:bg-amber-950/60 dark:text-amber-300"
                    >
                      <EyeOff className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" /> {tabSwitchCount}
                    </div>
                  )}
                </>
              ) : (
                <div
                  title="Không giới hạn thời gian — bạn có thể làm bài thoải mái"
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 px-2 py-1 font-mono text-[11px] font-bold text-emerald-700 tabular-nums sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-xs dark:bg-emerald-950/60 dark:text-emerald-300"
                >
                  <span className="sm:hidden">∞</span>
                  <span className="hidden sm:inline">∞ Không giới hạn</span>
                  <span className="opacity-60">•</span>
                  <span>{formatDuration(elapsedSeconds)}</span>
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={handlePauseAndExit}
                title="Lưu nháp tiến độ hiện tại và quay lại sảnh bộ đề"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 sm:gap-1.5 sm:px-3.5 sm:py-2 sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <PauseCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="sm:hidden">Thoát</span>
                <span className="hidden sm:inline">Tạm thoát</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSubmitConfirm(true)}
                className="hnue-spring-btn hnue-cta-gloss rounded-xl bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 sm:px-3.5 sm:py-2 sm:text-xs"
              >
                <span className="sm:hidden">Nộp bài</span>
                <span className="hidden sm:inline">Nộp bài &amp; Chấm điểm</span>
              </button>
            </div>
          </div>
        </div>
        {(() => {
          const pct =
            sessionQuestions.length > 0
              ? Math.min(100, Math.max(0, (answeredCount / sessionQuestions.length) * 100))
              : 0;
          const isComplete = sessionQuestions.length > 0 && answeredCount >= sessionQuestions.length;
          return (
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(pct)}
              aria-label="Tiến độ hoàn thành câu hỏi"
              className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-slate-200/80 sm:mt-2 dark:bg-slate-800/80"
            >
              <div
                style={{ width: `${pct}%` }}
                className={`h-full rounded-full transition-all duration-500 ease-out ${
                  isComplete
                    ? 'bg-gradient-to-r from-emerald-400 via-teal-400 to-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.65)]'
                    : 'bg-gradient-to-r from-indigo-500 via-violet-500 to-sky-400 shadow-[0_0_10px_rgba(99,102,241,0.58)] love:from-pink-400 love:via-rose-400 love:to-sky-400 love:shadow-[0_0_10px_rgba(236,72,153,0.55)] guts:from-rose-500 guts:via-fuchsia-500 guts:to-purple-400 guts:shadow-[0_0_10px_rgba(244,63,94,0.65)]'
                }`}
              />
            </div>
          );
        })()}
      </div>

      {tabWarning && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{tabWarning}</span>
          </div>
          <button
            type="button"
            onClick={() => setTabWarning(null)}
            className="rounded-lg p-1 hover:bg-amber-200/60 dark:hover:bg-amber-900/50"
            title="Đóng thông báo"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="grid scroll-mt-24 items-start gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-8">
          {activePassage && (
            <div className="rounded-3xl border border-indigo-200/80 bg-white p-5 shadow-xs sm:p-6 dark:border-indigo-900/60 dark:bg-slate-900">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                <span className="cambridge-label inline-flex items-center gap-2 text-xs font-extrabold tracking-wide text-indigo-700 uppercase dark:text-indigo-300">
                  <BookOpen className="h-4 w-4" />
                  Đoạn văn đọc hiểu
                </span>
                {activePassageRange && (
                  <span className="cambridge-label rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                    {formatPassageScope(
                      activePassageRange.startNum,
                      activePassageRange.endNum,
                      isCambridgeExam,
                    )}
                  </span>
                )}
              </div>
              <div className="cambridge-reading max-h-[42vh] overflow-y-auto pr-1 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                <HighlightableContent
                  targetKey={`passage:${activePassage}`}
                  content={activePassage}
                  highlights={highlightsByKey[`passage:${activePassage}`] ?? []}
                  activeColor={highlightColor}
                  onAddHighlight={(hl) => handleAddHighlight(`passage:${activePassage}`, hl)}
                  onRequestRemove={(hlId) =>
                    handleRequestRemoveHighlight(`passage:${activePassage}`, hlId)
                  }
                  clearSelectionAfterHighlight={true}
                />
              </div>
            </div>
          )}
          {questionCard}
        </div>
        <aside className="min-w-0 lg:sticky lg:top-24 lg:col-span-4">{paletteCard}</aside>
      </div>

      {leaveBlocker.state === 'blocked' && (
        <div
          className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => leaveBlocker.reset()}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="leave-quiz-title"
            className="hnue-liquid-modal w-full max-w-md rounded-3xl border p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h2
                    id="leave-quiz-title"
                    className="text-base font-extrabold text-slate-900 dark:text-white"
                  >
                    Tạm rời khỏi bài thi?
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Bài thi đang chạy — tiến độ đã được tự động lưu nháp
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => leaveBlocker.reset()}
                aria-label="Đóng hộp thoại"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              <p className="line-clamp-1 font-bold text-slate-900 dark:text-white">{quiz.title}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <span>
                  Đã trả lời: <strong className="text-slate-800 dark:text-slate-200">{answeredCount}/{sessionQuestions.length}</strong> câu
                </span>
                {mode === 'exam' && (
                  <span>
                    Thời gian còn: <strong className="font-mono text-indigo-600 dark:text-indigo-400">{formatDuration(secondsLeft)}</strong>
                  </span>
                )}
              </div>
              <p className="mt-2 leading-relaxed">
                Bạn có thể quay lại sảnh đề hoặc khôi phục bản nháp này bất kỳ lúc nào. Bạn chắc chắn muốn rời trang làm bài?
              </p>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={handleConfirmLeaveRoute}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-900/50"
              >
                <PauseCircle className="h-3.5 w-3.5" />
                Lưu nháp & Rời trang
              </button>
              <button
                type="button"
                onClick={() => leaveBlocker.reset()}
                className="hnue-spring-btn inline-flex items-center justify-center rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700"
              >
                Ở lại làm tiếp
              </button>
            </div>
          </div>
        </div>
      )}

      {showSubmitConfirm && (
        <div
          className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setShowSubmitConfirm(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="submit-confirm-title"
            className="hnue-liquid-modal w-full max-w-md rounded-3xl border p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div>
                  <h2
                    id="submit-confirm-title"
                    className="text-base font-extrabold text-slate-900 dark:text-white"
                  >
                    Xác nhận nộp bài?
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Kiểm tra lại tiến độ trước khi hệ thống chấm điểm
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSubmitConfirm(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                aria-label="Đóng hộp thoại"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
                <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <Clock className="h-3.5 w-3.5" />
                  {mode === 'exam' ? 'Thời gian còn lại' : 'Thời gian đã làm'}
                </div>
                <div className="font-mono text-base font-extrabold text-slate-900 tabular-nums dark:text-white">
                  {mode === 'exam' ? `Còn ${formatDuration(secondsLeft)}` : formatDuration(elapsedSeconds)}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
                <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Số câu đã trả lời
                </div>
                <div className="text-base font-extrabold text-slate-900 tabular-nums dark:text-white">
                  {answeredCount} / {sessionQuestions.length}
                </div>
              </div>
            </div>

            {unansweredCount > 0 || flaggedCount > 0 ? (
              <div className="mt-4 space-y-1.5 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  Lưu ý trước khi nộp bài:
                </div>
                {unansweredCount > 0 && (
                  <div className="space-y-1.5">
                    <p>
                      • Vẫn còn <strong>{unansweredCount}</strong> câu chưa chọn đáp án (bấm vào số câu để điền nhanh):
                    </p>
                    <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto pt-0.5">
                      {sessionQuestions.map((q, idx) =>
                        isQuestionComplete(q) ? null : (
                          <button
                            key={q.id}
                            type="button"
                            onClick={() => {
                              setShowSubmitConfirm(false);
                              setCurrentIndex(idx);
                            }}
                            className="rounded-lg border border-amber-300 bg-white px-2 py-1 text-[11px] font-bold text-amber-900 transition hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-900/40"
                          >
                            Câu {idx + 1}
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                )}
                {flaggedCount > 0 && (
                  <p className="flex items-center gap-1">
                    <Flag className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      Có <strong>{flaggedCount}</strong> câu đang gắn cờ xem lại.
                    </span>
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  Bạn đã hoàn thành toàn bộ {sessionQuestions.length} câu hỏi và không còn câu gắn cờ.
                </span>
              </div>
            )}

            <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={handleReviewFromModal}
                className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Xem lại bài
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={submitQuiz}
                className="inline-flex items-center justify-center rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
              >
                Nộp bài luôn
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
