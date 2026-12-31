import React, { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  EyeOff,
  Flag,
  Headphones,
  PauseCircle,
  X,
} from 'lucide-react';
import { hasAudioBlockInPassage } from '../../lib/listeningAudio';
import {
  buildEnglishExamPartLayout,
  buildMergedShortAnswerGroup,
  extractSharedEightSentenceBank,
} from '../../lib/petParts';
import { parseQuizDescription } from '../../lib/quizReferenceNote';
import {
  evaluateQuestionResult,
  formatPoints,
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedTrueFalseAnswers,
  isDropdownMatchQuestion,
  isMultiSelectQuestion,
  isShortAnswerQuestion,
  isTrueFalseQuestion,
  normalizeTrueFalseSelection,
  type computePartScalePoints,
  type summarizeSessionResults,
} from '../../lib/scoring';
import type { Quiz, QuizMode, TrueFalseSelectionTuple } from '../../types/database';
import {
  HighlightableContent,
  type HighlightColor,
  type TextHighlight,
} from '../HighlightableContent';
import { ListeningPlaybackProvider } from './ListeningAudioPlayer';
import {
  detectPetPart1CardVariant,
  PetMergedGapFillPanel,
  PetPart1CardFrame,
  PetPart4SentenceBank,
} from './PetPassageShell';
import { QuizQuestionCard } from './QuizQuestionCard';
import { QuizReferenceNoteBanner } from './QuizReferenceNoteBanner';
import { QuizSidebarNav } from './QuizSidebarNav';
import { isEditableTarget } from './quizSubmitHelpers';
import {
  formatDuration,
  formatPassageScope,
  getPassageRangeAtIndex,
  type PreparedQuestion,
} from './quizUtils';

export interface QuizTakingViewProps {
  quiz: Quiz;
  mode: QuizMode;
  canReport: boolean;
  isCambridgeExam: boolean;
  isEducationPsychQuiz: boolean;
  isMatrixTheoryQuiz: boolean;
  isThptMathQuiz: boolean;
  activeShortAnswerWeight: number;
  sessionQuestions: PreparedQuestion[];
  currentIndex: number;
  onChangeIndex: React.Dispatch<React.SetStateAction<number>>;
  answers: Record<string, number>;
  tfAnswers: Record<string, TrueFalseSelectionTuple>;
  checkedTfMap: Record<string, boolean>;
  shortAnswers: Record<string, string>;
  checkedShortMap: Record<string, boolean>;
  multiSelectAnswers: Record<string, number[]>;
  checkedMultiMap: Record<string, boolean>;
  dropdownMatchAnswers: Record<string, Record<string, string>>;
  checkedDropdownMap: Record<string, boolean>;
  flagged: Record<string, boolean>;
  onToggleFlag: (questionId: string) => void;
  secondsLeft: number;
  elapsedSeconds: number;
  tabSwitchCount: number;
  tabWarning: string | null;
  onDismissTabWarning: () => void;
  scoreSummary: ReturnType<typeof summarizeSessionResults>;
  sessionPartPoints: ReturnType<typeof computePartScalePoints>;
  bookmarkedQuestionIds: Set<string>;
  onToggleBookmarkQuestion: (questionId: string) => void;
  reportingId: string | null;
  reportReason: string;
  reportSent: Record<string, boolean>;
  onToggleReport: (questionId: string) => void;
  onChangeReportReason: (val: string) => void;
  onSubmitReport: (questionId: string) => void;
  highlightsByKey: Record<string, TextHighlight[]>;
  highlightColor: HighlightColor;
  onChangeHighlightColor: (color: HighlightColor) => void;
  onClearQuestionHighlights: (questionId: string) => void;
  onAddHighlight: (targetKey: string, hl: TextHighlight) => void;
  onRequestRemoveHighlight: (targetKey: string, hlId: string) => void;
  eliminatedByQuestion: Record<string, number[]>;
  onToggleEliminateOption: (questionId: string, origIdx: number) => void;
  scratchpadText: string;
  onChangeScratchpad: (val: string) => void;
  isScratchpadOpen: boolean;
  onToggleScratchpad: () => void;
  onSelectOption: (questionId: string, origIdx: number) => void;
  onSelectTrueFalseSub: (questionId: string, subIdx: number, val: boolean) => void;
  onCheckTrueFalseQuestion: (questionId: string) => void;
  onChangeShortAnswer: (questionId: string, val: string) => void;
  onCheckShortAnswerQuestion: (questionId: string) => void;
  onToggleMultiSelectOption: (questionId: string, origIdx: number) => void;
  onCheckMultiSelectQuestion: (questionId: string) => void;
  onSelectDropdownMatchItem: (questionId: string, itemIdx: number, val: string) => void;
  onCheckDropdownMatchQuestion: (questionId: string) => void;
  onPauseAndExit: () => void;
  showSubmitConfirm: boolean;
  onChangeShowSubmitConfirm: (open: boolean) => void;
  submitting: boolean;
  onSubmitQuiz: () => void;
  leaveBlockerState: string;
  onResetLeaveBlocker: () => void;
  onConfirmLeaveRoute: () => void;
}

export const QuizTakingView: React.FC<QuizTakingViewProps> = ({
  quiz,
  mode,
  canReport,
  isCambridgeExam,
  isEducationPsychQuiz,
  isMatrixTheoryQuiz,
  isThptMathQuiz,
  activeShortAnswerWeight,
  sessionQuestions,
  currentIndex,
  onChangeIndex,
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
  onToggleFlag,
  secondsLeft,
  elapsedSeconds,
  tabSwitchCount,
  tabWarning,
  onDismissTabWarning,
  scoreSummary,
  sessionPartPoints,
  bookmarkedQuestionIds,
  onToggleBookmarkQuestion,
  reportingId,
  reportReason,
  reportSent,
  onToggleReport,
  onChangeReportReason,
  onSubmitReport,
  highlightsByKey,
  highlightColor,
  onChangeHighlightColor,
  onClearQuestionHighlights,
  onAddHighlight,
  onRequestRemoveHighlight,
  eliminatedByQuestion,
  onToggleEliminateOption,
  scratchpadText,
  onChangeScratchpad,
  isScratchpadOpen,
  onToggleScratchpad,
  onSelectOption,
  onSelectTrueFalseSub,
  onCheckTrueFalseQuestion,
  onChangeShortAnswer,
  onCheckShortAnswerQuestion,
  onToggleMultiSelectOption,
  onCheckMultiSelectQuestion,
  onSelectDropdownMatchItem,
  onCheckDropdownMatchQuestion,
  onPauseAndExit,
  showSubmitConfirm,
  onChangeShowSubmitConfirm,
  submitting,
  onSubmitQuiz,
  leaveBlockerState,
  onResetLeaveBlocker,
  onConfirmLeaveRoute,
}) => {
  const [refNoteExpanded, setRefNoteExpanded] = useState(true);
  const { referenceNote } = parseQuizDescription(quiz.description);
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
    onChangeShowSubmitConfirm(false);
    if (firstUnansweredIdx >= 0) {
      onChangeIndex(firstUnansweredIdx);
    } else if (firstFlaggedIdx >= 0) {
      onChangeIndex(firstFlaggedIdx);
    }
  };

  const activePassage = activeQ.passage?.trim() || '';
  const activePassageHasAudio = hasAudioBlockInPassage(activePassage);
  const activePassageRange = activePassage
    ? getPassageRangeAtIndex(sessionQuestions, currentIndex, activePassage)
    : null;
  const activeBlockQuestions = activePassageRange
    ? sessionQuestions.slice(activePassageRange.startNum - 1, activePassageRange.endNum)
    : [];
  const activePart4Bank =
    activeBlockQuestions.length >= 2
      ? extractSharedEightSentenceBank(activeBlockQuestions)
      : null;
  const activePart4UsedIndices = React.useMemo(() => {
    const used = new Set<number>();
    if (!activePart4Bank || !activePassageRange) return used;
    const blockQs = sessionQuestions.slice(
      activePassageRange.startNum - 1,
      activePassageRange.endNum,
    );
    for (const qItem of blockQs) {
      if (qItem.id === activeQ.id) continue;
      const picked = answers[qItem.id];
      if (typeof picked === 'number' && picked >= 0) {
        used.add(picked);
      }
    }
    return used;
  }, [activePart4Bank, activePassageRange, sessionQuestions, activeQ.id, answers]);

  const activeMergedShortBlock = React.useMemo(() => {
    if (!activePassageRange) return null;
    const startIdx = activePassageRange.startNum - 1;
    const endIdx = activePassageRange.endNum - 1;
    const blockQs = sessionQuestions.slice(startIdx, endIdx + 1);
    if (!blockQs.every((item) => isShortAnswerQuestion(item))) return null;
    return buildMergedShortAnswerGroup(sessionQuestions, startIdx, endIdx);
  }, [activePassageRange, sessionQuestions]);

  const englishLayout = React.useMemo(
    () => (isCambridgeExam ? buildEnglishExamPartLayout(sessionQuestions) : null),
    [isCambridgeExam, sessionQuestions],
  );
  const activeEnglishMeta = englishLayout?.byIndex[currentIndex] ?? null;

  const activePetPart1Variant = activePassageRange
    ? detectPetPart1CardVariant(activePassage, {
        isEnglish: isCambridgeExam,
        isSingleQuestion: activePassageRange.startNum === activePassageRange.endNum,
      })
    : null;

  const questionCard = (
    <QuizQuestionCard
      activeQ={activeQ}
      currentIndex={currentIndex}
      totalQuestions={sessionQuestions.length}
      mode={mode}
      isCambridgeExam={isCambridgeExam}
      englishPartBadge={
        activeEnglishMeta
          ? `${activeEnglishMeta.partLabel} (${formatPoints(activeEnglishMeta.points)} điểm)`
          : null
      }
      compactBankLetters={Boolean(activePart4Bank)}
      isMergedShortGap={Boolean(activeMergedShortBlock)}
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
      onToggleFlag={onToggleFlag}
      isBookmarked={bookmarkedQuestionIds.has(activeQ.id)}
      onToggleBookmark={onToggleBookmarkQuestion}
      canReport={canReport}
      reportingId={reportingId}
      reportReason={reportReason}
      isReportSent={Boolean(reportSent[activeQ.id])}
      onToggleReport={onToggleReport}
      onChangeReportReason={onChangeReportReason}
      onSubmitReport={onSubmitReport}
      highlights={highlightsByKey[`question:${activeQ.id}`] ?? []}
      activeHighlightColor={highlightColor}
      onChangeHighlightColor={onChangeHighlightColor}
      onClearQuestionHighlights={onClearQuestionHighlights}
      onAddHighlight={onAddHighlight}
      onRequestRemoveHighlight={onRequestRemoveHighlight}
      eliminatedOrigIndices={eliminatedByQuestion[activeQ.id] ?? []}
      onToggleEliminateOption={onToggleEliminateOption}
      scratchpadText={scratchpadText}
      onChangeScratchpad={onChangeScratchpad}
      isScratchpadOpen={isScratchpadOpen}
      onToggleScratchpad={onToggleScratchpad}
      onSelectOption={onSelectOption}
      onSelectTrueFalseSub={onSelectTrueFalseSub}
      onCheckTrueFalseQuestion={onCheckTrueFalseQuestion}
      onChangeShortAnswer={onChangeShortAnswer}
      onCheckShortAnswerQuestion={onCheckShortAnswerQuestion}
      onToggleMultiSelectOption={onToggleMultiSelectOption}
      onCheckMultiSelectQuestion={onCheckMultiSelectQuestion}
      onSelectDropdownMatchItem={onSelectDropdownMatchItem}
      onCheckDropdownMatchQuestion={onCheckDropdownMatchQuestion}
      onPrev={() => onChangeIndex((i) => Math.max(0, i - 1))}
      onNext={() => onChangeIndex((i) => Math.min(sessionQuestions.length - 1, i + 1))}
      onRequestSubmit={() => onChangeShowSubmitConfirm(true)}
    />
  );

  const paletteCard = (
    <QuizSidebarNav
      sessionQuestions={sessionQuestions}
      currentIndex={currentIndex}
      onSelectIndex={onChangeIndex}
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

  const pct =
    sessionQuestions.length > 0
      ? Math.min(100, Math.max(0, (answeredCount / sessionQuestions.length) * 100))
      : 0;
  const isComplete = sessionQuestions.length > 0 && answeredCount >= sessionQuestions.length;

  return (
    <ListeningPlaybackProvider mode={mode} isSubmitted={false} quizId={quiz.id}>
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
              {mode === 'exam'
                ? 'Chế độ Thi thử'
                : mode === 'study'
                  ? 'Chế độ Ôn tập'
                  : 'Ôn lại câu sai'}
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
                onClick={onPauseAndExit}
                title="Lưu nháp tiến độ hiện tại và quay lại sảnh bộ đề"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 sm:gap-1.5 sm:px-3.5 sm:py-2 sm:text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <PauseCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="sm:hidden">Thoát</span>
                <span className="hidden sm:inline">Tạm thoát</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeShowSubmitConfirm(true)}
                className="hnue-spring-btn hnue-cta-gloss rounded-xl bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 sm:px-3.5 sm:py-2 sm:text-xs"
              >
                <span className="sm:hidden">Nộp bài</span>
                <span className="hidden sm:inline">Nộp bài &amp; Chấm điểm</span>
              </button>
            </div>
          </div>
        </div>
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
      </div>

      {tabWarning && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{tabWarning}</span>
          </div>
          <button
            type="button"
            onClick={onDismissTabWarning}
            className="rounded-lg p-1 hover:bg-amber-200/60 dark:hover:bg-amber-900/50"
            title="Đóng thông báo"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="grid scroll-mt-24 items-start gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-8">
          {activeEnglishMeta && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-teal-200/80 bg-teal-50/75 px-4 py-2.5 text-xs dark:border-teal-900/60 dark:bg-teal-950/35">
              <div className="min-w-0">
                <span className="font-extrabold tracking-wide text-teal-900 uppercase dark:text-teal-200">
                  {activeEnglishMeta.partHeaderTitle}
                </span>
                <span className="ml-2 text-teal-800/85 dark:text-teal-300/85">
                  — {activeEnglishMeta.description}
                </span>
              </div>
              <span className="shrink-0 rounded-lg bg-white/85 px-2.5 py-0.5 font-bold text-teal-800 dark:bg-slate-900/80 dark:text-teal-200">
                {formatPoints(activeEnglishMeta.points)} điểm
              </span>
            </div>
          )}
          {referenceNote && (
            <QuizReferenceNoteBanner
              referenceNote={referenceNote}
              expanded={refNoteExpanded}
              onToggle={() => setRefNoteExpanded((v) => !v)}
            />
          )}
          {activePassage && (
            <div className="rounded-3xl border border-indigo-200/80 bg-white p-5 shadow-xs sm:p-6 dark:border-indigo-900/60 dark:bg-slate-900">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                <span className="cambridge-label inline-flex items-center gap-2 text-xs font-extrabold tracking-wide text-indigo-700 uppercase dark:text-indigo-300">
                  {activePassageHasAudio ? (
                    <Headphones className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                  ) : (
                    <BookOpen className="h-4 w-4" />
                  )}
                  {activePassageHasAudio
                    ? 'Bài nghe Listening'
                    : activePetPart1Variant
                      ? 'Văn bản ngắn (PET Part 1)'
                      : activeMergedShortBlock?.kind === 'passage_gaps'
                        ? 'Đoạn văn điền từ (Open Cloze)'
                        : 'Đoạn văn đọc hiểu'}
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
              {activeMergedShortBlock ? (
                <div
                  key={`merged-gap-${activeMergedShortBlock.startIdx}-${activeMergedShortBlock.endIdx}`}
                  className="space-y-4"
                >
                  {activePassageHasAudio && (
                    <HighlightableContent
                      targetKey={`passage:${activePassage}`}
                      content={activePassage}
                      highlights={highlightsByKey[`passage:${activePassage}`] ?? []}
                      activeColor={highlightColor}
                      onAddHighlight={(hl) => onAddHighlight(`passage:${activePassage}`, hl)}
                      onRequestRemove={(hlId) =>
                        onRequestRemoveHighlight(`passage:${activePassage}`, hlId)
                      }
                      clearSelectionAfterHighlight={true}
                      cambridgeGaps={isCambridgeExam}
                    />
                  )}
                  <PetMergedGapFillPanel
                    block={activeMergedShortBlock}
                    currentIndex={currentIndex}
                    mode={mode}
                    isCambridgeExam={isCambridgeExam}
                    shortAnswers={shortAnswers}
                    checkedShortMap={checkedShortMap}
                    onFocusQuestionIndex={(qIdx) => onChangeIndex(qIdx)}
                    onChangeShortAnswer={onChangeShortAnswer}
                    onCheckShortAnswerQuestion={onCheckShortAnswerQuestion}
                  />
                </div>
              ) : (
                <div className="cambridge-reading max-h-[54vh] overflow-y-auto pr-1 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                  {(() => {
                    const highlightableNode = (
                      <HighlightableContent
                        targetKey={`passage:${activePassage}`}
                        content={activePassage}
                        highlights={highlightsByKey[`passage:${activePassage}`] ?? []}
                        activeColor={highlightColor}
                        onAddHighlight={(hl) => onAddHighlight(`passage:${activePassage}`, hl)}
                        onRequestRemove={(hlId) =>
                          onRequestRemoveHighlight(`passage:${activePassage}`, hlId)
                        }
                        clearSelectionAfterHighlight={true}
                        cambridgeGaps={isCambridgeExam}
                      />
                    );
                    return activePetPart1Variant ? (
                      <PetPart1CardFrame variant={activePetPart1Variant}>
                        {highlightableNode}
                      </PetPart1CardFrame>
                    ) : (
                      highlightableNode
                    );
                  })()}
                  {activePart4Bank && (
                    <PetPart4SentenceBank
                      bank={activePart4Bank}
                      usedOptionIndices={activePart4UsedIndices}
                      activeSelectedIndex={selectedOrig}
                    />
                  )}
                </div>
              )}
            </div>
          )}
          {questionCard}
        </div>
        <aside className="min-w-0 lg:sticky lg:top-24 lg:col-span-4">{paletteCard}</aside>
      </div>

      {leaveBlockerState === 'blocked' && (
        <div
          className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={onResetLeaveBlocker}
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
                onClick={onResetLeaveBlocker}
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
                  Đã trả lời:{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {answeredCount}/{sessionQuestions.length}
                  </strong>{' '}
                  câu
                </span>
                {mode === 'exam' && (
                  <span>
                    Thời gian còn:{' '}
                    <strong className="font-mono text-indigo-600 dark:text-indigo-400">
                      {formatDuration(secondsLeft)}
                    </strong>
                  </span>
                )}
              </div>
              <p className="mt-2 leading-relaxed">
                Bạn có thể quay lại sảnh đề hoặc khôi phục bản nháp này bất kỳ lúc nào. Bạn chắc
                chắn muốn rời trang làm bài?
              </p>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={onConfirmLeaveRoute}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-900/50"
              >
                <PauseCircle className="h-3.5 w-3.5" />
                Lưu nháp & Rời trang
              </button>
              <button
                type="button"
                onClick={onResetLeaveBlocker}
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
          onClick={() => onChangeShowSubmitConfirm(false)}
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
                onClick={() => onChangeShowSubmitConfirm(false)}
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
                  {mode === 'exam'
                    ? `Còn ${formatDuration(secondsLeft)}`
                    : formatDuration(elapsedSeconds)}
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
                      • Vẫn còn <strong>{unansweredCount}</strong> câu chưa chọn đáp án (bấm vào số
                      câu để điền nhanh):
                    </p>
                    <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto pt-0.5">
                      {sessionQuestions.map((q, idx) =>
                        isQuestionComplete(q) ? null : (
                          <button
                            key={q.id}
                            type="button"
                            onClick={() => {
                              onChangeShowSubmitConfirm(false);
                              onChangeIndex(idx);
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
                  Bạn đã hoàn thành toàn bộ {sessionQuestions.length} câu hỏi và không còn câu gắn
                  cờ.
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
                onClick={onSubmitQuiz}
                className="inline-flex items-center justify-center rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
              >
                Nộp bài luôn
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </ListeningPlaybackProvider>
  );
};
