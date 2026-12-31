import type {
  Difficulty,
  DraftQuestion,
  QuizLanguage,
  TrueFalseBooleanTuple,
  Visibility,
} from '../../types/database';
import type { QuizPurpose } from '../../lib/ai';

export const MAX_QUIZ_UNDO_STEPS = 40;

export interface QuizEditorSnapshot {
  title: string;
  description: string;
  referenceNote: string;
  courseId: string;
  visibility: Visibility;
  quizDifficulty: Difficulty;
  isArchived: boolean;
  quizLanguage: QuizLanguage;
  quizPurpose: QuizPurpose;
  timeLimit: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  questions: DraftQuestion[];
}

export function cloneDraftQuestions(list: DraftQuestion[]): DraftQuestion[] {
  return list.map((q) => ({
    ...q,
    options: [...q.options],
    option_images: q.option_images ? [...q.option_images] : undefined,
    option_image_prompts: q.option_image_prompts ? [...q.option_image_prompts] : undefined,
    correct_indices: q.correct_indices ? [...q.correct_indices] : undefined,
    tf_answers: q.tf_answers ? ([...q.tf_answers] as TrueFalseBooleanTuple) : undefined,
    short_answers: q.short_answers ? [...q.short_answers] : undefined,
    match_items: q.match_items
      ? q.match_items.map((m) => ({ ...m, choices: [...m.choices] }))
      : undefined,
  }));
}

export function cloneQuizSnapshot(snap: QuizEditorSnapshot): QuizEditorSnapshot {
  return {
    ...snap,
    questions: cloneDraftQuestions(snap.questions),
  };
}

export function areQuizSnapshotsEqual(a: QuizEditorSnapshot, b: QuizEditorSnapshot): boolean {
  if (
    a.title !== b.title ||
    a.description !== b.description ||
    a.referenceNote !== b.referenceNote ||
    a.courseId !== b.courseId ||
    a.visibility !== b.visibility ||
    a.quizDifficulty !== b.quizDifficulty ||
    a.isArchived !== b.isArchived ||
    a.quizLanguage !== b.quizLanguage ||
    a.quizPurpose !== b.quizPurpose ||
    a.timeLimit !== b.timeLimit ||
    a.shuffleQuestions !== b.shuffleQuestions ||
    a.shuffleOptions !== b.shuffleOptions ||
    a.questions.length !== b.questions.length
  ) {
    return false;
  }
  return JSON.stringify(a.questions) === JSON.stringify(b.questions);
}

export function isTextEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) {
    const t = (target.type || 'text').toLowerCase();
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file', 'color'].includes(
      t,
    );
  }
  return target.isContentEditable;
}
