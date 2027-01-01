import React from 'react';
import { CheckCircle2, XCircle, Zap } from 'lucide-react';
import type { ArenaQuestion } from '../../lib/cfDataApi';
import { playPop } from '../../lib/sfx';
import {
  getOptionImageUrl,
  hasVisualInQuestionOptions,
  shouldLockOptionShuffle,
} from '../../lib/scoring';
import { MathChemRenderer } from '../MathChemRenderer';
import { OptionVisualContent } from '../quiz/OptionVisualContent';
import { KAHOOT_OPTION_THEMES, type ArenaQuestionInputState } from './arenaHelpers';

export const ArenaQuestionInteractive: React.FC<{
  question: ArenaQuestion;
  value: ArenaQuestionInputState;
  locked: boolean;
  revealMode: boolean;
  roundDistribution?: number[] | null;
  kahootCards?: boolean;
  eliminatedIndices?: number[];
  onChange: (next: ArenaQuestionInputState) => void;
  onQuickSubmitMcq?: (selectedIndex: number) => void;
  onSubmitComplex?: () => void;
}> = ({
  question,
  value,
  locked,
  revealMode,
  roundDistribution,
  kahootCards = false,
  eliminatedIndices,
  onChange,
  onQuickSubmitMcq,
  onSubmitComplex,
}) => {
  const qType = question.question_type || 'mcq';
  const totalVotes = Array.isArray(roundDistribution)
    ? roundDistribution.reduce((s, n) => s + Number(n || 0), 0)
    : 0;

  if (qType === 'true_false') {
    const subCount = Math.max(
      question.tf_count || 0,
      Array.isArray(question.tf_answers) ? question.tf_answers.length : 0,
      Array.isArray(question.options) ? question.options.length : 4,
    );
    const currentTf = Array.from({ length: subCount }, (_, i) =>
      value.tfSelected?.[i] === true ? true : value.tfSelected?.[i] === false ? false : null,
    );
    const canSubmit = currentTf.some((v) => v !== null);

    return (
      <div className="space-y-2.5">
        {Array.from({ length: subCount }, (_, idx) => {
          const pickedVal = currentTf[idx];
          const expectedVal = revealMode ? question.tf_answers?.[idx] : undefined;
          const label = question.options?.[idx] || `Ý ${String.fromCharCode(97 + idx)}`;
          return (
            <div
              key={idx}
              className="flex flex-col justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white/80 p-3 sm:flex-row sm:items-center dark:border-slate-700/80 dark:bg-slate-900/75"
            >
              <div className="min-w-0 flex-1 text-sm text-slate-800 dark:text-slate-100">
                <span className="mr-1.5 font-extrabold text-indigo-600 dark:text-indigo-400">
                  {String.fromCharCode(97 + idx)})
                </span>
                <MathChemRenderer content={label} inline />
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {[true, false].map((choice) => {
                  const isPicked = pickedVal === choice;
                  const isExpected = revealMode && expectedVal === choice;
                  return (
                    <button
                      key={String(choice)}
                      type="button"
                      disabled={locked}
                      onClick={() => {
                        const next = [...currentTf];
                        next[idx] = choice;
                        onChange({ ...value, tfSelected: next });
                      }}
                      className={`hnue-spring-btn rounded-xl border px-3.5 py-1.5 text-xs font-extrabold transition ${
                        isExpected
                          ? 'border-emerald-500 bg-emerald-600 text-white'
                          : isPicked
                            ? revealMode && expectedVal !== choice
                              ? 'border-rose-500 bg-rose-600 text-white'
                              : 'border-indigo-500 bg-indigo-600 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {choice ? 'Đúng' : 'Sai'}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}

        {onSubmitComplex && !locked && !revealMode && (
          <button
            type="button"
            disabled={!canSubmit}
            onClick={onSubmitComplex}
            className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:bg-indigo-700 disabled:opacity-50"
          >
            <Zap className="h-4 w-4" /> Chốt đáp án Đúng/Sai
          </button>
        )}
      </div>
    );
  }

  if (qType === 'short_answer') {
    const val = value.shortAnswerText ?? '';
    return (
      <div className="space-y-3">
        <input
          type="text"
          disabled={locked}
          value={val}
          onChange={(e) => onChange({ ...value, shortAnswerText: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && onSubmitComplex && !locked && val.trim()) {
              e.preventDefault();
              onSubmitComplex();
            }
          }}
          placeholder="Nhập đáp án ngắn (VD: 12,5 hoặc đáp số chính xác)..."
          className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-75 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
        {revealMode && Array.isArray(question.short_answers) && question.short_answers.length > 0 && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
            Đáp án đúng: {question.short_answers.join(' | ')}
          </div>
        )}
        {onSubmitComplex && !locked && !revealMode && (
          <button
            type="button"
            disabled={!val.trim()}
            onClick={onSubmitComplex}
            className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:bg-indigo-700 disabled:opacity-50"
          >
            <Zap className="h-4 w-4" /> Gửi đáp án ngay
          </button>
        )}
      </div>
    );
  }

  if (qType === 'dropdown_match') {
    const prompts = question.match_prompts ?? [];
    const choices = question.match_choices ?? [];
    const map = value.matchAnswers ?? {};
    const allPicked =
      prompts.length > 0 && prompts.every((p) => String(map[p.key] || '').trim().length > 0);
    return (
      <div className="space-y-2.5">
        {prompts.map((p, idx) => {
          const expected = revealMode ? question.match_items?.[idx]?.answer : undefined;
          const picked = map[p.key] || '';
          const isMatch = revealMode && expected !== undefined && picked === expected;
          return (
            <div
              key={p.key}
              className="flex flex-col gap-2 rounded-2xl border border-slate-200/80 bg-white/85 p-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700/80 dark:bg-slate-900/75"
            >
              <div className="min-w-0 flex-1 text-sm font-medium text-slate-800 dark:text-slate-100">
                <MathChemRenderer content={p.label} inline />
              </div>
              <div className="flex flex-col items-end gap-1 sm:w-64">
                <select
                  disabled={locked}
                  value={picked}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      matchAnswers: { ...map, [p.key]: e.target.value },
                    })
                  }
                  className={`w-full rounded-xl border px-3 py-2 text-xs font-bold outline-none ${
                    revealMode
                      ? isMatch
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                        : 'border-rose-400 bg-rose-50 text-rose-900 dark:bg-rose-950/60 dark:text-rose-200'
                      : 'border-slate-300 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white'
                  }`}
                >
                  <option value="">-- Chọn đáp án --</option>
                  {choices.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
                {revealMode && expected && !isMatch && (
                  <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    Đúng: {expected}
                  </span>
                )}
              </div>
            </div>
          );
        })}
        {onSubmitComplex && !locked && !revealMode && (
          <button
            type="button"
            disabled={!allPicked}
            onClick={onSubmitComplex}
            className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:bg-indigo-700 disabled:opacity-50"
          >
            <Zap className="h-4 w-4" /> Chốt đáp án ghép nối
          </button>
        )}
      </div>
    );
  }

  if (qType === 'multi_select') {
    const picked = new Set(value.selectedIndices ?? []);
    const expectedSet = new Set(revealMode ? question.correct_indices ?? [] : []);
    const multiHasVisual = hasVisualInQuestionOptions(question);
    return (
      <div className="space-y-2.5">
        <div
          className={`grid gap-2.5 ${
            multiHasVisual && question.options.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
          }`}
        >
          {question.options.map((opt, idx) => {
            const optImgUrl = getOptionImageUrl(question, idx);
            const isPicked = picked.has(idx);
            const isCorrectOpt = revealMode && expectedSet.has(idx);
            return (
              <button
                key={idx}
                type="button"
                disabled={locked}
                onClick={() => {
                  const next = new Set(picked);
                  if (next.has(idx)) next.delete(idx);
                  else next.add(idx);
                  onChange({ ...value, selectedIndices: Array.from(next).sort((a, b) => a - b) });
                }}
                className={`hnue-spring-btn flex items-start gap-2.5 rounded-2xl border p-3.5 text-left text-sm transition ${
                  revealMode
                    ? isCorrectOpt
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-100'
                      : isPicked
                        ? 'border-rose-400 bg-rose-50 text-rose-950 dark:bg-rose-950/50 dark:text-rose-100'
                        : 'border-slate-200 bg-white/70 opacity-65 dark:border-slate-800 dark:bg-slate-900/60'
                    : isPicked
                      ? 'border-indigo-500 bg-indigo-50 font-semibold text-indigo-950 ring-2 ring-indigo-300 dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-100'
                      : 'border-slate-200/90 bg-white/85 text-slate-800 hover:border-indigo-300 dark:border-slate-700/80 dark:bg-slate-900/75 dark:text-slate-100'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border text-xs font-extrabold ${
                    isPicked
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-300 bg-white text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {isPicked ? '✓' : String.fromCharCode(65 + idx)}
                </span>
                <div className="min-w-0 flex-1">
                  {multiHasVisual ? (
                    <OptionVisualContent
                      content={opt}
                      imageUrl={optImgUrl}
                      alt={`Lựa chọn ${String.fromCharCode(65 + idx)}`}
                    />
                  ) : (
                    <MathChemRenderer content={opt} inline />
                  )}
                </div>
              </button>
            );
          })}
        </div>
        {onSubmitComplex && !locked && !revealMode && (
          <button
            type="button"
            disabled={picked.size === 0}
            onClick={onSubmitComplex}
            className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:bg-indigo-700 disabled:opacity-50"
          >
            <Zap className="h-4 w-4" /> Chốt {picked.size} đáp án đã chọn
          </button>
        )}
      </div>
    );
  }

  // Default: MCQ (supports 3 options A-C, 4 options, up to 8 options A-H, and OptionVisualContent)
  const selectedIdx = typeof value.selectedIndex === 'number' ? value.selectedIndex : null;
  const correctIdx = revealMode ? Number(question.correct_index ?? 0) : null;

  const optionsHaveVisual = hasVisualInQuestionOptions(question);
  const isShuffleLocked = shouldLockOptionShuffle(question);
  const isCompactLetterBank =
    question.options.length >= 7 && question.options.every((o) => o.trim().length <= 16);
  const useLetterBadges =
    !kahootCards || question.options.length > 4 || isShuffleLocked;

  const gridColsCls = isCompactLetterBank
    ? 'grid-cols-2 sm:grid-cols-4'
    : (optionsHaveVisual || isShuffleLocked) && question.options.length === 3
      ? 'grid-cols-1 sm:grid-cols-3'
      : 'grid-cols-1 sm:grid-cols-2';

  return (
    <div className={`grid gap-3 ${gridColsCls}`}>
      {question.options.map((opt, idx) => {
        const optImgUrl = getOptionImageUrl(question, idx);
        const theme = KAHOOT_OPTION_THEMES[idx % KAHOOT_OPTION_THEMES.length];
        const isPicked = selectedIdx === idx;
        const isCorrect = revealMode && correctIdx === idx;
        const isEliminated =
          !revealMode && Array.isArray(eliminatedIndices) && eliminatedIndices.includes(idx);
        const votes = Array.isArray(roundDistribution) ? Number(roundDistribution[idx] ?? 0) : 0;
        const votePct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;

        let cardCls = kahootCards
          ? theme.idle
          : 'border-slate-200/90 bg-white/85 text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-700/80 dark:bg-slate-900/75 dark:text-slate-100';
        if (isEliminated) {
          cardCls =
            'border-slate-200/50 bg-slate-100/60 text-slate-400 opacity-35 line-through cursor-not-allowed dark:border-slate-800/60 dark:bg-slate-900/40 dark:text-slate-500';
        } else if (revealMode) {
          if (isCorrect) {
            cardCls =
              'border-emerald-500 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-400 shadow-md dark:border-emerald-400 dark:bg-emerald-950/70 dark:text-emerald-100';
          } else if (isPicked) {
            cardCls =
              'border-rose-500 bg-rose-50 text-rose-950 ring-2 ring-rose-300 dark:border-rose-500 dark:bg-rose-950/60 dark:text-rose-100';
          } else {
            cardCls =
              'border-slate-200/70 bg-white/55 text-slate-500 opacity-65 dark:border-slate-800 dark:bg-slate-900/45 dark:text-slate-400';
          }
        } else if (isPicked) {
          cardCls = kahootCards
            ? theme.picked
            : 'border-indigo-500 bg-indigo-50 text-indigo-950 ring-2 ring-indigo-300 shadow-xs dark:border-indigo-400 dark:bg-indigo-950/70 dark:text-indigo-100';
        }

        const badgeNode = (
          <span
            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-xs font-black shadow-2xs ${
              kahootCards
                ? isPicked && !revealMode
                  ? 'bg-white/25 text-current'
                  : theme.badge
                : isPicked && !revealMode
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            {useLetterBadges ? String.fromCharCode(65 + idx) : theme.symbol}
          </span>
        );

        return (
          <button
            key={idx}
            type="button"
            disabled={locked || isEliminated}
            onClick={() => {
              playPop();
              onChange({ ...value, selectedIndex: idx });
              if (onQuickSubmitMcq) {
                onQuickSubmitMcq(idx);
              }
            }}
            className={`hnue-spring-btn relative flex flex-col justify-between gap-2 overflow-hidden rounded-2xl border p-4 text-left transition ${cardCls}`}
          >
            {optionsHaveVisual ? (
              <>
                <div className="flex w-full items-center justify-between gap-2">
                  {badgeNode}
                  {revealMode && isCorrect && (
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  )}
                  {revealMode && isPicked && !isCorrect && (
                    <XCircle className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
                  )}
                </div>
                <div className="flex w-full flex-1 items-center justify-center">
                  <OptionVisualContent
                    content={opt}
                    imageUrl={optImgUrl}
                    alt={`Lựa chọn ${String.fromCharCode(65 + idx)}`}
                  />
                </div>
              </>
            ) : (
              <div className="flex items-start gap-3">
                {badgeNode}
                <div className="min-w-0 flex-1 text-sm leading-relaxed font-semibold">
                  <MathChemRenderer content={opt} inline />
                </div>
                {revealMode && isCorrect && (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                )}
                {revealMode && isPicked && !isCorrect && (
                  <XCircle className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
                )}
              </div>
            )}
            {revealMode && roundDistribution && (
              <div className="mt-1 space-y-1">
                <div className="flex items-center justify-between text-[11px] font-bold opacity-80">
                  <span>{votes} lượt chọn</span>
                  <span>{votePct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full ${isCorrect ? 'bg-emerald-500' : theme.bar}`}
                    style={{ width: `${votePct}%` }}
                  />
                </div>
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
};
