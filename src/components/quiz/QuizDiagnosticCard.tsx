import React from 'react';
import { AlertTriangle, BarChart3, CheckCircle2, Target } from 'lucide-react';
import type { SessionDiagnosticResult } from '../../lib/scoring';

interface QuizDiagnosticCardProps {
  diagnostics: SessionDiagnosticResult;
  onFilterWrong?: () => void;
  onFilterUnanswered?: () => void;
}

export const QuizDiagnosticCard: React.FC<QuizDiagnosticCardProps> = ({
  diagnostics,
  onFilterWrong,
  onFilterUnanswered,
}) => {
  const { weakestType, byDifficulty, difficultyTip, unansweredByType, totalUnanswered } =
    diagnostics;

  if (byDifficulty.length === 0 && !weakestType && totalUnanswered === 0) {
    return null;
  }

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
            <BarChart3 className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              Chẩn đoán bài làm
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Phân tích tự động theo dạng câu hỏi &amp; mức độ khó
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {/* 1. Weakest Question Type */}
        <div
          className={`rounded-2xl border p-3.5 ${
            weakestType
              ? 'border-rose-200/80 bg-rose-50/50 dark:border-rose-900/50 dark:bg-rose-950/20'
              : 'border-emerald-200/80 bg-emerald-50/50 dark:border-emerald-900/50 dark:bg-emerald-950/20'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide uppercase">
                {weakestType ? (
                  <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                    <Target className="h-3.5 w-3.5" /> Mất điểm nhiều nhất
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Phong độ tối đa
                  </span>
                )}
              </div>
              {weakestType ? (
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  {weakestType.label}{' '}
                  <span className="font-semibold text-rose-600 dark:text-rose-400">
                    (đạt {weakestType.accuracyPct}%
                    {weakestType.tfWeakSubLabels.length > 0
                      ? ` • sai nhiều ở ý ${weakestType.tfWeakSubLabels.join(', ')}`
                      : ''}
                    )
                  </span>
                </p>
              ) : (
                <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                  Tuyệt vời! Bạn đạt trọn điểm ở tất cả các dạng câu hỏi.
                </p>
              )}
            </div>
            {weakestType && onFilterWrong && (
              <button
                type="button"
                onClick={onFilterWrong}
                className="shrink-0 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 transition hover:bg-rose-100 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300"
              >
                Lọc câu sai →
              </button>
            )}
          </div>
        </div>

        {/* 2. Accuracy by Difficulty */}
        <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
          <div className="text-[11px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
            Theo độ khó
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {byDifficulty.map((d) => (
              <span
                key={d.difficulty}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                  d.difficulty === 'easy'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : d.difficulty === 'medium'
                      ? 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-300'
                      : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300'
                }`}
              >
                {d.label}: {d.accuracyPct}%
              </span>
            ))}
          </div>
          {difficultyTip && (
            <p className="mt-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
              💡 {difficultyTip}
            </p>
          )}
        </div>
      </div>

      {/* 3. Unanswered Warning (if any) */}
      {totalUnanswered > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300/80 bg-amber-50/80 px-3.5 py-2.5 text-xs dark:border-amber-700/50 dark:bg-amber-950/30">
          <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              Chưa làm kịp:{' '}
              {unansweredByType.map((u) => `${u.count} câu ${u.label}`).join(', ')} để trống.
            </span>
          </div>
          {onFilterUnanswered && (
            <button
              type="button"
              onClick={onFilterUnanswered}
              className="shrink-0 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-amber-600"
            >
              Xem {totalUnanswered} câu bỏ trống →
            </button>
          )}
        </div>
      )}
    </div>
  );
};
