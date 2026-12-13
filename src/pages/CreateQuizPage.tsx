import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import mammoth from 'mammoth';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Eye,
  FileJson,
  FileText,
  FileUp,
  History,
  KeyRound,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { invalidateCache, loadSWR } from '../lib/cache';
import {
  buildCopyPastePrompt,
  DEFAULT_ENGLISH_PARTS,
  DIFFICULTY_OPTIONS,
  ENGLISH_PART_CONFIGS,
  generateQuizWithAI,
  getEnglishPartsTotal,
  getPersonalGeminiKey,
  isEnglishContext,
  parseQuestionsFromRawJson,
  repairJsonWithAI,
  sanitizeEnglishParts,
  type EnglishPartKey,
  type EnglishPartsSelection,
  type TrueFalseSubItemOption,
} from '../lib/ai';
import { getCourseColor } from '../lib/courseColors';
import {
  COURSE_CATEGORIES,
  COURSES_CACHE_KEY,
  CUSTOM_COURSE_DEFAULT_CATEGORY,
  fetchAllCourses,
  filterVisibleCourses,
  groupCoursesByCategory,
  validateNewCourse,
} from '../lib/courses';
import {
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
  getTrueFalseSubLabel,
  isEducationPsychCourseContext,
  TRUE_FALSE_MAX_SUB_ITEMS,
  TRUE_FALSE_MIN_SUB_ITEMS,
} from '../lib/scoring';
import type {
  Course,
  Difficulty,
  DraftQuestion,
  QuestionReport,
  QuestionType,
  QuizFormat,
  TrueFalseBooleanTuple,
  Visibility,
} from '../types/database';
import { MathChemRenderer } from '../components/MathChemRenderer';
import {
  inferQuizDifficultyFromPromptMatrix,
  normalizeQuizDifficulty,
  QUIZ_DIFFICULTY_OPTIONS,
} from '../components/QuizDifficultyBadge';

const MAX_FILES = 5;
const MAX_FILE_SIZE_BYTES = 8 * 1024 * 1024; // 8MB / tệp
const MAX_TOTAL_SIZE_BYTES = 15 * 1024 * 1024; // 15MB tổng dung lượng
const EDGE_BINARY_LIMIT_BYTES = 6 * 1024 * 1024; // ~6MB payload Edge Function chung

const CREATE_PREFS_KEY = 'hnue-create-prefs';
const RECENT_COURSES_KEY = 'hnue-recent-courses';
const CREATE_HISTORY_KEY = 'hnue-create-history';
const CREATE_DRAFT_KEY = 'hnue-create-draft';
const MAX_HISTORY_ITEMS = 5;

interface CreatePrefs {
  courseId: string;
  activeTab: 'ai' | 'prompt' | 'manual';
  timeLimit: number;
  questionCount: number;
  quizFormat: QuizFormat;
  mcqPartCount: number;
  tfQuestionCount: number;
  shortAnswerPartCount: number;
  tfSubItemCount: TrueFalseSubItemOption;
  difficulty: 'mixed' | Difficulty;
  quizDifficulty: Difficulty;
  visibility: Visibility;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  englishParts: EnglishPartsSelection;
}

interface CreateHistory {
  titles: string[];
  topics: string[];
  descriptions: string[];
}

interface CreateDraft {
  title: string;
  description: string;
  topic: string;
  sourceText: string;
  questions: DraftQuestion[];
}

const DEFAULT_CREATE_PREFS: CreatePrefs = {
  courseId: '',
  activeTab: 'ai',
  timeLimit: 25,
  questionCount: 10,
  quizFormat: 'mcq_only',
  mcqPartCount: 24,
  tfQuestionCount: 4,
  shortAnswerPartCount: 6,
  tfSubItemCount: 4,
  difficulty: 'mixed',
  quizDifficulty: 'medium',
  visibility: 'public',
  shuffleQuestions: true,
  shuffleOptions: true,
  englishParts: { ...DEFAULT_ENGLISH_PARTS },
};

const DEFAULT_CREATE_HISTORY: CreateHistory = {
  titles: [],
  topics: [],
  descriptions: [],
};

function readStorageJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorageJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function pushUniqueRecent(list: string[], value: string, max = MAX_HISTORY_ITEMS): string[] {
  const clean = value.trim();
  if (!clean) return list;
  return [clean, ...list.filter((item) => item !== clean)].slice(0, max);
}

function loadCreatePrefs(): CreatePrefs {
  const raw = readStorageJson<Partial<CreatePrefs>>(CREATE_PREFS_KEY, {});
  const validTab =
    raw.activeTab === 'ai' || raw.activeTab === 'prompt' || raw.activeTab === 'manual'
      ? raw.activeTab
      : DEFAULT_CREATE_PREFS.activeTab;
  const validDiff =
    raw.difficulty === 'mixed' ||
    raw.difficulty === 'easy' ||
    raw.difficulty === 'medium' ||
    raw.difficulty === 'hard'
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
      normalizedMcqPart + normalizedTfPart + normalizedShortPart > 0
        ? normalizedMcqPart
        : DEFAULT_CREATE_PREFS.mcqPartCount,
    tfQuestionCount:
      normalizedMcqPart + normalizedTfPart + normalizedShortPart > 0
        ? normalizedTfPart
        : DEFAULT_CREATE_PREFS.tfQuestionCount,
    shortAnswerPartCount:
      normalizedMcqPart + normalizedTfPart + normalizedShortPart > 0
        ? normalizedShortPart
        : DEFAULT_CREATE_PREFS.shortAnswerPartCount,
    tfSubItemCount: validTfSubItemCount,
    difficulty: validDiff,
    quizDifficulty: raw.quizDifficulty
      ? normalizeQuizDifficulty(raw.quizDifficulty)
      : DEFAULT_CREATE_PREFS.quizDifficulty,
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

function sanitizeStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .slice(0, MAX_HISTORY_ITEMS);
}

function loadCreateHistory(): CreateHistory {
  const raw = readStorageJson<Partial<CreateHistory>>(CREATE_HISTORY_KEY, DEFAULT_CREATE_HISTORY);
  return {
    titles: sanitizeStringArray(raw.titles),
    topics: sanitizeStringArray(raw.topics),
    descriptions: sanitizeStringArray(raw.descriptions),
  };
}

function loadCreateDraft(): CreateDraft {
  const raw = readStorageJson<Partial<CreateDraft>>(CREATE_DRAFT_KEY, {});
  const draftQuestions = Array.isArray(raw.questions)
    ? raw.questions.filter((q): q is DraftQuestion => {
        if (!q || typeof q.content !== 'string') return false;
        if (q.question_type === 'short_answer') {
          return Array.isArray(q.short_answers) && q.short_answers.length >= 1;
        }
        if (q.question_type === 'true_false') {
          return Array.isArray(q.options) && q.options.length >= TRUE_FALSE_MIN_SUB_ITEMS;
        }
        return Array.isArray(q.options) && q.options.length === 4;
      })
    : [];
  return {
    title: typeof raw.title === 'string' ? raw.title : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    topic: typeof raw.topic === 'string' ? raw.topic : '',
    sourceText: typeof raw.sourceText === 'string' ? raw.sourceText : '',
    questions: draftQuestions,
  };
}

function serializeDraftQuestionForJson(q: DraftQuestion) {
  const isTf = q.question_type === 'true_false';
  const isShort = q.question_type === 'short_answer';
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
    ...(isTf ? { tf_answers: tfAnswers } : { correct_index: q.correct_index }),
    explanation: q.explanation,
    difficulty: q.difficulty,
  };
}

function stripOptionalJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function parseStrictEditableQuestionsJson(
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
      rawType !== 'sa'
    ) {
      throw new Error(
        `${label}: "question_type" không hợp lệ ("${rawType}"), chỉ hỗ trợ "mcq", "true_false" hoặc "short_answer".`,
      );
    }

    const hasTfAnswersField = Array.isArray(obj.tf_answers) || Array.isArray(obj.tfAnswers);
    const rawShortCandidates = Array.isArray(obj.short_answers)
      ? obj.short_answers
      : Array.isArray(obj.shortAnswers)
        ? obj.shortAnswers
        : typeof obj.short_answer === 'string' || typeof obj.short_answer === 'number'
          ? [String(obj.short_answer)]
          : typeof obj.correct_answer === 'string' || typeof obj.correct_answer === 'number'
            ? [String(obj.correct_answer)]
            : null;
    const isShort =
      rawType === 'short_answer' ||
      rawType === 'short' ||
      rawType === 'sa' ||
      (!rawType && rawShortCandidates !== null && !hasTfAnswersField);
    const isTf = rawType === 'true_false' || rawType === 'tf' || (!rawType && hasTfAnswersField);

    if (isShort) {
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

      if (isTf) {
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
        if (obj.options.length !== 4) {
          throw new Error(
            `${label}: câu 4 lựa chọn ("mcq") phải có đúng 4 phương án trong "options" (hiện có ${obj.options.length}).`,
          );
        }
        const rawCorrect = obj.correct_index ?? obj.correctIndex;
        if (
          rawCorrect !== undefined &&
          (typeof rawCorrect !== 'number' || !Number.isInteger(rawCorrect) || rawCorrect < 0 || rawCorrect > 3)
        ) {
          throw new Error(`${label}: "correct_index" phải là số nguyên từ 0 đến 3.`);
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

  return parseQuestionsFromRawJson(JSON.stringify(list));
}

interface UploadedFileItem {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  kind: 'binary' | 'text';
  base64?: string;
  extractedText?: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function makeShareCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function fileToBase64(file: File): Promise<string> {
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

export const CreateQuizPage: React.FC = () => {
  const { quizId } = useParams();
  const isEditing = Boolean(quizId);
  const { user } = useAuth();
  const navigate = useNavigate();

  const [initialPrefs] = useState<CreatePrefs>(() =>
    isEditing ? DEFAULT_CREATE_PREFS : loadCreatePrefs(),
  );
  const [initialDraft] = useState<CreateDraft>(() =>
    isEditing
      ? { title: '', description: '', topic: '', sourceText: '', questions: [] }
      : loadCreateDraft(),
  );

  const [allCourses, setAllCourses] = useState<Course[]>([]);
  const [activeTab, setActiveTab] = useState<'ai' | 'prompt' | 'manual'>(
    isEditing ? 'manual' : initialPrefs.activeTab,
  );

  // Quiz metadata
  const [title, setTitle] = useState(initialDraft.title);
  const [description, setDescription] = useState(initialDraft.description);
  const [courseId, setCourseId] = useState(initialPrefs.courseId);
  const [visibility, setVisibility] = useState<Visibility>(initialPrefs.visibility);
  const [timeLimit, setTimeLimit] = useState(initialPrefs.timeLimit);
  const [shuffleQuestions, setShuffleQuestions] = useState(initialPrefs.shuffleQuestions);
  const [shuffleOptions, setShuffleOptions] = useState(initialPrefs.shuffleOptions);

  // AI / Source input
  const [topic, setTopic] = useState(initialDraft.topic);
  const [englishParts, setEnglishParts] = useState<EnglishPartsSelection>(
    initialPrefs.englishParts,
  );
  const [questionCount, setQuestionCount] = useState(initialPrefs.questionCount);
  const [quizFormat, setQuizFormat] = useState<QuizFormat>(initialPrefs.quizFormat);
  const [mcqPartCount, setMcqPartCount] = useState(initialPrefs.mcqPartCount);
  const [tfQuestionCount, setTfQuestionCount] = useState(initialPrefs.tfQuestionCount);
  const [shortAnswerPartCount, setShortAnswerPartCount] = useState(
    initialPrefs.shortAnswerPartCount,
  );
  const [tfSubItemCount, setTfSubItemCount] = useState<TrueFalseSubItemOption>(
    initialPrefs.tfSubItemCount,
  );
  const [difficulty, setDifficulty] = useState<'mixed' | Difficulty>(initialPrefs.difficulty);
  const [quizDifficulty, setQuizDifficulty] = useState<Difficulty>(initialPrefs.quizDifficulty);
  const [isArchived, setIsArchived] = useState(false);
  const [sourceText, setSourceText] = useState(initialDraft.sourceText);
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFileItem[]>([]);
  const [generating, setGenerating] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [aiStatus, setAiStatus] = useState('');
  const [error, setError] = useState('');

  // Prompt copy-paste state
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [rawJsonInput, setRawJsonInput] = useState('');
  const [importingJson, setImportingJson] = useState(false);

  // Quick-add custom course inline state
  const [showQuickCourse, setShowQuickCourse] = useState(false);
  const [quickCourseCode, setQuickCourseCode] = useState('');
  const [quickCourseName, setQuickCourseName] = useState('');
  const [quickCourseCat, setQuickCourseCat] = useState<string>(CUSTOM_COURSE_DEFAULT_CATEGORY);
  const [quickCourseDesc, setQuickCourseDesc] = useState('');
  const [creatingQuickCourse, setCreatingQuickCourse] = useState(false);
  const [quickCourseError, setQuickCourseError] = useState('');

  // Draft questions editor
  const [questions, setQuestions] = useState<DraftQuestion[]>(initialDraft.questions);
  const [previewIdx, setPreviewIdx] = useState<Record<string, boolean>>({});
  const [showBulkJsonEditor, setShowBulkJsonEditor] = useState(false);
  const [bulkJsonText, setBulkJsonText] = useState('');
  const [bulkJsonError, setBulkJsonError] = useState('');
  const [copiedBulkJson, setCopiedBulkJson] = useState(false);
  const [questionJsonDrafts, setQuestionJsonDrafts] = useState<Record<string, string>>({});
  const [questionJsonErrors, setQuestionJsonErrors] = useState<Record<string, string>>({});
  const [copiedQuestionJsonId, setCopiedQuestionJsonId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Author question reports inbox
  const [quizReports, setQuizReports] = useState<QuestionReport[]>([]);
  const [resolvingReportId, setResolvingReportId] = useState<string | null>(null);
  const [showResolvedReports, setShowResolvedReports] = useState(false);

  // Quick-select recent courses & input history (create mode only)
  const [recentCourseIds, setRecentCourseIds] = useState<string[]>(() =>
    isEditing ? [] : sanitizeStringArray(readStorageJson<unknown>(RECENT_COURSES_KEY, [])),
  );
  const [history, setHistory] = useState<CreateHistory>(() =>
    isEditing ? DEFAULT_CREATE_HISTORY : loadCreateHistory(),
  );
  const justPublishedRef = useRef(false);
  const prevEditingRef = useRef(isEditing);

  const personalKeyPresent = Boolean(getPersonalGeminiKey());

  useEffect(() => {
    if (prevEditingRef.current && !isEditing) {
      const prefs = loadCreatePrefs();
      const draft = loadCreateDraft();
      setActiveTab(prefs.activeTab);
      setCourseId(prefs.courseId);
      setVisibility(prefs.visibility);
      setTimeLimit(prefs.timeLimit);
      setShuffleQuestions(prefs.shuffleQuestions);
      setShuffleOptions(prefs.shuffleOptions);
      setEnglishParts(prefs.englishParts);
      setQuestionCount(prefs.questionCount);
      setQuizFormat(prefs.quizFormat);
      setMcqPartCount(prefs.mcqPartCount);
      setTfQuestionCount(prefs.tfQuestionCount);
      setShortAnswerPartCount(prefs.shortAnswerPartCount);
      setTfSubItemCount(prefs.tfSubItemCount);
      setDifficulty(prefs.difficulty);
      setQuizDifficulty(prefs.quizDifficulty);
      setTitle(draft.title);
      setDescription(draft.description);
      setTopic(draft.topic);
      setSourceText(draft.sourceText);
      setQuestions(draft.questions);
      setRecentCourseIds(sanitizeStringArray(readStorageJson<unknown>(RECENT_COURSES_KEY, [])));
      setHistory(loadCreateHistory());
    }
    prevEditingRef.current = isEditing;
  }, [isEditing]);

  useEffect(() => {
    if (isEditing) return;
    writeStorageJson(CREATE_PREFS_KEY, {
      courseId,
      activeTab,
      timeLimit,
      questionCount,
      quizFormat,
      mcqPartCount,
      tfQuestionCount,
      shortAnswerPartCount,
      tfSubItemCount,
      difficulty,
      quizDifficulty,
      visibility,
      shuffleQuestions,
      shuffleOptions,
      englishParts,
    } satisfies CreatePrefs);
  }, [
    isEditing,
    courseId,
    activeTab,
    timeLimit,
    questionCount,
    quizFormat,
    mcqPartCount,
    tfQuestionCount,
    shortAnswerPartCount,
    tfSubItemCount,
    difficulty,
    quizDifficulty,
    visibility,
    shuffleQuestions,
    shuffleOptions,
    englishParts,
  ]);

  useEffect(() => {
    if (isEditing || justPublishedRef.current) return;
    if (!title && !description && !topic && !sourceText && questions.length === 0) {
      try {
        localStorage.removeItem(CREATE_DRAFT_KEY);
      } catch {
        // ignore
      }
      return;
    }
    writeStorageJson(CREATE_DRAFT_KEY, {
      title,
      description,
      topic,
      sourceText,
      questions,
    } satisfies CreateDraft);
  }, [isEditing, title, description, topic, sourceText, questions]);

  const recordRecentCourse = (id: string) => {
    if (!id || isEditing) return;
    setRecentCourseIds((prev) => {
      const next = pushUniqueRecent(prev, id);
      writeStorageJson(RECENT_COURSES_KEY, next);
      return next;
    });
  };

  const handleSelectCourse = (nextId: string) => {
    setCourseId(nextId);
    recordRecentCourse(nextId);
  };

  const recordHistory = (entries: { title?: string; topic?: string; description?: string }) => {
    if (isEditing) return;
    setHistory((prev) => {
      const next: CreateHistory = {
        titles: entries.title ? pushUniqueRecent(prev.titles, entries.title) : prev.titles,
        topics: entries.topic ? pushUniqueRecent(prev.topics, entries.topic) : prev.topics,
        descriptions: entries.description
          ? pushUniqueRecent(prev.descriptions, entries.description)
          : prev.descriptions,
      };
      writeStorageJson(CREATE_HISTORY_KEY, next);
      return next;
    });
  };

  const handleResetDraft = () => {
    if (
      questions.length > 0 &&
      !window.confirm('Xóa toàn bộ text đang nhập và danh sách câu hỏi nháp hiện tại?')
    ) {
      return;
    }
    setTitle('');
    setDescription('');
    setTopic('');
    setSourceText('');
    setRawJsonInput('');
    setUploadedFiles([]);
    setQuestions([]);
    setPreviewIdx({});
    setAiStatus('');
    setError('');
    try {
      localStorage.removeItem(CREATE_DRAFT_KEY);
    } catch {
      // ignore
    }
  };

  const renderHistoryChips = (items: string[], onPick: (val: string) => void) => {
    if (isEditing || items.length === 0) return null;
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400">
          <History className="h-3 w-3" /> Gần đây:
        </span>
        {items.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => onPick(item)}
            title={item}
            className="max-w-[190px] truncate rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
          >
            {item}
          </button>
        ))}
      </div>
    );
  };

  useEffect(() => {
    if (!generating) {
      setElapsedSeconds(0);
      return;
    }
    setElapsedSeconds(0);
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [generating]);

  useEffect(() => {
    let active = true;
    void loadSWR<Course[]>(
      COURSES_CACHE_KEY,
      fetchAllCourses,
      (list) => {
        setAllCourses(list);
        const visible = filterVisibleCourses(list);
        if (!isEditing) {
          setCourseId((prev) => {
            if (prev && list.some((c) => c.id === prev)) return prev;
            return visible[0]?.id || '';
          });
        }
      },
      { isActive: () => active },
    );
    return () => {
      active = false;
    };
  }, []);

  const courses = useMemo(
    () => filterVisibleCourses(allCourses, [courseId]),
    [allCourses, courseId],
  );

  const recentCourses = useMemo(() => {
    if (isEditing || allCourses.length === 0) return [];
    const byId = new Map(allCourses.map((c) => [c.id, c]));
    return recentCourseIds
      .map((id) => byId.get(id))
      .filter((c): c is Course => Boolean(c));
  }, [isEditing, allCourses, recentCourseIds]);

  const customCoursesCount = useMemo(
    () => allCourses.filter((c) => !c.is_official && c.created_by === user?.id).length,
    [allCourses, user?.id],
  );

  const handleQuickCreateCourse = async () => {
    if (!user) return;
    setQuickCourseError('');
    const codeClean = quickCourseCode.trim().toUpperCase();
    const nameClean = quickCourseName.trim();

    const validationError = validateNewCourse(
      { code: codeClean, name: nameClean },
      allCourses,
      customCoursesCount,
    );
    if (validationError) {
      setQuickCourseError(validationError);
      return;
    }

    setCreatingQuickCourse(true);
    const { data, error: insertError } = await supabase
      .from('courses')
      .insert({
        code: codeClean,
        name: nameClean,
        category: quickCourseCat,
        description: quickCourseDesc.trim(),
        created_by: user.id,
        is_official: false,
      })
      .select('*')
      .single();
    setCreatingQuickCourse(false);

    if (!insertError && data) {
      const created = data as Course;
      setAllCourses((prev) => [...prev, created]);
      invalidateCache('courses:');
      handleSelectCourse(created.id);
      setShowQuickCourse(false);
      setQuickCourseCode('');
      setQuickCourseName('');
      setQuickCourseDesc('');
    } else if (insertError) {
      setQuickCourseError(
        insertError.code === '23505'
          ? `Mã học phần "${codeClean}" đã tồn tại trong hệ thống.`
          : insertError.message,
      );
    }
  };

  useEffect(() => {
    if (!quizId) return;
    let active = true;
    async function loadExisting() {
      const [qRes, qsRes] = await Promise.all([
        supabase.from('quizzes').select('*').eq('id', quizId).single(),
        supabase.from('questions').select('*').eq('quiz_id', quizId).order('order_index'),
      ]);
      if (!active) return;
      if (qRes.data) {
        const q = qRes.data;
        setTitle(q.title);
        setDescription(q.description);
        setCourseId(q.course_id || '');
        setVisibility(q.visibility);
        setQuizDifficulty(normalizeQuizDifficulty(q.difficulty));
        setIsArchived(Boolean(q.is_archived));
        setTimeLimit(q.time_limit_minutes);
        setShuffleQuestions(q.shuffle_questions);
        setShuffleOptions(q.shuffle_options);
      }
      if (qsRes.data) {
        setQuestions(
          qsRes.data.map((item) => {
            const opts = Array.isArray(item.options) ? [...item.options] : [];
            const isTf = item.question_type === 'true_false';
            const isShort = item.question_type === 'short_answer';
            if (isShort) {
              const shorts = getNormalizedShortAnswers({ short_answers: item.short_answers });
              return {
                tempId: item.id,
                question_type: 'short_answer',
                passage: item.passage || '',
                content: item.content,
                options: [],
                correct_index: 0,
                short_answers: shorts.length > 0 ? shorts : ['0'],
                explanation: item.explanation || '',
                difficulty: item.difficulty,
              };
            }
            const minOpts = isTf ? TRUE_FALSE_MIN_SUB_ITEMS : 4;
            while (opts.length < minOpts) opts.push('');
            return {
              tempId: item.id,
              question_type: isTf ? 'true_false' : 'mcq',
              passage: item.passage || '',
              content: item.content,
              options: isTf ? opts.slice(0, TRUE_FALSE_MAX_SUB_ITEMS) : opts.slice(0, 4),
              correct_index: item.correct_index,
              ...(isTf
                ? {
                    tf_answers: getNormalizedTrueFalseAnswers({
                      tf_answers: item.tf_answers,
                      options: opts.slice(0, TRUE_FALSE_MAX_SUB_ITEMS),
                    }),
                  }
                : {}),
              explanation: item.explanation || '',
              difficulty: item.difficulty,
            };
          }),
        );

        if (user?.id && qRes.data?.author_id === user.id && qsRes.data.length > 0) {
          const qIds = qsRes.data.map((item) => item.id);
          const { data: repData } = await supabase
            .from('question_reports')
            .select('*, reporter:profiles(id, full_name, student_class)')
            .in('question_id', qIds)
            .order('created_at', { ascending: false });
          if (repData && active) {
            setQuizReports(repData as QuestionReport[]);
          }
        }
      }
    }
    loadExisting();
    return () => {
      active = false;
    };
  }, [quizId, user?.id]);

  const handleResolveReport = async (reportId: string) => {
    setResolvingReportId(reportId);
    const { error: uErr } = await supabase
      .from('question_reports')
      .update({ status: 'resolved' })
      .eq('id', reportId);
    setResolvingReportId(null);
    if (!uErr) {
      setQuizReports((prev) =>
        prev.map((r) => (r.id === reportId ? { ...r, status: 'resolved' } : r)),
      );
    }
  };

  const selectedCourse = courses.find((c) => c.id === courseId);
  const selectedCourseName = selectedCourse?.name || 'Học phần đại học';
  const isEnglishCourse = isEnglishContext({
    courseName: selectedCourseName,
    courseCode: selectedCourse?.code,
    courseCategory: selectedCourse?.category,
  });
  const isEducationPsychCourse = isEducationPsychCourseContext({
    courseCode: selectedCourse?.code,
    courseName: selectedCourseName,
    topic: topic.trim() || title.trim(),
  });

  const totalUploadedSize = uploadedFiles.reduce((sum, f) => sum + f.size, 0);
  const binaryFiles = uploadedFiles.filter((f) => f.kind === 'binary' && f.base64);
  const totalBinarySize = binaryFiles.reduce((sum, f) => sum + f.size, 0);
  const exceedsEdgeLimit = !personalKeyPresent && totalBinarySize > EDGE_BINARY_LIMIT_BYTES;

  const combinedTextContent = [
    ...uploadedFiles
      .filter((f) => f.kind === 'text' && f.extractedText)
      .map((f) => `--- Nội dung từ tệp ${f.name} ---\n${f.extractedText}`),
    sourceText.trim(),
  ]
    .filter(Boolean)
    .join('\n\n');

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = '';
    if (selected.length === 0) return;
    setError('');

    const nextItems: UploadedFileItem[] = [];
    let runningCount = uploadedFiles.length;
    let runningBytes = totalUploadedSize;

    try {
      for (const file of selected) {
        if (runningCount >= MAX_FILES) {
          throw new Error(`Tối đa chỉ được tải lên ${MAX_FILES} tệp cho mỗi lần tạo đề.`);
        }
        if (file.size > MAX_FILE_SIZE_BYTES) {
          throw new Error(
            `Tệp "${file.name}" (${formatBytes(file.size)}) vượt quá giới hạn tối đa 8MB/tệp.`,
          );
        }
        if (runningBytes + file.size > MAX_TOTAL_SIZE_BYTES) {
          throw new Error(
            `Tổng dung lượng tệp đính kèm vượt quá giới hạn tối đa 15MB. Hãy xóa bớt tệp cũ trước khi thêm.`,
          );
        }

        const lower = file.name.toLowerCase();
        const id = `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

        if (lower.endsWith('.txt') || lower.endsWith('.md')) {
          const text = await file.text();
          nextItems.push({
            id,
            name: file.name,
            size: file.size,
            mimeType: 'text/plain',
            kind: 'text',
            extractedText: text,
          });
        } else if (lower.endsWith('.docx')) {
          const arrayBuf = await file.arrayBuffer();
          const res = await mammoth.extractRawText({ arrayBuffer: arrayBuf });
          nextItems.push({
            id,
            name: file.name,
            size: file.size,
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            kind: 'text',
            extractedText: res.value,
          });
        } else if (
          file.type === 'application/pdf' ||
          file.type.startsWith('image/') ||
          lower.endsWith('.pdf')
        ) {
          const base64 = await fileToBase64(file);
          nextItems.push({
            id,
            name: file.name,
            size: file.size,
            mimeType: file.type || 'application/pdf',
            kind: 'binary',
            base64,
          });
        } else {
          throw new Error(
            `Tệp "${file.name}" chưa hỗ trợ. Hãy chọn PDF, DOCX, TXT, MD hoặc ảnh chụp đề.`,
          );
        }

        runningCount += 1;
        runningBytes += file.size;
      }

      if (nextItems.length > 0) {
        setUploadedFiles((prev) => [...prev, ...nextItems]);
        setAiStatus(`Đã thêm ${nextItems.length} tệp tài liệu (${runningCount}/${MAX_FILES} tệp).`);
      }
    } catch (err) {
      if (nextItems.length > 0) {
        setUploadedFiles((prev) => [...prev, ...nextItems]);
      }
      setError(err instanceof Error ? err.message : 'Không đọc được tệp.');
    }
  };

  const handleRemoveFile = (id: string) => {
    setUploadedFiles((prev) => prev.filter((f) => f.id !== id));
    setError('');
  };

  const handleGenerateAI = async () => {
    setError('');
    setAiStatus('');
    if (!combinedTextContent.trim() && binaryFiles.length === 0 && !topic.trim()) {
      setError('Hãy nhập chủ đề, dán tài liệu hoặc tải tệp PDF/DOCX lên để AI tạo đề.');
      return;
    }
    if (exceedsEdgeLimit) {
      setError(
        `Tổng dung lượng tệp PDF/Ảnh (${formatBytes(totalBinarySize)}) đang vượt ngưỡng ~6MB của Edge Function dùng chung. Hãy xóa bớt tệp, nhập Gemini API Key cá nhân trong Cài đặt (hỗ trợ tối đa 15MB), hoặc chuyển sang tab Copy Prompt.`,
      );
      return;
    }

    recordRecentCourse(courseId);
    recordHistory({ topic, title, description });
    setGenerating(true);
    try {
      const { questions: generated, source, model } = await generateQuizWithAI({
        courseName: selectedCourseName,
        courseCode: selectedCourse?.code,
        courseCategory: selectedCourse?.category,
        topic: topic.trim() || title.trim(),
        quizFormat: isEnglishCourse ? 'mcq_only' : quizFormat,
        mcqCount: isEnglishCourse ? undefined : mcqPartCount,
        trueFalseCount: isEnglishCourse ? undefined : tfQuestionCount,
        shortAnswerCount: isEnglishCourse ? undefined : shortAnswerPartCount,
        tfSubItemCount: !isEnglishCourse && isEducationPsychCourse ? tfSubItemCount : 4,
        englishParts: isEnglishCourse ? englishParts : undefined,
        textContent: combinedTextContent,
        files: binaryFiles.map((f) => ({
          name: f.name,
          mimeType: f.mimeType,
          base64: f.base64!,
        })),
        questionCount: isEnglishCourse
          ? englishTotalQuestions
          : quizFormat === 'mixed_gdpt_2025'
            ? Math.max(1, mcqPartCount + tfQuestionCount + shortAnswerPartCount)
            : quizFormat === 'true_false_only'
              ? tfQuestionCount
              : quizFormat === 'short_answer_only'
                ? shortAnswerPartCount
                : questionCount,
        difficulty,
      });

      setQuestions((prev) => [...prev, ...generated]);
      if (!title.trim()) {
        setTitle(
          topic.trim()
            ? `Ôn tập ${topic.trim()} (${selectedCourseName})`
            : `Đề ôn tập ${selectedCourseName}`,
        );
      }
      setAiStatus(
        `Đã tạo xong ${generated.length} câu hỏi (${
          source === 'personal-key' ? 'dùng Key cá nhân' : 'dùng AI chung của lớp'
        }${model ? ` • ${model}` : ''}). Hãy kiểm tra nhanh bên dưới trước khi lưu!`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi gọi AI tạo đề.');
    } finally {
      setGenerating(false);
    }
  };

  const activeEnglishPartsCount = useMemo(
    () =>
      ENGLISH_PART_CONFIGS.filter((cfg) => {
        const val = Number(englishParts[cfg.key]);
        return Number.isFinite(val) && val > 0;
      }).length,
    [englishParts],
  );

  const englishTotalQuestions = useMemo(
    () => Math.max(1, getEnglishPartsTotal(englishParts)),
    [englishParts],
  );

  const handleToggleEnglishPart = (key: EnglishPartKey) => {
    const cfg = ENGLISH_PART_CONFIGS.find((c) => c.key === key);
    if (!cfg) return;
    setEnglishParts((prev) => {
      const current = Number(prev[key]);
      const isActive = Number.isFinite(current) && current > 0;
      if (isActive) {
        const remainingCount = ENGLISH_PART_CONFIGS.filter((c) => {
          if (c.key === key) return false;
          const v = Number(prev[c.key]);
          return Number.isFinite(v) && v > 0;
        }).length;
        if (remainingCount === 0) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: cfg.defaultCount };
    });
  };

  const handleChangeEnglishPartCount = (key: EnglishPartKey, rawValue: number) => {
    const cfg = ENGLISH_PART_CONFIGS.find((c) => c.key === key);
    if (!cfg) return;
    const clamped = Number.isFinite(rawValue)
      ? Math.min(cfg.maxCount, Math.max(1, Math.round(rawValue)))
      : 1;
    setEnglishParts((prev) => ({
      ...prev,
      [key]: clamped,
    }));
  };

  const totalRequestedQuestions = isEnglishCourse
    ? englishTotalQuestions
    : quizFormat === 'mixed_gdpt_2025'
      ? Math.max(1, mcqPartCount + tfQuestionCount + shortAnswerPartCount)
      : quizFormat === 'true_false_only'
        ? tfQuestionCount
        : quizFormat === 'short_answer_only'
          ? shortAnswerPartCount
          : questionCount;

  const promptText = buildCopyPastePrompt({
    courseName: selectedCourseName,
    courseCode: selectedCourse?.code,
    courseCategory: selectedCourse?.category,
    topic: topic.trim() || title.trim() || selectedCourseName,
    quizFormat: isEnglishCourse ? 'mcq_only' : quizFormat,
    mcqCount: isEnglishCourse ? undefined : mcqPartCount,
    trueFalseCount: isEnglishCourse ? undefined : tfQuestionCount,
    shortAnswerCount: isEnglishCourse ? undefined : shortAnswerPartCount,
    tfSubItemCount: !isEnglishCourse && isEducationPsychCourse ? tfSubItemCount : 4,
    englishParts: isEnglishCourse ? englishParts : undefined,
    textContent: combinedTextContent,
    attachedFileNames: binaryFiles.map((f) => f.name),
    questionCount: totalRequestedQuestions,
    difficulty,
  });

  const handleCopyPrompt = () => {
    recordRecentCourse(courseId);
    recordHistory({ topic, title, description });
    navigator.clipboard.writeText(promptText);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  const handleImportJson = async (overrideRaw?: string) => {
    const input = (overrideRaw ?? rawJsonInput).trim();
    if (!input) {
      setError('Vui lòng dán nội dung JSON hoặc chọn tệp .json để nhập câu hỏi.');
      return;
    }
    setError('');
    setImportingJson(true);
    try {
      let parsed: DraftQuestion[];
      try {
        parsed = parseQuestionsFromRawJson(input);
      } catch (parseErr) {
        if (getPersonalGeminiKey()) {
          parsed = await repairJsonWithAI(input);
        } else {
          throw parseErr;
        }
      }
      setQuestions((prev) => [...prev, ...parsed]);
      if (!overrideRaw) setRawJsonInput('');
      setAiStatus(`Đã nhập thành công ${parsed.length} câu hỏi từ JSON!`);
    } catch (err) {
      if (overrideRaw) setRawJsonInput(overrideRaw);
      setError(err instanceof Error ? err.message : 'JSON không đúng định dạng.');
    } finally {
      setImportingJson(false);
    }
  };

  const handleJsonFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      await handleImportJson(content);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không đọc được tệp .json.');
    }
  };

  const buildBulkJsonString = (list: DraftQuestion[] = questions): string =>
    JSON.stringify({ questions: list.map(serializeDraftQuestionForJson) }, null, 2);

  const handleToggleBulkJsonEditor = () => {
    setBulkJsonError('');
    if (!showBulkJsonEditor) {
      setBulkJsonText(buildBulkJsonString());
      setShowBulkJsonEditor(true);
    } else {
      setShowBulkJsonEditor(false);
    }
  };

  const handleCopyBulkJson = () => {
    navigator.clipboard.writeText(bulkJsonText);
    setCopiedBulkJson(true);
    setTimeout(() => setCopiedBulkJson(false), 1800);
  };

  const handleApplyBulkJson = () => {
    setBulkJsonError('');
    setError('');
    try {
      const normalized = parseStrictEditableQuestionsJson(bulkJsonText);
      const prevList = questions;
      const usedPrevIds = new Set<string>();
      const preserved = normalized.map((nextQ, idx) => {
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
      setQuestions(preserved);
      setQuestionJsonDrafts({});
      setQuestionJsonErrors({});
      setShowBulkJsonEditor(false);
      setAiStatus(`Đã áp dụng thành công ${preserved.length} câu hỏi từ JSON!`);
    } catch (err) {
      setBulkJsonError(err instanceof Error ? err.message : 'Dữ liệu JSON không hợp lệ.');
    }
  };

  const handleToggleSingleQuestionJson = (q: DraftQuestion) => {
    const isEditingJson = questionJsonDrafts[q.tempId] !== undefined;
    if (isEditingJson) {
      setQuestionJsonDrafts((prev) => {
        const next = { ...prev };
        delete next[q.tempId];
        return next;
      });
      setQuestionJsonErrors((prev) => {
        const next = { ...prev };
        delete next[q.tempId];
        return next;
      });
      return;
    }

    setPreviewIdx((prev) => ({ ...prev, [q.tempId]: false }));
    setQuestionJsonDrafts((prev) => ({
      ...prev,
      [q.tempId]: JSON.stringify(serializeDraftQuestionForJson(q), null, 2),
    }));
    setQuestionJsonErrors((prev) => {
      const next = { ...prev };
      delete next[q.tempId];
      return next;
    });
  };

  const handleCopySingleQuestionJson = (tempId: string) => {
    const raw = questionJsonDrafts[tempId] ?? '';
    navigator.clipboard.writeText(raw);
    setCopiedQuestionJsonId(tempId);
    setTimeout(() => setCopiedQuestionJsonId((curr) => (curr === tempId ? null : curr)), 1800);
  };

  const handleApplySingleQuestionJson = (qIdx: number, tempId: string) => {
    const raw = questionJsonDrafts[tempId] ?? '';
    try {
      const [normalized] = parseStrictEditableQuestionsJson(raw, { singleQuestion: true });
      setQuestions((prev) =>
        prev.map((item, idx) => (idx === qIdx ? { ...normalized, tempId } : item)),
      );
      setQuestionJsonDrafts((prev) => {
        const next = { ...prev };
        delete next[tempId];
        return next;
      });
      setQuestionJsonErrors((prev) => {
        const next = { ...prev };
        delete next[tempId];
        return next;
      });
    } catch (err) {
      setQuestionJsonErrors((prev) => ({
        ...prev,
        [tempId]: err instanceof Error ? err.message : 'JSON câu hỏi không hợp lệ.',
      }));
    }
  };

  const handleExportJson = () => {
    if (questions.length === 0) return;
    const payload = {
      title: title.trim() || `Bộ đề ${selectedCourseName}`,
      description: description.trim(),
      time_limit_minutes: timeLimit,
      questions: questions.map(serializeDraftQuestionForJson),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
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
  };

  const addBlankQuestion = (type: QuestionType = 'mcq') => {
    setQuestions((prev) => [
      ...prev,
      {
        tempId: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        question_type: type,
        passage: '',
        content: '',
        options: type === 'short_answer' ? [] : ['', '', '', ''],
        correct_index: 0,
        ...(type === 'true_false' ? { tf_answers: [true, false, true, false] } : {}),
        ...(type === 'short_answer' ? { short_answers: [''] } : {}),
        explanation: '',
        difficulty: 'medium',
      },
    ]);
  };

  const updateTrueFalseAnswer = (qIdx: number, subIdx: number, val: boolean) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const current = getNormalizedTrueFalseAnswers({
          tf_answers: q.tf_answers,
          options: q.options,
        });
        const next: TrueFalseBooleanTuple = [...current];
        next[subIdx] = val;
        return { ...q, tf_answers: next };
      }),
    );
  };

  const addTrueFalseSubItem = (qIdx: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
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
      }),
    );
  };

  const removeTrueFalseSubItem = (qIdx: number, subIdx: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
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
      }),
    );
  };

  const switchQuestionType = (qIdx: number, nextType: QuestionType) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        if (nextType === 'short_answer') {
          const existingShorts = Array.isArray(q.short_answers) && q.short_answers.length > 0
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
        while (mcqOpts.length < 4) mcqOpts.push('');
        return {
          ...q,
          question_type: 'mcq',
          options: mcqOpts.slice(0, 4),
          correct_index: Math.max(0, Math.min(3, q.correct_index || 0)),
        };
      }),
    );
  };

  const updateShortAnswerItem = (qIdx: number, ansIdx: number, val: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const curr = Array.isArray(q.short_answers) && q.short_answers.length > 0
          ? [...q.short_answers]
          : [''];
        curr[ansIdx] = val;
        return { ...q, short_answers: curr };
      }),
    );
  };

  const addShortAnswerVariant = (qIdx: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const curr = Array.isArray(q.short_answers) && q.short_answers.length > 0
          ? [...q.short_answers]
          : [''];
        if (curr.length >= 6) return q;
        return { ...q, short_answers: [...curr, ''] };
      }),
    );
  };

  const removeShortAnswerVariant = (qIdx: number, ansIdx: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const curr = Array.isArray(q.short_answers) ? q.short_answers : [''];
        if (curr.length <= 1) return q;
        return { ...q, short_answers: curr.filter((_, idx) => idx !== ansIdx) };
      }),
    );
  };

  const updateQuestion = (idx: number, patch: Partial<DraftQuestion>) => {
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));
  };

  const updateOption = (qIdx: number, optIdx: number, val: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOpts = [...q.options];
        nextOpts[optIdx] = val;
        return { ...q, options: nextOpts };
      }),
    );
  };

  const handleSaveQuiz = async () => {
    if (!user) {
      navigate('/login', { state: { from: '/create' } });
      return;
    }
    if (!title.trim()) {
      setError('Vui lòng nhập tiêu đề cho bộ đề.');
      return;
    }
    if (questions.length === 0) {
      setError('Bộ đề cần ít nhất 1 câu hỏi.');
      return;
    }

    setError('');
    setSaving(true);
    const cleanTitle = title.trim().normalize('NFC');
    const cleanDescription = description.trim().normalize('NFC');
    try {
      let savedQuizId = quizId;

      let existingQuestionIdSet = new Set<string>();

      if (isEditing && quizId) {
        const { error: uErr } = await supabase
          .from('quizzes')
          .update({
            course_id: courseId || null,
            title: cleanTitle,
            description: cleanDescription,
            visibility,
            difficulty: quizDifficulty,
            is_archived: isArchived,
            time_limit_minutes: timeLimit,
            shuffle_questions: shuffleQuestions,
            shuffle_options: shuffleOptions,
            updated_at: new Date().toISOString(),
          })
          .eq('id', quizId);
        if (uErr) throw uErr;

        const { data: existingRows, error: exErr } = await supabase
          .from('questions')
          .select('id')
          .eq('quiz_id', quizId);
        if (exErr) throw exErr;
        existingQuestionIdSet = new Set((existingRows ?? []).map((r) => r.id));
      } else {
        const { data: created, error: cErr } = await supabase
          .from('quizzes')
          .insert({
            course_id: courseId || null,
            title: cleanTitle,
            description: cleanDescription,
            author_id: user.id,
            visibility,
            difficulty: quizDifficulty,
            is_archived: isArchived,
            share_code: makeShareCode(),
            time_limit_minutes: timeLimit,
            shuffle_questions: shuffleQuestions,
            shuffle_options: shuffleOptions,
            source_type: activeTab === 'ai' ? 'ai' : activeTab === 'prompt' ? 'prompt' : 'manual',
            is_official: false,
          })
          .select('id')
          .single();

        if (cErr || !created) throw cErr || new Error('Không thể tạo bộ đề.');
        savedQuizId = created.id;
      }

      const rows = questions.map((q, idx) => {
        const isTf = q.question_type === 'true_false';
        const isShort = q.question_type === 'short_answer';
        if (isShort) {
          const cleanShorts = getNormalizedShortAnswers({ short_answers: q.short_answers });
          if (cleanShorts.length === 0) {
            throw new Error(`Câu ${idx + 1} (Trả lời ngắn): vui lòng nhập ít nhất 1 đáp án chuẩn.`);
          }
          return {
            quiz_id: savedQuizId!,
            question_type: 'short_answer',
            passage: (q.passage?.trim() || '').normalize('NFC'),
            content: (q.content.trim() || `Câu hỏi ${idx + 1}`).normalize('NFC'),
            options: [],
            correct_index: 0,
            tf_answers: null,
            short_answers: cleanShorts,
            explanation: q.explanation.trim().normalize('NFC'),
            difficulty: q.difficulty,
            order_index: idx,
          };
        }
        const cleanOpts = q.options.map((o, oi) =>
          (
            o.trim() ||
            (isTf ? `Nhận định ${getTrueFalseSubLabel(oi)})` : `Phương án ${oi + 1}`)
          ).normalize('NFC'),
        );
        return {
          quiz_id: savedQuizId!,
          question_type: isTf ? 'true_false' : 'mcq',
          passage: (q.passage?.trim() || '').normalize('NFC'),
          content: (q.content.trim() || `Câu hỏi ${idx + 1}`).normalize('NFC'),
          options: cleanOpts,
          correct_index: isTf ? 0 : q.correct_index,
          tf_answers: isTf
            ? getNormalizedTrueFalseAnswers({ tf_answers: q.tf_answers, options: cleanOpts })
            : null,
          short_answers: null,
          explanation: q.explanation.trim().normalize('NFC'),
          difficulty: q.difficulty,
          order_index: idx,
        };
      });

      const retainedIds = new Set<string>();
      const rowsToUpdate: Array<Record<string, unknown>> = [];
      const rowsToInsert: Array<Record<string, unknown>> = [];

      rows.forEach((row, idx) => {
        const candidateId = questions[idx]?.tempId;
        if (isEditing && candidateId && existingQuestionIdSet.has(candidateId) && !retainedIds.has(candidateId)) {
          retainedIds.add(candidateId);
          rowsToUpdate.push({ id: candidateId, ...row });
        } else {
          rowsToInsert.push(row);
        }
      });

      if (isEditing && quizId) {
        const idsToDelete = Array.from(existingQuestionIdSet).filter((id) => !retainedIds.has(id));
        if (idsToDelete.length > 0) {
          const { error: delErr } = await supabase
            .from('questions')
            .delete()
            .eq('quiz_id', quizId)
            .in('id', idsToDelete);
          if (delErr) throw delErr;
        }
        if (rowsToUpdate.length > 0) {
          const { error: upErr } = await supabase
            .from('questions')
            .upsert(rowsToUpdate, { onConflict: 'id' });
          if (upErr) throw upErr;
        }
        if (rowsToInsert.length > 0) {
          const { error: insErr } = await supabase.from('questions').insert(rowsToInsert);
          if (insErr) throw insErr;
        }
      } else if (rowsToInsert.length > 0) {
        const { error: qErr } = await supabase.from('questions').insert(rowsToInsert);
        if (qErr) throw qErr;
      }

      if (!isEditing) {
        recordRecentCourse(courseId);
        recordHistory({ title, topic, description });
        justPublishedRef.current = true;
        try {
          localStorage.removeItem(CREATE_DRAFT_KEY);
        } catch {
          // ignore
        }
      }

      invalidateCache('quizzes:');
      invalidateCache('leaderboard:');
      invalidateCache('dashboard:');
      navigate(`/quiz/${savedQuizId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Có lỗi khi lưu bộ đề vào Supabase.');
    } finally {
      setSaving(false);
    }
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
          <Wand2 className="mx-auto mb-3 h-10 w-10 text-indigo-500" />
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
            Đăng nhập để tạo & lưu bộ đề online
          </h1>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            Tạo bộ đề từ PDF/Word/Text và nhận ngay link chia sẻ cho bạn bè cùng lớp làm
            chung.
          </p>
          <Link
            to="/login"
            state={{ from: '/create' }}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-indigo-700"
          >
            Đăng nhập ngay
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
            {isEditing ? 'Chỉnh Sửa Bộ Đề' : 'Soạn Bộ Đề Trắc Nghiệm Mới'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Tạo 1 lần từ tài liệu hoặc prompt → Lưu vĩnh viễn → Cả lớp thi thử & ôn câu sai miễn phí
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
          <KeyRound className={`h-4 w-4 ${personalKeyPresent ? 'text-emerald-500' : 'text-indigo-500'}`} />
          <span>
            {personalKeyPresent
              ? 'Đang dùng Gemini Key cá nhân'
              : 'Đang dùng AI chung (hoặc nhập key riêng ở Cài đặt)'}
          </span>
        </div>
      </div>

      {/* Author Reports Inbox (when editing) */}
      {isEditing && quizReports.length > 0 && (() => {
        const openCount = quizReports.filter((r) => r.status === 'open').length;
        const visibleReports = showResolvedReports
          ? quizReports
          : quizReports.filter((r) => r.status === 'open');
        const questionMetaById = new Map(
          questions.map((q, idx) => [q.tempId, { num: idx + 1, content: q.content }]),
        );

        return (
          <div className="space-y-3 rounded-2xl border border-amber-300/80 bg-amber-50/70 p-5 dark:border-amber-800/70 dark:bg-amber-950/25">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                <h2 className="text-sm font-extrabold text-amber-950 dark:text-amber-100">
                  Báo lỗi câu hỏi từ người học ({openCount} chưa xử lý / {quizReports.length} tổng)
                </h2>
              </div>
              {quizReports.length > openCount && (
                <button
                  type="button"
                  onClick={() => setShowResolvedReports((v) => !v)}
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200"
                >
                  {showResolvedReports ? 'Chỉ xem chưa xử lý' : `Xem cả đã sửa (${quizReports.length - openCount})`}
                </button>
              )}
            </div>

            {visibleReports.length === 0 ? (
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                Tất cả báo lỗi của bộ đề này đã được đánh dấu đã sửa!
              </p>
            ) : (
              <div className="space-y-2.5">
                {visibleReports.map((rep) => {
                  const qMeta = questionMetaById.get(rep.question_id);
                  const isOpen = rep.status === 'open';
                  return (
                    <div
                      key={rep.id}
                      className={`flex flex-col justify-between gap-3 rounded-xl border bg-white p-3.5 sm:flex-row sm:items-start dark:bg-slate-900 ${
                        isOpen
                          ? 'border-amber-200 dark:border-amber-800/60'
                          : 'border-slate-200 opacity-80 dark:border-slate-800'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded bg-indigo-50 px-2 py-0.5 font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                            {qMeta ? `Câu ${qMeta.num}` : 'Câu hỏi'}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                              isOpen
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            }`}
                          >
                            {isOpen ? 'Chờ xử lý' : 'Đã sửa'}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            Người báo: <strong>{rep.reporter?.full_name || 'Thành viên'}</strong>
                            {rep.reporter?.student_class ? ` (${rep.reporter.student_class})` : ''} •{' '}
                            {new Date(rep.created_at).toLocaleString('vi-VN')}
                          </span>
                        </div>
                        {qMeta?.content && (
                          <div className="line-clamp-2 text-xs text-slate-600 dark:text-slate-300">
                            <MathChemRenderer content={qMeta.content} />
                          </div>
                        )}
                        <p className="rounded-lg bg-amber-50/80 px-2.5 py-1.5 text-xs font-medium text-amber-950 dark:bg-amber-950/40 dark:text-amber-200">
                          Lý do: {rep.reason}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {qMeta && (
                          <button
                            type="button"
                            onClick={() => {
                              document
                                .getElementById(`draft-q-${rep.question_id}`)
                                ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            }}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            Tới câu {qMeta.num}
                          </button>
                        )}
                        {isOpen && (
                          <button
                            type="button"
                            disabled={resolvingReportId === rep.id}
                            onClick={() => handleResolveReport(rep.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" />
                            {resolvingReportId === rep.id ? 'Đang lưu...' : 'Đánh dấu đã sửa'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* Quiz Metadata Card */}
      <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-900">
        {!isEditing && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 sm:col-span-12 dark:border-slate-800">
            <span className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              Thông tin & cấu hình bộ đề
            </span>
            <button
              type="button"
              onClick={handleResetDraft}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-rose-900/60 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Xóa nháp / Đặt lại text
            </button>
          </div>
        )}

        <div className="min-w-0 sm:col-span-6">
          <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
            Tên bộ đề *
          </label>
          <input
            type="text"
            list={!isEditing ? 'hnue-title-history' : undefined}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: Ôn tập Chương 3 - Cân bằng axit bazơ (Hóa phân tích)"
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
          />
          {renderHistoryChips(history.titles, setTitle)}
        </div>

        <div className="min-w-0 sm:col-span-4">
          <div className="mb-1 flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Học phần
            </label>
            <button
              type="button"
              onClick={() => {
                setQuickCourseError('');
                setShowQuickCourse((v) => !v);
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
            >
              <Plus className="h-3 w-3" /> Thêm môn khác
            </button>
          </div>
          <select
            value={courseId}
            onChange={(e) => handleSelectCourse(e.target.value)}
            className="w-full min-w-0 max-w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
          >
            {groupCoursesByCategory(courses).map((group) => (
              <optgroup key={group.category} label={group.category}>
                {group.items.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>

        <div className="min-w-0 sm:col-span-2">
          <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
            Thời gian (phút)
          </label>
          <input
            type="number"
            min={1}
            max={180}
            value={timeLimit}
            onChange={(e) => setTimeLimit(Number(e.target.value) || 20)}
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
          />
        </div>

        {!isEditing && recentCourses.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 sm:col-span-12">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <History className="h-3.5 w-3.5" /> Học phần gần đây:
            </span>
            {recentCourses.map((c) => {
              const active = c.id === courseId;
              const color = getCourseColor(c.code, c.category);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleSelectCourse(c.id)}
                  title={`${c.code} — ${c.name}`}
                  className={`inline-flex max-w-[220px] items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    active ? color.pillActive : `${color.badge} hover:opacity-85`
                  }`}
                >
                  <span className="shrink-0 font-bold">{c.code}</span>
                  <span className="truncate opacity-90">{c.name}</span>
                </button>
              );
            })}
          </div>
        )}

        {showQuickCourse && (
          <div className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4 sm:col-span-12 dark:border-indigo-900/60 dark:bg-indigo-950/25">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-indigo-800 dark:text-indigo-200">
                Thêm nhanh học phần (Tự chọn / Ngành & Trường khác)
              </span>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 font-bold ${
                    customCoursesCount >= 5
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                      : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                  }`}
                >
                  Đã tạo {customCoursesCount}/5 môn tự thêm
                </span>
                <button
                  type="button"
                  onClick={() => setShowQuickCourse(false)}
                  className="rounded-lg p-1 text-slate-500 hover:bg-white/70 dark:hover:bg-slate-800"
                  title="Đóng"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-12">
              <input
                type="text"
                maxLength={15}
                value={quickCourseCode}
                onChange={(e) => setQuickCourseCode(e.target.value)}
                placeholder="Mã môn * (VD: BIO101)"
                className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 uppercase outline-none focus:border-indigo-500 sm:col-span-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
              />
              <input
                type="text"
                maxLength={80}
                value={quickCourseName}
                onChange={(e) => setQuickCourseName(e.target.value)}
                placeholder="Tên học phần * (VD: Sinh học phân tử)"
                className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 sm:col-span-4 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
              />
              <select
                value={quickCourseCat}
                onChange={(e) => setQuickCourseCat(e.target.value)}
                className="w-full min-w-0 max-w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 sm:col-span-3 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
              >
                {COURSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <div className="flex min-w-0 gap-2 sm:col-span-3">
                <input
                  type="text"
                  value={quickCourseDesc}
                  onChange={(e) => setQuickCourseDesc(e.target.value)}
                  placeholder="Mô tả ngắn (tuỳ chọn)"
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={handleQuickCreateCourse}
                  disabled={creatingQuickCourse || customCoursesCount >= 5}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {creatingQuickCourse ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Lưu'}
                </button>
              </div>
            </div>

            {quickCourseError && (
              <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                {quickCourseError}
              </p>
            )}
          </div>
        )}

        <div className="min-w-0 sm:col-span-6">
          <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
            Mô tả ngắn (hỗ trợ LaTeX / \ce&#123;&#125;)
          </label>
          <input
            type="text"
            list={!isEditing ? 'hnue-description-history' : undefined}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="VD: Bám sát đề cương giữa kỳ K73..."
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
          />
          {renderHistoryChips(history.descriptions, setDescription)}
        </div>

        <div className="min-w-0 sm:col-span-3">
          <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
            Quyền chia sẻ
          </label>
          <select
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as Visibility)}
            className="w-full min-w-0 max-w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
          >
            <option value="public">Công khai (Cả lớp thấy)</option>
            <option value="unlisted">Chỉ ai có link / mã đề</option>
            <option value="private">Riêng tư (Chỉ mình tôi)</option>
          </select>
        </div>

        <div className="flex flex-col justify-end gap-1.5 sm:col-span-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={shuffleQuestions}
              onChange={(e) => setShuffleQuestions(e.target.checked)}
              className="rounded text-indigo-600"
            />
            Trộn thứ tự câu hỏi khi thi
          </label>
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={shuffleOptions}
              onChange={(e) => setShuffleOptions(e.target.checked)}
              className="rounded text-indigo-600"
            />
            Đảo đáp án A/B/C/D khi thi
          </label>
        </div>

        <div className="min-w-0 border-t border-slate-100 pt-3 sm:col-span-12 dark:border-slate-800">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Mức độ bộ đề:
              </span>
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                (Tự gợi ý theo ma trận AI/Prompt hoặc chọn thủ công)
              </span>
            </div>
            <div className="grid w-full grid-cols-3 gap-2 sm:w-auto sm:min-w-[300px]">
              {QUIZ_DIFFICULTY_OPTIONS.map((opt) => {
                const active = quizDifficulty === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setQuizDifficulty(opt.value)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                      active
                        ? opt.activeCls
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-3 flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            <div className="space-y-0.5">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Trạng thái form đề:
              </span>
              <span className="block text-[11px] text-slate-400 dark:text-slate-500">
                Đề lưu trữ sẽ ẩn khỏi danh sách mặc định để tránh nhầm với form mới nhất (vẫn giữ nguyên lịch sử &amp; cho phép làm bài).
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsArchived((v) => !v)}
              className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                isArchived
                  ? 'border-amber-500 bg-amber-50 text-amber-800 shadow-xs dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Archive className="h-3.5 w-3.5" />
              {isArchived ? 'Đang gắn mác: Đề form cũ / Lưu trữ' : 'Đề form cũ / Lưu trữ (Tắt)'}
            </button>
          </div>
        </div>
      </div>

      {!isEditing && (
        <>
          <datalist id="hnue-title-history">
            {history.titles.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
          <datalist id="hnue-description-history">
            {history.descriptions.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
          <datalist id="hnue-topic-history">
            {history.topics.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </>
      )}

      {/* Mode Tabs */}
      {!isEditing && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-5 flex flex-wrap gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('ai')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                activeTab === 'ai'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <Sparkles className="h-4 w-4" /> 1. Up tài liệu & AI tạo đề
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('prompt')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                activeTab === 'prompt'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <ClipboardCopy className="h-4 w-4" /> 2. Copy Prompt (Free vô hạn)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('manual')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                activeTab === 'manual'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <FileText className="h-4 w-4" /> 3. Tự soạn thủ công
            </button>
          </div>

          {(activeTab === 'ai' || activeTab === 'prompt') && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="min-w-0 sm:col-span-2">
                  <input
                    type="text"
                    list="hnue-topic-history"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder={
                      isEnglishCourse
                        ? 'Chủ đề / Unit (VD: Unit 4 - Travel, Cambridge B1 PET)'
                        : 'Chủ đề trọng tâm (VD: Cân bằng phức chất)'
                    }
                    className="w-full min-w-0 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                  />
                  {renderHistoryChips(history.topics, setTopic)}
                </div>
                {isEnglishCourse ? (
                  <div className="inline-flex min-w-0 items-center justify-center self-start rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-sm font-bold text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200">
                    Tổng: {englishTotalQuestions} câu
                  </div>
                ) : quizFormat === 'mcq_only' ? (
                  <select
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Number(e.target.value))}
                    className="w-full min-w-0 max-w-full self-start rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                  >
                    {[5, 10, 15, 20, 30, 40, 50, 60, 64].map((n) => (
                      <option key={n} value={n}>
                        {n} câu 4 lựa chọn
                      </option>
                    ))}
                  </select>
                ) : quizFormat === 'true_false_only' ? (
                  <select
                    value={tfQuestionCount}
                    onChange={(e) => setTfQuestionCount(Number(e.target.value))}
                    className="w-full min-w-0 max-w-full self-start rounded-xl border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-sm font-semibold text-emerald-900 outline-none focus:border-emerald-500 focus:bg-white dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200 dark:focus:bg-slate-950"
                  >
                    {[2, 4, 6, 8, 10, 12, 16, 20].map((n) => (
                      <option key={n} value={n}>
                        {isEducationPsychCourse
                          ? `${n} câu Đúng/Sai (${
                              tfSubItemCount === 'auto_4_10' ? '4–10' : tfSubItemCount
                            } ý/câu)`
                          : `${n} câu Đúng/Sai (${n * 4} ý)`}
                      </option>
                    ))}
                  </select>
                ) : quizFormat === 'short_answer_only' ? (
                  <select
                    value={shortAnswerPartCount}
                    onChange={(e) => setShortAnswerPartCount(Number(e.target.value))}
                    className="w-full min-w-0 max-w-full self-start rounded-xl border border-sky-300 bg-sky-50/70 px-3 py-2 text-sm font-semibold text-sky-900 outline-none focus:border-sky-500 focus:bg-white dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200 dark:focus:bg-slate-950"
                  >
                    {[2, 4, 6, 8, 10, 12, 16, 20].map((n) => (
                      <option key={n} value={n}>
                        {n} câu Trả lời ngắn
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="inline-flex min-w-0 items-center justify-center self-start rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-extrabold text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200">
                    {mcqPartCount > 0 ? `${mcqPartCount} MCQ` : ''}
                    {mcqPartCount > 0 && tfQuestionCount > 0 ? ' + ' : ''}
                    {tfQuestionCount > 0 ? `${tfQuestionCount} Đ/S` : ''}
                    {(mcqPartCount > 0 || tfQuestionCount > 0) && shortAnswerPartCount > 0 ? ' + ' : ''}
                    {shortAnswerPartCount > 0 ? `${shortAnswerPartCount} TLN` : ''}
                  </div>
                )}
                <select
                  value={difficulty}
                  onChange={(e) => {
                    const nextDiff = e.target.value as 'mixed' | Difficulty;
                    setDifficulty(nextDiff);
                    setQuizDifficulty(inferQuizDifficultyFromPromptMatrix(nextDiff));
                  }}
                  className="w-full min-w-0 max-w-full self-start rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                >
                  {DIFFICULTY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.selectLabel}
                    </option>
                  ))}
                </select>
              </div>

              {!isEnglishCourse && (
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                      {isEducationPsychCourse
                        ? 'Cấu trúc đề Tâm lí học giáo dục (mỗi ý Đ/S = 1 trọng số)'
                        : 'Cấu trúc dạng câu hỏi (chuẩn GDPT 2025 • trọng số 4 : 1)'}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {isEducationPsychCourse
                        ? 'Câu Đúng/Sai 4–10 ý (mỗi ý đúng = 1 điểm trọng số)'
                        : '1 câu Đúng/Sai = 4× trọng số 1 câu 4 lựa chọn'}
                    </span>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {(
                      [
                        {
                          value: 'mcq_only',
                          label: 'Chỉ 4 phương án (Phần I)',
                          sub: 'Trắc nghiệm A, B, C, D truyền thống',
                        },
                        {
                          value: 'true_false_only',
                          label: isEducationPsychCourse
                            ? 'Chỉ Đúng/Sai (4–10 ý)'
                            : 'Chỉ Đúng/Sai 4 ý (Phần II)',
                          sub: isEducationPsychCourse
                            ? 'Chấm tuyến tính đều theo từng ý'
                            : 'Chấm bậc thang 0.4 / 1.0 / 2.0 / 4.0',
                        },
                        {
                          value: 'short_answer_only',
                          label: 'Chỉ Trả lời ngắn (Phần III)',
                          sub: 'Đáp số nguyên / thập phân THPT (1×)',
                        },
                        {
                          value: 'mixed_gdpt_2025',
                          label: 'Kết hợp GDPT 2025',
                          sub: 'Tùy chọn Phần I + Phần II + Phần III',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = quizFormat === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setQuizFormat(opt.value)}
                          className={`rounded-xl border px-3 py-2 text-left transition ${
                            active
                              ? 'border-indigo-500 bg-white ring-2 ring-indigo-500/20 dark:border-indigo-500 dark:bg-slate-900'
                              : 'border-slate-200 bg-white/60 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/50 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="text-xs font-bold text-slate-900 dark:text-white">
                            {opt.label}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {opt.sub}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {isEducationPsychCourse && quizFormat !== 'mcq_only' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3 py-2 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                      <span className="text-[11px] font-bold text-emerald-900 dark:text-emerald-200">
                        Số ý mỗi câu Đúng/Sai (PSYC101 • 4–10 ý):
                      </span>
                      <select
                        value={String(tfSubItemCount)}
                        onChange={(e) => {
                          const rawVal = e.target.value;
                          setTfSubItemCount(
                            rawVal === 'auto_4_10'
                              ? 'auto_4_10'
                              : (Number(rawVal) as TrueFalseSubItemOption),
                          );
                        }}
                        className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-bold text-emerald-900 outline-none focus:border-emerald-500 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-200"
                      >
                        <option value="auto_4_10">Linh hoạt 4–10 ý/câu (AI tự chọn)</option>
                        {[4, 5, 6, 7, 8, 9, 10].map((cnt) => (
                          <option key={cnt} value={cnt}>
                            Cố định {cnt} ý/câu (a–{getTrueFalseSubLabel(cnt - 1)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {quizFormat === 'mixed_gdpt_2025' && (
                    <div className="space-y-2.5 rounded-xl border border-indigo-200/80 bg-white p-3 dark:border-indigo-900/50 dark:bg-slate-900">
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                            Phần I — 4 phương án (0–80 câu • 1×)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={80}
                            value={mcqPartCount}
                            onChange={(e) => {
                              const raw = Math.round(Number(e.target.value) || 0);
                              const clamped = Math.max(0, Math.min(80, raw));
                              if (clamped === 0 && tfQuestionCount === 0 && shortAnswerPartCount === 0) {
                                setMcqPartCount(1);
                                return;
                              }
                              setMcqPartCount(clamped);
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {[12, 20, 24, 50, 64].map((presetMcq) => (
                              <button
                                key={presetMcq}
                                type="button"
                                onClick={() => setMcqPartCount(presetMcq)}
                                className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold transition ${
                                  mcqPartCount === presetMcq
                                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300'
                                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {presetMcq} câu
                              </button>
                            ))}
                          </div>
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                            {isEducationPsychCourse
                              ? `Phần II — Đúng/Sai ${
                                  tfSubItemCount === 'auto_4_10' ? '4–10' : tfSubItemCount
                                } ý (0–20)`
                              : 'Phần II — Đúng/Sai 4 ý (0–20 câu • 4×)'}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={20}
                            value={tfQuestionCount}
                            onChange={(e) => {
                              const raw = Math.round(Number(e.target.value) || 0);
                              const clamped = Math.max(0, Math.min(20, raw));
                              if (clamped === 0 && mcqPartCount === 0 && shortAnswerPartCount === 0) {
                                setTfQuestionCount(1);
                                return;
                              }
                              setTfQuestionCount(clamped);
                            }}
                            className="w-full rounded-lg border border-emerald-300 bg-emerald-50/40 px-3 py-1.5 text-sm font-bold text-emerald-900 outline-none focus:border-emerald-500 focus:bg-white dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-sky-800 dark:text-sky-300">
                            Phần III — Trả lời ngắn (0–20 câu • 1×)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={20}
                            value={shortAnswerPartCount}
                            onChange={(e) => {
                              const raw = Math.round(Number(e.target.value) || 0);
                              const clamped = Math.max(0, Math.min(20, raw));
                              if (clamped === 0 && mcqPartCount === 0 && tfQuestionCount === 0) {
                                setShortAnswerPartCount(1);
                                return;
                              }
                              setShortAnswerPartCount(clamped);
                            }}
                            className="w-full rounded-lg border border-sky-300 bg-sky-50/40 px-3 py-1.5 text-sm font-bold text-sky-900 outline-none focus:border-sky-500 focus:bg-white dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-200"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            Gợi ý nhanh:
                          </span>
                          {isEducationPsychCourse && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setQuizFormat('mixed_gdpt_2025');
                                  setMcqPartCount(64);
                                  setTfQuestionCount(4);
                                  setShortAnswerPartCount(0);
                                  setTfSubItemCount(4);
                                }}
                                className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                                  mcqPartCount === 64 &&
                                  tfQuestionCount === 4 &&
                                  shortAnswerPartCount === 0 &&
                                  tfSubItemCount === 4
                                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:border-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : 'border-emerald-200 bg-emerald-50/60 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300'
                                }`}
                              >
                                TLGD 68 câu (64 ABCD + 4 Đ/S 4 ý • 0,125đ/ý)
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setQuizFormat('mixed_gdpt_2025');
                                  setMcqPartCount(20);
                                  setTfQuestionCount(4);
                                  setShortAnswerPartCount(0);
                                  setTfSubItemCount('auto_4_10');
                                }}
                                className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                                  mcqPartCount === 20 &&
                                  tfQuestionCount === 4 &&
                                  shortAnswerPartCount === 0 &&
                                  tfSubItemCount === 'auto_4_10'
                                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:border-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : 'border-emerald-200 bg-emerald-50/60 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300'
                                }`}
                              >
                                Chuẩn TLGD HNUE (20 MCQ + 4 Đ/S, mỗi câu 4–10 ý)
                              </button>
                            </>
                          )}
                          {[
                            { mcq: 12, tf: 4, short: 6, label: 'Chuẩn THPT 2025 (12 ABCD + 4 Đ/S + 6 TLN)' },
                            { mcq: 24, tf: 4, short: 0, label: '24 MCQ + 4 Đ/S (0.25đ / 1.0đ)' },
                            { mcq: 16, tf: 6, short: 0, label: '16 MCQ + 6 Đ/S' },
                            { mcq: 12, tf: 2, short: 4, label: '12 MCQ + 2 Đ/S + 4 TLN' },
                          ].map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => {
                                setMcqPartCount(preset.mcq);
                                setTfQuestionCount(preset.tf);
                                setShortAnswerPartCount(preset.short);
                              }}
                              className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                                mcqPartCount === preset.mcq &&
                                tfQuestionCount === preset.tf &&
                                shortAnswerPartCount === preset.short
                                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300'
                                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                        <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                          Tổng: {mcqPartCount + tfQuestionCount + shortAnswerPartCount} câu •{' '}
                          {isEducationPsychCourse && tfQuestionCount > 0 && tfSubItemCount === 'auto_4_10'
                            ? `${mcqPartCount + shortAnswerPartCount + tfQuestionCount * 4}–${mcqPartCount + shortAnswerPartCount + tfQuestionCount * 10} trọng số`
                            : `${
                                mcqPartCount +
                                shortAnswerPartCount +
                                tfQuestionCount *
                                  (isEducationPsychCourse && typeof tfSubItemCount === 'number'
                                    ? tfSubItemCount
                                    : 4)
                              } trọng số`}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {isEnglishCourse && (
                <div className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/70 p-4 dark:border-sky-900/60 dark:bg-sky-950/25">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-sky-800 dark:text-sky-200">
                      <Sparkles className="h-3.5 w-3.5" />
                      Chế độ soạn đề Tiếng Anh chuẩn Cambridge B1 Preliminary (PET)
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                        Tổng: {englishTotalQuestions} câu
                      </span>
                      <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-700 dark:bg-sky-900/60 dark:text-sky-300">
                        CEFR A2–B1 • Giải thích Tiếng Việt
                      </span>
                    </div>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {ENGLISH_PART_CONFIGS.map((cfg) => {
                      const rawCount = Number(englishParts[cfg.key]);
                      const isEnabled = Number.isFinite(rawCount) && rawCount > 0;
                      const isLastActive = isEnabled && activeEnglishPartsCount <= 1;

                      return (
                        <div
                          key={cfg.key}
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            if (!isLastActive) handleToggleEnglishPart(cfg.key);
                          }}
                          onKeyDown={(e) => {
                            if ((e.key === 'Enter' || e.key === ' ') && !isLastActive) {
                              e.preventDefault();
                              handleToggleEnglishPart(cfg.key);
                            }
                          }}
                          title={isLastActive ? 'Cần chọn ít nhất 1 dạng bài' : undefined}
                          className={`flex cursor-pointer flex-col justify-between gap-2 rounded-xl border p-3 transition ${
                            isEnabled
                              ? 'border-sky-400 bg-white shadow-xs dark:border-sky-600 dark:bg-slate-900'
                              : 'border-slate-200/90 bg-white/50 opacity-75 hover:opacity-100 dark:border-slate-800 dark:bg-slate-950/50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border text-[11px] transition ${
                                  isEnabled
                                    ? 'border-sky-600 bg-sky-600 text-white'
                                    : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'
                                }`}
                              >
                                {isEnabled && <Check className="h-3 w-3 stroke-[3]" />}
                              </span>
                              <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                                {cfg.shortTitle}
                              </span>
                            </div>

                            {isEnabled && (
                              <div
                                className="flex items-center gap-1"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="number"
                                  min={1}
                                  max={cfg.maxCount}
                                  value={rawCount}
                                  onChange={(e) =>
                                    handleChangeEnglishPartCount(cfg.key, Number(e.target.value))
                                  }
                                  aria-label={`Số câu ${cfg.shortTitle}`}
                                  className="w-14 rounded-lg border border-sky-300 bg-sky-50 px-2 py-1 text-center text-xs font-bold text-slate-900 outline-none focus:border-sky-500 focus:bg-white dark:border-sky-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                                />
                                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                  câu
                                </span>
                              </div>
                            )}
                          </div>

                          <p className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                            {cfg.hint}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  <p className="text-[11px] font-medium text-sky-800/85 dark:text-sky-300/85">
                    Tick chọn một hoặc nhiều Part và điều chỉnh số câu từng phần (luôn giữ tối thiểu 1 mục).
                  </p>
                </div>
              )}

              <div className="grid gap-4 lg:grid-cols-2">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                      Tải lên tài liệu (PDF slide, DOCX, TXT, hoặc ảnh đề thi)
                    </label>
                    <span className="text-[11px] font-semibold text-slate-400">
                      {uploadedFiles.length}/{MAX_FILES} tệp • {formatBytes(totalUploadedSize)}/15 MB
                    </span>
                  </div>
                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-5 text-center transition hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950">
                    <FileUp className="mb-2 h-7 w-7 text-indigo-500" />
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Bấm chọn nhiều tệp PDF / DOCX / TXT / Ảnh cùng lúc
                    </span>
                    <span className="mt-1 text-[11px] text-slate-400">
                      Tối đa {MAX_FILES} tệp • 8MB/tệp • Tổng 15MB (AI chung khuyến nghị ≤ 6MB)
                    </span>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.docx,.txt,.md,image/*"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>

                  {uploadedFiles.length > 0 && (
                    <div className="space-y-1.5">
                      {uploadedFiles.map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                            <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                              {f.name}
                            </span>
                            <span className="shrink-0 text-[11px] text-slate-400">
                              ({formatBytes(f.size)})
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveFile(f.id)}
                            title="Xóa tệp này"
                            className="ml-2 rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {exceedsEdgeLimit && (
                    <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        Tổng tệp PDF/Ảnh đang là <strong>{formatBytes(totalBinarySize)}</strong> (vượt
                        ngưỡng ~6MB của Edge Function chung). Hãy xóa bớt tệp, nhập Key cá nhân trong
                        Cài đặt (hỗ trợ tới 15MB) hoặc dùng tab Copy Prompt.
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Hoặc dán nội dung giáo trình / đề cương vào đây
                  </label>
                  <textarea
                    rows={5}
                    value={sourceText}
                    onChange={(e) => setSourceText(e.target.value)}
                    placeholder="Dán đoạn lý thuyết, phương trình phản ứng hoặc nội dung bài giảng..."
                    className="w-full rounded-2xl border border-slate-300 bg-slate-50 p-3 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              {totalRequestedQuestions >= 50 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/70 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      Đề dài <strong>{totalRequestedQuestions} câu</strong> có thể mất nhiều thời gian xử lý hoặc bị cắt JSON khi tạo trực tiếp. Nếu tạo bị gián đoạn, khuyến khích dùng tab{' '}
                      <strong>Copy Prompt</strong> (dán vào Gemini / ChatGPT web) để nhận trọn vẹn bộ đề ổn định nhất.
                    </span>
                  </div>
                  {activeTab === 'ai' && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('prompt')}
                      className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-amber-700"
                    >
                      Chuyển sang Copy Prompt
                    </button>
                  )}
                </div>
              )}

              {activeTab === 'ai' ? (
                <div className="space-y-3">
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={generating}
                      onClick={handleGenerateAI}
                      className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-md transition hover:opacity-95 disabled:opacity-70"
                    >
                      {generating ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Wand2 className="h-4 w-4" />
                      )}
                      {generating
                        ? `Đang phân tích tài liệu & soạn đề... (${elapsedSeconds}s)`
                        : 'Tạo câu hỏi bằng Gemini AI'}
                    </button>
                  </div>

                  {generating && (
                    <div className="flex items-start gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200">
                      <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-indigo-600 dark:text-indigo-400" />
                      <div className="space-y-1">
                        <div className="font-bold">
                          AI đang xử lý tài liệu ({elapsedSeconds}s)...
                        </div>
                        <p className="text-indigo-700/90 dark:text-indigo-300/90">
                          Tài liệu PDF hoặc nhiều trang có thể mất 20–60 giây để đọc công thức hóa học
                          và biên soạn câu hỏi chuẩn danh pháp IUPAC. Vui lòng không đóng tab này.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                  {binaryFiles.length > 0 && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-300/70 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        Bạn đang đính kèm <strong>{binaryFiles.length} tệp PDF/Ảnh</strong> (
                        {binaryFiles.map((f) => f.name).join(', ')}). Khi dán Prompt sang Gemini /
                        ChatGPT web, nhớ <strong>kéo thả các tệp này</strong> vào khung chat để AI đọc
                        đúng tài liệu nhé!
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      Bước 1: Copy Prompt này ném vào Gemini / ChatGPT web miễn phí
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyPrompt}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      {copiedPrompt ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                      {copiedPrompt ? 'Đã copy Prompt' : 'Copy Prompt'}
                    </button>
                  </div>
                  <pre className="max-h-32 overflow-auto rounded-xl bg-white p-3 text-[11px] text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                    {promptText}
                  </pre>

                  <div className="space-y-2 pt-2">
                    <span className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                      Bước 2: Dán đoạn JSON kết quả AI trả về hoặc chọn tệp .json từ máy
                    </span>
                    <textarea
                      rows={4}
                      value={rawJsonInput}
                      onChange={(e) => setRawJsonInput(e.target.value)}
                      placeholder='[{"content": "...", "options": ["...", "...", "...", "..."], "correct_index": 0, "explanation": "..."}]'
                      className="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={importingJson}
                        onClick={() => handleImportJson()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        {importingJson && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {importingJson ? 'Đang xử lý JSON...' : 'Nhập danh sách câu hỏi từ JSON'}
                      </button>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                        <FileJson className="h-3.5 w-3.5 text-indigo-500" />
                        Chọn file .json
                        <input
                          type="file"
                          accept=".json,application/json"
                          onChange={handleJsonFileUpload}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'manual' && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Bấm <strong>"+ Thêm câu hỏi"</strong> bên dưới để tự soạn câu hỏi kèm công thức Hóa học{' '}
              <code>$\ce&#123;...&#125;$</code> và xem trước trực tiếp.
            </p>
          )}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-2xl bg-rose-50 p-4 text-sm text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {aiStatus && (
        <div className="flex items-start gap-2 rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{aiStatus}</span>
        </div>
      )}

      {/* Question Review & Editor List */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
            Danh sách câu hỏi ({questions.length} câu)
          </h2>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleToggleBulkJsonEditor}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                showBulkJsonEditor
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <span className="font-mono font-extrabold">{'{ }'}</span> Sửa JSON toàn bộ
            </button>
            <button
              type="button"
              disabled={questions.length === 0}
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-4 w-4" /> Tải đề .json
            </button>
            <button
              type="button"
              onClick={() => addBlankQuestion('mcq')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" /> Thêm câu 4 lựa chọn
            </button>
            <button
              type="button"
              onClick={() => addBlankQuestion('true_false')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950"
            >
              <Plus className="h-4 w-4" /> Thêm câu Đúng/Sai
            </button>
            <button
              type="button"
              onClick={() => addBlankQuestion('short_answer')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-700 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 dark:hover:bg-sky-950"
            >
              <Plus className="h-4 w-4" /> Thêm câu Trả lời ngắn
            </button>
            <button
              type="button"
              disabled={saving || questions.length === 0}
              onClick={handleSaveQuiz}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-md hover:bg-indigo-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Đang lưu bộ đề...' : isEditing ? 'Cập nhật bộ đề' : 'Xuất bản bộ đề'}
            </button>
          </div>
        </div>

        {showBulkJsonEditor && (
          <div className="min-w-0 space-y-3 rounded-2xl border border-indigo-200 bg-white p-4 shadow-xs sm:p-5 dark:border-indigo-900/60 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Chỉnh sửa JSON toàn bộ bộ đề ({questions.length} câu hiện tại)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Hỗ trợ <code className="font-mono">mcq</code> (4 lựa chọn),{' '}
                  <code className="font-mono">true_false</code> (2–10 ý kèm{' '}
                  <code className="font-mono">tf_answers</code>) và{' '}
                  <code className="font-mono">short_answer</code> (kèm{' '}
                  <code className="font-mono">short_answers</code>). Dữ liệu cũ sẽ được giữ nguyên nếu JSON bị lỗi.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyBulkJson}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {copiedBulkJson ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <ClipboardCopy className="h-3.5 w-3.5" />
                  )}
                  {copiedBulkJson ? 'Đã copy JSON' : 'Copy JSON'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBulkJsonText(buildBulkJsonString());
                    setBulkJsonError('');
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Nạp lại từ form
                </button>
              </div>
            </div>

            <textarea
              rows={14}
              value={bulkJsonText}
              onChange={(e) => {
                setBulkJsonText(e.target.value);
                if (bulkJsonError) setBulkJsonError('');
              }}
              spellCheck={false}
              placeholder='{"questions": [{"question_type": "mcq", "passage": "", "content": "...", "options": ["A", "B", "C", "D"], "correct_index": 0, "explanation": "...", "difficulty": "medium"}]}'
              className="w-full min-w-0 rounded-xl border border-slate-300 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
            />

            {bulkJsonError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 break-words">{bulkJsonError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setBulkJsonError('');
                  setShowBulkJsonEditor(false);
                }}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleApplyBulkJson}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Áp dụng vào danh sách câu
              </button>
            </div>
          </div>
        )}

        {questions.map((q, qIdx) => {
          const isPreview = Boolean(previewIdx[q.tempId]);
          const isEditingSingleJson = questionJsonDrafts[q.tempId] !== undefined;
          const isTf = q.question_type === 'true_false';
          const isShort = q.question_type === 'short_answer';
          const tfAns = getNormalizedTrueFalseAnswers({
            tf_answers: q.tf_answers,
            options: q.options,
          });
          const shortAnsList =
            Array.isArray(q.short_answers) && q.short_answers.length > 0 ? q.short_answers : [''];
          return (
            <div
              key={q.tempId}
              id={`draft-q-${q.tempId}`}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                    Câu {qIdx + 1}
                  </span>
                  <div className="inline-flex overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-bold dark:border-slate-700 dark:bg-slate-950">
                    <button
                      type="button"
                      onClick={() => switchQuestionType(qIdx, 'mcq')}
                      className={`px-2 py-1 transition ${
                        !isTf && !isShort
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      4 lựa chọn (1×)
                    </button>
                    <button
                      type="button"
                      onClick={() => switchQuestionType(qIdx, 'true_false')}
                      className={`px-2 py-1 transition ${
                        isTf
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      Đúng/Sai {isTf ? `${q.options.length} ý` : '4–10 ý'} (4×)
                    </button>
                    <button
                      type="button"
                      onClick={() => switchQuestionType(qIdx, 'short_answer')}
                      className={`px-2 py-1 transition ${
                        isShort
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      Trả lời ngắn (1×)
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={q.difficulty}
                    onChange={(e) =>
                      updateQuestion(qIdx, { difficulty: e.target.value as Difficulty })
                    }
                    className="min-w-0 max-w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="easy">Dễ</option>
                    <option value="medium">Trung bình</option>
                    <option value="hard">Khó</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => handleToggleSingleQuestionJson(q)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                      isEditingSingleJson
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                        : 'border-slate-200 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="font-mono font-bold">{'{ }'}</span> JSON
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewIdx((prev) => ({ ...prev, [q.tempId]: !prev[q.tempId] }))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {isPreview ? 'Sửa text' : 'Xem LaTeX'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setQuestions((prev) => prev.filter((_, idx) => idx !== qIdx))
                    }
                    className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    title="Xóa câu này"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {isEditingSingleJson ? (
                <div className="min-w-0 space-y-2.5 rounded-xl border border-indigo-200/80 bg-slate-50 p-3.5 dark:border-indigo-900/60 dark:bg-slate-950">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                      Sửa trực tiếp JSON Câu {qIdx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopySingleQuestionJson(q.tempId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      {copiedQuestionJsonId === q.tempId ? (
                        <Check className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <ClipboardCopy className="h-3 w-3" />
                      )}
                      {copiedQuestionJsonId === q.tempId ? 'Đã copy' : 'Copy'}
                    </button>
                  </div>

                  <textarea
                    rows={11}
                    value={questionJsonDrafts[q.tempId] ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setQuestionJsonDrafts((prev) => ({ ...prev, [q.tempId]: val }));
                      if (questionJsonErrors[q.tempId]) {
                        setQuestionJsonErrors((prev) => {
                          const next = { ...prev };
                          delete next[q.tempId];
                          return next;
                        });
                      }
                    }}
                    spellCheck={false}
                    className="w-full min-w-0 rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs leading-relaxed text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />

                  {questionJsonErrors[q.tempId] && (
                    <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span className="min-w-0 break-words">{questionJsonErrors[q.tempId]}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleSingleQuestionJson(q)}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApplySingleQuestionJson(qIdx, q.tempId)}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Áp dụng
                    </button>
                  </div>
                </div>
              ) : isPreview ? (
                <div className="space-y-3 rounded-xl bg-slate-50 p-4 dark:bg-slate-950">
                  {q.passage?.trim() && (
                    <div className="rounded-xl border border-indigo-200/80 bg-white p-3.5 text-sm leading-relaxed text-slate-700 dark:border-indigo-900/60 dark:bg-slate-900 dark:text-slate-200">
                      <div className="mb-1 text-[11px] font-bold tracking-wide text-indigo-600 uppercase dark:text-indigo-400">
                        Đoạn văn dùng chung
                      </div>
                      <MathChemRenderer content={q.passage} />
                    </div>
                  )}
                  <div className="text-sm font-semibold">
                    <MathChemRenderer content={q.content} />
                  </div>
                  {isShort ? (
                    <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3 text-sm dark:border-sky-800/60 dark:bg-sky-950/30">
                      <span className="text-xs font-bold text-sky-700 dark:text-sky-300">
                        Đáp án chuẩn (Trả lời ngắn):{' '}
                      </span>
                      <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                        {shortAnsList.filter((s) => s.trim()).join(' • ') || 'Chưa nhập đáp án'}
                      </span>
                    </div>
                  ) : isTf ? (
                    <div className="space-y-2">
                      {q.options.map((opt, oIdx) => {
                        const isTrue = tfAns[oIdx];
                        return (
                          <div
                            key={oIdx}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm dark:border-slate-800 dark:bg-slate-900"
                          >
                            <div className="min-w-0 flex-1 leading-relaxed">
                              <strong className="mr-1.5">{getTrueFalseSubLabel(oIdx)})</strong>
                              <MathChemRenderer content={opt} inline />
                            </div>
                            <span
                              className={`shrink-0 rounded-lg px-2.5 py-0.5 text-xs font-extrabold ${
                                isTrue
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                              }`}
                            >
                              {isTrue ? 'Đúng' : 'Sai'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {q.options.map((opt, oIdx) => (
                        <div
                          key={oIdx}
                          className={`rounded-xl border p-3 text-sm leading-relaxed ${
                            q.correct_index === oIdx
                              ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                              : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                          }`}
                        >
                          <strong className="mr-1.5">{String.fromCharCode(65 + oIdx)}.</strong>
                          <MathChemRenderer content={opt} inline />
                        </div>
                      ))}
                    </div>
                  )}
                  {q.explanation && (
                    <div className="border-t border-slate-200 pt-2.5 text-sm leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300">
                      <strong>Giải thích: </strong>
                      <MathChemRenderer content={q.explanation} />
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                        Đoạn văn dùng chung (tùy chọn — cho Reading / Cloze Gap-fill)
                      </label>
                      {qIdx > 0 && questions[qIdx - 1]?.passage?.trim() && (
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestion(qIdx, { passage: questions[qIdx - 1].passage || '' })
                          }
                          className="rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                        >
                          Dùng lại đoạn văn câu trước
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={q.passage?.trim() ? 4 : 2}
                      value={q.passage || ''}
                      onChange={(e) => updateQuestion(qIdx, { passage: e.target.value })}
                      placeholder="Dán đoạn văn đọc hiểu hoặc bài điền từ (1), (2), (3)... nếu câu này thuộc nhóm câu hỏi đọc hiểu..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                    />
                  </div>

                  <textarea
                    rows={2}
                    value={q.content}
                    onChange={(e) => updateQuestion(qIdx, { content: e.target.value })}
                    placeholder="Nội dung câu hỏi (VD: Cho $\ce{H2SO4}$ tác dụng với... hoặc Question (1)...)"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                  />

                  {isShort ? (
                    <div className="space-y-2 rounded-xl border border-sky-200/80 bg-sky-50/40 p-3 dark:border-sky-900/50 dark:bg-sky-950/20">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-sky-900 dark:text-sky-200">
                          Đáp số chuẩn chấp nhận (chỉ ghi số nguyên/thập phân, không ghi đơn vị hay phân số):
                        </span>
                        {shortAnsList.length < 6 && (
                          <button
                            type="button"
                            onClick={() => addShortAnswerVariant(qIdx)}
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-50 dark:border-sky-700 dark:bg-slate-900 dark:text-sky-300"
                          >
                            <Plus className="h-3 w-3" /> Thêm biến thể tương đương
                          </button>
                        )}
                      </div>
                      <div className="space-y-2">
                        {shortAnsList.map((ansVal, ansIdx) => (
                          <div key={ansIdx} className="flex items-center gap-2">
                            <span className="shrink-0 text-[11px] font-bold text-slate-500">
                              {ansIdx === 0 ? 'Chính:' : `Phụ ${ansIdx}:`}
                            </span>
                            <input
                              type="text"
                              value={ansVal}
                              onChange={(e) => updateShortAnswerItem(qIdx, ansIdx, e.target.value)}
                              placeholder={
                                ansIdx === 0
                                  ? 'VD: -2,5 hoặc 0,25 hoặc 2025 (ưu tiên <= 4 ký tự)'
                                  : 'Biến thể hợp lệ khác (nếu có)'
                              }
                              className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs font-bold text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                            {shortAnsList.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeShortAnswerVariant(qIdx, ansIdx)}
                                className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700"
                                title="Xóa đáp án phụ"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : isTf ? (
                    <div className="space-y-2">
                      {q.options.map((opt, oIdx) => {
                        const isTrue = tfAns[oIdx];
                        const subLbl = getTrueFalseSubLabel(oIdx);
                        return (
                          <div key={oIdx} className="flex flex-wrap items-center gap-2">
                            <span className="w-6 text-xs font-extrabold text-slate-600 dark:text-slate-300">
                              {subLbl})
                            </span>
                            <input
                              type="text"
                              value={opt}
                              onChange={(e) => updateOption(qIdx, oIdx, e.target.value)}
                              placeholder={`Mệnh đề ${subLbl})...`}
                              className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:focus:bg-slate-950"
                            />
                            <div className="inline-flex shrink-0 overflow-hidden rounded-xl border border-slate-200 text-xs font-bold dark:border-slate-700">
                              <button
                                type="button"
                                onClick={() => updateTrueFalseAnswer(qIdx, oIdx, true)}
                                className={`px-3 py-1.5 transition ${
                                  isTrue
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-slate-50 text-slate-500 hover:bg-slate-100 dark:bg-slate-950 dark:text-slate-400'
                                }`}
                              >
                                Đúng
                              </button>
                              <button
                                type="button"
                                onClick={() => updateTrueFalseAnswer(qIdx, oIdx, false)}
                                className={`px-3 py-1.5 transition ${
                                  !isTrue
                                    ? 'bg-rose-600 text-white'
                                    : 'bg-slate-50 text-slate-500 hover:bg-slate-100 dark:bg-slate-950 dark:text-slate-400'
                                }`}
                              >
                                Sai
                              </button>
                            </div>
                            {q.options.length > TRUE_FALSE_MIN_SUB_ITEMS && (
                              <button
                                type="button"
                                onClick={() => removeTrueFalseSubItem(qIdx, oIdx)}
                                title={`Xóa ý ${subLbl})`}
                                className="rounded-lg border border-slate-200 p-1.5 text-slate-400 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:hover:border-rose-800 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Hiện có {q.options.length}/{TRUE_FALSE_MAX_SUB_ITEMS} ý (hỗ trợ 2–10 ý a–j)
                        </span>
                        {q.options.length < TRUE_FALSE_MAX_SUB_ITEMS && (
                          <button
                            type="button"
                            onClick={() => addTrueFalseSubItem(qIdx)}
                            className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/40"
                          >
                            <Plus className="h-3.5 w-3.5" /> Thêm ý ({getTrueFalseSubLabel(q.options.length)})
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {q.options.map((opt, oIdx) => (
                        <div key={oIdx} className="flex items-center gap-2">
                          <input
                            type="radio"
                            name={`correct-${q.tempId}`}
                            checked={q.correct_index === oIdx}
                            onChange={() => updateQuestion(qIdx, { correct_index: oIdx })}
                            title="Đánh dấu là đáp án đúng"
                            className="h-4 w-4 text-emerald-600"
                          />
                          <span className="text-xs font-bold text-slate-500">
                            {String.fromCharCode(65 + oIdx)}.
                          </span>
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) => updateOption(qIdx, oIdx, e.target.value)}
                            placeholder={`Phương án ${String.fromCharCode(65 + oIdx)}`}
                            className={`min-w-0 flex-1 rounded-xl border px-3 py-1.5 text-xs outline-none ${
                              q.correct_index === oIdx
                                ? 'border-emerald-400 bg-emerald-50/40 dark:border-emerald-700 dark:bg-emerald-950/20'
                                : 'border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-950'
                            }`}
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  <textarea
                    rows={2}
                    value={q.explanation}
                    onChange={(e) => updateQuestion(qIdx, { explanation: e.target.value })}
                    placeholder={
                      isTf
                        ? 'Giải thích chi tiết cho từng ý a), b), c), d) (hỗ trợ LaTeX & $\\ce{...}$)'
                        : isShort
                          ? 'Giải thích từng bước và chỉ làm tròn ở bước cuối cùng (hỗ trợ LaTeX & $\\ce{...}$)'
                          : 'Giải thích chi tiết đáp án (hỗ trợ LaTeX & $\\ce{...}$)'
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs outline-none focus:border-indigo-500 dark:border-slate-800 dark:bg-slate-950"
                  />
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
