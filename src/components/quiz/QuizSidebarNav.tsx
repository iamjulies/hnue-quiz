import React, { useState } from 'react';
import {
  evaluateQuestionResult,
  isDropdownMatchQuestion,
  isMultiSelectQuestion,
  isShortAnswerQuestion,
  isTrueFalseQuestion,
  normalizeTrueFalseSelection,
} from '../../lib/scoring';
import type { QuizMode, TrueFalseSelectionTuple } from '../../types/database';
import type { PreparedQuestion } from './quizUtils';

interface QuizSidebarNavProps {
  sessionQuestions: PreparedQuestion[];
  currentIndex: number;
  onSelectIndex: (idx: number) => void;
  hasActivePassage: boolean;
  mode: QuizMode;
  answers: Record<string, number>;
  tfAnswers: Record<string, TrueFalseSelectionTuple>;
  checkedTfMap: Record<string, boolean>;
  shortAnswers: Record<string, string>;
  checkedShortMap: Record<string, boolean>;
  multiSelectAnswers?: Record<string, number[]>;
  checkedMultiMap?: Record<string, boolean>;
  dropdownMatchAnswers?: Record<string, Record<string, string>>;
  checkedDropdownMap?: Record<string, boolean>;
  flagged: Record<string, boolean>;
  isEducationPsychQuiz: boolean;
  isQuestionComplete: (q: PreparedQuestion) => boolean;
}

export const QuizSidebarNav: React.FC<QuizSidebarNavProps> = ({
  sessionQuestions,
  currentIndex,
  onSelectIndex,
  hasActivePassage,
  mode,
  answers,
  tfAnswers,
  checkedTfMap,
  shortAnswers,
  checkedShortMap,
  multiSelectAnswers = {},
  checkedMultiMap = {},
  dropdownMatchAnswers = {},
  checkedDropdownMap = {},
  flagged,
  isEducationPsychQuiz,
  isQuestionComplete,
}) => {
  const [navFilter, setNavFilter] = useState<'all' | 'unanswered' | 'flagged'>('all');

  const unansweredCount = sessionQuestions.filter((q) => !isQuestionComplete(q)).length;
  const flaggedCount = sessionQuestions.filter((q) => Boolean(flagged[q.id])).length;

  const visibleItems = sessionQuestions
    .map((q, idx) => ({ q, idx }))
    .filter(({ q }) => {
      if (navFilter === 'unanswered') return !isQuestionComplete(q);
      if (navFilter === 'flagged') return Boolean(flagged[q.id]);
      return true;
    });

  return (
    <div
      className={`rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 ${
        hasActivePassage ? '' : 'sticky top-24'
      }`}
    >
      <h3 className="mb-2.5 text-sm font-extrabold text-slate-900 dark:text-white">
        Bảng câu hỏi
      </h3>

      <div className="mb-3 flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setNavFilter('all')}
          className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
            navFilter === 'all'
              ? 'bg-indigo-600 text-white'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
          }`}
        >
          Tất cả ({sessionQuestions.length})
        </button>
        <button
          type="button"
          onClick={() => setNavFilter('unanswered')}
          className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
            navFilter === 'unanswered'
              ? 'bg-amber-500 text-white'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
          }`}
        >
          Chưa làm ({unansweredCount})
        </button>
        <button
          type="button"
          onClick={() => setNavFilter('flagged')}
          className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
            navFilter === 'flagged'
              ? 'bg-amber-500 text-white'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
          }`}
        >
          Gắn cờ ({flaggedCount})
        </button>
      </div>

      {visibleItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          {navFilter === 'unanswered'
            ? 'Không còn câu nào chưa làm!'
            : 'Chưa có câu nào được gắn cờ.'}
        </div>
      ) : (
        <div
          className={`grid gap-2 ${
            hasActivePassage
              ? 'grid-cols-6 sm:grid-cols-8 lg:grid-cols-8'
              : 'grid-cols-5 sm:grid-cols-6 lg:grid-cols-5'
          }`}
        >
          {visibleItems.map(({ q, idx }) => {
          const isCurr = idx === currentIndex;
          const isTf = isTrueFalseQuestion(q);
          const isShort = isShortAnswerQuestion(q);
          const isMulti = isMultiSelectQuestion(q);
          const isDropdown = isDropdownMatchQuestion(q);
          const isDone = isQuestionComplete(q);
          const isPartialTf =
            isTf &&
            !isDone &&
            normalizeTrueFalseSelection(tfAnswers[q.id], q.options.length).some((v) => v !== null);
          const isStudyChecked =
            mode === 'study' &&
            (isTf
              ? Boolean(checkedTfMap[q.id])
              : isShort
                ? Boolean(checkedShortMap[q.id])
                : isMulti
                  ? Boolean(checkedMultiMap[q.id])
                  : isDropdown
                    ? Boolean(checkedDropdownMap[q.id])
                    : isDone);
          const evalRes = isStudyChecked
            ? evaluateQuestionResult(
                q,
                {
                  selectedIndex: answers[q.id] ?? null,
                  selectedIndices: multiSelectAnswers[q.id] ?? null,
                  tfSelected: tfAnswers[q.id] ?? null,
                  shortAnswerText: shortAnswers[q.id] ?? null,
                  matchAnswers: dropdownMatchAnswers[q.id] ?? null,
                },
                { isEducationPsych: isEducationPsychQuiz },
              )
            : null;
          const isFlag = Boolean(flagged[q.id]);

          let btnCls =
            'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300';
          if (evalRes) {
            btnCls = evalRes.isFullyCorrect
              ? 'border-emerald-500 bg-emerald-500 text-white'
              : isTf && evalRes.matchedSubCount > 0
                ? 'border-amber-500 bg-amber-500 text-white'
                : 'border-rose-500 bg-rose-500 text-white';
          } else if (isDone) {
            btnCls = 'border-indigo-600 bg-indigo-600 text-white';
          } else if (isPartialTf) {
            btnCls =
              'border-indigo-400 bg-indigo-100 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-200';
          }
          if (isCurr) {
            btnCls += ' ring-2 ring-offset-2 ring-indigo-500 dark:ring-offset-slate-900';
          }

          return (
            <button
              key={q.id}
              type="button"
              onClick={() => onSelectIndex(idx)}
              className={`relative flex h-10 items-center justify-center rounded-xl border text-xs font-bold transition ${btnCls}`}
            >
              {idx + 1}
              {isFlag && (
                <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-white dark:ring-slate-900" />
              )}
            </button>
          );
        })}
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-3 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded bg-indigo-600" /> Đã chọn
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded bg-amber-400" /> Đánh dấu
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded border border-slate-300 bg-slate-100" /> Chưa làm
        </span>
      </div>
    </div>
  );
};
