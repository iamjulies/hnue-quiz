import {
  DEFAULT_ENGLISH_PARTS,
  getEnglishPartsTotal,
  parseQuestionsFromRawJson,
  sanitizeAiExplanation,
  sanitizeEnglishParts,
  type DifficultyRatios,
  type EnglishPartsSelection,
  type PromptDifficulty,
  type QuizPurpose,
  type TrueFalseSubItemOption,
} from '../../lib/ai';
import {
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
  TRUE_FALSE_MAX_SUB_ITEMS,
  TRUE_FALSE_MIN_SUB_ITEMS,
} from '../../lib/scoring';
import { normalizeQuizDifficulty } from '../QuizDifficultyBadge';
import { parseQuizDescription } from '../../lib/quizReferenceNote';
import type {
  Difficulty,
  DraftQuestion,
  GradeLevel,
  QuizFormat,
  Visibility,
} from '../../types/database';

export const MAX_FILES = 5;
export const MAX_FILE_SIZE_BYTES = 8 * 1024 * 1024; // 8MB / tệp (PDF / Ảnh / DOCX)
export const MAX_AUDIO_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25MB / tệp âm thanh
export const MAX_TOTAL_SIZE_BYTES = 25 * 1024 * 1024; // 25MB tổng dung lượng
export const EDGE_BINARY_LIMIT_BYTES = 6 * 1024 * 1024; // ~6MB payload Edge Function chung
export const GEMINI_INLINE_BINARY_LIMIT_BYTES = Math.floor(14.5 * 1024 * 1024); // ~14.5MB inline (~20MB base64 JSON)

export function isAudioUploadedItem(file: { name?: string; mimeType?: string }): boolean {
  if (file.mimeType && file.mimeType.toLowerCase().startsWith('audio/')) return true;
  return /\.(mp3|wav|m4a|ogg|webm)$/i.test(file.name || '');
}

export const CREATE_PREFS_KEY = 'hnue-create-prefs';
export const RECENT_COURSES_KEY = 'hnue-recent-courses';
export const CREATE_HISTORY_KEY = 'hnue-create-history';
export const CREATE_DRAFT_KEY = 'hnue-create-draft';
export const MAX_HISTORY_ITEMS = 5;

export function getEditDraftKey(quizId: string): string {
  return `hnue-edit-draft:${quizId}`;
}

export interface CreatePrefs {
  courseId: string;
  activeTab: 'ai' | 'prompt' | 'manual';
  timeLimit: number;
  questionCount: number;
  quizFormat: QuizFormat;
  mcqPartCount: number;
  tfQuestionCount: number;
  shortAnswerPartCount: number;
  multiSelectPartCount: number;
  dropdownMatchPartCount: number;
  tfSubItemCount: TrueFalseSubItemOption;
  difficulty: PromptDifficulty;
  customDifficultyRatios: DifficultyRatios;
  quizDifficulty: Difficulty;
  quizPurpose: QuizPurpose;
  gradeLevel: GradeLevel;
  promptMode: 'generate' | 'convert';
  visibility: Visibility;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  englishParts: EnglishPartsSelection;
}

export interface CreateHistory {
  titles: string[];
  topics: string[];
  descriptions: string[];
}

export interface CreateDraft {
  title: string;
  description: string;
  referenceNote?: string;
  topic: string;
  sourceText: string;
  questions: DraftQuestion[];
}

export interface EditQuizDraft extends CreateDraft {
  courseId: string;
  visibility: Visibility;
  quizDifficulty: Difficulty;
  isArchived: boolean;
  quizLanguage: 'vi' | 'en';
  quizPurpose: 'exam' | 'learn_new';
  timeLimit: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  adminEditNote?: string;
  savedAt: string;
}

export interface UploadedFileItem {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  kind: 'binary' | 'text';
  base64?: string;
  extractedText?: string;
}

export const DEFAULT_CREATE_PREFS: CreatePrefs = {
  courseId: '',
  activeTab: 'prompt',
  timeLimit: 25,
  questionCount: 10,
  quizFormat: 'mcq_only',
  mcqPartCount: 24,
  tfQuestionCount: 4,
  shortAnswerPartCount: 6,
  multiSelectPartCount: 0,
  dropdownMatchPartCount: 0,
  tfSubItemCount: 4,
  difficulty: 'mixed',
  customDifficultyRatios: { easy: 30, medium: 50, hard: 20 },
  quizDifficulty: 'medium',
  quizPurpose: 'exam',
  gradeLevel: 'thptqg',
  promptMode: 'generate',
  visibility: 'public',
  shuffleQuestions: true,
  shuffleOptions: true,
  englishParts: { ...DEFAULT_ENGLISH_PARTS },
};

export const DEFAULT_CREATE_HISTORY: CreateHistory = {
  titles: [],
  topics: [],
  descriptions: [],
};

export function readStorageJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeStorageJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function pushUniqueRecent(list: string[], value: string, max = MAX_HISTORY_ITEMS): string[] {
  const clean = value.trim();
  if (!clean) return list;
  return [clean, ...list.filter((item) => item !== clean)].slice(0, max);
}

export function sanitizeStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .slice(0, MAX_HISTORY_ITEMS);
}

export function loadCreatePrefs(): CreatePrefs {
  const raw = readStorageJson<Partial<CreatePrefs>>(CREATE_PREFS_KEY, {});
  const validTab =
    raw.activeTab === 'ai' || raw.activeTab === 'prompt' || raw.activeTab === 'manual'
      ? raw.activeTab
      : DEFAULT_CREATE_PREFS.activeTab;
  const validDiff =
    raw.difficulty === 'mixed' ||
    raw.difficulty === 'easy' ||
    raw.difficulty === 'medium' ||
    raw.difficulty === 'hard' ||
    raw.difficulty === 'custom'
      ? raw.difficulty
      : DEFAULT_CREATE_PREFS.difficulty;
  const validVisibility =
    raw.visibility === 'public' || raw.visibility === 'unlisted' || raw.visibility === 'private'
      ? raw.visibility
      : DEFAULT_CREATE_PREFS.visibility;
  const sanitizedParts = sanitizeEnglishParts(raw.englishParts);
  const validEnglishParts =
    getEnglishPartsTotal(sanitizedParts) > 0
      ? sanitizedParts
      : { ...DEFAULT_ENGLISH_PARTS };
  const parsedTime = Number(raw.timeLimit);
  const parsedCount = Number(raw.questionCount);
  const validFormat: QuizFormat =
    raw.quizFormat === 'true_false_only' ||
    raw.quizFormat === 'short_answer_only' ||
    raw.quizFormat === 'mixed_gdpt_2025'
      ? raw.quizFormat
      : 'mcq_only';
  const parsedMcqPart = Number(raw.mcqPartCount);
  const parsedTfCount = Number(raw.tfQuestionCount);
  const parsedShortPart = Number((raw as Partial<CreatePrefs>).shortAnswerPartCount);
  const parsedMultiPart = Number((raw as Partial<CreatePrefs>).multiSelectPartCount);
  const parsedDropdownPart = Number((raw as Partial<CreatePrefs>).dropdownMatchPartCount);
  const rawSubCount = raw.tfSubItemCount;
  const validTfSubItemCount: TrueFalseSubItemOption =
    rawSubCount === 'auto_4_10'
      ? 'auto_4_10'
      : typeof rawSubCount === 'number' && [4, 5, 6, 7, 8, 9, 10].includes(Math.round(rawSubCount))
        ? (Math.round(rawSubCount) as TrueFalseSubItemOption)
        : DEFAULT_CREATE_PREFS.tfSubItemCount;

  const normalizedMcqPart =
    Number.isFinite(parsedMcqPart) && parsedMcqPart >= 0 && parsedMcqPart <= 80
      ? Math.round(parsedMcqPart)
      : DEFAULT_CREATE_PREFS.mcqPartCount;
  const normalizedTfPart =
    Number.isFinite(parsedTfCount) && parsedTfCount >= 0 && parsedTfCount <= 25
      ? Math.round(parsedTfCount)
      : DEFAULT_CREATE_PREFS.tfQuestionCount;
  const normalizedShortPart =
    Number.isFinite(parsedShortPart) && parsedShortPart >= 0 && parsedShortPart <= 25
      ? Math.round(parsedShortPart)
      : DEFAULT_CREATE_PREFS.shortAnswerPartCount;
  const normalizedMultiPart =
    Number.isFinite(parsedMultiPart) && parsedMultiPart >= 0 && parsedMultiPart <= 20
      ? Math.round(parsedMultiPart)
      : DEFAULT_CREATE_PREFS.multiSelectPartCount;
  const normalizedDropdownPart =
    Number.isFinite(parsedDropdownPart) && parsedDropdownPart >= 0 && parsedDropdownPart <= 20
      ? Math.round(parsedDropdownPart)
      : DEFAULT_CREATE_PREFS.dropdownMatchPartCount;

  const rawRatios = raw.customDifficultyRatios as Partial<DifficultyRatios> | undefined;
  let validCustomRatios: DifficultyRatios = { ...DEFAULT_CREATE_PREFS.customDifficultyRatios };
  if (rawRatios && typeof rawRatios === 'object') {
    const e = Number(rawRatios.easy);
    const m = Number(rawRatios.medium);
    const h = Number(rawRatios.hard);
    if (
      Number.isFinite(e) &&
      Number.isFinite(m) &&
      Number.isFinite(h) &&
      e >= 0 &&
      m >= 0 &&
      h >= 0
    ) {
      const easy = Math.min(100, Math.round(e));
      const medium = Math.min(100, Math.round(m));
      const hard = Math.min(100, Math.round(h));
      if (easy + medium + hard > 0) {
        validCustomRatios = { easy, medium, hard };
      }
    }
  }

  const validPurpose: QuizPurpose =
    raw.quizPurpose === 'learn_new' ? 'learn_new' : DEFAULT_CREATE_PREFS.quizPurpose;
  const rawGrade = (raw as Partial<CreatePrefs>).gradeLevel;
  const validGradeLevel: GradeLevel =
    rawGrade === '10' || rawGrade === '11' || rawGrade === '12' || rawGrade === 'thptqg'
      ? rawGrade
      : DEFAULT_CREATE_PREFS.gradeLevel;
  const validPromptMode: 'generate' | 'convert' =
    raw.promptMode === 'convert' ? 'convert' : DEFAULT_CREATE_PREFS.promptMode;

  return {
    courseId: typeof raw.courseId === 'string' ? raw.courseId : '',
    activeTab: validTab,
    timeLimit: Number.isFinite(parsedTime) && parsedTime >= 1 && parsedTime <= 180 ? parsedTime : 25,
    questionCount:
      [5, 10, 15, 20, 30, 40, 50, 60, 64].includes(parsedCount)
        ? parsedCount
        : DEFAULT_CREATE_PREFS.questionCount,
    quizFormat: validFormat,
    mcqPartCount:
      normalizedMcqPart + normalizedTfPart + normalizedShortPart + normalizedMultiPart + normalizedDropdownPart > 0
        ? normalizedMcqPart
        : DEFAULT_CREATE_PREFS.mcqPartCount,
    tfQuestionCount:
      normalizedMcqPart + normalizedTfPart + normalizedShortPart + normalizedMultiPart + normalizedDropdownPart > 0
        ? normalizedTfPart
        : DEFAULT_CREATE_PREFS.tfQuestionCount,
    shortAnswerPartCount:
      normalizedMcqPart + normalizedTfPart + normalizedShortPart + normalizedMultiPart + normalizedDropdownPart > 0
        ? normalizedShortPart
        : DEFAULT_CREATE_PREFS.shortAnswerPartCount,
    multiSelectPartCount:
      normalizedMcqPart + normalizedTfPart + normalizedShortPart + normalizedMultiPart + normalizedDropdownPart > 0
        ? normalizedMultiPart
        : DEFAULT_CREATE_PREFS.multiSelectPartCount,
    dropdownMatchPartCount:
      normalizedMcqPart + normalizedTfPart + normalizedShortPart + normalizedMultiPart + normalizedDropdownPart > 0
        ? normalizedDropdownPart
        : DEFAULT_CREATE_PREFS.dropdownMatchPartCount,
    tfSubItemCount: validTfSubItemCount,
    difficulty: validDiff,
    customDifficultyRatios: validCustomRatios,
    quizDifficulty: raw.quizDifficulty
      ? normalizeQuizDifficulty(raw.quizDifficulty)
      : DEFAULT_CREATE_PREFS.quizDifficulty,
    quizPurpose: validPurpose,
    gradeLevel: validGradeLevel,
    promptMode: validPromptMode,
    visibility: validVisibility,
    shuffleQuestions:
      typeof raw.shuffleQuestions === 'boolean'
        ? raw.shuffleQuestions
        : DEFAULT_CREATE_PREFS.shuffleQuestions,
    shuffleOptions:
      typeof raw.shuffleOptions === 'boolean'
        ? raw.shuffleOptions
        : DEFAULT_CREATE_PREFS.shuffleOptions,
    englishParts: validEnglishParts,
  };
}

export function loadCreateHistory(): CreateHistory {
  const raw = readStorageJson<Partial<CreateHistory>>(CREATE_HISTORY_KEY, DEFAULT_CREATE_HISTORY);
  return {
    titles: sanitizeStringArray(raw.titles),
    topics: sanitizeStringArray(raw.topics),
    descriptions: sanitizeStringArray(raw.descriptions),
  };
}

function sanitizeStoredDraftQuestions(rawQuestions: unknown): DraftQuestion[] {
  if (!Array.isArray(rawQuestions)) return [];
  return rawQuestions.filter((q): q is DraftQuestion => {
    if (!q || typeof q.content !== 'string') return false;
    if (q.question_type === 'writing') {
      return true;
    }
    if (q.question_type === 'short_answer') {
      return Array.isArray(q.short_answers) && q.short_answers.length >= 1;
    }
    if (q.question_type === 'dropdown_match') {
      return Array.isArray(q.match_items) && q.match_items.length >= 2;
    }
    if (q.question_type === 'multi_select') {
      return Array.isArray(q.options) && q.options.length >= 2;
    }
    if (q.question_type === 'true_false') {
      return Array.isArray(q.options) && q.options.length >= TRUE_FALSE_MIN_SUB_ITEMS;
    }
    return Array.isArray(q.options) && q.options.length >= 2 && q.options.length <= 8;
  });
}

export function loadCreateDraft(): CreateDraft {
  const raw = readStorageJson<Partial<CreateDraft>>(CREATE_DRAFT_KEY, {});
  const rawDesc = typeof raw.description === 'string' ? raw.description : '';
  const hasExplicitRef = typeof raw.referenceNote === 'string';
  const parsedDesc = hasExplicitRef ? null : parseQuizDescription(rawDesc);
  return {
    title: typeof raw.title === 'string' ? raw.title : '',
    description: hasExplicitRef ? rawDesc : (parsedDesc?.cleanDescription ?? ''),
    referenceNote: hasExplicitRef ? raw.referenceNote : (parsedDesc?.referenceNote ?? ''),
    topic: typeof raw.topic === 'string' ? raw.topic : '',
    sourceText: typeof raw.sourceText === 'string' ? raw.sourceText : '',
    questions: sanitizeStoredDraftQuestions(raw.questions),
  };
}

export function loadEditDraft(quizId: string): EditQuizDraft | null {
  if (!quizId) return null;
  const raw = readStorageJson<Partial<EditQuizDraft> | null>(getEditDraftKey(quizId), null);
  if (!raw || typeof raw !== 'object') return null;
  const parsedTime = Number(raw.timeLimit);
  const rawDesc = typeof raw.description === 'string' ? raw.description : '';
  const hasExplicitRef = typeof raw.referenceNote === 'string';
  const parsedDesc = hasExplicitRef ? null : parseQuizDescription(rawDesc);
  return {
    title: typeof raw.title === 'string' ? raw.title : '',
    description: hasExplicitRef ? rawDesc : (parsedDesc?.cleanDescription ?? ''),
    referenceNote: hasExplicitRef ? raw.referenceNote : (parsedDesc?.referenceNote ?? ''),
    topic: typeof raw.topic === 'string' ? raw.topic : '',
    sourceText: typeof raw.sourceText === 'string' ? raw.sourceText : '',
    questions: sanitizeStoredDraftQuestions(raw.questions),
    courseId: typeof raw.courseId === 'string' ? raw.courseId : '',
    visibility:
      raw.visibility === 'public' || raw.visibility === 'unlisted' || raw.visibility === 'private'
        ? raw.visibility
        : 'public',
    quizDifficulty: raw.quizDifficulty ? normalizeQuizDifficulty(raw.quizDifficulty) : 'medium',
    isArchived: Boolean(raw.isArchived),
    quizLanguage: raw.quizLanguage === 'en' ? 'en' : 'vi',
    quizPurpose: raw.quizPurpose === 'learn_new' ? 'learn_new' : 'exam',
    timeLimit: Number.isFinite(parsedTime) && parsedTime >= 1 && parsedTime <= 180 ? parsedTime : 25,
    shuffleQuestions: typeof raw.shuffleQuestions === 'boolean' ? raw.shuffleQuestions : true,
    shuffleOptions: typeof raw.shuffleOptions === 'boolean' ? raw.shuffleOptions : true,
    adminEditNote: typeof raw.adminEditNote === 'string' ? raw.adminEditNote : '',
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : new Date().toISOString(),
  };
}

export function saveEditDraft(quizId: string, draft: EditQuizDraft): void {
  if (!quizId) return;
  writeStorageJson(getEditDraftKey(quizId), draft);
}

export function clearEditDraft(quizId: string): void {
  if (!quizId) return;
  try {
    localStorage.removeItem(getEditDraftKey(quizId));
  } catch {
    // ignore storage errors
  }
}

export function buildEditQuizSnapshot(input: {
  title: string;
  description: string;
  referenceNote?: string;
  courseId: string;
  visibility: Visibility;
  quizDifficulty: Difficulty;
  isArchived: boolean;
  quizLanguage: 'vi' | 'en';
  quizPurpose: 'exam' | 'learn_new';
  timeLimit: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  adminEditNote?: string;
  questions: DraftQuestion[];
}): string {
  return JSON.stringify({
    title: input.title,
    description: input.description,
    referenceNote: input.referenceNote ?? '',
    courseId: input.courseId,
    visibility: input.visibility,
    quizDifficulty: input.quizDifficulty,
    isArchived: input.isArchived,
    quizLanguage: input.quizLanguage,
    quizPurpose: input.quizPurpose,
    timeLimit: input.timeLimit,
    shuffleQuestions: input.shuffleQuestions,
    shuffleOptions: input.shuffleOptions,
    adminEditNote: input.adminEditNote ?? '',
    questions: input.questions.map((q) => ({
      tempId: q.tempId,
      ...serializeDraftQuestionForJson(q),
    })),
  });
}

export function serializeDraftQuestionForJson(q: DraftQuestion) {
  const isTf = q.question_type === 'true_false';
  const isShort = q.question_type === 'short_answer';
  const isMulti = q.question_type === 'multi_select';
  const isDropdown = q.question_type === 'dropdown_match';
  const isWriting = q.question_type === 'writing';
  if (isWriting) {
    return {
      question_type: 'writing' as const,
      passage: q.passage?.trim() || '',
      content: q.content,
      options: [],
      correct_index: 0,
      explanation: q.explanation,
      difficulty: q.difficulty,
      ...(q.image_url ? { image_url: q.image_url } : {}),
    };
  }
  if (isShort) {
    const cleanShorts = getNormalizedShortAnswers({ short_answers: q.short_answers });
    return {
      question_type: 'short_answer' as const,
      passage: q.passage?.trim() || '',
      content: q.content,
      options: [],
      correct_index: 0,
      short_answers: cleanShorts.length > 0 ? cleanShorts : ['0'],
      explanation: q.explanation,
      difficulty: q.difficulty,
      ...(q.image_url ? { image_url: q.image_url } : {}),
      ...(q.needs_image ? { needs_image: true } : {}),
      ...(q.image_hint ? { image_hint: q.image_hint } : {}),
    };
  }
  if (isDropdown) {
    const cleanItems = getNormalizedMatchItems({ match_items: q.match_items });
    return {
      question_type: 'dropdown_match' as const,
      passage: q.passage?.trim() || '',
      content: q.content,
      options: [],
      match_items: cleanItems,
      explanation: q.explanation,
      difficulty: q.difficulty,
      ...(q.image_url ? { image_url: q.image_url } : {}),
      ...(q.needs_image ? { needs_image: true } : {}),
      ...(q.image_hint ? { image_hint: q.image_hint } : {}),
    };
  }
  if (isMulti) {
    const cleanIndices = getNormalizedCorrectIndices({
      correct_indices: q.correct_indices,
      options: q.options,
    });
    return {
      question_type: 'multi_select' as const,
      passage: q.passage?.trim() || '',
      content: q.content,
      options: q.options,
      correct_indices: cleanIndices.length > 0 ? cleanIndices : [0],
      explanation: q.explanation,
      difficulty: q.difficulty,
      ...(q.image_url ? { image_url: q.image_url } : {}),
      ...(q.needs_image ? { needs_image: true } : {}),
      ...(q.image_hint ? { image_hint: q.image_hint } : {}),
    };
  }
  const tfAnswers = isTf
    ? getNormalizedTrueFalseAnswers({
        tf_answers: q.tf_answers,
        options: q.options,
      })
    : undefined;

  return {
    question_type: isTf ? ('true_false' as const) : ('mcq' as const),
    passage: q.passage?.trim() || '',
    content: q.content,
    options: q.options,
    ...(Array.isArray(q.option_images) && q.option_images.some(Boolean)
      ? { option_images: q.option_images }
      : {}),
    ...(Array.isArray(q.option_image_prompts) && q.option_image_prompts.some((p) => p?.trim())
      ? { option_image_prompts: q.option_image_prompts }
      : {}),
    ...(isTf ? { tf_answers: tfAnswers } : { correct_index: q.correct_index }),
    explanation: q.explanation,
    difficulty: q.difficulty,
    ...(q.image_url ? { image_url: q.image_url } : {}),
    ...(q.needs_image ? { needs_image: true } : {}),
    ...(q.image_hint ? { image_hint: q.image_hint } : {}),
  };
}

function stripOptionalJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

export function parseStrictEditableQuestionsJson(
  raw: string,
  opts?: { singleQuestion?: boolean },
): DraftQuestion[] {
  const cleaned = stripOptionalJsonFence(raw);
  if (!cleaned) {
    throw new Error('Nội dung JSON đang trống.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Cú pháp không hợp lệ';
    throw new Error(
      `Lỗi cú pháp JSON (${detail}). Vui lòng kiểm tra dấu ngoặc, dấu phẩy hoặc dấu gạch chéo kép (\\\\) trong công thức LaTeX.`,
    );
  }

  let list: unknown[];
  if (opts?.singleQuestion) {
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (
      parsed &&
      typeof parsed === 'object' &&
      Array.isArray((parsed as { questions?: unknown[] }).questions)
    ) {
      list = (parsed as { questions: unknown[] }).questions;
    } else if (parsed && typeof parsed === 'object') {
      list = [parsed];
    } else {
      throw new Error('JSON câu hỏi phải là một đối tượng {...}.');
    }

    if (list.length !== 1) {
      throw new Error('Chế độ sửa từng câu chỉ nhận đúng 1 câu hỏi JSON.');
    }
  } else {
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (
      parsed &&
      typeof parsed === 'object' &&
      Array.isArray((parsed as { questions?: unknown[] }).questions)
    ) {
      list = (parsed as { questions: unknown[] }).questions;
    } else {
      throw new Error(
        'JSON toàn bộ đề phải có dạng { "questions": [...] } hoặc mảng câu hỏi [...].',
      );
    }

    if (list.length === 0) {
      throw new Error('Danh sách "questions" trong JSON đang trống (cần ít nhất 1 câu hỏi).');
    }
  }

  for (let i = 0; i < list.length; i++) {
    const rawItem = list[i];
    const label = opts?.singleQuestion ? 'Câu hỏi' : `Câu ${i + 1}`;
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
      throw new Error(`${label}: mỗi phần tử phải là một đối tượng JSON {...}.`);
    }

    const obj = rawItem as Record<string, unknown>;
    const contentVal = obj.content ?? obj.question;
    if (typeof contentVal !== 'string' || !contentVal.trim()) {
      throw new Error(`${label}: thiếu trường "content" (chuỗi nội dung câu hỏi).`);
    }

    const rawType = String(obj.question_type ?? obj.questionType ?? '')
      .trim()
      .toLowerCase();
    if (
      rawType &&
      rawType !== 'mcq' &&
      rawType !== 'true_false' &&
      rawType !== 'tf' &&
      rawType !== 'short_answer' &&
      rawType !== 'short' &&
      rawType !== 'sa' &&
      rawType !== 'multi_select' &&
      rawType !== 'multiselect' &&
      rawType !== 'multi' &&
      rawType !== 'dropdown_match' &&
      rawType !== 'dropdown' &&
      rawType !== 'match' &&
      rawType !== 'writing' &&
      rawType !== 'pet_writing' &&
      rawType !== 'essay'
    ) {
      throw new Error(
        `${label}: "question_type" không hợp lệ ("${rawType}"), chỉ hỗ trợ "mcq", "true_false", "short_answer", "multi_select", "dropdown_match" hoặc "writing".`,
      );
    }

    const hasTfAnswersField = Array.isArray(obj.tf_answers) || Array.isArray(obj.tfAnswers);
    const hasMatchItemsField = Array.isArray(obj.match_items) || Array.isArray(obj.matchItems);
    const hasCorrectIndicesField =
      Array.isArray(obj.correct_indices) || Array.isArray(obj.correctIndices);
    const rawShortCandidates = Array.isArray(obj.short_answers)
      ? obj.short_answers
      : Array.isArray(obj.shortAnswers)
        ? obj.shortAnswers
        : typeof obj.short_answer === 'string' || typeof obj.short_answer === 'number'
          ? [String(obj.short_answer)]
          : typeof obj.correct_answer === 'string' || typeof obj.correct_answer === 'number'
            ? [String(obj.correct_answer)]
            : null;
    const isWriting =
      rawType === 'writing' || rawType === 'pet_writing' || rawType === 'essay';
    const isDropdown =
      rawType === 'dropdown_match' ||
      rawType === 'dropdown' ||
      rawType === 'match' ||
      (!rawType && hasMatchItemsField && !hasTfAnswersField);
    const isMulti =
      rawType === 'multi_select' ||
      rawType === 'multiselect' ||
      rawType === 'multi' ||
      (!rawType && hasCorrectIndicesField && !hasTfAnswersField && !hasMatchItemsField);
    const isShort =
      rawType === 'short_answer' ||
      rawType === 'short' ||
      rawType === 'sa' ||
      (!rawType && rawShortCandidates !== null && !hasTfAnswersField && !hasMatchItemsField);
    const isTf = rawType === 'true_false' || rawType === 'tf' || (!rawType && hasTfAnswersField);

    if (isWriting) {
      if (obj.options !== undefined && !Array.isArray(obj.options)) {
        throw new Error(`${label}: nếu khai báo "options" trên câu Writing thì phải là mảng [].`);
      }
    } else if (isDropdown) {
      const rawItems = (Array.isArray(obj.match_items)
        ? obj.match_items
        : Array.isArray(obj.matchItems)
          ? obj.matchItems
          : []) as unknown[];
      if (rawItems.length < 2) {
        throw new Error(
          `${label}: câu Dropdown ("dropdown_match") phải có ít nhất 2 mục trong "match_items".`,
        );
      }
      for (let mIdx = 0; mIdx < rawItems.length; mIdx++) {
        const entry = rawItems[mIdx];
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          throw new Error(`${label}: match_items[${mIdx}] phải là một đối tượng {...}.`);
        }
        const mObj = entry as Record<string, unknown>;
        if (typeof mObj.label !== 'string' || !mObj.label.trim()) {
          throw new Error(`${label}: mục #${mIdx + 1} trong "match_items" thiếu "label".`);
        }
        if (!Array.isArray(mObj.choices) || mObj.choices.length < 2) {
          throw new Error(
            `${label}: mục #${mIdx + 1} ("${mObj.label.trim()}") phải có ít nhất 2 lựa chọn trong "choices".`,
          );
        }
        const cleanChoices = mObj.choices.map((c) => String(c ?? '').trim()).filter(Boolean);
        if (cleanChoices.length < 2) {
          throw new Error(
            `${label}: mục #${mIdx + 1} ("${mObj.label.trim()}") cần ít nhất 2 lựa chọn hợp lệ trong "choices".`,
          );
        }
        const ans = String(mObj.answer ?? '').trim();
        if (!ans || !cleanChoices.includes(ans)) {
          throw new Error(
            `${label}: đáp án "answer" của mục #${mIdx + 1} ("${mObj.label.trim()}") phải nằm trong "choices".`,
          );
        }
      }
    } else if (isShort) {
      const cleanedShorts = (rawShortCandidates ?? [])
        .map((v) => String(v ?? '').trim())
        .filter(Boolean);
      if (cleanedShorts.length === 0) {
        throw new Error(
          `${label}: câu Trả lời ngắn ("short_answer") phải có ít nhất 1 đáp án trong mảng "short_answers" (VD: ["0,5"]).`,
        );
      }
      if (obj.options !== undefined && !Array.isArray(obj.options)) {
        throw new Error(`${label}: nếu khai báo "options" trên câu Trả lời ngắn thì phải là mảng [].`);
      }
    } else {
      if (!Array.isArray(obj.options)) {
        throw new Error(`${label}: thiếu mảng "options".`);
      }
      if (obj.options.some((o) => typeof o !== 'string')) {
        throw new Error(`${label}: mọi phần tử trong "options" phải là chuỗi văn bản.`);
      }

      if (isMulti) {
        if (obj.options.length < 2 || obj.options.length > 6) {
          throw new Error(
            `${label}: câu Chọn nhiều ("multi_select") phải có từ 2 đến 6 phương án trong "options" (hiện có ${obj.options.length}).`,
          );
        }
        const rawMulti = Array.isArray(obj.correct_indices)
          ? obj.correct_indices
          : Array.isArray(obj.correctIndices)
            ? obj.correctIndices
            : null;
        if (!rawMulti || rawMulti.length === 0) {
          throw new Error(
            `${label}: câu Chọn nhiều ("multi_select") phải có ít nhất 1 chỉ số đúng trong "correct_indices".`,
          );
        }
        for (const v of rawMulti) {
          if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v >= obj.options.length) {
            throw new Error(
              `${label}: mọi phần tử trong "correct_indices" phải là số nguyên từ 0 đến ${obj.options.length - 1}.`,
            );
          }
        }
      } else if (isTf) {
        if (
          obj.options.length < TRUE_FALSE_MIN_SUB_ITEMS ||
          obj.options.length > TRUE_FALSE_MAX_SUB_ITEMS
        ) {
          throw new Error(
            `${label}: câu Đúng/Sai phải có từ ${TRUE_FALSE_MIN_SUB_ITEMS} đến ${TRUE_FALSE_MAX_SUB_ITEMS} ý trong "options" (hiện có ${obj.options.length}).`,
          );
        }
        const rawTf = Array.isArray(obj.tf_answers)
          ? obj.tf_answers
          : Array.isArray(obj.tfAnswers)
            ? obj.tfAnswers
            : null;
        if (!rawTf || rawTf.length !== obj.options.length) {
          throw new Error(
            `${label}: "tf_answers" phải là mảng gồm đúng ${obj.options.length} giá trị true/false khớp với "options".`,
          );
        }
        if (rawTf.some((v) => typeof v !== 'boolean')) {
          throw new Error(`${label}: mọi phần tử trong "tf_answers" phải là boolean (true hoặc false).`);
        }
      } else {
        if (obj.options.length < 2 || obj.options.length > 8) {
          throw new Error(
            `${label}: câu trắc nghiệm 1 đáp án ("mcq") phải có từ 2 đến 8 phương án trong "options" (hiện có ${obj.options.length}).`,
          );
        }
        const rawCorrect = obj.correct_index ?? obj.correctIndex;
        if (
          rawCorrect !== undefined &&
          (typeof rawCorrect !== 'number' ||
            !Number.isInteger(rawCorrect) ||
            rawCorrect < 0 ||
            rawCorrect >= obj.options.length)
        ) {
          throw new Error(
            `${label}: "correct_index" phải là số nguyên từ 0 đến ${obj.options.length - 1}.`,
          );
        }
      }
    }

    if (obj.difficulty !== undefined) {
      const diff = String(obj.difficulty).toLowerCase();
      if (diff !== 'easy' && diff !== 'medium' && diff !== 'hard') {
        throw new Error(`${label}: "difficulty" chỉ nhận "easy", "medium" hoặc "hard".`);
      }
    }
  }

  return parseQuestionsFromRawJson(JSON.stringify(list)).map((q, idx) => {
    const rawObj = list[idx] as Record<string, unknown> | undefined;
    const rawImage = rawObj?.image_url;
    const rawNeedsImage = Boolean(rawObj?.needs_image ?? rawObj?.needsImage ?? q.needs_image);
    const rawImageHint = rawObj?.image_hint ?? rawObj?.imageHint ?? q.image_hint;
    const trimmedHint = typeof rawImageHint === 'string' ? rawImageHint.trim() : '';
    const optionImages = Array.isArray(q.option_images)
      ? q.option_images
      : Array.isArray(rawObj?.option_images)
        ? rawObj.option_images.map((u) => (typeof u === 'string' && u.trim() ? u.trim() : null))
        : undefined;
    const optionImagePrompts = Array.isArray(q.option_image_prompts)
      ? q.option_image_prompts
      : Array.isArray(rawObj?.option_image_prompts)
        ? rawObj.option_image_prompts.map((p) => String(p ?? '').trim())
        : undefined;
    return {
      ...q,
      explanation: sanitizeAiExplanation(q.explanation),
      ...(typeof rawImage === 'string' && rawImage.trim() ? { image_url: rawImage.trim() } : {}),
      ...(optionImages && optionImages.some(Boolean) ? { option_images: optionImages } : {}),
      ...(optionImagePrompts && optionImagePrompts.some(Boolean)
        ? { option_image_prompts: optionImagePrompts }
        : {}),
      ...(rawNeedsImage ? { needs_image: true } : {}),
      ...(trimmedHint ? { image_hint: trimmedHint } : {}),
    };
  });
}

const WHITELISTED_ACADEMIC_PHRASE_REGEX =
  /(?<![\p{L}\p{N}])(?:quên\s+hoàn\s+toàn|chú\s+ý\s+có\s+chủ\s+định|chú\s+ý\s+không\s+chủ\s+định|điện\s+li\s+hoàn\s+toàn|phản\s+ứng\s+hoàn\s+toàn|cháy\s+hoàn\s+toàn|oxi\s+hóa\s+hoàn\s+toàn|thủy\s+phân\s+hoàn\s+toàn|hòa\s+tan\s+hoàn\s+toàn|tan\s+hoàn\s+toàn|kết\s+tủa\s+hoàn\s+toàn|trung\s+hòa\s+hoàn\s+toàn|nghiệm\s+duy\s+nhất|tồn\s+tại\s+duy\s+nhất|xác\s+định\s+duy\s+nhất|véc-tơ\s+chỉ\s+phương|vectơ\s+chỉ\s+phương|chỉ\s+số|chỉ\s+tiêu|chỉ\s+phương|chỉ\s+ra|chỉ\s+rõ|chỉ\s+dẫn|chỉ\s+định|chỉ\s+thị)(?![\p{L}\p{N}])/giu;

function stripWhitelistedAcademicPhrases(text: string): string {
  return text.replace(WHITELISTED_ACADEMIC_PHRASE_REGEX, ' ');
}

export const GIVEAWAY_ABSOLUTE_WORD_REGEX =
  /(?<![\p{L}\p{N}])(?:(?<!(?:tên|kim)\s+)chỉ(?!(?:\s+(?:số|tiêu|đạo|dẫn|định|thị|huy|ra|rõ|trích|bảo|điểm|giáo|cần|mục|danh|lệnh|tay|mặt|nam))(?![\p{L}\p{N}]))|không\s+bao\s+giờ|hoàn\s+toàn|duy\s+nhất|luôn\s+luôn|only|never|always)(?![\p{L}\p{N}])/iu;

export function findGiveawayAbsoluteWords(text: string | undefined | null): string[] {
  if (!text) return [];
  const sanitized = stripWhitelistedAcademicPhrases(text);
  const globalRegex = new RegExp(GIVEAWAY_ABSOLUTE_WORD_REGEX.source, 'giu');
  const seen = new Set<string>();
  const results: string[] = [];
  for (const match of sanitized.matchAll(globalRegex)) {
    const raw = (match[0] || '').trim();
    const normalized = raw.toLowerCase();
    if (raw && !seen.has(normalized)) {
      seen.add(normalized);
      results.push(raw);
    }
  }
  return results;
}

export function hasGiveawayAbsoluteWord(text: string | undefined | null): boolean {
  if (!text) return false;
  return GIVEAWAY_ABSOLUTE_WORD_REGEX.test(stripWhitelistedAcademicPhrases(text));
}

export function preserveQuestionTempIdsOnBulkApply(
  prevList: DraftQuestion[],
  normalized: DraftQuestion[],
): DraftQuestion[] {
  const usedPrevIds = new Set<string>();
  return normalized.map((nextQ, idx) => {
    const nextType = nextQ.question_type || 'mcq';
    const nextContent = nextQ.content.trim();
    const exactMatch = prevList.find(
      (p) =>
        !usedPrevIds.has(p.tempId) &&
        (p.question_type || 'mcq') === nextType &&
        p.content.trim() === nextContent,
    );
    if (exactMatch) {
      usedPrevIds.add(exactMatch.tempId);
      return { ...nextQ, tempId: exactMatch.tempId };
    }
    const positional = prevList[idx];
    if (
      positional &&
      !usedPrevIds.has(positional.tempId) &&
      prevList.length === normalized.length &&
      (positional.question_type || 'mcq') === nextType
    ) {
      usedPrevIds.add(positional.tempId);
      return { ...nextQ, tempId: positional.tempId };
    }
    return nextQ;
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function makeShareCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
