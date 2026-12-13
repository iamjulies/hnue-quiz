import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  Award,
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Edit3,
  EyeOff,
  Flag,
  FlaskConical,
  HelpCircle,
  Loader2,
  LogIn,
  PauseCircle,
  Play,
  Printer,
  QrCode,
  RotateCcw,
  ScanLine,
  Sparkles,
  Star,
  Trash2,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import {
  getOmrShortAnswerWarnings,
  OMR_MAX_QUESTIONS,
  OMR_MAX_SHORT_QUESTIONS,
  OMR_MAX_TF_QUESTIONS,
} from '../lib/omrSpec';
import { invalidateCache, loadSWR } from '../lib/cache';
import {
  BOOKMARKS_CHANGED_EVENT,
  fetchBookmarkIds,
  getBookmarkCacheKey,
  toggleQuizBookmark,
} from '../lib/bookmarks';
import { getCourseColor } from '../lib/courseColors';
import { formatProfileAffiliation } from '../lib/profile';
import { useQuizSession } from '../lib/quizSession';
import { getGuestWrongQuestionIds, saveGuestAttempt } from '../lib/guestStorage';
import {
  fetchQuizWrongQuestionIds,
  resolveWrongBankTransition,
  syncUserWrongBankBatch,
} from '../lib/wrongBank';
import { launchCelebrationFireworks } from '../lib/celebration';
import { isEnglishQuizContext, isMatrixCourseContext } from '../lib/ai';
import { printWithKatexReady, sanitizeFileTitle } from '../lib/print';
import {
  computePartScalePoints,
  computePartScalePointsFromQuestions,
  createEmptyTrueFalseSelection,
  evaluateQuestionResult,
  formatPoints,
  formatShortAnswerKey,
  formatTrueFalseKeySummary,
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
  getTrueFalseSubLabel,
  isEducationPsychCourseContext,
  isMcqQuestion,
  isShortAnswerQuestion,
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
import { QuizDifficultyBadge } from '../components/QuizDifficultyBadge';
import { QuizArchivedBadge } from '../components/QuizArchivedBadge';
import {
  HighlightableContent,
  mergeHighlightIntervals,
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

function pickTopUniqueLeaderboard(rows: Attempt[], limit = 15): Attempt[] {
  const bestByUser = new Map<string, Attempt>();
  for (const row of rows) {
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

async function fetchQuizLeaderboard(quizId: string): Promise<Attempt[]> {
  const { data } = await supabase
    .from('attempts')
    .select('*, profile:profiles(id, full_name, student_class, faculty, school, avatar_url)')
    .eq('quiz_id', quizId)
    .order('score', { ascending: false })
    .order('duration_seconds', { ascending: true })
    .order('completed_at', { ascending: false })
    .limit(200);
  return pickTopUniqueLeaderboard((data as Attempt[]) || [], 15);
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
import { UserAvatar } from '../components/UserAvatar';
import { GuestNoticeBanner } from '../components/GuestNoticeBanner';
import { QuizRatingSection } from '../components/QuizRatingSection';
import { generateQuizQrDataUrl, QuizQrModal } from '../components/QuizQrModal';
import { generateOmrQrDataUrl, OmrAnswerSheet } from '../components/OmrAnswerSheet';

interface PreparedQuestion extends Question {
  /** Permutation array: displayIndex -> originalIndex */
  optionOrder: number[];
}

interface QuizDraft {
  quizId: string;
  mode: QuizMode;
  questionOrders: Array<{ id: string; optionOrder: number[] }>;
  currentIndex: number;
  answers: Record<string, number>;
  tfAnswers?: Record<string, TrueFalseSelectionTuple>;
  checkedTfIds?: string[];
  shortAnswers?: Record<string, string>;
  checkedShortIds?: string[];
  flagged: Record<string, boolean>;
  secondsLeft: number;
  elapsedSeconds: number;
  tabSwitchCount: number;
  savedAt: string;
}

function getDraftKey(quizId: string): string {
  return `hnue-quiz-draft-${quizId}`;
}

function loadDraft(quizId: string): QuizDraft | null {
  try {
    const raw = localStorage.getItem(getDraftKey(quizId));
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

function saveDraft(draft: QuizDraft): void {
  try {
    localStorage.setItem(getDraftKey(draft.quizId), JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

function clearDraft(quizId: string): void {
  try {
    localStorage.removeItem(getDraftKey(quizId));
  } catch {
    // ignore storage errors
  }
}

const DIFFICULTY_BADGE_MAP: Record<Question['difficulty'], { label: string; cls: string }> = {
  easy: {
    label: 'Cơ bản',
    cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  medium: {
    label: 'Trung bình',
    cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  },
  hard: {
    label: 'Vận dụng cao',
    cls: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  },
};

function DifficultyBadge({
  difficulty,
  compact = false,
}: {
  difficulty: Question['difficulty'];
  compact?: boolean;
}) {
  const meta = DIFFICULTY_BADGE_MAP[difficulty] ?? DIFFICULTY_BADGE_MAP.medium;
  return (
    <span
      className={`rounded-lg font-semibold ${compact ? 'px-2 py-0.5' : 'px-2.5 py-1'} text-[11px] ${meta.cls}`}
    >
      {meta.label}
    </span>
  );
}

function orderPoolByPartAndShuffle(
  pool: Question[],
  shuffle: boolean,
  options?: { isEnglish?: boolean; referencePool?: ReadonlyArray<Question> },
): Question[] {
  return orderQuestionsByPartAndShuffle(pool, shuffle, options);
}

/** Finds the 1-based contiguous question range [startNum, endNum] sharing the same trimmed passage around index. */
function getPassageRangeAtIndex(
  questions: Question[],
  index: number,
  trimmedPassage: string
): { startNum: number; endNum: number } {
  let startIdx = index;
  while (startIdx > 0 && (questions[startIdx - 1].passage?.trim() || '') === trimmedPassage) {
    startIdx--;
  }
  let endIdx = index;
  while (
    endIdx + 1 < questions.length &&
    (questions[endIdx + 1].passage?.trim() || '') === trimmedPassage
  ) {
    endIdx++;
  }
  return { startNum: startIdx + 1, endNum: endIdx + 1 };
}

function formatPassageScope(startNum: number, endNum: number, isEnglish: boolean): string {
  if (isEnglish) {
    return startNum === endNum ? `Question ${startNum}` : `Questions ${startNum}–${endNum}`;
  }
  return startNum === endNum
    ? `dùng cho Câu ${startNum}`
    : `dùng cho Câu ${startNum} – Câu ${endNum}`;
}

function isShortOrMediumPassage(trimmedPassage: string): boolean {
  return trimmedPassage.length <= 2600 && trimmedPassage.split('\n').length <= 35;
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

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const QuizPage: React.FC = () => {
  const { quizId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { setSession, clearSession } = useQuizSession();

  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [rawQuestions, setRawQuestions] = useState<Question[]>([]);
  const [leaderboard, setLeaderboard] = useState<Attempt[]>([]);
  const [wrongQuestionIds, setWrongQuestionIds] = useState<Set<string>>(new Set());
  const [openReportsCount, setOpenReportsCount] = useState(0);
  const [ratings, setRatings] = useState<QuizRating[]>([]);
  const [hasUserAttempted, setHasUserAttempted] = useState(false);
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
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [tabWarning, setTabWarning] = useState<string | null>(null);
  const [pendingDraft, setPendingDraft] = useState<QuizDraft | null>(null);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [pendingGuestMode, setPendingGuestMode] = useState<'exam' | 'study' | null>(null);
  const [skipGuestPromptSession, setSkipGuestPromptSession] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saveSyncWarning, setSaveSyncWarning] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [printQrDataUrl, setPrintQrDataUrl] = useState('');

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
  const [bookmarkBusy, setBookmarkBusy] = useState(false);
  const [showPrintMenu, setShowPrintMenu] = useState(false);
  const [printIncludeAnswers, setPrintIncludeAnswers] = useState(false);
  const [printIncludeOmr, setPrintIncludeOmr] = useState(false);
  const [printOmrOnly, setPrintOmrOnly] = useState(false);
  const [omrQrDataUrl, setOmrQrDataUrl] = useState('');
  const [preparingPrint, setPreparingPrint] = useState(false);
  const printMenuRef = useRef<HTMLDivElement | null>(null);
  const wasHiddenRef = useRef(false);

  // Highlighting state (per session)
  const [highlightsByKey, setHighlightsByKey] = useState<Record<string, TextHighlight[]>>({});
  const [hlMenu, setHlMenu] = useState<{
    targetKey: string;
    highlightId: string;
    x: number;
    y: number;
  } | null>(null);

  // Report modal/inline
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportSent, setReportSent] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!hlMenu) return;
    const closeMenu = () => setHlMenu(null);
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHlMenu(null);
    };
    window.addEventListener('mousedown', closeMenu);
    window.addEventListener('scroll', closeMenu, true);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', closeMenu);
      window.removeEventListener('scroll', closeMenu, true);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [hlMenu]);

  useEffect(() => {
    setHlMenu(null);
  }, [currentIndex, phase]);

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
      const [qRes, qsRes, lbRows, ratingsRes, myAttRes] = await Promise.all([
        supabase
          .from('quizzes')
          .select('*, course:courses(*), author:profiles!quizzes_author_id_fkey(id, full_name, student_class, faculty, school)')
          .eq('id', currentQuizId)
          .maybeSingle(),
        supabase.from('questions').select('*').eq('quiz_id', currentQuizId).order('order_index'),
        fetchQuizLeaderboard(currentQuizId),
        supabase
          .from('quiz_ratings')
          .select('*, profile:profiles(id, full_name, student_class, avatar_url)')
          .eq('quiz_id', quizId)
          .order('updated_at', { ascending: false }),
        user
          ? supabase
              .from('attempts')
              .select('id', { count: 'exact', head: true })
              .eq('quiz_id', quizId)
              .eq('user_id', user.id)
          : Promise.resolve({ count: 0 }),
      ]);

      if (!active) return;
      setQuiz((qRes.data as Quiz) || null);
      const qs = (qsRes.data as Question[]) || [];
      setRawQuestions(qs);
      setLeaderboard(lbRows);
      setRatings((ratingsRes.data as QuizRating[]) || []);
      setHasUserAttempted((myAttRes.count ?? 0) > 0);

      if (quizId && qs.length > 0) {
        const saved = loadDraft(quizId);
        if (saved && saved.questionOrders.length > 0) {
          const qMap = new Set(qs.map((item) => item.id));
          const validCount = saved.questionOrders.filter((o) => qMap.has(o.id)).length;
          if (validCount > 0) {
            setPendingDraft(saved);
          } else {
            clearDraft(quizId);
          }
        }
      }

      if (user && qs.length > 0 && qRes.data?.id) {
        const qIds = qs.map((q) => q.id);
        try {
          const wrongSet = await fetchQuizWrongQuestionIds(user.id, qRes.data.id);
          if (active) setWrongQuestionIds(wrongSet);
        } catch {
          if (active) setWrongQuestionIds(new Set());
        }

        if (qRes.data?.author_id === user.id) {
          const { count } = await supabase
            .from('question_reports')
            .select('*', { count: 'exact', head: true })
            .in('question_id', qIds)
            .eq('status', 'open');
          if (active) setOpenReportsCount(count || 0);
        }
      } else if (!user && qRes.data?.id && qs.length > 0) {
        if (active) setWrongQuestionIds(getGuestWrongQuestionIds(qRes.data.id));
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

  // Auto-save progress draft to localStorage while running
  useEffect(() => {
    if (phase !== 'running' || !quizId || sessionQuestions.length === 0) return;
    saveDraft({
      quizId,
      mode,
      questionOrders: sessionQuestions.map((q) => ({ id: q.id, optionOrder: q.optionOrder })),
      currentIndex,
      answers,
      tfAnswers,
      checkedTfIds: Object.keys(checkedTfMap).filter((id) => checkedTfMap[id]),
      shortAnswers,
      checkedShortIds: Object.keys(checkedShortMap).filter((id) => checkedShortMap[id]),
      flagged,
      secondsLeft,
      elapsedSeconds,
      tabSwitchCount,
      savedAt: new Date().toISOString(),
    });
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
    flagged,
    secondsLeft,
    elapsedSeconds,
    tabSwitchCount,
  ]);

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

  // Share running session status with Navbar for exam focus guard
  useEffect(() => {
    setSession({
      active: phase === 'running',
      mode,
      quizTitle: quiz?.title,
    });
  }, [phase, mode, quiz?.title, setSession]);

  useEffect(() => {
    return () => {
      clearSession();
    };
  }, [clearSession]);

  const handlePauseAndExit = () => {
    if (phase !== 'running' || !quizId || sessionQuestions.length === 0) return;
    const snapshot: QuizDraft = {
      quizId,
      mode,
      questionOrders: sessionQuestions.map((q) => ({ id: q.id, optionOrder: q.optionOrder })),
      currentIndex,
      answers,
      tfAnswers,
      checkedTfIds: Object.keys(checkedTfMap).filter((id) => checkedTfMap[id]),
      shortAnswers,
      checkedShortIds: Object.keys(checkedShortMap).filter((id) => checkedShortMap[id]),
      flagged,
      secondsLeft,
      elapsedSeconds,
      tabSwitchCount,
      savedAt: new Date().toISOString(),
    };
    saveDraft(snapshot);
    setPendingDraft(snapshot);
    setTabWarning(null);
    setPhase('lobby');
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
      if (quizId) clearDraft(quizId);
      setPendingDraft(null);
      return;
    }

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
    setFlagged(pendingDraft.flagged || {});
    setSecondsLeft(pendingDraft.secondsLeft ?? (quiz?.time_limit_minutes || 20) * 60);
    setElapsedSeconds(pendingDraft.elapsedSeconds || 0);
    setTabSwitchCount(pendingDraft.tabSwitchCount || 0);
    setTabWarning(null);
    setShowSubmitConfirm(false);
    setHighlightsByKey({});
    setHlMenu(null);
    setPendingDraft(null);
    setPhase('running');
  };

  const discardSavedDraft = () => {
    if (quizId) clearDraft(quizId);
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

  const startSession = (chosenMode: QuizMode, customSubset?: Question[]) => {
    if (!quiz) return;
    let pool = customSubset || rawQuestions;

    if (chosenMode === 'mistakes' && !customSubset) {
      pool = rawQuestions.filter((q) => wrongQuestionIds.has(q.id));
    }
    if (pool.length === 0) return;

    clearDraft(quiz.id);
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
    setFlagged({});
    setElapsedSeconds(0);
    setTabSwitchCount(0);
    setTabWarning(null);
    setShowSubmitConfirm(false);
    setHighlightsByKey({});
    setHlMenu(null);
    setSaveSyncWarning(null);
    setSecondsLeft((quiz.time_limit_minutes || 20) * 60);
    setPhase('running');
  };

  const handleRequestStartMode = (chosenMode: 'exam' | 'study') => {
    if (!user && !isGuestAuthPromptDismissed()) {
      setSkipGuestPromptSession(false);
      setPendingGuestMode(chosenMode);
      return;
    }
    startSession(chosenMode);
  };

  const handleSelectOption = (questionId: string, originalIndex: number) => {
    if (phase !== 'running') return;
    // In study mode, lock answer once selected so instant explanation shows clearly
    if (mode === 'study' && answers[questionId] !== undefined) return;
    setAnswers((prev) => ({ ...prev, [questionId]: originalIndex }));
  };

  const handleSelectTrueFalseSub = (questionId: string, subIndex: number, value: boolean) => {
    if (phase !== 'running') return;
    if (mode === 'study' && checkedTfMap[questionId]) return;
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
  };

  const handleChangeShortAnswer = (questionId: string, val: string) => {
    if (phase !== 'running') return;
    if (mode === 'study' && checkedShortMap[questionId]) return;
    setShortAnswers((prev) => ({ ...prev, [questionId]: val }));
  };

  const handleCheckShortAnswerQuestion = (questionId: string) => {
    if (phase !== 'running') return;
    setCheckedShortMap((prev) => ({ ...prev, [questionId]: true }));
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
    clientX: number,
    clientY: number,
  ) => {
    setHlMenu({
      targetKey,
      highlightId,
      x: Math.min(window.innerWidth - 160, Math.max(8, clientX)),
      y: Math.min(window.innerHeight - 56, Math.max(8, clientY)),
    });
  };

  const handleConfirmRemoveHighlight = () => {
    if (!hlMenu) return;
    const { targetKey, highlightId } = hlMenu;
    setHighlightsByKey((prev) => ({
      ...prev,
      [targetKey]: (prev[targetKey] ?? []).filter((h) => h.id !== highlightId),
    }));
    setHlMenu(null);
  };

  const isEducationPsychQuiz = isEducationPsychCourseContext({
    courseCode: quiz?.course?.code,
    courseName: quiz?.course?.name,
    title: quiz?.title,
  });

  const scoreSummary = useMemo(
    () =>
      summarizeSessionResults(sessionQuestions, answers, tfAnswers, {
        isEducationPsych: isEducationPsychQuiz,
        shortAnswers,
      }),
    [sessionQuestions, answers, tfAnswers, shortAnswers, isEducationPsychQuiz],
  );
  const sessionPartPoints = useMemo(
    () =>
      computePartScalePoints(
        scoreSummary.mcqCount,
        scoreSummary.tfCount,
        scoreSummary.tfTotalSubCount,
        scoreSummary.shortAnswerCount,
      ),
    [
      scoreSummary.mcqCount,
      scoreSummary.tfCount,
      scoreSummary.tfTotalSubCount,
      scoreSummary.shortAnswerCount,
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
  const hasShortAnswerQuestions = useMemo(
    () => rawQuestions.some((q) => isShortAnswerQuestion(q)),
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
  const rawTfCount = useMemo(
    () => rawQuestions.filter((q) => isTrueFalseQuestion(q)).length,
    [rawQuestions],
  );
  const rawShortCount = useMemo(
    () => rawQuestions.filter((q) => isShortAnswerQuestion(q)).length,
    [rawQuestions],
  );
  const printPartPoints = useMemo(
    () => computePartScalePointsFromQuestions(rawQuestions),
    [rawQuestions],
  );
  const printOrderedQuestions = useMemo(
    () => orderPoolByPartAndShuffle(rawQuestions, false, { isEnglish: isCambridgeExam }),
    [rawQuestions, isCambridgeExam],
  );
  const omrMcqCount = Math.min(rawMcqCount, OMR_MAX_QUESTIONS);
  const omrTfCount = Math.min(rawTfCount, OMR_MAX_TF_QUESTIONS);
  const omrShortCount = Math.min(rawShortCount, OMR_MAX_SHORT_QUESTIONS);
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
    (hasTrueFalseQuestions ? 1 : 0) +
    (hasShortAnswerQuestions ? 1 : 0);
  const isMixedPrintFormat = activePrintPartsCount >= 2;

  useEffect(() => {
    if (phase !== 'result' || scoreOutOf10 < 8.5) {
      return;
    }
    const stopCelebration = launchCelebrationFireworks();
    return () => {
      stopCelebration();
    };
  }, [phase, scoreOutOf10]);

  const submitQuiz = async () => {
    if (submitting || phase !== 'running') return;
    setShowSubmitConfirm(false);
    setSubmitting(true);
    setSaveSyncWarning(null);
    setPhase('result');
    setTabWarning(null);
    if (quiz) clearDraft(quiz.id);
    setPendingDraft(null);

    const finalTabSwitches = mode === 'exam' ? tabSwitchCount : 0;
    const evaluatedList = sessionQuestions.map((q) => ({
      q,
      evalRes: evaluateQuestionResult(
        q,
        {
          selectedIndex: answers[q.id] ?? null,
          tfSelected: tfAnswers[q.id] ?? null,
          shortAnswerText: shortAnswers[q.id] ?? null,
        },
        { isEducationPsych: isEducationPsychQuiz },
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
          .select('*')
          .single();

        let answersSaveFailed = false;
        if (aErr || !attemptRow) {
          answersSaveFailed = true;
        } else {
          setHasUserAttempted(true);
          const answerRows = evaluatedList.map(({ q, evalRes }) => {
            const isTf = isTrueFalseQuestion(q);
            const isShort = isShortAnswerQuestion(q);
            return {
              attempt_id: attemptRow.id,
              question_id: q.id,
              selected_index: isTf || isShort ? null : (answers[q.id] ?? null),
              tf_selected: isTf
                ? normalizeTrueFalseSelection(tfAnswers[q.id], q.options.length)
                : null,
              short_answer_text: isShort ? (shortAnswers[q.id]?.trim() || null) : null,
              earned_ratio: evalRes.earnedRatio,
              is_correct: evalRes.isFullyCorrect,
            };
          });
          let { error: ansErr } = await supabase.from('attempt_answers').insert(answerRows);
          if (ansErr) {
            const retryRes = await supabase.from('attempt_answers').insert(answerRows);
            ansErr = retryRes.error;
          }
          if (ansErr) {
            answersSaveFailed = true;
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
        const lbRows = await fetchQuizLeaderboard(quiz.id).catch(() => leaderboard);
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
    navigator.clipboard.writeText(`${window.location.origin}/hnue-quiz/#/quiz/${quiz.id}`);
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
          totalQuestions: omrMcqCount + omrTfCount + omrShortCount,
          mcqCount: omrMcqCount,
          tfCount: omrTfCount,
          shortCount: omrShortCount,
          tfStatementCounts: omrTfStatementCounts,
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
        ? `HNUE Quiz - OMR - ${coursePart} - ${codePart}`
        : `HNUE Quiz - ${coursePart} - ${codePart}`,
      onBefore: () => setPreparingPrint(true),
      onAfter: () => {
        setPreparingPrint(false);
        setPrintOmrOnly(false);
      },
    });
  };

  const handleSubmitReport = async (questionId: string) => {
    if (!user || !reportReason.trim()) return;
    const { error } = await supabase.from('question_reports').insert({
      question_id: questionId,
      reporter_id: user.id,
      reason: reportReason.trim(),
    });
    if (!error) {
      setReportSent((prev) => ({ ...prev, [questionId]: true }));
      setReportingId(null);
      setReportReason('');
    }
  };

  const renderReportFeedback = (questionId: string) => (
    <>
      {reportingId === questionId && (
        <div className="mb-4 flex gap-2 rounded-xl bg-amber-50 p-3 dark:bg-amber-950/30">
          <input
            type="text"
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            placeholder="Mô tả lỗi (VD: sai hệ số cân bằng hoặc đáp án đúng phải là B)..."
            className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={() => handleSubmitReport(questionId)}
            className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white"
          >
            Gửi
          </button>
        </div>
      )}
      {reportSent[questionId] && (
        <div className="mb-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
          Đã gửi góp ý tới tác giả bộ đề!
        </div>
      )}
    </>
  );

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
  if (phase === 'lobby') {
    const draftAnswered = pendingDraft
      ? new Set([
          ...Object.keys(pendingDraft.answers || {}),
          ...Object.entries(pendingDraft.tfAnswers || {})
            .filter(([, vals]) => Array.isArray(vals) && vals.some((v) => v !== null))
            .map(([id]) => id),
          ...Object.entries(pendingDraft.shortAnswers || {})
            .filter(([, val]) => Boolean(String(val ?? '').trim()))
            .map(([id]) => id),
        ]).size
      : 0;
    const printSchoolLabel = 'HNUE QUIZ • ÔN THI CỘNG ĐỒNG';

    return (
      <>
        <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 print:hidden sm:px-6">
          {pendingDraft && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
            <div className="space-y-0.5">
              <div className="font-bold">
                Phát hiện bài làm dở chưa nộp (
                {pendingDraft.mode === 'exam'
                  ? 'Thi thử'
                  : pendingDraft.mode === 'study'
                    ? 'Ôn tập'
                    : 'Ôn câu sai'}
                )
              </div>
              <p className="text-xs text-amber-800 dark:text-amber-300">
                Đã chọn {draftAnswered}/{pendingDraft.questionOrders.length} câu
                {pendingDraft.mode === 'exam'
                  ? ` • Còn ${formatDuration(pendingDraft.secondsLeft)}`
                  : ''}
                . Lưu tự động lúc {new Date(pendingDraft.savedAt).toLocaleTimeString('vi-VN')}.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={discardSavedDraft}
                className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
              >
                Xóa nháp
              </button>
              <button
                type="button"
                onClick={restoreSavedDraft}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-white hover:bg-amber-600"
              >
                <Play className="h-3.5 w-3.5" /> Khôi phục làm tiếp
              </button>
            </div>
          </div>
        )}

        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {quiz.course && (
                  <span
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                      getCourseColor(quiz.course.code, quiz.course.category).badge
                    }`}
                  >
                    {quiz.course.code} — {quiz.course.name}
                  </span>
                )}
                <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  Mã chia sẻ: {quiz.share_code}
                </span>
                <QuizDifficultyBadge difficulty={quiz.difficulty} />
                <QuizArchivedBadge isArchived={quiz.is_archived} />
              </div>
              <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white sm:text-3xl">
                {quiz.title}
              </h1>
              {quiz.is_archived && (
                <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-300/80 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                  <Archive className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>
                    Bộ đề này biên soạn theo cấu trúc/form cũ, phù hợp để ôn luyện kiến thức tham khảo.
                  </span>
                </div>
              )}
              {quiz.description && (
                <div className="text-sm text-slate-600 dark:text-slate-300">
                  <MathChemRenderer content={quiz.description} />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Số câu: <strong className="text-slate-800 dark:text-slate-200">{rawQuestions.length}</strong>
                </span>
                <span>
                  Thời gian: <strong className="text-slate-800 dark:text-slate-200">{quiz.time_limit_minutes} phút</strong>
                </span>
                <span>
                  Biên soạn:{' '}
                  {quiz.is_official ? (
                    <strong className="text-slate-800 dark:text-slate-200">Khoa Hóa học HNUE</strong>
                  ) : quiz.author_id ? (
                    <Link
                      to={`/user/${quiz.author_id}`}
                      className="font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      {quiz.author?.full_name || 'Thành viên'}
                    </Link>
                  ) : (
                    <strong className="text-slate-800 dark:text-slate-200">Thành viên</strong>
                  )}
                </span>
                {ratings.length > 0 && (
                  <span className="inline-flex items-center gap-1 font-bold text-amber-600 dark:text-amber-400">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                    {ratingAvg.toFixed(1)} ({ratings.length})
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={bookmarkBusy}
                onClick={handleToggleBookmark}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition disabled:opacity-60 ${
                  bookmarked
                    ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Bookmark className={`h-4 w-4 ${bookmarked ? 'fill-amber-500 text-amber-500' : ''}`} />
                {bookmarked ? 'Đã lưu' : 'Lưu đề'}
              </button>

              <div className="relative" ref={printMenuRef}>
                <button
                  type="button"
                  disabled={rawQuestions.length === 0 || preparingPrint}
                  onClick={() => setShowPrintMenu((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {preparingPrint ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Printer className="h-4 w-4" />
                  )}
                  {preparingPrint ? 'Đang tải font in...' : 'In / Xuất PDF'}
                  {!preparingPrint && <ChevronDown className="h-3.5 w-3.5 opacity-70" />}
                </button>

                {showPrintMenu && (
                  <div className="absolute right-0 z-30 mt-2 w-76 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                    <label className="mb-1.5 flex cursor-pointer items-center gap-2 rounded-xl border border-indigo-200/70 bg-indigo-50/60 px-3 py-2 text-xs font-semibold text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200">
                      <input
                        type="checkbox"
                        checked={printIncludeOmr}
                        onChange={(e) => setPrintIncludeOmr(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-indigo-400 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>In kèm Phiếu tô OMR (trang riêng)</span>
                    </label>

                    <button
                      type="button"
                      onClick={() => handlePrintExam(false, false)}
                      className="flex w-full flex-col rounded-xl px-3 py-2 text-left transition hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                    >
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Chỉ đề thi {printIncludeOmr ? '+ Phiếu OMR' : ''}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Form đề chuẩn giấy A4 để tự làm hoặc phát cho lớp
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrintExam(true, false)}
                      className="mt-1 flex w-full flex-col rounded-xl px-3 py-2 text-left transition hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                    >
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Đề kèm đáp án &amp; giải thích {printIncludeOmr ? '+ OMR' : ''}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Ngắt trang riêng bảng đáp án và lời giải ở cuối
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrintExam(false, true)}
                      className="mt-1 flex w-full flex-col rounded-xl border border-emerald-200/70 bg-emerald-50/50 px-3 py-2 text-left transition hover:bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:hover:bg-emerald-950/40"
                    >
                      <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                        Chỉ 1 tờ Phiếu tô OMR (Times New Roman)
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        In riêng phiếu tô trắc nghiệm gắn QR đề để quét chấm điểm
                        {omrMcqCount + omrTfCount + omrShortCount < rawQuestions.length
                          ? ` (tối đa ${OMR_MAX_QUESTIONS} MCQ + ${OMR_MAX_TF_QUESTIONS} Đ/S + ${OMR_MAX_SHORT_QUESTIONS} TLN)`
                          : ''}
                      </span>
                    </button>
                    {omrShortWarnings.length > 0 && (
                      <div className="mt-2 rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-2 text-[10.5px] leading-relaxed text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                        <strong className="inline-flex items-center gap-1">
                          <AlertTriangle className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
                          Lưu ý Phần III OMR ({omrShortWarnings.length} câu):
                        </strong>{' '}
                        {omrShortWarnings
                          .slice(0, 3)
                          .map((w) => `Câu ${w.questionNumber} (${w.canonicalAnswer})`)
                          .join(', ')}
                        {omrShortWarnings.length > 3 ? '…' : ''} vượt quá 4 ký tự hoặc chứa ký tự ngoài {'{0..9, -, ,}'}.
                      </div>
                    )}
                    <div className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-[10px] leading-relaxed text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                      Mẹo: Bỏ chọn <strong>Headers and footers</strong> trong hộp thoại in trình duyệt để PDF không dính link URL.
                    </div>
                  </div>
                )}
              </div>

              <Link
                to={`/omr/${quiz.id}`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70"
              >
                <ScanLine className="h-4 w-4" />
                Quét phiếu OMR
              </Link>

              <button
                type="button"
                onClick={handleCopyShareLink}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:hover:bg-slate-800"
              >
                {copiedLink ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                {copiedLink ? 'Đã copy link đề!' : 'Chia sẻ cho lớp'}
              </button>
              <button
                type="button"
                onClick={() => setShowQrModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <QrCode className="h-4 w-4" />
                QR Code
              </button>
              {user?.id === quiz.author_id && (
                <Link
                  to={`/edit/${quiz.id}`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-300"
                >
                  <Edit3 className="h-4 w-4" />
                  Sửa đề {openReportsCount > 0 ? `(${openReportsCount} góp ý)` : ''}
                </Link>
              )}
            </div>
          </div>

          {saveSyncWarning && (
            <div className="mx-auto mt-4 max-w-lg rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              {saveSyncWarning}
            </div>
          )}

          {!user && (
            <div className="mt-5">
              <GuestNoticeBanner message="Khách có thể bấm Thi thử hoặc Ôn luyện miễn phí ngay mà không cần tài khoản." />
            </div>
          )}

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            <button
              type="button"
              disabled={rawQuestions.length === 0}
              onClick={() => handleRequestStartMode('exam')}
              className="group flex flex-col justify-between rounded-2xl border-2 border-indigo-500/30 bg-indigo-50/50 p-5 text-left transition hover:border-indigo-500 hover:bg-indigo-50 dark:bg-indigo-950/20 dark:hover:bg-indigo-950/40"
            >
              <div>
                <div className="mb-3 inline-flex rounded-xl bg-indigo-600 p-2.5 text-white">
                  <Clock className="h-5 w-5" />
                </div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Thi thử (Exam Mode)
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Đếm ngược {quiz.time_limit_minutes} phút, trộn câu hỏi & đáp án, nộp bài mới chấm
                  điểm thang 10 và lưu bảng xếp hạng.
                </p>
              </div>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-indigo-600 dark:text-indigo-400">
                <Play className="h-3.5 w-3.5" /> Bắt đầu thi thử
              </span>
            </button>

            <button
              type="button"
              disabled={rawQuestions.length === 0}
              onClick={() => handleRequestStartMode('study')}
              className="group flex flex-col justify-between rounded-2xl border-2 border-emerald-500/30 bg-emerald-50/50 p-5 text-left transition hover:border-emerald-500 hover:bg-emerald-50 dark:bg-emerald-950/20 dark:hover:bg-emerald-950/40"
            >
              <div>
                <div className="mb-3 inline-flex rounded-xl bg-emerald-600 p-2.5 text-white">
                  <Sparkles className="h-5 w-5" />
                </div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Ôn luyện (Study Mode)
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Chọn đáp án xong hiện ngay đúng/sai kèm giải thích bản chất phản ứng và công thức.
                </p>
              </div>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                <FlaskConical className="h-3.5 w-3.5" /> Vào ôn tập ngay
              </span>
            </button>

            <button
              type="button"
              disabled={wrongQuestionIds.size === 0}
              onClick={() => startSession('mistakes')}
              className="group flex flex-col justify-between rounded-2xl border-2 border-amber-500/30 bg-amber-50/50 p-5 text-left transition hover:border-amber-500 disabled:cursor-not-allowed disabled:opacity-55 dark:bg-amber-950/20"
            >
              <div>
                <div className="mb-3 inline-flex rounded-xl bg-amber-500 p-2.5 text-white">
                  <RotateCcw className="h-5 w-5" />
                </div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Cày lại câu sai ({wrongQuestionIds.size} câu)
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {wrongQuestionIds.size > 0
                    ? user
                      ? 'Lọc riêng những câu bạn từng làm sai trong đề này để ôn kỹ trước giờ thi.'
                      : 'Lọc riêng những câu bạn từng làm sai trên trình duyệt này (Đăng nhập để đồng bộ Cloud).'
                    : user
                      ? 'Bạn chưa có câu sai nào tồn đọng trong bộ đề này!'
                      : 'Chưa có câu sai nào được lưu trên trình duyệt này.'}
                </p>
              </div>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-amber-600 dark:text-amber-400">
                <Play className="h-3.5 w-3.5" /> Luyện câu sai
              </span>
            </button>
          </div>
        </div>

        {/* Quiz Ratings */}
        <QuizRatingSection
          quizId={quiz.id}
          userId={user?.id}
          hasAttempted={hasUserAttempted}
          ratings={ratings}
          onRatingsChange={setRatings}
        />

        {/* Leaderboard */}
        <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900 dark:text-white">
              <Trophy className="h-5 w-5 text-amber-500" /> Bảng Xếp Hạng Lớp Học
            </h2>
            <span className="text-xs text-slate-400">Top 15 thành viên điểm cao nhất</span>
          </div>

          {leaderboard.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              Chưa có lượt làm bài nào. Hãy là người đầu tiên ghi danh lên bảng vàng!
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
                    <th className="py-2.5 pr-3">#</th>
                    <th className="py-2.5 pr-3">Thành viên</th>
                    <th className="py-2.5 pr-3">Lớp / Trường</th>
                    <th className="py-2.5 pr-3">Điểm (hệ 10)</th>
                    <th className="py-2.5 pr-3">Số câu đúng</th>
                    <th className="py-2.5 pr-3">Thời gian</th>
                    <th className="py-2.5">Chuyển tab</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {leaderboard.map((row, idx) => (
                    <tr key={row.id} className="text-xs sm:text-sm">
                      <td className="py-3 pr-3 font-bold">
                        {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : idx + 1}
                      </td>
                      <td className="py-3 pr-3 font-semibold text-slate-900 dark:text-white">
                        <Link
                          to={`/user/${row.profile?.id || row.user_id}`}
                          className="inline-flex items-center gap-2 hover:text-indigo-600 hover:underline dark:hover:text-indigo-400"
                        >
                          <UserAvatar
                            src={row.profile?.avatar_url}
                            name={row.profile?.full_name || 'Thành viên'}
                            size="xs"
                          />
                          <span>{row.profile?.full_name || 'Thành viên'}</span>
                        </Link>
                      </td>
                      <td className="py-3 pr-3 text-slate-500">
                        {formatProfileAffiliation(row.profile) || '—'}
                      </td>
                      <td className="py-3 pr-3 font-extrabold text-indigo-600 dark:text-indigo-400">
                        {Number(row.score).toFixed(2)}
                      </td>
                      <td className="py-3 pr-3 text-slate-600 dark:text-slate-300">
                        {row.correct_count}/{row.total_questions}
                      </td>
                      <td className="py-3 pr-3 text-slate-500">{formatDuration(row.duration_seconds)}</td>
                      <td className="py-3">
                        {row.mode !== 'exam' ? (
                          <span className="text-xs text-slate-400">—</span>
                        ) : (row.tab_switch_count ?? 0) > 0 ? (
                          <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                            {row.tab_switch_count} lần
                          </span>
                        ) : (
                          <span className="text-xs text-emerald-600 dark:text-emerald-400">0 lần</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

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
              src={`${import.meta.env.BASE_URL}logo.jpg`}
              alt="HNUE Quiz"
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
              Học phần:{' '}
              <strong>
                {(quiz.course ? `${quiz.course.code} — ${quiz.course.name}` : 'Tổng hợp').normalize(
                  'NFC',
                )}
              </strong>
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
            const prevQ = idx > 0 ? printOrderedQuestions[idx - 1] : null;
            const prevIsTf = prevQ ? isTrueFalseQuestion(prevQ) : false;
            const prevIsShort = prevQ ? isShortAnswerQuestion(prevQ) : false;
            const showPart1Header = isMixedPrintFormat && idx === 0 && !isTf && !isShort;
            const showPart2Header = hasTrueFalseQuestions && isTf && (idx === 0 || !prevIsTf);
            const showPart3Header =
              hasShortAnswerQuestions && isShort && (idx === 0 || !prevIsShort);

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
            const hasPartHeader = showPart1Header || showPart2Header || showPart3Header;
            const { showNumberLabel, cleanContent } = formatPrintQuestionContent(q.content);
            const primaryShortPrintAns = isShort ? getNormalizedShortAnswers(q)[0] || '' : '';

            const partHeaderNode = hasPartHeader ? (
              <>
                {showPart1Header && (
                  <div className="cambridge-title border-b border-black/40 pb-1 text-[11.5pt] font-bold uppercase print:break-after-avoid">
                    PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn ({formatPoints(printPartPoints.part1Points)} điểm)
                  </div>
                )}
                {showPart2Header && (
                  <div className="cambridge-title mt-3 border-b border-black/40 pb-1 text-[11.5pt] font-bold uppercase print:break-after-avoid">
                    {isMixedPrintFormat ? 'PHẦN II. ' : ''}Câu trắc nghiệm đúng sai ({formatPoints(printPartPoints.part2Points)} điểm — {tfHeaderHint})
                  </div>
                )}
                {showPart3Header && (
                  <div className="cambridge-title mt-3 border-b border-black/40 pb-1 text-[11.5pt] font-bold uppercase print:break-after-avoid">
                    {isMixedPrintFormat ? 'PHẦN III. ' : ''}Câu trắc nghiệm trả lời ngắn ({formatPoints(printPartPoints.part3Points)} điểm — điền số nguyên hoặc số thập phân, không ghi đơn vị)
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

            const questionNode = (
              <div className="print:break-inside-avoid">
                {stemNode}
                {isShort ? (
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
            Đề ôn tập mô phỏng miễn phí trên HNUE Quiz • Chỉ mang tính tham khảo học tập, không phải đề thi chính thức của nhà trường.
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
                Quét mã QR để làm bài trực tuyến &amp; xem giải thích chi tiết trên HNUE Quiz (Mã đề:{' '}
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
                      : String.fromCharCode(65 + q.correct_index)}
                </div>
              ))}
            </div>

            <div className="space-y-3">
              {printOrderedQuestions.map((q, idx) => {
                const isTf = isTrueFalseQuestion(q);
                const isShort = isShortAnswerQuestion(q);
                return (
                  <div key={`exp-${q.id}`} className="print:break-inside-avoid">
                    <div>
                      <strong className="cambridge-label">
                        Câu {idx + 1} — Đáp án đúng:{' '}
                        {isTf
                          ? formatTrueFalseKeySummary(q, false)
                          : isShort
                            ? formatShortAnswerKey(q, true)
                            : `${String.fromCharCode(65 + q.correct_index)}.`}
                      </strong>{' '}
                      {!isTf && !isShort && (
                        <MathChemRenderer
                          content={q.options[q.correct_index] || ''}
                          inline
                          className="cambridge-option"
                        />
                      )}
                    </div>
                    {q.explanation?.trim() && (
                      <div className="cambridge-explanation pl-4">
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
            totalQuestions={omrMcqCount + omrTfCount + omrShortCount}
            mcqCount={omrMcqCount}
            tfCount={omrTfCount}
            shortCount={omrShortCount}
            tfStatementCounts={omrTfStatementCounts}
            qrDataUrl={omrQrDataUrl}
            schoolLabel={printSchoolLabel}
            breakBeforePage={!printOmrOnly}
          />
        </div>
      )}
      <QuizQrModal open={showQrModal} onClose={() => setShowQrModal(false)} quiz={quiz} />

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
    const wrongOnes = sessionQuestions.filter(
      (q) =>
        !evaluateQuestionResult(
          q,
          {
            selectedIndex: answers[q.id] ?? null,
            tfSelected: tfAnswers[q.id] ?? null,
            shortAnswerText: shortAnswers[q.id] ?? null,
          },
          { isEducationPsych: isEducationPsychQuiz },
        ).isFullyCorrect,
    );
    const isHighScore = scoreOutOf10 >= 8.5;
    return (
      <div className={`mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 ${isCambridgeExam ? 'cambridge-exam' : ''}`}>
        <div className="rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
          <div
            className={`mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg ${
              isHighScore
                ? 'bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 shadow-amber-500/30'
                : 'bg-gradient-to-br from-indigo-600 to-emerald-500'
            }`}
          >
            {isHighScore ? <Trophy className="h-7 w-7" /> : <Award className="h-7 w-7" />}
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
            Kết Quả Bài Làm
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{quiz.title}</p>

          {isHighScore && (
            <div className="mx-auto mt-4 inline-flex items-center gap-2 rounded-full border border-amber-300 bg-gradient-to-r from-amber-50 via-yellow-50 to-orange-50 px-4 py-1.5 text-xs font-extrabold text-amber-700 shadow-xs dark:border-amber-700/60 dark:from-amber-950/50 dark:via-yellow-950/40 dark:to-orange-950/40 dark:text-amber-300">
              <Sparkles className="h-4 w-4 shrink-0 text-amber-500" />
              {scoreOutOf10 === 10
                ? 'Tuyệt đối 10/10! Xuất sắc vượt trội — giữ vững phong độ nhé!'
                : scoreOutOf10 >= 9
                  ? 'Thành tích xuất sắc! Bạn đã nắm rất chắc kiến thức phần này!'
                  : 'Chúc mừng bạn đạt điểm Giỏi! Tiếp tục phát huy nhé!'}
            </div>
          )}

          <div className="mx-auto mt-6 grid max-w-lg grid-cols-3 gap-3">
            <div className="rounded-2xl bg-indigo-50 p-4 dark:bg-indigo-950/40">
              <div className="text-2xl font-black text-indigo-600 dark:text-indigo-400">
                {scoreOutOf10}
              </div>
              <div className="text-xs font-medium text-slate-500">Điểm hệ 10</div>
            </div>
            <div className="rounded-2xl bg-emerald-50 p-4 dark:bg-emerald-950/40">
              <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                {correctCount}/{sessionQuestions.length}
              </div>
              <div className="text-xs font-medium text-slate-500">
                {scoreSummary.hasTrueFalse ? 'Câu đúng trọn vẹn' : 'Câu đúng'}
              </div>
            </div>
            <div className="rounded-2xl bg-slate-100 p-4 dark:bg-slate-800">
              <div className="text-2xl font-black text-slate-800 dark:text-white">
                {formatDuration(elapsedSeconds)}
              </div>
              <div className="text-xs font-medium text-slate-500">Thời gian</div>
            </div>
          </div>

          {(scoreSummary.hasTrueFalse || scoreSummary.hasShortAnswer) && (
            <p className="mt-3 text-xs font-medium text-slate-500 dark:text-slate-400">
              Tổng trọng số đạt{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {scoreSummary.totalEarnedWeight}/{scoreSummary.totalMaxWeight}
              </strong>
              {scoreSummary.mcqCount > 0 && (
                <>
                  {' '}
                  • Phần I ({formatPoints(sessionPartPoints.part1Points)} điểm):{' '}
                  {scoreSummary.mcqCorrectCount}/{scoreSummary.mcqCount} câu MCQ
                </>
              )}
              {scoreSummary.tfCount > 0 && (
                <>
                  {' '}
                  •{' '}
                  {scoreSummary.mcqCount > 0 || scoreSummary.shortAnswerCount > 0
                    ? `Phần II (${formatPoints(sessionPartPoints.part2Points)} điểm)`
                    : `Phần Đúng/Sai (${formatPoints(sessionPartPoints.part2Points)} điểm)`}
                  : {scoreSummary.tfMatchedSubCount}/{scoreSummary.tfTotalSubCount} ý Đúng/Sai
                </>
              )}
              {scoreSummary.shortAnswerCount > 0 && (
                <>
                  {' '}
                  •{' '}
                  {scoreSummary.mcqCount > 0 || scoreSummary.tfCount > 0
                    ? `Phần III (${formatPoints(sessionPartPoints.part3Points)} điểm)`
                    : `Trả lời ngắn (${formatPoints(sessionPartPoints.part3Points)} điểm)`}
                  : {scoreSummary.shortAnswerCorrectCount}/{scoreSummary.shortAnswerCount} câu
                </>
              )}
            </p>
          )}

          {mode === 'exam' && (
            <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              <EyeOff className="h-3.5 w-3.5 text-slate-400" />
              Số lần chuyển tab trong lúc thi:{' '}
              <span
                className={
                  tabSwitchCount > 0
                    ? 'font-bold text-amber-600 dark:text-amber-400'
                    : 'font-bold text-emerald-600 dark:text-emerald-400'
                }
              >
                {tabSwitchCount} lần
              </span>
            </div>
          )}

          {saveSyncWarning && (
            <div className="mx-auto mt-4 max-w-lg rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              {saveSyncWarning}
            </div>
          )}

          {!user && (
            <p className="mt-4 text-xs text-amber-600 dark:text-amber-400">
              Bạn đang làm bài ở chế độ khách.{' '}
              <Link to="/login" className="font-bold underline">
                Đăng nhập
              </Link>{' '}
              ở lần tới để lưu bảng xếp hạng và ngân hàng câu sai nhé!
            </p>
          )}

          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => startSession(mode)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700"
            >
              <RotateCcw className="h-4 w-4" /> Làm lại đề này
            </button>
            {wrongOnes.length > 0 && (
              <button
                type="button"
                onClick={() => startSession('mistakes', wrongOnes)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-white hover:bg-amber-600"
              >
                <Sparkles className="h-4 w-4" /> Ôn ngay {wrongOnes.length} câu vừa sai
              </button>
            )}
            <button
              type="button"
              onClick={() => setPhase('lobby')}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Xem Bảng xếp hạng
            </button>
          </div>
        </div>

        {/* Rating prompt on result */}
        <QuizRatingSection
          quizId={quiz.id}
          userId={user?.id}
          hasAttempted={hasUserAttempted}
          submittingAttempt={submitting}
          ratings={ratings}
          onRatingsChange={setRatings}
        />

        {/* Detailed Answer Review */}
        <div className="space-y-4">
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
            Chi tiết đáp án & giải thích
          </h2>
          {sessionQuestions.map((q, idx) => {
            const isTf = isTrueFalseQuestion(q);
            const isShort = isShortAnswerQuestion(q);
            const selectedOrig = answers[q.id];
            const tfPicked = normalizeTrueFalseSelection(tfAnswers[q.id], q.options.length);
            const tfExpected = getNormalizedTrueFalseAnswers(q);
            const shortEntered = shortAnswers[q.id] ?? '';
            const evalRes = evaluateQuestionResult(
              q,
              {
                selectedIndex: selectedOrig ?? null,
                tfSelected: tfPicked,
                shortAnswerText: shortEntered,
              },
              { isEducationPsych: isEducationPsychQuiz },
            );
            const isCorrect = evalRes.isFullyCorrect;
            const trimmedPassage = q.passage?.trim() || '';
            const prevPassage = idx > 0 ? sessionQuestions[idx - 1].passage?.trim() || '' : '';
            const showGroupPassage = Boolean(trimmedPassage) && trimmedPassage !== prevPassage;
            const passageRange = showGroupPassage
              ? getPassageRangeAtIndex(sessionQuestions, idx, trimmedPassage)
              : null;

            return (
              <React.Fragment key={q.id}>
                {showGroupPassage && passageRange && (
                  <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-5 dark:border-indigo-900/60 dark:bg-indigo-950/20">
                    <div className="cambridge-label mb-2 flex flex-wrap items-center gap-1.5 text-xs font-extrabold tracking-wide text-indigo-700 dark:text-indigo-300">
                      <BookOpen className="h-4 w-4" />
                      <span className="uppercase">Đoạn văn đọc hiểu</span>
                      <span className="font-semibold">
                        (
                        {formatPassageScope(
                          passageRange.startNum,
                          passageRange.endNum,
                          isCambridgeExam
                        )}
                        )
                      </span>
                    </div>
                    <div className="cambridge-reading text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                      <MathChemRenderer content={trimmedPassage} />
                    </div>
                  </div>
                )}
                <div
                  className={`rounded-2xl border bg-white p-5 dark:bg-slate-900 ${
                    isCorrect
                      ? 'border-emerald-200 dark:border-emerald-900/60'
                      : isTf && evalRes.matchedSubCount > 0
                        ? 'border-amber-200 dark:border-amber-900/60'
                        : 'border-rose-200 dark:border-rose-900/60'
                  }`}
                >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="cambridge-label inline-flex items-center gap-1.5 text-xs font-bold">
                      {isCorrect ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-500" />
                      )}
                      Câu {idx + 1}
                    </span>
                    {isTf && (
                      <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                        Đúng/Sai ({evalRes.totalSubCount} ý)
                      </span>
                    )}
                    {isShort && (
                      <span className="rounded-lg bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700 dark:bg-sky-950/50 dark:text-sky-300">
                        Trả lời ngắn
                      </span>
                    )}
                    <DifficultyBadge difficulty={q.difficulty} compact />
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                        isCorrect
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : isTf && evalRes.matchedSubCount > 0
                            ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                      }`}
                    >
                      {isTf
                        ? `Đúng ${evalRes.matchedSubCount}/${evalRes.totalSubCount} ý • ${evalRes.earnedWeight}/${evalRes.maxWeight} trọng số (${Math.round(evalRes.earnedRatio * 100)}%)`
                        : isCorrect
                          ? 'Chính xác'
                          : isShort
                            ? shortEntered.trim()
                              ? 'Chưa đúng'
                              : 'Bỏ trống'
                            : selectedOrig === undefined
                              ? 'Bỏ trống'
                              : 'Chưa đúng'}
                    </span>
                    {user && (
                      <button
                        type="button"
                        onClick={() =>
                          setReportingId((prev) => (prev === q.id ? null : q.id))
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800"
                        title="Báo lỗi câu hỏi cho người tạo đề"
                      >
                        <AlertTriangle className="h-3 w-3" /> Báo lỗi
                      </button>
                    )}
                  </div>
                </div>

                {renderReportFeedback(q.id)}

                <div className="cambridge-question-text mb-3 text-sm font-semibold text-slate-900 dark:text-white">
                  <MathChemRenderer content={q.content} />
                </div>

                {isShort ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div
                      className={`rounded-xl border p-3.5 text-sm ${
                        isCorrect
                          ? 'border-emerald-400 bg-emerald-50/80 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/35 dark:text-emerald-100'
                          : 'border-rose-300 bg-rose-50/70 text-rose-950 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-100'
                      }`}
                    >
                      <div className="text-[11px] font-bold uppercase tracking-wide opacity-75">
                        Bạn đã nhập
                      </div>
                      <div className="mt-1 font-mono text-base font-extrabold tabular-nums">
                        {shortEntered.trim() || 'Bỏ trống'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-emerald-400 bg-emerald-50/80 p-3.5 text-sm text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/35 dark:text-emerald-100">
                      <div className="text-[11px] font-bold uppercase tracking-wide opacity-75">
                        Đáp án chuẩn
                      </div>
                      <div className="mt-1 font-mono text-base font-extrabold tabular-nums">
                        {formatShortAnswerKey(q, true)}
                      </div>
                    </div>
                  </div>
                ) : isTf ? (
                  <div className="space-y-2">
                    {q.options.map((opt, subIdx) => {
                      const expectedVal = tfExpected[subIdx];
                      const userVal = tfPicked[subIdx];
                      const subCorrect = userVal !== null && userVal === expectedVal;
                      const subMissed = userVal === null;
                      return (
                        <div
                          key={subIdx}
                          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm ${
                            subCorrect
                              ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800/70 dark:bg-emerald-950/30'
                              : 'border-rose-300 bg-rose-50/60 dark:border-rose-800/70 dark:bg-rose-950/30'
                          }`}
                        >
                          <div className="min-w-0 flex-1 leading-relaxed">
                            <strong className="mr-1.5">{getTrueFalseSubLabel(subIdx)})</strong>
                            <MathChemRenderer content={opt} inline />
                          </div>
                          <div className="flex shrink-0 items-center gap-2 text-xs font-bold">
                            <span
                              className={`rounded-lg px-2 py-0.5 ${
                                subCorrect
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200'
                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200'
                              }`}
                            >
                              Bạn chọn: {subMissed ? 'Bỏ trống' : userVal ? 'Đúng' : 'Sai'}
                            </span>
                            {!subCorrect && (
                              <span className="rounded-lg bg-emerald-600 px-2 py-0.5 text-white">
                                Đáp án: {expectedVal ? 'Đúng' : 'Sai'}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {q.optionOrder.map((origIdx, dispIdx) => {
                      const isRightOpt = origIdx === q.correct_index;
                      const isPicked = origIdx === selectedOrig;
                      let cls =
                        'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/50';
                      if (isRightOpt) {
                        cls =
                          'border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100';
                      } else if (isPicked) {
                        cls =
                          'border-rose-500 bg-rose-50 text-rose-950 dark:bg-rose-950/40 dark:text-rose-100';
                      }

                      return (
                        <div key={dispIdx} className={`cambridge-option min-w-0 rounded-xl border p-3.5 text-sm leading-relaxed ${cls}`}>
                          <strong className="mr-1.5">{String.fromCharCode(65 + dispIdx)}.</strong>
                          <MathChemRenderer content={q.options[origIdx]} inline />
                        </div>
                      );
                    })}
                  </div>
                )}

                {q.explanation && (
                  <div className="cambridge-explanation mt-3 rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                    <strong className="cambridge-label text-indigo-600 dark:text-indigo-400">Giải thích: </strong>
                    <MathChemRenderer content={q.explanation} />
                  </div>
                )}
              </div>
              </React.Fragment>
            );
          })}
        </div>
      </div>
    );
  }

  // ==================== RUNNING QUIZ SCREEN ====================
  const activeQ = sessionQuestions[currentIndex];
  const activeIsTf = isTrueFalseQuestion(activeQ);
  const activeIsShort = isShortAnswerQuestion(activeQ);
  const selectedOrig = answers[activeQ.id];
  const activeTfPicked = normalizeTrueFalseSelection(tfAnswers[activeQ.id], activeQ.options.length);
  const activeTfExpected = getNormalizedTrueFalseAnswers(activeQ);
  const activeShortText = shortAnswers[activeQ.id] ?? '';
  const activeEval = evaluateQuestionResult(
    activeQ,
    {
      selectedIndex: selectedOrig ?? null,
      tfSelected: activeTfPicked,
      shortAnswerText: activeShortText,
    },
    { isEducationPsych: isEducationPsychQuiz },
  );
  const showInstantFeedback = activeIsTf
    ? mode === 'study' && Boolean(checkedTfMap[activeQ.id])
    : activeIsShort
      ? mode === 'study' && Boolean(checkedShortMap[activeQ.id])
      : mode === 'study' && selectedOrig !== undefined;

  const isQuestionComplete = (q: PreparedQuestion) => {
    if (isTrueFalseQuestion(q)) {
      return normalizeTrueFalseSelection(tfAnswers[q.id], q.options.length).every((v) => v !== null);
    }
    if (isShortAnswerQuestion(q)) {
      return Boolean((shortAnswers[q.id] ?? '').trim());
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
    <div className="min-w-0 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="cambridge-label rounded-lg bg-indigo-50 px-3 py-1 text-xs font-extrabold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                  Câu {currentIndex + 1} / {sessionQuestions.length}
                </span>
                {[scoreSummary.mcqCount > 0, scoreSummary.tfCount > 0, scoreSummary.shortAnswerCount > 0].filter(Boolean).length >= 2 ? (
                  activeIsTf ? (
                    <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                      Phần II ({formatPoints(sessionPartPoints.part2Points)} điểm • Đ/S {activeEval.totalSubCount} ý)
                    </span>
                  ) : activeIsShort ? (
                    <span className="rounded-lg bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 dark:bg-sky-950/50 dark:text-sky-300">
                      Phần III ({formatPoints(sessionPartPoints.part3Points)} điểm • Trả lời ngắn)
                    </span>
                  ) : (
                    <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
                      Phần I ({formatPoints(sessionPartPoints.part1Points)} điểm)
                    </span>
                  )
                ) : activeIsTf ? (
                  <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                    Đúng/Sai {activeEval.totalSubCount} ý (10 điểm)
                  </span>
                ) : activeIsShort ? (
                  <span className="rounded-lg bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 dark:bg-sky-950/50 dark:text-sky-300">
                    Trả lời ngắn (10 điểm)
                  </span>
                ) : null}
                {mode !== 'exam' && <DifficultyBadge difficulty={activeQ.difficulty} />}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setFlagged((prev) => ({ ...prev, [activeQ.id]: !prev[activeQ.id] }))
                  }
                  className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    flagged[activeQ.id]
                      ? 'border-amber-400 bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                      : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800'
                  }`}
                >
                  <Flag className="h-3.5 w-3.5" />
                  {flagged[activeQ.id] ? 'Đã gắn cờ' : 'Đánh dấu'}
                </button>
                {user && (
                  <button
                    type="button"
                    onClick={() =>
                      setReportingId((prev) => (prev === activeQ.id ? null : activeQ.id))
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800"
                    title="Báo lỗi câu hỏi cho người tạo đề"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" /> Báo lỗi
                  </button>
                )}
              </div>
            </div>

            {renderReportFeedback(activeQ.id)}

            <div className="cambridge-question-text mb-6 text-base font-medium text-slate-900 dark:text-slate-100">
              <HighlightableContent
                targetKey={`question:${activeQ.id}`}
                content={activeQ.content}
                highlights={highlightsByKey[`question:${activeQ.id}`] ?? []}
                onAddHighlight={(hl) => handleAddHighlight(`question:${activeQ.id}`, hl)}
                onRequestRemove={(hlId, x, y) =>
                  handleRequestRemoveHighlight(`question:${activeQ.id}`, hlId, x, y)
                }
                clearSelectionAfterHighlight={true}
              />
            </div>

            {activeIsShort ? (
              <div className="space-y-3">
                <div
                  className={`rounded-2xl border p-4 transition ${
                    showInstantFeedback
                      ? activeEval.isFullyCorrect
                        ? 'border-emerald-400 bg-emerald-50/70 dark:border-emerald-700 dark:bg-emerald-950/30'
                        : 'border-rose-400 bg-rose-50/60 dark:border-rose-700 dark:bg-rose-950/30'
                      : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/60'
                  }`}
                >
                  <label
                    htmlFor={`short-input-${activeQ.id}`}
                    className="mb-2 block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Đáp số của bạn
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="relative min-w-0 flex-1">
                      <input
                        id={`short-input-${activeQ.id}`}
                        type="text"
                        inputMode="decimal"
                        maxLength={64}
                        disabled={showInstantFeedback}
                        value={activeShortText}
                        onChange={(e) => handleChangeShortAnswer(activeQ.id, e.target.value)}
                        onKeyDown={(e) => {
                          if (
                            mode === 'study' &&
                            !showInstantFeedback &&
                            e.key === 'Enter' &&
                            activeShortText.trim()
                          ) {
                            e.preventDefault();
                            handleCheckShortAnswerQuestion(activeQ.id);
                          }
                        }}
                        placeholder="VD: -2,5 hoặc 0,25 hoặc 2025..."
                        className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-4 py-3 pr-10 font-mono text-lg font-extrabold text-slate-900 tabular-nums outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-80 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                      {!showInstantFeedback && activeShortText && (
                        <button
                          type="button"
                          onClick={() => handleChangeShortAnswer(activeQ.id, '')}
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          title="Xóa đáp án vừa nhập"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    {mode === 'study' && !showInstantFeedback && (
                      <button
                        type="button"
                        disabled={!activeShortText.trim()}
                        onClick={() => handleCheckShortAnswerQuestion(activeQ.id)}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-3 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Kiểm tra câu này
                      </button>
                    )}
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    Chỉ điền số nguyên hoặc số thập phân (dùng dấu <code>,</code> hoặc <code>.</code>), không ghi phân số hay đơn vị.
                  </p>
                </div>

                {showInstantFeedback && (
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
                      activeEval.isFullyCorrect
                        ? 'border-emerald-200 bg-emerald-50/80 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200'
                        : 'border-rose-200 bg-rose-50/80 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-200'
                    }`}
                  >
                    {activeEval.isFullyCorrect ? 'Chính xác!' : 'Chưa đúng.'} Đáp án chuẩn:{' '}
                    <span className="font-mono text-sm font-extrabold">
                      {formatShortAnswerKey(activeQ, true)}
                    </span>
                  </div>
                )}
              </div>
            ) : activeIsTf ? (
              <div className="space-y-3">
                {activeQ.options.map((stmt, subIdx) => {
                  const pickedVal = activeTfPicked[subIdx];
                  const expectedVal = activeTfExpected[subIdx];
                  const subRight = showInstantFeedback && pickedVal !== null && pickedVal === expectedVal;

                  return (
                    <div
                      key={subIdx}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 text-sm transition ${
                        showInstantFeedback
                          ? subRight
                            ? 'border-emerald-400 bg-emerald-50/70 dark:border-emerald-700 dark:bg-emerald-950/30'
                            : 'border-rose-400 bg-rose-50/60 dark:border-rose-700 dark:bg-rose-950/30'
                          : pickedVal !== null
                            ? 'border-indigo-300 bg-indigo-50/40 dark:border-indigo-700 dark:bg-indigo-950/25'
                            : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950'
                      }`}
                    >
                      <div className="min-w-0 flex-1 leading-relaxed text-slate-900 dark:text-slate-100">
                        <strong className="mr-1.5 text-indigo-700 dark:text-indigo-300">
                          {getTrueFalseSubLabel(subIdx)})
                        </strong>
                        <MathChemRenderer content={stmt} inline />
                        {showInstantFeedback && !subRight && (
                          <span className="ml-2 inline-block rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
                            Đáp án: {expectedVal ? 'Đúng' : 'Sai'}
                          </span>
                        )}
                      </div>

                      <div className="inline-flex shrink-0 overflow-hidden rounded-xl border border-slate-200 text-xs font-bold dark:border-slate-700">
                        {[
                          { val: true, label: 'Đúng' },
                          { val: false, label: 'Sai' },
                        ].map((btn) => {
                          const isBtnSelected = pickedVal === btn.val;
                          let cls =
                            'bg-slate-50 text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800';
                          if (showInstantFeedback) {
                            if (expectedVal === btn.val) {
                              cls = 'bg-emerald-600 text-white';
                            } else if (isBtnSelected) {
                              cls = 'bg-rose-600 text-white';
                            }
                          } else if (isBtnSelected) {
                            cls =
                              btn.val === true
                                ? 'bg-emerald-600 text-white'
                                : 'bg-rose-600 text-white';
                          }
                          return (
                            <button
                              key={btn.label}
                              type="button"
                              disabled={showInstantFeedback}
                              onClick={() => handleSelectTrueFalseSub(activeQ.id, subIdx, btn.val)}
                              className={`px-3.5 py-2 transition disabled:cursor-default ${cls}`}
                            >
                              {btn.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {mode === 'study' && !showInstantFeedback && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Chọn Đúng hoặc Sai cho cả {activeEval.totalSubCount} ý a–
                      {getTrueFalseSubLabel(Math.max(1, activeEval.totalSubCount) - 1)} rồi kiểm tra để xem điểm{' '}
                      {activeEval.usesLinearTrueFalse ? 'tuyến tính từng ý' : 'bậc thang'} &amp; giải thích.
                    </span>
                    <button
                      type="button"
                      disabled={!activeEval.isAnsweredAny}
                      onClick={() => handleCheckTrueFalseQuestion(activeQ.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Kiểm tra câu này
                    </button>
                  </div>
                )}

                {showInstantFeedback && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs font-bold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                    Kết quả câu này: Đúng {activeEval.matchedSubCount}/{activeEval.totalSubCount} ý •{' '}
                    {activeEval.earnedWeight}/{activeEval.maxWeight} trọng số (
                    {Math.round(activeEval.earnedRatio * 100)}%)
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {activeQ.optionOrder.map((origIdx, dispIdx) => {
                  const isSelected = selectedOrig === origIdx;
                  const isRight = origIdx === activeQ.correct_index;

                  let cardStyle =
                    'border-slate-200 bg-white hover:border-indigo-400 hover:bg-indigo-50/30 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-indigo-500';
                  if (showInstantFeedback) {
                    if (isRight) {
                      cardStyle =
                        'border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100';
                    } else if (isSelected) {
                      cardStyle =
                        'border-rose-500 bg-rose-50 text-rose-950 dark:bg-rose-950/40 dark:text-rose-100';
                    }
                  } else if (isSelected) {
                    cardStyle =
                      'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600 dark:border-indigo-500 dark:bg-indigo-950/40';
                  }

                  return (
                    <button
                      key={dispIdx}
                      type="button"
                      onClick={() => handleSelectOption(activeQ.id, origIdx)}
                      className={`cambridge-option flex w-full items-start gap-3 rounded-2xl border p-4 text-left text-sm transition ${cardStyle}`}
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                          isSelected
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {String.fromCharCode(65 + dispIdx)}
                      </span>
                      <div className="flex-1 pt-0.5">
                        <MathChemRenderer content={activeQ.options[origIdx]} inline />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {showInstantFeedback && activeQ.explanation && (
              <div className="cambridge-explanation mt-5 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 text-sm leading-relaxed text-slate-800 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-slate-200">
                <div className="cambridge-label mb-1 font-bold text-indigo-700 dark:text-indigo-300">
                  Giải thích chi tiết:
                </div>
                <MathChemRenderer content={activeQ.explanation} />
              </div>
            )}

            <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold disabled:opacity-40 dark:border-slate-700"
              >
                <ChevronLeft className="h-4 w-4" /> Câu trước
              </button>

              {currentIndex < sessionQuestions.length - 1 ? (
                <button
                  type="button"
                  onClick={() =>
                    setCurrentIndex((i) => Math.min(sessionQuestions.length - 1, i + 1))
                  }
                  className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                >
                  Câu tiếp theo <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowSubmitConfirm(true)}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  Hoàn thành & Nộp bài
                </button>
              )}
            </div>
            <div className="mt-3 hidden items-center justify-between gap-2 text-[11px] text-slate-400 md:flex dark:text-slate-500">
              <span>Bôi đen đề để highlight • Chuột phải vào highlight để xóa</span>
              <span>
                {activeIsTf || activeIsShort
                  ? 'Phím tắt: ← → chuyển câu'
                  : 'Phím tắt: A-D / 1-4 chọn đáp án • ← → chuyển câu'}
              </span>
            </div>
          </div>
  );

  const paletteCard = (
    <div
      className={`rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 ${
        activePassage ? '' : 'sticky top-24'
      }`}
    >
      <h3 className="mb-3 text-sm font-extrabold text-slate-900 dark:text-white">
        Bảng câu hỏi
      </h3>
      <div
        className={`grid gap-2 ${
          activePassage
            ? 'grid-cols-6 sm:grid-cols-8 lg:grid-cols-8'
            : 'grid-cols-5 sm:grid-cols-6 lg:grid-cols-5'
        }`}
      >
        {sessionQuestions.map((q, idx) => {
          const isCurr = idx === currentIndex;
          const isTf = isTrueFalseQuestion(q);
          const isShort = isShortAnswerQuestion(q);
          const isDone = isQuestionComplete(q);
          const isPartialTf =
            isTf &&
            !isDone &&
            normalizeTrueFalseSelection(tfAnswers[q.id], q.options.length).some((v) => v !== null);
          const isStudyChecked =
            mode === 'study' &&
            (isTf
              ? Boolean(checkedTfMap[q.id])
              : isShort
                ? Boolean(checkedShortMap[q.id])
                : isDone);
          const evalRes = isStudyChecked
            ? evaluateQuestionResult(
                q,
                {
                  selectedIndex: answers[q.id] ?? null,
                  tfSelected: tfAnswers[q.id] ?? null,
                  shortAnswerText: shortAnswers[q.id] ?? null,
                },
                { isEducationPsych: isEducationPsychQuiz },
              )
            : null;
          const isFlag = Boolean(flagged[q.id]);

          let btnCls =
            'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300';
          if (evalRes) {
            btnCls = evalRes.isFullyCorrect
              ? 'border-emerald-500 bg-emerald-500 text-white'
              : isTf && evalRes.matchedSubCount > 0
                ? 'border-amber-500 bg-amber-500 text-white'
                : 'border-rose-500 bg-rose-500 text-white';
          } else if (isDone) {
            btnCls = 'border-indigo-600 bg-indigo-600 text-white';
          } else if (isPartialTf) {
            btnCls =
              'border-indigo-400 bg-indigo-100 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-200';
          }
          if (isCurr) {
            btnCls += ' ring-2 ring-offset-2 ring-indigo-500 dark:ring-offset-slate-900';
          }

          return (
            <button
              key={q.id}
              type="button"
              onClick={() => setCurrentIndex(idx)}
              className={`relative flex h-10 items-center justify-center rounded-xl border text-xs font-bold transition ${btnCls}`}
            >
              {idx + 1}
              {isFlag && (
                <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-white dark:ring-slate-900" />
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap gap-3 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded bg-indigo-600" /> Đã chọn
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded bg-amber-400" /> Đánh dấu
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded border border-slate-300 bg-slate-100" /> Chưa làm
        </span>
      </div>
    </div>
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
      {/* Top Sticky Session Bar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div>
          <span className="text-[11px] font-bold tracking-wide text-indigo-600 uppercase dark:text-indigo-400">
            {mode === 'exam' ? 'Chế độ Thi thử' : mode === 'study' ? 'Chế độ Ôn tập' : 'Ôn lại câu sai'}
          </span>
          <h1 className="cambridge-title line-clamp-1 text-sm font-bold text-slate-900 dark:text-white">
            {quiz.title}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            Đã làm: {answeredCount}/{sessionQuestions.length}
          </div>
          {mode === 'exam' && (
            <>
              <div
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-mono text-xs font-bold ${
                  secondsLeft < 120
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                    : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                {formatDuration(secondsLeft)}
              </div>
              {tabSwitchCount > 0 && (
                <div
                  title="Số lần chuyển tab hoặc ẩn cửa sổ trong bài thi"
                  className="inline-flex items-center gap-1 rounded-xl bg-amber-100 px-2.5 py-1.5 text-xs font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                >
                  <EyeOff className="h-3.5 w-3.5" /> {tabSwitchCount}
                </div>
              )}
            </>
          )}
          <button
            type="button"
            onClick={handlePauseAndExit}
            title="Lưu nháp tiến độ hiện tại và quay lại sảnh bộ đề"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <PauseCircle className="h-3.5 w-3.5" />
            Tạm thoát
          </button>
          <button
            type="button"
            onClick={() => setShowSubmitConfirm(true)}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
          >
            Nộp bài & Chấm điểm
          </button>
        </div>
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

      {activePassage ? (
        <div className="grid items-start gap-6 lg:grid-cols-12">
          <aside className="min-w-0 lg:sticky lg:top-24 lg:col-span-6">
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
                      isCambridgeExam
                    )}
                  </span>
                )}
              </div>
              <div className="cambridge-reading pr-1 text-sm leading-relaxed text-slate-800 lg:max-h-[calc(100vh-11rem)] lg:overflow-y-auto dark:text-slate-200">
                <HighlightableContent
                  targetKey={`passage:${activePassage}`}
                  content={activePassage}
                  highlights={highlightsByKey[`passage:${activePassage}`] ?? []}
                  onAddHighlight={(hl) => handleAddHighlight(`passage:${activePassage}`, hl)}
                  onRequestRemove={(hlId, x, y) =>
                    handleRequestRemoveHighlight(`passage:${activePassage}`, hlId, x, y)
                  }
                  clearSelectionAfterHighlight={true}
                />
              </div>
            </div>
          </aside>

          <div className="min-w-0 space-y-4 lg:col-span-6">
            {questionCard}
            {paletteCard}
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="min-w-0 space-y-4 lg:col-span-8">{questionCard}</div>
          <aside className="min-w-0 lg:col-span-4">{paletteCard}</aside>
        </div>
      )}

      {showSubmitConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setShowSubmitConfirm(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="submit-confirm-title"
            className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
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
                <div className="font-mono text-base font-extrabold text-slate-900 dark:text-white">
                  {mode === 'exam' ? `Còn ${formatDuration(secondsLeft)}` : formatDuration(elapsedSeconds)}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
                <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Số câu đã trả lời
                </div>
                <div className="text-base font-extrabold text-slate-900 dark:text-white">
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
                  <p>
                    • Vẫn còn <strong>{unansweredCount}</strong> câu chưa chọn đáp án.
                  </p>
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
      {hlMenu && (
        <div
          style={{ left: hlMenu.x, top: hlMenu.y }}
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
          className="fixed z-50 rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          <button
            type="button"
            onClick={handleConfirmRemoveHighlight}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Xóa highlight
          </button>
        </div>
      )}
    </div>
  );
};
