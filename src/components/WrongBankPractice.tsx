import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, RotateCcw, Sparkles, XCircle } from 'lucide-react';
import type { Question, TrueFalseSelectionTuple } from '../types/database';
import {
  buildSharedDropdownChoices,
  createEmptyTrueFalseSelection,
  evaluateQuestionResult,
  formatShortAnswerKey,
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedTrueFalseAnswers,
  getOptionImageUrl,
  getTrueFalseSubLabel,
  hasVisualInQuestionOptions,
  isDropdownMatchQuestion,
  isEducationPsychCourseContext,
  isMultiSelectQuestion,
  isShortAnswerQuestion,
  isTextShortAnswerQuestion,
  isTrueFalseQuestion,
  normalizeTrueFalseSelection,
  sanitizeShortAnswerInput,
  shouldLockOptionShuffle,
} from '../lib/scoring';
import { CustomSelect } from './CustomSelect';
import { MathChemRenderer } from './MathChemRenderer';
import { OptionVisualContent } from './quiz/OptionVisualContent';

export interface WrongBankPracticeItem {
  question: Question;
  quizTitle: string;
  quizId: string;
  courseCode?: string;
  courseName?: string;
}

interface PreparedWrongPracticeItem extends WrongBankPracticeItem {
  optionOrder: number[];
}

interface WrongBankPracticeProps {
  items: WrongBankPracticeItem[];
  onMastered: (questionId: string) => Promise<void> | void;
  onClose: () => void;
}

function shuffleArr<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const WrongBankPractice: React.FC<WrongBankPracticeProps> = ({
  items,
  onMastered,
  onClose,
}) => {
  const sessionItems = useMemo<PreparedWrongPracticeItem[]>(() => {
    return shuffleArr(items).map((entry) => {
      const indices = entry.question.options.map((_, idx) => idx);
      const keepOrder =
        isTrueFalseQuestion(entry.question) ||
        isShortAnswerQuestion(entry.question) ||
        isDropdownMatchQuestion(entry.question);
      return {
        ...entry,
        optionOrder: keepOrder ? indices : shuffleArr(indices),
      };
    });
  }, [items]);

  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [tfAnswers, setTfAnswers] = useState<Record<string, TrueFalseSelectionTuple>>({});
  const [checkedTfIds, setCheckedTfIds] = useState<Record<string, boolean>>({});
  const [shortAnswers, setShortAnswers] = useState<Record<string, string>>({});
  const [checkedShortIds, setCheckedShortIds] = useState<Record<string, boolean>>({});
  const [multiAnswers, setMultiAnswers] = useState<Record<string, number[]>>({});
  const [checkedMultiIds, setCheckedMultiIds] = useState<Record<string, boolean>>({});
  const [dropdownAnswers, setDropdownAnswers] = useState<Record<string, Record<string, string>>>({});
  const [checkedDropdownIds, setCheckedDropdownIds] = useState<Record<string, boolean>>({});
  const [masteredIds, setMasteredIds] = useState<Set<string>>(() => new Set());
  const [completed, setCompleted] = useState(false);

  if (sessionItems.length === 0) {
    return null;
  }

  const total = sessionItems.length;
  const activeItem = sessionItems[currentIdx];
  const activeQ = activeItem.question;
  const activeIsTf = isTrueFalseQuestion(activeQ);
  const activeIsShort = isShortAnswerQuestion(activeQ);
  const activeIsMulti = isMultiSelectQuestion(activeQ);
  const activeIsDropdown = isDropdownMatchQuestion(activeQ);
  const pickedOrig = answers[activeQ.id];
  const activeTfPicked = normalizeTrueFalseSelection(tfAnswers[activeQ.id], activeQ.options.length);
  const activeTfExpected = getNormalizedTrueFalseAnswers(activeQ);
  const activeShortText = shortAnswers[activeQ.id] ?? '';
  const activeMultiPicked = multiAnswers[activeQ.id] ?? [];
  const activeMultiExpected = getNormalizedCorrectIndices(activeQ);
  const activeDropdownPicked = dropdownAnswers[activeQ.id] ?? {};
  const activeDropdownItems = getNormalizedMatchItems(activeQ);
  const activeIsEdPsych = isEducationPsychCourseContext({
    courseCode: activeItem.courseCode,
    courseName: activeItem.courseName,
    title: activeItem.quizTitle,
  });
  const activeEval = evaluateQuestionResult(
    activeQ,
    {
      selectedIndex: pickedOrig ?? null,
      selectedIndices: activeMultiPicked,
      tfSelected: activeTfPicked,
      shortAnswerText: activeShortText,
      matchAnswers: activeDropdownPicked,
    },
    { isEducationPsych: activeIsEdPsych },
  );
  const isAnswered = activeIsTf
    ? Boolean(checkedTfIds[activeQ.id])
    : activeIsShort
      ? Boolean(checkedShortIds[activeQ.id])
      : activeIsMulti
        ? Boolean(checkedMultiIds[activeQ.id])
        : activeIsDropdown
          ? Boolean(checkedDropdownIds[activeQ.id])
          : pickedOrig !== undefined;
  const isRight = isAnswered && activeEval.isFullyCorrect;

  const answeredCount = sessionItems.filter((item) => {
    if (isTrueFalseQuestion(item.question)) return Boolean(checkedTfIds[item.question.id]);
    if (isShortAnswerQuestion(item.question)) return Boolean(checkedShortIds[item.question.id]);
    if (isMultiSelectQuestion(item.question)) return Boolean(checkedMultiIds[item.question.id]);
    if (isDropdownMatchQuestion(item.question)) return Boolean(checkedDropdownIds[item.question.id]);
    return answers[item.question.id] !== undefined;
  }).length;
  const masteredCount = masteredIds.size;

  const handlePickOption = (origIdx: number) => {
    if (isAnswered) return;
    setAnswers((prev) => ({ ...prev, [activeQ.id]: origIdx }));
    if (origIdx === activeQ.correct_index && !masteredIds.has(activeQ.id)) {
      setMasteredIds((prev) => {
        const next = new Set(prev);
        next.add(activeQ.id);
        return next;
      });
      void onMastered(activeQ.id);
    }
  };

  const handleToggleTfSub = (subIdx: number, val: boolean) => {
    if (isAnswered) return;
    setTfAnswers((prev) => {
      const curr = prev[activeQ.id]
        ? normalizeTrueFalseSelection(prev[activeQ.id], activeQ.options.length)
        : createEmptyTrueFalseSelection(activeQ.options.length);
      curr[subIdx] = curr[subIdx] === val ? null : val;
      return { ...prev, [activeQ.id]: curr as TrueFalseSelectionTuple };
    });
  };

  const handleCheckTf = () => {
    if (isAnswered || !activeEval.isAnsweredAny) return;
    setCheckedTfIds((prev) => ({ ...prev, [activeQ.id]: true }));
    if (activeEval.isFullyCorrect && !masteredIds.has(activeQ.id)) {
      setMasteredIds((prev) => {
        const next = new Set(prev);
        next.add(activeQ.id);
        return next;
      });
      void onMastered(activeQ.id);
    }
  };

  const handleCheckShort = () => {
    if (isAnswered || !activeShortText.trim()) return;
    setCheckedShortIds((prev) => ({ ...prev, [activeQ.id]: true }));
    if (activeEval.isFullyCorrect && !masteredIds.has(activeQ.id)) {
      setMasteredIds((prev) => {
        const next = new Set(prev);
        next.add(activeQ.id);
        return next;
      });
      void onMastered(activeQ.id);
    }
  };

  if (completed) {
    const remainingWrong = total - masteredCount;
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-xs sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
          <Sparkles className="h-6 w-6" />
        </div>
        <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
          Hoàn thành phiên ôn câu hay sai!
        </h3>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
          Bạn trả lời đúng <strong className="text-emerald-600">{masteredCount}/{total}</strong> câu
          {masteredCount > 0
            ? ` — đã tự động gỡ ${masteredCount} câu khỏi Ngân hàng câu sai.`
            : '.'}
        </p>
        {remainingWrong > 0 && (
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Còn {remainingWrong} câu chưa đúng vẫn được giữ lại để bạn ôn tiếp.
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-indigo-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Quay lại Ngân hàng câu sai
          </button>
        </div>
      </div>
    );
  }

  const pct = Math.round(((currentIdx + 1) / total) * 100);

  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-indigo-200/80 bg-white p-5 shadow-xs sm:p-6 dark:border-indigo-900/60 dark:bg-slate-900">
        {/* Top bar */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-extrabold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              Ôn câu sai • Câu {currentIdx + 1}/{total}
            </span>
            {activeItem.courseCode && (
              <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {activeItem.courseCode}
              </span>
            )}
            <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
              Từ đề: {activeItem.quizTitle}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              Đã gỡ: {masteredCount} câu
            </span>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Thoát ôn tập
            </button>
          </div>
        </div>

        {/* Progress bar */}
        <div className="mb-5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>

        {activeQ.passage?.trim() && (
          <div className="mb-4 rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-4 text-sm leading-relaxed text-slate-800 dark:border-indigo-900/60 dark:bg-indigo-950/20 dark:text-slate-200">
            <MathChemRenderer content={activeQ.passage.trim()} />
          </div>
        )}

        <div className="mb-5 text-base font-semibold text-slate-900 dark:text-white">
          <MathChemRenderer content={activeQ.content} />
        </div>

        {activeIsShort ? (() => {
          const isTextShort = isTextShortAnswerQuestion(activeQ);
          const handleShortInputVal = (rawVal: string) =>
            isTextShort
              ? rawVal.replace(/[\r\n]+/g, ' ').slice(0, 60)
              : sanitizeShortAnswerInput(rawVal);

          return (
          <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                type="text"
                inputMode={isTextShort ? 'text' : 'decimal'}
                maxLength={isTextShort ? 60 : 4}
                disabled={isAnswered}
                value={activeShortText}
                onChange={(e) =>
                  setShortAnswers((prev) => ({
                    ...prev,
                    [activeQ.id]: handleShortInputVal(e.target.value),
                  }))
                }
                onPaste={(e) => {
                  e.preventDefault();
                  const pasted = e.clipboardData.getData('text');
                  setShortAnswers((prev) => ({
                    ...prev,
                    [activeQ.id]: handleShortInputVal(pasted),
                  }));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !isAnswered && activeShortText.trim()) {
                    e.preventDefault();
                    handleCheckShort();
                  }
                }}
                placeholder={
                  isTextShort
                    ? 'Nhập từ, số, ngày hoặc giờ (VD: library, Tuesday, 5.30)...'
                    : 'Nhập đáp số (VD: -2,5 hoặc 0,25)...'
                }
                className={`w-full min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-base font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white disabled:opacity-75 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 ${
                  isTextShort ? '' : 'font-mono tabular-nums'
                }`}
              />
              {!isAnswered && (
                <button
                  type="button"
                  disabled={!activeShortText.trim()}
                  onClick={handleCheckShort}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Kiểm tra
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {isTextShort
                ? 'Điền 1–2 từ tiếng Anh, con số, ngày tháng hoặc giờ bạn nghe được (không phân biệt hoa/thường).'
                : <>Chỉ điền số nguyên hoặc số thập phân (dùng dấu <code>,</code> hoặc <code>.</code>), không ghi phân số hay đơn vị.</>}
            </p>
            {isAnswered && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 px-3.5 py-2.5 text-xs font-bold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/35 dark:text-emerald-200">
                Đáp án chuẩn:{' '}
                <span className="font-mono text-sm">
                  {formatShortAnswerKey(activeQ, true)}
                </span>
              </div>
            )}
          </div>
          );
        })() : activeIsDropdown ? (
          (() => {
            const sharedChoices = buildSharedDropdownChoices(activeDropdownItems, activeQ.id);
            return (
          <div className="space-y-2.5">
            {activeDropdownItems.map((item, mIdx) => {
              const pickedVal = activeDropdownPicked[String(mIdx)] ?? '';
              const subRight = isAnswered && pickedVal === item.answer;
              const rowChoices = sharedChoices.length > 0 ? sharedChoices : item.choices;
              return (
                <div
                  key={mIdx}
                  className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border p-3 text-sm ${
                    isAnswered
                      ? subRight
                        ? 'border-emerald-400 bg-emerald-50/70 dark:border-emerald-700 dark:bg-emerald-950/30'
                        : 'border-rose-400 bg-rose-50/60 dark:border-rose-700 dark:bg-rose-950/30'
                      : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/60'
                  }`}
                >
                  <div className="min-w-0 flex-1 font-medium">
                    <MathChemRenderer content={item.label} inline />
                    {isAnswered && !subRight && (
                      <span className="ml-2 inline-block rounded bg-emerald-600 px-1.5 py-0.5 text-[11px] font-bold text-white">
                        Đáp án: {item.answer}
                      </span>
                    )}
                  </div>
                  <div className="w-full sm:w-56">
                    <CustomSelect<string>
                      value={pickedVal}
                      disabled={isAnswered}
                      onChange={(val) =>
                        setDropdownAnswers((prev) => ({
                          ...prev,
                          [activeQ.id]: { ...(prev[activeQ.id] ?? {}), [String(mIdx)]: val },
                        }))
                      }
                      placeholder="-- Chọn đáp án --"
                      options={rowChoices.map((c) => ({ value: c, label: c }))}
                      size="sm"
                      renderMath
                    />
                  </div>
                </div>
              );
            })}
            {!isAnswered && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={!activeEval.isAnsweredComplete}
                  onClick={() => {
                    setCheckedDropdownIds((prev) => ({ ...prev, [activeQ.id]: true }));
                    if (activeEval.isFullyCorrect && !masteredIds.has(activeQ.id)) {
                      setMasteredIds((prev) => new Set(prev).add(activeQ.id));
                      void onMastered(activeQ.id);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Kiểm tra
                </button>
              </div>
            )}
          </div>
            );
          })()
        ) : activeIsMulti ? (
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-amber-700 dark:text-amber-300">
              Chọn tất cả các đáp án đúng:
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {activeItem.optionOrder.map((origIdx, dispIdx) => {
                const isSelected = activeMultiPicked.includes(origIdx);
                const isCorrectOpt = activeMultiExpected.includes(origIdx);
                let cls =
                  'border-slate-200 bg-slate-50/70 hover:border-amber-300 dark:border-slate-800 dark:bg-slate-950/60';
                if (isAnswered) {
                  if (isCorrectOpt) {
                    cls = 'border-emerald-500 bg-emerald-50/80 dark:border-emerald-700 dark:bg-emerald-950/35';
                  } else if (isSelected) {
                    cls = 'border-rose-500 bg-rose-50/80 dark:border-rose-700 dark:bg-rose-950/35';
                  }
                } else if (isSelected) {
                  cls = 'border-amber-500 bg-amber-50/70 dark:border-amber-700 dark:bg-amber-950/30';
                }
                return (
                  <button
                    key={origIdx}
                    type="button"
                    disabled={isAnswered}
                    onClick={() => {
                      if (isAnswered) return;
                      setMultiAnswers((prev) => {
                        const curr = new Set(prev[activeQ.id] ?? []);
                        if (curr.has(origIdx)) curr.delete(origIdx);
                        else curr.add(origIdx);
                        return { ...prev, [activeQ.id]: Array.from(curr).sort((a, b) => a - b) };
                      });
                    }}
                    className={`flex items-start gap-2.5 rounded-xl border p-3 text-left text-sm transition ${cls}`}
                  >
                    <span className="mt-0.5 font-mono text-sm">
                      {isSelected ? '☑' : '☐'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <strong className="mr-1.5">{String.fromCharCode(65 + dispIdx)}.</strong>
                      <MathChemRenderer content={activeQ.options[origIdx] ?? ''} inline />
                    </div>
                  </button>
                );
              })}
            </div>
            {!isAnswered && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={activeMultiPicked.length === 0}
                  onClick={() => {
                    setCheckedMultiIds((prev) => ({ ...prev, [activeQ.id]: true }));
                    if (activeEval.isFullyCorrect && !masteredIds.has(activeQ.id)) {
                      setMasteredIds((prev) => new Set(prev).add(activeQ.id));
                      void onMastered(activeQ.id);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Kiểm tra
                </button>
              </div>
            )}
          </div>
        ) : activeIsTf ? (
          <div className="space-y-2.5">
            {activeQ.options.map((stmt, subIdx) => {
              const pickedVal = activeTfPicked[subIdx];
              const expectedVal = activeTfExpected[subIdx];
              const subRight = isAnswered && pickedVal !== null && pickedVal === expectedVal;

              return (
                <div
                  key={subIdx}
                  className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border p-3.5 text-sm ${
                    isAnswered
                      ? subRight
                        ? 'border-emerald-400 bg-emerald-50/70 dark:border-emerald-700 dark:bg-emerald-950/30'
                        : 'border-rose-400 bg-rose-50/60 dark:border-rose-700 dark:bg-rose-950/30'
                      : pickedVal !== null
                        ? 'border-indigo-300 bg-indigo-50/40 dark:border-indigo-700 dark:bg-indigo-950/25'
                        : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/60'
                  }`}
                >
                  <div className="min-w-0 flex-1 leading-relaxed">
                    <strong className="mr-1.5 text-indigo-700 dark:text-indigo-300">
                      {getTrueFalseSubLabel(subIdx)})
                    </strong>
                    <MathChemRenderer content={stmt} inline />
                    {isAnswered && !subRight && (
                      <span className="ml-2 inline-block rounded bg-emerald-600 px-1.5 py-0.5 text-[11px] font-bold text-white">
                        Đáp án: {expectedVal ? 'Đúng' : 'Sai'}
                      </span>
                    )}
                  </div>
                  <div className="inline-flex shrink-0 overflow-hidden rounded-xl border border-slate-200 text-xs font-bold dark:border-slate-700">
                    {[
                      { val: true, label: 'Đúng' },
                      { val: false, label: 'Sai' },
                    ].map((btn) => {
                      const selected = pickedVal === btn.val;
                      let cls =
                        'bg-white text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300';
                      if (isAnswered) {
                        if (expectedVal === btn.val) cls = 'bg-emerald-600 text-white';
                        else if (selected) cls = 'bg-rose-600 text-white';
                      } else if (selected) {
                        cls = btn.val ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white';
                      }
                      return (
                        <button
                          key={btn.label}
                          type="button"
                          disabled={isAnswered}
                          onClick={() => handleToggleTfSub(subIdx, btn.val)}
                          className={`px-3 py-1.5 transition ${cls}`}
                        >
                          {btn.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {!isAnswered && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={!activeEval.isAnsweredAny}
                  onClick={handleCheckTf}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Kiểm tra câu này
                </button>
              </div>
            )}
          </div>
        ) : (() => {
          const optionsHaveVisual = hasVisualInQuestionOptions(activeQ);
          const useThreeColGrid =
            (optionsHaveVisual && activeItem.optionOrder.length === 3) ||
            (shouldLockOptionShuffle(activeQ) && activeItem.optionOrder.length === 3);
          return (
          <div className={`grid grid-cols-1 gap-2.5 ${useThreeColGrid ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
            {activeItem.optionOrder.map((origIdx, dispIdx) => {
              const optImgUrl = getOptionImageUrl(activeQ, origIdx);
              const isPicked = pickedOrig === origIdx;
              const isCorrectOpt = origIdx === activeQ.correct_index;

              let cls =
                'border-slate-200 bg-slate-50/60 hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-indigo-500';
              if (isAnswered) {
                if (isCorrectOpt) {
                  cls =
                    'border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100';
                } else if (isPicked) {
                  cls =
                    'border-rose-500 bg-rose-50 text-rose-950 dark:bg-rose-950/40 dark:text-rose-100';
                } else {
                  cls = 'border-slate-200 bg-slate-50/40 opacity-75 dark:border-slate-800 dark:bg-slate-950/40';
                }
              }

              if (optionsHaveVisual) {
                return (
                  <button
                    key={origIdx}
                    type="button"
                    disabled={isAnswered}
                    onClick={() => handlePickOption(origIdx)}
                    className={`flex min-w-0 flex-col gap-1.5 rounded-xl border p-3 text-left text-sm leading-relaxed transition ${cls}`}
                  >
                    <div>
                      <strong>{String.fromCharCode(65 + dispIdx)}.</strong>
                    </div>
                    <div className="flex w-full flex-1 items-center justify-center">
                      <OptionVisualContent
                        content={activeQ.options[origIdx]}
                        imageUrl={optImgUrl}
                        alt={`Lựa chọn ${String.fromCharCode(65 + dispIdx)}`}
                      />
                    </div>
                  </button>
                );
              }

              return (
                <button
                  key={origIdx}
                  type="button"
                  disabled={isAnswered}
                  onClick={() => handlePickOption(origIdx)}
                  className={`min-w-0 rounded-xl border p-3.5 text-left text-sm leading-relaxed transition ${cls}`}
                >
                  <strong className="mr-1.5">{String.fromCharCode(65 + dispIdx)}.</strong>
                  <MathChemRenderer content={activeQ.options[origIdx]} inline />
                </button>
              );
            })}
          </div>
          );
        })()}

        {isAnswered && (
          <div className="mt-4 space-y-3">
            <div
              className={`flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-bold ${
                isRight
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
              }`}
            >
              {isRight ? (
                <>
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  Chính xác{activeIsTf ? ` ${activeEval.totalSubCount}/${activeEval.totalSubCount} ý` : ''}! Câu này đã được tự động gỡ khỏi Ngân hàng câu sai.
                </>
              ) : (
                <>
                  <XCircle className="h-4 w-4 shrink-0" />
                  {activeIsTf
                    ? `Đúng ${activeEval.matchedSubCount}/${activeEval.totalSubCount} ý — cần đạt ${activeEval.totalSubCount}/${activeEval.totalSubCount} ý để gỡ khỏi Ngân hàng câu sai.`
                    : 'Chưa đúng — câu này vẫn được giữ lại trong Ngân hàng câu sai để ôn tiếp.'}
                </>
              )}
            </div>

            {activeQ.explanation && (
              <div className="rounded-xl bg-indigo-50/60 p-4 text-sm leading-relaxed text-slate-700 dark:bg-indigo-950/30 dark:text-slate-300">
                <strong className="text-indigo-600 dark:text-indigo-400">Giải thích: </strong>
                <MathChemRenderer content={activeQ.explanation} />
              </div>
            )}
          </div>
        )}

        {/* Footer controls */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <button
            type="button"
            disabled={currentIdx === 0}
            onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Câu trước
          </button>

          <span className="text-xs text-slate-400">
            Đã trả lời {answeredCount}/{total} câu
          </span>

          {currentIdx < total - 1 ? (
            <button
              type="button"
              onClick={() => setCurrentIdx((i) => Math.min(total - 1, i + 1))}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-indigo-700"
            >
              Câu tiếp theo <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCompleted(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-emerald-700"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Hoàn thành phiên ôn
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
