import React from 'react';
import { AlertTriangle, Filter } from 'lucide-react';
import { OMR_MULTI_OPTION_LABELS, OMR_OPTION_LABELS } from '../../lib/omrSpec';
import type { OmrScanResult } from '../../lib/omrScanner';
import { createEmptyTrueFalseSelection } from '../../lib/scoring';
import type { TrueFalseSelectionTuple } from '../../types/database';

function sanitizeOmrShortInput(raw: string): string {
  const replaced = raw.replace(/\./g, ',');
  let out = '';
  let hasComma = false;
  for (const ch of replaced) {
    if (ch >= '0' && ch <= '9') {
      out += ch;
    } else if (ch === '-' && out.length === 0) {
      out += ch;
    } else if (ch === ',' && !hasComma) {
      hasComma = true;
      out += ch;
    }
    if (out.length >= 4) break;
  }
  return out;
}

interface OmrManualReviewPanelProps {
  scanResult: OmrScanResult;
  answersByQuestionNumber: Record<number, number | null>;
  multiAnswersByQuestionNumber: Record<number, number[]>;
  tfAnswersByQuestionNumber: Record<number, TrueFalseSelectionTuple>;
  shortAnswersByQuestionNumber: Record<number, string>;
  dropdownChoiceIdxByQuestionNumber: Record<number, (number | null)[]>;
  onlyAmbiguousFilter: boolean;
  onToggleOnlyAmbiguousFilter: () => void;
  unresolvedAmbiguousCount: number;
  resolvedAmbiguous: Record<number, boolean>;
  resolvedMulti: Record<number, boolean>;
  resolvedTfSub: Record<string, boolean>;
  resolvedShort: Record<number, boolean>;
  resolvedDropdownSub: Record<string, boolean>;
  isCambridgeExam: boolean;
  onManualSelectAnswer: (questionNumber: number, optIdx: number | null) => void;
  onManualToggleMultiAnswer: (questionNumber: number, optIdx: number) => void;
  onManualSelectTfAnswer: (
    questionNumber: number,
    subIdx: number,
    val: boolean | null,
  ) => void;
  onManualChangeShortAnswer: (questionNumber: number, value: string) => void;
  onManualSelectDropdownChoice: (
    questionNumber: number,
    subIdx: number,
    choiceIdx: number | null,
  ) => void;
}

export const OmrManualReviewPanel: React.FC<OmrManualReviewPanelProps> = ({
  scanResult,
  answersByQuestionNumber,
  multiAnswersByQuestionNumber,
  tfAnswersByQuestionNumber,
  shortAnswersByQuestionNumber,
  dropdownChoiceIdxByQuestionNumber,
  onlyAmbiguousFilter,
  onToggleOnlyAmbiguousFilter,
  unresolvedAmbiguousCount,
  resolvedAmbiguous,
  resolvedMulti,
  resolvedTfSub,
  resolvedShort,
  resolvedDropdownSub,
  isCambridgeExam,
  onManualSelectAnswer,
  onManualToggleMultiAnswer,
  onManualSelectTfAnswer,
  onManualChangeShortAnswer,
  onManualSelectDropdownChoice,
}) => {
  const multiQuestions = scanResult.multiQuestions || [];
  const tfQuestions = scanResult.tfQuestions || [];
  const shortQuestions = scanResult.shortQuestions || [];
  const dropdownQuestions = scanResult.dropdownQuestions || [];

  const isLegacyThreePart = multiQuestions.length === 0 && dropdownQuestions.length === 0;
  const activePartCount =
    (scanResult.questions.length > 0 ? 1 : 0) +
    (multiQuestions.length > 0 ? 1 : 0) +
    (tfQuestions.length > 0 ? 1 : 0) +
    (shortQuestions.length > 0 ? 1 : 0) +
    (dropdownQuestions.length > 0 ? 1 : 0);

  const answeredTotal =
    scanResult.questions.filter((q) => {
      if (q.isMultiSelect) {
        return (multiAnswersByQuestionNumber[q.questionNumber] ?? q.selectedIndices ?? []).length > 0;
      }
      const val = answersByQuestionNumber[q.questionNumber];
      return val !== null && val !== undefined;
    }).length +
    multiQuestions.filter(
      (mQ) => (multiAnswersByQuestionNumber[mQ.questionNumber] ?? mQ.selectedIndices).length > 0,
    ).length +
    tfQuestions.filter((tfQ) => {
      const t = tfAnswersByQuestionNumber[tfQ.questionNumber];
      return t ? t.some((v) => v !== null) : tfQ.answeredSubCount > 0;
    }).length +
    shortQuestions.filter(
      (saQ) =>
        (shortAnswersByQuestionNumber[saQ.questionNumber] ?? saQ.value).trim().length > 0,
    ).length +
    dropdownQuestions.filter((ddQ) => {
      const picked = dropdownChoiceIdxByQuestionNumber[ddQ.questionNumber];
      return picked ? picked.some((v) => v !== null && v !== undefined) : ddQ.answeredSubCount > 0;
    }).length;

  const totalCount =
    scanResult.questions.length +
    multiQuestions.length +
    tfQuestions.length +
    shortQuestions.length +
    dropdownQuestions.length;

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
            Đối chiếu bài tô ({answeredTotal}/{totalCount} câu)
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Bấm chọn A–D, Đ/S hoặc nhập/sửa đáp án trả lời ngắn nếu muốn sửa tay trước khi chốt điểm.
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleOnlyAmbiguousFilter}
          className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
            onlyAmbiguousFilter
              ? 'border-amber-400 bg-amber-100 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
          }`}
        >
          <Filter className="h-3.5 w-3.5" />
          Chỉ câu/ý nghi ngờ ({unresolvedAmbiguousCount})
        </button>
      </div>

      <div className="max-h-[560px] space-y-2 overflow-y-auto pr-1">
        {scanResult.questions.length > 0 && activePartCount > 1 && (
            <div className="px-1 pt-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Phần I — Trắc nghiệm 4 lựa chọn ({scanResult.questions.length} câu)
            </div>
          )}
        {scanResult.questions
          .filter((q) => {
            if (!onlyAmbiguousFilter) return true;
            return q.status === 'ambiguous' && !resolvedAmbiguous[q.questionNumber];
          })
          .map((q) => {
            const chosen = answersByQuestionNumber[q.questionNumber] ?? null;
            const isFlagged = q.status === 'ambiguous' && !resolvedAmbiguous[q.questionNumber];

            return (
              <div
                key={q.questionNumber}
                className={`rounded-2xl border p-3 transition ${
                  isFlagged
                    ? 'border-amber-400 bg-amber-50/80 dark:border-amber-700/80 dark:bg-amber-950/30'
                    : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-7 min-w-9 items-center justify-center rounded-lg bg-white px-2 text-xs font-extrabold text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700">
                      Câu {q.questionNumber}
                    </span>
                    {isFlagged && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        {q.reason || 'Cần xác nhận'}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {OMR_OPTION_LABELS.map((label, optIdx) => {
                      const active = chosen === optIdx;
                      return (
                        <button
                          key={label}
                          type="button"
                          onClick={() => onManualSelectAnswer(q.questionNumber, optIdx)}
                          className={`flex h-8 w-8 items-center justify-center rounded-lg border text-xs font-extrabold transition ${
                            active
                              ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                              : 'border-slate-300 bg-white text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                          title={`Mức tô: ${Math.round(q.scores[optIdx] * 100)}%`}
                        >
                          {label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => onManualSelectAnswer(q.questionNumber, null)}
                      className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                        chosen === null
                          ? 'border-slate-500 bg-slate-700 text-white dark:bg-slate-600'
                          : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                      }`}
                    >
                      Trống
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

        {multiQuestions.length > 0 && (
          <div className="px-1 pt-2 text-[11px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            {activePartCount > 1 ? 'Phần II — ' : ''}
            Chọn nhiều đáp án ({multiQuestions.length} câu)
          </div>
        )}
        {multiQuestions
          .filter((mQ) => {
            if (!onlyAmbiguousFilter) return true;
            return mQ.status === 'ambiguous' && !resolvedMulti[mQ.questionNumber];
          })
          .map((mQ) => {
            const chosenIndices =
              multiAnswersByQuestionNumber[mQ.questionNumber] ?? mQ.selectedIndices ?? [];
            const isFlagged = mQ.status === 'ambiguous' && !resolvedMulti[mQ.questionNumber];
            const labels = OMR_MULTI_OPTION_LABELS.slice(0, mQ.optionCount);

            return (
              <div
                key={`ms-${mQ.questionNumber}`}
                className={`rounded-2xl border p-3 transition ${
                  isFlagged
                    ? 'border-amber-400 bg-amber-50/80 dark:border-amber-700/80 dark:bg-amber-950/30'
                    : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-7 min-w-9 items-center justify-center rounded-lg bg-white px-2 text-xs font-extrabold text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700">
                      Câu {mQ.questionNumber}
                    </span>
                    <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                      Chọn nhiều ({labels[0]}–{labels[labels.length - 1]})
                    </span>
                    {isFlagged && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        {mQ.reason || 'Cần xác nhận'}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {labels.map((lbl, optIdx) => {
                      const active = chosenIndices.includes(optIdx);
                      return (
                        <button
                          key={lbl}
                          type="button"
                          onClick={() => onManualToggleMultiAnswer(mQ.questionNumber, optIdx)}
                          className={`h-8 w-8 rounded-lg text-xs font-extrabold transition ${
                            active
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          {lbl}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}

        {tfQuestions.length > 0 && (
          <div className="px-1 pt-2 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {activePartCount > 1 ? (isLegacyThreePart ? 'Phần II — ' : 'Phần III — ') : ''}
            Trắc nghiệm Đúng / Sai ({tfQuestions.length} câu)
          </div>
        )}
        {(scanResult.tfQuestions || [])
          .filter((tfQ) => {
            if (!onlyAmbiguousFilter) return true;
            return tfQ.subItems.some(
              (sub) =>
                sub.status === 'ambiguous' &&
                !resolvedTfSub[`${tfQ.questionNumber}-${sub.subIndex}`],
            );
          })
          .map((tfQ) => {
            const subTotal = tfQ.subItems.length;
            const tuple =
              tfAnswersByQuestionNumber[tfQ.questionNumber] ??
              createEmptyTrueFalseSelection(subTotal);
            const answeredInQ = tuple.slice(0, subTotal).filter((v) => v !== null).length;
            const anyUnresolved = tfQ.subItems.some(
              (sub) =>
                sub.status === 'ambiguous' &&
                !resolvedTfSub[`${tfQ.questionNumber}-${sub.subIndex}`],
            );
            const tfTrueLbl = isCambridgeExam ? 'T' : 'Đ';
            const tfFalseLbl = isCambridgeExam ? 'F' : 'S';

            return (
              <div
                key={`tf-${tfQ.questionNumber}`}
                className={`space-y-2 rounded-2xl border p-3 transition ${
                  anyUnresolved
                    ? 'border-amber-400 bg-amber-50/80 dark:border-amber-700/80 dark:bg-amber-950/30'
                    : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex h-7 items-center rounded-lg bg-white px-2.5 text-xs font-extrabold text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700">
                    Câu {tfQ.questionNumber} (Đúng/Sai {subTotal} ý)
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {answeredInQ}/{subTotal} ý
                  </span>
                </div>

                <div className="grid gap-1.5 sm:grid-cols-2">
                  {tfQ.subItems.map((sub) => {
                    const subVal = tuple[sub.subIndex];
                    const subFlagged =
                      sub.status === 'ambiguous' &&
                      !resolvedTfSub[`${tfQ.questionNumber}-${sub.subIndex}`];
                    return (
                      <div
                        key={`tf-${tfQ.questionNumber}-${sub.label}`}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 ${
                          subFlagged
                            ? 'border-amber-400 bg-amber-100/70 dark:border-amber-700 dark:bg-amber-950/50'
                            : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                            {sub.label})
                          </span>
                          {subFlagged && (
                            <span
                              title={sub.reason || 'Cần kiểm tra lại'}
                              className="inline-flex items-center gap-0.5 truncate text-[10px] font-bold text-amber-700 dark:text-amber-300"
                            >
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                              Kiểm tra
                            </span>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onManualSelectTfAnswer(tfQ.questionNumber, sub.subIndex, true)
                            }
                            title={`Mức tô ${tfTrueLbl}: ${Math.round(sub.scores[0] * 100)}%`}
                            className={`flex h-7 w-7 items-center justify-center rounded-lg border text-xs font-extrabold transition ${
                              subVal === true
                                ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                                : 'border-slate-300 bg-white text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                            }`}
                          >
                            {tfTrueLbl}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onManualSelectTfAnswer(tfQ.questionNumber, sub.subIndex, false)
                            }
                            title={`Mức tô ${tfFalseLbl}: ${Math.round(sub.scores[1] * 100)}%`}
                            className={`flex h-7 w-7 items-center justify-center rounded-lg border text-xs font-extrabold transition ${
                              subVal === false
                                ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                                : 'border-slate-300 bg-white text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                            }`}
                          >
                            {tfFalseLbl}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onManualSelectTfAnswer(tfQ.questionNumber, sub.subIndex, null)
                            }
                            className={`rounded-lg border px-1.5 py-1 text-[10px] font-semibold transition ${
                              subVal === null
                                ? 'border-slate-500 bg-slate-700 text-white dark:bg-slate-600'
                                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400'
                            }`}
                          >
                            Trống
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

        {(scanResult.shortQuestions?.length ?? 0) > 0 && (
          <div className="px-1 pt-2 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {activePartCount > 1 ? (isLegacyThreePart ? 'Phần III — ' : 'Phần IV — ') : ''}
            Trắc nghiệm trả lời ngắn ({scanResult.shortQuestions.length} câu)
          </div>
        )}
        {(scanResult.shortQuestions || [])
          .filter((saQ) => {
            if (!onlyAmbiguousFilter) return true;
            return saQ.hasAmbiguous && !resolvedShort[saQ.questionNumber];
          })
          .map((saQ) => {
            const val =
              shortAnswersByQuestionNumber[saQ.questionNumber] !== undefined
                ? shortAnswersByQuestionNumber[saQ.questionNumber]
                : saQ.value;
            const isFlagged = saQ.hasAmbiguous && !resolvedShort[saQ.questionNumber];

            return (
              <div
                key={`sa-${saQ.questionNumber}`}
                className={`space-y-2 rounded-2xl border p-3 transition ${
                  isFlagged
                    ? 'border-amber-400 bg-amber-50/80 dark:border-amber-700/80 dark:bg-amber-950/30'
                    : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="inline-flex h-7 items-center rounded-lg bg-white px-2.5 text-xs font-extrabold text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700">
                      Câu {saQ.questionNumber} (Trả lời ngắn)
                    </span>
                    {isFlagged && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        {saQ.reason || 'Tô lỗi cần kiểm tra'}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={val}
                      maxLength={4}
                      placeholder="Trống"
                      onChange={(e) =>
                        onManualChangeShortAnswer(
                          saQ.questionNumber,
                          sanitizeOmrShortInput(e.target.value),
                        )
                      }
                      className="h-8 w-24 rounded-lg border border-slate-300 bg-white px-2.5 text-center font-mono text-sm font-bold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => onManualChangeShortAnswer(saQ.questionNumber, '')}
                      className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                        !val.trim()
                          ? 'border-slate-500 bg-slate-700 text-white dark:bg-slate-600'
                          : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                      }`}
                    >
                      Trống
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Đọc 4 cột:</span>
                  {saQ.columns.map((c) => {
                    const isManuallyEdited =
                      Boolean(resolvedShort[saQ.questionNumber]) || val !== saQ.value;
                    const displayChar = isManuallyEdited
                      ? val[c.colIndex] || null
                      : c.selectedChar;
                    const isColGap = !isManuallyEdited && saQ.skippedMiddleCols.includes(c.colIndex);
                    const isColBad =
                      (!isManuallyEdited && c.status === 'ambiguous') || isColGap;
                    const isColFilled = isManuallyEdited
                      ? displayChar !== null
                      : c.status === 'filled';
                    return (
                      <span
                        key={c.colIndex}
                        title={
                          isManuallyEdited
                            ? `Cột ${c.colIndex + 1}: ${displayChar ?? 'Trống'}`
                            : c.reason || (isColGap ? 'Bỏ trống cột giữa' : '')
                        }
                        className={`inline-flex h-6 min-w-6 items-center justify-center rounded border px-1 font-mono font-bold ${
                          isColBad
                            ? 'border-amber-400 bg-amber-100 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200'
                            : isColFilled
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : 'border-slate-200 bg-white text-slate-400 dark:border-slate-700 dark:bg-slate-900'
                        }`}
                      >
                        {displayChar ?? '·'}
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}

        {dropdownQuestions.length > 0 && (
          <div className="px-1 pt-2 text-[11px] font-extrabold uppercase tracking-wider text-teal-700 dark:text-teal-300">
            {activePartCount > 1 ? 'Phần V — ' : ''}
            Ghép nối / Dropdown ({dropdownQuestions.length} câu)
          </div>
        )}
        {dropdownQuestions
          .filter((ddQ) => {
            if (!onlyAmbiguousFilter) return true;
            return ddQ.subItems.some(
              (sub) =>
                sub.status === 'ambiguous' &&
                !resolvedDropdownSub[`${ddQ.questionNumber}-${sub.subIndex}`],
            );
          })
          .map((ddQ) => {
            const pickedArr =
              dropdownChoiceIdxByQuestionNumber[ddQ.questionNumber] ??
              ddQ.subItems.map((s) => s.selectedChoiceIndex);
            const answeredInQ = pickedArr.filter((v) => v !== null && v !== undefined).length;
            const anyUnresolved = ddQ.subItems.some(
              (sub) =>
                sub.status === 'ambiguous' &&
                !resolvedDropdownSub[`${ddQ.questionNumber}-${sub.subIndex}`],
            );

            return (
              <div
                key={`dd-${ddQ.questionNumber}`}
                className={`space-y-2 rounded-2xl border p-3 transition ${
                  anyUnresolved
                    ? 'border-amber-400 bg-amber-50/80 dark:border-amber-700/80 dark:bg-amber-950/30'
                    : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex h-7 items-center rounded-lg bg-white px-2.5 text-xs font-extrabold text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700">
                    Câu {ddQ.questionNumber} (Ghép {ddQ.subItems.length} ý)
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Đã tô {answeredInQ}/{ddQ.subItems.length} ý
                  </span>
                </div>

                <div className="space-y-1.5">
                  {ddQ.subItems.map((sub) => {
                    const chosenIdx = pickedArr[sub.subIndex] ?? null;
                    const isSubFlagged =
                      sub.status === 'ambiguous' &&
                      !resolvedDropdownSub[`${ddQ.questionNumber}-${sub.subIndex}`];
                    const numChoices = sub.scores.length || 5;

                    return (
                      <div
                        key={`dd-${ddQ.questionNumber}-${sub.subIndex}`}
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 ${
                          isSubFlagged
                            ? 'border-amber-300 bg-amber-100/70 dark:border-amber-700 dark:bg-amber-950/50'
                            : 'border-slate-200/80 bg-white/80 dark:border-slate-800 dark:bg-slate-900/60'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                            Ý {sub.label})
                          </span>
                          {isSubFlagged && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                              {sub.reason || 'Nghi ngờ'}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1">
                          {Array.from({ length: numChoices }, (_, cIdx) => {
                            const active = chosenIdx === cIdx;
                            return (
                              <button
                                key={cIdx}
                                type="button"
                                onClick={() =>
                                  onManualSelectDropdownChoice(
                                    ddQ.questionNumber,
                                    sub.subIndex,
                                    active ? null : cIdx,
                                  )
                                }
                                className={`h-7 w-7 rounded-lg text-[11px] font-extrabold transition ${
                                  active
                                    ? 'bg-teal-600 text-white shadow-xs'
                                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                                }`}
                              >
                                {cIdx + 1}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
};
