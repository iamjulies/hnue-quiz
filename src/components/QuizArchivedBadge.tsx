import React from 'react';
import { Archive } from 'lucide-react';

interface QuizArchivedBadgeProps {
  isArchived?: boolean;
  compact?: boolean;
}

export const QuizArchivedBadge: React.FC<QuizArchivedBadgeProps> = ({
  isArchived,
  compact = false,
}) => {
  if (!isArchived) return null;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg border border-amber-300/80 bg-amber-50 font-bold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300 ${
        compact ? 'rounded px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      }`}
    >
      <Archive className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
      Form cũ • Lưu trữ
    </span>
  );
};
