import {
  getNormalizedCorrectIndices,
  getNormalizedTrueFalseAnswers,
  TRUE_FALSE_MAX_SUB_ITEMS,
  TRUE_FALSE_MIN_SUB_ITEMS,
} from '../../lib/scoring';
import { buildWritingPassageTemplate } from '../../lib/writingTasks';
import type {
  DraftQuestion,
  QuestionType,
  TrueFalseBooleanTuple,
} from '../../types/database';
import { serializeDraftQuestionForJson } from './quizDraftHelpers';

export function buildBlankDraftQuestion(type: QuestionType = 'mcq'): DraftQuestion {
  return {
    tempId: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    question_type: type,
    passage: '',
    content: '',
    options:
      type === 'short_answer' || type === 'dropdown_match' || type === 'writing'
        ? []
        : ['', '', '', ''],
    correct_index: 0,
    ...(type === 'multi_select' ? { correct_indices: [0] } : {}),
    ...(type === 'true_false' ? { tf_answers: [true, false, true, false] } : {}),
    ...(type === 'short_answer' ? { short_answers: [''] } : {}),
    ...(type === 'dropdown_match'
      ? {
          match_items: [
            { label: 'Mục 1', choices: ['Lựa chọn 1', 'Lựa chọn 2'], answer: 'Lựa chọn 1' },
            { label: 'Mục 2', choices: ['Lựa chọn 1', 'Lựa chọn 2'], answer: 'Lựa chọn 1' },
          ],
        }
      : {}),
    explanation: '',
    difficulty: 'medium',
  };
}

export function cloneDuplicatedQuestion(
  src: DraftQuestion,
  newTempId: string,
): DraftQuestion {
  return {
    ...src,
    tempId: newTempId,
    options: [...src.options],
    option_images: src.option_images ? [...src.option_images] : undefined,
    option_image_prompts: src.option_image_prompts ? [...src.option_image_prompts] : undefined,
    correct_indices: src.correct_indices ? [...src.correct_indices] : undefined,
    tf_answers: src.tf_answers ? [...src.tf_answers] : undefined,
    short_answers: src.short_answers ? [...src.short_answers] : undefined,
    match_items: src.match_items
      ? src.match_items.map((m) => ({ ...m, choices: [...m.choices] }))
      : undefined,
  };
}

export function mapTrueFalseAnswerUpdate(
  list: DraftQuestion[],
  qIdx: number,
  subIdx: number,
  val: boolean,
): DraftQuestion[] {
  return list.map((q, i) => {
    if (i !== qIdx) return q;
    const current = getNormalizedTrueFalseAnswers({
      tf_answers: q.tf_answers,
      options: q.options,
    });
    const next: TrueFalseBooleanTuple = [...current];
    next[subIdx] = val;
    return { ...q, tf_answers: next };
  });
}

export function mapAddTrueFalseSubItem(
  list: DraftQuestion[],
  qIdx: number,
): DraftQuestion[] {
  return list.map((q, i) => {
    if (i !== qIdx || q.options.length >= TRUE_FALSE_MAX_SUB_ITEMS) return q;
    const currentTf = getNormalizedTrueFalseAnswers({
      tf_answers: q.tf_answers,
      options: q.options,
    });
    return {
      ...q,
      options: [...q.options, ''],
      tf_answers: [...currentTf, q.options.length % 2 === 0],
    };
  });
}

export function mapRemoveTrueFalseSubItem(
  list: DraftQuestion[],
  qIdx: number,
  subIdx: number,
): DraftQuestion[] {
  return list.map((q, i) => {
    if (i !== qIdx || q.options.length <= TRUE_FALSE_MIN_SUB_ITEMS) return q;
    const currentTf = getNormalizedTrueFalseAnswers({
      tf_answers: q.tf_answers,
      options: q.options,
    });
    return {
      ...q,
      options: q.options.filter((_, idx) => idx !== subIdx),
      tf_answers: currentTf.filter((_, idx) => idx !== subIdx),
    };
  });
}

export function mapSwitchQuestionType(
  list: DraftQuestion[],
  qIdx: number,
  nextType: QuestionType,
): DraftQuestion[] {
  return list.map((q, i) => {
    if (i !== qIdx) return q;
    if (nextType === 'writing') {
      return {
        ...q,
        question_type: 'writing',
        passage: q.passage?.trim() ? q.passage : buildWritingPassageTemplate('part1_email'),
        content:
          q.content?.trim() || 'Write an email to Alex using all the notes (about 100 words).',
        options: [],
        correct_index: 0,
      };
    }
    if (nextType === 'dropdown_match') {
      const existingItems =
        Array.isArray(q.match_items) && q.match_items.length >= 2
          ? q.match_items
          : [
              { label: 'Mục 1', choices: ['Lựa chọn 1', 'Lựa chọn 2'], answer: 'Lựa chọn 1' },
              { label: 'Mục 2', choices: ['Lựa chọn 1', 'Lựa chọn 2'], answer: 'Lựa chọn 1' },
            ];
      return {
        ...q,
        question_type: 'dropdown_match',
        options: [],
        correct_index: 0,
        match_items: existingItems,
      };
    }
    if (nextType === 'multi_select') {
      const multiOpts = [...q.options];
      while (multiOpts.length < 4) multiOpts.push('');
      const capped = multiOpts.slice(0, 6);
      const existingIndices = getNormalizedCorrectIndices({
        correct_indices: q.correct_indices,
        options: capped,
      });
      const fallbackIdx = Math.max(0, Math.min(capped.length - 1, q.correct_index || 0));
      const finalIndices = existingIndices.length > 0 ? existingIndices : [fallbackIdx];
      return {
        ...q,
        question_type: 'multi_select',
        options: capped,
        correct_index: finalIndices[0] ?? 0,
        correct_indices: finalIndices,
      };
    }
    if (nextType === 'short_answer') {
      const existingShorts =
        Array.isArray(q.short_answers) && q.short_answers.length > 0
          ? [...q.short_answers]
          : [''];
      return {
        ...q,
        question_type: 'short_answer',
        options: [],
        correct_index: 0,
        short_answers: existingShorts,
      };
    }
    if (nextType === 'true_false') {
      const baseOpts = [...q.options];
      while (baseOpts.length < TRUE_FALSE_MIN_SUB_ITEMS) baseOpts.push('');
      const cappedOpts = baseOpts.slice(0, TRUE_FALSE_MAX_SUB_ITEMS);
      return {
        ...q,
        question_type: 'true_false',
        options: cappedOpts,
        correct_index: 0,
        tf_answers: getNormalizedTrueFalseAnswers({
          tf_answers: q.tf_answers,
          options: cappedOpts,
        }),
      };
    }
    const mcqOpts = [...q.options];
    if (mcqOpts.length === 0) {
      while (mcqOpts.length < 4) mcqOpts.push('');
    } else {
      while (mcqOpts.length < 2) mcqOpts.push('');
    }
    const cappedMcq = mcqOpts.slice(0, 8);
    return {
      ...q,
      question_type: 'mcq',
      options: cappedMcq,
      correct_index: Math.max(0, Math.min(cappedMcq.length - 1, q.correct_index || 0)),
    };
  });
}

export function mapShortAnswerItemUpdate(
  list: DraftQuestion[],
  qIdx: number,
  ansIdx: number,
  val: string,
): DraftQuestion[] {
  return list.map((q, i) => {
    if (i !== qIdx) return q;
    const curr =
      Array.isArray(q.short_answers) && q.short_answers.length > 0
        ? [...q.short_answers]
        : [''];
    curr[ansIdx] = val;
    return { ...q, short_answers: curr };
  });
}

export function mapAddShortAnswerVariant(
  list: DraftQuestion[],
  qIdx: number,
): DraftQuestion[] {
  return list.map((q, i) => {
    if (i !== qIdx) return q;
    const curr =
      Array.isArray(q.short_answers) && q.short_answers.length > 0
        ? [...q.short_answers]
        : [''];
    if (curr.length >= 6) return q;
    return { ...q, short_answers: [...curr, ''] };
  });
}

export function mapRemoveShortAnswerVariant(
  list: DraftQuestion[],
  qIdx: number,
  ansIdx: number,
): DraftQuestion[] {
  return list.map((q, i) => {
    if (i !== qIdx) return q;
    const curr = Array.isArray(q.short_answers) ? q.short_answers : [''];
    if (curr.length <= 1) return q;
    return { ...q, short_answers: curr.filter((_, idx) => idx !== ansIdx) };
  });
}

export function mapOptionUpdate(
  list: DraftQuestion[],
  qIdx: number,
  optIdx: number,
  val: string,
): DraftQuestion[] {
  return list.map((q, i) => {
    if (i !== qIdx) return q;
    const nextOpts = [...q.options];
    nextOpts[optIdx] = val;
    return { ...q, options: nextOpts };
  });
}

export function downloadQuizJsonFile(params: {
  title: string;
  selectedCourseName: string;
  description: string;
  timeLimit: number;
  questions: DraftQuestion[];
}): void {
  const { title, selectedCourseName, description, timeLimit, questions } = params;
  if (questions.length === 0) return;
  const payload = {
    title: title.trim() || `Bộ đề ${selectedCourseName}`,
    description: description.trim(),
    time_limit_minutes: timeLimit,
    questions: questions.map(serializeDraftQuestionForJson),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = (title.trim() || 'bo-de-hnue')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  a.href = url;
  a.download = `${safeName || 'bo-de-hnue'}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
