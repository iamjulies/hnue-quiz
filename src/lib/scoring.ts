import type {
  Question,
  QuestionType,
  TrueFalseBooleanTuple,
  TrueFalseSelectionTuple,
} from '../types/database';

export const MCQ_QUESTION_WEIGHT = 1;
export const TRUE_FALSE_QUESTION_WEIGHT = 4;
export const TRUE_FALSE_MIN_SUB_ITEMS = 2;
export const TRUE_FALSE_MAX_SUB_ITEMS = 10;
export const TRUE_FALSE_SUB_LABELS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'] as const;

export const EDUCATION_PSYCH_REGEX =
  /\bpsyc\s*101\b|\bpsy\s*202\b|t[aâ]m\s*l[iíý]\s*h[oọ]c\s*gi[aá]o\s*d[uụ]c/i;

export function isEducationPsychCourseContext(params: {
  courseCode?: string | null;
  courseName?: string | null;
  topic?: string | null;
  title?: string | null;
}): boolean {
  const code = params.courseCode?.trim() || '';
  if (/^PSYC\s*101$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ''} ${params.topic || ''} ${params.title || ''}`.trim();
  return EDUCATION_PSYCH_REGEX.test(combined);
}

/**
 * GDPT 2025 Decision 764/QD-BGDDT partial-credit curve for a 4-statement True/False item:
 * 0/4 -> 0%, 1/4 -> 10%, 2/4 -> 25%, 3/4 -> 50%, 4/4 -> 100%.
 */
const TRUE_FALSE_RATIO_BY_MATCHES = [0, 0.1, 0.25, 0.5, 1] as const;

export function getTrueFalseSubLabel(index: number): string {
  return TRUE_FALSE_SUB_LABELS[index] ?? String.fromCharCode(97 + index);
}

export function getQuestionType(question: Pick<Question, 'question_type'>): QuestionType {
  return question.question_type === 'true_false' ? 'true_false' : 'mcq';
}

export function isTrueFalseQuestion(question: Pick<Question, 'question_type'>): boolean {
  return getQuestionType(question) === 'true_false';
}

export function getQuestionMaxWeight(
  question: Pick<Question, 'question_type'> & {
    options?: string[] | null;
    tf_answers?: boolean[] | null;
  },
): number {
  return isTrueFalseQuestion(question)
    ? getTrueFalseSubCount(question)
    : MCQ_QUESTION_WEIGHT;
}

export function getTrueFalseSubCount(question: {
  options?: string[] | null;
  tf_answers?: boolean[] | null;
}): number {
  const optLen = Array.isArray(question.options) ? question.options.length : 0;
  const tfLen = Array.isArray(question.tf_answers) ? question.tf_answers.length : 0;
  const base = optLen >= TRUE_FALSE_MIN_SUB_ITEMS ? optLen : tfLen >= TRUE_FALSE_MIN_SUB_ITEMS ? tfLen : 4;
  return Math.max(TRUE_FALSE_MIN_SUB_ITEMS, Math.min(TRUE_FALSE_MAX_SUB_ITEMS, base));
}

export function getNormalizedTrueFalseAnswers(question: {
  tf_answers?: boolean[] | null;
  options?: string[] | null;
}): TrueFalseBooleanTuple {
  const raw = Array.isArray(question.tf_answers) ? question.tf_answers : [];
  const count = getTrueFalseSubCount(question);
  return Array.from({ length: count }, (_, i) => Boolean(raw[i]));
}

export function createEmptyTrueFalseSelection(subCount = 4): TrueFalseSelectionTuple {
  const clamped = Math.max(
    TRUE_FALSE_MIN_SUB_ITEMS,
    Math.min(TRUE_FALSE_MAX_SUB_ITEMS, Math.round(subCount) || 4),
  );
  return Array.from({ length: clamped }, () => null);
}

export function normalizeTrueFalseSelection(
  raw?: (boolean | null)[] | null,
  subCount?: number,
): TrueFalseSelectionTuple {
  const targetLen =
    typeof subCount === 'number' && Number.isFinite(subCount)
      ? Math.max(TRUE_FALSE_MIN_SUB_ITEMS, Math.min(TRUE_FALSE_MAX_SUB_ITEMS, Math.round(subCount)))
      : Array.isArray(raw) && raw.length >= TRUE_FALSE_MIN_SUB_ITEMS
        ? Math.min(TRUE_FALSE_MAX_SUB_ITEMS, raw.length)
        : 4;
  if (!Array.isArray(raw)) return createEmptyTrueFalseSelection(targetLen);
  return Array.from({ length: targetLen }, (_, i) => {
    const val = raw[i];
    return typeof val === 'boolean' ? val : null;
  });
}

export function getTrueFalseRatioByCorrectCount(matchedCount: number): number {
  const clamped = Math.max(0, Math.min(4, Math.round(matchedCount)));
  return TRUE_FALSE_RATIO_BY_MATCHES[clamped] ?? 0;
}

export interface ScoringEvaluationOptions {
  /** Forces uniform linear per-statement credit (`matched / totalSub`) instead of THPT tiered curve. */
  linearTrueFalse?: boolean;
  /** Education Psychology (PSYC101) always scores True/False statements linearly (no THPT curve). */
  isEducationPsych?: boolean;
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
  usesLinearTrueFalse?: boolean;
}

export function evaluateQuestionResult(
  question: Pick<Question, 'question_type' | 'correct_index' | 'tf_answers'> & {
    options?: string[] | null;
  },
  response: {
    selectedIndex?: number | null;
    tfSelected?: (boolean | null)[] | null;
  },
  options?: ScoringEvaluationOptions,
): QuestionEvaluationResult {
  if (isTrueFalseQuestion(question)) {
    const expected = getNormalizedTrueFalseAnswers(question);
    const totalSubCount = expected.length;
    const picked = normalizeTrueFalseSelection(response.tfSelected, totalSubCount);
    let matched = 0;
    let answered = 0;

    for (let i = 0; i < totalSubCount; i++) {
      if (picked[i] !== null) {
        answered += 1;
        if (picked[i] === expected[i]) {
          matched += 1;
        }
      }
    }

    const maxWeight = totalSubCount;
    const usesLinearTrueFalse =
      totalSubCount !== 4 || Boolean(options?.linearTrueFalse || options?.isEducationPsych);
    const earnedRatio = usesLinearTrueFalse
      ? totalSubCount > 0
        ? Number((matched / totalSubCount).toFixed(4))
        : 0
      : getTrueFalseRatioByCorrectCount(matched);
    const earnedWeight = usesLinearTrueFalse
      ? matched
      : Number((earnedRatio * maxWeight).toFixed(2));
    return {
      questionType: 'true_false',
      maxWeight,
      matchedSubCount: matched,
      totalSubCount,
      earnedRatio,
      earnedWeight,
      isFullyCorrect: matched === totalSubCount,
      isAnsweredAny: answered > 0,
      isAnsweredComplete: answered === totalSubCount,
      usesLinearTrueFalse,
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
  usesLinearTrueFalse: boolean;
}

export function summarizeSessionResults(
  questions: Array<
    Pick<Question, 'id' | 'question_type' | 'correct_index' | 'tf_answers'> & {
      options?: string[] | null;
    }
  >,
  mcqAnswers: Record<string, number | undefined>,
  tfAnswers: Record<string, (boolean | null)[] | undefined>,
  options?: ScoringEvaluationOptions,
): SessionScoreSummary {
  let totalEarnedWeight = 0;
  let totalMaxWeight = 0;
  let fullCorrectCount = 0;
  let mcqCount = 0;
  let mcqCorrectCount = 0;
  let tfCount = 0;
  let tfFullCorrectCount = 0;
  let tfMatchedSubCount = 0;
  let tfTotalSubCount = 0;
  let usesLinearTrueFalse = Boolean(options?.linearTrueFalse || options?.isEducationPsych);

  for (const q of questions) {
    const res = evaluateQuestionResult(
      q,
      {
        selectedIndex: mcqAnswers[q.id] ?? null,
        tfSelected: tfAnswers[q.id] ?? null,
      },
      options,
    );
    totalEarnedWeight += res.earnedWeight;
    totalMaxWeight += res.maxWeight;
    if (res.isFullyCorrect) {
      fullCorrectCount += 1;
    }

    if (res.questionType === 'true_false') {
      tfCount += 1;
      tfMatchedSubCount += res.matchedSubCount;
      tfTotalSubCount += res.totalSubCount;
      if (res.usesLinearTrueFalse) usesLinearTrueFalse = true;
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
    tfTotalSubCount,
    hasTrueFalse: tfCount > 0,
    usesLinearTrueFalse,
  };
}

export function formatTrueFalseKeySummary(
  question: Pick<Question, 'tf_answers'> & { options?: string[] | null },
  compact = false,
): string {
  const expected = getNormalizedTrueFalseAnswers(question);
  return expected
    .map((val, idx) => {
      const label = getTrueFalseSubLabel(idx);
      return compact ? `${label})${val ? 'Đ' : 'S'}` : `${label}) ${val ? 'Đúng' : 'Sai'}`;
    })
    .join(compact ? ' ' : ' • ');
}

/**
 * Computes out-of-10 points allocated to Part I (MCQ) and Part II (True/False).
 * Each MCQ item has weight 1 and each True/False question has weight equal to its number of sub-statements
 * (e.g. 4 for standard THPT, 5..10 for expanded True/False). When `tfTotalWeight` is omitted, falls back
 * to `tfCount * TRUE_FALSE_QUESTION_WEIGHT` (4 per question).
 */
export function computePartScalePoints(
  mcqCount: number,
  tfCount: number,
  tfTotalWeight?: number,
): { part1Points: number; part2Points: number } {
  const part1Weight = Math.max(0, mcqCount) * MCQ_QUESTION_WEIGHT;
  const part2Weight =
    tfTotalWeight !== undefined
      ? Math.max(0, tfTotalWeight)
      : Math.max(0, tfCount) * TRUE_FALSE_QUESTION_WEIGHT;
  const totalWeight = part1Weight + part2Weight;
  if (totalWeight <= 0) {
    return { part1Points: 0, part2Points: 0 };
  }
  if (part1Weight > 0 && part2Weight > 0) {
    const part1Points = Number(((part1Weight / totalWeight) * 10).toFixed(2));
    const part2Points = Number((10 - part1Points).toFixed(2));
    return { part1Points, part2Points };
  }
  if (part1Weight > 0) {
    return { part1Points: 10, part2Points: 0 };
  }
  return { part1Points: 0, part2Points: 10 };
}

export function computePartScalePointsFromQuestions(
  questions: Array<
    Pick<Question, 'question_type'> & {
      options?: string[] | null;
      tf_answers?: boolean[] | null;
    }
  >,
): { part1Points: number; part2Points: number } {
  let mcqCount = 0;
  let tfCount = 0;
  let tfTotalWeight = 0;
  for (const q of questions) {
    if (isTrueFalseQuestion(q)) {
      tfCount += 1;
      tfTotalWeight += getQuestionMaxWeight(q);
    } else {
      mcqCount += 1;
    }
  }
  return computePartScalePoints(mcqCount, tfCount, tfTotalWeight);
}

/** Formats decimal points in Vietnamese style without trailing zeroes (e.g. 6, 4, 5,5). */
export function formatPoints(value: number): string {
  const rounded = Number(value.toFixed(2));
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toString().replace('.', ',');
}

export function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Keeps consecutive questions sharing the exact same non-empty passage grouped together when shuffling. */
export function shuffleRespectingPassages<T extends Pick<Question, 'passage'>>(
  pool: T[],
): T[] {
  const blocks: T[][] = [];
  for (const q of pool) {
    const p = q.passage?.trim() || '';
    const lastBlock = blocks[blocks.length - 1];
    if (p && lastBlock && (lastBlock[0].passage?.trim() || '') === p) {
      lastBlock.push(q);
    } else {
      blocks.push([q]);
    }
  }
  return shuffleArray(blocks).flat();
}

type EnglishQuestionGroup = 'vocab_grammar' | 'pet_part1' | 'pet_part3' | 'pet_part5';

function isClozePassageQuestion(q: Pick<Question, 'passage' | 'content'>): boolean {
  const p = q.passage?.trim() || '';
  if (!p) return false;
  if (/(\(\s*\d+\s*\)\s*(?:_{2,}|\.{2,}|…)|_{2,}\s*\(\s*\d+\s*\))/.test(p)) {
    return true;
  }
  if (/\(\s*1\s*\)/.test(p) && /\(\s*2\s*\)/.test(p)) {
    return true;
  }
  return /\b(?:best\s+fits|fits\s+gap|gap\s*\(?\s*\d+\s*\)?)\b/i.test(q.content || '');
}

function extractClozeGapIndex(content: string): number | null {
  const m = content.match(
    /\b(?:gap|question)\s*\(?\s*(\d+)\s*\)?|\bchỗ\s*trống\s*\(?\s*(\d+)\s*\)?/i,
  );
  if (!m) return null;
  const numStr = m[1] || m[2] || m[3];
  const parsed = numStr ? Number(numStr) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function classifyEnglishQuestionGroup(
  q: Pick<Question, 'passage' | 'content'>,
  passageRefCount: number,
): EnglishQuestionGroup {
  const p = q.passage?.trim() || '';
  if (!p) return 'vocab_grammar';
  if (isClozePassageQuestion(q)) return 'pet_part5';
  if (passageRefCount > 1) return 'pet_part3';
  const wordCount = p.split(/\s+/).filter(Boolean).length;
  const isBlockquoteNotice = /^\s*>/.test(p);
  if (!isBlockquoteNotice && wordCount > 115) return 'pet_part3';
  return 'pet_part1';
}

function orderEnglishSubPool<T extends Pick<Question, 'passage' | 'content'>>(
  subPool: T[],
  shuffle: boolean,
  referencePool: ReadonlyArray<Pick<Question, 'passage' | 'content'>>,
): T[] {
  if (subPool.length === 0) return [];

  const passageCounts = new Map<string, number>();
  for (const refQ of referencePool) {
    const p = refQ.passage?.trim() || '';
    if (p) {
      passageCounts.set(p, (passageCounts.get(p) ?? 0) + 1);
    }
  }

  const vocabItems: T[] = [];
  const part1Blocks: T[][] = [];
  const part1Map = new Map<string, T[]>();
  const part3Blocks: T[][] = [];
  const part3Map = new Map<string, T[]>();
  const part5Blocks: T[][] = [];
  const part5Map = new Map<string, T[]>();

  for (const q of subPool) {
    const p = q.passage?.trim() || '';
    const refCount = p ? Math.max(1, passageCounts.get(p) ?? 1) : 0;
    const group = classifyEnglishQuestionGroup(q, refCount);

    if (group === 'vocab_grammar') {
      vocabItems.push(q);
    } else if (group === 'pet_part1') {
      let block = part1Map.get(p);
      if (!block) {
        block = [];
        part1Map.set(p, block);
        part1Blocks.push(block);
      }
      block.push(q);
    } else if (group === 'pet_part3') {
      let block = part3Map.get(p);
      if (!block) {
        block = [];
        part3Map.set(p, block);
        part3Blocks.push(block);
      }
      block.push(q);
    } else {
      let block = part5Map.get(p);
      if (!block) {
        block = [];
        part5Map.set(p, block);
        part5Blocks.push(block);
      }
      block.push(q);
    }
  }

  for (const block of part5Blocks) {
    if (block.length > 1) {
      const gapNums = block.map((q) => extractClozeGapIndex(q.content));
      if (gapNums.every((n): n is number => n !== null)) {
        const withIdx = block.map((q, idx) => ({ q, gap: gapNums[idx], idx }));
        withIdx.sort((a, b) => a.gap - b.gap || a.idx - b.idx);
        block.splice(0, block.length, ...withIdx.map((x) => x.q));
      }
    }
  }

  const orderedVocab = shuffle ? shuffleArray(vocabItems) : vocabItems;
  const orderedPart1 = (shuffle ? shuffleArray(part1Blocks) : part1Blocks).flat();
  const orderedPart3 = (shuffle ? shuffleArray(part3Blocks) : part3Blocks).flat();
  const orderedPart5 = (shuffle ? shuffleArray(part5Blocks) : part5Blocks).flat();

  return [...orderedVocab, ...orderedPart1, ...orderedPart3, ...orderedPart5];
}

/**
 * Orders questions so Part I (MCQ) always precedes Part II (True/False), shuffling only within each part.
 * For English (Cambridge PET) quizzes, orders Part I into:
 * 1) Vocab & Grammar -> 2) PET Part 1 -> 3) PET Part 3 -> 4) PET Part 5,
 * shuffling strictly within each group while keeping shared-passage blocks (and Cloze gap sequence) intact.
 */
export function orderQuestionsByPartAndShuffle<
  T extends Pick<Question, 'question_type' | 'passage' | 'content'>,
>(
  pool: T[],
  shuffle: boolean,
  options?: { isEnglish?: boolean; referencePool?: ReadonlyArray<T> },
): T[] {
  const isEnglish = Boolean(options?.isEnglish);
  const referencePool = options?.referencePool ?? pool;
  const mcqPool = pool.filter((q) => !isTrueFalseQuestion(q));
  const tfPool = pool.filter((q) => isTrueFalseQuestion(q));

  const orderPart = (subPool: T[]): T[] => {
    if (isEnglish) {
      return orderEnglishSubPool(subPool, shuffle, referencePool);
    }
    return shuffle ? shuffleRespectingPassages(subPool) : [...subPool];
  };

  if (mcqPool.length > 0 && tfPool.length > 0) {
    return [...orderPart(mcqPool), ...orderPart(tfPool)];
  }
  return orderPart(pool);
}
