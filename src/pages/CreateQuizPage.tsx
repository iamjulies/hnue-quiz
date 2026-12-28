import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  ClipboardPaste,
  Download,
  ExternalLink,
  Eye,
  FolderInput,
  History,
  KeyRound,
  Loader2,
  PlayCircle,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import { CustomSelect } from '../components/CustomSelect';
import {
  autoFixQuizQuestionsSafe,
  formatQuizIssuePromptForAI,
  lintQuizDraftDetailed,
  type QuizTroubleshootIssue,
} from '../lib/editorTroubleshoot';
import { LiquidSegmentedTabs } from '../components/LiquidSegmentedTabs';
import { SearchableCombobox } from '../components/SearchableCombobox';
import { StudyNoteEditorPanel } from '../components/notes/StudyNoteEditorPanel';
import { supabase, syncRecordToD1 } from '../lib/supabase';
import { cfContent, cfReports, isCfPrimaryActive } from '../lib/cfDataApi';
import { DEFAULT_ADMIN_EDIT_NOTE, isAdminEmail, sendAdminEditNotification } from '../lib/admin';
import { useAuth } from '../lib/auth';
import { invalidateCache, loadSWR } from '../lib/cache';
import { moderateQuizForPublish, type ModerationIssue } from '../lib/quizModeration';
import {
  ALL_ENGLISH_PART_CONFIGS,
  applyBatchToQuizParams,
  buildConvertRawQuizPrompt,
  buildCopyPastePrompt,
  DEFAULT_ENGLISH_PARTS,
  DEFAULT_THPT_ENGLISH_PARTS,
  ENGLISH_PART_CONFIGS,
  generateQuizWithAI,
  getEnglishPartsTotal,
  getPersonalGeminiKey,
  hasThptEnglishParts,
  isEnglish1To5CourseContext,
  isEnglishContext,
  isPhilosophyCourseContext,
  isThptPromptContext,
  parseQuestionsFromRawJson,
  planQuizBatches,
  rebalanceMcqCorrectIndices,
  repairJsonWithAI,
  THPT_ENGLISH_PART_CONFIGS,
  type DifficultyRatios,
  type EnglishPartKey,
  type EnglishPartsSelection,
  type PromptDifficulty,
  type QuizPurpose,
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
  HNUE_SCHOOL_NAME,
  isThptCourseContext,
  validateNewCourse,
} from '../lib/courses';
import {
  GRADE_LEVEL_OPTIONS,
  matchesStudyTrackCourse,
  normalizeGradeLevel,
  useStudyTrack,
} from '../lib/studyTrack';
import {
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
  getQuestionMaxWeight,
  getTrueFalseSubLabel,
  isEducationPsychCourseContext,
  isMatrixTheoryCourseContext,
  TRUE_FALSE_MAX_SUB_ITEMS,
  TRUE_FALSE_MIN_SUB_ITEMS,
} from '../lib/scoring';
import type {
  Course,
  Difficulty,
  DraftQuestion,
  GradeLevel,
  Question,
  QuestionReport,
  QuestionType,
  Quiz,
  QuizFormat,
  QuizLanguage,
  TrueFalseBooleanTuple,
  Visibility,
} from '../types/database';
import { MathChemRenderer } from '../components/MathChemRenderer';
import { ClampedNumberInput } from '../components/ClampedNumberInput';
import {
  inferQuizDifficultyFromCounts,
  inferQuizDifficultyFromPromptMatrix,
  normalizeQuizDifficulty,
  QUIZ_DIFFICULTY_OPTIONS,
} from '../components/QuizDifficultyBadge';
import { AiGeneratorPanel } from '../components/create-quiz/AiGeneratorPanel';
import { ImportFromQuizModal } from '../components/create-quiz/ImportFromQuizModal';
import { JsonBatchModal } from '../components/create-quiz/JsonBatchModal';
import { QuestionEditorCard } from '../components/create-quiz/QuestionEditorCard';
import { balanceMcqAnswerPositions } from '../components/create-quiz/quizBalanceHelpers';
import { QuizPreviewModal } from '../components/create-quiz/QuizPreviewModal';
import { SmartPasteModal } from '../components/create-quiz/SmartPasteModal';
import {
  buildEditQuizSnapshot,
  clearEditDraft,
  CREATE_DRAFT_KEY,
  CREATE_HISTORY_KEY,
  CREATE_PREFS_KEY,
  DEFAULT_CREATE_HISTORY,
  DEFAULT_CREATE_PREFS,
  EDGE_BINARY_LIMIT_BYTES,
  fileToBase64,
  formatBytes,
  loadCreateDraft,
  loadCreateHistory,
  loadCreatePrefs,
  loadEditDraft,
  makeShareCode,
  MAX_FILE_SIZE_BYTES,
  MAX_FILES,
  MAX_TOTAL_SIZE_BYTES,
  parseStrictEditableQuestionsJson,
  preserveQuestionTempIdsOnBulkApply,
  pushUniqueRecent,
  readStorageJson,
  RECENT_COURSES_KEY,
  sanitizeStringArray,
  saveEditDraft,
  serializeDraftQuestionForJson,
  writeStorageJson,
  type CreateDraft,
  type CreateHistory,
  type CreatePrefs,
  type UploadedFileItem,
} from '../components/create-quiz/quizDraftHelpers';
import { useQuizSession } from '../lib/quizSession';

const MAX_QUIZ_UNDO_STEPS = 40;

interface QuizEditorSnapshot {
  title: string;
  description: string;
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

function cloneDraftQuestions(list: DraftQuestion[]): DraftQuestion[] {
  return list.map((q) => ({
    ...q,
    options: [...q.options],
    correct_indices: q.correct_indices ? [...q.correct_indices] : undefined,
    tf_answers: q.tf_answers ? ([...q.tf_answers] as TrueFalseBooleanTuple) : undefined,
    short_answers: q.short_answers ? [...q.short_answers] : undefined,
    match_items: q.match_items
      ? q.match_items.map((m) => ({ ...m, choices: [...m.choices] }))
      : undefined,
  }));
}

function cloneQuizSnapshot(snap: QuizEditorSnapshot): QuizEditorSnapshot {
  return {
    ...snap,
    questions: cloneDraftQuestions(snap.questions),
  };
}

function areQuizSnapshotsEqual(a: QuizEditorSnapshot, b: QuizEditorSnapshot): boolean {
  if (
    a.title !== b.title ||
    a.description !== b.description ||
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

function isTextEditableEventTarget(target: EventTarget | null): boolean {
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

export const CreateQuizPage: React.FC = () => {
  const { quizId } = useParams();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const targetQuestionId = searchParams.get('questionId');
  const urlNoteId = searchParams.get('noteId');
  const urlCourseId = searchParams.get('courseId') || '';
  const isEditing = Boolean(quizId);
  const creatorMode: 'quiz' | 'note' =
    !isEditing && (searchParams.get('mode') === 'note' || Boolean(urlNoteId))
      ? 'note'
      : 'quiz';
  const [notePanelBusy, setNotePanelBusy] = useState(false);
  const { user, profile } = useAuth();
  const { studyTrack, isThpt: isThptStudyTrack } = useStudyTrack();
  const { setEditorDirty } = useQuizSession();
  const isAdmin = isAdminEmail(user?.email);
  const navigate = useNavigate();
  const [originalAuthorId, setOriginalAuthorId] = useState<string | null>(null);
  const [adminEditNote, setAdminEditNote] = useState('');
  const isAdminEditingOther = Boolean(
    isEditing && isAdmin && originalAuthorId && originalAuthorId !== user?.id,
  );
  const scrolledQuestionRef = useRef<string | null>(null);

  const rawLocationState = (location.state ?? null) as {
    prefillTitle?: string;
    prefillCourseId?: string;
    prefillVisibility?: Visibility;
    prefillQuestions?: DraftQuestion[];
  } | null;
  const incomingPrefill =
    !isEditing &&
    rawLocationState?.prefillQuestions &&
    rawLocationState.prefillQuestions.length > 0
      ? rawLocationState
      : null;

  const [initialPrefs] = useState<CreatePrefs>(() =>
    isEditing ? DEFAULT_CREATE_PREFS : loadCreatePrefs(),
  );
  const [initialDraft] = useState<CreateDraft>(() =>
    isEditing
      ? { title: '', description: '', topic: '', sourceText: '', questions: [] }
      : loadCreateDraft(),
  );
  const hasExistingLocalDraft = Boolean(
    !isEditing && (initialDraft.title.trim() || initialDraft.questions.length > 0),
  );
  const applyIncomingImmediately = Boolean(incomingPrefill && !hasExistingLocalDraft);
  const [pendingPrefill, setPendingPrefill] = useState<typeof incomingPrefill>(() =>
    incomingPrefill && hasExistingLocalDraft ? incomingPrefill : null,
  );

  const [allCourses, setAllCourses] = useState<Course[]>([]);
  const [activeTab, setActiveTab] = useState<'ai' | 'prompt' | 'manual'>(
    isEditing || applyIncomingImmediately ? 'manual' : 'prompt',
  );

  // Quiz metadata
  const [title, setTitle] = useState(
    applyIncomingImmediately && incomingPrefill?.prefillTitle
      ? incomingPrefill.prefillTitle
      : initialDraft.title,
  );
  const [description, setDescription] = useState(initialDraft.description);
  const [courseId, setCourseId] = useState(
    applyIncomingImmediately && incomingPrefill?.prefillCourseId
      ? incomingPrefill.prefillCourseId
      : initialPrefs.courseId,
  );
  const [visibility, setVisibility] = useState<Visibility>(
    applyIncomingImmediately && incomingPrefill?.prefillVisibility
      ? incomingPrefill.prefillVisibility
      : initialPrefs.visibility,
  );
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
  const [multiSelectPartCount, setMultiSelectPartCount] = useState(
    initialPrefs.multiSelectPartCount,
  );
  const [dropdownMatchPartCount, setDropdownMatchPartCount] = useState(
    initialPrefs.dropdownMatchPartCount,
  );
  const [tfSubItemCount, setTfSubItemCount] = useState<TrueFalseSubItemOption>(
    initialPrefs.tfSubItemCount,
  );
  const [difficulty, setDifficulty] = useState<PromptDifficulty>(initialPrefs.difficulty);
  const [customDifficultyRatios, setCustomDifficultyRatios] = useState<DifficultyRatios>(
    () => ({ ...initialPrefs.customDifficultyRatios }),
  );
  const [quizDifficulty, setQuizDifficulty] = useState<Difficulty>(initialPrefs.quizDifficulty);
  const [isQuizDifficultyManualOverride, setIsQuizDifficultyManualOverride] = useState(false);
  const [quizPurpose, setQuizPurpose] = useState<QuizPurpose>(initialPrefs.quizPurpose);
  const [gradeLevel, setGradeLevel] = useState<GradeLevel>(initialPrefs.gradeLevel);
  const [quizLanguage, setQuizLanguage] = useState<QuizLanguage>('vi');
  const [isArchived, setIsArchived] = useState(false);
  const [sourceText, setSourceText] = useState(initialDraft.sourceText);
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFileItem[]>([]);
  const [generating, setGenerating] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [aiBatchProgress, setAiBatchProgress] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);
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
  const [questions, setQuestions] = useState<DraftQuestion[]>(
    applyIncomingImmediately && incomingPrefill?.prefillQuestions
      ? incomingPrefill.prefillQuestions
      : initialDraft.questions,
  );
  const [previewIdx, setPreviewIdx] = useState<Record<string, boolean>>({});
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [jumpToInput, setJumpToInput] = useState('');
  const [showJumpGrid, setShowJumpGrid] = useState(false);
  const [showSmartPaste, setShowSmartPaste] = useState(false);
  const [promptMode, setPromptMode] = useState<'generate' | 'convert'>(initialPrefs.promptMode);
  const [convertHasAnswers, setConvertHasAnswers] = useState(true);
  const [convertExplanationMode, setConvertExplanationMode] = useState<'generate' | 'keep_existing'>('generate');
  const [showImportFromQuiz, setShowImportFromQuiz] = useState(false);
  const [showQuizPreview, setShowQuizPreview] = useState(false);
  const [showVideoGuide, setShowVideoGuide] = useState(false);
  const [showBulkJsonEditor, setShowBulkJsonEditor] = useState(false);
  const [bulkJsonText, setBulkJsonText] = useState('');
  const [bulkJsonError, setBulkJsonError] = useState('');
  const [copiedBulkJson, setCopiedBulkJson] = useState(false);
  const [questionJsonDrafts, setQuestionJsonDrafts] = useState<Record<string, string>>({});
  const [questionJsonErrors, setQuestionJsonErrors] = useState<Record<string, string>>({});
  const [copiedQuestionJsonId, setCopiedQuestionJsonId] = useState<string | null>(null);
  const [lintIssues, setLintIssues] = useState<QuizTroubleshootIssue[] | null>(null);
  const [inspectIssuesMode, setInspectIssuesMode] = useState(false);
  const [lintFilter, setLintFilter] = useState<'all' | 'error' | 'warning' | 'latex'>('all');
  const [copiedIssuePromptId, setCopiedIssuePromptId] = useState<string | null>(null);
  const [moderationBanner, setModerationBanner] = useState<{
    reason: string;
    issues: ModerationIssue[];
    savedQuizId?: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  // Author question reports inbox
  const [quizReports, setQuizReports] = useState<QuestionReport[]>([]);
  const [resolvingReportId, setResolvingReportId] = useState<string | null>(null);
  const [reportResolutionNotes, setReportResolutionNotes] = useState<Record<string, string>>({});
  const [showResolvedReports, setShowResolvedReports] = useState(false);

  // Quick-select recent courses & input history (create mode only)
  const [recentCourseIds, setRecentCourseIds] = useState<string[]>(() =>
    isEditing ? [] : sanitizeStringArray(readStorageJson<unknown>(RECENT_COURSES_KEY, [])),
  );
  const [history, setHistory] = useState<CreateHistory>(() =>
    isEditing ? DEFAULT_CREATE_HISTORY : loadCreateHistory(),
  );
  const justPublishedRef = useRef(false);
  const skipAutoDraftRef = useRef(false);
  const prevEditingRef = useRef(isEditing);
  const [editBaselineSnapshot, setEditBaselineSnapshot] = useState<string | null>(null);
  const editServerBaselineRef = useRef<QuizEditorSnapshot | null>(null);
  const [hasRestoredEditDraft, setHasRestoredEditDraft] = useState(false);

  const undoStackRef = useRef<QuizEditorSnapshot[]>([]);
  const redoStackRef = useRef<QuizEditorSnapshot[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const [hasUncommittedTyping, setHasUncommittedTyping] = useState(false);
  const committedSnapRef = useRef<QuizEditorSnapshot | null>(null);
  const latestSnapRef = useRef<QuizEditorSnapshot | null>(null);
  const applyingHistoryRef = useRef(false);
  const skipNextTextDebounceRef = useRef(false);
  const undoDebounceTimerRef = useRef<number | null>(null);
  const flushQuizDraftRef = useRef<() => void>(() => {});

  const personalKeyPresent = Boolean(getPersonalGeminiKey());

  useEffect(() => {
    if (prevEditingRef.current && !isEditing) {
      justPublishedRef.current = false;
      skipAutoDraftRef.current = false;
      setEditBaselineSnapshot(null);
      editServerBaselineRef.current = null;
      setHasRestoredEditDraft(false);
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
      setMultiSelectPartCount(prefs.multiSelectPartCount);
      setDropdownMatchPartCount(prefs.dropdownMatchPartCount);
      setTfSubItemCount(prefs.tfSubItemCount);
      setDifficulty(prefs.difficulty);
      setCustomDifficultyRatios({ ...prefs.customDifficultyRatios });
      setQuizDifficulty(prefs.quizDifficulty);
      setQuizPurpose(prefs.quizPurpose);
      setGradeLevel(prefs.gradeLevel);
      setPromptMode(prefs.promptMode);
      setTitle(draft.title);
      setDescription(draft.description);
      setTopic(draft.topic);
      setSourceText(draft.sourceText);
      setQuestions(draft.questions);
      setRecentCourseIds(sanitizeStringArray(readStorageJson<unknown>(RECENT_COURSES_KEY, [])));
      setHistory(loadCreateHistory());
      undoStackRef.current = [];
      redoStackRef.current = [];
      setUndoCount(0);
      setRedoCount(0);
      setHasUncommittedTyping(false);
      committedSnapRef.current = null;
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
      multiSelectPartCount,
      dropdownMatchPartCount,
      tfSubItemCount,
      difficulty,
      customDifficultyRatios,
      quizDifficulty,
      quizPurpose,
      gradeLevel,
      promptMode,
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
    multiSelectPartCount,
    dropdownMatchPartCount,
    tfSubItemCount,
    difficulty,
    customDifficultyRatios,
    quizDifficulty,
    quizPurpose,
    gradeLevel,
    promptMode,
    visibility,
    shuffleQuestions,
    shuffleOptions,
    englishParts,
  ]);

  useEffect(() => {
    if (isQuizDifficultyManualOverride) return;
    if (questions.length > 0) {
      let easy = 0;
      let medium = 0;
      let hard = 0;
      for (const q of questions) {
        if (q.difficulty === 'easy') easy += 1;
        else if (q.difficulty === 'hard') hard += 1;
        else medium += 1;
      }
      setQuizDifficulty(inferQuizDifficultyFromCounts({ easy, medium, hard }));
    } else {
      setQuizDifficulty(
        inferQuizDifficultyFromPromptMatrix(difficulty, customDifficultyRatios),
      );
    }
  }, [questions, difficulty, customDifficultyRatios, isQuizDifficultyManualOverride]);

  const [lastLocalSavedAt, setLastLocalSavedAt] = useState<string>('');

  const currentEditSnapshot = useMemo(
    () =>
      isEditing
        ? buildEditQuizSnapshot({
            title,
            description,
            courseId,
            visibility,
            quizDifficulty,
            isArchived,
            quizLanguage,
            quizPurpose,
            timeLimit,
            shuffleQuestions,
            shuffleOptions,
            adminEditNote,
            questions,
          })
        : '',
    [
      isEditing,
      title,
      description,
      courseId,
      visibility,
      quizDifficulty,
      isArchived,
      quizLanguage,
      quizPurpose,
      timeLimit,
      shuffleQuestions,
      shuffleOptions,
      adminEditNote,
      questions,
    ],
  );

  const hasInFlightOperation = saving || generating || importingJson || notePanelBusy;

  useEffect(() => {
    setEditorDirty(hasInFlightOperation);
    return () => setEditorDirty(false);
  }, [hasInFlightOperation, setEditorDirty]);

  useEffect(() => {
    if (!hasInFlightOperation) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasInFlightOperation]);

  // Keep synchronous snapshot reference for Undo/Redo and background draft flushes
  const currentEditorSnapshotObj: QuizEditorSnapshot = {
    title,
    description,
    courseId,
    visibility,
    quizDifficulty,
    isArchived,
    quizLanguage,
    quizPurpose,
    timeLimit,
    shuffleQuestions,
    shuffleOptions,
    questions,
  };
  latestSnapRef.current = currentEditorSnapshotObj;
  if (!committedSnapRef.current && !isEditing) {
    committedSnapRef.current = cloneQuizSnapshot(currentEditorSnapshotObj);
  }

  const syncHistoryCounts = () => {
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);
  };

  const resetHistoryBaseline = (snap: QuizEditorSnapshot) => {
    if (undoDebounceTimerRef.current !== null) {
      window.clearTimeout(undoDebounceTimerRef.current);
      undoDebounceTimerRef.current = null;
    }
    undoStackRef.current = [];
    redoStackRef.current = [];
    committedSnapRef.current = cloneQuizSnapshot(snap);
    applyingHistoryRef.current = false;
    skipNextTextDebounceRef.current = false;
    setHasUncommittedTyping(false);
    setUndoCount(0);
    setRedoCount(0);
  };

  const pushDiscreteUndoCheckpoint = () => {
    if (undoDebounceTimerRef.current !== null) {
      window.clearTimeout(undoDebounceTimerRef.current);
      undoDebounceTimerRef.current = null;
    }
    const current = latestSnapRef.current
      ? cloneQuizSnapshot(latestSnapRef.current)
      : cloneQuizSnapshot(currentEditorSnapshotObj);
    const committed = committedSnapRef.current;
    if (committed && !areQuizSnapshotsEqual(current, committed)) {
      undoStackRef.current = [...undoStackRef.current, cloneQuizSnapshot(committed)].slice(
        -MAX_QUIZ_UNDO_STEPS,
      );
    }
    undoStackRef.current = [...undoStackRef.current, current].slice(-MAX_QUIZ_UNDO_STEPS);
    redoStackRef.current = [];
    skipNextTextDebounceRef.current = true;
    setHasUncommittedTyping(false);
    syncHistoryCounts();
  };

  const applyQuizSnapshot = (snap: QuizEditorSnapshot) => {
    applyingHistoryRef.current = true;
    setTitle(snap.title);
    setDescription(snap.description);
    if (snap.courseId) setCourseId(snap.courseId);
    setVisibility(snap.visibility);
    setQuizDifficulty(snap.quizDifficulty);
    setIsArchived(snap.isArchived);
    setQuizLanguage(snap.quizLanguage);
    setQuizPurpose(snap.quizPurpose);
    setTimeLimit(snap.timeLimit);
    setShuffleQuestions(snap.shuffleQuestions);
    setShuffleOptions(snap.shuffleOptions);
    setQuestions(cloneDraftQuestions(snap.questions));
  };

  const handleUndo = () => {
    if (undoDebounceTimerRef.current !== null) {
      window.clearTimeout(undoDebounceTimerRef.current);
      undoDebounceTimerRef.current = null;
    }
    const current = latestSnapRef.current
      ? cloneQuizSnapshot(latestSnapRef.current)
      : cloneQuizSnapshot(currentEditorSnapshotObj);
    const committed = committedSnapRef.current;
    if (committed && !areQuizSnapshotsEqual(current, committed)) {
      redoStackRef.current = [...redoStackRef.current, current].slice(-MAX_QUIZ_UNDO_STEPS);
      setHasUncommittedTyping(false);
      syncHistoryCounts();
      applyQuizSnapshot(committed);
      return;
    }
    if (undoStackRef.current.length === 0) return;
    const prev = undoStackRef.current[undoStackRef.current.length - 1];
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    redoStackRef.current = [...redoStackRef.current, current].slice(-MAX_QUIZ_UNDO_STEPS);
    committedSnapRef.current = cloneQuizSnapshot(prev);
    setHasUncommittedTyping(false);
    syncHistoryCounts();
    applyQuizSnapshot(prev);
  };

  const handleRedo = () => {
    if (redoStackRef.current.length === 0) return;
    if (undoDebounceTimerRef.current !== null) {
      window.clearTimeout(undoDebounceTimerRef.current);
      undoDebounceTimerRef.current = null;
    }
    const current = latestSnapRef.current
      ? cloneQuizSnapshot(latestSnapRef.current)
      : cloneQuizSnapshot(currentEditorSnapshotObj);
    const next = redoStackRef.current[redoStackRef.current.length - 1];
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    undoStackRef.current = [...undoStackRef.current, current].slice(-MAX_QUIZ_UNDO_STEPS);
    committedSnapRef.current = cloneQuizSnapshot(next);
    setHasUncommittedTyping(false);
    syncHistoryCounts();
    applyQuizSnapshot(next);
  };

  // Record 700ms debounced text checkpoints for typing edits
  useEffect(() => {
    if (applyingHistoryRef.current) {
      applyingHistoryRef.current = false;
      return;
    }
    const current = latestSnapRef.current;
    if (!current) return;
    if (skipNextTextDebounceRef.current) {
      skipNextTextDebounceRef.current = false;
      committedSnapRef.current = cloneQuizSnapshot(current);
      setHasUncommittedTyping(false);
      return;
    }
    const committed = committedSnapRef.current;
    if (!committed) {
      if (!isEditing) {
        committedSnapRef.current = cloneQuizSnapshot(current);
      }
      return;
    }
    if (areQuizSnapshotsEqual(current, committed)) {
      setHasUncommittedTyping(false);
      if (undoDebounceTimerRef.current !== null) {
        window.clearTimeout(undoDebounceTimerRef.current);
        undoDebounceTimerRef.current = null;
      }
      return;
    }
    setHasUncommittedTyping(true);
    if (undoDebounceTimerRef.current !== null) {
      window.clearTimeout(undoDebounceTimerRef.current);
    }
    undoDebounceTimerRef.current = window.setTimeout(() => {
      undoDebounceTimerRef.current = null;
      const latest = latestSnapRef.current;
      const prevCommitted = committedSnapRef.current;
      if (!latest || !prevCommitted) return;
      if (!areQuizSnapshotsEqual(latest, prevCommitted)) {
        undoStackRef.current = [...undoStackRef.current, cloneQuizSnapshot(prevCommitted)].slice(
          -MAX_QUIZ_UNDO_STEPS,
        );
        redoStackRef.current = [];
        committedSnapRef.current = cloneQuizSnapshot(latest);
        setHasUncommittedTyping(false);
        syncHistoryCounts();
      }
    }, 700);
  }, [
    isEditing,
    title,
    description,
    courseId,
    visibility,
    quizDifficulty,
    isArchived,
    quizLanguage,
    quizPurpose,
    timeLimit,
    shuffleQuestions,
    shuffleOptions,
    questions,
  ]);

  useEffect(() => {
    return () => {
      if (undoDebounceTimerRef.current !== null) {
        window.clearTimeout(undoDebounceTimerRef.current);
      }
    };
  }, []);

  // Keyboard shortcuts Ctrl+Z / Ctrl+Y when focus is outside native text controls
  useEffect(() => {
    if (creatorMode !== 'quiz') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      if (
        showSmartPaste ||
        showImportFromQuiz ||
        showQuizPreview ||
        showVideoGuide ||
        showBulkJsonEditor
      ) {
        return;
      }
      if (isTextEditableEventTarget(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if (k === 'y' && !e.shiftKey) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Always keep latest auto-save flush callback updated for debounce + unmount/pagehide
  flushQuizDraftRef.current = () => {
    if (justPublishedRef.current || skipAutoDraftRef.current) return;
    if (isEditing) {
      if (!quizId || editBaselineSnapshot === null) return;
      if (currentEditSnapshot === editBaselineSnapshot) {
        clearEditDraft(quizId);
        return;
      }
      saveEditDraft(quizId, {
        title,
        description,
        topic,
        sourceText,
        questions,
        courseId,
        visibility,
        quizDifficulty,
        isArchived,
        quizLanguage,
        quizPurpose,
        timeLimit,
        shuffleQuestions,
        shuffleOptions,
        adminEditNote,
        savedAt: new Date().toISOString(),
      });
      return;
    }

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
  };

  // Debounced auto-save (~400ms) for both Create and Edit modes
  useEffect(() => {
    if (justPublishedRef.current || skipAutoDraftRef.current) return;
    if (isEditing && (!quizId || editBaselineSnapshot === null)) return;

    const timer = window.setTimeout(() => {
      flushQuizDraftRef.current();
      if (isEditing) {
        if (currentEditSnapshot === editBaselineSnapshot) {
          setLastLocalSavedAt('');
          setHasRestoredEditDraft(false);
        } else {
          setLastLocalSavedAt(
            new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
          );
        }
      } else if (!title && !description && !topic && !sourceText && questions.length === 0) {
        setLastLocalSavedAt('');
      } else {
        setLastLocalSavedAt(
          new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
        );
      }
    }, 400);

    return () => window.clearTimeout(timer);
  }, [
    isEditing,
    quizId,
    editBaselineSnapshot,
    currentEditSnapshot,
    title,
    description,
    topic,
    sourceText,
    questions,
    courseId,
    visibility,
    quizDifficulty,
    isArchived,
    quizLanguage,
    quizPurpose,
    timeLimit,
    shuffleQuestions,
    shuffleOptions,
    adminEditNote,
  ]);

  // Flush synchronously on pagehide / visibilitychange / route unmount
  useEffect(() => {
    const flushNow = () => flushQuizDraftRef.current();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flushNow();
    };
  }, []);

  const handleRestoreEditBaseline = () => {
    const baseline = editServerBaselineRef.current;
    if (!baseline) return;
    pushDiscreteUndoCheckpoint();
    if (quizId) clearEditDraft(quizId);
    setTitle(baseline.title);
    setDescription(baseline.description);
    if (baseline.courseId) setCourseId(baseline.courseId);
    setVisibility(baseline.visibility);
    setQuizDifficulty(baseline.quizDifficulty);
    setIsQuizDifficultyManualOverride(true);
    setIsArchived(baseline.isArchived);
    setQuizLanguage(baseline.quizLanguage);
    setQuizPurpose(baseline.quizPurpose);
    setTimeLimit(baseline.timeLimit);
    setShuffleQuestions(baseline.shuffleQuestions);
    setShuffleOptions(baseline.shuffleOptions);
    setAdminEditNote('');
    setQuestions(cloneDraftQuestions(baseline.questions));
    setHasRestoredEditDraft(false);
    setLastLocalSavedAt('');
    setAiStatus('Đã bỏ bản nháp và khôi phục về bản gốc trên máy chủ.');
  };

  const handleSwitchCreatorMode = (nextMode: 'quiz' | 'note') => {
    if (nextMode === creatorMode) return;
    flushQuizDraftRef.current();
    const nextParams = new URLSearchParams(searchParams);
    if (nextMode === 'note') {
      nextParams.set('mode', 'note');
    } else {
      nextParams.delete('mode');
      nextParams.delete('noteId');
    }
    setSearchParams(nextParams, { replace: true });
  };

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
    if (!isEditing && questions.length === 0) {
      const targetCourse = courses.find((c) => c.id === nextId);
      if (
        targetCourse &&
        isPhilosophyCourseContext({
          courseCode: targetCourse.code,
          courseName: targetCourse.name,
        })
      ) {
        setQuizFormat('mcq_only');
        setQuestionCount(80);
        setTimeLimit(90);
      }
      setQuizLanguage(
        targetCourse &&
          isEnglish1To5CourseContext({
            courseCode: targetCourse.code,
            courseName: targetCourse.name,
          })
          ? 'en'
          : 'vi',
      );
    }
  };

  const handleChangeQuizPurpose = (nextPurpose: QuizPurpose) => {
    setQuizPurpose(nextPurpose);
    if (nextPurpose === 'learn_new') {
      setShuffleOptions(false);
      setShuffleQuestions(false);
    } else if (nextPurpose === 'exam') {
      setShuffleOptions(true);
      setShuffleQuestions(true);
    }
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
      (title || description || topic || sourceText || rawJsonInput || questions.length > 0) &&
      !window.confirm('Xóa toàn bộ text đang nhập và danh sách câu hỏi nháp hiện tại?')
    ) {
      return;
    }
    pushDiscreteUndoCheckpoint();
    setTitle('');
    setDescription('');
    setTopic('');
    setSourceText('');
    setRawJsonInput('');
    setUploadedFiles([]);
    setQuestions([]);
    setPreviewIdx({});
    setLastLocalSavedAt('');
    setAiStatus('Đã xóa nháp tạo đề (có thể bấm Hoàn tác Ctrl+Z nếu lỡ xóa nhầm).');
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
        {items.slice(0, 3).map((item) => (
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

  const pinnedThptCourses = useMemo(() => {
    if (isEditing || !isThptStudyTrack || courseId || allCourses.length === 0) return [];
    return allCourses.filter((c) =>
      isThptCourseContext({ courseCode: c.code, courseSchool: c.school }),
    );
  }, [isEditing, isThptStudyTrack, courseId, allCourses]);

  const trackCreateCourses = useMemo(
    () =>
      isEditing
        ? allCourses
        : allCourses.filter((c) => matchesStudyTrackCourse(c, studyTrack)),
    [allCourses, isEditing, studyTrack],
  );

  useEffect(() => {
    if (isEditing || !courseId || allCourses.length === 0) return;
    const found = allCourses.find((c) => c.id === courseId);
    if (found && !matchesStudyTrackCourse(found, studyTrack)) {
      setCourseId('');
    }
  }, [isEditing, courseId, allCourses, studyTrack]);

  const recentCourses = useMemo(() => {
    if (isEditing || trackCreateCourses.length === 0) return [];
    const byId = new Map(trackCreateCourses.map((c) => [c.id, c]));
    return recentCourseIds
      .map((id) => byId.get(id))
      .filter((c): c is Course => Boolean(c));
  }, [isEditing, trackCreateCourses, recentCourseIds]);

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
    if (isCfPrimaryActive()) {
      try {
        const created = await cfContent.saveCourse({
          code: codeClean,
          name: nameClean,
          category: quickCourseCat,
          description: quickCourseDesc.trim(),
          school: profile?.school?.trim() || HNUE_SCHOOL_NAME,
        });
        setAllCourses((prev) => [...prev, created]);
        invalidateCache('courses:');
        handleSelectCourse(created.id);
        setShowQuickCourse(false);
        setQuickCourseCode('');
        setQuickCourseName('');
        setQuickCourseDesc('');
      } catch (err) {
        setQuickCourseError(err instanceof Error ? err.message : 'Không thể tạo học phần.');
      } finally {
        setCreatingQuickCourse(false);
      }
      return;
    }

    const { data, error: insertError } = await supabase
      .from('courses')
      .insert({
        code: codeClean,
        name: nameClean,
        category: quickCourseCat,
        description: quickCourseDesc.trim(),
        school: profile?.school?.trim() || HNUE_SCHOOL_NAME,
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
      const [qRes, qsRes]: [
        { data: Quiz | null; error: unknown },
        { data: Question[] | null; error: unknown },
      ] = isCfPrimaryActive()
        ? await cfContent
            .getQuizForEdit(quizId!)
            .then(
              (res): [
                { data: Quiz | null; error: unknown },
                { data: Question[] | null; error: unknown },
              ] => [
                { data: res.quiz, error: null },
                { data: res.questions, error: null },
              ],
            )
            .catch(
              (err): [
                { data: Quiz | null; error: unknown },
                { data: Question[] | null; error: unknown },
              ] => [
                { data: null, error: err },
                { data: null, error: err },
              ],
            )
        : await Promise.all([
            supabase.from('quizzes').select('*').eq('id', quizId).single(),
            supabase.from('questions').select('*').eq('quiz_id', quizId).order('order_index'),
          ]);
      if (!active) return;
      let loadedQuestions: DraftQuestion[] = [];
      if (qsRes.data) {
        loadedQuestions = qsRes.data.map((item) => {
            const opts = Array.isArray(item.options) ? [...item.options] : [];
            const isTf = item.question_type === 'true_false';
            const isShort = item.question_type === 'short_answer';
            const isMulti = item.question_type === 'multi_select';
            const isDropdown = item.question_type === 'dropdown_match';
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
                image_url: item.image_url || null,
              };
            }
            if (isDropdown) {
              const matchItems = getNormalizedMatchItems({ match_items: item.match_items });
              return {
                tempId: item.id,
                question_type: 'dropdown_match',
                passage: item.passage || '',
                content: item.content,
                options: [],
                correct_index: 0,
                match_items:
                  matchItems.length >= 2
                    ? matchItems
                    : [
                        { label: 'Mục 1', choices: ['Lựa chọn 1', 'Lựa chọn 2'], answer: 'Lựa chọn 1' },
                        { label: 'Mục 2', choices: ['Lựa chọn 1', 'Lựa chọn 2'], answer: 'Lựa chọn 1' },
                      ],
                explanation: item.explanation || '',
                difficulty: item.difficulty,
                image_url: item.image_url || null,
              };
            }
            if (isMulti) {
              while (opts.length < 2) opts.push('');
              const cappedMulti = opts.slice(0, 6);
              const correctIndices = getNormalizedCorrectIndices({
                correct_indices: item.correct_indices,
                options: cappedMulti,
              });
              return {
                tempId: item.id,
                question_type: 'multi_select',
                passage: item.passage || '',
                content: item.content,
                options: cappedMulti,
                correct_index: correctIndices[0] ?? 0,
                correct_indices: correctIndices.length > 0 ? correctIndices : [0],
                explanation: item.explanation || '',
                difficulty: item.difficulty,
                image_url: item.image_url || null,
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
              image_url: item.image_url || null,
            };
        });
      }

      if (qRes.data) {
        const q = qRes.data;
        const normalizedDifficulty = normalizeQuizDifficulty(q.difficulty);
        const normalizedLang: 'vi' | 'en' = q.language === 'en' ? 'en' : 'vi';
        const normalizedPurpose: 'exam' | 'learn_new' =
          q.purpose === 'learn_new' ? 'learn_new' : 'exam';
        const serverBaselineSnap: QuizEditorSnapshot = {
          title: q.title,
          description: q.description,
          courseId: q.course_id || '',
          visibility: q.visibility,
          quizDifficulty: normalizedDifficulty,
          isArchived: Boolean(q.is_archived),
          quizLanguage: normalizedLang,
          quizPurpose: normalizedPurpose,
          timeLimit: q.time_limit_minutes,
          shuffleQuestions: q.shuffle_questions,
          shuffleOptions: q.shuffle_options,
          questions: cloneDraftQuestions(loadedQuestions),
        };
        setOriginalAuthorId(q.author_id ?? null);
        setGradeLevel(normalizeGradeLevel(q.grade_level) ?? 'thptqg');
        editServerBaselineRef.current = serverBaselineSnap;
        setEditBaselineSnapshot(
          buildEditQuizSnapshot({
            ...serverBaselineSnap,
            adminEditNote: '',
          }),
        );

        const savedEdit = quizId ? loadEditDraft(quizId) : null;
        if (savedEdit) {
          const restoredCourseId = savedEdit.courseId || q.course_id || '';
          const restoredSnap: QuizEditorSnapshot = {
            title: savedEdit.title,
            description: savedEdit.description,
            courseId: restoredCourseId,
            visibility: savedEdit.visibility,
            quizDifficulty: savedEdit.quizDifficulty,
            isArchived: savedEdit.isArchived,
            quizLanguage: savedEdit.quizLanguage,
            quizPurpose: savedEdit.quizPurpose,
            timeLimit: savedEdit.timeLimit,
            shuffleQuestions: savedEdit.shuffleQuestions,
            shuffleOptions: savedEdit.shuffleOptions,
            questions: cloneDraftQuestions(savedEdit.questions),
          };
          setTitle(savedEdit.title);
          setDescription(savedEdit.description);
          setTopic(savedEdit.topic);
          setSourceText(savedEdit.sourceText);
          if (restoredCourseId) setCourseId(restoredCourseId);
          setVisibility(savedEdit.visibility);
          setQuizDifficulty(savedEdit.quizDifficulty);
          setIsQuizDifficultyManualOverride(true);
          setIsArchived(savedEdit.isArchived);
          setQuizLanguage(savedEdit.quizLanguage);
          setQuizPurpose(savedEdit.quizPurpose);
          setTimeLimit(savedEdit.timeLimit);
          setShuffleQuestions(savedEdit.shuffleQuestions);
          setShuffleOptions(savedEdit.shuffleOptions);
          if (savedEdit.adminEditNote !== undefined) {
            setAdminEditNote(savedEdit.adminEditNote);
          }
          setQuestions(savedEdit.questions);
          setHasRestoredEditDraft(true);
          setLastLocalSavedAt(
            new Date(savedEdit.savedAt).toLocaleTimeString('vi-VN', {
              hour: '2-digit',
              minute: '2-digit',
            }),
          );
          setAiStatus('Đã tự động khôi phục bản nháp chỉnh sửa gần nhất.');
          resetHistoryBaseline(restoredSnap);
        } else {
          setTitle(serverBaselineSnap.title);
          setDescription(serverBaselineSnap.description);
          setCourseId(serverBaselineSnap.courseId);
          setVisibility(serverBaselineSnap.visibility);
          setQuizDifficulty(serverBaselineSnap.quizDifficulty);
          setIsQuizDifficultyManualOverride(true);
          setIsArchived(serverBaselineSnap.isArchived);
          setQuizLanguage(serverBaselineSnap.quizLanguage);
          setQuizPurpose(serverBaselineSnap.quizPurpose);
          setTimeLimit(serverBaselineSnap.timeLimit);
          setShuffleQuestions(serverBaselineSnap.shuffleQuestions);
          setShuffleOptions(serverBaselineSnap.shuffleOptions);
          setQuestions(loadedQuestions);
          setHasRestoredEditDraft(false);
          resetHistoryBaseline(serverBaselineSnap);
        }
      } else {
        setQuestions(loadedQuestions);
      }

      if (
        qsRes.data &&
        user?.id &&
        (qRes.data?.author_id === user.id || isAdminEmail(user.email)) &&
        qsRes.data.length > 0
      ) {
        if (isCfPrimaryActive() && quizId) {
          const repData = await cfReports.listByQuiz(quizId).catch(() => []);
          if (active) setQuizReports(repData);
        } else {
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
  }, [quizId, user?.id, user?.email]);

  const handleResolveReport = async (reportId: string) => {
    setResolvingReportId(reportId);
    const noteClean = (reportResolutionNotes[reportId] ?? '').trim();
    let resolveOk = false;
    if (isCfPrimaryActive()) {
      try {
        await cfReports.resolve(reportId, noteClean || null);
        resolveOk = true;
      } catch {
        resolveOk = false;
      }
    } else {
      const { error: uErr } = await supabase
        .from('question_reports')
        .update({
          status: 'resolved',
          resolution_note: noteClean || null,
        })
        .eq('id', reportId);
      resolveOk = !uErr;
    }
    setResolvingReportId(null);
    if (resolveOk) {
      setQuizReports((prev) =>
        prev.map((r) =>
          r.id === reportId
            ? { ...r, status: 'resolved', resolution_note: noteClean || null }
            : r,
        ),
      );
      setReportResolutionNotes((prev) => {
        const next = { ...prev };
        delete next[reportId];
        return next;
      });
    }
  };

  useEffect(() => {
    if (!targetQuestionId || questions.length === 0) return;
    if (scrolledQuestionRef.current === targetQuestionId) return;
    const exists = questions.some((q) => q.tempId === targetQuestionId);
    if (!exists) return;
    scrolledQuestionRef.current = targetQuestionId;
    const timer = window.setTimeout(() => {
      document
        .getElementById(`question-editor-${targetQuestionId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [targetQuestionId, questions]);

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
  const isPhilosophyCourse = isPhilosophyCourseContext({
    courseCode: selectedCourse?.code,
    courseName: selectedCourseName,
    topic: topic.trim() || title.trim(),
  });
  const isThptCourse = isThptPromptContext({
    courseCode: selectedCourse?.code,
    courseSchool: selectedCourse?.school,
  });

  useEffect(() => {
    if (!isEnglishCourse || isEditing) return;
    if (isThptCourse && !hasThptEnglishParts(englishParts)) {
      setEnglishParts({ ...DEFAULT_THPT_ENGLISH_PARTS });
      setTimeLimit(50);
    } else if (!isThptCourse && hasThptEnglishParts(englishParts)) {
      const hasPet = ENGLISH_PART_CONFIGS.some((cfg) => Number(englishParts[cfg.key]) > 0);
      if (!hasPet) {
        setEnglishParts({ ...DEFAULT_ENGLISH_PARTS });
      }
    }
  }, [isEnglishCourse, isThptCourse, isEditing, englishParts]);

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
          const mammoth = (await import('mammoth')).default;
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
        courseSchool: selectedCourse?.school,
        topic: topic.trim() || title.trim(),
        quizFormat: isEnglishCourse ? 'mcq_only' : quizFormat,
        mcqCount: isEnglishCourse ? undefined : mcqPartCount,
        trueFalseCount: isEnglishCourse ? undefined : tfQuestionCount,
        shortAnswerCount: isEnglishCourse ? undefined : shortAnswerPartCount,
        multiSelectCount: isEnglishCourse ? undefined : multiSelectPartCount,
        dropdownMatchCount: isEnglishCourse ? undefined : dropdownMatchPartCount,
        tfSubItemCount: !isEnglishCourse && isEducationPsychCourse ? tfSubItemCount : 4,
        englishParts: isEnglishCourse ? scopedEnglishParts : undefined,
        textContent: combinedTextContent,
        files: binaryFiles.map((f) => ({
          name: f.name,
          mimeType: f.mimeType,
          base64: f.base64!,
        })),
        questionCount: isEnglishCourse
          ? englishTotalQuestions
          : quizFormat === 'mixed_gdpt_2025'
            ? Math.max(
                1,
                mcqPartCount +
                  tfQuestionCount +
                  shortAnswerPartCount +
                  multiSelectPartCount +
                  dropdownMatchPartCount,
              )
            : quizFormat === 'true_false_only'
              ? tfQuestionCount
              : quizFormat === 'short_answer_only'
                ? shortAnswerPartCount
                : questionCount,
        difficulty,
        customDifficultyRatios: difficulty === 'custom' ? customDifficultyRatios : undefined,
        purpose: quizPurpose,
        language: quizLanguage,
        gradeLevel: isThptCourse ? gradeLevel : null,
      }, {
        onBatchProgress: setAiBatchProgress,
      });

      pushDiscreteUndoCheckpoint();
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
      setAiBatchProgress(null);
    }
  };

  const activeEnglishConfigs = isThptCourse ? THPT_ENGLISH_PART_CONFIGS : ENGLISH_PART_CONFIGS;

  const scopedEnglishParts = useMemo(() => {
    const out: EnglishPartsSelection = {};
    for (const cfg of activeEnglishConfigs) {
      const val = Number(englishParts[cfg.key]);
      if (Number.isFinite(val) && val > 0) {
        out[cfg.key] = Math.min(cfg.maxCount, Math.max(1, Math.round(val)));
      }
    }
    return out;
  }, [activeEnglishConfigs, englishParts]);

  const activeEnglishPartsCount = useMemo(
    () =>
      activeEnglishConfigs.filter((cfg) => {
        const val = Number(scopedEnglishParts[cfg.key]);
        return Number.isFinite(val) && val > 0;
      }).length,
    [activeEnglishConfigs, scopedEnglishParts],
  );

  const englishTotalQuestions = useMemo(
    () => Math.max(1, getEnglishPartsTotal(scopedEnglishParts, isThptCourse ? 'thpt' : 'pet')),
    [scopedEnglishParts, isThptCourse],
  );

  const handleToggleEnglishPart = (key: EnglishPartKey) => {
    const cfg = ALL_ENGLISH_PART_CONFIGS.find((c) => c.key === key);
    if (!cfg) return;
    setEnglishParts((prev) => {
      const current = Number(prev[key]);
      const isActive = Number.isFinite(current) && current > 0;
      if (isActive) {
        const remainingCount = activeEnglishConfigs.filter((c) => {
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
    const cfg = ALL_ENGLISH_PART_CONFIGS.find((c) => c.key === key);
    if (!cfg) return;
    const clamped = Number.isFinite(rawValue)
      ? Math.min(cfg.maxCount, Math.max(1, Math.round(rawValue)))
      : 1;
    setEnglishParts((prev) => ({
      ...prev,
      [key]: clamped,
    }));
  };

  const handleApplyThptEnglishPreset = () => {
    setEnglishParts({ ...DEFAULT_THPT_ENGLISH_PARTS });
    setTimeLimit(50);
  };

  const totalRequestedQuestions = isEnglishCourse
    ? englishTotalQuestions
    : quizFormat === 'mixed_gdpt_2025'
      ? Math.max(
          1,
          mcqPartCount +
            tfQuestionCount +
            shortAnswerPartCount +
            multiSelectPartCount +
            dropdownMatchPartCount,
        )
      : quizFormat === 'true_false_only'
        ? tfQuestionCount
        : quizFormat === 'short_answer_only'
          ? shortAnswerPartCount
          : questionCount;

  const promptParams = {
    courseName: selectedCourseName,
    courseCode: selectedCourse?.code,
    courseCategory: selectedCourse?.category,
    courseSchool: selectedCourse?.school,
    topic: topic.trim() || title.trim() || selectedCourseName,
    quizFormat: isEnglishCourse ? ('mcq_only' as const) : quizFormat,
    mcqCount: isEnglishCourse ? undefined : mcqPartCount,
    trueFalseCount: isEnglishCourse ? undefined : tfQuestionCount,
    shortAnswerCount: isEnglishCourse ? undefined : shortAnswerPartCount,
    multiSelectCount: isEnglishCourse ? undefined : multiSelectPartCount,
    dropdownMatchCount: isEnglishCourse ? undefined : dropdownMatchPartCount,
    tfSubItemCount: !isEnglishCourse && isEducationPsychCourse ? tfSubItemCount : (4 as const),
    englishParts: isEnglishCourse ? scopedEnglishParts : undefined,
    textContent: combinedTextContent,
    attachedFileNames: binaryFiles.map((f) => f.name),
    questionCount: totalRequestedQuestions,
    difficulty,
    customDifficultyRatios: difficulty === 'custom' ? customDifficultyRatios : undefined,
    purpose: quizPurpose,
    language: quizLanguage,
    gradeLevel: isThptCourse ? gradeLevel : null,
  };

  const promptText = buildCopyPastePrompt(promptParams);
  const convertPromptText = buildConvertRawQuizPrompt({
    courseName: selectedCourse?.name,
    courseCode: selectedCourse?.code,
    courseCategory: selectedCourse?.category,
    language: quizLanguage,
    hasAnswers: convertHasAnswers,
    explanationMode: convertExplanationMode,
  });
  const promptBatches = planQuizBatches(promptParams);
  const batchPrompts =
    promptBatches.length > 1
      ? promptBatches.map((b) => buildCopyPastePrompt(applyBatchToQuizParams(promptParams, b)))
      : [];

  const handleCopyPrompt = () => {
    recordRecentCourse(courseId);
    recordHistory({ topic, title, description });
    const textToCopy =
      activeTab === 'prompt' && promptMode === 'convert' ? convertPromptText : promptText;
    navigator.clipboard.writeText(textToCopy);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  const handleCopyBatchPrompt = (text: string) => {
    recordRecentCourse(courseId);
    recordHistory({ topic, title, description });
    navigator.clipboard.writeText(text);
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
      const balancedParsed = rebalanceMcqCorrectIndices(parsed);
      pushDiscreteUndoCheckpoint();
      const nextQuestions = [...questions, ...balancedParsed];
      setQuestions(nextQuestions);
      const detectedIssues = lintQuizDraftDetailed({
        title,
        courseId,
        questions: nextQuestions,
        visibility,
      });
      if (detectedIssues.length > 0) {
        setLintIssues(detectedIssues);
        setInspectIssuesMode(true);
      } else {
        setLintIssues(null);
      }
      if (!overrideRaw) setRawJsonInput('');
      setAiStatus(`Đã nhập thành công ${balancedParsed.length} câu hỏi từ JSON!`);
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

  const handleRunQuizLint = (
    overrideQuestions: DraftQuestion[] = questions,
    overrideTitle: string = title,
    overrideCourseId: string = courseId,
  ) => {
    const baseIssues = lintQuizDraftDetailed({
      title: overrideTitle,
      courseId: overrideCourseId,
      questions: overrideQuestions,
      visibility,
    });
    const mod = moderateQuizForPublish({
      title: overrideTitle,
      description,
      questions: overrideQuestions,
      visibility,
    });
    const merged: QuizTroubleshootIssue[] = [...baseIssues];
    mod.issues.forEach((mIssue, mIdx) => {
      const mTempId = mIssue.tempId || 'quiz';
      const alreadyListed = merged.some(
        (b) =>
          b.tempId === mTempId &&
          (b.message === mIssue.message ||
            (mIssue.category === 'structure' &&
              (b.kind === 'latex' || b.kind === 'duplicate_option' || b.kind === 'structure'))),
      );
      if (!alreadyListed) {
        merged.push({
          id: `mod-${mTempId}-${mIdx}`,
          tempId: mTempId,
          qIndex: Math.max(0, (mIssue.questionNumber ?? 1) - 1),
          severity: mIssue.category === 'structure' ? 'error' : 'warning',
          kind: mIssue.category === 'structure' ? 'structure' : 'metadata',
          message: mIssue.message,
        });
      }
    });
    merged.sort((a, b) => {
      if (a.severity !== b.severity) return a.severity === 'error' ? -1 : 1;
      return a.qIndex - b.qIndex;
    });
    setLintIssues(merged);
  };

  const handleAutoFixQuizSafe = (targetTempId?: string) => {
    pushDiscreteUndoCheckpoint();
    const { questions: fixedQuestions, fixCount } = autoFixQuizQuestionsSafe(
      questions,
      targetTempId,
    );
    if (fixCount === 0) {
      setAiStatus('Không còn lỗi cơ học nào có thể tự sửa an toàn.');
      return;
    }
    setQuestions(fixedQuestions);
    handleRunQuizLint(fixedQuestions);
    setAiStatus(
      `Đã tự sửa an toàn ${fixCount} lỗi định dạng (bấm Hoàn tác Ctrl+Z nếu muốn quay lại).`,
    );
  };

  const handleRemoveDuplicateQuizQuestion = (issue: QuizTroubleshootIssue) => {
    if (
      !window.confirm(
        `Xóa Câu ${issue.qIndex + 1} bị trùng lặp? Bạn vẫn có thể bấm Hoàn tác (Ctrl+Z) nếu đổi ý.`,
      )
    ) {
      return;
    }
    pushDiscreteUndoCheckpoint();
    const nextQuestions = questions.filter((q) => q.tempId !== issue.tempId);
    setQuestions(nextQuestions);
    handleRunQuizLint(nextQuestions);
    setAiStatus(`Đã xóa Câu ${issue.qIndex + 1} bị trùng (có thể bấm Hoàn tác Ctrl+Z).`);
  };

  const handleJumpAndFocusIssue = (issue: QuizTroubleshootIssue) => {
    setInspectIssuesMode(true);
    if (issue.tempId === 'quiz') {
      const targetSelector =
        issue.targetField === 'title' ? '[data-quiz-field="title"]' : '#quiz-metadata-card';
      const el = document.querySelector<HTMLElement>(targetSelector);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (issue.targetField === 'title') {
        setTimeout(() => el?.focus({ preventScroll: true }), 120);
      }
      return;
    }
    setCollapsedIds((prev) => ({ ...prev, [issue.tempId]: false }));
    requestAnimationFrame(() => {
      setTimeout(() => {
        const card = document.getElementById(`draft-q-${issue.tempId}`);
        card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (issue.targetField && card) {
          const fieldEl = card.querySelector<HTMLElement>(
            `[data-field="${issue.targetField}"]`,
          );
          fieldEl?.focus({ preventScroll: true });
        }
      }, 70);
    });
  };

  const handleCopyQuizIssueForAI = (issue: QuizTroubleshootIssue) => {
    const qItem = questions.find((q) => q.tempId === issue.tempId);
    if (!qItem) return;
    const text = formatQuizIssuePromptForAI(qItem, issue.qIndex, issue);
    navigator.clipboard.writeText(text);
    setCopiedIssuePromptId(issue.id);
    window.setTimeout(() => {
      setCopiedIssuePromptId((curr) => (curr === issue.id ? null : curr));
    }, 1800);
  };

  const lintHighlightsByTempId = useMemo(() => {
    const map = new Map<string, { hasIssue: boolean; optionWarnings: Record<number, string> }>();
    if (!inspectIssuesMode || !lintIssues || lintIssues.length === 0) return map;

    for (const issue of lintIssues) {
      if (!issue.tempId || issue.tempId === 'quiz') continue;
      const entry = map.get(issue.tempId) ?? { hasIssue: true, optionWarnings: {} };
      entry.hasIssue = true;

      const cleanMsg = issue.message.replace(/^Câu\s+\d+\s*:\s*/i, '');
      if (
        typeof issue.optionIndex === 'number' &&
        issue.optionIndex >= 0 &&
        issue.optionIndex < 10 &&
        !entry.optionWarnings[issue.optionIndex]
      ) {
        entry.optionWarnings[issue.optionIndex] = cleanMsg;
      }
      const optMatches = [...issue.message.matchAll(/Phương\s+án\s+([A-F])\b/gi)];
      for (const m of optMatches) {
        const idx = m[1].toUpperCase().charCodeAt(0) - 65;
        if (idx >= 0 && idx < 6 && !entry.optionWarnings[idx]) {
          entry.optionWarnings[idx] = cleanMsg;
        }
      }
      const tfMatches = [...issue.message.matchAll(/(?:Ý|Mệnh\s+đề)\s+([a-j])\)?/gi)];
      for (const m of tfMatches) {
        const idx = m[1].toLowerCase().charCodeAt(0) - 97;
        if (idx >= 0 && idx < 10 && !entry.optionWarnings[idx]) {
          entry.optionWarnings[idx] = cleanMsg;
        }
      }
      map.set(issue.tempId, entry);
    }
    return map;
  }, [inspectIssuesMode, lintIssues]);

  const questionSummary = useMemo(() => {
    let mcq = 0;
    let multiSelect = 0;
    let tf = 0;
    let short = 0;
    let dropdown = 0;
    let totalWeight = 0;
    for (const q of questions) {
      if (q.question_type === 'true_false') tf += 1;
      else if (q.question_type === 'short_answer') short += 1;
      else if (q.question_type === 'multi_select') multiSelect += 1;
      else if (q.question_type === 'dropdown_match') dropdown += 1;
      else mcq += 1;
      const isMatrixTheoryCourse = isMatrixTheoryCourseContext({
        courseCode: selectedCourse?.code,
        courseName: selectedCourseName,
        title,
      });
      totalWeight +=
        q.question_type === 'short_answer' && isMatrixTheoryCourse
          ? 2
          : getQuestionMaxWeight({
              question_type: q.question_type,
              options: q.options,
            });
    }
    return { total: questions.length, mcq, multiSelect, tf, short, dropdown, totalWeight };
  }, [questions, selectedCourse?.code, selectedCourseName, title]);

  const allCollapsed = useMemo(
    () => questions.length > 0 && questions.every((q) => Boolean(collapsedIds[q.tempId])),
    [questions, collapsedIds],
  );

  const handleToggleCollapseAll = () => {
    if (allCollapsed) {
      setCollapsedIds({});
      return;
    }
    const next: Record<string, boolean> = {};
    questions.forEach((q) => {
      next[q.tempId] = true;
    });
    setCollapsedIds(next);
  };

  const handleMoveQuestion = (qIdx: number, direction: -1 | 1) => {
    const targetIdx = qIdx + direction;
    if (targetIdx < 0 || targetIdx >= questions.length) return;
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) => {
      const next = [...prev];
      [next[qIdx], next[targetIdx]] = [next[targetIdx], next[qIdx]];
      return next;
    });
  };

  const handleBalanceMcqAnswers = () => {
    const { questions: balanced, counts, changedCount, mcqCount } =
      balanceMcqAnswerPositions(questions);
    if (mcqCount === 0) {
      setError('Chưa có câu 4 lựa chọn (MCQ) nào để đảo đều đáp án.');
      return;
    }
    pushDiscreteUndoCheckpoint();
    setQuestions(balanced);
    setError('');
    setAiStatus(
      `Đã đảo đều ${mcqCount} câu MCQ (cập nhật ${changedCount} câu) • Phân bổ A:${counts[0]} / B:${counts[1]} / C:${counts[2]} / D:${counts[3]}`,
    );
  };

  const handleSmartPasteImport = (parsed: DraftQuestion[], mode: 'append' | 'replace') => {
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) => (mode === 'replace' ? parsed : [...prev, ...parsed]));
    setError('');
    setAiStatus(`Đã nạp ${parsed.length} câu hỏi từ văn bản thô (không tốn quota AI).`);
  };

  const handleImportFromQuiz = (picked: DraftQuestion[]) => {
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) => [...prev, ...picked]);
    setError('');
    setAiStatus(`Đã thêm ${picked.length} câu hỏi từ bộ đề có sẵn.`);
  };

  const handleDuplicateQuestion = (qIdx: number) => {
    const src = questions[qIdx];
    if (!src) return;
    pushDiscreteUndoCheckpoint();
    const newTempId = crypto.randomUUID();
    const cloned: DraftQuestion = {
      ...src,
      tempId: newTempId,
      options: [...src.options],
      correct_indices: src.correct_indices ? [...src.correct_indices] : undefined,
      tf_answers: src.tf_answers ? [...src.tf_answers] : undefined,
      short_answers: src.short_answers ? [...src.short_answers] : undefined,
      match_items: src.match_items
        ? src.match_items.map((m) => ({ ...m, choices: [...m.choices] }))
        : undefined,
    };
    setQuestions((prev) => {
      const next = [...prev];
      next.splice(qIdx + 1, 0, cloned);
      return next;
    });
    requestAnimationFrame(() => {
      document.getElementById(`draft-q-${newTempId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    });
  };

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
      const preserved = preserveQuestionTempIdsOnBulkApply(questions, normalized);
      pushDiscreteUndoCheckpoint();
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
      pushDiscreteUndoCheckpoint();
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
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) => [
      ...prev,
      {
        tempId: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        question_type: type,
        passage: '',
        content: '',
        options:
          type === 'short_answer' || type === 'dropdown_match' ? [] : ['', '', '', ''],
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
      },
    ]);
  };

  const updateTrueFalseAnswer = (qIdx: number, subIdx: number, val: boolean) => {
    pushDiscreteUndoCheckpoint();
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
    pushDiscreteUndoCheckpoint();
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
    pushDiscreteUndoCheckpoint();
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
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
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
    pushDiscreteUndoCheckpoint();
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
    pushDiscreteUndoCheckpoint();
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
    const isDiscretePatch =
      'correct_index' in patch ||
      'correct_indices' in patch ||
      'difficulty' in patch ||
      'image_url' in patch ||
      ('options' in patch &&
        Array.isArray(patch.options) &&
        patch.options.length !== questions[idx]?.options.length);
    if (isDiscretePatch) {
      pushDiscreteUndoCheckpoint();
    }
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
    setModerationBanner(null);
    setSaving(true);
    const cleanTitle = title.trim().normalize('NFC');
    const cleanDescription = description.trim().normalize('NFC');

    let effectiveVisibility = visibility;
    let downgradedModeration: { reason: string; issues: ModerationIssue[] } | null = null;
    if (visibility === 'public' || visibility === 'unlisted') {
      const moderation = moderateQuizForPublish({
        title: cleanTitle,
        description: cleanDescription,
        questions,
        visibility,
      });
      if (!moderation.passed) {
        effectiveVisibility = 'private';
        setVisibility('private');
        downgradedModeration = {
          reason:
            moderation.autoPrivatelySavedReason ||
            'Bộ đề đã được tự động chuyển về Riêng tư vì có vấn đề cần rà soát.',
          issues: moderation.issues,
        };
      }
    }

    try {
      // Validate and prepare all question rows BEFORE inserting/updating quizzes
      // so validation errors never leave an orphan 0-question quiz behind.
      const preparedQuestionRows = questions.map((q, idx) => {
        const isTf = q.question_type === 'true_false';
        const isShort = q.question_type === 'short_answer';
        const isMulti = q.question_type === 'multi_select';
        const isDropdown = q.question_type === 'dropdown_match';
        if (isShort) {
          const cleanShorts = getNormalizedShortAnswers({ short_answers: q.short_answers });
          if (cleanShorts.length === 0) {
            throw new Error(`Câu ${idx + 1} (Trả lời ngắn): vui lòng nhập ít nhất 1 đáp án chuẩn.`);
          }
          return {
            question_type: 'short_answer',
            passage: (q.passage?.trim() || '').normalize('NFC'),
            content: (q.content.trim() || `Câu hỏi ${idx + 1}`).normalize('NFC'),
            options: [],
            correct_index: 0,
            correct_indices: null,
            tf_answers: null,
            short_answers: cleanShorts,
            match_items: null,
            explanation: q.explanation.trim().normalize('NFC'),
            difficulty: q.difficulty,
            image_url: (() => {
              const trimmed = q.image_url?.trim() || null;
              if (trimmed && /^data:image\//i.test(trimmed)) {
                throw new Error(`Câu ${idx + 1}: không hỗ trợ lưu ảnh dạng base64 trực tiếp; vui lòng dán link URL ảnh ngoài để tránh nặng dữ liệu.`);
              }
              return trimmed;
            })(),
            order_index: idx,
          };
        }
        if (isDropdown) {
          const cleanItems = getNormalizedMatchItems({ match_items: q.match_items }).map((m) => ({
            label: m.label.normalize('NFC'),
            choices: m.choices.map((c) => c.normalize('NFC')),
            answer: m.answer.normalize('NFC'),
          }));
          if (
            cleanItems.length < 2 ||
            cleanItems.some((m) => !m.label || m.choices.length < 2 || !m.choices.includes(m.answer))
          ) {
            throw new Error(
              `Câu ${idx + 1} (Dropdown): cần ít nhất 2 dòng hợp lệ, mỗi dòng có nhãn, ≥ 2 lựa chọn và đáp án nằm trong lựa chọn.`,
            );
          }
          return {
            question_type: 'dropdown_match',
            passage: (q.passage?.trim() || '').normalize('NFC'),
            content: (q.content.trim() || `Câu hỏi ${idx + 1}`).normalize('NFC'),
            options: [],
            correct_index: 0,
            correct_indices: null,
            tf_answers: null,
            short_answers: null,
            match_items: cleanItems,
            explanation: q.explanation.trim().normalize('NFC'),
            difficulty: q.difficulty,
            image_url: (() => {
              const trimmed = q.image_url?.trim() || null;
              if (trimmed && /^data:image\//i.test(trimmed)) {
                throw new Error(`Câu ${idx + 1}: không hỗ trợ lưu ảnh dạng base64 trực tiếp; vui lòng dán link URL ảnh ngoài để tránh nặng dữ liệu.`);
              }
              return trimmed;
            })(),
            order_index: idx,
          };
        }
        const cleanOpts = q.options.map((o, oi) =>
          (
            o.trim() ||
            (isTf ? `Nhận định ${getTrueFalseSubLabel(oi)})` : `Phương án ${oi + 1}`)
          ).normalize('NFC'),
        );
        const cleanCorrectIndices = isMulti
          ? getNormalizedCorrectIndices({
              correct_indices: q.correct_indices,
              options: cleanOpts,
            })
          : null;
        if (isMulti && (!cleanCorrectIndices || cleanCorrectIndices.length === 0)) {
          throw new Error(`Câu ${idx + 1} (Chọn nhiều): vui lòng chọn ít nhất 1 đáp án đúng.`);
        }
        return {
          question_type: isTf ? 'true_false' : isMulti ? 'multi_select' : 'mcq',
          passage: (q.passage?.trim() || '').normalize('NFC'),
          content: (q.content.trim() || `Câu hỏi ${idx + 1}`).normalize('NFC'),
          options: cleanOpts,
          correct_index: isTf ? 0 : isMulti ? (cleanCorrectIndices?.[0] ?? 0) : q.correct_index,
          correct_indices: isMulti ? cleanCorrectIndices : null,
          tf_answers: isTf
            ? getNormalizedTrueFalseAnswers({ tf_answers: q.tf_answers, options: cleanOpts })
            : null,
          short_answers: null,
          match_items: null,
          explanation: q.explanation.trim().normalize('NFC'),
          difficulty: q.difficulty,
          image_url: (() => {
            const trimmed = q.image_url?.trim() || null;
            if (trimmed && /^data:image\//i.test(trimmed)) {
              throw new Error(`Câu ${idx + 1}: không hỗ trợ lưu ảnh dạng base64 trực tiếp; vui lòng dán link URL ảnh ngoài để tránh nặng dữ liệu.`);
            }
            return trimmed;
          })(),
          order_index: idx,
        };
      });

      let savedQuizId = quizId;
      let newlyCreatedQuizId: string | null = null;
      let existingQuestionIdSet = new Set<string>();
      const useCfPrimary = isCfPrimaryActive();

      if (useCfPrimary) {
        const cfResult = await cfContent.saveQuizWithQuestions({
          quiz: {
            ...(isEditing && quizId ? { id: quizId } : {}),
            course_id: courseId || null,
            title: cleanTitle,
            description: cleanDescription,
            visibility: effectiveVisibility,
            difficulty: quizDifficulty,
            language: quizLanguage,
            purpose: quizPurpose,
            grade_level: isThptCourse ? gradeLevel : null,
            is_archived: isArchived,
            ...(isEditing ? {} : { share_code: makeShareCode() }),
            time_limit_minutes: timeLimit,
            shuffle_questions: shuffleQuestions,
            shuffle_options: shuffleOptions,
            source_type: activeTab === 'ai' ? 'ai' : activeTab === 'prompt' ? 'prompt' : 'manual',
          },
          questions: preparedQuestionRows.map((row, idx) => ({
            ...row,
            id: questions[idx]?.tempId,
          })),
        });
        savedQuizId = cfResult.id;
      } else {
        try {
          if (isEditing && quizId) {
            const { error: uErr } = await supabase
              .from('quizzes')
              .update({
                course_id: courseId || null,
                title: cleanTitle,
                description: cleanDescription,
                visibility: effectiveVisibility,
                difficulty: quizDifficulty,
                language: quizLanguage,
                purpose: quizPurpose,
                grade_level: isThptCourse ? gradeLevel : null,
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
                visibility: effectiveVisibility,
                difficulty: quizDifficulty,
                language: quizLanguage,
                purpose: quizPurpose,
                grade_level: isThptCourse ? gradeLevel : null,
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
            newlyCreatedQuizId = created.id;
          }

          const rows = preparedQuestionRows.map((row) => ({
            quiz_id: savedQuizId!,
            ...row,
          }));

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
        } catch (persistErr) {
          if (newlyCreatedQuizId) {
            try {
              await supabase.from('quizzes').delete().eq('id', newlyCreatedQuizId);
            } catch {
              // ignore rollback cleanup failure so original error is surfaced
            }
          }
          throw persistErr;
        }
      }

      justPublishedRef.current = true;
      if (!isEditing) {
        recordRecentCourse(courseId);
        recordHistory({ title, topic, description });
        try {
          localStorage.removeItem(CREATE_DRAFT_KEY);
        } catch {
          // ignore
        }
      } else if (quizId) {
        clearEditDraft(quizId);
        setHasRestoredEditDraft(false);
        setEditBaselineSnapshot(currentEditSnapshot);
        editServerBaselineRef.current = cloneQuizSnapshot(currentEditorSnapshotObj);
      }

      invalidateCache('quizzes:');
      invalidateCache('courses:material-counts');
      invalidateCache('omr:');
      invalidateCache('leaderboard:');
      invalidateCache('dashboard:');
      if (!useCfPrimary) {
        syncRecordToD1('quizzes', savedQuizId);
      }

      if (isAdminEditingOther && savedQuizId) {
        await sendAdminEditNotification({
          ownerId: originalAuthorId,
          adminUserId: user?.id,
          targetType: 'quiz',
          targetId: savedQuizId,
          targetTitle: cleanTitle,
          editNote: adminEditNote,
          quizId: savedQuizId,
        });
      }

      if (downgradedModeration) {
        setModerationBanner({
          ...downgradedModeration,
          savedQuizId,
        });
        return;
      }

      navigate(`/quiz/${savedQuizId}`);
    } catch (err) {
      let msg = 'Có lỗi khi lưu bộ đề vào Supabase.';
      if (err instanceof Error && err.message) {
        msg = err.message;
      } else if (err && typeof err === 'object') {
        const pgErr = err as { message?: unknown; details?: unknown; hint?: unknown };
        const parts = [
          typeof pgErr.message === 'string' ? pgErr.message.trim() : '',
          typeof pgErr.details === 'string' ? pgErr.details.trim() : '',
          typeof pgErr.hint === 'string' ? pgErr.hint.trim() : '',
        ].filter(Boolean);
        if (parts.length > 0) {
          msg = parts.join(' — ');
        }
      }
      setError(msg);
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

  useEffect(() => {
    if (!showVideoGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowVideoGuide(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showVideoGuide]);

  const canUndo = undoCount > 0 || hasUncommittedTyping;
  const canRedo = redoCount > 0;

  if (creatorMode === 'note' && !isEditing) {
    return (
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <div className="flex justify-center">
          <LiquidSegmentedTabs
            justify="center"
            value={creatorMode}
            onChange={handleSwitchCreatorMode}
            items={[
              { id: 'quiz', label: '📝 Soạn Bộ đề thi' },
              { id: 'note', label: '📖 Chia sẻ Lý thuyết' },
            ]}
          />
        </div>

        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
              {urlNoteId ? 'Chỉnh Sửa Tài Liệu Lý Thuyết' : 'Chia Sẻ & AI Tóm Tắt Lý Thuyết'}
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Tạo 1 lần từ giáo trình/slide hoặc prompt → Lưu lên Kho Lý thuyết để cả lớp ôn nhanh
            </p>
          </div>
          <div className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs sm:self-auto dark:border-slate-800 dark:bg-slate-900">
            <KeyRound
              className={`h-4 w-4 ${personalKeyPresent ? 'text-emerald-500' : 'text-indigo-500'}`}
            />
            <span>
              {personalKeyPresent
                ? 'Đang dùng Gemini Key cá nhân'
                : 'Đang dùng AI chung (hoặc nhập key riêng ở Cài đặt)'}
            </span>
          </div>
        </div>

        <StudyNoteEditorPanel
          noteId={urlNoteId}
          courses={trackCreateCourses}
          allCourses={trackCreateCourses}
          recentCourses={recentCourses}
          customCoursesCount={customCoursesCount}
          onRecordRecentCourse={recordRecentCourse}
          onCourseCreated={(created) => {
            setAllCourses((prev) => [...prev, created]);
            invalidateCache('courses:');
          }}
          initialCourseId={urlCourseId || courseId}
          onBusyChange={setNotePanelBusy}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      {!isEditing && (
        <div className="flex justify-center">
          <LiquidSegmentedTabs
            justify="center"
            value={creatorMode}
            onChange={handleSwitchCreatorMode}
            items={[
              { id: 'quiz', label: '📝 Soạn Bộ đề thi' },
              { id: 'note', label: '📖 Chia sẻ Lý thuyết' },
            ]}
          />
        </div>
      )}

      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
            {isEditing ? 'Chỉnh Sửa Bộ Đề' : 'Soạn Bộ Đề Trắc Nghiệm Mới'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Tạo 1 lần từ tài liệu hoặc prompt → Lưu vĩnh viễn → Cả lớp thi thử & ôn câu sai miễn phí
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowVideoGuide(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-900/50"
          >
            <PlayCircle className="h-4 w-4 shrink-0" />
            Xem video hướng dẫn
          </button>
          <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
            <KeyRound className={`h-4 w-4 ${personalKeyPresent ? 'text-emerald-500' : 'text-indigo-500'}`} />
            <span>
              {personalKeyPresent
                ? 'Đang dùng Gemini Key cá nhân'
                : 'Đang dùng AI chung (hoặc nhập key riêng ở Cài đặt)'}
            </span>
          </div>
        </div>
      </div>

      {/* Conflict-safe banner when coming from Wrong Bank while local draft exists */}
      {pendingPrefill && pendingPrefill.prefillQuestions && (
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-indigo-300 bg-indigo-50/90 p-4 text-xs text-indigo-950 sm:flex-row sm:items-center dark:border-indigo-800/70 dark:bg-indigo-950/35 dark:text-indigo-100">
          <div className="space-y-0.5">
            <div className="font-extrabold">
              Phát hiện bản nháp cũ đang soạn dở ({questions.length} câu)
            </div>
            <p className="text-indigo-800/90 dark:text-indigo-200/90">
              Bạn vừa chọn tạo bộ đề từ Ngân hàng câu sai ({pendingPrefill.prefillQuestions.length} câu). Chọn cách xử lý để không làm mất nháp cũ:
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (pendingPrefill.prefillTitle) setTitle(pendingPrefill.prefillTitle);
                if (pendingPrefill.prefillCourseId) setCourseId(pendingPrefill.prefillCourseId);
                if (pendingPrefill.prefillVisibility) setVisibility(pendingPrefill.prefillVisibility);
                setQuestions(pendingPrefill.prefillQuestions || []);
                setActiveTab('manual');
                setPendingPrefill(null);
              }}
              className="rounded-xl bg-indigo-600 px-3 py-1.5 font-bold text-white transition hover:bg-indigo-700"
            >
              Thay thế nháp ({pendingPrefill.prefillQuestions.length} câu)
            </button>
            <button
              type="button"
              onClick={() => {
                setQuestions((prev) => [...prev, ...(pendingPrefill.prefillQuestions || [])]);
                setActiveTab('manual');
                setPendingPrefill(null);
              }}
              className="rounded-xl border border-indigo-300 bg-white px-3 py-1.5 font-bold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-700 dark:bg-slate-900 dark:text-indigo-200"
            >
              Nối thêm vào nháp
            </button>
            <button
              type="button"
              onClick={() => setPendingPrefill(null)}
              className="rounded-xl px-2.5 py-1.5 font-semibold text-slate-500 hover:bg-slate-200/60 dark:text-slate-400"
            >
              Bỏ qua
            </button>
          </div>
        </div>
      )}

      {/* Admin Editing Banner */}
      {isAdminEditingOther && (
        <div className="space-y-2.5 rounded-2xl border border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-100">
          <div className="flex items-center gap-2 font-extrabold">
            <ShieldCheck className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              Đang chỉnh sửa với quyền Admin — Chủ sở hữu gốc vẫn được giữ nguyên và sẽ nhận thông báo khi bạn lưu.
            </span>
          </div>
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
            <label className="shrink-0 font-bold text-amber-900 dark:text-amber-200">
              Lý do / Ghi chú gửi tác giả:
            </label>
            <input
              type="text"
              value={adminEditNote}
              onChange={(e) => setAdminEditNote(e.target.value)}
              placeholder={DEFAULT_ADMIN_EDIT_NOTE}
              maxLength={240}
              className="w-full rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-amber-500 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
      )}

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
                        {!isOpen && rep.resolution_note && (
                          <p className="rounded-lg bg-emerald-50/90 px-2.5 py-1.5 text-xs font-medium text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                            Phản hồi đã gửi: {rep.resolution_note}
                          </p>
                        )}
                        {isOpen && (
                          <div className="pt-1">
                            <input
                              type="text"
                              maxLength={280}
                              value={reportResolutionNotes[rep.id] ?? ''}
                              onChange={(e) =>
                                setReportResolutionNotes((prev) => ({
                                  ...prev,
                                  [rep.id]: e.target.value,
                                }))
                              }
                              placeholder="Lời nhắn gửi người báo lỗi (VD: Đã sửa sang C / Giải thích thêm...)"
                              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                            />
                          </div>
                        )}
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
      <div
        id="quiz-metadata-card"
        className="hnue-glass-surface hnue-spotlight-card grid gap-4 rounded-2xl border border-slate-200 bg-white/95 p-5 sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-900/95"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 sm:col-span-12 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              Thông tin & cấu hình bộ đề
            </span>
            {lastLocalSavedAt && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                Đã tự động lưu nháp lúc {lastLocalSavedAt}
              </span>
            )}
          </div>
          {isEditing ? (
            (hasRestoredEditDraft ||
              Boolean(editBaselineSnapshot && currentEditSnapshot !== editBaselineSnapshot)) && (
              <button
                type="button"
                onClick={handleRestoreEditBaseline}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 transition hover:border-amber-300 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-900/50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Bỏ nháp / Khôi phục bản gốc
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={handleResetDraft}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-rose-900/60 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Bỏ nháp / Làm lại
            </button>
          )}
        </div>

        {/* LEFT COLUMN: Thông tin & Học phần */}
        <div className="min-w-0 space-y-4 sm:col-span-6">
          <div className="text-xs font-extrabold tracking-wide text-slate-800 dark:text-slate-200">
            Thông tin &amp; Học phần
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Tên bộ đề *
            </label>
            <input
              type="text"
              data-quiz-field="title"
              list={!isEditing ? 'hnue-title-history' : undefined}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="VD: Ôn tập Chương 3 - Cân bằng axit bazơ (Hóa phân tích)"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
            />
            {renderHistoryChips(history.titles, setTitle)}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="min-w-0 sm:col-span-8">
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
              <SearchableCombobox
                value={(() => {
                  const selected = courses.find((c) => c.id === courseId);
                  return selected ? (selected.code ? `${selected.code} — ${selected.name}` : selected.name) : '';
                })()}
                onChange={(label) => {
                  const found = courses.find(
                    (c) => (c.code ? `${c.code} — ${c.name}` : c.name) === label,
                  );
                  if (found) handleSelectCourse(found.id);
                }}
                options={groupCoursesByCategory(trackCreateCourses)
                  .flatMap((g) => g.items)
                  .map((c) => ({
                    name: c.code ? `${c.code} — ${c.name}` : c.name,
                    abbr: c.code,
                  }))}
                placeholder="Chọn học phần..."
                searchPlaceholder="Tìm mã hoặc tên học phần..."
                hideAnonymous
                allowClear={false}
                triggerClassName="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-300 bg-slate-50 py-2 pl-3 pr-8 text-left text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:bg-white love:text-rose-950"
              />
            </div>

            <div className="min-w-0 sm:col-span-4">
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Thời gian (phút)
              </label>
              <ClampedNumberInput
                min={5}
                max={240}
                value={timeLimit}
                fallbackValue={20}
                onChangeValue={setTimeLimit}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
              />
            </div>
          </div>

          {!isEditing && pinnedThptCourses.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-2.5 dark:border-emerald-800/50 dark:bg-emerald-950/25">
              <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                🎒 Chọn nhanh môn Ôn thi THPTQG:
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {pinnedThptCourses.map((c) => {
                  const color = getCourseColor(c.code, c.category);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleSelectCourse(c.id)}
                      title={`${c.code} — ${c.name}`}
                      className={`inline-flex max-w-[220px] items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${color.badge} hover:opacity-85`}
                    >
                      <span className="shrink-0 font-bold">{c.code}</span>
                      <span className="truncate opacity-90">{c.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {!isEditing && recentCourses.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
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
            <div className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/25">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-indigo-800 dark:text-indigo-200">
                  Thêm nhanh học phần (Tự chọn / Ngành & Trường khác)
                </span>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                    Đã tạo {customCoursesCount} học phần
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
                  className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 uppercase outline-none focus:border-indigo-500 sm:col-span-4 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                />
                <input
                  type="text"
                  maxLength={80}
                  value={quickCourseName}
                  onChange={(e) => setQuickCourseName(e.target.value)}
                  placeholder="Tên học phần * (VD: Sinh học phân tử)"
                  className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 sm:col-span-8 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                />
                <div className="min-w-0 sm:col-span-5">
                  <CustomSelect
                    value={quickCourseCat}
                    onChange={setQuickCourseCat}
                    options={COURSE_CATEGORIES.map((cat) => ({ value: cat, label: cat }))}
                    size="sm"
                    ariaLabel="Nhóm học phần"
                    triggerClassName="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 love:border-pink-200 love:bg-white love:text-rose-950"
                  />
                </div>
                <div className="flex min-w-0 gap-2 sm:col-span-7">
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
                    disabled={creatingQuickCourse}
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

          <div>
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
        </div>

        {/* RIGHT COLUMN: Cấu hình bộ đề & Tùy chọn */}
        <div className="min-w-0 space-y-3.5 border-t border-slate-100 pt-4 sm:col-span-6 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5 dark:border-slate-800">
          <div className="text-xs font-extrabold tracking-wide text-slate-800 dark:text-slate-200">
            Cấu hình bộ đề &amp; Tùy chọn
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Mức độ bộ đề
              </span>
              {isQuizDifficultyManualOverride ? (
                <button
                  type="button"
                  onClick={() => setIsQuizDifficultyManualOverride(false)}
                  className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Đang chỉnh tay • Tự động theo ma trận
                </button>
              ) : (
                <span className="block text-[11px] text-slate-400 dark:text-slate-500">
                  Tự động theo ma trận
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1.5 sm:min-w-[260px]">
              {QUIZ_DIFFICULTY_OPTIONS.map((opt) => {
                const active = quizDifficulty === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setIsQuizDifficultyManualOverride(true);
                      setQuizDifficulty(opt.value);
                    }}
                    className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold transition ${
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

          {isThptCourse && (
            <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Khối lớp (GDPT 2018)
                </span>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  Gắn nhãn &amp; đồng bộ phạm vi AI
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {GRADE_LEVEL_OPTIONS.map((opt) => {
                  const active = gradeLevel === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setGradeLevel(opt.value)}
                      className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold transition ${
                        active
                          ? 'border-emerald-500 bg-emerald-600 text-white shadow-xs'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            <div className="space-y-0.5">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Ngôn ngữ bộ đề
              </span>
              <span className="block text-[11px] text-slate-400 dark:text-slate-500">
                Hỗ trợ lớp chuyên ngành hệ K / Tiếng Anh
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:min-w-[230px]">
              {(
                [
                  { value: 'vi' as const, label: 'Tiếng Việt' },
                  { value: 'en' as const, label: '🌐 Tiếng Anh' },
                ] as const
              ).map((opt) => {
                const active = quizLanguage === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setQuizLanguage(opt.value)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                      active
                        ? opt.value === 'en'
                          ? 'border-sky-500 bg-sky-600 text-white shadow-xs'
                          : 'border-indigo-500 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Quyền chia sẻ
            </label>
            <CustomSelect<Visibility>
              value={visibility}
              onChange={setVisibility}
              ariaLabel="Quyền chia sẻ"
              options={[
                { value: 'public', label: 'Công khai (Cả lớp thấy)' },
                { value: 'unlisted', label: 'Chỉ ai có link / mã đề' },
                { value: 'private', label: 'Riêng tư (Chỉ mình tôi)' },
              ]}
              triggerClassName="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:bg-white love:text-rose-950"
            />
          </div>

          <div className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Tùy chọn trộn đề
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1.5">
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
                Đảo thứ tự đáp án khi thi
              </label>
            </div>
          </div>

          <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            <div className="space-y-0.5">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Trạng thái form đề
              </span>
              <span className="block text-[11px] text-slate-400 dark:text-slate-500">
                Đề lưu trữ sẽ ẩn khỏi danh sách mặc định để tránh nhầm với form mới nhất.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsArchived((v) => !v)}
              className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                isArchived
                  ? 'border-amber-500 bg-amber-50 text-amber-800 shadow-xs dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Archive className="h-3.5 w-3.5" />
              {isArchived ? 'Đang gắn mác: Form cũ / Lưu trữ' : 'Đề form cũ / Lưu trữ (Tắt)'}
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
        <AiGeneratorPanel
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          onOpenSmartPaste={() => setShowSmartPaste(true)}
          onOpenImportFromQuiz={() => setShowImportFromQuiz(true)}
          topic={topic}
          setTopic={setTopic}
          topicHistory={history.topics}
          renderHistoryChips={renderHistoryChips}
          isEnglishCourse={isEnglishCourse}
          isEducationPsychCourse={isEducationPsychCourse}
          isPhilosophyCourse={isPhilosophyCourse}
          isThptCourse={isThptCourse}
          courseName={selectedCourseName}
          courseCode={selectedCourse?.code}
          timeLimit={timeLimit}
          setTimeLimit={setTimeLimit}
          englishParts={scopedEnglishParts}
          activeEnglishPartsCount={activeEnglishPartsCount}
          englishTotalQuestions={englishTotalQuestions}
          onToggleEnglishPart={handleToggleEnglishPart}
          onChangeEnglishPartCount={handleChangeEnglishPartCount}
          onApplyThptEnglishPreset={handleApplyThptEnglishPreset}
          quizFormat={quizFormat}
          setQuizFormat={setQuizFormat}
          questionCount={questionCount}
          setQuestionCount={setQuestionCount}
          mcqPartCount={mcqPartCount}
          setMcqPartCount={setMcqPartCount}
          tfQuestionCount={tfQuestionCount}
          setTfQuestionCount={setTfQuestionCount}
          shortAnswerPartCount={shortAnswerPartCount}
          setShortAnswerPartCount={setShortAnswerPartCount}
          multiSelectPartCount={multiSelectPartCount}
          setMultiSelectPartCount={setMultiSelectPartCount}
          dropdownMatchPartCount={dropdownMatchPartCount}
          setDropdownMatchPartCount={setDropdownMatchPartCount}
          tfSubItemCount={tfSubItemCount}
          setTfSubItemCount={setTfSubItemCount}
          difficulty={difficulty}
          setDifficulty={setDifficulty}
          customDifficultyRatios={customDifficultyRatios}
          setCustomDifficultyRatios={setCustomDifficultyRatios}
          setQuizDifficulty={setQuizDifficulty}
          purpose={quizPurpose}
          setPurpose={handleChangeQuizPurpose}
          language={quizLanguage}
          uploadedFiles={uploadedFiles}
          totalUploadedSize={totalUploadedSize}
          totalBinarySize={totalBinarySize}
          exceedsEdgeLimit={exceedsEdgeLimit}
          binaryFiles={binaryFiles}
          onFileUpload={handleFileUpload}
          onRemoveFile={handleRemoveFile}
          sourceText={sourceText}
          setSourceText={setSourceText}
          totalRequestedQuestions={totalRequestedQuestions}
          generating={generating}
          elapsedSeconds={elapsedSeconds}
          aiBatchProgress={aiBatchProgress}
          onGenerateAI={handleGenerateAI}
          promptText={promptText}
          promptBatches={promptBatches}
          batchPrompts={batchPrompts}
          copiedPrompt={copiedPrompt}
          onCopyPrompt={handleCopyPrompt}
          onCopyBatchPrompt={handleCopyBatchPrompt}
          rawJsonInput={rawJsonInput}
          setRawJsonInput={setRawJsonInput}
          importingJson={importingJson}
          onImportJson={() => handleImportJson()}
          onJsonFileUpload={handleJsonFileUpload}
          promptMode={promptMode}
          setPromptMode={setPromptMode}
          convertHasAnswers={convertHasAnswers}
          setConvertHasAnswers={setConvertHasAnswers}
          convertExplanationMode={convertExplanationMode}
          setConvertExplanationMode={setConvertExplanationMode}
          convertPromptText={convertPromptText}
          onOpenVideoGuide={() => setShowVideoGuide(true)}
        />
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

      {/* Khối 3 — Sticky Toolbar & Danh sách câu hỏi */}
      <div className="space-y-4">
        <div
          id="quiz-question-toolbar"
          className="sticky top-16 z-20 space-y-2.5 rounded-2xl border border-slate-200/90 bg-white/95 p-3.5 shadow-sm backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
                Danh sách câu hỏi ({questionSummary.total} câu)
              </h2>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>
                  {questionSummary.mcq} MCQ • {questionSummary.multiSelect} Chọn nhiều •{' '}
                  {questionSummary.tf} Đ/S • {questionSummary.short} TLN • {questionSummary.dropdown}{' '}
                  Dropdown • Tổng trọng số:{' '}
                  <strong className="text-indigo-600 dark:text-indigo-400">
                    {questionSummary.totalWeight}
                  </strong>
                </span>
                {!isEditing &&
                  !isEnglishCourse &&
                  totalRequestedQuestions > 0 &&
                  questions.length > 0 &&
                  questions.length !== totalRequestedQuestions && (
                    <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                      Lệch cấu hình: {questions.length}/{totalRequestedQuestions} câu
                    </span>
                  )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {questions.length > 0 && (
                <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-950">
                  <input
                    type="number"
                    min={1}
                    max={questions.length}
                    value={jumpToInput}
                    onChange={(e) => setJumpToInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const num = Math.trunc(Number(jumpToInput));
                        if (!Number.isFinite(num) || num < 1 || num > questions.length) return;
                        const target = questions[num - 1];
                        if (!target) return;
                        setCollapsedIds((prev) => ({ ...prev, [target.tempId]: false }));
                        setShowJumpGrid(false);
                        setTimeout(() => {
                          document.getElementById(`draft-q-${target.tempId}`)?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'center',
                          });
                        }, 60);
                      }
                    }}
                    placeholder={`Câu 1–${questions.length}`}
                    title="Nhập số thứ tự câu và nhấn Enter để nhảy tới"
                    className="w-24 rounded-lg bg-white px-2 py-1 text-xs font-bold text-slate-800 outline-none focus:ring-1 focus:ring-indigo-500 sm:w-28 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const num = Math.trunc(Number(jumpToInput));
                      if (!Number.isFinite(num) || num < 1 || num > questions.length) {
                        setShowJumpGrid((v) => !v);
                        return;
                      }
                      const target = questions[num - 1];
                      if (!target) return;
                      setCollapsedIds((prev) => ({ ...prev, [target.tempId]: false }));
                      setShowJumpGrid(false);
                      setTimeout(() => {
                        document.getElementById(`draft-q-${target.tempId}`)?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'center',
                        });
                      }, 60);
                    }}
                    className="rounded-lg bg-indigo-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-indigo-700"
                    title="Nhảy tới câu chỉ định"
                  >
                    Tới
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowJumpGrid((v) => !v)}
                    className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                      showJumpGrid
                        ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                        : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                    title="Mở bảng số câu 1..N"
                  >
                    #{questions.length}
                  </button>
                </div>
              )}
              <button
                type="button"
                disabled={questions.length === 0}
                onClick={handleToggleCollapseAll}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                {allCollapsed ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronUp className="h-3.5 w-3.5" />
                )}
                {allCollapsed ? 'Mở rộng tất cả' : 'Thu gọn tất cả'}
              </button>
              <button
                type="button"
                disabled={questionSummary.mcq === 0}
                onClick={handleBalanceMcqAnswers}
                title="Xáo trộn 4 lựa chọn để tỷ lệ đáp án A, B, C, D đồng đều"
                className="inline-flex items-center gap-1 rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-700 hover:bg-violet-100 disabled:opacity-50 dark:border-violet-800/70 dark:bg-violet-950/40 dark:text-violet-300"
              >
                <Shuffle className="h-3.5 w-3.5" /> Đảo đều A/B/C/D
              </button>
              <button
                type="button"
                disabled={!canUndo}
                onClick={handleUndo}
                title="Hoàn tác thao tác vừa rồi (Ctrl+Z)"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span>Hoàn tác</span>
                <span className="hidden text-[10px] font-semibold text-slate-400 sm:inline">
                  (Ctrl+Z)
                </span>
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={handleRedo}
                title="Làm lại thao tác vừa hoàn tác (Ctrl+Y / Ctrl+Shift+Z)"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
              {isEditing && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowSmartPaste(true)}
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" /> Dán đề thô
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowImportFromQuiz(true)}
                    className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-700 transition hover:bg-sky-100 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-300"
                  >
                    <FolderInput className="h-3.5 w-3.5" /> Lấy từ đề cũ
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={questions.length === 0}
                onClick={() => handleRunQuizLint()}
                className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300"
              >
                <ShieldAlert className="h-3.5 w-3.5" /> Kiểm tra lỗi
              </button>
              <button
                type="button"
                disabled={questions.length === 0}
                onClick={() => setShowQuizPreview(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100 disabled:opacity-50 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-300"
              >
                <Eye className="h-3.5 w-3.5" /> Xem trước đề
              </button>
              <button
                type="button"
                disabled={saving || questions.length === 0}
                onClick={handleSaveQuiz}
                className="hnue-cta-gloss hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white shadow-md hover:bg-indigo-700 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Đang lưu...' : isEditing ? 'Cập nhật bộ đề' : 'Lưu / Xuất bản'}
              </button>
            </div>
          </div>

          {showJumpGrid && questions.length > 0 && (
            <div className="max-h-40 overflow-y-auto rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-2.5 dark:border-indigo-900/60 dark:bg-indigo-950/30">
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-indigo-800 dark:text-indigo-200">
                <span>Chọn nhanh câu hỏi (1–{questions.length})</span>
                <button
                  type="button"
                  onClick={() => setShowJumpGrid(false)}
                  className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-white/70 dark:hover:bg-slate-900"
                >
                  Đóng
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {questions.map((qItem, idx) => (
                  <button
                    key={qItem.tempId}
                    type="button"
                    onClick={() => {
                      setCollapsedIds((prev) => ({ ...prev, [qItem.tempId]: false }));
                      setJumpToInput(String(idx + 1));
                      setShowJumpGrid(false);
                      setTimeout(() => {
                        document.getElementById(`draft-q-${qItem.tempId}`)?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'center',
                        });
                      }, 60);
                    }}
                    className="min-w-[2rem] rounded-lg border border-indigo-200 bg-white px-2 py-1 text-center text-[11px] font-bold text-slate-700 transition hover:border-indigo-500 hover:bg-indigo-600 hover:text-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    {idx + 1}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
            <button
              type="button"
              onClick={() => addBlankQuestion('mcq')}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Plus className="h-3.5 w-3.5" /> Câu 4 lựa chọn
            </button>
            <button
              type="button"
              onClick={() => addBlankQuestion('multi_select')}
              className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
            >
              <Plus className="h-3.5 w-3.5" /> Câu Chọn nhiều
            </button>
            <button
              type="button"
              onClick={() => addBlankQuestion('true_false')}
              className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
            >
              <Plus className="h-3.5 w-3.5" /> Câu Đúng/Sai
            </button>
            <button
              type="button"
              onClick={() => addBlankQuestion('short_answer')}
              className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
            >
              <Plus className="h-3.5 w-3.5" /> Câu Trả lời ngắn
            </button>
            <button
              type="button"
              onClick={() => addBlankQuestion('dropdown_match')}
              className="inline-flex items-center gap-1 rounded-xl border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-bold text-violet-700 hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-300"
            >
              <Plus className="h-3.5 w-3.5" /> Câu Dropdown
            </button>
            <button
              type="button"
              onClick={handleToggleBulkJsonEditor}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition ${
                showBulkJsonEditor
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              <span className="font-mono font-extrabold">{'{ }'}</span> Sửa JSON toàn bộ
            </button>
            <button
              type="button"
              disabled={questions.length === 0}
              onClick={handleExportJson}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Download className="h-3.5 w-3.5" /> Tải .json
            </button>
          </div>
        </div>

        {moderationBanner && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-950 shadow-xs dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div>
                  <div className="font-extrabold">
                    Đã lưu an toàn ở chế độ Riêng tư (chưa công khai)
                  </div>
                  <p className="mt-0.5 text-amber-800 dark:text-amber-300">
                    {moderationBanner.reason}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {moderationBanner.savedQuizId && (
                  <Link
                    to={`/quiz/${moderationBanner.savedQuizId}`}
                    className="rounded-lg bg-amber-600 px-3 py-1 font-bold text-white hover:bg-amber-700"
                  >
                    Xem đề Riêng tư →
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setModerationBanner(null)}
                  className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10"
                  aria-label="Đóng thông báo kiểm duyệt"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            {moderationBanner.issues.length > 0 && (
              <ul className="mt-2.5 max-h-48 space-y-1.5 overflow-y-auto">
                {moderationBanner.issues.map((issue, i) => (
                  <li key={`${issue.category}-${issue.questionNumber ?? 'q'}-${i}`}>
                    <button
                      type="button"
                      onClick={() => {
                        if (issue.tempId) {
                          document.getElementById(`draft-q-${issue.tempId}`)?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'center',
                          });
                        }
                      }}
                      className="w-full rounded-xl border border-amber-200/80 bg-white/80 px-3 py-1.5 text-left font-medium text-amber-900 transition hover:bg-white dark:border-amber-800/60 dark:bg-slate-900/80 dark:text-amber-200"
                    >
                      {issue.message}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {lintIssues !== null && (() => {
          const errCount = lintIssues.filter((it) => it.severity === 'error').length;
          const warnCount = lintIssues.filter((it) => it.severity === 'warning').length;
          const latexCount = lintIssues.filter((it) => it.kind === 'latex').length;
          const autoFixableCount = lintIssues.filter((it) => it.autoFixable).length;
          const visibleIssues = lintIssues.filter((it) => {
            if (lintFilter === 'error') return it.severity === 'error';
            if (lintFilter === 'warning') return it.severity === 'warning';
            if (lintFilter === 'latex') return it.kind === 'latex';
            return true;
          });

          return (
            <div
              className={`rounded-2xl border p-4 text-xs ${
                lintIssues.length === 0
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                  : errCount > 0
                    ? 'border-rose-300 bg-rose-50/85 text-rose-950 dark:border-rose-900/70 dark:bg-rose-950/35 dark:text-rose-100'
                    : 'border-amber-300 bg-amber-50/90 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 font-extrabold">
                  {lintIssues.length === 0 ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span>
                        Không phát hiện lỗi KaTeX/mhchem, trùng lặp câu hay sai cấu trúc nào!
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle
                        className={`h-4 w-4 shrink-0 ${
                          errCount > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      />
                      <span>
                        {errCount} Lỗi nghiêm trọng • {warnCount} Cảnh báo (bấm để nhảy &amp; focus
                        ô lỗi)
                      </span>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {autoFixableCount > 0 && (
                    <button
                      type="button"
                      onClick={() => handleAutoFixQuizSafe()}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-xs transition hover:bg-emerald-700"
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                      Sửa nhanh an toàn ({autoFixableCount})
                    </button>
                  )}
                  {lintIssues.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = !inspectIssuesMode;
                        setInspectIssuesMode(next);
                        if (next) {
                          setCollapsedIds((prev) => {
                            const updated = { ...prev };
                            for (const issue of lintIssues) {
                              if (issue.tempId && issue.tempId !== 'quiz') {
                                updated[issue.tempId] = false;
                              }
                            }
                            return updated;
                          });
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                        inspectIssuesMode
                          ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs'
                          : 'border-slate-300 bg-white/85 text-slate-800 hover:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                      }`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {inspectIssuesMode ? 'Đang bật Mode soi lỗi' : 'Mode soi lỗi'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setLintIssues(null);
                      setInspectIssuesMode(false);
                    }}
                    className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10"
                    aria-label="Đóng kết quả kiểm tra"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {lintIssues.length > 0 && (
                <>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'all' as const, label: `Tất cả (${lintIssues.length})` },
                        { id: 'error' as const, label: `Chỉ Lỗi đỏ (${errCount})` },
                        { id: 'warning' as const, label: `Cảnh báo (${warnCount})` },
                        { id: 'latex' as const, label: `LaTeX (${latexCount})` },
                      ] as const
                    ).map((fOpt) => (
                      <button
                        key={fOpt.id}
                        type="button"
                        onClick={() => setLintFilter(fOpt.id)}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition ${
                          lintFilter === fOpt.id
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-slate-300/80 bg-white/80 text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {fOpt.label}
                      </button>
                    ))}
                  </div>

                  <ul className="mt-2.5 max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
                    {visibleIssues.map((issue) => (
                      <li
                        key={issue.id}
                        className={`flex flex-col gap-2 rounded-xl border px-3 py-2 sm:flex-row sm:items-center sm:justify-between ${
                          issue.severity === 'error'
                            ? 'border-rose-200/90 bg-white/90 text-rose-900 dark:border-rose-900/60 dark:bg-slate-900/85 dark:text-rose-200'
                            : 'border-amber-200/90 bg-white/90 text-amber-900 dark:border-amber-800/60 dark:bg-slate-900/85 dark:text-amber-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleJumpAndFocusIssue(issue)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-start gap-2">
                            <span
                              className={`mt-0.5 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                                issue.severity === 'error'
                                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                              }`}
                            >
                              {issue.severity === 'error' ? 'Lỗi' : 'Cảnh báo'}
                            </span>
                            <div className="min-w-0">
                              <div className="font-semibold hover:underline">{issue.message}</div>
                              {issue.excerpt && (
                                <code className="mt-0.5 block truncate rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                  {issue.excerpt}
                                </code>
                              )}
                            </div>
                          </div>
                        </button>

                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          {issue.autoFixable && issue.tempId !== 'quiz' && (
                            <button
                              type="button"
                              onClick={() => handleAutoFixQuizSafe(issue.tempId)}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                            >
                              <Wand2 className="h-3 w-3" /> Sửa nhanh
                            </button>
                          )}
                          {issue.autoFixType === 'remove_duplicate_question' && (
                            <button
                              type="button"
                              onClick={() => handleRemoveDuplicateQuizQuestion(issue)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                            >
                              Xóa câu trùng
                            </button>
                          )}
                          {issue.tempId !== 'quiz' && (
                            <button
                              type="button"
                              onClick={() => handleCopyQuizIssueForAI(issue)}
                              title="Chép lỗi kèm JSON câu hỏi này để gửi AI sửa nhanh"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            >
                              {copiedIssuePromptId === issue.id ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-500" /> Đã chép
                                </>
                              ) : (
                                <>
                                  <ClipboardCopy className="h-3 w-3" /> Chép lỗi hỏi AI
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          );
        })()}

        {showBulkJsonEditor && (
          <JsonBatchModal
            questionCount={questions.length}
            bulkJsonText={bulkJsonText}
            setBulkJsonText={setBulkJsonText}
            bulkJsonError={bulkJsonError}
            clearBulkJsonError={() => setBulkJsonError('')}
            copiedBulkJson={copiedBulkJson}
            onCopyBulkJson={handleCopyBulkJson}
            onReloadFromForm={() => {
              setBulkJsonText(buildBulkJsonString());
              setBulkJsonError('');
            }}
            onCancel={() => {
              setBulkJsonError('');
              setShowBulkJsonEditor(false);
            }}
            onApply={handleApplyBulkJson}
          />
        )}

        {questions.map((q, qIdx) => (
          <div
            key={q.tempId}
            id={`question-editor-${q.tempId}`}
            className={
              targetQuestionId === q.tempId
                ? 'rounded-2xl ring-2 ring-rose-400 ring-offset-2 dark:ring-rose-500 dark:ring-offset-slate-950'
                : undefined
            }
          >
          <QuestionEditorCard
            q={q}
            qIdx={qIdx}
            prevPassage={qIdx > 0 ? questions[qIdx - 1]?.passage : undefined}
            courseCode={selectedCourse?.code}
            courseName={selectedCourse?.name}
            isPreview={Boolean(previewIdx[q.tempId])}
            isCollapsed={Boolean(collapsedIds[q.tempId])}
            canMoveUp={qIdx > 0}
            canMoveDown={qIdx < questions.length - 1}
            isEditingSingleJson={questionJsonDrafts[q.tempId] !== undefined}
            singleJsonDraft={questionJsonDrafts[q.tempId] ?? ''}
            singleJsonError={questionJsonErrors[q.tempId]}
            isCopiedSingleJson={copiedQuestionJsonId === q.tempId}
            isLintFlagged={Boolean(lintHighlightsByTempId.get(q.tempId)?.hasIssue)}
            lintOptionWarnings={lintHighlightsByTempId.get(q.tempId)?.optionWarnings}
            onSwitchType={switchQuestionType}
            onUpdateQuestion={updateQuestion}
            onUpdateOption={updateOption}
            onUpdateTrueFalseAnswer={updateTrueFalseAnswer}
            onAddTrueFalseSubItem={addTrueFalseSubItem}
            onRemoveTrueFalseSubItem={removeTrueFalseSubItem}
            onUpdateShortAnswerItem={updateShortAnswerItem}
            onAddShortAnswerVariant={addShortAnswerVariant}
            onRemoveShortAnswerVariant={removeShortAnswerVariant}
            onTogglePreview={(tempId) =>
              setPreviewIdx((prev) => ({ ...prev, [tempId]: !prev[tempId] }))
            }
            onToggleCollapse={(tempId) =>
              setCollapsedIds((prev) => ({ ...prev, [tempId]: !prev[tempId] }))
            }
            onMoveUp={(idx) => handleMoveQuestion(idx, -1)}
            onMoveDown={(idx) => handleMoveQuestion(idx, 1)}
            onDuplicate={handleDuplicateQuestion}
            onDelete={(idx) => {
              if (!window.confirm(`Xóa câu hỏi #${idx + 1}?`)) return;
              pushDiscreteUndoCheckpoint();
              setQuestions((prev) => prev.filter((_, i) => i !== idx));
            }}
            onToggleSingleJson={handleToggleSingleQuestionJson}
            onChangeSingleJsonDraft={(tempId, val) => {
              setQuestionJsonDrafts((prev) => ({ ...prev, [tempId]: val }));
              if (questionJsonErrors[tempId]) {
                setQuestionJsonErrors((prev) => {
                  const next = { ...prev };
                  delete next[tempId];
                  return next;
                });
              }
            }}
            onCopySingleJson={handleCopySingleQuestionJson}
            onApplySingleJson={handleApplySingleQuestionJson}
          />
          </div>
        ))}
      </div>

      <SmartPasteModal
        open={showSmartPaste}
        existingCount={questions.length}
        onClose={() => setShowSmartPaste(false)}
        onImport={handleSmartPasteImport}
        onOpenConvertPrompt={() => {
          setActiveTab('prompt');
          setPromptMode('convert');
          navigator.clipboard.writeText(convertPromptText);
          setCopiedPrompt(true);
          setTimeout(() => setCopiedPrompt(false), 2500);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />

      <ImportFromQuizModal
        open={showImportFromQuiz}
        currentQuizId={quizId}
        userId={user?.id}
        onClose={() => setShowImportFromQuiz(false)}
        onImportQuestions={handleImportFromQuiz}
      />

      <QuizPreviewModal
        open={showQuizPreview}
        title={title}
        courseName={selectedCourse?.name}
        timeLimit={timeLimit}
        questions={questions}
        isEducationPsychCourse={isEducationPsychCourse}
        onClose={() => setShowQuizPreview(false)}
      />

      {showVideoGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          onClick={() => setShowVideoGuide(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Video hướng dẫn tạo bộ đề"
        >
          <div
            className="w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <PlayCircle className="h-4 w-4 text-rose-500" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Hướng dẫn tạo đề trên HNUE Quiz
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href="https://www.youtube.com/watch?v=rgzSa4uZ7jI"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Mở trên YouTube
                </a>
                <button
                  type="button"
                  onClick={() => setShowVideoGuide(false)}
                  aria-label="Đóng"
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                  Đóng
                </button>
              </div>
            </div>
            <div className="aspect-video w-full bg-black">
              <iframe
                className="h-full w-full"
                src="https://www.youtube-nocookie.com/embed/rgzSa4uZ7jI?rel=0"
                title="Video hướng dẫn tạo đề trên HNUE Quiz"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
