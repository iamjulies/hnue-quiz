import React from 'react';
import { createPortal } from 'react-dom';
import {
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
  type QuestionEvaluationResult,
} from '../../lib/scoring';
import { extractStoredWritingGrade, parseWritingResponse } from '../../lib/writingTasks';
import { getBrandConfig, resolveEffectiveStudyTrack } from '../../lib/studyTrack';
import type { Question } from '../../types/database';
import { MathChemRenderer } from '../MathChemRenderer';
import { OptionVisualContent } from './OptionVisualContent';

export interface PrintableResultItem {
  question: Question;
  questionNumber: number;
  optionOrder: number[];
  selectedIndex: number | null;
  selectedIndices: number[] | null;
  tfSelected: (boolean | null)[] | null;
  shortAnswerText: string | null;
  matchAnswers: Record<string, string> | null;
  evaluation: QuestionEvaluationResult;
}

interface PrintableResultSheetProps {
  visible: boolean;
  quizTitle: string;
  courseLabel?: string | null;
  participantName?: string | null;
  modeLabel: string;
  submittedAtLabel: string;
  durationLabel: string;
  scoreOutOf10: number;
  correctCount: number;
  totalQuestions: number;
  includeExplanations: boolean;
  printFilterNote?: string;
  isCambridgeExam?: boolean;
  isEnglishPrint?: boolean;
  items: PrintableResultItem[];
}

function getStatusBadgeText(item: PrintableResultItem): {
  label: string;
  cls: string;
} {
  const { evaluation } = item;
  if (!evaluation.isAnsweredAny) {
    return {
      label: '[— Chưa trả lời]',
      cls: 'border-slate-500 text-slate-700 bg-slate-100',
    };
  }
  if (evaluation.questionType === 'writing') {
    const scoreOutOf5 = Number((evaluation.earnedRatio * 5).toFixed(2));
    return {
      label: `[${formatPoints(scoreOutOf5)}/5đ • ${formatPoints(evaluation.earnedWeight)}/${formatPoints(evaluation.maxWeight)} TS]`,
      cls:
        evaluation.earnedRatio >= 0.6
          ? 'border-emerald-700 text-emerald-900 bg-emerald-50'
          : 'border-amber-700 text-amber-900 bg-amber-50',
    };
  }
  if (evaluation.isFullyCorrect) {
    return {
      label: '[✓ Đúng]',
      cls: 'border-emerald-700 text-emerald-900 bg-emerald-50',
    };
  }
  if (evaluation.questionType === 'true_false' && evaluation.matchedSubCount > 0) {
    return {
      label: `[✗ Sai một phần • ${evaluation.matchedSubCount}/${evaluation.totalSubCount} ý]`,
      cls: 'border-amber-700 text-amber-900 bg-amber-50',
    };
  }
  return {
    label: '[✗ Sai]',
    cls: 'border-rose-700 text-rose-900 bg-rose-50',
  };
}

export const PrintableResultSheet: React.FC<PrintableResultSheetProps> = ({
  visible,
  quizTitle,
  courseLabel,
  participantName,
  modeLabel,
  submittedAtLabel,
  durationLabel,
  scoreOutOf10,
  correctCount,
  totalQuestions,
  includeExplanations,
  printFilterNote,
  isCambridgeExam = false,
  isEnglishPrint = false,
  items,
}) => {
  if (!visible || typeof document === 'undefined') return null;

  const useEnglishPrint = Boolean(
    isEnglishPrint || isCambridgeExam || resolveEffectiveStudyTrack() === 'english',
  );

  const accuracyPct =
    totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

  return createPortal(
    <div
      className={`print-result-sheet ${isCambridgeExam ? 'cambridge-exam' : ''} ${
        useEnglishPrint ? 'english-exam-print' : ''
      } fixed top-0 -left-[9999px] opacity-0 pointer-events-none print:static print:left-0 print:opacity-100 print:block`}
    >
      {/* Header phiếu kết quả */}
      <header className="mb-5 border-b-2 border-black pb-3">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <img
              src={`${import.meta.env.BASE_URL}${getBrandConfig(resolveEffectiveStudyTrack()).logoFile}`}
              alt={getBrandConfig(resolveEffectiveStudyTrack()).name}
              className="h-11 w-11 shrink-0 rounded-lg border border-slate-400 object-cover"
            />
            <div className="min-w-0 flex-1">
              <div className="cambridge-label text-[10pt] font-bold uppercase tracking-wider text-slate-700">
                {getBrandConfig(resolveEffectiveStudyTrack()).name} • Phiếu Kết Quả Bài Làm
              </div>
              <h1 className="cambridge-title mt-0.5 text-[14pt] font-bold leading-snug text-black">
                {quizTitle.normalize('NFC')}
              </h1>
              {courseLabel && (
                <div className="cambridge-label mt-0.5 text-[10.5pt] text-slate-800">
                  {resolveEffectiveStudyTrack() === 'thpt'
                    ? 'Môn học:'
                    : resolveEffectiveStudyTrack() === 'english'
                      ? 'Chứng chỉ:'
                      : 'Học phần:'}{' '}
                  <strong>{courseLabel.normalize('NFC')}</strong>
                </div>
              )}
            </div>
          </div>

          <div className="shrink-0 rounded-lg border-2 border-black px-3.5 py-2 text-center">
            <div className="text-[9.5pt] font-bold uppercase tracking-wide text-slate-700">
              Điểm số (thang 10)
            </div>
            <div className="text-[18pt] font-extrabold leading-tight text-black tabular-nums">
              {Number(scoreOutOf10).toFixed(2)}
            </div>
            <div className="text-[10pt] font-bold text-slate-800">
              Đúng {correctCount}/{totalQuestions} câu ({accuracyPct}%)
            </div>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-slate-300 pt-2 text-[10.5pt] text-slate-900">
          {participantName && (
            <span>
              Người làm bài: <strong>{participantName.normalize('NFC')}</strong>
            </span>
          )}
          <span>
            Chế độ: <strong>{modeLabel}</strong>
          </span>
          <span>
            Thời gian nộp: <strong>{submittedAtLabel}</strong>
          </span>
          <span>
            Thời lượng: <strong>{durationLabel}</strong>
          </span>
          {printFilterNote && (
            <span className="rounded border border-slate-400 px-1.5 py-0.5 text-[9.5pt] font-bold">
              {printFilterNote}
            </span>
          )}
        </div>
      </header>

      {/* Chi tiết từng câu */}
      <div className="space-y-3.5">
        {items.map((item, idx) => {
          const {
            question,
            questionNumber,
            optionOrder,
            selectedIndex,
            selectedIndices,
            tfSelected,
            shortAnswerText,
            matchAnswers,
            evaluation,
          } = item;

          const isTf = isTrueFalseQuestion(question);
          const isShort = isShortAnswerQuestion(question);
          const isMulti = isMultiSelectQuestion(question);
          const isDropdown = isDropdownMatchQuestion(question);
          const isWriting = isWritingQuestion(question);
          const writingGrade = isWriting ? extractStoredWritingGrade(matchAnswers) : null;
          const writingResp = isWriting ? parseWritingResponse(shortAnswerText) : null;

          const status = getStatusBadgeText(item);
          const trimmedPassage = question.passage?.trim() || '';
          const prevPassage = idx > 0 ? items[idx - 1].question.passage?.trim() || '' : '';
          const showPassage = Boolean(trimmedPassage) && trimmedPassage !== prevPassage;

          const tfPicked = normalizeTrueFalseSelection(tfSelected, question.options.length);
          const tfExpected = getNormalizedTrueFalseAnswers(question);
          const multiPicked = selectedIndices ?? [];
          const multiExpected = getNormalizedCorrectIndices(question);
          const dropdownItems = getNormalizedMatchItems(question);
          const dropdownPicked = matchAnswers ?? {};
          const shortEntered = (shortAnswerText ?? '').trim();

          return (
            <React.Fragment key={`${question.id}-${questionNumber}`}>
              {showPassage && (
                <div className="cambridge-reading mb-2 rounded-md border border-slate-400 bg-slate-50 p-3 text-[11pt] leading-relaxed">
                  <div className="mb-1 text-[10pt] font-bold uppercase tracking-wide text-slate-700">
                    Đoạn văn tham khảo
                  </div>
                  <MathChemRenderer content={trimmedPassage} />
                </div>
              )}

              <article className="print-result-question rounded-md border border-slate-400 p-3">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-black">Câu {questionNumber}.</span>
                    <span
                      className={`inline-block rounded border px-1.5 py-0.5 text-[9.5pt] font-bold ${status.cls}`}
                    >
                      {status.label}
                    </span>
                  </div>
                  {(isTf || isWriting) && (
                    <span className="text-[9.5pt] font-semibold text-slate-700">
                      Trọng số: {formatPoints(evaluation.earnedWeight)}/
                      {formatPoints(evaluation.maxWeight)}
                    </span>
                  )}
                </div>

                <div className="cambridge-question-text mb-2 text-[11.5pt] font-semibold leading-snug text-black">
                  <MathChemRenderer content={question.content} />
                </div>

                {question.image_url && (
                  <div className="mb-2">
                    <img
                      src={question.image_url}
                      alt={`Hình câu ${questionNumber}`}
                      className="max-h-56 rounded border border-slate-300 object-contain"
                    />
                  </div>
                )}

                {isWriting ? (
                  <div className="space-y-2 text-[10.5pt]">
                    <div className="rounded border border-slate-400 bg-slate-50 px-3 py-2">
                      <div className="mb-1 text-[9.5pt] font-bold uppercase text-slate-600">
                        Bài viết của thí sinh ({writingGrade?.wordCount ?? 0} từ)
                      </div>
                      <div className="whitespace-pre-line leading-relaxed text-black">
                        {writingResp?.text.trim() || '(Không có nội dung)'}
                      </div>
                    </div>
                    {writingGrade && (
                      <div className="rounded border border-emerald-700 bg-emerald-50/50 px-3 py-2 text-[10pt]">
                        <div className="font-bold">
                          Điểm PET Writing: {writingGrade.totalScore.toFixed(2)}/5.00 (PET:{' '}
                          {writingGrade.petScaleScore}/20 • {writingGrade.cefrBandLabel})
                        </div>
                        <div className="mt-1 grid grid-cols-2 gap-1 sm:grid-cols-4">
                          <span>Content: {writingGrade.criteria.content.score.toFixed(2)}/1.25</span>
                          <span>CA: {writingGrade.criteria.communicativeAchievement.score.toFixed(2)}/1.25</span>
                          <span>Org: {writingGrade.criteria.organisation.score.toFixed(2)}/1.25</span>
                          <span>Lang: {writingGrade.criteria.language.score.toFixed(2)}/1.25</span>
                        </div>
                        {writingGrade.overallFeedbackVi && (
                          <div className="mt-1 italic">{writingGrade.overallFeedbackVi}</div>
                        )}
                      </div>
                    )}
                  </div>
                ) : isTf ? (
                  <table className="w-full border-collapse border border-slate-400 text-[10.5pt]">
                    <thead>
                      <tr className="bg-slate-100 text-left">
                        <th className="border border-slate-400 px-2 py-1 font-bold">
                          Nhận định
                        </th>
                        <th className="w-24 border border-slate-400 px-2 py-1 text-center font-bold">
                          Bạn chọn
                        </th>
                        <th className="w-24 border border-slate-400 px-2 py-1 text-center font-bold">
                          Đáp án
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {question.options.map((opt, subIdx) => {
                        const expectedVal = tfExpected[subIdx];
                        const userVal = tfPicked[subIdx];
                        const subCorrect = userVal !== null && userVal === expectedVal;
                        return (
                          <tr
                            key={subIdx}
                            className={subCorrect ? 'bg-emerald-50/40' : 'bg-rose-50/40'}
                          >
                            <td className="border border-slate-400 px-2 py-1 align-top">
                              <strong className="mr-1">{getTrueFalseSubLabel(subIdx)})</strong>
                              <MathChemRenderer content={opt} inline />
                            </td>
                            <td className="border border-slate-400 px-2 py-1 text-center font-semibold">
                              {userVal === null ? 'Bỏ trống' : userVal ? 'Đúng' : 'Sai'}
                            </td>
                            <td className="border border-slate-400 px-2 py-1 text-center font-bold">
                              {expectedVal ? 'Đúng' : 'Sai'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : isShort ? (
                  <div className="grid grid-cols-2 gap-2 text-[10.5pt]">
                    <div className="rounded border border-slate-400 bg-slate-50 px-2.5 py-1.5">
                      <div className="text-[9.5pt] font-bold uppercase text-slate-600">
                        Bạn chọn / đã nhập
                      </div>
                      <div className="mt-0.5 font-mono font-bold text-black">
                        {shortEntered || 'Bỏ trống'}
                      </div>
                    </div>
                    <div className="rounded border border-emerald-700 bg-emerald-50/60 px-2.5 py-1.5">
                      <div className="text-[9.5pt] font-bold uppercase text-emerald-900">
                        Đáp án đúng
                      </div>
                      <div className="mt-0.5 font-mono font-bold text-black">
                        {formatShortAnswerKey(question, true)}
                      </div>
                    </div>
                  </div>
                ) : isDropdown ? (
                  <table className="w-full border-collapse border border-slate-400 text-[10.5pt]">
                    <thead>
                      <tr className="bg-slate-100 text-left">
                        <th className="border border-slate-400 px-2 py-1 font-bold">Mục ghép</th>
                        <th className="w-40 border border-slate-400 px-2 py-1 font-bold">
                          Bạn chọn
                        </th>
                        <th className="w-40 border border-slate-400 px-2 py-1 font-bold">
                          Đáp án đúng
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {dropdownItems.map((mItem, mIdx) => {
                        const userChoice = (dropdownPicked[String(mIdx)] ?? '').trim();
                        const itemRight = userChoice === mItem.answer;
                        return (
                          <tr
                            key={mIdx}
                            className={itemRight ? 'bg-emerald-50/40' : 'bg-rose-50/40'}
                          >
                            <td className="border border-slate-400 px-2 py-1 align-top">
                              <MathChemRenderer content={mItem.label} inline />
                            </td>
                            <td className="border border-slate-400 px-2 py-1 font-semibold">
                              {userChoice ? (
                                <MathChemRenderer content={userChoice} inline />
                              ) : (
                                'Bỏ trống'
                              )}
                            </td>
                            <td className="border border-slate-400 px-2 py-1 font-bold">
                              <MathChemRenderer content={mItem.answer} inline />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : isMulti ? (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 text-[10.5pt]">
                    {optionOrder.map((origIdx, dispIdx) => {
                      const isRightOpt = multiExpected.includes(origIdx);
                      const isPicked = multiPicked.includes(origIdx);
                      return (
                        <div
                          key={dispIdx}
                          className={`cambridge-option rounded border px-2.5 py-1.5 ${
                            isRightOpt
                              ? 'border-emerald-700 bg-emerald-50/60'
                              : isPicked
                                ? 'border-rose-700 bg-rose-50/60'
                                : 'border-slate-300 bg-white'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <span className="mr-1 font-mono text-[10pt]">
                                {isPicked ? '☑' : '☐'}
                              </span>
                              <strong className="mr-1">
                                {String.fromCharCode(65 + dispIdx)}.
                              </strong>
                              <MathChemRenderer content={question.options[origIdx]} inline />
                            </div>
                          </div>
                          {(isPicked || isRightOpt) && (
                            <div className="mt-1 flex flex-wrap gap-1.5 text-[9pt] font-bold">
                              {isPicked && (
                                <span className="rounded border border-slate-600 px-1 py-0.2">
                                  [Bạn chọn]
                                </span>
                              )}
                              {isRightOpt && (
                                <span className="rounded border border-emerald-800 px-1 py-0.2 text-emerald-900">
                                  [Đáp án đúng]
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (() => {
                  const optionsHaveVisual = hasVisualInQuestionOptions(question);
                  const useThreeColGrid =
                    (optionsHaveVisual && optionOrder.length === 3) ||
                    (shouldLockOptionShuffle(question) && optionOrder.length === 3);
                  return (
                  <div className={`grid grid-cols-1 gap-1.5 text-[10.5pt] ${useThreeColGrid ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                    {optionOrder.map((origIdx, dispIdx) => {
                      const optImgUrl = getOptionImageUrl(question, origIdx);
                      const isRightOpt = origIdx === question.correct_index;
                      const isPicked = selectedIndex !== null && origIdx === selectedIndex;
                      return (
                        <div
                          key={dispIdx}
                          className={`cambridge-option flex flex-col justify-between rounded border px-2.5 py-1.5 ${
                            isRightOpt
                              ? 'border-emerald-700 bg-emerald-50/60'
                              : isPicked
                                ? 'border-rose-700 bg-rose-50/60'
                                : 'border-slate-300 bg-white'
                          }`}
                        >
                          {optionsHaveVisual ? (
                            <div className="space-y-1.5">
                              <div>
                                <strong className="mr-1">{String.fromCharCode(65 + dispIdx)}.</strong>
                              </div>
                              <div className="flex w-full items-center justify-center">
                                <OptionVisualContent
                                  content={question.options[origIdx]}
                                  imageUrl={optImgUrl}
                                  alt={`Lựa chọn ${String.fromCharCode(65 + dispIdx)}`}
                                  eager
                                />
                              </div>
                            </div>
                          ) : (
                            <div>
                              <strong className="mr-1">{String.fromCharCode(65 + dispIdx)}.</strong>
                              <MathChemRenderer content={question.options[origIdx]} inline />
                            </div>
                          )}
                          {(isPicked || isRightOpt) && (
                            <div className="mt-1 flex flex-wrap gap-1.5 text-[9pt] font-bold">
                              {isPicked && (
                                <span className="rounded border border-slate-600 px-1 py-0.2">
                                  [Bạn chọn]
                                </span>
                              )}
                              {isRightOpt && (
                                <span className="rounded border border-emerald-800 px-1 py-0.2 text-emerald-900">
                                  [Đáp án đúng]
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

                {includeExplanations && question.explanation?.trim() && (
                  <div className="cambridge-explanation mt-2 rounded border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-[10.5pt] leading-relaxed text-slate-900">
                    <strong className="cambridge-label">Giải thích: </strong>
                    <MathChemRenderer content={question.explanation} />
                  </div>
                )}
              </article>
            </React.Fragment>
          );
        })}
      </div>
    </div>,
    document.body,
  );
};
