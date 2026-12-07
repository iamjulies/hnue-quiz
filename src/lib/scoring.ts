import type {
  Question,
  QuestionType,
  TrueFalseBooleanTuple,
  TrueFalseSelectionTuple,
} from '../types/database';

export const MCQ_QUESTION_WEIGHT = 1;
export const TRUE_FALSE_QUESTION_WEIGHT = 4;
export const TRUE_FALSE_SUB_LABELS = ['a', 'b', 'c', 'd'] as const;

/**
 * GDPT 2025 Decision 764/QD-BGDDT partial-credit curve for a 4-statement True/False item:
 * 0/4 -> 0%, 1/4 -> 10%, 2/4 -> 25%, 3/4 -> 50%, 4/4 -> 100%.
 */
const TRUE_FALSE_RATIO_BY_MATCHES = [0, 0.1, 0.25, 0.5, 1] as const;

export function getQuestionType(question: Pick<Question, 'question_type'>): QuestionType {
  return question.question_type === 'true_false' ? 'true_false' : 'mcq';
}

export function isTrueFalseQuestion(question: Pick<Question, 'question_type'>): boolean {
  return getQuestionType(question) === 'true_false';
}

export function getQuestionMaxWeight(question: Pick<Question, 'question_type'>): number {
  return isTrueFalseQuestion(question) ? TRUE_FALSE_QUESTION_WEIGHT : MCQ_QUESTION_WEIGHT;
}

export function getNormalizedTrueFalseAnswers(
  question: Pick<Question, 'tf_answers'>,
): TrueFalseBooleanTuple {
  const raw = Array.isArray(question.tf_answers) ? question.tf_answers : [];
  return [
    Boolean(raw[0]),
    Boolean(raw[1]),
    Boolean(raw[2]),
    Boolean(raw[3]),
  ];
}

export function createEmptyTrueFalseSelection(): TrueFalseSelectionTuple {
  return [null, null, null, null];
}

export function normalizeTrueFalseSelection(
  raw?: (boolean | null)[] | null,
): TrueFalseSelectionTuple {
  if (!Array.isArray(raw)) return [null, null, null, null];
  return [0, 1, 2, 3].map((i) => {
    const val = raw[i];
    return typeof val === 'boolean' ? val : null;
  }) as TrueFalseSelectionTuple;
}

export function getTrueFalseRatioByCorrectCount(matchedCount: number): number {
  const clamped = Math.max(0, Math.min(4, Math.round(matchedCount)));
  return TRUE_FALSE_RATIO_BY_MATCHES[clamped] ?? 0;
}

export interface QuestionEvaluationResult {
  questionType: QuestionType;
  maxWeight: number;
  matchedSubCount: number;
  totalSubCount: number;
  earnedRatio: number;
  earnedWeight: number;
  isFullyCorrect: boolean;
  isAnsweredAny: boolean;
  isAnsweredComplete: boolean;
}

export function evaluateQuestionResult(
  question: Pick<Question, 'question_type' | 'correct_index' | 'tf_answers'>,
  response: {
    selectedIndex?: number | null;
    tfSelected?: (boolean | null)[] | null;
  },
): QuestionEvaluationResult {
  if (isTrueFalseQuestion(question)) {
    const expected = getNormalizedTrueFalseAnswers(question);
    const picked = normalizeTrueFalseSelection(response.tfSelected);
    let matched = 0;
    let answered = 0;

    for (let i = 0; i < 4; i++) {
      if (picked[i] !== null) {
        answered += 1;
        if (picked[i] === expected[i]) {
          matched += 1;
        }
      }
    }

    const earnedRatio = getTrueFalseRatioByCorrectCount(matched);
    const earnedWeight = Number((earnedRatio * TRUE_FALSE_QUESTION_WEIGHT).toFixed(2));
    return {
      questionType: 'true_false',
      maxWeight: TRUE_FALSE_QUESTION_WEIGHT,
      matchedSubCount: matched,
      totalSubCount: 4,
      earnedRatio,
      earnedWeight,
      isFullyCorrect: matched === 4,
      isAnsweredAny: answered > 0,
      isAnsweredComplete: answered === 4,
    };
  }

  const hasPicked =
    response.selectedIndex !== null &&
    response.selectedIndex !== undefined &&
    Number.isInteger(response.selectedIndex);
  const isRight = hasPicked && response.selectedIndex === question.correct_index;

  return {
    questionType: 'mcq',
    maxWeight: MCQ_QUESTION_WEIGHT,
    matchedSubCount: isRight ? 1 : 0,
    totalSubCount: 1,
    earnedRatio: isRight ? 1 : 0,
    earnedWeight: isRight ? MCQ_QUESTION_WEIGHT : 0,
    isFullyCorrect: isRight,
    isAnsweredAny: hasPicked,
    isAnsweredComplete: hasPicked,
  };
}

export interface SessionScoreSummary {
  scoreOutOf10: number;
  totalEarnedWeight: number;
  totalMaxWeight: number;
  fullCorrectCount: number;
  mcqCount: number;
  mcqCorrectCount: number;
  tfCount: number;
  tfFullCorrectCount: number;
  tfMatchedSubCount: number;
  tfTotalSubCount: number;
  hasTrueFalse: boolean;
}

export function summarizeSessionResults(
  questions: Array<Pick<Question, 'id' | 'question_type' | 'correct_index' | 'tf_answers'>>,
  mcqAnswers: Record<string, number | undefined>,
  tfAnswers: Record<string, (boolean | null)[] | undefined>,
): SessionScoreSummary {
  let totalEarnedWeight = 0;
  let totalMaxWeight = 0;
  let fullCorrectCount = 0;
  let mcqCount = 0;
  let mcqCorrectCount = 0;
  let tfCount = 0;
  let tfFullCorrectCount = 0;
  let tfMatchedSubCount = 0;

  for (const q of questions) {
    const res = evaluateQuestionResult(q, {
      selectedIndex: mcqAnswers[q.id] ?? null,
      tfSelected: tfAnswers[q.id] ?? null,
    });
    totalEarnedWeight += res.earnedWeight;
    totalMaxWeight += res.maxWeight;
    if (res.isFullyCorrect) {
      fullCorrectCount += 1;
    }

    if (res.questionType === 'true_false') {
      tfCount += 1;
      tfMatchedSubCount += res.matchedSubCount;
      if (res.isFullyCorrect) tfFullCorrectCount += 1;
    } else {
      mcqCount += 1;
      if (res.isFullyCorrect) mcqCorrectCount += 1;
    }
  }

  const scoreOutOf10 =
    totalMaxWeight > 0 ? Number(((totalEarnedWeight / totalMaxWeight) * 10).toFixed(2)) : 0;

  return {
    scoreOutOf10,
    totalEarnedWeight: Number(totalEarnedWeight.toFixed(2)),
    totalMaxWeight,
    fullCorrectCount,
    mcqCount,
    mcqCorrectCount,
    tfCount,
    tfFullCorrectCount,
    tfMatchedSubCount,
    tfTotalSubCount: tfCount * 4,
    hasTrueFalse: tfCount > 0,
  };
}

export function formatTrueFalseKeySummary(
  question: Pick<Question, 'tf_answers'>,
  compact = false,
): string {
  const expected = getNormalizedTrueFalseAnswers(question);
  return TRUE_FALSE_SUB_LABELS.map((label, idx) =>
    compact
      ? `${label})${expected[idx] ? 'Đ' : 'S'}`
      : `${label}) ${expected[idx] ? 'Đúng' : 'Sai'}`,
  ).join(compact ? ' ' : ' • ');
}

/** Computes out-of-10 points allocated to Part I (MCQ) and Part II (True/False) using the 4:1 weighting. */
export function computePartScalePoints(
  mcqCount: number,
  tfCount: number,
): { part1Points: number; part2Points: number } {
  const totalWeight = mcqCount * MCQ_QUESTION_WEIGHT + tfCount * TRUE_FALSE_QUESTION_WEIGHT;
  if (totalWeight <= 0) {
    return { part1Points: 0, part2Points: 0 };
  }
  if (mcqCount > 0 && tfCount > 0) {
    const part1Points = Number(
      (((mcqCount * MCQ_QUESTION_WEIGHT) / totalWeight) * 10).toFixed(2),
    );
    const part2Points = Number((10 - part1Points).toFixed(2));
    return { part1Points, part2Points };
  }
  if (mcqCount > 0) {
    return { part1Points: 10, part2Points: 0 };
  }
  return { part1Points: 0, part2Points: 10 };
}

/** Formats decimal points in Vietnamese style without trailing zeroes (e.g. 6, 4, 5,5). */
export function formatPoints(value: number): string {
  const rounded = Number(value.toFixed(2));
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toString().replace('.', ',');
}
