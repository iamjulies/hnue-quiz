import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Eraser,
  EyeOff,
  FileText,
  Flag,
  Highlighter,
  Layers,
  PauseCircle,
  X,
} from 'lucide-react';
import {
  extractFirstAudioBlockFromPassage,
  hasAudioBlockInPassage,
  removeAudioBlockFromPassage,
} from '../../lib/listeningAudio';
import {
  buildEnglishExamPartLayout,
  buildMergedShortAnswerGroup,
  extractSharedEightSentenceBank,
  getMergedBlockCoveredQuestionIndices,
} from '../../lib/petParts';
import { parseQuizDescription } from '../../lib/quizReferenceNote';
import {
  evaluateQuestionResult,
  formatPoints,
  formatShortAnswerKey,
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedTrueFalseAnswers,
  hasVisualInQuestionOptions,
  isDropdownMatchQuestion,
  isMcqQuestion,
  isMultiSelectQuestion,
  isShortAnswerQuestion,
  isTextShortAnswerQuestion,
  isTrueFalseQuestion,
  isWritingQuestion,
  normalizeTrueFalseSelection,
  sanitizeShortAnswerInput,
  type computePartScalePoints,
  type summarizeSessionResults,
} from '../../lib/scoring';
import { parseWritingResponse } from '../../lib/writingTasks';
import type { Quiz, QuizMode, TrueFalseSelectionTuple } from '../../types/database';
import {
  HIGHLIGHT_COLOR_OPTIONS,
  HighlightableContent,
  type HighlightColor,
  type TextHighlight,
} from '../HighlightableContent';
import { LiquidSegmentedTabs } from '../LiquidSegmentedTabs';
import { MathChemRenderer } from '../MathChemRenderer';
import { ListeningAudioPlayer, ListeningPlaybackProvider } from './ListeningAudioPlayer';
import {
  detectPetPart1CardVariant,
  PetMergedGapFillPanel,
  PetPart1CardFrame,
  PetPart4SentenceBank,
  type PetPart1CardVariant,
} from './PetPassageShell';
import { QuizQuestionCard } from './QuizQuestionCard';
import { QuizReferenceNoteBanner } from './QuizReferenceNoteBanner';
import { QuizSidebarNav } from './QuizSidebarNav';
import { WritingAssistantSidebar } from './WritingAssistantSidebar';
import { WritingTaskTakingCard } from './WritingTaskTakingCard';
import { isEditableTarget } from './quizSubmitHelpers';
import {
  formatDuration,
  formatPassageScope,
  getPassageRangeAtIndex,
  type PreparedQuestion,
} from './quizUtils';

export type QuizTakingViewMode = 'single' | 'all';
export type ReadingFontScale = 'sm' | 'md' | 'lg';

const QUIZ_VIEW_MODE_STORAGE_KEY = 'hnue:quiz-view-mode';
const READING_FONT_SCALE_STORAGE_KEY = 'hnue:reading-font-scale';

function loadSavedQuizViewMode(): QuizTakingViewMode {
  try {
    return localStorage.getItem(QUIZ_VIEW_MODE_STORAGE_KEY) === 'all' ? 'all' : 'single';
  } catch {
    return 'single';
  }
}

function loadSavedReadingFontScale(): ReadingFontScale {
  try {
    const raw = localStorage.getItem(READING_FONT_SCALE_STORAGE_KEY);
    return raw === 'sm' || raw === 'lg' ? raw : 'md';
  } catch {
    return 'md';
  }
}

export interface QuizTakingViewProps {
  quiz: Quiz;
  mode: QuizMode;
  canReport: boolean;
  isCambridgeExam: boolean;
  isEnglishTrack?: boolean;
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
  onClearAllHighlights?: () => void;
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
  isEnglishTrack = false,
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
  onClearAllHighlights,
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
  const [viewMode, setViewMode] = useState<QuizTakingViewMode>(() => loadSavedQuizViewMode());
  const [readingFontScale, setReadingFontScale] = useState<ReadingFontScale>(() =>
    loadSavedReadingFontScale(),
  );
  const isEnglishExamUi = Boolean(isCambridgeExam || isEnglishTrack || quiz.language === 'en');
  const stickyHeaderRef = React.useRef<HTMLDivElement | null>(null);
  const [stickyFloatTopPx, setStickyFloatTopPx] = useState<number>(84);
  const currentIndexRef = React.useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const onChangeIndexRef = React.useRef(onChangeIndex);
  onChangeIndexRef.current = onChangeIndex;
  const suppressScrollSpyUntilRef = React.useRef<number>(0);
  const hasInitialResumeScrollRef = React.useRef<boolean>(false);
  const prevViewModeRef = React.useRef<QuizTakingViewMode>(viewMode);

  const scrollToQuestionInAllMode = React.useCallback(
    (targetIdx: number, behavior: ScrollBehavior = 'smooth') => {
      suppressScrollSpyUntilRef.current = Date.now() + 600;
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const el = document.getElementById(`quiz-q-${targetIdx}`);
          if (el) {
            el.scrollIntoView({ behavior, block: 'center' });
          }
        });
      });
    },
    [],
  );

  useEffect(() => {
    const el = stickyHeaderRef.current;
    if (!el) return;

    const measure = () => {
      const computed = window.getComputedStyle(el);
      const baseTop = parseFloat(computed.top) || 0;
      const height = el.getBoundingClientRect().height || el.offsetHeight || 72;
      setStickyFloatTopPx(Math.ceil(baseTop + height + 10));
    };

    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(QUIZ_VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // ignore storage errors
    }
  }, [viewMode]);

  useEffect(() => {
    try {
      localStorage.setItem(READING_FONT_SCALE_STORAGE_KEY, readingFontScale);
    } catch {
      // ignore storage errors
    }
  }, [readingFontScale]);

  // Auto-scroll once to the saved draft question when resuming/entering 'all' mode with currentIndex > 0
  useEffect(() => {
    const prevMode = prevViewModeRef.current;
    prevViewModeRef.current = viewMode;
    if (viewMode !== 'all' || sessionQuestions.length === 0) return;

    const isInitialMountResume = !hasInitialResumeScrollRef.current;
    const switchedFromSingle = prevMode === 'single';
    if (!isInitialMountResume && !switchedFromSingle) return;

    hasInitialResumeScrollRef.current = true;
    const targetIdx = currentIndexRef.current;
    if (targetIdx <= 0) return;

    suppressScrollSpyUntilRef.current = Date.now() + 600;
    let cancelled = false;
    let innerRaf = 0;
    const outerRaf = window.requestAnimationFrame(() => {
      innerRaf = window.requestAnimationFrame(() => {
        if (cancelled) return;
        const el = document.getElementById(`quiz-q-${targetIdx}`);
        if (el) {
          el.scrollIntoView({
            behavior: isInitialMountResume ? 'auto' : 'smooth',
            block: 'center',
          });
        }
      });
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(outerRaf);
      if (innerRaf) window.cancelAnimationFrame(innerRaf);
    };
  }, [viewMode, sessionQuestions.length]);

  // Scroll-spy: automatically track which question is in the 25%–50% viewport reading zone in 'all' mode
  useEffect(() => {
    if (viewMode !== 'all' || sessionQuestions.length === 0) return;
    if (typeof IntersectionObserver === 'undefined') return;

    const intersectingMap = new Map<number, HTMLElement>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const target = entry.target as HTMLElement;
          const idx = Number(target.dataset.quizQIndex);
          if (!Number.isInteger(idx)) continue;
          if (entry.isIntersecting) {
            intersectingMap.set(idx, target);
          } else {
            intersectingMap.delete(idx);
          }
        }

        if (Date.now() < suppressScrollSpyUntilRef.current) return;
        if (intersectingMap.size === 0) return;

        const candidates = Array.from(intersectingMap.entries())
          .filter(([, el]) => el.isConnected)
          .map(([idx, el]) => ({ idx, el }));
        if (candidates.length === 0) return;

        const leafCandidates = candidates.filter(
          (cand) => !candidates.some((other) => other.idx !== cand.idx && cand.el.contains(other.el)),
        );
        const pool = leafCandidates.length > 0 ? leafCandidates : candidates;

        const vh = window.innerHeight || 800;
        const anchorY = vh * 0.35;
        let bestIdx = pool[0].idx;
        let bestScore = Infinity;

        for (const item of pool) {
          const rect = item.el.getBoundingClientRect();
          const center = rect.top + rect.height / 2;
          const containsAnchor = rect.top <= anchorY && rect.bottom >= anchorY;
          const dist = Math.abs(center - anchorY);
          const score = containsAnchor ? dist * 0.25 : dist + 1000;
          if (score < bestScore) {
            bestScore = score;
            bestIdx = item.idx;
          }
        }

        if (bestIdx !== currentIndexRef.current) {
          onChangeIndexRef.current(bestIdx);
        }
      },
      {
        rootMargin: '-25% 0px -50% 0px',
        threshold: [0, 0.1, 0.25, 0.5],
      },
    );

    const observedEls: HTMLElement[] = [];
    const rafId = window.requestAnimationFrame(() => {
      for (let idx = 0; idx < sessionQuestions.length; idx += 1) {
        const el = document.getElementById(`quiz-q-${idx}`);
        if (el) {
          el.dataset.quizQIndex = String(idx);
          observer.observe(el);
          observedEls.push(el);
        }
      }
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
      intersectingMap.clear();
      for (const el of observedEls) {
        delete el.dataset.quizQIndex;
      }
    };
  }, [viewMode, sessionQuestions]);

  const { referenceNote } = parseQuizDescription(quiz.description);
  const activeQ = sessionQuestions[currentIndex];

  const evaluateAtQuestion = (q: PreparedQuestion) => {
    const qIsTf = isTrueFalseQuestion(q);
    const qIsShort = isShortAnswerQuestion(q);
    const qIsMulti = isMultiSelectQuestion(q);
    const qIsDropdown = isDropdownMatchQuestion(q);
    const qSelectedOrig = answers[q.id];
    const qTfPicked = normalizeTrueFalseSelection(tfAnswers[q.id], q.options.length);
    const qTfExpected = getNormalizedTrueFalseAnswers(q);
    const qShortText = shortAnswers[q.id] ?? '';
    const qMultiPicked = multiSelectAnswers[q.id] ?? [];
    const qMultiExpected = getNormalizedCorrectIndices(q);
    const qDropdownPicked = dropdownMatchAnswers[q.id] ?? {};
    const qDropdownItems = getNormalizedMatchItems(q);
    const qEval = evaluateQuestionResult(
      q,
      {
        selectedIndex: qSelectedOrig ?? null,
        selectedIndices: qMultiPicked,
        tfSelected: qTfPicked,
        shortAnswerText: qShortText,
        matchAnswers: qDropdownPicked,
      },
      {
        isEducationPsych: isEducationPsychQuiz,
        isMatrixTheory: isMatrixTheoryQuiz,
        isThptMath: isThptMathQuiz,
        shortAnswerWeight: activeShortAnswerWeight,
      },
    );
    const qShowInstantFeedback = qIsTf
      ? mode === 'study' && Boolean(checkedTfMap[q.id])
      : qIsShort
        ? mode === 'study' && Boolean(checkedShortMap[q.id])
        : qIsMulti
          ? mode === 'study' && Boolean(checkedMultiMap[q.id])
          : qIsDropdown
            ? mode === 'study' && Boolean(checkedDropdownMap[q.id])
            : mode === 'study' && qSelectedOrig !== undefined;

    return {
      qIsTf,
      qIsShort,
      qIsMulti,
      qIsDropdown,
      qSelectedOrig,
      qTfPicked,
      qTfExpected,
      qShortText,
      qMultiPicked,
      qMultiExpected,
      qDropdownPicked,
      qDropdownItems,
      qEval,
      qShowInstantFeedback,
    };
  };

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
    if (isWritingQuestion(q)) {
      return Boolean(parseWritingResponse(shortAnswers[q.id]).text.trim());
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
    const targetIdx = firstUnansweredIdx >= 0 ? firstUnansweredIdx : firstFlaggedIdx;
    if (targetIdx >= 0) {
      onChangeIndex(targetIdx);
      if (viewMode === 'all') {
        scrollToQuestionInAllMode(targetIdx, 'smooth');
      }
    }
  };

  const activeIsWritingQ = isWritingQuestion(activeQ);
  const activePassage = activeIsWritingQ ? '' : activeQ.passage?.trim() || '';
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
  const englishLayout = React.useMemo(
    () => (isCambridgeExam ? buildEnglishExamPartLayout(sessionQuestions) : null),
    [isCambridgeExam, sessionQuestions],
  );
  const activeEnglishMeta = englishLayout?.byIndex[currentIndex] ?? null;

  const partAudioForActive = englishLayout?.partAudioByIndex[currentIndex] ?? null;
  const activeOwnAudio = React.useMemo(
    () => (activePassageHasAudio ? extractFirstAudioBlockFromPassage(activePassage) : null),
    [activePassageHasAudio, activePassage],
  );
  const activeSingleAudioEntry = partAudioForActive
    ? partAudioForActive
    : activeOwnAudio
      ? {
          trackKey: `own:${activeOwnAudio.url || activePassage}`,
          audio: activeOwnAudio,
          isContinuousPartTrack: false,
        }
      : null;
  const activeSingleDisplayPassage = activeSingleAudioEntry
    ? removeAudioBlockFromPassage(activePassage).trim()
    : activePassage;

  const totalHighlightsCount = React.useMemo(
    () =>
      Object.values(highlightsByKey).reduce(
        (sum, list) => sum + (Array.isArray(list) ? list.length : 0),
        0,
      ),
    [highlightsByKey],
  );

  const renderQuestionCardForIndex = (
    qIdx: number,
    opts?: {
      compactBankLetters?: boolean;
      isMergedShortGap?: boolean;
      petPart1Passage?: {
        content: string;
        rawPassage: string;
        variant: PetPart1CardVariant;
      } | null;
      hideFooterNav?: boolean;
      cardId?: string;
      isHighlightedCard?: boolean;
    },
  ) => {
    const qItem = sessionQuestions[qIdx];
    const itemMeta = englishLayout?.byIndex[qIdx] ?? null;
    const showPerQuestionHighlighter = viewMode === 'single';
    if (isWritingQuestion(qItem)) {
      return (
        <WritingTaskTakingCard
          key={qItem.id}
          question={qItem}
          currentIndex={qIdx}
          totalQuestions={sessionQuestions.length}
          mode={mode}
          englishPartBadge={
            itemMeta ? `${itemMeta.partLabel} (${formatPoints(itemMeta.points)} điểm)` : null
          }
          value={shortAnswers[qItem.id] ?? ''}
          onChange={(val) => onChangeShortAnswer(qItem.id, val)}
          highlightsByKey={highlightsByKey}
          activeHighlightColor={highlightColor}
          onChangeHighlightColor={onChangeHighlightColor}
          onClearQuestionHighlights={onClearQuestionHighlights}
          onAddHighlight={onAddHighlight}
          onRequestRemoveHighlight={onRequestRemoveHighlight}
          showHighlightToolbar={showPerQuestionHighlighter}
          hideFooterNav={opts?.hideFooterNav}
          cardId={opts?.cardId}
          isHighlightedCard={opts?.isHighlightedCard}
          onActivateCard={
            opts?.hideFooterNav
              ? () => {
                  if (currentIndex !== qIdx) {
                    onChangeIndex(qIdx);
                  }
                }
              : undefined
          }
          isFlagged={Boolean(flagged[qItem.id])}
          onToggleFlag={onToggleFlag}
          isBookmarked={bookmarkedQuestionIds.has(qItem.id)}
          onToggleBookmark={onToggleBookmarkQuestion}
          onPrev={() => onChangeIndex((i) => Math.max(0, i - 1))}
          onNext={() => onChangeIndex((i) => Math.min(sessionQuestions.length - 1, i + 1))}
          onRequestSubmit={() => onChangeShowSubmitConfirm(true)}
        />
      );
    }
    const st = evaluateAtQuestion(qItem);
    return (
      <QuizQuestionCard
        key={qItem.id}
        activeQ={qItem}
        currentIndex={qIdx}
        totalQuestions={sessionQuestions.length}
        mode={mode}
        isCambridgeExam={isCambridgeExam}
        englishPartBadge={
          itemMeta ? `${itemMeta.partLabel} (${formatPoints(itemMeta.points)} điểm)` : null
        }
        compactBankLetters={opts?.compactBankLetters}
        isMergedShortGap={opts?.isMergedShortGap}
        petPart1Passage={opts?.petPart1Passage}
        petPart1Highlights={
          opts?.petPart1Passage
            ? (highlightsByKey[`passage:${opts.petPart1Passage.rawPassage}`] ?? [])
            : undefined
        }
        showHighlightToolbar={showPerQuestionHighlighter}
        hideFooterNav={opts?.hideFooterNav}
        cardId={opts?.cardId}
        isHighlightedCard={opts?.isHighlightedCard}
        onActivateCard={
          opts?.hideFooterNav
            ? () => {
                if (currentIndex !== qIdx) {
                  onChangeIndex(qIdx);
                }
              }
            : undefined
        }
        activeIsTf={st.qIsTf}
        activeIsShort={st.qIsShort}
        activeIsMulti={st.qIsMulti}
        activeIsDropdown={st.qIsDropdown}
        selectedOrig={st.qSelectedOrig}
        activeTfPicked={st.qTfPicked}
        activeTfExpected={st.qTfExpected}
        activeShortText={st.qShortText}
        activeMultiPicked={st.qMultiPicked}
        activeMultiExpected={st.qMultiExpected}
        activeDropdownPicked={st.qDropdownPicked}
        activeDropdownItems={st.qDropdownItems}
        activeEval={st.qEval}
        showInstantFeedback={st.qShowInstantFeedback}
        scoreSummary={scoreSummary}
        sessionPartPoints={sessionPartPoints}
        isFlagged={Boolean(flagged[qItem.id])}
        onToggleFlag={onToggleFlag}
        isBookmarked={bookmarkedQuestionIds.has(qItem.id)}
        onToggleBookmark={onToggleBookmarkQuestion}
        canReport={canReport}
        reportingId={reportingId}
        reportReason={reportReason}
        isReportSent={Boolean(reportSent[qItem.id])}
        onToggleReport={onToggleReport}
        onChangeReportReason={onChangeReportReason}
        onSubmitReport={onSubmitReport}
        highlights={highlightsByKey[`question:${qItem.id}`] ?? []}
        activeHighlightColor={highlightColor}
        onChangeHighlightColor={onChangeHighlightColor}
        onClearQuestionHighlights={onClearQuestionHighlights}
        onAddHighlight={onAddHighlight}
        onRequestRemoveHighlight={onRequestRemoveHighlight}
        eliminatedOrigIndices={eliminatedByQuestion[qItem.id] ?? []}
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
  };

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

  const activePetPart1Variant = activePassageRange
    ? detectPetPart1CardVariant(activePassage, {
        isEnglish: isCambridgeExam,
        isSingleQuestion: activePassageRange.startNum === activePassageRange.endNum,
      })
    : null;

  const activeSingleIsPetPart1TwoCol = Boolean(
    activePetPart1Variant &&
      !activeMergedShortBlock &&
      !activeSingleAudioEntry &&
      activeSingleDisplayPassage &&
      activeQ &&
      !isShortAnswerQuestion(activeQ) &&
      !isTrueFalseQuestion(activeQ) &&
      !isMultiSelectQuestion(activeQ) &&
      !isDropdownMatchQuestion(activeQ) &&
      !isWritingQuestion(activeQ) &&
      !hasVisualInQuestionOptions(activeQ) &&
      activeQ.options.length === 3,
  );

  const activeMergedShortCoveredIndices = React.useMemo(
    () =>
      activeMergedShortBlock
        ? getMergedBlockCoveredQuestionIndices(activeMergedShortBlock)
        : new Set<number>(),
    [activeMergedShortBlock],
  );

  const questionCard = renderQuestionCardForIndex(currentIndex, {
    compactBankLetters: Boolean(activePart4Bank),
    isMergedShortGap: activeMergedShortCoveredIndices.has(currentIndex),
    petPart1Passage: activeSingleIsPetPart1TwoCol
      ? {
          content: activeSingleDisplayPassage,
          rawPassage: activePassage,
          variant: activePetPart1Variant!,
        }
      : null,
  });

  const handleSelectSidebarQuestion = (idxOrUpdater: React.SetStateAction<number>) => {
    const resolvedIdx =
      typeof idxOrUpdater === 'function' ? idxOrUpdater(currentIndex) : idxOrUpdater;
    onChangeIndex(resolvedIdx);
    if (viewMode === 'all') {
      scrollToQuestionInAllMode(resolvedIdx, 'smooth');
    }
  };

  const paletteCard = (
    <QuizSidebarNav
      sessionQuestions={sessionQuestions}
      currentIndex={currentIndex}
      onSelectIndex={handleSelectSidebarQuestion}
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

  type AllModeCluster =
    | {
        kind: 'merged_short';
        startIdx: number;
        endIdx: number;
        passage: string;
        hasAudio: boolean;
        block: NonNullable<ReturnType<typeof buildMergedShortAnswerGroup>>;
      }
    | {
        kind: 'shared_passage';
        startIdx: number;
        endIdx: number;
        passage: string;
        hasAudio: boolean;
        part4Bank: ReturnType<typeof extractSharedEightSentenceBank>;
      }
    | {
        kind: 'single';
        idx: number;
        passage: string;
        hasAudio: boolean;
        petPart1Variant: ReturnType<typeof detectPetPart1CardVariant>;
      };

  const allModeClusters = React.useMemo<AllModeCluster[]>(() => {
    if (viewMode !== 'all') return [];
    const list: AllModeCluster[] = [];
    let i = 0;
    while (i < sessionQuestions.length) {
      const q = sessionQuestions[i];
      if (isWritingQuestion(q)) {
        list.push({
          kind: 'single',
          idx: i,
          passage: '',
          hasAudio: false,
          petPart1Variant: null,
        });
        i += 1;
        continue;
      }
      const trimmedP = q.passage?.trim() || '';
      const partAudioAtI = englishLayout?.partAudioByIndex[i] ?? null;
      let audioSpanEnd = i;
      if (partAudioAtI?.isContinuousPartTrack) {
        while (
          audioSpanEnd + 1 < sessionQuestions.length &&
          englishLayout?.partAudioByIndex[audioSpanEnd + 1]?.trackKey === partAudioAtI.trackKey
        ) {
          audioSpanEnd += 1;
        }
      }

      if (trimmedP) {
        const range = getPassageRangeAtIndex(sessionQuestions, i, trimmedP);
        const startIdx = range.startNum - 1;
        const endIdx = Math.max(range.endNum - 1, audioSpanEnd);
        const hasAudio = hasAudioBlockInPassage(trimmedP) || Boolean(partAudioAtI);
        const blockQs = sessionQuestions.slice(startIdx, endIdx + 1);

        if (blockQs.every((item) => isShortAnswerQuestion(item))) {
          const merged = buildMergedShortAnswerGroup(sessionQuestions, startIdx, endIdx);
          if (merged) {
            list.push({
              kind: 'merged_short',
              startIdx,
              endIdx,
              passage: trimmedP,
              hasAudio,
              block: merged,
            });
            i = endIdx + 1;
            continue;
          }
        }

        if (endIdx > startIdx) {
          const bank = extractSharedEightSentenceBank(blockQs);
          list.push({
            kind: 'shared_passage',
            startIdx,
            endIdx,
            passage: trimmedP,
            hasAudio,
            part4Bank: bank,
          });
          i = endIdx + 1;
          continue;
        }

        list.push({
          kind: 'single',
          idx: i,
          passage: trimmedP,
          hasAudio,
          petPart1Variant: detectPetPart1CardVariant(trimmedP, {
            isEnglish: isCambridgeExam,
            isSingleQuestion: true,
          }),
        });
        i += 1;
        continue;
      }

      list.push({
        kind: 'single',
        idx: i,
        passage: '',
        hasAudio: false,
        petPart1Variant: null,
      });
      i += 1;
    }
    return list;
  }, [viewMode, sessionQuestions, isCambridgeExam, englishLayout]);

  const nonEnglishPartHeaderAt = (idx: number): string | null => {
    if (isCambridgeExam || sessionQuestions.length === 0) return null;
    const activeParts = [
      scoreSummary.mcqCount > 0,
      scoreSummary.multiSelectCount > 0,
      scoreSummary.tfCount > 0,
      scoreSummary.shortAnswerCount > 0,
      scoreSummary.dropdownMatchCount > 0,
    ].filter(Boolean).length;
    if (activeParts < 2) return null;

    const q = sessionQuestions[idx];
    const prev = idx > 0 ? sessionQuestions[idx - 1] : null;
    if (isMcqQuestion(q) && (!prev || !isMcqQuestion(prev))) {
      return `Phần I • Trắc nghiệm lựa chọn (${formatPoints(sessionPartPoints.part1Points)} điểm)`;
    }
    if (isMultiSelectQuestion(q) && (!prev || !isMultiSelectQuestion(prev))) {
      return 'Chọn nhiều đáp án';
    }
    if (isTrueFalseQuestion(q) && (!prev || !isTrueFalseQuestion(prev))) {
      return `Phần II • Trắc nghiệm Đúng/Sai (${formatPoints(sessionPartPoints.part2Points)} điểm)`;
    }
    if (isShortAnswerQuestion(q) && (!prev || !isShortAnswerQuestion(prev))) {
      return `Phần III • Trả lời ngắn (${formatPoints(sessionPartPoints.part3Points)} điểm)`;
    }
    if (isDropdownMatchQuestion(q) && (!prev || !isDropdownMatchQuestion(prev))) {
      return 'Ghép nối Dropdown';
    }
    return null;
  };

  const pct =
    sessionQuestions.length > 0
      ? Math.min(100, Math.max(0, (answeredCount / sessionQuestions.length) * 100))
      : 0;
  const isComplete = sessionQuestions.length > 0 && answeredCount >= sessionQuestions.length;

  return (
    <ListeningPlaybackProvider mode={mode} isSubmitted={false} quizId={quiz.id}>
    <div
      style={
        {
          '--quiz-header-h': `${Math.max(0, stickyFloatTopPx - 10)}px`,
          '--quiz-float-top': `${stickyFloatTopPx}px`,
        } as React.CSSProperties
      }
      data-reading-size={isEnglishExamUi ? readingFontScale : undefined}
      className={`mx-auto max-w-7xl px-4 py-6 sm:px-6 ${isCambridgeExam ? 'cambridge-exam' : ''} ${
        isEnglishExamUi ? 'english-exam-screen' : ''
      }`}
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
      <div
        ref={stickyHeaderRef}
        className="sticky top-1.5 z-30 -mx-1 mb-3 rounded-xl bg-slate-50/90 px-1 pt-0.5 pb-1 backdrop-blur-md sm:top-2 sm:mb-5 sm:rounded-2xl dark:bg-slate-950/90"
      >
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

          <div className="flex flex-wrap items-center justify-between gap-1.5 sm:justify-end sm:gap-2.5">
            <LiquidSegmentedTabs<QuizTakingViewMode>
              value={viewMode}
              onChange={setViewMode}
              variant="compact"
              ariaLabel="Chọn chế độ hiển thị đề thi"
              itemClassName="px-2.5 py-1 text-[11px] font-bold"
              items={[
                {
                  id: 'single',
                  label: 'Từng câu',
                  icon: <FileText className="h-3 w-3" />,
                },
                {
                  id: 'all',
                  label: 'Cả đề',
                  icon: <Layers className="h-3 w-3" />,
                },
              ]}
            />
            {isEnglishExamUi && (
              <div
                role="group"
                aria-label="Cỡ chữ đọc bài"
                title="Chỉnh cỡ chữ đọc bài & câu hỏi"
                className="inline-flex items-center rounded-xl border border-slate-200/90 bg-slate-100/80 p-0.5 dark:border-slate-700/80 dark:bg-slate-800/80"
              >
                {(
                  [
                    { id: 'sm', label: 'A-', title: 'Cỡ chữ nhỏ' },
                    { id: 'md', label: 'A', title: 'Cỡ chữ vừa (mặc định)' },
                    { id: 'lg', label: 'A+', title: 'Cỡ chữ lớn dễ đọc' },
                  ] as const
                ).map((opt) => {
                  const active = readingFontScale === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.title}
                      aria-pressed={active}
                      onClick={() => setReadingFontScale(opt.id)}
                      className={`rounded-lg px-2 py-0.5 text-[11px] font-extrabold transition ${
                        active
                          ? 'bg-white text-teal-700 shadow-2xs dark:bg-slate-900 dark:text-teal-300'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}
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
          {viewMode === 'single' && activeEnglishMeta && (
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
          {viewMode === 'single' ? (
            <>
              {activeSingleAudioEntry && (
                <div
                  key={`part-audio-wrap-${activeSingleAudioEntry.trackKey}`}
                  style={{ top: stickyFloatTopPx }}
                  className="sticky z-20 transition-[top] duration-150"
                >
                  <ListeningAudioPlayer
                    key={activeSingleAudioEntry.trackKey}
                    data={activeSingleAudioEntry.audio}
                    compact
                    compactLabel={
                      activeEnglishMeta
                        ? activeEnglishMeta.partLabel.split(' • ').slice(0, 2).join(' • ')
                        : 'File nghe Listening'
                    }
                  />
                </div>
              )}
              {!activeSingleIsPetPart1TwoCol && (activeSingleDisplayPassage || activeMergedShortBlock) && (
                <div className="rounded-3xl border border-indigo-200/80 bg-white p-5 shadow-xs sm:p-6 dark:border-indigo-900/60 dark:bg-slate-900">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                    <span className="cambridge-label inline-flex items-center gap-2 text-xs font-extrabold tracking-wide text-indigo-700 uppercase dark:text-indigo-300">
                      <BookOpen className="h-4 w-4" />
                      {activePetPart1Variant
                        ? 'Văn bản ngắn (PET Part 1)'
                        : activeMergedShortBlock?.kind === 'passage_gaps'
                          ? 'Đoạn văn / Ghi chú điền từ'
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
                            content={activeSingleDisplayPassage}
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
                          activeSelectedIndex={answers[activeQ.id]}
                        />
                      )}
                    </div>
                  )}
                </div>
              )}
              {questionCard}
            </>
          ) : (
            <div className="space-y-6">
              {allModeClusters.map((cluster) => {
                const startIdx = cluster.kind === 'single' ? cluster.idx : cluster.startIdx;
                const clusterPartMeta = englishLayout?.byIndex[startIdx] ?? null;
                const partMeta =
                  englishLayout && englishLayout.isPartStart[startIdx]
                    ? clusterPartMeta
                    : null;
                const genericPartTitle = !isCambridgeExam
                  ? nonEnglishPartHeaderAt(startIdx)
                  : null;

                const partBannerNode = partMeta ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-teal-200/80 bg-teal-50/75 px-4 py-2.5 text-xs dark:border-teal-900/60 dark:bg-teal-950/35">
                    <div className="min-w-0">
                      <span className="font-extrabold tracking-wide text-teal-900 uppercase dark:text-teal-200">
                        {partMeta.partHeaderTitle}
                      </span>
                      <span className="ml-2 text-teal-800/85 dark:text-teal-300/85">
                        — {partMeta.description}
                      </span>
                    </div>
                    <span className="shrink-0 rounded-lg bg-white/85 px-2.5 py-0.5 font-bold text-teal-800 dark:bg-slate-900/80 dark:text-teal-200">
                      {formatPoints(partMeta.points)} điểm
                    </span>
                  </div>
                ) : genericPartTitle ? (
                  <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/70 px-4 py-2.5 text-xs font-extrabold tracking-wide text-indigo-900 uppercase dark:border-indigo-900/60 dark:bg-indigo-950/35 dark:text-indigo-200">
                    {genericPartTitle}
                  </div>
                ) : null;

                if (cluster.kind === 'merged_short') {
                  const blockIndices = Array.from(
                    { length: cluster.endIdx - cluster.startIdx + 1 },
                    (_, off) => cluster.startIdx + off,
                  );
                  const clusterAudioEntry = englishLayout?.partAudioByIndex[cluster.startIdx] ?? null;
                  const clusterAudioData =
                    clusterAudioEntry?.audio ??
                    (cluster.hasAudio ? extractFirstAudioBlockFromPassage(cluster.passage) : null);
                  const clusterAudioKey =
                    clusterAudioEntry?.trackKey ??
                    `all-merged-${cluster.startIdx}-${clusterAudioData?.url || cluster.passage}`;
                  return (
                    <section
                      key={`all-merged-${cluster.startIdx}-${cluster.endIdx}`}
                      id={`quiz-q-${cluster.startIdx}`}
                      className="space-y-3 scroll-mt-28"
                    >
                      {partBannerNode}
                      {clusterAudioData && (
                        <div
                          style={{ top: stickyFloatTopPx }}
                          className="sticky z-20 transition-[top] duration-150"
                        >
                          <ListeningAudioPlayer
                            key={clusterAudioKey}
                            data={clusterAudioData}
                            compact
                            compactLabel={
                              clusterPartMeta
                                ? clusterPartMeta.partLabel.split(' • ').slice(0, 2).join(' • ')
                                : 'Listening • Part 3'
                            }
                          />
                        </div>
                      )}
                      <div className="rounded-3xl border border-indigo-200/80 bg-white p-5 shadow-xs sm:p-6 dark:border-indigo-900/60 dark:bg-slate-900">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                          <span className="cambridge-label inline-flex items-center gap-2 text-xs font-extrabold tracking-wide text-indigo-700 uppercase dark:text-indigo-300">
                            <BookOpen className="h-4 w-4" />
                            {cluster.hasAudio
                              ? 'Phiếu ghi chú điền từ (Listening Part 3)'
                              : 'Đoạn văn điền từ (Open Cloze)'}
                          </span>
                          <span className="cambridge-label rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                            {formatPassageScope(
                              cluster.startIdx + 1,
                              cluster.endIdx + 1,
                              isCambridgeExam,
                            )}
                          </span>
                        </div>
                        <div className="space-y-4">
                          <PetMergedGapFillPanel
                            block={cluster.block}
                            currentIndex={currentIndex}
                            mode={mode}
                            isCambridgeExam={isCambridgeExam}
                            shortAnswers={shortAnswers}
                            checkedShortMap={checkedShortMap}
                            onFocusQuestionIndex={(qIdx) => onChangeIndex(qIdx)}
                            onChangeShortAnswer={onChangeShortAnswer}
                            onCheckShortAnswerQuestion={onCheckShortAnswerQuestion}
                          />

                          <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                            {(() => {
                              const coveredGapSet = getMergedBlockCoveredQuestionIndices(
                                cluster.block,
                              );
                              return blockIndices.map((qIdx) => {
                                const gq = sessionQuestions[qIdx];
                                const gVal = shortAnswers[gq.id] ?? '';
                                const gChecked = mode === 'study' && Boolean(checkedShortMap[gq.id]);
                                const gFlagged = Boolean(flagged[gq.id]);
                                const hasInlineGap = coveredGapSet.has(qIdx);
                                const isTextShortFallback =
                                  isCambridgeExam || isTextShortAnswerQuestion(gq);
                                const sanitizeFallback = (raw: string) =>
                                  isTextShortFallback
                                    ? raw.replace(/[\r\n]+/g, ' ').slice(0, 60)
                                    : sanitizeShortAnswerInput(raw);
                                const gEval = gChecked
                                  ? evaluateQuestionResult(gq, { shortAnswerText: gVal })
                                  : null;

                                return (
                                  <div
                                    key={gq.id}
                                    id={qIdx === cluster.startIdx ? undefined : `quiz-q-${qIdx}`}
                                    onPointerDown={() => {
                                      if (currentIndex !== qIdx) onChangeIndex(qIdx);
                                    }}
                                    className="scroll-mt-28 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-bold text-slate-700 dark:text-slate-200">
                                        Câu {qIdx + 1}
                                        {gVal.trim() ? `: “${gVal.trim()}”` : ' (chưa điền)'}
                                      </span>
                                      <div className="flex items-center gap-1.5">
                                        {mode === 'study' && !gChecked && (
                                          <button
                                            type="button"
                                            disabled={!gVal.trim()}
                                            onClick={() => onCheckShortAnswerQuestion(gq.id)}
                                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-700 disabled:opacity-45"
                                          >
                                            <CheckCircle2 className="h-3 w-3" />
                                            Kiểm tra
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => onToggleFlag(gq.id)}
                                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                                            gFlagged
                                              ? 'border-amber-400 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                                              : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400'
                                          }`}
                                        >
                                          <Flag
                                            className={`h-3 w-3 ${gFlagged ? 'fill-current' : ''}`}
                                          />
                                          {gFlagged ? 'Đã gắn cờ' : 'Gắn cờ'}
                                        </button>
                                      </div>
                                    </div>

                                    {!hasInlineGap && (
                                      <div className="mt-2 space-y-2 border-t border-slate-200/70 pt-2 dark:border-slate-800/80">
                                        {gq.content?.trim() && (
                                          <div className="cambridge-question-text text-xs font-medium text-slate-800 dark:text-slate-200">
                                            <MathChemRenderer content={gq.content} inline />
                                          </div>
                                        )}
                                        <div className="flex flex-wrap items-center gap-2">
                                          <input
                                            type="text"
                                            inputMode={isTextShortFallback ? 'text' : 'decimal'}
                                            maxLength={isTextShortFallback ? 60 : 4}
                                            disabled={gChecked}
                                            value={gVal}
                                            onFocus={() => {
                                              if (currentIndex !== qIdx) onChangeIndex(qIdx);
                                            }}
                                            onChange={(e) =>
                                              onChangeShortAnswer(
                                                gq.id,
                                                sanitizeFallback(e.target.value),
                                              )
                                            }
                                            onPaste={(e) => {
                                              e.preventDefault();
                                              onChangeShortAnswer(
                                                gq.id,
                                                sanitizeFallback(
                                                  e.clipboardData.getData('text'),
                                                ),
                                              );
                                            }}
                                            onKeyDown={(e) => {
                                              if (
                                                mode === 'study' &&
                                                !gChecked &&
                                                e.key === 'Enter' &&
                                                gVal.trim()
                                              ) {
                                                e.preventDefault();
                                                onCheckShortAnswerQuestion(gq.id);
                                              }
                                            }}
                                            placeholder={
                                              isTextShortFallback
                                                ? `Nhập đáp án câu ${qIdx + 1}...`
                                                : 'Nhập đáp số...'
                                            }
                                            aria-label={`Đáp án câu ${qIdx + 1}`}
                                            className={`min-w-[160px] flex-1 rounded-xl border px-3 py-1.5 text-sm font-bold outline-none transition sm:max-w-xs ${
                                              gEval
                                                ? gEval.isFullyCorrect
                                                  ? 'border-emerald-500 bg-emerald-50 text-emerald-900 dark:border-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-100'
                                                  : 'border-rose-500 bg-rose-50 text-rose-900 dark:border-rose-600 dark:bg-rose-950/50 dark:text-rose-100'
                                                : 'border-slate-300 bg-white text-slate-900 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white'
                                            }`}
                                          />
                                          {gEval && (
                                            <span
                                              className={`rounded-lg px-2 py-1 font-mono text-[11px] font-bold ${
                                                gEval.isFullyCorrect
                                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200'
                                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200'
                                              }`}
                                            >
                                              {gEval.isFullyCorrect
                                                ? '✓ Chính xác'
                                                : `✓ Đáp án: ${formatShortAnswerKey(gq, true)}`}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    )}

                                    {gChecked && gq.explanation && (
                                      <div className="mt-2 rounded-lg border border-indigo-200/80 bg-indigo-50/70 px-3 py-2 text-xs text-slate-800 dark:border-indigo-900/50 dark:bg-indigo-950/35 dark:text-slate-200">
                                        <MathChemRenderer content={gq.explanation} />
                                      </div>
                                    )}
                                  </div>
                                );
                              });
                            })()}
                          </div>
                        </div>
                      </div>
                    </section>
                  );
                }

                if (cluster.kind === 'shared_passage') {
                  const usedBankIndices = new Set<number>();
                  if (cluster.part4Bank) {
                    for (let idx = cluster.startIdx; idx <= cluster.endIdx; idx += 1) {
                      const picked = answers[sessionQuestions[idx].id];
                      if (typeof picked === 'number' && picked >= 0) {
                        usedBankIndices.add(picked);
                      }
                    }
                  }
                  const childIndices = Array.from(
                    { length: cluster.endIdx - cluster.startIdx + 1 },
                    (_, off) => cluster.startIdx + off,
                  );

                  const clusterAudioEntry = englishLayout?.partAudioByIndex[cluster.startIdx] ?? null;
                  const clusterAudioData =
                    clusterAudioEntry?.audio ??
                    (cluster.hasAudio ? extractFirstAudioBlockFromPassage(cluster.passage) : null);
                  const clusterAudioKey =
                    clusterAudioEntry?.trackKey ??
                    `all-shared-${cluster.startIdx}-${clusterAudioData?.url || cluster.passage}`;
                  const clusterReadingText = clusterAudioData
                    ? removeAudioBlockFromPassage(cluster.passage).trim()
                    : cluster.passage;

                  return (
                    <section
                      key={`all-shared-${cluster.startIdx}-${cluster.endIdx}`}
                      className="space-y-4"
                    >
                      {partBannerNode}
                      {clusterAudioData && (
                        <div
                          style={{ top: stickyFloatTopPx }}
                          className="sticky z-20 transition-[top] duration-150"
                        >
                          <ListeningAudioPlayer
                            key={clusterAudioKey}
                            data={clusterAudioData}
                            compact
                            compactLabel={
                              clusterPartMeta
                                ? clusterPartMeta.partLabel.split(' • ').slice(0, 2).join(' • ')
                                : `Listening (${formatPassageScope(cluster.startIdx + 1, cluster.endIdx + 1, isCambridgeExam)})`
                            }
                          />
                        </div>
                      )}
                      {(clusterReadingText || cluster.part4Bank) && (
                        <div className="rounded-3xl border border-indigo-200/80 bg-white p-5 shadow-xs sm:p-6 dark:border-indigo-900/60 dark:bg-slate-900">
                          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                            <span className="cambridge-label inline-flex items-center gap-2 text-xs font-extrabold tracking-wide text-indigo-700 uppercase dark:text-indigo-300">
                              <BookOpen className="h-4 w-4" />
                              Đoạn văn đọc hiểu
                            </span>
                            <span className="cambridge-label rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                              {formatPassageScope(
                                cluster.startIdx + 1,
                                cluster.endIdx + 1,
                                isCambridgeExam,
                              )}
                            </span>
                          </div>
                          <div className="cambridge-reading text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                            {clusterReadingText && (
                              <HighlightableContent
                                targetKey={`passage:${cluster.passage}`}
                                content={clusterReadingText}
                                highlights={highlightsByKey[`passage:${cluster.passage}`] ?? []}
                                activeColor={highlightColor}
                                onAddHighlight={(hl) =>
                                  onAddHighlight(`passage:${cluster.passage}`, hl)
                                }
                                onRequestRemove={(hlId) =>
                                  onRequestRemoveHighlight(`passage:${cluster.passage}`, hlId)
                                }
                                clearSelectionAfterHighlight={true}
                                cambridgeGaps={isCambridgeExam}
                              />
                            )}
                            {cluster.part4Bank && (
                              <PetPart4SentenceBank
                                bank={cluster.part4Bank}
                                usedOptionIndices={usedBankIndices}
                              />
                            )}
                          </div>
                        </div>
                      )}

                      <div className="space-y-4">
                        {childIndices.map((qIdx) =>
                          renderQuestionCardForIndex(qIdx, {
                            compactBankLetters: Boolean(cluster.part4Bank),
                            hideFooterNav: true,
                            cardId: `quiz-q-${qIdx}`,
                            isHighlightedCard: qIdx === currentIndex,
                          }),
                        )}
                      </div>
                    </section>
                  );
                }

                // Single question (optionally with its own audio or Part 1 short text card)
                const singleIdx = cluster.idx;
                const singleQ = sessionQuestions[singleIdx];
                const singleAudioData = cluster.hasAudio
                  ? extractFirstAudioBlockFromPassage(cluster.passage)
                  : null;
                const singleReadingText = singleAudioData
                  ? removeAudioBlockFromPassage(cluster.passage).trim()
                  : cluster.passage;
                const singleUsePetPart1TwoCol = Boolean(
                  cluster.petPart1Variant &&
                    singleReadingText &&
                    !cluster.hasAudio &&
                    singleQ &&
                    !isShortAnswerQuestion(singleQ) &&
                    !isTrueFalseQuestion(singleQ) &&
                    !isMultiSelectQuestion(singleQ) &&
                    !isDropdownMatchQuestion(singleQ) &&
                    !isWritingQuestion(singleQ) &&
                    !hasVisualInQuestionOptions(singleQ) &&
                    singleQ.options.length === 3,
                );
                return (
                  <section key={`all-single-${singleIdx}`} className="space-y-3">
                    {partBannerNode}
                    {singleAudioData && (
                      <div
                        style={{ top: stickyFloatTopPx }}
                        className="sticky z-20 transition-[top] duration-150"
                      >
                        <ListeningAudioPlayer
                          key={`all-single-${singleIdx}-${singleAudioData.url || cluster.passage}`}
                          data={singleAudioData}
                          compact
                          compactLabel={`Câu ${singleIdx + 1}`}
                        />
                      </div>
                    )}
                    {!singleUsePetPart1TwoCol && singleReadingText && (
                      <div className="rounded-3xl border border-indigo-200/80 bg-white p-4 shadow-xs sm:p-5 dark:border-indigo-900/60 dark:bg-slate-900">
                        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
                          <span className="cambridge-label inline-flex items-center gap-2 text-xs font-extrabold tracking-wide text-indigo-700 uppercase dark:text-indigo-300">
                            <BookOpen className="h-4 w-4" />
                            {cluster.petPart1Variant
                              ? `Văn bản ngắn Câu ${singleIdx + 1}`
                              : `Dữ kiện Câu ${singleIdx + 1}`}
                          </span>
                        </div>
                        <div className="cambridge-reading text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                          {(() => {
                            const hlNode = (
                              <HighlightableContent
                                targetKey={`passage:${cluster.passage}`}
                                content={singleReadingText}
                                highlights={highlightsByKey[`passage:${cluster.passage}`] ?? []}
                                activeColor={highlightColor}
                                onAddHighlight={(hl) =>
                                  onAddHighlight(`passage:${cluster.passage}`, hl)
                                }
                                onRequestRemove={(hlId) =>
                                  onRequestRemoveHighlight(`passage:${cluster.passage}`, hlId)
                                }
                                clearSelectionAfterHighlight={true}
                                cambridgeGaps={isCambridgeExam}
                              />
                            );
                            return cluster.petPart1Variant ? (
                              <PetPart1CardFrame variant={cluster.petPart1Variant}>
                                {hlNode}
                              </PetPart1CardFrame>
                            ) : (
                              hlNode
                            );
                          })()}
                        </div>
                      </div>
                    )}
                    {renderQuestionCardForIndex(singleIdx, {
                      petPart1Passage: singleUsePetPart1TwoCol
                        ? {
                            content: singleReadingText,
                            rawPassage: cluster.passage,
                            variant: cluster.petPart1Variant!,
                          }
                        : null,
                      hideFooterNav: true,
                      cardId: `quiz-q-${singleIdx}`,
                      isHighlightedCard: singleIdx === currentIndex,
                    })}
                  </section>
                );
              })}

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-emerald-200/80 bg-emerald-50/75 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/35">
                <div className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                  Đã trả lời{' '}
                  <strong className="font-extrabold">
                    {answeredCount}/{sessionQuestions.length}
                  </strong>{' '}
                  câu hỏi
                </div>
                <button
                  type="button"
                  onClick={() => onChangeShowSubmitConfirm(true)}
                  className="hnue-spring-btn hnue-cta-gloss inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-emerald-700"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Hoàn thành &amp; Nộp bài
                </button>
              </div>
            </div>
          )}
        </div>
        <aside
          style={{ top: stickyFloatTopPx }}
          className="min-w-0 space-y-4 lg:sticky lg:col-span-4"
        >
          {viewMode === 'all' && (
            <div className="hnue-glass-surface rounded-3xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Highlighter className="h-4 w-4 text-amber-500" />
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    Bút nhớ chung
                  </span>
                </div>
                <div
                  className="flex items-center gap-1.5"
                  role="radiogroup"
                  aria-label="Chọn màu bút nhớ dùng chung"
                >
                  {HIGHLIGHT_COLOR_OPTIONS.map((opt) => {
                    const isActive = highlightColor === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeHighlightColor(opt.id)}
                        title={`Bút nhớ màu ${opt.label}`}
                        aria-label={`Bút nhớ màu ${opt.label}`}
                        aria-checked={isActive}
                        role="radio"
                        className={`h-5 w-5 rounded-full border transition ${opt.dotClass} ${
                          isActive
                            ? 'scale-110 ring-2 ring-indigo-500 ring-offset-1 dark:ring-offset-slate-900'
                            : 'opacity-70 hover:opacity-100'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>Bôi đen văn bản ở bất kỳ câu nào để đánh dấu</span>
                {totalHighlightsCount > 0 && onClearAllHighlights && (
                  <button
                    type="button"
                    onClick={onClearAllHighlights}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-0.5 font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <Eraser className="h-3 w-3" />
                    Xóa ({totalHighlightsCount})
                  </button>
                )}
              </div>
            </div>
          )}
          {paletteCard}
          {activeIsWritingQ && activeQ && (
            <WritingAssistantSidebar
              quizId={quiz.id}
              question={activeQ}
              value={shortAnswers[activeQ.id] ?? ''}
              mode={mode}
              scratchpadText={scratchpadText}
              onChangeScratchpad={onChangeScratchpad}
            />
          )}
        </aside>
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
                              if (viewMode === 'all') {
                                scrollToQuestionInAllMode(idx, 'smooth');
                              }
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
