import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
  FileSearch,
  Loader2,
  Printer,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import { queryPublicWithFallback, supabase } from '../lib/supabase';
import { cfAttempts, isCfPrimaryActive } from '../lib/cfDataApi';
import { useAuth } from '../lib/auth';
import { getGuestAttempts, type GuestAnswerEntry } from '../lib/guestStorage';
import {
  fetchBookmarkedQuestionIds,
  QUESTION_BOOKMARKS_CHANGED_EVENT,
  toggleQuestionBookmark,
} from '../lib/questionBookmarks';
import { isEnglishQuizContext } from '../lib/ai';
import {
  evaluateQuestionResult,
  formatPoints,
  formatShortAnswerKey,
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
  getOptionImageUrl,
  getTrueFalseSubLabel,
  hasVisualInQuestionOptions,
  isEducationPsychCourseContext,
  isMatrixTheoryCourseContext,
  isThptCourseContext,
  isThptMathCourseContext,
  normalizeTrueFalseSelection,
  orderQuestionsByPartAndShuffle,
  shouldLockOptionShuffle,
  type QuestionEvaluationResult,
} from '../lib/scoring';
import { extractStoredWritingGrade } from '../lib/writingTasks';
import type { Attempt, AttemptAnswer, Question } from '../types/database';
import { MathChemRenderer } from './MathChemRenderer';
import { OptionVisualContent } from './quiz/OptionVisualContent';
import { QuizDifficultyBadge } from './QuizDifficultyBadge';
import { printWithKatexReady, sanitizeFileTitle } from '../lib/print';
import { PrintableResultSheet, type PrintableResultItem } from './quiz/PrintableResultSheet';
import { WritingGradeResultCard } from './quiz/WritingGradeResultCard';

type ReviewFilter = 'all' | 'wrong' | 'correct';

interface StoredReviewAnswer {
  question_id: string;
  selected_index: number | null;
  selected_indices?: number[] | null;
  tf_selected?: (boolean | null)[] | null;
  short_answer_text?: string | null;
  match_answers?: Record<string, string> | null;
  is_correct: boolean;
}

interface ReviewQuestionItem {
  question: Question;
  questionNumber: number;
  selectedIndex: number | null;
  selectedIndices: number[] | null;
  tfSelected: (boolean | null)[] | null;
  shortAnswerText: string | null;
  matchAnswers: Record<string, string> | null;
  hasStoredAnswer: boolean;
  evaluation: QuestionEvaluationResult;
}

interface AttemptReviewModalProps {
  attempt: Attempt | null;
  isGuestMode: boolean;
  onClose: () => void;
}

function formatReviewDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}p ${s.toString().padStart(2, '0')}s`;
}

export const AttemptReviewModal: React.FC<AttemptReviewModalProps> = ({
  attempt,
  isGuestMode,
  onClose,
}) => {
  const { user, profile } = useAuth();
  const [bookmarkedQuestionIds, setBookmarkedQuestionIds] = useState<Set<string>>(new Set());
  const [preparingPrint, setPreparingPrint] = useState(false);
  const [printIncludeExplanations, setPrintIncludeExplanations] = useState(true);
  const [printWrongOnly, setPrintWrongOnly] = useState(false);

  useEffect(() => {
    if (!attempt) return;
    let active = true;
    const loadSaved = () => {
      fetchBookmarkedQuestionIds(user?.id)
        .then((ids) => {
          if (active) setBookmarkedQuestionIds(new Set(ids));
        })
        .catch(() => {});
    };
    loadSaved();
    window.addEventListener(QUESTION_BOOKMARKS_CHANGED_EVENT, loadSaved);
    return () => {
      active = false;
      window.removeEventListener(QUESTION_BOOKMARKS_CHANGED_EVENT, loadSaved);
    };
  }, [attempt, user?.id]);

  const handleToggleQuestionBookmark = async (questionId: string) => {
    if (!attempt?.quiz_id) return;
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
        quizId: attempt.quiz_id,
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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answerMap, setAnswerMap] = useState<Map<string, StoredReviewAnswer>>(new Map());
  const [quizTitleFallback, setQuizTitleFallback] = useState('');
  const [courseMetaFallback, setCourseMetaFallback] = useState<{
    code?: string | null;
    name?: string | null;
    category?: string | null;
    school?: string | null;
  } | null>(null);

  useEffect(() => {
    if (!attempt) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleEsc);
    };
  }, [attempt, onClose]);

  useEffect(() => {
    if (!attempt) return;
    let active = true;

    async function loadReviewData() {
      if (!attempt) return;
      setLoading(true);
      setError('');
      setFilter('all');
      setQuestions([]);
      setAnswerMap(new Map());
      setQuizTitleFallback('');
      setCourseMetaFallback(null);

      try {
        const guestRecord = isGuestMode
          ? getGuestAttempts().find((g) => g.id === attempt.id) ?? null
          : null;
        const useCfPrimary = !isGuestMode && isCfPrimaryActive();

        const [questionsRes, answersRes, quizMetaRes] = await Promise.all([
          useCfPrimary
            ? queryPublicWithFallback((client) =>
                client
                  .from('questions')
                  .select('*')
                  .eq('quiz_id', attempt.quiz_id)
                  .order('order_index', { ascending: true }),
              ).then(async (res) => {
                if (!res.error && Array.isArray(res.data) && res.data.length > 0) return res;
                return await supabase
                  .from('questions')
                  .select('*')
                  .eq('quiz_id', attempt.quiz_id)
                  .order('order_index', { ascending: true });
              })
            : supabase
                .from('questions')
                .select('*')
                .eq('quiz_id', attempt.quiz_id)
                .order('order_index', { ascending: true }),
          !isGuestMode
            ? useCfPrimary
              ? cfAttempts
                  .getWithAnswers(attempt.id)
                  .then((cfRes) => ({ data: cfRes.answers, error: null }))
                  .catch((err) => ({ data: null, error: err }))
              : supabase
                  .from('attempt_answers')
                  .select(
                    'question_id, selected_index, selected_indices, tf_selected, short_answer_text, match_answers, is_correct',
                  )
                  .eq('attempt_id', attempt.id)
            : Promise.resolve({ data: null, error: null }),
          !attempt.quiz?.title || !attempt.quiz?.course?.name
            ? useCfPrimary
              ? queryPublicWithFallback((client) =>
                  client
                    .from('quizzes')
                    .select('title, course:courses(code, name, category, school)')
                    .eq('id', attempt.quiz_id)
                    .maybeSingle(),
                ).then(async (res) => {
                  if (!res.error && res.data) return res;
                  return await supabase
                    .from('quizzes')
                    .select('title, course:courses(code, name, category, school)')
                    .eq('id', attempt.quiz_id)
                    .maybeSingle();
                })
              : supabase
                  .from('quizzes')
                  .select('title, course:courses(code, name, category, school)')
                  .eq('id', attempt.quiz_id)
                  .maybeSingle()
            : Promise.resolve({ data: null, error: null }),
        ]);

        if (!active) return;

        if (questionsRes.error) {
          setError('Không thể tải danh sách câu hỏi của bộ đề này (đề có thể đã bị xóa hoặc đặt riêng tư).');
          return;
        }

        if (answersRes.error) {
          setError('Không thể tải chi tiết câu trả lời của lượt làm bài này.');
          return;
        }

        if (quizMetaRes.data) {
          const meta = quizMetaRes.data as unknown as {
            title?: string;
            course?: {
              code?: string | null;
              name?: string | null;
              category?: string | null;
              school?: string | null;
            } | null;
          };
          if (meta.title) setQuizTitleFallback(meta.title);
          if (meta.course) setCourseMetaFallback(meta.course);
        }

        const nextAnswerMap = new Map<string, StoredReviewAnswer>();
        const rawAnswerRows: Array<
          | Pick<
              AttemptAnswer,
              | 'question_id'
              | 'selected_index'
              | 'selected_indices'
              | 'tf_selected'
              | 'short_answer_text'
              | 'match_answers'
              | 'is_correct'
            >
          | GuestAnswerEntry
        > = isGuestMode
          ? guestRecord?.answers ?? []
          : ((answersRes.data as Array<
              Pick<
                AttemptAnswer,
                | 'question_id'
                | 'selected_index'
                | 'selected_indices'
                | 'tf_selected'
                | 'short_answer_text'
                | 'match_answers'
                | 'is_correct'
              >
            >) ?? []);

        for (const row of rawAnswerRows) {
          if (!row?.question_id) continue;
          const typedRow = row as Partial<AttemptAnswer>;
          nextAnswerMap.set(row.question_id, {
            question_id: row.question_id,
            selected_index: typeof row.selected_index === 'number' ? row.selected_index : null,
            selected_indices: Array.isArray(typedRow.selected_indices)
              ? typedRow.selected_indices
              : null,
            tf_selected: Array.isArray(row.tf_selected) ? row.tf_selected : null,
            short_answer_text:
              typeof row.short_answer_text === 'string' ? row.short_answer_text : null,
            match_answers:
              typedRow.match_answers && typeof typedRow.match_answers === 'object'
                ? typedRow.match_answers
                : null,
            is_correct: Boolean(row.is_correct),
          });
        }

        const rawQuestions = ((questionsRes.data as Question[]) ?? []).map((q) => ({
          ...q,
          options: Array.isArray(q.options) ? q.options : [],
        }));

        setAnswerMap(nextAnswerMap);
        setQuestions(rawQuestions);
      } catch {
        if (active) {
          setError('Đã xảy ra lỗi kết nối khi tải chi tiết bài làm.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadReviewData();
    return () => {
      active = false;
    };
  }, [attempt, isGuestMode]);

  const effectiveTitle = attempt?.quiz?.title || quizTitleFallback || 'Bộ đề trắc nghiệm';
  const effectiveCourse = {
    code: attempt?.quiz?.course?.code ?? courseMetaFallback?.code ?? undefined,
    name: attempt?.quiz?.course?.name ?? courseMetaFallback?.name ?? undefined,
    category: attempt?.quiz?.course?.category ?? courseMetaFallback?.category ?? undefined,
    school: attempt?.quiz?.course?.school ?? courseMetaFallback?.school ?? undefined,
  };

  const isEnglish = isEnglishQuizContext({
    courseCode: effectiveCourse.code,
    courseName: effectiveCourse.name,
    title: effectiveTitle,
  });

  const isEducationPsych = isEducationPsychCourseContext({
    courseCode: effectiveCourse.code,
    courseName: effectiveCourse.name,
    title: effectiveTitle,
  });
  const isMatrixTheory = isMatrixTheoryCourseContext({
    courseCode: effectiveCourse.code,
    courseName: effectiveCourse.name,
    title: effectiveTitle,
  });
  const isThptQuiz = isThptCourseContext({
    courseCode: effectiveCourse.code,
    courseSchool: effectiveCourse.school,
    courseName: effectiveCourse.name,
    title: effectiveTitle,
  });
  const isThptMath = isThptMathCourseContext({
    courseCode: effectiveCourse.code,
    courseSchool: effectiveCourse.school,
    courseName: effectiveCourse.name,
    title: effectiveTitle,
  });
  const shortAnswerWeight = isMatrixTheory || isThptMath ? 2 : 1;

  const orderedQuestions = useMemo(() => {
    if (questions.length === 0) return [];
    const sorted = orderQuestionsByPartAndShuffle(questions, false, { isEnglish });
    // Keep only questions belonging to this session when stored answers represent a subset
    // (e.g. 'mistakes' mode or quiz edited after the attempt was submitted)
    if (
      answerMap.size > 0 &&
      (attempt?.mode === 'mistakes' || answerMap.size < sorted.length)
    ) {
      const matched = sorted.filter((q) => answerMap.has(q.id));
      if (matched.length > 0) return matched;
    }
    return sorted;
  }, [questions, isEnglish, answerMap, attempt?.mode]);

  const reviewItems: ReviewQuestionItem[] = useMemo(() => {
    return orderedQuestions.map((question, idx) => {
      const stored = answerMap.get(question.id);
      const selectedIndex = stored ? stored.selected_index : null;
      const selectedIndices = stored?.selected_indices ?? null;
      const tfSelected = stored?.tf_selected ?? null;
      const shortAnswerText = stored?.short_answer_text ?? null;
      const matchAnswers = stored?.match_answers ?? null;
      const evaluation = evaluateQuestionResult(
        question,
        {
          selectedIndex,
          selectedIndices,
          tfSelected,
          shortAnswerText,
          matchAnswers,
        },
        {
          isEducationPsych,
          isMatrixTheory,
          isThptMath,
          shortAnswerWeight,
        },
      );

      return {
        question,
        questionNumber: idx + 1,
        selectedIndex,
        selectedIndices,
        tfSelected,
        shortAnswerText,
        matchAnswers,
        hasStoredAnswer: Boolean(stored),
        evaluation,
      };
    });
  }, [orderedQuestions, answerMap, isEducationPsych, isMatrixTheory, isThptMath, shortAnswerWeight]);

  const thptBreakdown = useMemo(() => {
    if (!isThptQuiz || reviewItems.length === 0) return null;
    let p1E = 0;
    let p1M = 0;
    let p1C = 0;
    let p1T = 0;
    let p2E = 0;
    let p2M = 0;
    let p2C = 0;
    let p2T = 0;
    let p2SubM = 0;
    let p2SubT = 0;
    let p3E = 0;
    let p3M = 0;
    let p3C = 0;
    let p3T = 0;
    for (const { evaluation } of reviewItems) {
      if (evaluation.questionType === 'true_false') {
        p2E += evaluation.earnedWeight;
        p2M += evaluation.maxWeight;
        p2T += 1;
        p2SubM += evaluation.matchedSubCount;
        p2SubT += evaluation.totalSubCount;
        if (evaluation.isFullyCorrect) p2C += 1;
      } else if (evaluation.questionType === 'short_answer' || evaluation.questionType === 'dropdown_match') {
        p3E += evaluation.earnedWeight;
        p3M += evaluation.maxWeight;
        p3T += 1;
        if (evaluation.isFullyCorrect) p3C += 1;
      } else {
        p1E += evaluation.earnedWeight;
        p1M += evaluation.maxWeight;
        p1T += 1;
        if (evaluation.isFullyCorrect) p1C += 1;
      }
    }
    const totalM = p1M + p2M + p3M;
    if (totalM <= 0) return null;
    const toPts = (w: number) => Number(((w / totalM) * 10).toFixed(2));
    return {
      p1EarnedPts: toPts(p1E),
      p1MaxPts: toPts(p1M),
      p1Correct: p1C,
      p1Total: p1T,
      p2EarnedPts: toPts(p2E),
      p2MaxPts: toPts(p2M),
      p2Correct: p2C,
      p2Total: p2T,
      p2SubMatched: p2SubM,
      p2SubTotal: p2SubT,
      p3EarnedPts: toPts(p3E),
      p3MaxPts: toPts(p3M),
      p3Correct: p3C,
      p3Total: p3T,
    };
  }, [isThptQuiz, reviewItems]);

  const correctCount = useMemo(
    () => reviewItems.filter((item) => item.evaluation.isFullyCorrect).length,
    [reviewItems],
  );
  const wrongCount = reviewItems.length - correctCount;

  const filteredItems = useMemo(() => {
    if (filter === 'wrong') return reviewItems.filter((item) => !item.evaluation.isFullyCorrect);
    if (filter === 'correct') return reviewItems.filter((item) => item.evaluation.isFullyCorrect);
    return reviewItems;
  }, [reviewItems, filter]);

  const printableItems: PrintableResultItem[] = useMemo(
    () =>
      reviewItems.map((item) => ({
        question: item.question,
        questionNumber: item.questionNumber,
        optionOrder: item.question.options.map((_, idx) => idx),
        selectedIndex: item.selectedIndex,
        selectedIndices: item.selectedIndices,
        tfSelected: item.tfSelected,
        shortAnswerText: item.shortAnswerText,
        matchAnswers: item.matchAnswers,
        evaluation: item.evaluation,
      })),
    [reviewItems],
  );

  const effectivePrintItems = useMemo(
    () =>
      printWrongOnly
        ? printableItems.filter((item) => !item.evaluation.isFullyCorrect)
        : printableItems,
    [printWrongOnly, printableItems],
  );

  const handlePrintResult = async () => {
    if (!attempt || preparingPrint || effectivePrintItems.length === 0) return;
    const coursePart = sanitizeFileTitle(effectiveCourse.name || 'Tong hop') || 'Tong hop';
    const titlePart = sanitizeFileTitle(effectiveTitle) || 'Ket qua';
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

  if (!attempt) return null;

  return (
    <div
      className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-2 sm:p-4 print:hidden"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Xem lại bài: ${effectiveTitle}`}
        className="hnue-liquid-modal flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="border-b border-slate-200 bg-white px-4 py-3.5 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {effectiveCourse.name && (
                  <span className="rounded bg-indigo-50 px-2 py-0.5 font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                    {effectiveCourse.name}
                  </span>
                )}
                <span className="rounded bg-slate-100 px-2 py-0.5 font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  {attempt.mode === 'exam'
                    ? 'Thi thử'
                    : attempt.mode === 'study'
                      ? 'Ôn tập'
                      : 'Ôn câu sai'}
                </span>
                <span className="text-slate-400">
                  {new Date(attempt.completed_at).toLocaleString('vi-VN')}
                </span>
              </div>
              <h3 className="truncate text-base font-extrabold text-slate-900 dark:text-white">
                {effectiveTitle}
              </h3>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng xem lại bài"
              className="shrink-0 rounded-xl p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-xl bg-indigo-600 px-3 py-1 font-black text-white">
                {Number(attempt.score).toFixed(2)}/10
              </span>
              <span className="rounded-xl bg-slate-100 px-2.5 py-1 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                Đúng {attempt.correct_count}/{attempt.total_questions} câu
              </span>
              <span className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <Clock className="h-3.5 w-3.5" /> {formatReviewDuration(attempt.duration_seconds)}
              </span>
            </div>

            {!loading && !error && reviewItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    filter === 'all'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  Tất cả ({reviewItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter((f) => (f === 'wrong' ? 'all' : 'wrong'))}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    filter === 'wrong'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'border border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300'
                  }`}
                >
                  Chỉ xem câu sai / chưa đúng ({wrongCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter('correct')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    filter === 'correct'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'border border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                  }`}
                >
                  Câu đúng ({correctCount})
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          {loading ? (
            <div className="flex min-h-[260px] flex-col items-center justify-center gap-2.5 text-xs font-semibold text-slate-500">
              <Loader2 className="h-7 w-7 animate-spin text-indigo-500" />
              Đang tải chi tiết bài làm và giải thích...
            </div>
          ) : error ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-sm font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
              <AlertTriangle className="h-7 w-7" />
              <p>{error}</p>
            </div>
          ) : reviewItems.length === 0 ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              <FileSearch className="h-7 w-7 text-slate-400" />
              <p>Không tìm thấy câu hỏi cho bộ đề của lượt làm bài này.</p>
            </div>
          ) : (
            <>
              {thptBreakdown && answerMap.size > 0 && (
                <div className="rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/80 to-sky-50/60 p-3.5 dark:border-indigo-800/60 dark:from-indigo-950/45 dark:to-sky-950/30">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold text-indigo-900 dark:text-indigo-200">
                    <span>🎒 Phân tích điểm theo cấu trúc Bộ GD&amp;ĐT 2025</span>
                    <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-black text-white">
                      Tổng quy đổi: {Number(attempt.score).toFixed(2)}/10
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {thptBreakdown.p1Total > 0 && (
                      <div className="rounded-xl border border-white/80 bg-white/85 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/80">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                          Phần I • Trắc nghiệm
                        </div>
                        <div className="mt-0.5 text-sm font-black text-slate-900 dark:text-white">
                          {thptBreakdown.p1EarnedPts.toFixed(2)} /{' '}
                          <span className="text-xs font-bold text-slate-400">
                            {thptBreakdown.p1MaxPts.toFixed(2)}đ
                          </span>
                        </div>
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Đúng {thptBreakdown.p1Correct}/{thptBreakdown.p1Total} câu
                        </div>
                      </div>
                    )}
                    {thptBreakdown.p2Total > 0 && (
                      <div className="rounded-xl border border-white/80 bg-white/85 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/80">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                          Phần II • Đúng/Sai
                        </div>
                        <div className="mt-0.5 text-sm font-black text-slate-900 dark:text-white">
                          {thptBreakdown.p2EarnedPts.toFixed(2)} /{' '}
                          <span className="text-xs font-bold text-slate-400">
                            {thptBreakdown.p2MaxPts.toFixed(2)}đ
                          </span>
                        </div>
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {thptBreakdown.p2Correct}/{thptBreakdown.p2Total} câu ({thptBreakdown.p2SubMatched}/{thptBreakdown.p2SubTotal} ý)
                        </div>
                      </div>
                    )}
                    {thptBreakdown.p3Total > 0 && (
                      <div className="rounded-xl border border-white/80 bg-white/85 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/80">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                          Phần III • Trả lời ngắn
                        </div>
                        <div className="mt-0.5 text-sm font-black text-slate-900 dark:text-white">
                          {thptBreakdown.p3EarnedPts.toFixed(2)} /{' '}
                          <span className="text-xs font-bold text-slate-400">
                            {thptBreakdown.p3MaxPts.toFixed(2)}đ
                          </span>
                        </div>
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Đúng {thptBreakdown.p3Correct}/{thptBreakdown.p3Total} câu
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {answerMap.size === 0 && (
                <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Lượt làm bài này chưa lưu chi tiết phương án bạn đã chọn từng câu. Hệ thống vẫn hiển thị đầy đủ đáp án đúng và giải thích của bộ đề để bạn ôn lại.
                  </span>
                </div>
              )}

              {filteredItems.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                  {filter === 'wrong'
                    ? 'Tuyệt vời! Bạn không làm sai câu nào trong danh sách hiển thị.'
                    : 'Không có câu hỏi nào trả lời đúng hoàn toàn trong lượt này.'}
                </div>
              ) : (
                filteredItems.map((item, visibleIdx) => {
                  const {
                    question,
                    questionNumber,
                    selectedIndex,
                    selectedIndices,
                    tfSelected,
                    shortAnswerText,
                    matchAnswers,
                    evaluation,
                  } = item;
                  const isTf = evaluation.questionType === 'true_false';
                  const isShort = evaluation.questionType === 'short_answer';
                  const isMulti = evaluation.questionType === 'multi_select';
                  const isDropdown = evaluation.questionType === 'dropdown_match';
                  const isWriting = evaluation.questionType === 'writing';
                  const storedWritingGrade = isWriting
                    ? extractStoredWritingGrade(matchAnswers)
                    : null;
                  const isCorrect = evaluation.isFullyCorrect;
                  const tfPicked = normalizeTrueFalseSelection(tfSelected, question.options.length);
                  const tfExpected = getNormalizedTrueFalseAnswers(question);
                  const shortAccepted = getNormalizedShortAnswers(question);
                  const trimmedShortUser = shortAnswerText?.trim() || '';
                  const multiPicked = selectedIndices ?? [];
                  const multiExpected = getNormalizedCorrectIndices(question);
                  const dropdownItems = getNormalizedMatchItems(question);
                  const dropdownPicked = matchAnswers ?? {};

                  const trimmedPassage = isWriting ? '' : question.passage?.trim() || '';
                  const prevPassage =
                    visibleIdx > 0
                      ? filteredItems[visibleIdx - 1].question.passage?.trim() || ''
                      : '';
                  const showPassage = Boolean(trimmedPassage) && trimmedPassage !== prevPassage;

                  return (
                    <React.Fragment key={question.id}>
                      {showPassage && (
                        <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/50 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/20">
                          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
                            <BookOpen className="h-4 w-4" />
                            Đoạn văn / Dữ kiện tham khảo
                          </div>
                          <div className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                            <MathChemRenderer content={trimmedPassage} />
                          </div>
                        </div>
                      )}

                      <div
                        className={`rounded-2xl border bg-white p-4 sm:p-5 dark:bg-slate-900 ${
                          isCorrect
                            ? 'border-emerald-200 dark:border-emerald-900/60'
                            : isTf && evaluation.matchedSubCount > 0
                              ? 'border-amber-200 dark:border-amber-900/60'
                              : 'border-rose-200 dark:border-rose-900/60'
                        }`}
                      >
                        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-100">
                              {isCorrect ? (
                                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                              ) : (
                                <XCircle className="h-4 w-4 text-rose-500" />
                              )}
                              Câu {questionNumber}
                            </span>
                            {isTf && (
                              <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                                Đúng/Sai ({evaluation.totalSubCount} ý)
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
                            <QuizDifficultyBadge difficulty={question.difficulty} compact />
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleToggleQuestionBookmark(question.id)}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition ${
                                bookmarkedQuestionIds.has(question.id)
                                  ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                                  : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800'
                              }`}
                              title={
                                bookmarkedQuestionIds.has(question.id)
                                  ? 'Bỏ lưu câu hỏi học thuộc'
                                  : 'Lưu câu hỏi để học thuộc'
                              }
                            >
                              <Bookmark
                                className={`h-3 w-3 ${
                                  bookmarkedQuestionIds.has(question.id) ? 'fill-current' : ''
                                }`}
                              />
                              {bookmarkedQuestionIds.has(question.id) ? 'Đã lưu' : 'Lưu câu'}
                            </button>
                            <span
                              className={`rounded-lg px-2.5 py-0.5 text-[11px] font-bold ${
                                isCorrect
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : isTf && evaluation.matchedSubCount > 0
                                    ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                    : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                              }`}
                            >
                              {isWriting
                                ? storedWritingGrade
                                  ? `${storedWritingGrade.totalScore.toFixed(2)}/5.00đ • PET ${storedWritingGrade.petScaleScore}/20`
                                  : 'Chưa chấm AI'
                                : isTf
                                  ? `Đúng ${evaluation.matchedSubCount}/${evaluation.totalSubCount} ý • ${formatPoints(evaluation.earnedWeight)}/${formatPoints(evaluation.maxWeight)} trọng số (${Math.round(evaluation.earnedRatio * 100)}%)`
                                  : isCorrect
                                    ? 'Chính xác • 1/1'
                                    : isShort
                                      ? trimmedShortUser
                                        ? 'Chưa đúng • 0/1'
                                        : 'Bỏ trống • 0/1'
                                      : selectedIndex === null
                                        ? 'Bỏ trống • 0/1'
                                        : 'Chưa đúng • 0/1'}
                            </span>
                          </div>
                        </div>

                        <div className="mb-3 text-sm font-semibold leading-relaxed text-slate-900 dark:text-white">
                          <MathChemRenderer content={question.content} />
                        </div>

                        {isWriting ? (
                          <WritingGradeResultCard
                            question={question}
                            rawResponse={shortAnswerText}
                            grade={storedWritingGrade}
                          />
                        ) : isDropdown ? (
                          <div className="space-y-2">
                            {dropdownItems.map((mItem, mIdx) => {
                              const userChoice = (dropdownPicked[String(mIdx)] ?? '').trim();
                              const itemRight = userChoice === mItem.answer;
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
                                    <MathChemRenderer content={mItem.label} inline />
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
                                        Đáp án: <MathChemRenderer content={mItem.answer} inline />
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : isMulti ? (
                          <div className="grid gap-2 sm:grid-cols-2">
                            {question.options.map((opt, optIdx) => {
                              const isRightOpt = multiExpected.includes(optIdx);
                              const isPicked = multiPicked.includes(optIdx);
                              let cardCls =
                                'border-slate-200 bg-slate-50/60 text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300';
                              if (isRightOpt && isPicked) {
                                cardCls =
                                  'border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100';
                              } else if (isRightOpt && !isPicked) {
                                cardCls =
                                  'border-emerald-400 border-dashed bg-emerald-50/40 text-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-200';
                              } else if (isPicked) {
                                cardCls =
                                  'border-rose-500 bg-rose-50 text-rose-950 dark:bg-rose-950/40 dark:text-rose-100';
                              }
                              return (
                                <div
                                  key={optIdx}
                                  className={`flex items-start gap-2 rounded-xl border p-3.5 text-sm leading-relaxed ${cardCls}`}
                                >
                                  <span className="mt-0.5 font-mono text-xs font-extrabold">
                                    {isPicked ? '☑' : '☐'}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <strong className="mr-1.5">
                                      {String.fromCharCode(65 + optIdx)}.
                                    </strong>
                                    <MathChemRenderer content={opt} inline />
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
                                {trimmedShortUser || 'Bỏ trống'}
                              </div>
                            </div>
                            <div className="rounded-xl border border-emerald-400 bg-emerald-50/80 p-3.5 text-sm text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/35 dark:text-emerald-100">
                              <div className="text-[11px] font-bold uppercase tracking-wide opacity-75">
                                Đáp án chuẩn
                              </div>
                              <div className="mt-1 font-mono text-base font-extrabold tabular-nums">
                                {formatShortAnswerKey(question, shortAccepted.length > 1)}
                              </div>
                            </div>
                          </div>
                        ) : isTf ? (
                          <div className="space-y-2">
                            {question.options.map((opt, subIdx) => {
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
                                  <div className="min-w-0 flex-1 leading-relaxed text-slate-800 dark:text-slate-100">
                                    <strong className="mr-1.5">
                                      {getTrueFalseSubLabel(subIdx)})
                                    </strong>
                                    <MathChemRenderer content={opt} inline />
                                  </div>
                                  <div className="flex shrink-0 flex-wrap items-center gap-1.5 text-xs font-bold">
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
                          const optionsHaveVisual = hasVisualInQuestionOptions(question);
                          const useThreeColGrid =
                            (optionsHaveVisual && question.options.length === 3) ||
                            (shouldLockOptionShuffle(question) && question.options.length === 3);
                          return (
                          <div className={`grid grid-cols-1 gap-2 ${useThreeColGrid ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                            {question.options.map((opt, optIdx) => {
                              const optImgUrl = getOptionImageUrl(question, optIdx);
                              const isRightOpt = optIdx === question.correct_index;
                              const isPicked = selectedIndex !== null && optIdx === selectedIndex;

                              let cardCls =
                                'border-slate-200 bg-slate-50/60 text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300';
                              if (isRightOpt) {
                                cardCls =
                                  'border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100';
                              } else if (isPicked) {
                                cardCls =
                                  'border-rose-500 bg-rose-50 text-rose-950 dark:bg-rose-950/40 dark:text-rose-100';
                              }

                              return (
                                <div
                                  key={optIdx}
                                  className={`flex flex-col justify-between gap-1.5 rounded-xl border p-3.5 text-sm leading-relaxed ${cardCls}`}
                                >
                                  {optionsHaveVisual ? (
                                    <>
                                      <div>
                                        <strong>{String.fromCharCode(65 + optIdx)}.</strong>
                                      </div>
                                      <div className="flex w-full flex-1 items-center justify-center">
                                        <OptionVisualContent
                                          content={opt}
                                          imageUrl={optImgUrl}
                                          alt={`Lựa chọn ${String.fromCharCode(65 + optIdx)}`}
                                        />
                                      </div>
                                    </>
                                  ) : (
                                    <div className="min-w-0">
                                      <strong className="mr-1.5">
                                        {String.fromCharCode(65 + optIdx)}.
                                      </strong>
                                      <MathChemRenderer content={opt} inline />
                                    </div>
                                  )}
                                  {(isPicked || isRightOpt) && (
                                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                                      {isPicked && (
                                        <span
                                          className={`rounded-md px-1.5 py-0.5 ${
                                            isRightOpt
                                              ? 'bg-emerald-600 text-white'
                                              : 'bg-rose-600 text-white'
                                          }`}
                                        >
                                          Bạn chọn
                                        </span>
                                      )}
                                      {isRightOpt && !isPicked && (
                                        <span className="rounded-md bg-emerald-600 px-1.5 py-0.5 text-white">
                                          Đáp án đúng
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                          );
                        })()}

                        {!isWriting && question.explanation?.trim() && (
                          <div className="mt-3 rounded-xl bg-indigo-50/60 p-3.5 text-sm leading-relaxed text-slate-700 dark:bg-indigo-950/30 dark:text-slate-300">
                            <strong className="text-indigo-700 dark:text-indigo-300">
                              Giải thích:{' '}
                            </strong>
                            <MathChemRenderer content={question.explanation} />
                          </div>
                        )}
                      </div>
                    </React.Fragment>
                  );
                })
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {isEducationPsych
              ? 'Môn TLGD HNUE áp dụng chấm tuyến tính đều theo từng ý Đúng/Sai.'
              : 'Nhấn Esc hoặc bấm ra ngoài để quay lại Dashboard.'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {!loading && !error && printableItems.length > 0 && (
              <>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 select-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={printIncludeExplanations}
                    onChange={(e) => setPrintIncludeExplanations(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Kèm giải thích chi tiết
                </label>
                <label
                  className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold select-none dark:border-slate-700 dark:bg-slate-800/80 ${
                    wrongCount === 0
                      ? 'cursor-not-allowed text-slate-400 opacity-60 dark:text-slate-500'
                      : 'cursor-pointer text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={printWrongOnly && wrongCount > 0}
                    disabled={wrongCount === 0}
                    onChange={(e) => setPrintWrongOnly(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500 disabled:opacity-50"
                  />
                  Chỉ in các câu làm sai ({wrongCount})
                </label>
                <button
                  type="button"
                  onClick={() => void handlePrintResult()}
                  disabled={preparingPrint || effectivePrintItems.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                >
                  <Printer className="h-3.5 w-3.5" />
                  {preparingPrint ? 'Đang tải font in...' : 'In kết quả / Lưu PDF'}
                </button>
              </>
            )}
            <Link
              to={`/quiz/${attempt.quiz_id}`}
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-indigo-700"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Làm lại đề này
            </Link>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>

      <PrintableResultSheet
        visible={preparingPrint}
        quizTitle={effectiveTitle}
        courseLabel={
          effectiveCourse.name
            ? effectiveCourse.code
              ? `${effectiveCourse.code} — ${effectiveCourse.name}`
              : effectiveCourse.name
            : undefined
        }
        participantName={profile?.full_name || user?.email || (isGuestMode ? 'Khách' : undefined)}
        modeLabel={
          attempt.mode === 'exam'
            ? 'Thi thử'
            : attempt.mode === 'study'
              ? 'Ôn tập'
              : 'Ôn câu sai'
        }
        submittedAtLabel={new Date(attempt.completed_at).toLocaleString('vi-VN')}
        durationLabel={formatReviewDuration(attempt.duration_seconds)}
        scoreOutOf10={Number(attempt.score)}
        correctCount={attempt.correct_count}
        totalQuestions={attempt.total_questions || reviewItems.length}
        includeExplanations={printIncludeExplanations}
        printFilterNote={
          printWrongOnly && wrongCount > 0
            ? `Chỉ in ${effectivePrintItems.length} câu làm sai`
            : undefined
        }
        isCambridgeExam={isEnglish}
        isEnglishPrint={isEnglish}
        items={effectivePrintItems}
      />
    </div>
  );
};
