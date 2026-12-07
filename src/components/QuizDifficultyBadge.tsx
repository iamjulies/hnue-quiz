import React from 'react';
import type { Difficulty } from '../types/database';

export const QUIZ_DIFFICULTY_OPTIONS: ReadonlyArray<{
  value: Difficulty;
  label: string;
  activeCls: string;
}> = [
  {
    value: 'easy',
    label: 'Cơ bản',
    activeCls:
      'border-emerald-500 bg-emerald-600 text-white shadow-xs dark:border-emerald-500 dark:bg-emerald-600',
  },
  {
    value: 'medium',
    label: 'Trung bình',
    activeCls:
      'border-indigo-500 bg-indigo-600 text-white shadow-xs dark:border-indigo-500 dark:bg-indigo-600',
  },
  {
    value: 'hard',
    label: 'Nâng cao',
    activeCls:
      'border-rose-500 bg-rose-600 text-white shadow-xs dark:border-rose-500 dark:bg-rose-600',
  },
];

export const QUIZ_DIFFICULTY_META: Record<
  Difficulty,
  { label: string; badgeCls: string }
> = {
  easy: {
    label: 'Cơ bản',
    badgeCls:
      'border border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  medium: {
    label: 'Trung bình',
    badgeCls:
      'border border-indigo-200/80 bg-indigo-50 text-indigo-700 dark:border-indigo-900/60 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
  hard: {
    label: 'Nâng cao',
    badgeCls:
      'border border-rose-200/80 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300',
  },
};

export function normalizeQuizDifficulty(raw?: string | null): Difficulty {
  if (raw === 'easy' || raw === 'hard') return raw;
  return 'medium';
}

export function inferQuizDifficultyFromPromptMatrix(
  promptDifficulty: 'mixed' | Difficulty,
): Difficulty {
  if (promptDifficulty === 'easy' || promptDifficulty === 'hard') {
    return promptDifficulty;
  }
  return 'medium';
}

interface QuizDifficultyBadgeProps {
  difficulty?: Difficulty | null;
  compact?: boolean;
  className?: string;
}

export const QuizDifficultyBadge: React.FC<QuizDifficultyBadgeProps> = ({
  difficulty,
  compact = false,
  className = '',
}) => {
  const key = normalizeQuizDifficulty(difficulty);
  const meta = QUIZ_DIFFICULTY_META[key];
  return (
    <span
      className={`inline-flex items-center rounded-lg font-bold whitespace-nowrap ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-0.5 text-[11px]'
      } ${meta.badgeCls} ${className}`}
    >
      {meta.label}
    </span>
  );
};
