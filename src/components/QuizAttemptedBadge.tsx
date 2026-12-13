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
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300'
      : bestScore >= 5
        ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300'
        : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300';

  const tooltip = `Cao nhất: ${formatShortScore(bestScore)}đ • Gần nhất: ${formatShortScore(latestScore)}đ • Đã làm ${userAttempts} lần`;

  return (
    <span
      title={tooltip}
      className={`inline-flex items-center gap-1 rounded-lg border font-bold whitespace-nowrap ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${colorCls}`}
    >
      <Check className={compact ? 'h-2.5 w-2.5 shrink-0' : 'h-3 w-3 shrink-0'} />
      Đã làm • {formatShortScore(bestScore)}đ
    </span>
  );
};
