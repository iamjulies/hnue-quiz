import { useEffect, useMemo, useRef, useState } from 'react';
import {
  useBlocker,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { isEnglishQuizContext, isMatrixCourseContext } from '../../lib/ai';
import { isAdminEmail } from '../../lib/admin';
import { useAuth } from '../../lib/auth';
import {
  BOOKMARKS_CHANGED_EVENT,
  fetchBookmarkIds,
  getBookmarkCacheKey,
  toggleQuizBookmark,
} from '../../lib/bookmarks';
import { invalidateCache, loadSWR } from '../../lib/cache';
import { launchCelebrationFireworks } from '../../lib/celebration';
import {
  beaconLeaveLiveQuiz,
  cfAttempts,
  cfContent,
  cfReports,
  getOrCreateLiveQuizSessionId,
  isCfPrimaryActive,
  pingLiveQuizActivity,
} from '../../lib/cfDataApi';
import { usePageMeta } from '../../lib/pageMeta';
import { usePresence } from '../../lib/presence';
import { useTheme } from '../../lib/theme';
import { printWithKatexReady, sanitizeFileTitle } from '../../lib/print';
import { appendUpdatedVersionParam, buildOriginPathUrl } from '../../lib/shareUrl';
import {
  fetchBookmarkedQuestionIds,
  QUESTION_BOOKMARKS_CHANGED_EVENT,
  toggleQuestionBookmark,
} from '../../lib/questionBookmarks';
import {
  clearAllQuizDraft,
  countDraftAnswered,
  saveLocalQuizDraft,
  upsertCloudQuizDraft,
} from '../../lib/quizDrafts';
import { applyQuizHypeState, canQuizBeHyped, toggleQuizAuthorHype } from '../../lib/quizHype';
import { useQuizSession } from '../../lib/quizSession';
import {
  computePartScalePoints,
  createEmptyTrueFalseSelection,
  evaluateQuestionResult,
  isEducationPsychCourseContext,
  isMatrixTheoryCourseContext,
  isMcqQuestion,
  isThptCourseContext,
  isThptMathCourseContext,
  isWritingQuestion,
  normalizeTrueFalseSelection,
  shouldLockOptionShuffle,
  shuffleArray,
  summarizeSessionResults,
} from '../../lib/scoring';
import { gradeSingleWritingTask } from '../../lib/writingGrader';
import { wrapWritingGradeForStorage, type WritingGradeResult } from '../../lib/writingTasks';
import { playCelebration, playCorrect, playTap, playWrong } from '../../lib/sfx';
import {
  getBrandConfig,
  isCourseBridgedToEnglish,
  isCourseEnglish,
  isCourseThpt,
  useStudyTrack,
} from '../../lib/studyTrack';
import { supabase, syncRecordToD1 } from '../../lib/supabase';
import type { UserQuizProgress } from '../../lib/userQuizProgress';
import type {
  Attempt,
  Question,
  Quiz,
  QuizMode,
  QuizRating,
  TrueFalseSelectionTuple,
} from '../../types/database';
import {
  mergeHighlightIntervals,
  type HighlightColor,
  type TextHighlight,
} from '../HighlightableContent';
import { generateOmrQrDataUrl } from '../OmrAnswerSheet';
import { generateQuizQrDataUrl } from '../QuizQrModal';
import {
  computeQuizPrintMeta,
  dismissGuestAuthPromptForSession,
  isEditableTarget,
  isGuestAuthPromptDismissed,
  loadQuizBundle,
  orderPoolByPartAndShuffle,
  persistQuizSubmission,
} from './quizSubmitHelpers';
import { clearExamListeningPlays } from './ListeningAudioPlayer';
import type { PreparedQuestion, QuizDraft } from './quizUtils';

export function useQuizSessionController() {
  const { quizId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const autoPrintedRef = useRef(false);
  const location = useLocation();
  const { user } = useAuth();
  const { theme } = useTheme();
  const { setSession, clearSession } = useQuizSession();
  const { setActiveQuizActivity } = usePresence();

  const { isThpt: trackIsThpt, isEnglish: trackIsEnglish } = useStudyTrack();
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const effectiveIsThpt = trackIsThpt || isCourseThpt(quiz?.course);
  const effectiveIsEnglishTrack =
    !effectiveIsThpt &&
    (trackIsEnglish || isCourseEnglish(quiz?.course) || isCourseBridgedToEnglish(quiz?.course));
  const activeBrand = getBrandConfig(
    effectiveIsThpt ? 'thpt' : effectiveIsEnglishTrack ? 'english' : 'university',
  );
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
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [tfAnswers, setTfAnswers] = useState<Record<string, TrueFalseSelectionTuple>>({});
  const [checkedTfMap, setCheckedTfMap] = useState<Record<string, boolean>>({});
  const [shortAnswers, setShortAnswers] = useState<Record<string, string>>({});
  const [checkedShortMap, setCheckedShortMap] = useState<Record<string, boolean>>({});
  const [multiSelectAnswers, setMultiSelectAnswers] = useState<Record<string, number[]>>({});
  const [checkedMultiMap, setCheckedMultiMap] = useState<Record<string, boolean>>({});
  const [dropdownMatchAnswers, setDropdownMatchAnswers] = useState<
    Record<string, Record<string, string>>
  >({});
  const [checkedDropdownMap, setCheckedDropdownMap] = useState<Record<string, boolean>>({});
  const [writingGrades, setWritingGrades] = useState<Record<string, WritingGradeResult>>({});
  const [writingGradeErrors, setWritingGradeErrors] = useState<Record<string, string>>({});
  const [gradingWritingIds, setGradingWritingIds] = useState<Record<string, boolean>>({});
  const lastSavedAttemptIdRef = useRef<string | null>(null);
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

  const [highlightsByKey, setHighlightsByKey] = useState<Record<string, TextHighlight[]>>({});
  const [highlightColor, setHighlightColor] = useState<HighlightColor>('yellow');
  const [eliminatedByQuestion, setEliminatedByQuestion] = useState<Record<string, number[]>>({});
  const [scratchpadText, setScratchpadText] = useState('');
  const [isScratchpadOpen, setIsScratchpadOpen] = useState(false);

  const [reportingId, setReportingId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportSent, setReportSent] = useState<Record<string, boolean>>({});
  const [lockedCollectionInfo, setLockedCollectionInfo] = useState<{
    id: string;
    title: string;
    price_vnd: number;
  } | null>(null);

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
      const bundle = await loadQuizBundle({
        quizId: currentQuizId,
        userId: user?.id,
        isAdmin: isAdminEmail(user?.email),
      });
      if (!active) return;

      setQuiz(bundle.quiz);
      setRawQuestions(bundle.questions);
      setLockedCollectionInfo(bundle.lockedCollectionInfo);
      setLeaderboard(bundle.leaderboard);
      setRatings(bundle.ratings);
      setUserQuizProgress(bundle.userProgress);
      setHasUserAttempted(bundle.hasUserAttempted);
      setPendingDraft(bundle.pendingDraft);
      setWrongQuestionIds(bundle.wrongQuestionIds);
      setOpenReportsCount(bundle.openReportsCount);
      setLoading(false);
    }

    void load();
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

  useEffect(() => {
    if (
      phase !== 'running' ||
      isSubmittedRef.current ||
      !user?.id ||
      !quizId ||
      sessionQuestions.length === 0
    ) {
      return;
    }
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

      if (user?.id) {
        return () => {
          setActiveQuizActivity(null);
        };
      }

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
    if (quizId) {
      void clearAllQuizDraft(quizId, user?.id);
      clearExamListeningPlays(quizId);
    }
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

  const isCambridgeExam = isEnglishQuizContext({
    courseName: quiz?.course?.name,
    courseCode: quiz?.course?.code,
    title: quiz?.title,
  });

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
  const activeShortAnswerWeight = isMatrixTheoryQuiz || isThptMathQuiz ? 2 : 1;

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
    clearExamListeningPlays(quiz.id);
    setPendingDraft(null);

    const orderedQuestions = orderPoolByPartAndShuffle(pool, quiz.shuffle_questions, {
      isEnglish: isCambridgeExam,
      referencePool: rawQuestions,
    });
    const prepared: PreparedQuestion[] = orderedQuestions.map((q) => {
      const indices = q.options.map((_, i) => i);
      const canShuffleOpts =
        isMcqQuestion(q) && quiz.shuffle_options && !shouldLockOptionShuffle(q);
      return {
        ...q,
        optionOrder: canShuffleOpts ? shuffleArray(indices) : indices,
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
    setWritingGrades({});
    setWritingGradeErrors({});
    setGradingWritingIds({});
    lastSavedAttemptIdRef.current = null;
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

  const handleContinueAsGuest = (targetMode: 'exam' | 'study', skipNextTime: boolean) => {
    if (skipNextTime) {
      dismissGuestAuthPromptForSession();
    }
    setPendingGuestMode(null);
    startSession(targetMode);
  };

  const handleSelectOption = (questionId: string, originalIndex: number) => {
    if (phase !== 'running') return;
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
    const subCount = sessionQuestions.find((item) => item.id === questionId)?.options.length ?? 4;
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
        if (keyLower >= '1' && keyLower <= '8') {
          dispIdx = Number(keyLower) - 1;
        } else if (keyLower >= 'a' && keyLower <= 'h') {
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

  const handleRequestRemoveHighlight = (targetKey: string, highlightId: string) => {
    setHighlightsByKey((prev) => ({
      ...prev,
      [targetKey]: (prev[targetKey] ?? []).filter((h) => h.id !== highlightId),
    }));
  };

  const handleClearQuestionHighlights = (questionId: string) => {
    const exactKey = `question:${questionId}`;
    const prefix = `${exactKey}:`;
    setHighlightsByKey((prev) => {
      const keysToDelete = Object.keys(prev).filter(
        (k) => (k === exactKey || k.startsWith(prefix)) && (prev[k]?.length ?? 0) > 0,
      );
      if (keysToDelete.length === 0) return prev;
      const next = { ...prev };
      for (const k of keysToDelete) {
        delete next[k];
      }
      return next;
    });
  };

  const handleClearAllHighlights = () => {
    setHighlightsByKey((prev) => (Object.keys(prev).length === 0 ? prev : {}));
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
        writingGrades,
      }),
    [
      sessionQuestions,
      answers,
      tfAnswers,
      shortAnswers,
      multiSelectAnswers,
      dropdownMatchAnswers,
      writingGrades,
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

  const printMeta = useMemo(
    () =>
      computeQuizPrintMeta(
        rawQuestions,
        isCambridgeExam,
        isEducationPsychQuiz,
        activeShortAnswerWeight,
      ),
    [rawQuestions, isCambridgeExam, isEducationPsychQuiz, activeShortAnswerWeight],
  );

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
    celebrationCleanupRef.current = launchCelebrationFireworks({ theme });
  }, [phase, scoreOutOf10, theme]);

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
    if (quiz) {
      void clearAllQuizDraft(quiz.id, user?.id);
      clearExamListeningPlays(quiz.id);
    }
    setPendingDraft(null);
    setShowSubmitConfirm(false);
    setSubmitting(true);
    setSaveSyncWarning(null);
    setPhase('result');
    setTabWarning(null);

    try {
      let effectiveWritingGrades = { ...writingGrades };
      const writingQs = sessionQuestions.filter((q) => isWritingQuestion(q));
      if (writingQs.length > 0) {
        const nextErrors: Record<string, string> = {};
        const pendingMap: Record<string, boolean> = {};
        for (const wq of writingQs) {
          pendingMap[wq.id] = true;
        }
        setGradingWritingIds(pendingMap);

        await Promise.all(
          writingQs.map(async (wq) => {
            try {
              const graded = await gradeSingleWritingTask({
                question: wq,
                rawResponse: shortAnswers[wq.id] ?? '',
                isLoggedIn: Boolean(user?.id),
              });
              effectiveWritingGrades = {
                ...effectiveWritingGrades,
                [wq.id]: graded,
              };
            } catch (err) {
              nextErrors[wq.id] =
                err instanceof Error ? err.message : 'Không thể chấm bài Writing lúc này.';
            } finally {
              setGradingWritingIds((prev) => ({ ...prev, [wq.id]: false }));
            }
          }),
        );

        setWritingGrades(effectiveWritingGrades);
        setWritingGradeErrors(nextErrors);
      }

      const finalSummary =
        writingQs.length > 0
          ? summarizeSessionResults(sessionQuestions, answers, tfAnswers, {
              isEducationPsych: isEducationPsychQuiz,
              isMatrixTheory: isMatrixTheoryQuiz,
              isThptMath: isThptMathQuiz,
              shortAnswerWeight: activeShortAnswerWeight,
              shortAnswers,
              multiSelectAnswers,
              dropdownMatchAnswers,
              writingGrades: effectiveWritingGrades,
            })
          : scoreSummary;
      const finalScoreOutOf10 = finalSummary.scoreOutOf10;
      const finalCorrectCount = finalSummary.fullCorrectCount;

      const result = await persistQuizSubmission({
        quiz,
        userId: user?.id,
        mode,
        sessionQuestions,
        rawQuestionsCount: rawQuestions.length,
        answers,
        tfAnswers,
        shortAnswers,
        multiSelectAnswers,
        dropdownMatchAnswers,
        writingGrades: effectiveWritingGrades,
        scoreOutOf10: finalScoreOutOf10,
        correctCount: finalCorrectCount,
        elapsedSeconds,
        finalTabSwitches: mode === 'exam' ? tabSwitchCount : 0,
        isEducationPsychQuiz,
        isMatrixTheoryQuiz,
        isThptMathQuiz,
        activeShortAnswerWeight,
        fallbackLeaderboard: leaderboard,
        onWrongTransition: (updates) => {
          setWrongQuestionIds((prev) => {
            const next = new Set(prev);
            for (const { questionId, action } of updates) {
              if (action === 'wrong') next.add(questionId);
              else if (action === 'master') next.delete(questionId);
            }
            return next;
          });
        },
        onUserAttemptSaved: () => {
          setHasUserAttempted(true);
          if (mode === 'exam' || mode === 'study') {
            setUserQuizProgress((prev) => ({
              bestScore: prev ? Math.max(prev.bestScore, finalScoreOutOf10) : finalScoreOutOf10,
              latestScore: finalScoreOutOf10,
              userAttempts: (prev?.userAttempts ?? 0) + 1,
              latestAt: new Date().toISOString(),
            }));
          }
        },
      });
      if (result.savedAttemptId) {
        lastSavedAttemptIdRef.current = result.savedAttemptId;
      }
      if (result.saveSyncWarning) {
        setSaveSyncWarning(result.saveSyncWarning);
      }
      if (result.nextLeaderboard) {
        setLeaderboard(result.nextLeaderboard);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryWritingGrade = async (questionId: string) => {
    const targetQ = sessionQuestions.find((item) => item.id === questionId);
    if (!targetQ || !isWritingQuestion(targetQ)) return;
    setGradingWritingIds((prev) => ({ ...prev, [questionId]: true }));
    setWritingGradeErrors((prev) => {
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
    try {
      const graded = await gradeSingleWritingTask({
        question: targetQ,
        rawResponse: shortAnswers[questionId] ?? '',
        isLoggedIn: Boolean(user?.id),
      });
      const nextGrades = { ...writingGrades, [questionId]: graded };
      setWritingGrades(nextGrades);

      if (user?.id && lastSavedAttemptIdRef.current && isCfPrimaryActive()) {
        const nextSummary = summarizeSessionResults(sessionQuestions, answers, tfAnswers, {
          isEducationPsych: isEducationPsychQuiz,
          isMatrixTheory: isMatrixTheoryQuiz,
          isThptMath: isThptMathQuiz,
          shortAnswerWeight: activeShortAnswerWeight,
          shortAnswers,
          multiSelectAnswers,
          dropdownMatchAnswers,
          writingGrades: nextGrades,
        });
        const nextAnswerPayloads = sessionQuestions.map((qItem) => {
          const ev = evaluateQuestionResult(
            qItem,
            {
              selectedIndex: answers[qItem.id] ?? null,
              selectedIndices: multiSelectAnswers[qItem.id] ?? null,
              tfSelected: tfAnswers[qItem.id] ?? null,
              shortAnswerText: shortAnswers[qItem.id] ?? null,
              matchAnswers: dropdownMatchAnswers[qItem.id] ?? null,
              writingGrade: nextGrades[qItem.id] ?? null,
            },
            {
              isEducationPsych: isEducationPsychQuiz,
              isMatrixTheory: isMatrixTheoryQuiz,
              isThptMath: isThptMathQuiz,
              shortAnswerWeight: activeShortAnswerWeight,
              writingGrades: nextGrades,
            },
          );
          const isW = isWritingQuestion(qItem);
          return {
            question_id: qItem.id,
            selected_index: ev.questionType === 'mcq' ? (answers[qItem.id] ?? null) : null,
            selected_indices:
              ev.questionType === 'multi_select' ? (multiSelectAnswers[qItem.id] ?? []) : null,
            tf_selected:
              ev.questionType === 'true_false'
                ? normalizeTrueFalseSelection(tfAnswers[qItem.id], qItem.options.length)
                : null,
            short_answer_text: isW
              ? (shortAnswers[qItem.id] ?? null)
              : ev.questionType === 'short_answer'
                ? (shortAnswers[qItem.id]?.trim() || null)
                : null,
            match_answers: isW
              ? nextGrades[qItem.id]
                ? wrapWritingGradeForStorage(nextGrades[qItem.id])
                : null
              : ev.questionType === 'dropdown_match'
                ? (dropdownMatchAnswers[qItem.id] ?? {})
                : null,
            earned_ratio: ev.earnedRatio,
            is_correct: ev.isFullyCorrect,
          };
        });
        await cfAttempts
          .update(lastSavedAttemptIdRef.current, {
            score: nextSummary.scoreOutOf10,
            correct_count: nextSummary.fullCorrectCount,
            total_questions: sessionQuestions.length,
            answers: nextAnswerPayloads,
          })
          .catch(() => {});
      }
    } catch (err) {
      setWritingGradeErrors((prev) => ({
        ...prev,
        [questionId]:
          err instanceof Error ? err.message : 'Không thể chấm bài Writing lúc này.',
      }));
    } finally {
      setGradingWritingIds((prev) => ({ ...prev, [questionId]: false }));
    }
  };

  // Auto-submit when timer hits 0 in exam mode
  useEffect(() => {
    if (phase === 'running' && mode === 'exam' && secondsLeft === 0 && elapsedSeconds > 0) {
      void submitQuiz();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft, phase, mode]);

  const handleCopyShareLink = () => {
    if (!quiz) return;
    navigator.clipboard.writeText(
      appendUpdatedVersionParam(buildOriginPathUrl(`quiz/${quiz.id}`), quiz),
    );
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
          totalQuestions:
            printMeta.omrMcqCount +
            printMeta.omrMultiCount +
            printMeta.omrTfCount +
            printMeta.omrShortCount +
            printMeta.omrDropdownCount,
          mcqCount: printMeta.omrMcqCount,
          multiCount: printMeta.omrMultiCount,
          tfCount: printMeta.omrTfCount,
          shortCount: printMeta.omrShortCount,
          dropdownCount: printMeta.omrDropdownCount,
          multiOptionCounts: printMeta.omrMultiOptionCounts,
          tfStatementCounts: printMeta.omrTfStatementCounts,
          dropdownSpecs: printMeta.omrDropdownSpecs,
        });
        setOmrQrDataUrl(omrUrl);
      } catch {
        // proceed with print even if OMR QR generation fails
      }
    }

    const coursePart = sanitizeFileTitle(quiz.course?.name || 'Tong hop') || 'Tong hop';
    const codePart = sanitizeFileTitle(quiz.share_code || quiz.id) || 'DE';

    const preloadImageUrls = omrOnly
      ? []
      : printMeta.printOrderedQuestions.flatMap((qItem) => {
          const urls: string[] = [];
          if (qItem.image_url?.trim()) urls.push(qItem.image_url.trim());
          if (Array.isArray(qItem.option_images)) {
            for (const optUrl of qItem.option_images) {
              if (typeof optUrl === 'string' && optUrl.trim()) {
                urls.push(optUrl.trim());
              }
            }
          }
          return urls;
        });

    await printWithKatexReady({
      fileTitle: omrOnly
        ? `${activeBrand.name} - OMR - ${coursePart} - ${codePart}`
        : `${activeBrand.name} - ${coursePart} - ${codePart}`,
      printMode: omrOnly ? 'omr' : 'exam',
      preloadImageUrls,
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

  const ratingAvg =
    ratings.length > 0
      ? Number((ratings.reduce((sum, r) => sum + Number(r.rating), 0) / ratings.length).toFixed(1))
      : 0;

  const isMatrixExam = isMatrixCourseContext({
    courseName: quiz?.course?.name,
    courseCode: quiz?.course?.code,
    topic: quiz?.title,
  });

  return {
    navigate,
    location,
    user,
    quiz,
    effectiveIsThpt,
    effectiveIsEnglishTrack,
    activeBrand,
    rawQuestions,
    leaderboard,
    wrongQuestionIds,
    openReportsCount,
    ratings,
    setRatings,
    ratingAvg,
    hasUserAttempted,
    userQuizProgress,
    togglingHype,
    deletingQuiz,
    loading,
    phase,
    setPhase,
    mode,
    sessionQuestions,
    currentIndex,
    setCurrentIndex,
    answers,
    tfAnswers,
    checkedTfMap,
    shortAnswers,
    checkedShortMap,
    multiSelectAnswers,
    checkedMultiMap,
    dropdownMatchAnswers,
    checkedDropdownMap,
    writingGrades,
    writingGradeErrors,
    gradingWritingIds,
    handleRetryWritingGrade,
    flagged,
    setFlagged,
    secondsLeft,
    elapsedSeconds,
    tabSwitchCount,
    tabWarning,
    setTabWarning,
    pendingDraft,
    pendingDraftConflictMode,
    setPendingDraftConflictMode,
    showSubmitConfirm,
    setShowSubmitConfirm,
    pendingGuestMode,
    setPendingGuestMode,
    skipGuestPromptSession,
    setSkipGuestPromptSession,
    submitting,
    saveSyncWarning,
    copiedLink,
    showQrModal,
    setShowQrModal,
    printQrDataUrl,
    omrQrDataUrl,
    bookmarked,
    bookmarkedQuestionIds,
    bookmarkBusy,
    showPrintMenu,
    setShowPrintMenu,
    printIncludeAnswers,
    printIncludeOmr,
    setPrintIncludeOmr,
    printOmrOnly,
    preparingPrint,
    printMenuRef,
    highlightsByKey,
    highlightColor,
    setHighlightColor,
    eliminatedByQuestion,
    scratchpadText,
    setScratchpadText,
    isScratchpadOpen,
    setIsScratchpadOpen,
    reportingId,
    setReportingId,
    reportReason,
    setReportReason,
    reportSent,
    lockedCollectionInfo,
    leaveBlocker,
    isCambridgeExam,
    isEducationPsychQuiz,
    isMatrixTheoryQuiz,
    isThptQuiz,
    isThptMathQuiz,
    isMatrixExam,
    activeShortAnswerWeight,
    scoreSummary,
    sessionPartPoints,
    correctCount,
    scoreOutOf10,
    printMeta,
    startSession,
    proceedStartMode,
    handleRequestStartMode,
    handleContinueAsGuest,
    restoreSavedDraft,
    discardSavedDraft,
    handlePauseAndExit,
    handleConfirmLeaveRoute,
    handleToggleQuestionBookmark,
    handleToggleBookmark,
    handleCopyShareLink,
    handlePrintExam,
    handleSubmitReport,
    handleToggleHype,
    handleDeleteQuiz,
    handleSelectOption,
    handleSelectTrueFalseSub,
    handleCheckTrueFalseQuestion,
    handleChangeShortAnswer,
    handleCheckShortAnswerQuestion,
    handleToggleMultiSelectOption,
    handleCheckMultiSelectQuestion,
    handleSelectDropdownMatchItem,
    handleCheckDropdownMatchQuestion,
    handleAddHighlight,
    handleRequestRemoveHighlight,
    handleClearQuestionHighlights,
    handleClearAllHighlights,
    handleToggleEliminateOption,
    submitQuiz,
  };
}
