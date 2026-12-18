import React from 'react';
import type { Question, QuizMode, TrueFalseSelectionTuple } from '../../types/database';

export interface PreparedQuestion extends Question {
  /** Permutation array: displayIndex -> originalIndex */
  optionOrder: number[];
}

export interface QuizDraft {
  quizId: string;
  mode: QuizMode;
  questionOrders: Array<{ id: string; optionOrder: number[] }>;
  currentIndex: number;
  answers: Record<string, number>;
  tfAnswers?: Record<string, TrueFalseSelectionTuple>;
  checkedTfIds?: string[];
  shortAnswers?: Record<string, string>;
  checkedShortIds?: string[];
  multiSelectAnswers?: Record<string, number[]>;
  checkedMultiIds?: string[];
  dropdownMatchAnswers?: Record<string, Record<string, string>>;
  checkedDropdownIds?: string[];
  flagged: Record<string, boolean>;
  secondsLeft: number;
  elapsedSeconds: number;
  tabSwitchCount: number;
  savedAt: string;
}

const DIFFICULTY_BADGE_MAP: Record<Question['difficulty'], { label: string; cls: string }> = {
  easy: {
    label: 'Cơ bản',
    cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  medium: {
    label: 'Trung bình',
    cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  },
  hard: {
    label: 'Vận dụng cao',
    cls: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  },
};

export const DifficultyBadge: React.FC<{
  difficulty: Question['difficulty'];
  compact?: boolean;
}> = ({ difficulty, compact = false }) => {
  const meta = DIFFICULTY_BADGE_MAP[difficulty] ?? DIFFICULTY_BADGE_MAP.medium;
  return (
    <span
      className={`rounded-lg font-semibold ${compact ? 'px-2 py-0.5' : 'px-2.5 py-1'} text-[11px] ${meta.cls}`}
    >
      {meta.label}
    </span>
  );
};

/** Finds the 1-based contiguous question range [startNum, endNum] sharing the same trimmed passage around index. */
export function getPassageRangeAtIndex(
  questions: Question[],
  index: number,
  trimmedPassage: string,
): { startNum: number; endNum: number } {
  let startIdx = index;
  while (startIdx > 0 && (questions[startIdx - 1].passage?.trim() || '') === trimmedPassage) {
    startIdx--;
  }
  let endIdx = index;
  while (
    endIdx + 1 < questions.length &&
    (questions[endIdx + 1].passage?.trim() || '') === trimmedPassage
  ) {
    endIdx++;
  }
  return { startNum: startIdx + 1, endNum: endIdx + 1 };
}

export function formatPassageScope(startNum: number, endNum: number, isEnglish: boolean): string {
  if (isEnglish) {
    return startNum === endNum ? `Question ${startNum}` : `Questions ${startNum}–${endNum}`;
  }
  return startNum === endNum
    ? `dùng cho Câu ${startNum}`
    : `dùng cho Câu ${startNum} – Câu ${endNum}`;
}

export function isShortOrMediumPassage(trimmedPassage: string): boolean {
  return trimmedPassage.length <= 2600 && trimmedPassage.split('\n').length <= 35;
}

export function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
