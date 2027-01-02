import type {
  DropdownMatchItem,
  Question,
  QuestionType,
  TrueFalseBooleanTuple,
  TrueFalseSelectionTuple,
} from '../types/database';
import {
  extractStoredWritingGrade,
  parseWritingResponse,
  type WritingGradeResult,
} from './writingTasks';

export const MCQ_QUESTION_WEIGHT = 1;
export const TRUE_FALSE_QUESTION_WEIGHT = 4;
export const SHORT_ANSWER_QUESTION_WEIGHT = 1;
export const MULTI_SELECT_QUESTION_WEIGHT = 1;
export const DROPDOWN_MATCH_QUESTION_WEIGHT = 1;
export const WRITING_QUESTION_WEIGHT = 20;
export const TRUE_FALSE_MIN_SUB_ITEMS = 2;
export const TRUE_FALSE_MAX_SUB_ITEMS = 10;
export const TRUE_FALSE_SUB_LABELS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'] as const;

export const EDUCATION_PSYCH_REGEX =
  /\bpsyc\s*101\b|\bpsy\s*202\b|t[aâ]m\s*l[iíý]\s*h[oọ]c\s*gi[aá]o\s*d[uụ]c/i;

export const MATRIX_THEORY_REGEX =
  /\bmath\s*160\b|nh[aậ]p\s*m[oô]n\s*l[yý]\s*thuy[eế]t\s*ma\s*tr[aậ]n|l[yý]\s*thuy[eế]t\s*ma\s*tr[aậ]n/i;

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

export function isMatrixTheoryCourseContext(params: {
  courseCode?: string | null;
  courseName?: string | null;
  topic?: string | null;
  title?: string | null;
}): boolean {
  const code = params.courseCode?.trim() || '';
  if (/^MATH\s*160$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ''} ${params.topic || ''} ${params.title || ''}`.trim();
  return MATRIX_THEORY_REGEX.test(combined);
}

export const THPT_COURSE_SCHOOL_NAME = 'Ôn thi THPT Quốc gia';

export function isThptCourseContext(params: {
  courseCode?: string | null;
  courseSchool?: string | null;
  courseName?: string | null;
  title?: string | null;
}): boolean {
  const code = (params.courseCode || '').trim().toUpperCase();
  const school = (params.courseSchool || '').trim();
  return school === THPT_COURSE_SCHOOL_NAME || code.startsWith('THPT-');
}

export function isThptMathCourseContext(params: {
  courseCode?: string | null;
  courseSchool?: string | null;
  courseName?: string | null;
  title?: string | null;
}): boolean {
  const code = (params.courseCode || '').trim().toUpperCase();
  if (code === 'THPT-TOAN') return true;
  if (!isThptCourseContext(params)) return false;
  const name = (params.courseName || '').trim().toLowerCase();
  return /\bto[aá]n\b/i.test(name);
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
  if (question.question_type === 'true_false') return 'true_false';
  if (question.question_type === 'short_answer') return 'short_answer';
  if (question.question_type === 'multi_select') return 'multi_select';
  if (question.question_type === 'dropdown_match') return 'dropdown_match';
  if (question.question_type === 'writing') return 'writing';
  return 'mcq';
}

export function isMcqQuestion(question: Pick<Question, 'question_type'>): boolean {
  return getQuestionType(question) === 'mcq';
}

export function isTrueFalseQuestion(question: Pick<Question, 'question_type'>): boolean {
  return getQuestionType(question) === 'true_false';
}

export function isShortAnswerQuestion(question: Pick<Question, 'question_type'>): boolean {
  return getQuestionType(question) === 'short_answer';
}

export function isMultiSelectQuestion(question: Pick<Question, 'question_type'>): boolean {
  return getQuestionType(question) === 'multi_select';
}

export function isDropdownMatchQuestion(question: Pick<Question, 'question_type'>): boolean {
  return getQuestionType(question) === 'dropdown_match';
}

export function isWritingQuestion(question: Pick<Question, 'question_type'>): boolean {
  return getQuestionType(question) === 'writing';
}

export function getQuestionMaxWeight(
  question: Pick<Question, 'question_type'> & {
    options?: string[] | null;
    tf_answers?: boolean[] | null;
  },
): number {
  if (isWritingQuestion(question)) {
    return WRITING_QUESTION_WEIGHT;
  }
  if (isTrueFalseQuestion(question)) {
    return getTrueFalseSubCount(question);
  }
  if (isShortAnswerQuestion(question)) {
    return SHORT_ANSWER_QUESTION_WEIGHT;
  }
  if (isMultiSelectQuestion(question)) {
    return MULTI_SELECT_QUESTION_WEIGHT;
  }
  if (isDropdownMatchQuestion(question)) {
    return DROPDOWN_MATCH_QUESTION_WEIGHT;
  }
  return MCQ_QUESTION_WEIGHT;
}

export function getNormalizedCorrectIndices(question: {
  correct_indices?: number[] | null;
  options?: string[] | null;
}): number[] {
  if (!Array.isArray(question.correct_indices)) return [];
  const optLen = Array.isArray(question.options) ? question.options.length : Number.POSITIVE_INFINITY;
  const unique = new Set<number>();
  for (const idx of question.correct_indices) {
    const n = Number(idx);
    if (Number.isInteger(n) && n >= 0 && n < optLen) {
      unique.add(n);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}

export function getNormalizedMatchItems(question: {
  match_items?: DropdownMatchItem[] | null;
}): DropdownMatchItem[] {
  if (!Array.isArray(question.match_items)) return [];
  return question.match_items
    .map((item) => {
      const label = String(item?.label ?? '').trim();
      const choices = Array.isArray(item?.choices)
        ? item.choices.map((c) => String(c ?? '').trim()).filter(Boolean)
        : [];
      const answer = String(item?.answer ?? '').trim();
      return { label, choices, answer };
    })
    .filter((item) => item.label.length > 0 || item.choices.length > 0 || item.answer.length > 0);
}

export function getNormalizedShortAnswers(question: {
  short_answers?: string[] | null;
}): string[] {
  if (!Array.isArray(question.short_answers)) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of question.short_answers) {
    const val = String(item ?? '')
      .normalize('NFC')
      .trim();
    if (!val || seen.has(val)) continue;
    seen.add(val);
    cleaned.push(val);
  }
  return cleaned;
}

/**
 * Normalizes a THPT short answer string:
 * - NFC & trims whitespace, collapses spaces, removes spaces adjacent to leading sign
 * - Maps Unicode minus characters (−, –, —) to ASCII '-'
 * - Removes leading '+' on positive numbers (e.g. "+5" -> "5")
 * - Converts decimal commas ',' to dots '.' and lowercases text
 */
export function normalizeShortAnswer(raw?: string | null): string {
  let s = String(raw ?? '')
    .normalize('NFC')
    .trim()
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^([+-])\s+(\d)/, '$1$2')
    .replace(/,/g, '.')
    .toLowerCase();
  if (/^\+(?:\d|\.)/.test(s)) {
    s = s.slice(1);
  }
  return s;
}

/**
 * Parses strictly an integer or finite decimal number (no fractions like `1/2`, per THPT exam rules).
 */
export function parseShortDecimalValue(raw?: string | null): number | null {
  const s = normalizeShortAnswer(raw).replace(/\s+/g, '');
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) {
    return null;
  }
  const num = Number(s);
  if (!Number.isFinite(num)) return null;
  return Object.is(num, -0) ? 0 : num;
}

export function isShortAnswerMatch(
  userText?: string | null,
  acceptedAnswers?: string[] | null,
): boolean {
  const normUser = normalizeShortAnswer(userText);
  if (!normUser) return false;
  const compactUser = normUser.replace(/\s+/g, '');
  const userNum = parseShortDecimalValue(normUser);

  for (const candidate of acceptedAnswers ?? []) {
    const normCand = normalizeShortAnswer(candidate);
    if (!normCand) continue;
    if (normUser === normCand || compactUser === normCand.replace(/\s+/g, '')) {
      return true;
    }
    if (userNum !== null) {
      const candNum = parseShortDecimalValue(normCand);
      if (candNum !== null && Math.abs(userNum - candNum) <= 1e-9) {
        return true;
      }
    }
  }
  return false;
}

export function sanitizeShortAnswerInput(raw: string): string {
  let cleaned = raw.replace(/[^0-9\-,.]/g, '');
  const hasLeadingMinus = cleaned.startsWith('-');
  cleaned = cleaned.replace(/-/g, '');
  if (hasLeadingMinus) {
    cleaned = `-${cleaned}`;
  }
  return cleaned.slice(0, 4);
}

/**
 * Detects whether a `short_answer` question expects free-text / word / date / time answers
 * (e.g. Cambridge PET Listening Part 3 gap-fill) instead of a <=4-char THPT numeric value.
 */
export function isTextShortAnswerQuestion(question: {
  short_answers?: string[] | null;
  passage?: string | null;
}): boolean {
  const answers = getNormalizedShortAnswers(question);
  if (answers.some((ans) => /[\p{L}:/\s]/u.test(ans) || ans.length > 4)) {
    return true;
  }
  return Boolean(question.passage && /```audio\b/i.test(question.passage));
}

export function hasSvgMarkup(text?: string | null): boolean {
  if (!text) return false;
  return /```svg\b|<svg\b/i.test(text);
}

export function hasSvgInQuestionOptions(options?: ReadonlyArray<string> | null): boolean {
  if (!Array.isArray(options) || options.length === 0) return false;
  return options.some((opt) => hasSvgMarkup(opt));
}

export function hasOptionImages(optionImages?: ReadonlyArray<string | null> | null): boolean {
  if (!Array.isArray(optionImages) || optionImages.length === 0) return false;
  return optionImages.some((url) => typeof url === 'string' && url.trim().length > 0);
}

export function getOptionImageUrl(
  question?: { option_images?: ReadonlyArray<string | null> | null } | null,
  origIdx?: number,
): string | null {
  if (!question || !Array.isArray(question.option_images) || origIdx === undefined) return null;
  const raw = question.option_images[origIdx];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

export function hasVisualInQuestionOptions(question?: {
  options?: ReadonlyArray<string> | null;
  option_images?: ReadonlyArray<string | null> | null;
} | null): boolean {
  if (!question) return false;
  return hasOptionImages(question.option_images) || hasSvgInQuestionOptions(question.options);
}

const FIXED_LETTER_OPTION_RE =
  /^(?:(?:picture|image|photo|drawing|figure|diagram|option|panel|text|sentence|place|tranh|hình|ảnh|khung|đoạn)\s+)?[A-H](?:[.)])?$/i;

/**
 * Locks option shuffling when a question uses:
 * - A single shared A/B/C(/D) illustration in `content` or `passage` paired with letter-based option labels.
 * - Fixed letter options A–H (e.g. PET Part 2 Matching).
 * - 7–8 aligned options (e.g. PET Part 2 / Part 4 Gapped Text) so A–H labels stay consistent across the passage.
 * Returns false when each option contains its own individual `<svg>` or `option_images`.
 */
export function shouldLockOptionShuffle(question: {
  content?: string | null;
  passage?: string | null;
  options?: ReadonlyArray<string> | null;
  option_images?: ReadonlyArray<string | null> | null;
}): boolean {
  const opts = Array.isArray(question.options) ? question.options : [];
  if (opts.length === 0) return false;
  if (hasOptionImages(question.option_images)) return false;
  if (hasSvgInQuestionOptions(opts)) return false;
  if (opts.length >= 7) {
    return true;
  }
  if (opts.every((opt) => FIXED_LETTER_OPTION_RE.test(opt.trim()))) {
    return true;
  }
  const combined = `${question.passage || ''}\n${question.content || ''}`;
  if (hasSvgMarkup(combined) && />A<[\s\S]*>B<[\s\S]*>C</.test(combined)) {
    return true;
  }
  return false;
}

export function buildSharedDropdownChoices(
  items: DropdownMatchItem[],
  deterministicShuffleKey?: string,
): string[] {
  const bank: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    for (const rawChoice of [...(item.choices ?? []), item.answer]) {
      const val = String(rawChoice ?? '').trim();
      if (val && !seen.has(val)) {
        seen.add(val);
        bank.push(val);
      }
    }
  }
  if (!deterministicShuffleKey || bank.length <= 1) {
    return bank;
  }
  let seed = 2166136261;
  for (let i = 0; i < deterministicShuffleKey.length; i++) {
    seed ^= deterministicShuffleKey.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  const copy = [...bank];
  for (let i = copy.length - 1; i > 0; i--) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const j = (seed >>> 0) % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function formatShortAnswerKey(
  question: { short_answers?: string[] | null },
  includeVariants = false,
): string {
  const list = getNormalizedShortAnswers(question);
  if (list.length === 0) return '—';
  if (!includeVariants || list.length === 1) return list[0];
  return `${list[0]} (hoặc ${list.slice(1).join(', ')})`;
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
  /** Matrix Theory (MATH160) scores Short Answer with weight 2 (0.5pt vs 0.25pt MCQ in 24+8 KTHP). */
  isMatrixTheory?: boolean;
  /** Toán THPT 2025+ scores Short Answer with weight 2 (0.5pt/câu vs 0.25pt MCQ). */
  isThptMath?: boolean;
  /** Optional explicit weight per short-answer question (defaults to 2 when `isMatrixTheory` or `isThptMath`, else 1). */
  shortAnswerWeight?: number;
  /** Optional map of short-answer responses keyed by question id when calling `summarizeSessionResults`. */
  shortAnswers?: Record<string, string | undefined>;
  /** Optional map of multi-select responses keyed by question id. */
  multiSelectAnswers?: Record<string, number[] | undefined>;
  /** Optional map of dropdown-match responses keyed by question id. */
  dropdownMatchAnswers?: Record<
    string,
    (string | null)[] | Record<string, string | null | undefined> | undefined
  >;
  /** Optional map of AI-evaluated Writing rubric grades keyed by question id. */
  writingGrades?: Record<string, WritingGradeResult | undefined>;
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
    id?: string;
    options?: string[] | null;
    short_answers?: string[] | null;
    correct_indices?: number[] | null;
    match_items?: DropdownMatchItem[] | null;
  },
  response: {
    selectedIndex?: number | null;
    selectedIndices?: number[] | null;
    tfSelected?: (boolean | null)[] | null;
    shortAnswerText?: string | null;
    matchAnswers?: (string | null)[] | Record<string, string | null | undefined> | null;
    writingGrade?: WritingGradeResult | null;
  },
  options?: ScoringEvaluationOptions,
): QuestionEvaluationResult {
  if (isWritingQuestion(question)) {
    const parsedResp = parseWritingResponse(response.shortAnswerText);
    const hasEntered = parsedResp.text.trim().length > 0;
    const grade =
      response.writingGrade ??
      (question.id ? options?.writingGrades?.[question.id] : undefined) ??
      extractStoredWritingGrade(response.matchAnswers);
    const scoreOutOf5 = grade ? Math.min(5, Math.max(0, Number(grade.totalScore) || 0)) : 0;
    const earnedRatio = Number((scoreOutOf5 / 5).toFixed(4));
    return {
      questionType: 'writing',
      maxWeight: WRITING_QUESTION_WEIGHT,
      matchedSubCount: grade ? Math.round(scoreOutOf5 * 4) : 0,
      totalSubCount: 20,
      earnedRatio,
      earnedWeight: Number((WRITING_QUESTION_WEIGHT * earnedRatio).toFixed(2)),
      isFullyCorrect: Boolean(grade && scoreOutOf5 >= 3.0),
      isAnsweredAny: hasEntered,
      isAnsweredComplete: hasEntered,
    };
  }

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

  if (isShortAnswerQuestion(question)) {
    const accepted = getNormalizedShortAnswers(question);
    const normalizedInput = normalizeShortAnswer(response.shortAnswerText);
    const hasEntered = normalizedInput.length > 0;
    const isRight = hasEntered && isShortAnswerMatch(response.shortAnswerText, accepted);
    const resolvedShortWeight =
      options?.shortAnswerWeight && options.shortAnswerWeight > 0
        ? options.shortAnswerWeight
        : options?.isMatrixTheory || options?.isThptMath
          ? 2
          : SHORT_ANSWER_QUESTION_WEIGHT;

    return {
      questionType: 'short_answer',
      maxWeight: resolvedShortWeight,
      matchedSubCount: isRight ? 1 : 0,
      totalSubCount: 1,
      earnedRatio: isRight ? 1 : 0,
      earnedWeight: isRight ? resolvedShortWeight : 0,
      isFullyCorrect: isRight,
      isAnsweredAny: hasEntered,
      isAnsweredComplete: hasEntered,
    };
  }

  if (isMultiSelectQuestion(question)) {
    const expected = getNormalizedCorrectIndices(question);
    const rawPicked = Array.isArray(response.selectedIndices) ? response.selectedIndices : [];
    const pickedSet = new Set<number>();
    const optLen = Array.isArray(question.options) ? question.options.length : Number.POSITIVE_INFINITY;
    for (const idx of rawPicked) {
      const n = Number(idx);
      if (Number.isInteger(n) && n >= 0 && n < optLen) {
        pickedSet.add(n);
      }
    }
    const hasPicked = pickedSet.size > 0;
    const isRight =
      expected.length > 0 &&
      pickedSet.size === expected.length &&
      expected.every((idx) => pickedSet.has(idx));

    return {
      questionType: 'multi_select',
      maxWeight: MULTI_SELECT_QUESTION_WEIGHT,
      matchedSubCount: isRight ? 1 : 0,
      totalSubCount: 1,
      earnedRatio: isRight ? 1 : 0,
      earnedWeight: isRight ? MULTI_SELECT_QUESTION_WEIGHT : 0,
      isFullyCorrect: isRight,
      isAnsweredAny: hasPicked,
      isAnsweredComplete: hasPicked,
    };
  }

  if (isDropdownMatchQuestion(question)) {
    const expectedItems = getNormalizedMatchItems(question);
    const totalSubCount = expectedItems.length;
    const rawMap = response.matchAnswers;
    let answered = 0;
    let matched = 0;

    for (let i = 0; i < totalSubCount; i++) {
      const item = expectedItems[i];
      const pickedRaw = Array.isArray(rawMap)
        ? rawMap[i]
        : rawMap && typeof rawMap === 'object'
          ? rawMap[String(i)] ?? rawMap[item.label]
          : null;
      const picked = String(pickedRaw ?? '').trim();
      if (picked.length > 0) {
        answered += 1;
        if (picked === item.answer) {
          matched += 1;
        }
      }
    }

    const isRight = totalSubCount > 0 && matched === totalSubCount && answered === totalSubCount;

    return {
      questionType: 'dropdown_match',
      maxWeight: DROPDOWN_MATCH_QUESTION_WEIGHT,
      matchedSubCount: matched,
      totalSubCount: Math.max(1, totalSubCount),
      earnedRatio: isRight ? 1 : 0,
      earnedWeight: isRight ? DROPDOWN_MATCH_QUESTION_WEIGHT : 0,
      isFullyCorrect: isRight,
      isAnsweredAny: answered > 0,
      isAnsweredComplete: totalSubCount > 0 && answered === totalSubCount,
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
  shortAnswerCount: number;
  shortAnswerCorrectCount: number;
  multiSelectCount: number;
  multiSelectCorrectCount: number;
  dropdownMatchCount: number;
  dropdownMatchCorrectCount: number;
  writingCount: number;
  writingCorrectCount: number;
  hasTrueFalse: boolean;
  hasShortAnswer: boolean;
  hasMultiSelect: boolean;
  hasDropdownMatch: boolean;
  hasWriting: boolean;
  usesLinearTrueFalse: boolean;
  part1EarnedWeight: number;
  part1MaxWeight: number;
  part2EarnedWeight: number;
  part2MaxWeight: number;
  part3EarnedWeight: number;
  part3MaxWeight: number;
  part1EarnedPoints: number;
  part2EarnedPoints: number;
  part3EarnedPoints: number;
}

export function summarizeSessionResults(
  questions: Array<
    Pick<Question, 'id' | 'question_type' | 'correct_index' | 'tf_answers'> & {
      options?: string[] | null;
      short_answers?: string[] | null;
      correct_indices?: number[] | null;
      match_items?: DropdownMatchItem[] | null;
    }
  >,
  mcqAnswers: Record<string, number | undefined>,
  tfAnswers: Record<string, (boolean | null)[] | undefined>,
  options?: ScoringEvaluationOptions,
): SessionScoreSummary {
  let totalEarnedWeight = 0;
  let totalMaxWeight = 0;
  let part1EarnedWeight = 0;
  let part1MaxWeight = 0;
  let part2EarnedWeight = 0;
  let part2MaxWeight = 0;
  let part3EarnedWeight = 0;
  let part3MaxWeight = 0;
  let fullCorrectCount = 0;
  let mcqCount = 0;
  let mcqCorrectCount = 0;
  let tfCount = 0;
  let tfFullCorrectCount = 0;
  let tfMatchedSubCount = 0;
  let tfTotalSubCount = 0;
  let shortAnswerCount = 0;
  let shortAnswerCorrectCount = 0;
  let multiSelectCount = 0;
  let multiSelectCorrectCount = 0;
  let dropdownMatchCount = 0;
  let dropdownMatchCorrectCount = 0;
  let writingCount = 0;
  let writingCorrectCount = 0;
  let usesLinearTrueFalse = Boolean(options?.linearTrueFalse || options?.isEducationPsych);
  const shortAnswersMap = options?.shortAnswers ?? {};
  const multiSelectAnswersMap = options?.multiSelectAnswers ?? {};
  const dropdownMatchAnswersMap = options?.dropdownMatchAnswers ?? {};
  const writingGradesMap = options?.writingGrades ?? {};

  for (const q of questions) {
    const res = evaluateQuestionResult(
      q,
      {
        selectedIndex: mcqAnswers[q.id] ?? null,
        selectedIndices: multiSelectAnswersMap[q.id] ?? null,
        tfSelected: tfAnswers[q.id] ?? null,
        shortAnswerText: shortAnswersMap[q.id] ?? null,
        matchAnswers: dropdownMatchAnswersMap[q.id] ?? null,
        writingGrade: writingGradesMap[q.id] ?? null,
      },
      options,
    );
    totalEarnedWeight += res.earnedWeight;
    totalMaxWeight += res.maxWeight;
    if (res.isFullyCorrect) {
      fullCorrectCount += 1;
    }

    if (res.questionType === 'writing') {
      writingCount += 1;
      part3EarnedWeight += res.earnedWeight;
      part3MaxWeight += res.maxWeight;
      if (res.isFullyCorrect) writingCorrectCount += 1;
    } else if (res.questionType === 'true_false') {
      tfCount += 1;
      part2EarnedWeight += res.earnedWeight;
      part2MaxWeight += res.maxWeight;
      tfMatchedSubCount += res.matchedSubCount;
      tfTotalSubCount += res.totalSubCount;
      if (res.usesLinearTrueFalse) usesLinearTrueFalse = true;
      if (res.isFullyCorrect) tfFullCorrectCount += 1;
    } else if (res.questionType === 'short_answer') {
      shortAnswerCount += 1;
      part3EarnedWeight += res.earnedWeight;
      part3MaxWeight += res.maxWeight;
      if (res.isFullyCorrect) shortAnswerCorrectCount += 1;
    } else if (res.questionType === 'multi_select') {
      multiSelectCount += 1;
      part1EarnedWeight += res.earnedWeight;
      part1MaxWeight += res.maxWeight;
      if (res.isFullyCorrect) multiSelectCorrectCount += 1;
    } else if (res.questionType === 'dropdown_match') {
      dropdownMatchCount += 1;
      part3EarnedWeight += res.earnedWeight;
      part3MaxWeight += res.maxWeight;
      if (res.isFullyCorrect) dropdownMatchCorrectCount += 1;
    } else {
      mcqCount += 1;
      part1EarnedWeight += res.earnedWeight;
      part1MaxWeight += res.maxWeight;
      if (res.isFullyCorrect) mcqCorrectCount += 1;
    }
  }

  const scoreOutOf10 =
    totalMaxWeight > 0 ? Number(((totalEarnedWeight / totalMaxWeight) * 10).toFixed(2)) : 0;
  const part1EarnedPoints =
    totalMaxWeight > 0 ? Number(((part1EarnedWeight / totalMaxWeight) * 10).toFixed(2)) : 0;
  const part2EarnedPoints =
    totalMaxWeight > 0 ? Number(((part2EarnedWeight / totalMaxWeight) * 10).toFixed(2)) : 0;
  const part3EarnedPoints =
    totalMaxWeight > 0 ? Number(((part3EarnedWeight / totalMaxWeight) * 10).toFixed(2)) : 0;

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
    shortAnswerCount,
    shortAnswerCorrectCount,
    multiSelectCount,
    multiSelectCorrectCount,
    dropdownMatchCount,
    dropdownMatchCorrectCount,
    writingCount,
    writingCorrectCount,
    hasTrueFalse: tfCount > 0,
    hasShortAnswer: shortAnswerCount > 0,
    hasMultiSelect: multiSelectCount > 0,
    hasDropdownMatch: dropdownMatchCount > 0,
    hasWriting: writingCount > 0,
    usesLinearTrueFalse,
    part1EarnedWeight: Number(part1EarnedWeight.toFixed(2)),
    part1MaxWeight,
    part2EarnedWeight: Number(part2EarnedWeight.toFixed(2)),
    part2MaxWeight,
    part3EarnedWeight: Number(part3EarnedWeight.toFixed(2)),
    part3MaxWeight,
    part1EarnedPoints,
    part2EarnedPoints,
    part3EarnedPoints,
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
 * Computes out-of-10 points allocated to Part I (MCQ), Part II (True/False), and Part III (Short Answer).
 * Each MCQ item has weight 1, each Short Answer item has weight 1, and each True/False question has
 * weight equal to its number of sub-statements.
 */
export function computePartScalePoints(
  mcqCount: number,
  tfCount: number,
  tfTotalWeight?: number,
  shortCount = 0,
  shortAnswerWeight = SHORT_ANSWER_QUESTION_WEIGHT,
): { part1Points: number; part2Points: number; part3Points: number } {
  const part1Weight = Math.max(0, mcqCount) * MCQ_QUESTION_WEIGHT;
  const part2Weight =
    tfTotalWeight !== undefined
      ? Math.max(0, tfTotalWeight)
      : Math.max(0, tfCount) * TRUE_FALSE_QUESTION_WEIGHT;
  const part3Weight = Math.max(0, shortCount) * Math.max(1, shortAnswerWeight);
  const totalWeight = part1Weight + part2Weight + part3Weight;
  if (totalWeight <= 0) {
    return { part1Points: 0, part2Points: 0, part3Points: 0 };
  }

  let part1Points = part1Weight > 0 ? Number(((part1Weight / totalWeight) * 10).toFixed(2)) : 0;
  let part2Points = part2Weight > 0 ? Number(((part2Weight / totalWeight) * 10).toFixed(2)) : 0;
  let part3Points = part3Weight > 0 ? Number(((part3Weight / totalWeight) * 10).toFixed(2)) : 0;

  // Assign rounding remainder cleanly to the last active part so active parts sum to exactly 10
  if (part3Weight > 0) {
    part3Points = Number((10 - part1Points - part2Points).toFixed(2));
  } else if (part2Weight > 0) {
    part2Points = Number((10 - part1Points).toFixed(2));
  } else {
    part1Points = 10;
  }

  return { part1Points, part2Points, part3Points };
}

export function computeFivePartScalePointsFromQuestions(
  questions: Array<
    Pick<Question, 'question_type'> & {
      options?: string[] | null;
      tf_answers?: boolean[] | null;
      match_items?: Array<{ label: string; choices: string[]; answer: string }> | null;
    }
  >,
  options?: { shortAnswerWeight?: number },
): {
  part1Points: number;
  part2Points: number;
  part3Points: number;
  part4Points: number;
  part5Points: number;
} {
  const shortWeight =
    options?.shortAnswerWeight && options.shortAnswerWeight > 0
      ? options.shortAnswerWeight
      : SHORT_ANSWER_QUESTION_WEIGHT;
  let w1 = 0;
  let w2 = 0;
  let w3 = 0;
  let w4 = 0;
  let w5 = 0;
  for (const q of questions) {
    const w = isShortAnswerQuestion(q) ? shortWeight : getQuestionMaxWeight(q);
    if (isMultiSelectQuestion(q)) w2 += w;
    else if (isTrueFalseQuestion(q)) w3 += w;
    else if (isShortAnswerQuestion(q)) w4 += w;
    else if (isDropdownMatchQuestion(q) || isWritingQuestion(q)) w5 += w;
    else w1 += w;
  }
  const total = w1 + w2 + w3 + w4 + w5;
  if (total <= 0) {
    return { part1Points: 0, part2Points: 0, part3Points: 0, part4Points: 0, part5Points: 0 };
  }
  const weights = [w1, w2, w3, w4, w5];
  const pts = weights.map((w) => (w > 0 ? Number(((w / total) * 10).toFixed(2)) : 0));
  const lastActiveIdx = weights.reduce((last, w, i) => (w > 0 ? i : last), -1);
  if (lastActiveIdx >= 0) {
    const sumOthers = pts.reduce((acc, p, i) => (i === lastActiveIdx ? acc : acc + p), 0);
    pts[lastActiveIdx] = Number((10 - sumOthers).toFixed(2));
  }
  return {
    part1Points: pts[0],
    part2Points: pts[1],
    part3Points: pts[2],
    part4Points: pts[3],
    part5Points: pts[4],
  };
}

export function computePartScalePointsFromQuestions(
  questions: Array<
    Pick<Question, 'question_type'> & {
      options?: string[] | null;
      tf_answers?: boolean[] | null;
    }
  >,
  options?: { shortAnswerWeight?: number },
): { part1Points: number; part2Points: number; part3Points: number } {
  let mcqCount = 0;
  let tfCount = 0;
  let tfTotalWeight = 0;
  let shortCount = 0;
  for (const q of questions) {
    if (isTrueFalseQuestion(q)) {
      tfCount += 1;
      tfTotalWeight += getQuestionMaxWeight(q);
    } else if (isShortAnswerQuestion(q)) {
      shortCount += 1;
    } else {
      mcqCount += 1;
    }
  }
  return computePartScalePoints(
    mcqCount,
    tfCount,
    tfTotalWeight,
    shortCount,
    options?.shortAnswerWeight,
  );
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

/**
 * Keeps questions sharing the exact same non-empty passage grouped together in their original
 * relative order when shuffling blocks.
 */
export function shuffleRespectingPassages<
  T extends Pick<Question, 'passage' | 'content'>,
>(pool: T[]): T[] {
  const blocks: T[][] = [];
  const blockMap = new Map<string, T[]>();

  for (const q of pool) {
    const p = q.passage?.trim() || '';
    if (p) {
      let block = blockMap.get(p);
      if (!block) {
        block = [];
        blockMap.set(p, block);
        blocks.push(block);
      }
      block.push(q);
    } else {
      blocks.push([q]);
    }
  }

  for (const block of blocks) {
    if (block.length > 1) {
      const gapNums = block.map((q) => extractClozeGapIndex(q.content || ''));
      if (gapNums.every((n): n is number => n !== null)) {
        const withIdx = block.map((q, idx) => ({ q, gap: gapNums[idx], idx }));
        withIdx.sort((a, b) => a.gap - b.gap || a.idx - b.idx);
        block.splice(0, block.length, ...withIdx.map((x) => x.q));
      }
    }
  }

  return shuffleArray(blocks).flat();
}

export type EnglishQuestionGroup =
  | 'listening_part1'
  | 'listening_part2'
  | 'listening_part3'
  | 'listening_part4'
  | 'vocab_grammar'
  | 'reading_part1'
  | 'reading_part2'
  | 'reading_part3'
  | 'reading_part4'
  | 'reading_part5'
  | 'reading_part6'
  | 'writing_part1'
  | 'writing_part2';

function hasNumberedGapsInPassage(passage: string): boolean {
  if (!passage) return false;
  if (/(?:\(\s*\d+\s*\)|\[\s*\d+\s*\])\s*(?:_{2,}|\.{2,}|…)|(?:_{2,}|\.{2,}|…)\s*(?:\(\s*\d+\s*\)|\[\s*\d+\s*\])/.test(passage)) {
    return true;
  }
  const parens1 = /\(\s*1\s*\)/.test(passage) && /\(\s*2\s*\)/.test(passage);
  const brackets1 = /\[\s*1\s*\]/.test(passage) && /\[\s*2\s*\]/.test(passage);
  return parens1 || brackets1;
}

function isClozePassageQuestion(q: Pick<Question, 'passage' | 'content'>): boolean {
  const p = q.passage?.trim() || '';
  if (!p) return false;
  if (hasNumberedGapsInPassage(p)) {
    return true;
  }
  return /\b(?:best\s+fits|fits\s+gap|gap\s*\(?\s*\d+\s*\)?)\b/i.test(q.content || '');
}

export function extractClozeGapIndex(content: string): number | null {
  const m = content.match(
    /\b(?:gap|question)\s*\(?\s*(\d+)\s*\)?|\bchỗ\s*trống\s*\(?\s*(\d+)\s*\)?/i,
  );
  if (!m) return null;
  const numStr = m[1] || m[2] || m[3];
  const parsed = numStr ? Number(numStr) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

export function classifyEnglishQuestionGroup(
  q: Pick<Question, 'question_type' | 'passage' | 'content'> & {
    options?: ReadonlyArray<string> | null;
    option_images?: ReadonlyArray<string | null> | null;
  },
  passageRefCount: number,
): EnglishQuestionGroup {
  const p = q.passage?.trim() || '';
  if (isWritingQuestion(q)) {
    const combined = `${p}\n${q.content || ''}`;
    if (
      /"part"\s*:\s*"part2_|Option\s*1\s*[:\-–]?\s*Article|Articles wanted|opening sentence|must begin with this sentence/i.test(
        combined,
      )
    ) {
      return 'writing_part2';
    }
    return 'writing_part1';
  }
  const hasAudio = /```audio\s*\r?\n[\s\S]*?```/i.test(p);

  if (hasAudio) {
    if (isShortAnswerQuestion(q)) return 'listening_part3';
    if (hasOptionImages(q.option_images) || hasSvgInQuestionOptions(q.options)) {
      return 'listening_part1';
    }
    if (passageRefCount > 1) {
      if (/\b(?:Part\s+Two|Question\s+\d+\s*\.\s*You will hear)\b/i.test(p)) {
        return 'listening_part2';
      }
      if (/\b(?:Part\s+Four)\b/i.test(p) || (Array.isArray(q.options) && q.options.length === 3 && !/\bQuestion\s+\d+\b/i.test(p))) {
        return 'listening_part4';
      }
      if (/\bQuestion\s+\d+\b/i.test(p)) {
        return 'listening_part2';
      }
      return 'listening_part4';
    }
    return 'listening_part2';
  }

  if (isShortAnswerQuestion(q)) return 'reading_part6';
  if (!p) {
    if (hasOptionImages(q.option_images) || hasSvgInQuestionOptions(q.options)) {
      return 'listening_part1';
    }
    return 'vocab_grammar';
  }
  const optCount = Array.isArray(q.options) ? q.options.length : 0;
  const isClozeOrGapped = isClozePassageQuestion(q);

  if (optCount >= 7) {
    return isClozeOrGapped ? 'reading_part4' : 'reading_part2';
  }
  if (isClozeOrGapped) return 'reading_part5';
  if (passageRefCount > 1) return 'reading_part3';
  const wordCount = p.split(/\s+/).filter(Boolean).length;
  const isBlockquoteNotice = /^\s*>/.test(p);
  if (!isBlockquoteNotice && wordCount > 115) return 'reading_part3';
  return 'reading_part1';
}

function orderEnglishExamPool<
  T extends Pick<Question, 'question_type' | 'passage' | 'content'> & {
    options?: ReadonlyArray<string> | null;
    option_images?: ReadonlyArray<string | null> | null;
  },
>(
  subPool: T[],
  shuffle: boolean,
  referencePool: ReadonlyArray<
    Pick<Question, 'question_type' | 'passage' | 'content'> & {
      options?: ReadonlyArray<string> | null;
      option_images?: ReadonlyArray<string | null> | null;
    }
  >,
): T[] {
  if (subPool.length === 0) return [];

  const passageCounts = new Map<string, number>();
  for (const refQ of referencePool) {
    const p = refQ.passage?.trim() || '';
    if (p) {
      passageCounts.set(p, (passageCounts.get(p) ?? 0) + 1);
    }
  }

  const groupBuckets: Record<EnglishQuestionGroup, T[][]> = {
    listening_part1: [],
    listening_part2: [],
    listening_part3: [],
    listening_part4: [],
    vocab_grammar: [],
    reading_part1: [],
    reading_part2: [],
    reading_part3: [],
    reading_part4: [],
    reading_part5: [],
    reading_part6: [],
    writing_part1: [],
    writing_part2: [],
  };
  const groupBlockMaps: Record<EnglishQuestionGroup, Map<string, T[]>> = {
    listening_part1: new Map(),
    listening_part2: new Map(),
    listening_part3: new Map(),
    listening_part4: new Map(),
    vocab_grammar: new Map(),
    reading_part1: new Map(),
    reading_part2: new Map(),
    reading_part3: new Map(),
    reading_part4: new Map(),
    reading_part5: new Map(),
    reading_part6: new Map(),
    writing_part1: new Map(),
    writing_part2: new Map(),
  };

  for (const q of subPool) {
    const p = q.passage?.trim() || '';
    const refCount = p ? Math.max(1, passageCounts.get(p) ?? 1) : 0;
    const group = classifyEnglishQuestionGroup(q, refCount);

    if (group === 'vocab_grammar' || !p) {
      groupBuckets[group].push([q]);
      continue;
    }

    const blockMap = groupBlockMaps[group];
    let block = blockMap.get(p);
    if (!block) {
      block = [];
      blockMap.set(p, block);
      groupBuckets[group].push(block);
    }
    block.push(q);
  }

  const sortGapBlocks = (blocks: T[][]) => {
    for (const block of blocks) {
      if (block.length > 1) {
        const gapNums = block.map((q) => extractClozeGapIndex(q.content));
        if (gapNums.every((n): n is number => n !== null)) {
          const withIdx = block.map((q, idx) => ({ q, gap: gapNums[idx], idx }));
          withIdx.sort((a, b) => a.gap - b.gap || a.idx - b.idx);
          block.splice(0, block.length, ...withIdx.map((x) => x.q));
        }
      }
    }
  };

  sortGapBlocks(groupBuckets.reading_part4);
  sortGapBlocks(groupBuckets.reading_part5);
  sortGapBlocks(groupBuckets.reading_part6);

  // Only independent parts (Listening Part 1 & 2, Reading Part 1 & 2, Vocab) may shuffle when enabled.
  // If Listening Part 1 or Part 2 uses a continuous shared Part track (1 block across questions), NEVER shuffle.
  const isContinuousAudioBlocks = (blocks: T[][]) =>
    blocks.length === 1 &&
    blocks[0].length > 1 &&
    /```audio\b/i.test(blocks[0][0]?.passage || '');

  const orderGroup = (group: EnglishQuestionGroup): T[] => {
    const blocks = groupBuckets[group];
    if (blocks.length === 0) return [];
    if (!shuffle) {
      return blocks.flat();
    }
    if (group === 'listening_part1' || group === 'listening_part2') {
      if (isContinuousAudioBlocks(blocks)) {
        return blocks.flat();
      }
      return shuffleArray(blocks).flat();
    }
    if (group === 'vocab_grammar' || group === 'reading_part1') {
      return shuffleArray(blocks).flat();
    }
    if (group === 'reading_part2') {
      return blocks.map((b) => shuffleArray(b)).flat();
    }
    return blocks.flat();
  };

  return [
    ...orderGroup('listening_part1'),
    ...orderGroup('listening_part2'),
    ...orderGroup('listening_part3'),
    ...orderGroup('listening_part4'),
    ...orderGroup('vocab_grammar'),
    ...orderGroup('reading_part1'),
    ...orderGroup('reading_part2'),
    ...orderGroup('reading_part3'),
    ...orderGroup('reading_part4'),
    ...orderGroup('reading_part5'),
    ...orderGroup('reading_part6'),
    ...orderGroup('writing_part1'),
    ...orderGroup('writing_part2'),
  ];
}

/**
 * Orders questions into Part I (MCQ) -> Part II (True/False) -> Part III (Short Answer), shuffling only within each part.
 * For English (Cambridge PET) quizzes, keeps the full authentic Part order intact (Part 1 -> Part 2 -> ... -> Part 6)
 * without splitting MCQ vs Short Answer, and only shuffles independent parts (L1, L2, R1, R2, Vocab) when enabled.
 */
export function orderQuestionsByPartAndShuffle<
  T extends Pick<Question, 'question_type' | 'passage' | 'content'> & {
    options?: ReadonlyArray<string> | null;
    option_images?: ReadonlyArray<string | null> | null;
  },
>(
  pool: T[],
  shuffle: boolean,
  options?: { isEnglish?: boolean; referencePool?: ReadonlyArray<T> },
): T[] {
  const isEnglish = Boolean(options?.isEnglish);
  const referencePool = options?.referencePool ?? pool;

  if (isEnglish) {
    const corePool = pool.filter(
      (q) => isMcqQuestion(q) || isShortAnswerQuestion(q) || isWritingQuestion(q),
    );
    const multiPool = pool.filter((q) => isMultiSelectQuestion(q));
    const tfPool = pool.filter((q) => isTrueFalseQuestion(q));
    const dropdownPool = pool.filter((q) => isDropdownMatchQuestion(q));
    const orderExtra = (subPool: T[]) =>
      subPool.length === 0 ? [] : shuffle ? shuffleRespectingPassages(subPool) : [...subPool];

    return [
      ...orderEnglishExamPool(corePool, shuffle, referencePool),
      ...orderExtra(multiPool),
      ...orderExtra(tfPool),
      ...orderExtra(dropdownPool),
    ];
  }

  const mcqPool = pool.filter((q) => isMcqQuestion(q));
  const multiPool = pool.filter((q) => isMultiSelectQuestion(q));
  const tfPool = pool.filter((q) => isTrueFalseQuestion(q));
  const shortPool = pool.filter((q) => isShortAnswerQuestion(q));
  const dropdownPool = pool.filter((q) => isDropdownMatchQuestion(q));
  const writingPool = pool.filter((q) => isWritingQuestion(q));

  const orderPart = (subPool: T[]): T[] => {
    if (subPool.length === 0) return [];
    return shuffle ? shuffleRespectingPassages(subPool) : [...subPool];
  };

  return [
    ...orderPart(mcqPool),
    ...orderPart(multiPool),
    ...orderPart(tfPool),
    ...orderPart(shortPool),
    ...orderPart(dropdownPool),
    ...orderPart(writingPool),
  ];
}

export interface TypeDiagnosticItem {
  type: QuestionType;
  label: string;
  questionCount: number;
  earnedWeight: number;
  maxWeight: number;
  lostWeight: number;
  accuracyPct: number;
  unansweredCount: number;
  tfWeakSubLabels: string[];
}

export interface DifficultyDiagnosticItem {
  difficulty: 'easy' | 'medium' | 'hard';
  label: string;
  questionCount: number;
  earnedWeight: number;
  maxWeight: number;
  accuracyPct: number;
}

export interface SessionDiagnosticResult {
  byType: TypeDiagnosticItem[];
  weakestType: TypeDiagnosticItem | null;
  byDifficulty: DifficultyDiagnosticItem[];
  difficultyTip: string | null;
  unansweredByType: Array<{ type: QuestionType; label: string; count: number }>;
  unansweredQuestionIds: string[];
  totalUnanswered: number;
}

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  mcq: 'Trắc nghiệm 4 lựa chọn',
  multi_select: 'Chọn nhiều đáp án',
  true_false: 'Đúng / Sai 4 ý',
  short_answer: 'Trả lời ngắn',
  dropdown_match: 'Ghép nối Dropdown',
  writing: 'Tự luận Writing (PET)',
};

const DIFFICULTY_LABELS: Record<'easy' | 'medium' | 'hard', string> = {
  easy: 'Dễ',
  medium: 'Trung bình',
  hard: 'Khó',
};

export function analyzeSessionDiagnostics(
  questions: Array<
    Pick<Question, 'id' | 'question_type' | 'correct_index' | 'tf_answers'> & {
      difficulty?: string | null;
      options?: string[] | null;
      short_answers?: string[] | null;
      correct_indices?: number[] | null;
      match_items?: DropdownMatchItem[] | null;
    }
  >,
  mcqAnswers: Record<string, number | undefined>,
  tfAnswers: Record<string, (boolean | null)[] | undefined>,
  options?: ScoringEvaluationOptions,
): SessionDiagnosticResult {
  const typeAgg = new Map<
    QuestionType,
    {
      questionCount: number;
      earnedWeight: number;
      maxWeight: number;
      unansweredCount: number;
      tfSubWrong: Map<number, number>;
    }
  >();

  const diffAgg = new Map<
    'easy' | 'medium' | 'hard',
    { questionCount: number; earnedWeight: number; maxWeight: number }
  >();

  const unansweredQuestionIds: string[] = [];

  for (const q of questions) {
    const qType = getQuestionType(q);
    const shortText = options?.shortAnswers?.[q.id] ?? null;
    const multiPicked = options?.multiSelectAnswers?.[q.id] ?? null;
    const matchPicked = options?.dropdownMatchAnswers?.[q.id] ?? null;
    const mcqPicked = mcqAnswers[q.id];
    const tfPicked = tfAnswers[q.id];

    const evalRes = evaluateQuestionResult(
      q,
      {
        selectedIndex: mcqPicked ?? null,
        selectedIndices: multiPicked,
        tfSelected: tfPicked ?? null,
        shortAnswerText: shortText,
        matchAnswers: matchPicked,
      },
      options,
    );

    let isAnswered = false;
    if (qType === 'mcq') {
      isAnswered = mcqPicked !== undefined && mcqPicked !== null;
    } else if (qType === 'true_false') {
      isAnswered = Array.isArray(tfPicked) && tfPicked.some((v) => v === true || v === false);
    } else if (qType === 'short_answer') {
      isAnswered = Boolean(shortText && shortText.trim().length > 0);
    } else if (qType === 'multi_select') {
      isAnswered = Array.isArray(multiPicked) && multiPicked.length > 0;
    } else if (qType === 'dropdown_match') {
      isAnswered = Boolean(
        matchPicked && Object.values(matchPicked).some((v) => typeof v === 'string' && v.trim().length > 0),
      );
    } else if (qType === 'writing') {
      isAnswered = Boolean(parseWritingResponse(shortText).text.trim().length > 0);
    }

    if (!isAnswered) {
      unansweredQuestionIds.push(q.id);
    }

    const tEntry = typeAgg.get(qType) ?? {
      questionCount: 0,
      earnedWeight: 0,
      maxWeight: 0,
      unansweredCount: 0,
      tfSubWrong: new Map<number, number>(),
    };
    tEntry.questionCount += 1;
    tEntry.earnedWeight += evalRes.earnedWeight;
    tEntry.maxWeight += evalRes.maxWeight;
    if (!isAnswered) tEntry.unansweredCount += 1;

    if (qType === 'true_false') {
      const expected = getNormalizedTrueFalseAnswers(q);
      const picked = normalizeTrueFalseSelection(tfPicked, expected.length);
      for (let i = 0; i < expected.length; i += 1) {
        if (picked[i] !== expected[i]) {
          tEntry.tfSubWrong.set(i, (tEntry.tfSubWrong.get(i) ?? 0) + 1);
        }
      }
    }
    typeAgg.set(qType, tEntry);

    const rawDiff = (q.difficulty || 'medium').toLowerCase();
    const diffKey: 'easy' | 'medium' | 'hard' =
      rawDiff === 'easy' || rawDiff === 'hard' ? rawDiff : 'medium';
    const dEntry = diffAgg.get(diffKey) ?? { questionCount: 0, earnedWeight: 0, maxWeight: 0 };
    dEntry.questionCount += 1;
    dEntry.earnedWeight += evalRes.earnedWeight;
    dEntry.maxWeight += evalRes.maxWeight;
    diffAgg.set(diffKey, dEntry);
  }

  const byType: TypeDiagnosticItem[] = Array.from(typeAgg.entries()).map(([type, item]) => {
    const accuracyPct =
      item.maxWeight > 0 ? Math.round((item.earnedWeight / item.maxWeight) * 100) : 100;
    const lostWeight = Math.max(0, Number((item.maxWeight - item.earnedWeight).toFixed(2)));
    const tfWeakSubLabels =
      type === 'true_false'
        ? Array.from(item.tfSubWrong.entries())
            .filter(([, cnt]) => cnt > 0)
            .sort((a, b) => b[1] - a[1] || a[0] - b[0])
            .slice(0, 2)
            .map(([idx]) => getTrueFalseSubLabel(idx))
        : [];
    return {
      type,
      label: QUESTION_TYPE_LABELS[type],
      questionCount: item.questionCount,
      earnedWeight: Number(item.earnedWeight.toFixed(2)),
      maxWeight: Number(item.maxWeight.toFixed(2)),
      lostWeight,
      accuracyPct,
      unansweredCount: item.unansweredCount,
      tfWeakSubLabels,
    };
  });

  const weakestType =
    byType
      .filter((item) => item.lostWeight > 0)
      .sort((a, b) => b.lostWeight - a.lostWeight || a.accuracyPct - b.accuracyPct)[0] ?? null;

  const diffOrder: Array<'easy' | 'medium' | 'hard'> = ['easy', 'medium', 'hard'];
  const byDifficulty: DifficultyDiagnosticItem[] = diffOrder
    .filter((d) => diffAgg.has(d))
    .map((d) => {
      const item = diffAgg.get(d)!;
      return {
        difficulty: d,
        label: DIFFICULTY_LABELS[d],
        questionCount: item.questionCount,
        earnedWeight: Number(item.earnedWeight.toFixed(2)),
        maxWeight: Number(item.maxWeight.toFixed(2)),
        accuracyPct:
          item.maxWeight > 0 ? Math.round((item.earnedWeight / item.maxWeight) * 100) : 100,
      };
    });

  let difficultyTip: string | null = null;
  const easyStat = byDifficulty.find((d) => d.difficulty === 'easy');
  const medStat = byDifficulty.find((d) => d.difficulty === 'medium');
  const hardStat = byDifficulty.find((d) => d.difficulty === 'hard');
  if (easyStat && easyStat.accuracyPct < 80) {
    difficultyTip = 'Cần đọc kỹ đề để tránh mất điểm đáng tiếc ở câu mức Dễ.';
  } else if (medStat && medStat.accuracyPct < 75) {
    difficultyTip = 'Cần củng cố thêm kiến thức nền ở nhóm câu mức Trung bình.';
  } else if (hardStat && hardStat.accuracyPct < 60) {
    difficultyTip = 'Nhóm câu Khó đang phân loại mạnh — xem kỹ giải thích để nâng điểm.';
  }

  const unansweredByType = byType
    .filter((t) => t.unansweredCount > 0)
    .map((t) => ({ type: t.type, label: t.label, count: t.unansweredCount }));

  return {
    byType,
    weakestType,
    byDifficulty,
    difficultyTip,
    unansweredByType,
    unansweredQuestionIds,
    totalUnanswered: unansweredQuestionIds.length,
  };
}
