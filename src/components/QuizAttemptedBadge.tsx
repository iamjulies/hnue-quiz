import React from 'react';
import { Check } from 'lucide-react';
import type { UserQuizProgress } from '../lib/userQuizProgress';

interface QuizAttemptedBadgeProps {
  progress?: UserQuizProgress;
  compact?: boolean;
}

function formatShortScore(score: number): string {
  return String(Number((Number(score) || 0).toFixed(2)));
}

export const QuizAttemptedBadge: React.FC<QuizAttemptedBadgeProps> = ({
  progress,
  compact = false,
}) => {
  if (!progress || progress.userAttempts <= 0) return null;

  const { bestScore, latestScore, userAttempts } = progress;
  const colorCls =
    bestScore >= 8
      ? 'border-emerald-400 bg-emerald-100 text-emerald-900 shadow-2xs dark:border-emerald-600/80 dark:bg-emerald-900/75 dark:text-emerald-200'
      : bestScore >= 5
        ? 'border-amber-400 bg-amber-100 text-amber-900 shadow-2xs dark:border-amber-600/80 dark:bg-amber-900/75 dark:text-amber-200'
        : 'border-rose-400 bg-rose-100 text-rose-900 shadow-2xs dark:border-rose-600/80 dark:bg-rose-900/75 dark:text-rose-200';

  const tooltip = `Cao nhất: ${formatShortScore(bestScore)}đ • Gần nhất: ${formatShortScore(latestScore)}đ • Đã làm ${userAttempts} lần`;

  return (
    <span
      title={tooltip}
      className={`inline-flex items-center gap-1 rounded-lg border font-extrabold whitespace-nowrap tabular-nums ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
      } ${colorCls}`}
    >
      <Check className={compact ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'} strokeWidth={2.5} />
      Đã làm • {formatShortScore(bestScore)}đ
    </span>
  );
};
