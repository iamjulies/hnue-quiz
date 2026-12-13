import React from 'react';
import { AlertTriangle, Filter } from 'lucide-react';
import { OMR_OPTION_LABELS } from '../../lib/omrSpec';
import type { OmrScanResult } from '../../lib/omrScanner';
import { createEmptyTrueFalseSelection } from '../../lib/scoring';
import type { TrueFalseSelectionTuple } from '../../types/database';

interface OmrManualReviewPanelProps {
  scanResult: OmrScanResult;
  answersByQuestionNumber: Record<number, number | null>;
  tfAnswersByQuestionNumber: Record<number, TrueFalseSelectionTuple>;
  shortAnswersByQuestionNumber: Record<number, string>;
  onlyAmbiguousFilter: boolean;
  onToggleOnlyAmbiguousFilter: () => void;
  unresolvedAmbiguousCount: number;
  resolvedAmbiguous: Record<number, boolean>;
  resolvedTfSub: Record<string, boolean>;
  resolvedShort: Record<number, boolean>;
  isCambridgeExam: boolean;
  onManualSelectAnswer: (questionNumber: number, optIdx: number | null) => void;
  onManualSelectTfAnswer: (
    questionNumber: number,
    subIdx: number,
    val: boolean | null,
  ) => void;
  onManualChangeShortAnswer: (questionNumber: number, value: string) => void;
}

export const OmrManualReviewPanel: React.FC<OmrManualReviewPanelProps> = ({
  scanResult,
  answersByQuestionNumber,
  tfAnswersByQuestionNumber,
  shortAnswersByQuestionNumber,
  onlyAmbiguousFilter,
  onToggleOnlyAmbiguousFilter,
  unresolvedAmbiguousCount,
  resolvedAmbiguous,
  resolvedTfSub,
  resolvedShort,
  isCambridgeExam,
  onManualSelectAnswer,
  onManualSelectTfAnswer,
  onManualChangeShortAnswer,
}) => {
  const answeredTotal =
    Object.values(answersByQuestionNumber).filter((v) => v !== null && v !== undefined).length +
    (scanResult.tfQuestions || []).filter((tfQ) => {
      const t = tfAnswersByQuestionNumber[tfQ.questionNumber];
      return t ? t.some((v) => v !== null) : tfQ.answeredSubCount > 0;
    }).length +
    (scanResult.shortQuestions || []).filter(
      (saQ) =>
        (shortAnswersByQuestionNumber[saQ.questionNumber] ?? saQ.value).trim().length > 0,
    ).length;

  const totalCount =
    scanResult.questions.length +
    (scanResult.tfQuestions?.length ?? 0) +
    (scanResult.shortQuestions?.length ?? 0);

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
        {scanResult.questions.length > 0 &&
          ((scanResult.tfQuestions?.length ?? 0) > 0 ||
            (scanResult.shortQuestions?.length ?? 0) > 0) && (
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

        {(scanResult.tfQuestions?.length ?? 0) > 0 && (
          <div className="px-1 pt-2 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {scanResult.questions.length > 0 ? 'Phần II — ' : ''}
            Trắc nghiệm Đúng / Sai ({scanResult.tfQuestions.length} câu)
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
            {scanResult.questions.length > 0 || (scanResult.tfQuestions?.length ?? 0) > 0
              ? (scanResult.tfQuestions?.length ?? 0) > 0
                ? 'Phần III — '
                : 'Phần II — '
              : ''}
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
                      maxLength={12}
                      placeholder="Trống"
                      onChange={(e) =>
                        onManualChangeShortAnswer(saQ.questionNumber, e.target.value)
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
                    const isColGap = saQ.skippedMiddleCols.includes(c.colIndex);
                    const isColBad = c.status === 'ambiguous' || isColGap;
                    return (
                      <span
                        key={c.colIndex}
                        title={c.reason || (isColGap ? 'Bỏ trống cột giữa' : '')}
                        className={`inline-flex h-6 min-w-6 items-center justify-center rounded border px-1 font-mono font-bold ${
                          isColBad
                            ? 'border-amber-400 bg-amber-100 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200'
                            : c.status === 'filled'
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : 'border-slate-200 bg-white text-slate-400 dark:border-slate-700 dark:bg-slate-900'
                        }`}
                      >
                        {c.selectedChar ?? '·'}
                      </span>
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
