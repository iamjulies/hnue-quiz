import React from 'react';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Flag,
  Highlighter,
  PenLine,
  Strikethrough,
  X,
} from 'lucide-react';
import {
  buildSharedDropdownChoices,
  formatPoints,
  formatShortAnswerKey,
  getOptionImageUrl,
  getTrueFalseSubLabel,
  hasVisualInQuestionOptions,
  isTextShortAnswerQuestion,
  sanitizeShortAnswerInput,
  shouldLockOptionShuffle,
  type QuestionEvaluationResult,
  type SessionScoreSummary,
} from '../../lib/scoring';
import type { DropdownMatchItem, QuizMode, TrueFalseSelectionTuple } from '../../types/database';
import { playTap } from '../../lib/sfx';
import { CustomSelect } from '../CustomSelect';
import { MathChemRenderer } from '../MathChemRenderer';
import { QuestionImageViewer } from '../QuestionImageViewer';
import { OptionVisualContent } from './OptionVisualContent';
import { PetPart1CardFrame, type PetPart1CardVariant } from './PetPassageShell';
import {
  HIGHLIGHT_COLOR_OPTIONS,
  HighlightableContent,
  type HighlightColor,
  type TextHighlight,
} from '../HighlightableContent';
import { DifficultyBadge, type PreparedQuestion } from './quizUtils';
import { QuestionReportModal } from './QuestionReportModal';

interface QuizQuestionCardProps {
  activeQ: PreparedQuestion;
  currentIndex: number;
  totalQuestions: number;
  mode: QuizMode;
  isCambridgeExam?: boolean;
  englishPartBadge?: string | null;
  compactBankLetters?: boolean;
  isMergedShortGap?: boolean;
  petPart1Passage?: {
    content: string;
    rawPassage: string;
    variant: PetPart1CardVariant;
  } | null;
  petPart1Highlights?: TextHighlight[];
  showHighlightToolbar?: boolean;
  hideFooterNav?: boolean;
  cardId?: string;
  isHighlightedCard?: boolean;
  onActivateCard?: () => void;
  activeIsTf: boolean;
  activeIsShort: boolean;
  activeIsMulti?: boolean;
  activeIsDropdown?: boolean;
  selectedOrig: number | undefined;
  activeTfPicked: TrueFalseSelectionTuple;
  activeTfExpected: boolean[];
  activeShortText: string;
  activeMultiPicked?: number[];
  activeMultiExpected?: number[];
  activeDropdownPicked?: Record<string, string>;
  activeDropdownItems?: DropdownMatchItem[];
  activeEval: QuestionEvaluationResult;
  showInstantFeedback: boolean;
  scoreSummary: SessionScoreSummary;
  sessionPartPoints: {
    part1Points: number;
    part2Points: number;
    part3Points: number;
  };
  isFlagged: boolean;
  onToggleFlag: (questionId: string) => void;
  isBookmarked?: boolean;
  onToggleBookmark?: (questionId: string) => void;
  canReport: boolean;
  reportingId: string | null;
  reportReason: string;
  isReportSent: boolean;
  onToggleReport: (questionId: string) => void;
  onChangeReportReason: (value: string) => void;
  onSubmitReport: (questionId: string) => void;
  highlights: TextHighlight[];
  activeHighlightColor?: HighlightColor;
  onChangeHighlightColor?: (color: HighlightColor) => void;
  onClearQuestionHighlights?: (questionId: string) => void;
  onAddHighlight: (targetKey: string, hl: TextHighlight) => void;
  onRequestRemoveHighlight: (targetKey: string, hlId: string, x: number, y: number) => void;
  eliminatedOrigIndices?: number[];
  onToggleEliminateOption?: (questionId: string, origIdx: number) => void;
  scratchpadText?: string;
  onChangeScratchpad?: (value: string) => void;
  isScratchpadOpen?: boolean;
  onToggleScratchpad?: () => void;
  onSelectOption: (questionId: string, origIdx: number) => void;
  onSelectTrueFalseSub: (questionId: string, subIdx: number, val: boolean) => void;
  onCheckTrueFalseQuestion: (questionId: string) => void;
  onChangeShortAnswer: (questionId: string, value: string) => void;
  onCheckShortAnswerQuestion: (questionId: string) => void;
  onToggleMultiSelectOption?: (questionId: string, origIdx: number) => void;
  onCheckMultiSelectQuestion?: (questionId: string) => void;
  onSelectDropdownMatchItem?: (questionId: string, itemIdx: number, value: string) => void;
  onCheckDropdownMatchQuestion?: (questionId: string) => void;
  onPrev: () => void;
  onNext: () => void;
  onRequestSubmit: () => void;
}

export const QuizQuestionCard: React.FC<QuizQuestionCardProps> = ({
  activeQ,
  currentIndex,
  totalQuestions,
  mode,
  isCambridgeExam = false,
  englishPartBadge = null,
  compactBankLetters = false,
  isMergedShortGap = false,
  petPart1Passage = null,
  petPart1Highlights = [],
  showHighlightToolbar = true,
  hideFooterNav = false,
  cardId,
  isHighlightedCard = false,
  onActivateCard,
  activeIsTf,
  activeIsShort,
  activeIsMulti = false,
  activeIsDropdown = false,
  selectedOrig,
  activeTfPicked,
  activeTfExpected,
  activeShortText,
  activeMultiPicked = [],
  activeMultiExpected = [],
  activeDropdownPicked = {},
  activeDropdownItems = [],
  activeEval,
  showInstantFeedback,
  scoreSummary,
  sessionPartPoints,
  isFlagged,
  onToggleFlag,
  isBookmarked = false,
  onToggleBookmark,
  canReport,
  reportingId,
  reportReason,
  isReportSent,
  onToggleReport,
  onChangeReportReason,
  onSubmitReport,
  highlights,
  activeHighlightColor = 'yellow',
  onChangeHighlightColor,
  onClearQuestionHighlights,
  onAddHighlight,
  onRequestRemoveHighlight,
  eliminatedOrigIndices = [],
  onToggleEliminateOption,
  scratchpadText = '',
  onChangeScratchpad,
  isScratchpadOpen = false,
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
  onPrev,
  onNext,
  onRequestSubmit,
}) => {
  const partCount = [
    scoreSummary.mcqCount > 0,
    scoreSummary.tfCount > 0,
    scoreSummary.shortAnswerCount > 0,
  ].filter(Boolean).length;

  return (
    <div
      id={cardId}
      onPointerDown={onActivateCard}
      onFocusCapture={onActivateCard}
      className={`min-w-0 scroll-mt-28 rounded-3xl border bg-white p-5 shadow-xs transition sm:p-6 dark:bg-slate-900 ${
        isHighlightedCard
          ? 'border-indigo-400/90 ring-2 ring-indigo-500/20 dark:border-indigo-500/70'
          : 'border-slate-200 dark:border-slate-800'
      }`}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="cambridge-label rounded-lg bg-indigo-50 px-3 py-1 text-xs font-extrabold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
            Câu {currentIndex + 1} / {totalQuestions}
          </span>
          {englishPartBadge ? (
            <span className="rounded-lg bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-800 dark:bg-teal-950/50 dark:text-teal-200">
              {englishPartBadge}
            </span>
          ) : partCount >= 2 ? (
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
          ) : activeIsMulti ? (
            <span className="rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
              Chọn nhiều đáp án
            </span>
          ) : activeIsDropdown ? (
            <span className="rounded-lg bg-violet-50 px-2.5 py-1 text-[11px] font-bold text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">
              Ghép nối Dropdown
            </span>
          ) : null}
          {mode !== 'exam' && <DifficultyBadge difficulty={activeQ.difficulty} />}
        </div>

        <div className="flex items-center gap-2">
          {mode === 'study' && onToggleBookmark && (
            <button
              type="button"
              onClick={() => onToggleBookmark(activeQ.id)}
              className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                isBookmarked
                  ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                  : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800'
              }`}
              title={isBookmarked ? 'Bỏ lưu câu hỏi học thuộc' : 'Lưu câu hỏi để học thuộc'}
            >
              <Bookmark className={`h-3.5 w-3.5 ${isBookmarked ? 'fill-current' : ''}`} />
              {isBookmarked ? 'Đã lưu' : 'Lưu câu'}
            </button>
          )}
          <button
            type="button"
            onClick={() => onToggleFlag(activeQ.id)}
            className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              isFlagged
                ? 'border-amber-400 bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800'
            }`}
          >
            <Flag className="h-3.5 w-3.5" />
            {isFlagged ? 'Đã gắn cờ' : 'Đánh dấu'}
          </button>
          {onToggleScratchpad && (
            <button
              type="button"
              onClick={onToggleScratchpad}
              className={`relative inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                isScratchpadOpen
                  ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                  : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800'
              }`}
              title="Mở ghi chú nháp nhanh cho phiên làm bài"
            >
              <PenLine className="h-3.5 w-3.5" />
              Nháp
              {scratchpadText.trim().length > 0 && (
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" aria-hidden="true" />
              )}
            </button>
          )}
          {canReport && (
            <button
              type="button"
              onClick={() => onToggleReport(activeQ.id)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800"
              title="Báo lỗi câu hỏi cho người tạo đề"
            >
              <AlertTriangle className="h-3.5 w-3.5" /> Báo lỗi
            </button>
          )}
        </div>
      </div>

      {showHighlightToolbar && (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800/80 dark:bg-slate-950/50">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <Highlighter className="h-3.5 w-3.5 text-amber-500" />
            Bút nhớ:
          </span>
          <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Chọn màu bút nhớ">
            {HIGHLIGHT_COLOR_OPTIONS.map((opt) => {
              const isActive = activeHighlightColor === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeHighlightColor?.(opt.id)}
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
        {highlights.length > 0 && onClearQuestionHighlights && (
          <button
            type="button"
            onClick={() => onClearQuestionHighlights(activeQ.id)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
          >
            <Eraser className="h-3 w-3" />
            Xóa highlight ({highlights.length})
          </button>
        )}
      </div>
      )}

      {isScratchpadOpen && onChangeScratchpad && (
        <div className="mb-4 rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-3 dark:border-indigo-900/60 dark:bg-indigo-950/20">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-800 dark:text-indigo-300">
              <PenLine className="h-3.5 w-3.5" />
              Nháp nhanh (lưu trong phiên làm bài)
            </span>
            <div className="flex items-center gap-1.5">
              {scratchpadText.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => onChangeScratchpad('')}
                  className="rounded-lg px-2 py-0.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  Xóa nháp
                </button>
              )}
              {onToggleScratchpad && (
                <button
                  type="button"
                  onClick={onToggleScratchpad}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800"
                  title="Đóng nháp"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
          <textarea
            rows={3}
            value={scratchpadText}
            onChange={(e) => onChangeScratchpad(e.target.value)}
            placeholder="Ghi công thức, tính nhẩm hoặc loại trừ phương án..."
            className="w-full resize-y rounded-xl border border-indigo-200/80 bg-white px-3 py-2 text-xs leading-relaxed text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
      )}

      <QuestionReportModal
        isOpen={reportingId === activeQ.id}
        isSent={isReportSent}
        reason={reportReason}
        onChangeReason={onChangeReportReason}
        onSubmit={() => onSubmitReport(activeQ.id)}
      />

      {(() => {
        const usePetPart1TwoColLayout =
          Boolean(petPart1Passage) &&
          !activeIsShort &&
          !activeIsTf &&
          !activeIsMulti &&
          !activeIsDropdown &&
          !hasVisualInQuestionOptions(activeQ);

        const stemBlock = (
          <div
            className={`cambridge-question-text ${
              usePetPart1TwoColLayout ? 'mb-4' : 'mb-6'
            } text-base font-medium text-slate-900 dark:text-slate-100`}
          >
            {isMergedShortGap ? (
              <div className="rounded-2xl border border-teal-200/80 bg-teal-50/50 px-4 py-3 text-sm text-teal-950 dark:border-teal-900/50 dark:bg-teal-950/25 dark:text-teal-100">
                <span className="font-extrabold">Chỗ trống ({currentIndex + 1}):</span>{' '}
                <span className="text-slate-600 dark:text-slate-300">
                  Điền trực tiếp vào ô <strong>({currentIndex + 1})</strong> ở phiếu bên trên hoặc nhập đáp án đồng bộ ở ô dưới đây.
                </span>
              </div>
            ) : (
              <HighlightableContent
                targetKey={`question:${activeQ.id}`}
                content={activeQ.content}
                highlights={highlights}
                activeColor={activeHighlightColor}
                onAddHighlight={(hl) => onAddHighlight(`question:${activeQ.id}`, hl)}
                onRequestRemove={(hlId, x, y) =>
                  onRequestRemoveHighlight(`question:${activeQ.id}`, hlId, x, y)
                }
                clearSelectionAfterHighlight={true}
              />
            )}
            {activeQ.image_url && <QuestionImageViewer src={activeQ.image_url} className="mt-4" />}
          </div>
        );

        const answersBlock = activeIsShort ? (() => {
        const isTextShort = isCambridgeExam || isTextShortAnswerQuestion(activeQ);
        const handleShortInputVal = (rawVal: string) =>
          isTextShort
            ? rawVal.replace(/[\r\n]+/g, ' ').slice(0, 60)
            : sanitizeShortAnswerInput(rawVal);

        return (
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
              {isTextShort ? 'Đáp án điền từ / số của bạn' : 'Đáp số của bạn'}
            </label>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative min-w-0 flex-1">
                <input
                  id={`short-input-${activeQ.id}`}
                  type="text"
                  inputMode={isTextShort ? 'text' : 'decimal'}
                  maxLength={isTextShort ? 60 : 4}
                  disabled={showInstantFeedback}
                  value={activeShortText}
                  onChange={(e) => onChangeShortAnswer(activeQ.id, handleShortInputVal(e.target.value))}
                  onPaste={(e) => {
                    e.preventDefault();
                    const pasted = e.clipboardData.getData('text');
                    onChangeShortAnswer(activeQ.id, handleShortInputVal(pasted));
                  }}
                  onKeyDown={(e) => {
                    if (
                      mode === 'study' &&
                      !showInstantFeedback &&
                      e.key === 'Enter' &&
                      activeShortText.trim()
                    ) {
                      e.preventDefault();
                      onCheckShortAnswerQuestion(activeQ.id);
                    }
                  }}
                  placeholder={
                    isTextShort
                      ? 'VD: library, Tuesday, 5.30 hoặc 14 June...'
                      : 'VD: -2,5 hoặc 0,25 hoặc 2025...'
                  }
                  className={`w-full min-w-0 rounded-xl border border-slate-300 bg-white px-4 py-3 pr-10 text-lg font-extrabold text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-80 dark:border-slate-700 dark:bg-slate-900 dark:text-white ${
                    isTextShort ? '' : 'font-mono tabular-nums'
                  }`}
                />
                {!showInstantFeedback && activeShortText && (
                  <button
                    type="button"
                    onClick={() => onChangeShortAnswer(activeQ.id, '')}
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
                  onClick={() => onCheckShortAnswerQuestion(activeQ.id)}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-3 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Kiểm tra câu này
                </button>
              )}
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              {isTextShort
                ? 'Điền 1–2 từ tiếng Anh, con số, ngày tháng hoặc giờ bạn nghe được (không phân biệt chữ hoa/thường).'
                : <>Chỉ điền số nguyên hoặc số thập phân (dùng dấu <code>,</code> hoặc <code>.</code>), không ghi phân số hay đơn vị.</>}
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
        );
      })() : activeIsTf ? (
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
                        onClick={() => onSelectTrueFalseSub(activeQ.id, subIdx, btn.val)}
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
                onClick={() => onCheckTrueFalseQuestion(activeQ.id)}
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
      ) : activeIsDropdown ? (
        <div className="space-y-3">
          <div className="rounded-xl border border-violet-200/70 bg-violet-50/40 px-3 py-2 text-xs font-semibold text-violet-800 dark:border-violet-900/50 dark:bg-violet-950/20 dark:text-violet-200">
            Chọn giá trị đúng cho từng mục bên dưới (đúng 100% tất cả các mục mới được điểm).
          </div>
          <div className="space-y-2.5">
            {(() => {
              const sharedChoices = buildSharedDropdownChoices(
                activeDropdownItems,
                activeQ.optionOrder ? activeQ.id : undefined,
              );
              const sharedOptions = sharedChoices.map((c) => ({ value: c, label: c }));
              return activeDropdownItems.map((item, mIdx) => {
                const pickedVal = activeDropdownPicked[String(mIdx)] ?? '';
                const subRight = showInstantFeedback && pickedVal === item.answer;
                return (
                  <div
                    key={mIdx}
                    className={`flex flex-col gap-2 rounded-2xl border p-3.5 text-sm transition sm:flex-row sm:items-center sm:justify-between sm:gap-3 ${
                      showInstantFeedback
                        ? subRight
                          ? 'border-emerald-400 bg-emerald-50/70 dark:border-emerald-700 dark:bg-emerald-950/30'
                          : 'border-rose-400 bg-rose-50/60 dark:border-rose-700 dark:bg-rose-950/30'
                        : pickedVal
                          ? 'border-violet-300 bg-violet-50/40 dark:border-violet-700 dark:bg-violet-950/25'
                          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950'
                    }`}
                  >
                    <div className="min-w-0 flex-1 leading-relaxed font-medium text-slate-900 dark:text-slate-100">
                      <MathChemRenderer content={item.label} inline />
                      {showInstantFeedback && !subRight && (
                        <span className="ml-2 inline-block rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
                          Đáp án: <MathChemRenderer content={item.answer} inline />
                        </span>
                      )}
                    </div>
                    <div className="w-full shrink-0 sm:w-64">
                      <CustomSelect<string>
                        value={pickedVal}
                        disabled={showInstantFeedback}
                        onChange={(val) => onSelectDropdownMatchItem?.(activeQ.id, mIdx, val)}
                        placeholder="-- Chọn đáp án --"
                        ariaLabel={`Chọn đáp án cho ${item.label}`}
                        options={sharedOptions}
                        size="sm"
                        renderMath
                      />
                    </div>
                  </div>
                );
              });
            })()}
          </div>
          {mode === 'study' && !showInstantFeedback && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                disabled={!activeEval.isAnsweredComplete}
                onClick={() => onCheckDropdownMatchQuestion?.(activeQ.id)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Kiểm tra câu này
              </button>
            </div>
          )}
          {showInstantFeedback && (
            <div
              className={`rounded-xl border px-3.5 py-2 text-xs font-bold ${
                activeEval.isFullyCorrect
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50/70 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
              }`}
            >
              {activeEval.isFullyCorrect
                ? `Chính xác 100% (${activeEval.matchedSubCount}/${activeEval.totalSubCount} mục)!`
                : `Chưa đạt: Đúng ${activeEval.matchedSubCount}/${activeEval.totalSubCount} mục (yêu cầu đúng tất cả các mục).`}
            </div>
          )}
        </div>
      ) : activeIsMulti ? (
        <div className="space-y-3">
          <div className="rounded-xl border border-amber-200/70 bg-amber-50/40 px-3 py-2 text-xs font-semibold text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">
            Chọn TẤT CẢ các đáp án đúng (chấm đúng khít 100%).
          </div>
          {activeQ.optionOrder.map((origIdx, dispIdx) => {
            const isSelected = activeMultiPicked.includes(origIdx);
            const isRight = activeMultiExpected.includes(origIdx);
            const isEliminated = eliminatedOrigIndices.includes(origIdx);

            let cardStyle =
              'border-slate-200 bg-white hover:border-amber-400 hover:bg-amber-50/30 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-amber-500';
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
                'border-amber-500 bg-amber-50/70 ring-1 ring-amber-500 dark:border-amber-500 dark:bg-amber-950/40';
            } else if (isEliminated) {
              cardStyle =
                'border-dashed border-slate-200 bg-slate-50/70 opacity-55 dark:border-slate-800 dark:bg-slate-950/60';
            }

            return (
              <div key={dispIdx} className="flex items-stretch gap-2">
                <button
                  type="button"
                  disabled={showInstantFeedback}
                  onClick={() => onToggleMultiSelectOption?.(activeQ.id, origIdx)}
                  className={`cambridge-option flex min-w-0 flex-1 items-start gap-3 rounded-2xl border p-4 text-left text-sm transition active:scale-[0.99] ${cardStyle}`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-xs font-extrabold ${
                      showInstantFeedback
                        ? isRight
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : isSelected
                            ? 'border-rose-600 bg-rose-600 text-white'
                            : 'border-slate-300 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800'
                        : isSelected
                          ? 'border-amber-600 bg-amber-600 text-white'
                          : 'border-slate-300 bg-white text-slate-400 dark:border-slate-700 dark:bg-slate-900'
                    }`}
                  >
                    {isSelected || (showInstantFeedback && isRight) ? '✓' : '☐'}
                  </span>
                  <div
                    className={`flex-1 pt-0.5 ${
                      isEliminated && !showInstantFeedback ? 'line-through' : ''
                    }`}
                  >
                    <strong className="mr-1.5">{String.fromCharCode(65 + dispIdx)}.</strong>
                    <MathChemRenderer content={activeQ.options[origIdx]} inline />
                  </div>
                </button>
                {!showInstantFeedback && onToggleEliminateOption && (
                  <button
                    type="button"
                    onClick={() => onToggleEliminateOption(activeQ.id, origIdx)}
                    aria-pressed={isEliminated}
                    title={isEliminated ? 'Bỏ gạch phương án' : 'Gạch bỏ phương án loại trừ'}
                    className={`flex shrink-0 items-center justify-center rounded-2xl border px-3 transition ${
                      isEliminated
                        ? 'border-rose-300 bg-rose-50 text-rose-600 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                        : 'border-slate-200 bg-white text-slate-400 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-500 dark:hover:bg-slate-900 dark:hover:text-slate-300'
                    }`}
                  >
                    <Strikethrough className="h-4 w-4" />
                  </button>
                )}
              </div>
            );
          })}
          {mode === 'study' && !showInstantFeedback && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                disabled={activeMultiPicked.length === 0}
                onClick={() => onCheckMultiSelectQuestion?.(activeQ.id)}
                className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Kiểm tra câu này
              </button>
            </div>
          )}
        </div>
      ) : (() => {
        const optionsHaveVisual = hasVisualInQuestionOptions(activeQ);
        const optLen = activeQ.optionOrder.length;
        const isCompactLetterBank =
          compactBankLetters ||
          (!optionsHaveVisual &&
            optLen >= 7 &&
            activeQ.optionOrder.every((oi) => (activeQ.options[oi] || '').trim().length <= 12));
        const isWideSentenceBank =
          !compactBankLetters && !optionsHaveVisual && optLen >= 7 && !isCompactLetterBank;
        const useThreeColGrid =
          !usePetPart1TwoColLayout &&
          ((optionsHaveVisual && optLen === 3) ||
            (shouldLockOptionShuffle(activeQ) && optLen === 3));
        const gridClassName = useThreeColGrid
          ? 'grid grid-cols-1 gap-3 sm:grid-cols-3'
          : optionsHaveVisual
            ? 'grid grid-cols-1 gap-3 sm:grid-cols-2'
            : isCompactLetterBank
              ? 'grid grid-cols-4 gap-2 sm:grid-cols-8'
              : isWideSentenceBank
                ? 'grid grid-cols-1 gap-2.5 md:grid-cols-2'
                : 'space-y-3';

        return (
        <div className={gridClassName}>
          {activeQ.optionOrder.map((origIdx, dispIdx) => {
            const isSelected = selectedOrig === origIdx;
            const isRight = origIdx === activeQ.correct_index;
            const isEliminated = eliminatedOrigIndices.includes(origIdx);
            const optImgUrl = getOptionImageUrl(activeQ, origIdx);

            let cardStyle =
              'border-slate-200 bg-white hover:border-indigo-400 hover:bg-indigo-50/30 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-indigo-500';
            if (showInstantFeedback) {
              if (isRight) {
                cardStyle =
                  'border-emerald-500 bg-emerald-50 text-emerald-950 shadow-[0_0_16px_-4px_rgba(16,185,129,0.35)] dark:bg-emerald-950/40 dark:text-emerald-100';
              } else if (isSelected) {
                cardStyle =
                  'border-rose-500 bg-rose-50 text-rose-950 shadow-[0_0_16px_-4px_rgba(244,63,94,0.3)] dark:bg-rose-950/40 dark:text-rose-100';
              }
            } else if (isSelected) {
              cardStyle =
                'hnue-option-selected border-indigo-500/90 bg-indigo-50/75 ring-1 ring-indigo-500/40 shadow-[0_0_18px_-4px_rgba(99,102,241,0.36)] dark:border-indigo-400/80 dark:bg-indigo-950/45 dark:shadow-[0_0_20px_-4px_rgba(129,140,248,0.36)] love:border-pink-400 love:bg-pink-50/75 love:ring-pink-400/40 love:shadow-[0_0_18px_-4px_rgba(236,72,153,0.32)] guts:border-rose-400 guts:bg-rose-950/40 guts:ring-rose-400/40 guts:shadow-[0_0_18px_-4px_rgba(244,63,94,0.38)] sos:border-sky-400 sos:bg-sky-950/40 sos:ring-sky-400/40 sos:shadow-[0_0_18px_-4px_rgba(56,189,248,0.36)]';
            } else if (isEliminated) {
              cardStyle =
                'border-dashed border-slate-200 bg-slate-50/70 opacity-55 dark:border-slate-800 dark:bg-slate-950/60';
            }

            const letterBadgeCls = showInstantFeedback
              ? isRight
                ? 'bg-emerald-600 text-white shadow-[0_0_12px_rgba(16,185,129,0.55)] ring-2 ring-emerald-300/60'
                : isSelected
                  ? 'bg-rose-600 text-white shadow-[0_0_12px_rgba(244,63,94,0.55)] ring-2 ring-rose-300/60'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
              : isSelected
                ? 'bg-indigo-600 text-white shadow-[0_0_14px_rgba(99,102,241,0.65)] ring-2 ring-indigo-300/60 dark:ring-indigo-400/40 love:bg-pink-500 love:shadow-[0_0_14px_rgba(236,72,153,0.6)] love:ring-pink-300/60 guts:bg-rose-600 guts:shadow-[0_0_14px_rgba(244,63,94,0.65)] guts:ring-rose-400/45 sos:bg-sky-500 sos:shadow-[0_0_14px_rgba(56,189,248,0.65)] sos:ring-sky-300/50'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';

            if (optionsHaveVisual) {
              return (
                <div key={dispIdx} className="relative flex flex-col">
                  <button
                    type="button"
                    onClick={() => onSelectOption(activeQ.id, origIdx)}
                    className={`cambridge-option hnue-option-btn flex h-full w-full flex-col gap-2 rounded-2xl border p-3 text-left text-sm ${cardStyle}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold transition-all duration-200 ${letterBadgeCls}`}
                      >
                        {String.fromCharCode(65 + dispIdx)}
                      </span>
                    </div>
                    <div
                      className={`flex w-full flex-1 items-center justify-center ${
                        isEliminated && !showInstantFeedback ? 'opacity-40 grayscale' : ''
                      }`}
                    >
                      <OptionVisualContent
                        content={activeQ.options[origIdx]}
                        imageUrl={optImgUrl}
                        alt={`Lựa chọn ${String.fromCharCode(65 + dispIdx)}`}
                      />
                    </div>
                  </button>
                  {!showInstantFeedback && onToggleEliminateOption && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleEliminateOption(activeQ.id, origIdx);
                      }}
                      aria-pressed={isEliminated}
                      title={isEliminated ? 'Bỏ gạch phương án' : 'Gạch bỏ phương án loại trừ'}
                      className={`absolute top-2.5 right-2.5 flex h-7 w-7 items-center justify-center rounded-lg border transition ${
                        isEliminated
                          ? 'border-rose-300 bg-rose-50 text-rose-600 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                          : 'border-slate-200 bg-white/90 text-slate-400 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-600 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-400'
                      }`}
                    >
                      <Strikethrough className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            }

            if (isCompactLetterBank) {
              const letter = String.fromCharCode(65 + dispIdx);
              const optTrim = (activeQ.options[origIdx] || '').trim();
              const isPureLetter = compactBankLetters || optTrim.toUpperCase() === letter;
              return (
                <button
                  key={dispIdx}
                  type="button"
                  onClick={() => onSelectOption(activeQ.id, origIdx)}
                  title={
                    isEliminated && !showInstantFeedback
                      ? `${letter} (đã gạch loại)`
                      : `Chọn phương án ${letter}`
                  }
                  onContextMenu={(e) => {
                    if (!showInstantFeedback && onToggleEliminateOption) {
                      e.preventDefault();
                      onToggleEliminateOption(activeQ.id, origIdx);
                    }
                  }}
                  className={`cambridge-option hnue-option-btn flex flex-col items-center justify-center gap-1 rounded-2xl border px-2 py-3 text-center text-sm transition ${cardStyle} ${
                    isEliminated && !showInstantFeedback ? 'opacity-45 line-through' : ''
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-extrabold transition-all duration-200 ${letterBadgeCls}`}
                  >
                    {letter}
                  </span>
                  {!isPureLetter && (
                    <span className="line-clamp-2 text-[11px] leading-tight font-medium">
                      <MathChemRenderer content={optTrim} inline />
                    </span>
                  )}
                </button>
              );
            }

            return (
              <div key={dispIdx} className="flex items-stretch gap-2">
                <button
                  type="button"
                  onClick={() => onSelectOption(activeQ.id, origIdx)}
                  className={`cambridge-option hnue-option-btn flex min-w-0 flex-1 items-start gap-3 rounded-2xl border ${
                    isWideSentenceBank ? 'p-3' : 'p-4'
                  } text-left text-sm ${cardStyle}`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold transition-all duration-200 ${letterBadgeCls}`}
                  >
                    {String.fromCharCode(65 + dispIdx)}
                  </span>
                  <div
                    className={`flex-1 pt-0.5 ${
                      isEliminated && !showInstantFeedback ? 'line-through' : ''
                    }`}
                  >
                    <MathChemRenderer content={activeQ.options[origIdx]} inline />
                  </div>
                </button>
                {!showInstantFeedback && onToggleEliminateOption && (
                  <button
                    type="button"
                    onClick={() => onToggleEliminateOption(activeQ.id, origIdx)}
                    aria-pressed={isEliminated}
                    title={isEliminated ? 'Bỏ gạch phương án' : 'Gạch bỏ phương án loại trừ'}
                    className={`flex shrink-0 items-center justify-center rounded-2xl border ${
                      isWideSentenceBank ? 'px-2' : 'px-3'
                    } transition ${
                      isEliminated
                        ? 'border-rose-300 bg-rose-50 text-rose-600 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                        : 'border-slate-200 bg-white text-slate-400 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-500 dark:hover:bg-slate-900 dark:hover:text-slate-300'
                    }`}
                  >
                    <Strikethrough className="h-4 w-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        );
      })();

        return usePetPart1TwoColLayout && petPart1Passage ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-12 md:items-start">
            <div className="min-w-0 md:col-span-5">
              <div className="cambridge-reading text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                <PetPart1CardFrame variant={petPart1Passage.variant}>
                  <HighlightableContent
                    targetKey={`passage:${petPart1Passage.rawPassage}`}
                    content={petPart1Passage.content}
                    highlights={petPart1Highlights}
                    activeColor={activeHighlightColor}
                    onAddHighlight={(hl) =>
                      onAddHighlight(`passage:${petPart1Passage.rawPassage}`, hl)
                    }
                    onRequestRemove={(hlId, x, y) =>
                      onRequestRemoveHighlight(`passage:${petPart1Passage.rawPassage}`, hlId, x, y)
                    }
                    clearSelectionAfterHighlight={true}
                    cambridgeGaps={isCambridgeExam}
                  />
                </PetPart1CardFrame>
              </div>
            </div>
            <div className="min-w-0 md:col-span-7">
              {stemBlock}
              {answersBlock}
            </div>
          </div>
        ) : (
          <>
            {stemBlock}
            {answersBlock}
          </>
        );
      })()}

      {showInstantFeedback && activeQ.explanation && (
        <div className="cambridge-explanation mt-5 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 text-sm leading-relaxed text-slate-800 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-slate-200">
          <div className="cambridge-label mb-1 font-bold text-indigo-700 dark:text-indigo-300">
            Giải thích chi tiết:
          </div>
          <MathChemRenderer content={activeQ.explanation} />
        </div>
      )}

      {!hideFooterNav && (
        <>
          <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => {
                playTap();
                onPrev();
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold disabled:opacity-40 dark:border-slate-700"
            >
              <ChevronLeft className="h-4 w-4" /> Câu trước
            </button>

            {currentIndex < totalQuestions - 1 ? (
              <button
                type="button"
                onClick={() => {
                  playTap();
                  onNext();
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
              >
                Câu tiếp theo <ChevronRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onRequestSubmit}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                Hoàn thành & Nộp bài
              </button>
            )}
          </div>
          <div className="mt-3 hidden items-center justify-between gap-2 text-[11px] text-slate-400 md:flex dark:text-slate-500">
            <span>Bôi đen đề để highlight • Bấm vào highlight để xóa</span>
            <span>
              {activeIsTf || activeIsShort
                ? 'Phím tắt: ← → chuyển câu • F gắn cờ'
                : activeQ.optionOrder.length > 4
                  ? 'Phím tắt: A–H / 1–8 chọn đáp án • Chuột phải gạch loại • ← → chuyển câu'
                  : activeQ.optionOrder.length === 3
                    ? 'Phím tắt: A–C / 1–3 chọn đáp án • F gắn cờ • ← → chuyển câu'
                    : 'Phím tắt: A–D / 1–4 chọn đáp án • F gắn cờ • ← → chuyển câu'}
            </span>
          </div>
        </>
      )}
    </div>
  );
};
