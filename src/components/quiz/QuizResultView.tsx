import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Eye,
  Headphones,
  Printer,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Star,
  Trophy,
  XCircle,
} from 'lucide-react';
import {
  analyzeSessionDiagnostics,
  evaluateQuestionResult,
  formatPoints,
  formatShortAnswerKey,
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedTrueFalseAnswers,
  getOptionImageUrl,
  getTrueFalseSubLabel,
  hasVisualInQuestionOptions,
  isDropdownMatchQuestion,
  isMultiSelectQuestion,
  isShortAnswerQuestion,
  isTrueFalseQuestion,
  isWritingQuestion,
  normalizeTrueFalseSelection,
  shouldLockOptionShuffle,
  type SessionScoreSummary,
} from '../../lib/scoring';
import { wrapWritingGradeForStorage, type WritingGradeResult } from '../../lib/writingTasks';
import { hasAudioBlockInPassage } from '../../lib/listeningAudio';
import type { Quiz, QuizMode, QuizRating, TrueFalseSelectionTuple } from '../../types/database';
import { useAuth } from '../../lib/auth';
import { printWithKatexReady, sanitizeFileTitle } from '../../lib/print';
import { MathChemRenderer } from '../MathChemRenderer';
import { PrintableResultSheet, type PrintableResultItem } from './PrintableResultSheet';
import { QuestionImageViewer } from '../QuestionImageViewer';
import { OptionVisualContent } from './OptionVisualContent';
import {
  detectPetPart1CardVariant,
  PetPart1CardFrame,
} from './PetPassageShell';
import { QuizRatingSection } from '../QuizRatingSection';
import { DonateModal } from '../DonateModal';
import {
  APP_REVIEW_DISMISSED_KEY,
  APP_REVIEW_SUBMITTED_EVENT,
  AppReviewsModal,
} from '../AppReviewsModal';
import { QuizDiagnosticCard } from './QuizDiagnosticCard';
import { QuestionReportModal } from './QuestionReportModal';
import { WritingGradeResultCard } from './WritingGradeResultCard';
import { SemanticRecommendPanel } from '../SemanticRecommendPanel';
import {
  DifficultyBadge,
  formatDuration,
  formatPassageScope,
  getPassageRangeAtIndex,
  type PreparedQuestion,
} from './quizUtils';

interface QuizResultViewProps {
  quiz: Quiz;
  userId?: string;
  mode: QuizMode;
  isCambridgeExam: boolean;
  effectiveIsEnglishTrack?: boolean;
  isEducationPsychQuiz: boolean;
  isThptQuiz?: boolean;
  shortAnswerWeight?: number;
  scoreOutOf10: number;
  correctCount: number;
  elapsedSeconds: number;
  tabSwitchCount: number;
  scoreSummary: SessionScoreSummary;
  sessionPartPoints: {
    part1Points: number;
    part2Points: number;
    part3Points: number;
  };
  saveSyncWarning: string | null;
  hasUserAttempted: boolean;
  submitting: boolean;
  ratings: QuizRating[];
  onRatingsChange: (ratings: QuizRating[]) => void;
  sessionQuestions: PreparedQuestion[];
  answers: Record<string, number>;
  tfAnswers: Record<string, TrueFalseSelectionTuple>;
  shortAnswers: Record<string, string>;
  multiSelectAnswers?: Record<string, number[]>;
  dropdownMatchAnswers?: Record<string, Record<string, string>>;
  writingGrades?: Record<string, WritingGradeResult>;
  writingGradeErrors?: Record<string, string>;
  gradingWritingIds?: Record<string, boolean>;
  onRetryWritingGrade?: (questionId: string) => void;
  reportingId: string | null;
  reportReason: string;
  reportSent: Record<string, boolean>;
  onToggleReport: (questionId: string) => void;
  onChangeReportReason: (value: string) => void;
  onSubmitReport: (questionId: string) => void;
  onRetry: () => void;
  onPracticeWrong: (wrongOnes: PreparedQuestion[]) => void;
  onBackToLobby: () => void;
  bookmarkedQuestionIds?: Set<string>;
  onToggleBookmarkQuestion?: (questionId: string) => void;
}

export const QuizResultView: React.FC<QuizResultViewProps> = ({
  quiz,
  userId,
  mode,
  isCambridgeExam,
  effectiveIsEnglishTrack = false,
  isEducationPsychQuiz,
  isThptQuiz = false,
  shortAnswerWeight = 1,
  scoreOutOf10,
  correctCount,
  elapsedSeconds,
  tabSwitchCount,
  scoreSummary,
  sessionPartPoints,
  saveSyncWarning,
  hasUserAttempted,
  submitting,
  ratings,
  onRatingsChange,
  sessionQuestions,
  answers,
  tfAnswers,
  shortAnswers,
  multiSelectAnswers = {},
  dropdownMatchAnswers = {},
  writingGrades = {},
  writingGradeErrors = {},
  gradingWritingIds = {},
  onRetryWritingGrade,
  reportingId,
  reportReason,
  reportSent,
  onToggleReport,
  onChangeReportReason,
  onSubmitReport,
  onRetry,
  onPracticeWrong,
  onBackToLobby,
  bookmarkedQuestionIds,
  onToggleBookmarkQuestion,
}) => {
  const { user, profile } = useAuth();
  const [reviewFilter, setReviewFilter] = useState<'all' | 'wrong' | 'unanswered' | 'saved'>('all');
  const [preparingPrint, setPreparingPrint] = useState(false);
  const [printIncludeExplanations, setPrintIncludeExplanations] = useState(true);
  const [printWrongOnly, setPrintWrongOnly] = useState(false);
  const [submittedAtLabel] = useState(() => new Date().toLocaleString('vi-VN'));
  const [donateOpen, setDonateOpen] = useState(false);
  const [appReviewsOpen, setAppReviewsOpen] = useState(false);
  const [reviewPromptDismissed, setReviewPromptDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(APP_REVIEW_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const onSubmitted = () => setReviewPromptDismissed(true);
    window.addEventListener(APP_REVIEW_SUBMITTED_EVENT, onSubmitted);
    return () => window.removeEventListener(APP_REVIEW_SUBMITTED_EVENT, onSubmitted);
  }, []);

  const dismissReviewPrompt = () => {
    setReviewPromptDismissed(true);
    try {
      localStorage.setItem(APP_REVIEW_DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  const diagnostics = useMemo(
    () =>
      analyzeSessionDiagnostics(sessionQuestions, answers, tfAnswers, {
        isEducationPsych: isEducationPsychQuiz,
        shortAnswerWeight,
        shortAnswers,
        multiSelectAnswers,
        dropdownMatchAnswers,
        writingGrades,
      }),
    [
      sessionQuestions,
      answers,
      tfAnswers,
      isEducationPsychQuiz,
      shortAnswerWeight,
      shortAnswers,
      multiSelectAnswers,
      dropdownMatchAnswers,
      writingGrades,
    ],
  );
  const unansweredIdSet = useMemo(
    () => new Set(diagnostics.unansweredQuestionIds),
    [diagnostics.unansweredQuestionIds],
  );

  const wrongIdSet = new Set(
    sessionQuestions
      .filter(
        (q) =>
          !evaluateQuestionResult(
            q,
            {
              selectedIndex: answers[q.id] ?? null,
              selectedIndices: multiSelectAnswers[q.id] ?? null,
              tfSelected: tfAnswers[q.id] ?? null,
              shortAnswerText: shortAnswers[q.id] ?? null,
              matchAnswers: dropdownMatchAnswers[q.id] ?? null,
              writingGrade: writingGrades[q.id] ?? null,
            },
            { isEducationPsych: isEducationPsychQuiz, shortAnswerWeight, writingGrades },
          ).isFullyCorrect,
      )
      .map((q) => q.id),
  );
  const wrongOnes = sessionQuestions.filter((q) => wrongIdSet.has(q.id));
  const savedCount = sessionQuestions.filter((q) =>
    Boolean(bookmarkedQuestionIds?.has(q.id)),
  ).length;
  useEffect(() => {
    if (reviewFilter === 'saved' && savedCount === 0) {
      setReviewFilter('all');
    }
  }, [reviewFilter, savedCount]);
  const displayedReviewItems = sessionQuestions
    .map((q, idx) => ({ q, idx }))
    .filter(({ q }) => {
      if (reviewFilter === 'wrong') return wrongIdSet.has(q.id);
      if (reviewFilter === 'unanswered') return unansweredIdSet.has(q.id);
      if (reviewFilter === 'saved') return Boolean(bookmarkedQuestionIds?.has(q.id));
      return true;
    });
  const isHighScore = scoreOutOf10 >= 8.5;
  const avgSecPerQ =
    sessionQuestions.length > 0 ? Math.round(elapsedSeconds / sessionQuestions.length) : 0;
  const scorePercent = Math.max(0, Math.min(100, (scoreOutOf10 / 10) * 100));
  const ringRadius = 52;
  const ringCircumference = 2 * Math.PI * ringRadius;

  const [animState, setAnimState] = useState<{
    score: number;
    percent: number;
    done: boolean;
  }>(() => ({
    score: 0,
    percent: 0,
    done: false,
  }));

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setAnimState({ score: scoreOutOf10, percent: scorePercent, done: true });
      return;
    }

    let rafId = 0;
    const durationMs = 700;
    const startTs = performance.now();

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTs) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setAnimState({
        score: scoreOutOf10 * eased,
        percent: scorePercent * eased,
        done: t >= 1,
      });
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    setAnimState({ score: 0, percent: 0, done: false });
    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [scoreOutOf10, scorePercent]);

  const ringOffset = ringCircumference * (1 - animState.percent / 100);
  const displayScoreText = animState.done ? scoreOutOf10 : animState.score.toFixed(2);

  const scoreTier =
    scoreOutOf10 === 10
      ? {
          label: '🏆 Tuyệt đối 10/10',
          badge:
            'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300',
          stroke: 'stroke-amber-500',
          glow: 'bg-amber-400/25 dark:bg-amber-500/20',
        }
      : scoreOutOf10 >= 8.5
        ? {
            label: '✨ Xuất sắc',
            badge:
              'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300',
            stroke: 'stroke-emerald-500',
            glow: 'bg-emerald-400/25 dark:bg-emerald-500/20',
          }
        : scoreOutOf10 >= 8
          ? {
              label: '🌟 Giỏi',
              badge:
                'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300 love:border-pink-200 love:bg-pink-50 love:text-pink-700',
              stroke: 'stroke-indigo-500 love:stroke-pink-500',
              glow: 'bg-indigo-400/25 dark:bg-indigo-500/20 love:bg-pink-400/25',
            }
          : scoreOutOf10 >= 6.5
            ? {
                label: '👍 Khá',
                badge:
                  'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300',
                stroke: 'stroke-sky-500',
                glow: 'bg-sky-400/22 dark:bg-sky-500/20',
              }
            : scoreOutOf10 >= 5
              ? {
                  label: '📘 Trung bình',
                  badge:
                    'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300',
                  stroke: 'stroke-amber-500',
                  glow: 'bg-amber-300/20 dark:bg-amber-500/15',
                }
              : {
                  label: '💪 Cần ôn thêm',
                  badge:
                    'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300',
                  stroke: 'stroke-rose-500',
                  glow: 'bg-rose-400/20 dark:bg-rose-500/15',
                };

  const printableItems: PrintableResultItem[] = useMemo(
    () =>
      sessionQuestions.map((q, idx) => {
        const selectedIndex = answers[q.id] ?? null;
        const selectedIndices = multiSelectAnswers[q.id] ?? null;
        const tfSelected = tfAnswers[q.id] ?? null;
        const shortAnswerText = shortAnswers[q.id] ?? null;
        const writingGrade = writingGrades[q.id] ?? null;
        const matchAnswers =
          isWritingQuestion(q) && writingGrade
            ? wrapWritingGradeForStorage(writingGrade)
            : dropdownMatchAnswers[q.id] ?? null;
        return {
          question: q,
          questionNumber: idx + 1,
          optionOrder: q.optionOrder,
          selectedIndex,
          selectedIndices,
          tfSelected,
          shortAnswerText,
          matchAnswers,
          evaluation: evaluateQuestionResult(
            q,
            {
              selectedIndex,
              selectedIndices,
              tfSelected,
              shortAnswerText,
              matchAnswers,
              writingGrade,
            },
            { isEducationPsych: isEducationPsychQuiz, shortAnswerWeight, writingGrades },
          ),
        };
      }),
    [
      sessionQuestions,
      answers,
      multiSelectAnswers,
      tfAnswers,
      shortAnswers,
      dropdownMatchAnswers,
      writingGrades,
      isEducationPsychQuiz,
      shortAnswerWeight,
    ],
  );

  const effectivePrintItems = useMemo(
    () =>
      printWrongOnly
        ? printableItems.filter((item) => !item.evaluation.isFullyCorrect)
        : printableItems,
    [printWrongOnly, printableItems],
  );

  const handlePrintResult = async () => {
    if (preparingPrint || effectivePrintItems.length === 0) return;
    const coursePart = sanitizeFileTitle(quiz.course?.name || 'Tong hop') || 'Tong hop';
    const titlePart = sanitizeFileTitle(quiz.share_code || quiz.title) || 'Ket qua';
    await printWithKatexReady({
      fileTitle: `HNUE Quiz - Ket qua - ${coursePart} - ${titlePart}`,
      printMode: 'result',
      onBefore: () => {
        document.body.classList.add('printing-result-sheet');
        setPreparingPrint(true);
      },
      onAfter: () => {
        document.body.classList.remove('printing-result-sheet');
        setPreparingPrint(false);
      },
    });
  };

  const scrollToReview = (filter: boolean | 'all' | 'wrong' | 'unanswered' | 'saved' = false) => {
    const resolved: 'all' | 'wrong' | 'unanswered' | 'saved' =
      filter === true || filter === 'wrong'
        ? wrongOnes.length > 0
          ? 'wrong'
          : 'all'
        : filter === 'unanswered'
          ? diagnostics.totalUnanswered > 0
            ? 'unanswered'
            : 'all'
          : filter === 'saved'
            ? savedCount > 0
              ? 'saved'
              : 'all'
            : 'all';
    setReviewFilter(resolved);
    requestAnimationFrame(() => {
      const el = document.getElementById('result-answer-review');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  };

  return (
    <div
      className={`mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6 print:hidden ${isCambridgeExam ? 'cambridge-exam' : ''}`}
    >
      {/* Hero Result Summary Card */}
      <div className="rounded-3xl border border-slate-200 bg-white p-5 text-center shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]">
        {/* Score Ring + Mood Mascot + Tier Badge */}
        <div className="relative flex flex-col items-center">
          <div className="flex items-center justify-center gap-4 sm:gap-6">
            <div className="relative flex h-28 w-28 items-center justify-center sm:h-32 sm:w-32">
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-2 rounded-full blur-xl ${scoreTier.glow}`}
              />
              <svg className="relative h-full w-full -rotate-90" viewBox="0 0 120 120" aria-hidden="true">
                <circle
                  cx="60"
                  cy="60"
                  r={ringRadius}
                  fill="none"
                  strokeWidth="10"
                  className="stroke-slate-200 dark:stroke-slate-800 love:stroke-pink-100"
                />
                <circle
                  cx="60"
                  cy="60"
                  r={ringRadius}
                  fill="none"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className={scoreTier.stroke}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-3xl font-black tracking-tight text-slate-900 tabular-nums dark:text-white love:text-[#3b1d36]">
                  {displayScoreText}
                </span>
                <span className="text-[11px] font-bold text-slate-400 dark:text-slate-400">
                  / 10 điểm
                </span>
              </div>
            </div>
            <img
              src={`${import.meta.env.BASE_URL}cute/${
                scoreOutOf10 >= 8.5
                  ? 'mascot-crown.webp'
                  : scoreOutOf10 >= 6.5
                    ? 'mascot-boba.webp'
                    : 'mascot-study.webp'
              }`}
              alt={
                scoreOutOf10 >= 8.5
                  ? 'Mèo chúc mừng điểm cao'
                  : scoreOutOf10 >= 6.5
                    ? 'Mèo uống trà sữa khích lệ'
                    : 'Mèo đeo kính chăm chỉ ôn tập'
              }
              loading="lazy"
              decoding="async"
              className="hnue-pop-in h-24 w-24 shrink-0 object-contain drop-shadow-[0_10px_18px_rgba(15,23,42,0.18)] sm:h-28 sm:w-28"
            />
          </div>

          <div className="relative mt-2.5 flex flex-wrap items-center justify-center gap-2">
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute -bottom-1.5 h-3 w-28 rounded-full blur-md ${scoreTier.glow}`}
            />
            <span
              className={`relative inline-flex items-center gap-1 rounded-full border px-3 py-0.5 text-xs font-extrabold ${scoreTier.badge}`}
            >
              {scoreTier.label}
            </span>
            {isHighScore && (
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {scoreOutOf10 === 10
                  ? 'Giữ vững phong độ nhé!'
                  : 'Nắm rất chắc kiến thức!'}
              </span>
            )}
          </div>
        </div>

        <h1 className="mt-3 text-xl font-extrabold text-slate-900 sm:text-2xl dark:text-white">
          Kết Quả Bài Làm
        </h1>
        <p className="mt-0.5 text-xs font-medium text-slate-500 sm:text-sm dark:text-slate-400">
          {quiz.title}
        </p>

        {/* Compact Inline Stats Strip */}
        <div className="mx-auto mt-3.5 inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 rounded-2xl border border-slate-200/80 bg-slate-50/90 px-4 py-2 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 love:border-pink-200 love:bg-pink-50/50">
          <span>
            <strong className="font-extrabold text-emerald-600 dark:text-emerald-400">
              {correctCount}/{sessionQuestions.length}
            </strong>{' '}
            {scoreSummary.hasTrueFalse ? 'câu đúng trọn vẹn' : 'câu đúng'}
          </span>
          <span className="text-slate-300 dark:text-slate-700">•</span>
          <span>
            <strong className="font-extrabold text-slate-900 dark:text-white">
              {formatDuration(elapsedSeconds)}
            </strong>{' '}
            thời gian
          </span>
          <span className="text-slate-300 dark:text-slate-700">•</span>
          <span>
            TB <strong className="font-extrabold text-slate-900 dark:text-white">~{avgSecPerQ}s</strong>/câu
          </span>
          {mode === 'exam' && (
            <>
              <span className="text-slate-300 dark:text-slate-700">•</span>
              <span className="inline-flex items-center gap-1">
                <ShieldCheck
                  className={`h-3.5 w-3.5 ${
                    tabSwitchCount > 0 ? 'text-amber-500' : 'text-emerald-500'
                  }`}
                />
                <strong
                  className={
                    tabSwitchCount > 0
                      ? 'font-extrabold text-amber-600 dark:text-amber-400'
                      : 'font-extrabold text-emerald-600 dark:text-emerald-400'
                  }
                >
                  {tabSwitchCount}
                </strong>{' '}
                lần chuyển tab
              </span>
            </>
          )}
        </div>

        {(scoreSummary.hasTrueFalse || scoreSummary.hasShortAnswer) && (
          <p className="mt-2.5 text-xs font-medium text-slate-500 dark:text-slate-400">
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

        {scoreSummary.hasWriting && (() => {
          const writingTasksList = sessionQuestions.filter((q) => isWritingQuestion(q));
          const gradedList = writingTasksList
            .map((wq) => writingGrades[wq.id])
            .filter((g): g is WritingGradeResult => Boolean(g));
          const anyPending = writingTasksList.some((wq) => Boolean(gradingWritingIds[wq.id]));
          const totalWritingOutOf10 = gradedList.reduce((sum, g) => sum + g.totalScore, 0);
          const totalWritingPetScale = gradedList.reduce((sum, g) => sum + g.petScaleScore, 0);
          const maxWritingOutOf10 = writingTasksList.length * 5;
          const maxWritingPetScale = writingTasksList.length * 20;
          return (
            <div className="mx-auto mt-4 max-w-2xl rounded-2xl border border-teal-200/80 bg-gradient-to-br from-teal-50/85 to-emerald-50/65 p-4 text-left dark:border-teal-800/60 dark:from-teal-950/45 dark:to-emerald-950/30">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold text-teal-900 dark:text-teal-200">
                <span>✍️ Kết quả Cambridge B1 PET Writing (AI Giám khảo Rubric)</span>
                {anyPending ? (
                  <span className="rounded-full bg-teal-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                    Đang chấm bài AI...
                  </span>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-teal-600 px-2.5 py-0.5 text-[11px] font-black text-white">
                      {totalWritingOutOf10.toFixed(2)} / {maxWritingOutOf10.toFixed(2)}đ
                    </span>
                    <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-black text-white">
                      Thang PET: {totalWritingPetScale} / {maxWritingPetScale}
                    </span>
                  </div>
                )}
              </div>
              {gradedList.length > 0 && (
                <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                  {writingTasksList.map((wq, wIdx) => {
                    const g = writingGrades[wq.id];
                    return (
                      <div
                        key={wq.id}
                        className="rounded-xl border border-white/80 bg-white/85 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/80"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-600 dark:text-slate-300">
                            Part {wIdx + 1}{' '}
                            {g?.taskKind === 'part1_email'
                              ? '(Email)'
                              : g?.chosenOption === 'story' || g?.taskKind === 'part2_story'
                                ? '(Story)'
                                : '(Article)'}
                          </span>
                          <span className="font-black text-teal-700 dark:text-teal-300">
                            {g ? `${g.totalScore.toFixed(2)}/5.00 • ${g.petScaleScore}/20` : 'Chờ chấm'}
                          </span>
                        </div>
                        {g && (
                          <div className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {g.cefrBandLabel} • {g.wordCount} từ
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}

        {isThptQuiz && (
          <div className="mx-auto mt-4 max-w-2xl rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/80 to-sky-50/60 p-3.5 text-left dark:border-indigo-800/60 dark:from-indigo-950/45 dark:to-sky-950/30">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold text-indigo-900 dark:text-indigo-200">
              <span>🎒 Phân tích điểm theo cấu trúc Bộ GD&amp;ĐT 2025</span>
              <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-black text-white">
                Tổng quy đổi: {scoreOutOf10.toFixed(2)}/10
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {scoreSummary.mcqCount + scoreSummary.multiSelectCount > 0 && (
                <div className="rounded-xl border border-white/80 bg-white/85 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/80">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Phần I • Trắc nghiệm
                  </div>
                  <div className="mt-0.5 text-sm font-black text-slate-900 dark:text-white">
                    {scoreSummary.part1EarnedPoints.toFixed(2)} /{' '}
                    <span className="text-xs font-bold text-slate-400">
                      {sessionPartPoints.part1Points.toFixed(2)}đ
                    </span>
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Đúng {scoreSummary.mcqCorrectCount + scoreSummary.multiSelectCorrectCount}/
                    {scoreSummary.mcqCount + scoreSummary.multiSelectCount} câu
                  </div>
                </div>
              )}
              {scoreSummary.tfCount > 0 && (
                <div className="rounded-xl border border-white/80 bg-white/85 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/80">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Phần II • Đúng/Sai
                  </div>
                  <div className="mt-0.5 text-sm font-black text-slate-900 dark:text-white">
                    {scoreSummary.part2EarnedPoints.toFixed(2)} /{' '}
                    <span className="text-xs font-bold text-slate-400">
                      {sessionPartPoints.part2Points.toFixed(2)}đ
                    </span>
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {scoreSummary.tfFullCorrectCount}/{scoreSummary.tfCount} câu trọn vẹn ({scoreSummary.tfMatchedSubCount}/{scoreSummary.tfTotalSubCount} ý)
                  </div>
                </div>
              )}
              {scoreSummary.shortAnswerCount + scoreSummary.dropdownMatchCount > 0 && (
                <div className="rounded-xl border border-white/80 bg-white/85 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/80">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Phần III • Trả lời ngắn
                  </div>
                  <div className="mt-0.5 text-sm font-black text-slate-900 dark:text-white">
                    {scoreSummary.part3EarnedPoints.toFixed(2)} /{' '}
                    <span className="text-xs font-bold text-slate-400">
                      {sessionPartPoints.part3Points.toFixed(2)}đ
                    </span>
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Đúng {scoreSummary.shortAnswerCorrectCount + scoreSummary.dropdownMatchCorrectCount}/
                    {scoreSummary.shortAnswerCount + scoreSummary.dropdownMatchCount} câu
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {saveSyncWarning && (
          <div className="mx-auto mt-3 max-w-lg rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
            {saveSyncWarning}
          </div>
        )}

        {!userId && (
          <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">
            Bạn đang làm bài ở chế độ khách.{' '}
            <Link to="/login" className="font-bold underline">
              Đăng nhập
            </Link>{' '}
            ở lần tới để lưu bảng xếp hạng và ngân hàng câu sai nhé!
          </p>
        )}

        {/* Clear CTA Hierarchy */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {wrongOnes.length > 0 ? (
            <button
              type="button"
              onClick={() => onPracticeWrong(wrongOnes)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-2.5 text-sm font-extrabold text-white shadow-md shadow-amber-500/25 transition hover:brightness-105"
            >
              <Sparkles className="h-4 w-4" /> Làm lại ngay {wrongOnes.length} câu vừa sai
            </button>
          ) : (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-4 py-2.5 text-sm font-extrabold text-white shadow-md shadow-indigo-500/25 transition hover:brightness-105 love:from-pink-500 love:to-rose-500"
            >
              <RotateCcw className="h-4 w-4" /> Làm lại đề này
            </button>
          )}

          <button
            type="button"
            onClick={() => scrollToReview(false)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3.5 py-2.5 text-xs font-bold text-indigo-700 shadow-2xs transition hover:bg-indigo-100 sm:text-sm dark:border-indigo-700/70 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-900/60"
          >
            <Eye className="h-4 w-4" /> Xem chi tiết bài làm
          </button>

          {wrongOnes.length > 0 && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-100/70 px-3.5 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-200/70 sm:text-sm dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-4 w-4" /> Làm lại đề này
            </button>
          )}

          <button
            type="button"
            onClick={() => void handlePrintResult()}
            disabled={preparingPrint || sessionQuestions.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-100 disabled:opacity-60 sm:text-sm dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Printer className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            {preparingPrint ? 'Đang chuẩn bị PDF...' : 'In kết quả / Lưu PDF'}
          </button>

          <Link
            to="/leaderboard"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-100/70 px-3.5 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-200/70 sm:text-sm dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Trophy className="h-4 w-4 text-amber-500" /> Bảng xếp hạng
          </Link>

          <button
            type="button"
            onClick={onBackToLobby}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-600 transition hover:bg-slate-100 sm:text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" /> Về giới thiệu đề
          </button>
        </div>
      </div>

      {/* Diagnostic Card */}
      <QuizDiagnosticCard
        diagnostics={diagnostics}
        onFilterWrong={wrongOnes.length > 0 ? () => scrollToReview('wrong') : undefined}
        onFilterUnanswered={
          diagnostics.totalUnanswered > 0 ? () => scrollToReview('unanswered') : undefined
        }
      />

      {wrongOnes.length > 0 && (
        <SemanticRecommendPanel
          questionIds={wrongOnes.map((q) => q.id)}
          texts={wrongOnes.map((q) => q.content)}
          excludeQuizIds={[quiz.id]}
          courseId={quiz.course_id ?? null}
          limit={3}
          disabled={!userId}
        />
      )}

      {/* Subtle App Review Invitation Banner */}
      {Boolean(userId) && !reviewPromptDismissed && scoreOutOf10 >= 6.5 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/75 via-white to-amber-50/75 px-4 py-3 text-xs shadow-2xs dark:border-indigo-900/60 dark:from-indigo-950/35 dark:via-slate-900 dark:to-amber-950/25 love:border-pink-200 love:from-pink-50/70 love:to-amber-50/60">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
              <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
            </span>
            <p className="font-medium text-slate-700 dark:text-slate-200">
              Bạn thấy <strong className="text-slate-900 dark:text-white">HNUE Quiz</strong> có giúp ích cho kỳ thi này không? Để lại 1 đánh giá nhé ⭐
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAppReviewsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-indigo-700 love:bg-pink-500 love:hover:bg-pink-600"
            >
              <Star className="h-3.5 w-3.5 fill-amber-300 text-amber-300" />
              Đánh giá ngay
            </button>
            <button
              type="button"
              onClick={dismissReviewPrompt}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Để sau / Đã đánh giá
            </button>
          </div>
        </div>
      )}

      {/* 12-Col Grid: Rating (7) + Donate (5) */}
      <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-12">
        <div className="md:col-span-7">
          <QuizRatingSection
            quizId={quiz.id}
            userId={userId}
            hasAttempted={hasUserAttempted}
            submittingAttempt={submitting}
            ratings={ratings}
            onRatingsChange={onRatingsChange}
            compact
          />
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-amber-200 bg-amber-50/70 p-5 md:col-span-5 dark:border-amber-500/20 dark:bg-amber-500/10 love:border-pink-200 love:bg-pink-50/60">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-lg dark:bg-amber-500/20 love:bg-pink-100">
                🍜
              </span>
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white love:text-[#3b1d36]">
                  Mời dev gói mì
                </h2>
                <p className="text-[11px] font-medium text-amber-800/80 dark:text-amber-300/80 love:text-pink-700/80">
                  Ủng hộ tự nguyện qua VietQR
                </p>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
              {scoreOutOf10 >= 8
                ? 'Làm bài mượt quá! Nếu HNUE Quiz giúp bạn tự tin hơn trước giờ thi, mời Hạo một gói mì tiếp sức nhé 🍜'
                : 'Sai ở đây để vào phòng thi không sai nữa! Thấy web hữu ích thì mời dev gói mì giữ server chạy mượt nha 🍜'}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-amber-200/70 pt-3.5 dark:border-amber-500/20 love:border-pink-200/80">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              100% tính năng luôn miễn phí
            </span>
            <button
              type="button"
              onClick={() => setDonateOpen(true)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-amber-600 love:bg-pink-500 love:hover:bg-pink-600"
            >
              🍜 Mời gói mì ngay
            </button>
          </div>
        </div>
      </div>

      <DonateModal open={donateOpen} onClose={() => setDonateOpen(false)} />

      {/* Detailed Answer Review */}
      <div id="result-answer-review" className="scroll-mt-20 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
            Chi tiết đáp án &amp; giải thích
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 select-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
              <input
                type="checkbox"
                checked={printIncludeExplanations}
                onChange={(e) => setPrintIncludeExplanations(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Kèm giải thích chi tiết
            </label>
            <label
              className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold select-none dark:border-slate-700 dark:bg-slate-900 ${
                wrongOnes.length === 0
                  ? 'cursor-not-allowed text-slate-400 opacity-60 dark:text-slate-500'
                  : 'cursor-pointer text-slate-700 dark:text-slate-300'
              }`}
            >
              <input
                type="checkbox"
                checked={printWrongOnly && wrongOnes.length > 0}
                disabled={wrongOnes.length === 0}
                onChange={(e) => setPrintWrongOnly(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500 disabled:opacity-50"
              />
              Chỉ in các câu làm sai ({wrongOnes.length})
            </label>
            <button
              type="button"
              onClick={() => void handlePrintResult()}
              disabled={preparingPrint || effectivePrintItems.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3 py-1.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/50"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              {preparingPrint ? 'Đang tải font in...' : 'In kết quả / Lưu PDF'}
            </button>
            {diagnostics.totalUnanswered > 0 && (
              <button
                type="button"
                onClick={() =>
                  setReviewFilter((v) => (v === 'unanswered' ? 'all' : 'unanswered'))
                }
                aria-pressed={reviewFilter === 'unanswered'}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                  reviewFilter === 'unanswered'
                    ? 'border-amber-500 bg-amber-500 text-white shadow-xs'
                    : 'border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300'
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Câu bỏ trống ({diagnostics.totalUnanswered})
              </button>
            )}
            {wrongOnes.length > 0 && (
              <button
                type="button"
                onClick={() => setReviewFilter((v) => (v === 'wrong' ? 'all' : 'wrong'))}
                aria-pressed={reviewFilter === 'wrong'}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                  reviewFilter === 'wrong'
                    ? 'border-rose-500 bg-rose-600 text-white shadow-xs'
                    : 'border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300'
                }`}
              >
                <XCircle className="h-3.5 w-3.5 shrink-0" />
                Chỉ xem câu sai / chưa đúng ({wrongOnes.length})
              </button>
            )}
            {savedCount > 0 && (
              <button
                type="button"
                onClick={() => setReviewFilter((v) => (v === 'saved' ? 'all' : 'saved'))}
                aria-pressed={reviewFilter === 'saved'}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                  reviewFilter === 'saved'
                    ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs'
                    : 'border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-300'
                }`}
              >
                <Bookmark
                  className={`h-3.5 w-3.5 shrink-0 ${reviewFilter === 'saved' ? 'fill-current' : ''}`}
                />
                Chỉ xem câu đã lưu ({savedCount})
              </button>
            )}
          </div>
        </div>
        {displayedReviewItems.map(({ q, idx }, dispIdx) => {
          const isTf = isTrueFalseQuestion(q);
          const isShort = isShortAnswerQuestion(q);
          const isMulti = isMultiSelectQuestion(q);
          const isDropdown = isDropdownMatchQuestion(q);
          const isWriting = isWritingQuestion(q);
          const selectedOrig = answers[q.id];
          const tfPicked = normalizeTrueFalseSelection(tfAnswers[q.id], q.options.length);
          const tfExpected = getNormalizedTrueFalseAnswers(q);
          const shortEntered = shortAnswers[q.id] ?? '';
          const multiPicked = multiSelectAnswers[q.id] ?? [];
          const multiExpected = getNormalizedCorrectIndices(q);
          const dropdownPicked = dropdownMatchAnswers[q.id] ?? {};
          const dropdownItems = getNormalizedMatchItems(q);
          const writingGrade = writingGrades[q.id] ?? null;
          const evalRes = evaluateQuestionResult(
            q,
            {
              selectedIndex: selectedOrig ?? null,
              selectedIndices: multiPicked,
              tfSelected: tfPicked,
              shortAnswerText: shortEntered,
              matchAnswers: dropdownPicked,
              writingGrade,
            },
            { isEducationPsych: isEducationPsychQuiz, shortAnswerWeight, writingGrades },
          );
          const isCorrect = evalRes.isFullyCorrect;
          const trimmedPassage = isWriting ? '' : q.passage?.trim() || '';
          const prevPassage =
            dispIdx > 0 ? displayedReviewItems[dispIdx - 1].q.passage?.trim() || '' : '';
          const showGroupPassage = Boolean(trimmedPassage) && trimmedPassage !== prevPassage;
          const passageRange = showGroupPassage
            ? getPassageRangeAtIndex(sessionQuestions, idx, trimmedPassage)
            : null;

          return (
            <React.Fragment key={q.id}>
              {showGroupPassage && passageRange && (() => {
                const petPart1Variant = detectPetPart1CardVariant(trimmedPassage, {
                  isEnglish: isCambridgeExam,
                  isSingleQuestion: passageRange.startNum === passageRange.endNum,
                });
                return (
                <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-5 dark:border-indigo-900/60 dark:bg-indigo-950/20">
                  <div className="cambridge-label mb-2 flex flex-wrap items-center gap-1.5 text-xs font-extrabold tracking-wide text-indigo-700 dark:text-indigo-300">
                    {hasAudioBlockInPassage(trimmedPassage) ? (
                      <Headphones className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    ) : (
                      <BookOpen className="h-4 w-4" />
                    )}
                    <span className="uppercase">
                      {hasAudioBlockInPassage(trimmedPassage)
                        ? 'Bài nghe Listening & Transcript'
                        : petPart1Variant
                          ? 'Văn bản ngắn (PET Part 1)'
                          : 'Đoạn văn đọc hiểu'}
                    </span>
                    <span className="font-semibold">
                      (
                      {formatPassageScope(
                        passageRange.startNum,
                        passageRange.endNum,
                        isCambridgeExam,
                      )}
                      )
                    </span>
                  </div>
                  <div className="cambridge-reading text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                    {petPart1Variant ? (
                      <PetPart1CardFrame variant={petPart1Variant}>
                        <MathChemRenderer content={trimmedPassage} cambridgeGaps={isCambridgeExam} />
                      </PetPart1CardFrame>
                    ) : (
                      <MathChemRenderer content={trimmedPassage} cambridgeGaps={isCambridgeExam} />
                    )}
                  </div>
                </div>
                );
              })()}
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
                    {isMulti && (
                      <span className="rounded-lg bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                        Chọn nhiều
                      </span>
                    )}
                    {isDropdown && (
                      <span className="rounded-lg bg-violet-50 px-2 py-0.5 text-[11px] font-bold text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">
                        Dropdown ({dropdownItems.length} mục)
                      </span>
                    )}
                    {isWriting && (
                      <span className="rounded-lg bg-teal-50 px-2 py-0.5 text-[11px] font-bold text-teal-700 dark:bg-teal-950/50 dark:text-teal-300">
                        Writing (5.00đ)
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
                      {isWriting
                        ? writingGrade
                          ? `${writingGrade.totalScore.toFixed(2)}/5.00đ • PET ${writingGrade.petScaleScore}/20`
                          : gradingWritingIds[q.id]
                            ? 'Đang chấm AI...'
                            : 'Chưa chấm AI'
                        : isTf
                          ? `Đúng ${evalRes.matchedSubCount}/${evalRes.totalSubCount} ý • ${evalRes.earnedWeight}/${evalRes.maxWeight} trọng số (${Math.round(evalRes.earnedRatio * 100)}%)`
                          : isCorrect
                            ? 'Chính xác'
                            : isShort
                              ? shortEntered.trim()
                                ? 'Chưa đúng'
                                : 'Bỏ trống'
                              : isMulti
                                ? multiPicked.length > 0
                                  ? 'Chưa đúng'
                                  : 'Bỏ trống'
                                : isDropdown
                                  ? evalRes.isAnsweredAny
                                    ? `Đúng ${evalRes.matchedSubCount}/${evalRes.totalSubCount} mục`
                                    : 'Bỏ trống'
                                  : selectedOrig === undefined
                                    ? 'Bỏ trống'
                                    : 'Chưa đúng'}
                    </span>
                    {onToggleBookmarkQuestion && (() => {
                      const savedQ = Boolean(bookmarkedQuestionIds?.has(q.id));
                      return (
                        <button
                          type="button"
                          onClick={() => onToggleBookmarkQuestion(q.id)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                            savedQ
                              ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                              : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800'
                          }`}
                          title={savedQ ? 'Bỏ lưu câu hỏi học thuộc' : 'Lưu câu hỏi để học thuộc'}
                        >
                          <Bookmark className={`h-3 w-3 ${savedQ ? 'fill-current' : ''}`} />
                          {savedQ ? 'Đã lưu' : 'Lưu câu'}
                        </button>
                      );
                    })()}
                    {userId && (
                      <button
                        type="button"
                        onClick={() => onToggleReport(q.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800"
                        title="Báo lỗi câu hỏi cho người tạo đề"
                      >
                        <AlertTriangle className="h-3 w-3" /> Báo lỗi
                      </button>
                    )}
                  </div>
                </div>

                <QuestionReportModal
                  isOpen={reportingId === q.id}
                  isSent={Boolean(reportSent[q.id])}
                  reason={reportReason}
                  onChangeReason={onChangeReportReason}
                  onSubmit={() => onSubmitReport(q.id)}
                />

                <div className="cambridge-question-text mb-3 text-sm font-semibold text-slate-900 dark:text-white">
                  <MathChemRenderer content={q.content} />
                  {q.image_url && <QuestionImageViewer src={q.image_url} className="mt-3" />}
                </div>

                {isWriting ? (
                  <WritingGradeResultCard
                    question={q}
                    rawResponse={shortEntered}
                    grade={writingGrade}
                    grading={Boolean(gradingWritingIds[q.id])}
                    gradeError={writingGradeErrors[q.id] ?? null}
                    onRetryGrade={
                      onRetryWritingGrade ? () => onRetryWritingGrade(q.id) : undefined
                    }
                  />
                ) : isDropdown ? (
                  <div className="space-y-2">
                    {dropdownItems.map((item, mIdx) => {
                      const userChoice = (dropdownPicked[String(mIdx)] ?? '').trim();
                      const itemRight = userChoice === item.answer;
                      return (
                        <div
                          key={mIdx}
                          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm ${
                            itemRight
                              ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800/70 dark:bg-emerald-950/30'
                              : 'border-rose-300 bg-rose-50/60 dark:border-rose-800/70 dark:bg-rose-950/30'
                          }`}
                        >
                          <div className="min-w-0 flex-1 font-medium text-slate-800 dark:text-slate-100">
                            <MathChemRenderer content={item.label} inline />
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-1.5 text-xs font-bold">
                            <span
                              className={`rounded-lg px-2 py-0.5 ${
                                itemRight
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200'
                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200'
                              }`}
                            >
                              Bạn chọn:{' '}
                              {userChoice ? (
                                <MathChemRenderer content={userChoice} inline />
                              ) : (
                                'Bỏ trống'
                              )}
                            </span>
                            {!itemRight && (
                              <span className="rounded-lg bg-emerald-600 px-2 py-0.5 text-white">
                                Đáp án: <MathChemRenderer content={item.answer} inline />
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : isMulti ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {q.optionOrder.map((origIdx, dispIdx) => {
                      const isRightOpt = multiExpected.includes(origIdx);
                      const isPicked = multiPicked.includes(origIdx);
                      let optCls =
                        'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400';
                      if (isRightOpt && isPicked) {
                        optCls =
                          'border-emerald-500 bg-emerald-50 font-semibold text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100';
                      } else if (isRightOpt && !isPicked) {
                        optCls =
                          'border-emerald-400 border-dashed bg-emerald-50/40 font-semibold text-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-200';
                      } else if (isPicked) {
                        optCls =
                          'border-rose-500 bg-rose-50 font-semibold text-rose-950 dark:bg-rose-950/40 dark:text-rose-100';
                      }
                      return (
                        <div key={dispIdx} className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${optCls}`}>
                          <span className="mt-0.5 font-mono text-xs font-extrabold">
                            {isPicked ? '☑' : '☐'}
                          </span>
                          <div className="min-w-0 flex-1">
                            <strong className="mr-1.5">{String.fromCharCode(65 + dispIdx)}.</strong>
                            <MathChemRenderer content={q.options[origIdx]} inline />
                            {isRightOpt && !isPicked && (
                              <span className="ml-2 inline-block rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                Thiếu đáp án này
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : isShort ? (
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
                ) : (() => {
                  const optionsHaveVisual = hasVisualInQuestionOptions(q);
                  const useThreeColGrid =
                    (optionsHaveVisual && q.optionOrder.length === 3) ||
                    (shouldLockOptionShuffle(q) && q.optionOrder.length === 3);
                  const isCompactEightLetters =
                    !optionsHaveVisual &&
                    q.optionOrder.length >= 7 &&
                    q.optionOrder.every((oi) => (q.options[oi] || '').trim().length <= 12);
                  return (
                  <div
                    className={`grid gap-2 ${
                      useThreeColGrid
                        ? 'grid-cols-1 sm:grid-cols-3'
                        : isCompactEightLetters
                          ? 'grid-cols-4 sm:grid-cols-8'
                          : 'grid-cols-1 sm:grid-cols-2'
                    }`}
                  >
                    {q.optionOrder.map((origIdx, dispIdx) => {
                      const optImgUrl = getOptionImageUrl(q, origIdx);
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

                      if (optionsHaveVisual) {
                        return (
                          <div
                            key={dispIdx}
                            className={`cambridge-option flex min-w-0 flex-col gap-1.5 rounded-xl border p-3 text-sm leading-relaxed ${cls}`}
                          >
                            <div>
                              <strong>{String.fromCharCode(65 + dispIdx)}.</strong>
                            </div>
                            <div className="flex w-full flex-1 items-center justify-center">
                              <OptionVisualContent
                                content={q.options[origIdx]}
                                imageUrl={optImgUrl}
                                alt={`Lựa chọn ${String.fromCharCode(65 + dispIdx)}`}
                              />
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={dispIdx}
                          className={`cambridge-option min-w-0 rounded-xl border p-3.5 text-sm leading-relaxed ${cls}`}
                        >
                          <strong className="mr-1.5">{String.fromCharCode(65 + dispIdx)}.</strong>
                          <MathChemRenderer content={q.options[origIdx]} inline />
                        </div>
                      );
                    })}
                  </div>
                  );
                })()}

                {!isWriting && q.explanation && (
                  <div className="cambridge-explanation mt-3 rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                    <strong className="cambridge-label text-indigo-600 dark:text-indigo-400">
                      Giải thích:{' '}
                    </strong>
                    <MathChemRenderer content={q.explanation} />
                  </div>
                )}
              </div>
            </React.Fragment>
          );
        })}
      </div>
      <AppReviewsModal open={appReviewsOpen} onClose={() => setAppReviewsOpen(false)} />
      <PrintableResultSheet
        visible={preparingPrint}
        quizTitle={quiz.title}
        courseLabel={
          quiz.course ? `${quiz.course.code} — ${quiz.course.name}` : undefined
        }
        participantName={profile?.full_name || user?.email || 'Khách'}
        modeLabel={
          mode === 'exam' ? 'Thi thử' : mode === 'study' ? 'Ôn tập' : 'Ôn câu sai'
        }
        submittedAtLabel={submittedAtLabel}
        durationLabel={formatDuration(elapsedSeconds)}
        scoreOutOf10={scoreOutOf10}
        correctCount={correctCount}
        totalQuestions={sessionQuestions.length}
        includeExplanations={printIncludeExplanations}
        printFilterNote={
          printWrongOnly && wrongOnes.length > 0
            ? `Chỉ in ${effectivePrintItems.length} câu làm sai`
            : undefined
        }
        isCambridgeExam={isCambridgeExam}
        isEnglishPrint={Boolean(effectiveIsEnglishTrack || isCambridgeExam || quiz.language === 'en')}
        items={effectivePrintItems}
      />
    </div>
  );
};
