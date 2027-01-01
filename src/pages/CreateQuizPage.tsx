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
  ArrowLeft,
  CheckCircle2,
  History,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import type { QuizTroubleshootIssue } from '../lib/editorTroubleshoot';
import { markR2CatalogJustUpdated, syncRecordToD1 } from '../lib/supabase';
import { cfAiImage, type AiImageEngine } from '../lib/cfDataApi';
import { hasPremiumAiAccess, isAdminEmail, sendAdminEditNotification } from '../lib/admin';
import { useAuth } from '../lib/auth';
import { invalidateCache, loadSWR } from '../lib/cache';
import { moderateQuizForPublish, type ModerationIssue } from '../lib/quizModeration';
import {
  DEFAULT_THPT_ENGLISH_PARTS,
  getDefaultEnglishPresetForCourse,
  getEnglishCertificateConfigs,
  getPersonalGeminiKey,
  hasThptEnglishParts,
  isEnglishContext,
  isPhilosophyCourseContext,
  isThptPromptContext,
  resolveEnglishCertificateId,
  shouldDefaultToEnglishLanguage,
  type DifficultyRatios,
  type EnglishPartsSelection,
  type PromptDifficulty,
  type QuizPurpose,
  type TrueFalseSubItemOption,
} from '../lib/ai';
import {
  COURSES_CACHE_KEY,
  CUSTOM_COURSE_DEFAULT_CATEGORY,
  fetchAllCourses,
  filterVisibleCourses,
  HNUE_SCHOOL_NAME,
  isThptCourseContext,
  validateNewCourse,
} from '../lib/courses';
import {
  matchesStudyTrackCourse,
  normalizeGradeLevel,
  useStudyTrack,
} from '../lib/studyTrack';
import {
  composeAudioFenceBlock,
  findPendingListeningGroups,
  generateListeningAudioWithAzure,
  insertOrReplaceAudioBlockInPassage,
} from '../lib/listeningAudio';
import {
  isEducationPsychCourseContext,
  isMatrixTheoryCourseContext,
  isThptMathCourseContext,
} from '../lib/scoring';
import { composeQuizDescription, parseQuizDescription } from '../lib/quizReferenceNote';
import type {
  Course,
  Difficulty,
  DraftQuestion,
  GradeLevel,
  QuestionReport,
  QuizFormat,
  QuizLanguage,
  Visibility,
} from '../types/database';
import {
  inferQuizDifficultyFromCounts,
  inferQuizDifficultyFromPromptMatrix,
  normalizeQuizDifficulty,
} from '../components/QuizDifficultyBadge';
import { AiGeneratorPanel } from '../components/create-quiz/AiGeneratorPanel';
import { AuthorReportsInbox } from '../components/create-quiz/AuthorReportsInbox';
import { CreateQuizAuthGate } from '../components/create-quiz/CreateQuizAuthGate';
import {
  CreateQuizHeaderAndBanners,
  type PendingQuizPrefill,
} from '../components/create-quiz/CreateQuizHeaderAndBanners';
import { CreateQuizQuestionList } from '../components/create-quiz/CreateQuizQuestionList';
import { ImportFromQuizModal } from '../components/create-quiz/ImportFromQuizModal';
import { NoteCreatorSection } from '../components/create-quiz/NoteCreatorSection';
import { QuizMetadataCard } from '../components/create-quiz/QuizMetadataCard';
import { VideoCreatorPanel, type CreatorMode } from '../components/create-quiz/VideoCreatorPanel';
import { QuizPreviewModal } from '../components/create-quiz/QuizPreviewModal';
import { QuizToolbarBar } from '../components/create-quiz/QuizToolbarBar';
import { QuizTroubleshootPanel } from '../components/create-quiz/QuizTroubleshootPanel';
import { QuizVideoGuideModal } from '../components/create-quiz/QuizVideoGuideModal';
import { SmartPasteModal } from '../components/create-quiz/SmartPasteModal';
import {
  buildEditQuizSnapshot,
  clearEditDraft,
  CREATE_DRAFT_KEY,
  CREATE_HISTORY_KEY,
  CREATE_PREFS_KEY,
  DEFAULT_CREATE_HISTORY,
  DEFAULT_CREATE_PREFS,
  loadCreateDraft,
  loadCreateHistory,
  loadCreatePrefs,
  loadEditDraft,
  pushUniqueRecent,
  readStorageJson,
  RECENT_COURSES_KEY,
  sanitizeStringArray,
  writeStorageJson,
  type CreateDraft,
  type CreateHistory,
  type CreatePrefs,
  type UploadedFileItem,
} from '../components/create-quiz/quizDraftHelpers';
import {
  createQuickCourseRecord,
  fetchQuizAndQuestionsForEdit,
  fetchQuizReportsForEdit,
  mapQuestionRowsToDraft,
  resolveQuizReportRecord,
} from '../components/create-quiz/quizEditLoaders';
import {
  cloneDraftQuestions,
  cloneQuizSnapshot,
  type QuizEditorSnapshot,
} from '../components/create-quiz/quizEditorHistory';
import {
  formatQuizSaveError,
  persistQuizWithQuestions,
  prepareQuestionRowsForSave,
} from '../components/create-quiz/quizPublishHelpers';
import { useQuizAiAndPrompt } from '../components/create-quiz/useQuizAiAndPrompt';
import { useQuizQuestionsController } from '../components/create-quiz/useQuizQuestionsController';
import { useQuizUndoAndDraft } from '../components/create-quiz/useQuizUndoAndDraft';
import { useQuizSession } from '../lib/quizSession';

export const CreateQuizPage: React.FC = () => {
  const { quizId } = useParams();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const targetQuestionId = searchParams.get('questionId');
  const urlNoteId = searchParams.get('noteId');
  const urlCourseId = searchParams.get('courseId') || '';
  const urlModeParam = searchParams.get('mode') || searchParams.get('tab');
  const isEditing = Boolean(quizId);
  const creatorMode: CreatorMode = isEditing
    ? 'quiz'
    : urlModeParam === 'video'
      ? 'video'
      : urlModeParam === 'note' || Boolean(urlNoteId)
        ? 'note'
        : 'quiz';
  const [notePanelBusy, setNotePanelBusy] = useState(false);
  const { user, profile } = useAuth();
  const { studyTrack, isThpt: isThptStudyTrack } = useStudyTrack();
  const { setEditorDirty } = useQuizSession();
  const isAdmin = isAdminEmail(user?.email);
  const canUsePremiumAi = hasPremiumAiAccess(user?.email);
  const navigate = useNavigate();
  const [originalAuthorId, setOriginalAuthorId] = useState<string | null>(null);
  const [adminEditNote, setAdminEditNote] = useState('');
  const isAdminEditingOther = Boolean(
    isEditing && isAdmin && originalAuthorId && originalAuthorId !== user?.id,
  );
  const scrolledQuestionRef = useRef<string | null>(null);

  const rawLocationState = (location.state ?? null) as PendingQuizPrefill | null;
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
  const [pendingPrefill, setPendingPrefill] = useState<PendingQuizPrefill | null>(() =>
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
  const [referenceNote, setReferenceNote] = useState(initialDraft.referenceNote ?? '');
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
  const [lintFilter, setLintFilter] = useState<
    'all' | 'error' | 'warning' | 'latex' | 'missing_image'
  >('all');
  const [copiedIssuePromptId, setCopiedIssuePromptId] = useState<string | null>(null);
  const [moderationBanner, setModerationBanner] = useState<{
    reason: string;
    issues: ModerationIssue[];
    savedQuizId?: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadingExistingQuiz, setLoadingExistingQuiz] = useState<boolean>(() => Boolean(quizId));
  const [loadExistingError, setLoadExistingError] = useState<string | null>(null);
  const [reloadExistingTick, setReloadExistingTick] = useState(0);

  // Author question reports inbox
  const [quizReports, setQuizReports] = useState<QuestionReport[]>([]);
  const [resolvingReportId, setResolvingReportId] = useState<string | null>(null);
  const [reportResolutionNotes, setReportResolutionNotes] = useState<Record<string, string>>({});
  const [showResolvedReports, setShowResolvedReports] = useState(false);
  const reportsContextRef = useRef<{
    quizId: string;
    quizAuthorId?: string | null;
    questionIds: string[];
  } | null>(null);
  const scrolledToReportsRef = useRef<string | null>(null);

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
  const [lastLocalSavedAt, setLastLocalSavedAt] = useState<string>('');
  const personalKeyPresent = Boolean(getPersonalGeminiKey());

  const {
    currentEditSnapshot,
    currentEditorSnapshotObj,
    flushDraftNow,
    resetHistoryBaseline,
    clearHistoryStacksOnly,
    pushDiscreteUndoCheckpoint,
    handleUndo,
    handleRedo,
    canUndo,
    canRedo,
    handleRestoreEditBaseline,
  } = useQuizUndoAndDraft({
    isEditing,
    quizId,
    creatorMode,
    title,
    setTitle,
    description,
    setDescription,
    referenceNote,
    setReferenceNote,
    topic,
    sourceText,
    courseId,
    setCourseId,
    visibility,
    setVisibility,
    quizDifficulty,
    setQuizDifficulty,
    setIsQuizDifficultyManualOverride,
    isArchived,
    setIsArchived,
    quizLanguage,
    setQuizLanguage,
    quizPurpose,
    setQuizPurpose,
    timeLimit,
    setTimeLimit,
    shuffleQuestions,
    setShuffleQuestions,
    shuffleOptions,
    setShuffleOptions,
    adminEditNote,
    setAdminEditNote,
    questions,
    setQuestions,
    editBaselineSnapshot,
    editServerBaselineRef,
    setHasRestoredEditDraft,
    setLastLocalSavedAt,
    setAiStatus,
    justPublishedRef,
    skipAutoDraftRef,
    modalOpenFlags: {
      showSmartPaste,
      showImportFromQuiz,
      showQuizPreview,
      showVideoGuide,
      showBulkJsonEditor,
    },
  });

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
      setReferenceNote(draft.referenceNote ?? '');
      setTopic(draft.topic);
      setSourceText(draft.sourceText);
      setQuestions(draft.questions);
      setRecentCourseIds(sanitizeStringArray(readStorageJson<unknown>(RECENT_COURSES_KEY, [])));
      setHistory(loadCreateHistory());
      clearHistoryStacksOnly();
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

  const handleSwitchCreatorMode = (nextMode: CreatorMode) => {
    if (nextMode === creatorMode) return;
    flushDraftNow();
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('tab');
    if (nextMode === 'note') {
      nextParams.set('mode', 'note');
    } else if (nextMode === 'video') {
      nextParams.set('mode', 'video');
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
          shouldDefaultToEnglishLanguage({
            courseCode: targetCourse.code,
            courseName: targetCourse.name,
            courseSchool: targetCourse.school,
          })
          ? 'en'
          : 'vi',
      );
      if (
        targetCourse &&
        isEnglishContext({
          courseName: targetCourse.name,
          courseCode: targetCourse.code,
          courseCategory: targetCourse.category,
        })
      ) {
        const preset = getDefaultEnglishPresetForCourse(targetCourse.code);
        setEnglishParts(preset.parts);
        setTimeLimit(preset.timeLimit);
      }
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
      (title ||
        description ||
        referenceNote ||
        topic ||
        sourceText ||
        rawJsonInput ||
        questions.length > 0) &&
      !window.confirm('Xóa toàn bộ text đang nhập và danh sách câu hỏi nháp hiện tại?')
    ) {
      return;
    }
    pushDiscreteUndoCheckpoint();
    setTitle('');
    setDescription('');
    setReferenceNote('');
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
    try {
      const created = await createQuickCourseRecord({
        codeClean,
        nameClean,
        category: quickCourseCat,
        description: quickCourseDesc,
        school: profile?.school?.trim() || HNUE_SCHOOL_NAME,
        userId: user.id,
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
  };

  useEffect(() => {
    if (!quizId) {
      setLoadingExistingQuiz(false);
      setLoadExistingError(null);
      return;
    }
    if (!user?.id) {
      setLoadingExistingQuiz(true);
      setLoadExistingError(null);
      return;
    }
    let active = true;
    setLoadingExistingQuiz(true);
    setLoadExistingError(null);
    async function loadExisting() {
      try {
        const {
          quiz: loadedQuiz,
          questions: rawQuestionRows,
          error: fetchError,
        } = await fetchQuizAndQuestionsForEdit(quizId!);
        if (!active) return;

        if (!loadedQuiz) {
          setQuestions([]);
          reportsContextRef.current = null;
          setQuizReports([]);
          setLoadExistingError(
            fetchError || 'Không tìm thấy bộ đề hoặc bạn không có quyền chỉnh sửa bộ đề này.',
          );
          setLoadingExistingQuiz(false);
          return;
        }

        const isOwnerOrAdmin =
          isAdmin || !loadedQuiz.author_id || loadedQuiz.author_id === user?.id;
        if (!isOwnerOrAdmin) {
          setOriginalAuthorId(loadedQuiz.author_id ?? null);
          setQuestions([]);
          reportsContextRef.current = null;
          setQuizReports([]);
          setLoadExistingError(
            'Bạn không có quyền chỉnh sửa bộ đề của tác giả khác (403 Forbidden).',
          );
          setLoadingExistingQuiz(false);
          return;
        }

        const loadedQuestions: DraftQuestion[] = rawQuestionRows
          ? mapQuestionRowsToDraft(rawQuestionRows)
          : [];

        const q = loadedQuiz;
        const normalizedDifficulty = normalizeQuizDifficulty(q.difficulty);
        const normalizedLang: 'vi' | 'en' = q.language === 'en' ? 'en' : 'vi';
        const normalizedPurpose: 'exam' | 'learn_new' =
          q.purpose === 'learn_new' ? 'learn_new' : 'exam';
        const parsedServerDesc = parseQuizDescription(q.description);
        const serverBaselineSnap: QuizEditorSnapshot = {
          title: q.title,
          description: parsedServerDesc.cleanDescription,
          referenceNote: parsedServerDesc.referenceNote,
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
          const parsedSavedDesc = parseQuizDescription(savedEdit.description);
          const restoredCleanDesc =
            typeof savedEdit.referenceNote === 'string'
              ? savedEdit.description
              : parsedSavedDesc.cleanDescription;
          const restoredRefNote =
            typeof savedEdit.referenceNote === 'string'
              ? savedEdit.referenceNote
              : parsedSavedDesc.referenceNote;
          const restoredSnap: QuizEditorSnapshot = {
            title: savedEdit.title,
            description: restoredCleanDesc,
            referenceNote: restoredRefNote,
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
          setDescription(restoredCleanDesc);
          setReferenceNote(restoredRefNote);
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
          setReferenceNote(serverBaselineSnap.referenceNote);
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
        setLoadExistingError(null);
        setLoadingExistingQuiz(false);

        if (rawQuestionRows && rawQuestionRows.length > 0 && quizId) {
          const qIds = rawQuestionRows.map((item) => item.id);
          reportsContextRef.current = {
            quizId,
            quizAuthorId: loadedQuiz?.author_id,
            questionIds: qIds,
          };
          const repData = await fetchQuizReportsForEdit({
            quizId,
            quizAuthorId: loadedQuiz?.author_id,
            userId: user?.id,
            userEmail: user?.email,
            questionIds: qIds,
          });
          if (active) {
            setQuizReports(repData);
          }
        } else if (active) {
          reportsContextRef.current = null;
          setQuizReports([]);
        }
      } catch (err) {
        if (!active) return;
        setQuestions([]);
        reportsContextRef.current = null;
        setQuizReports([]);
        setLoadExistingError(
          err instanceof Error && err.message
            ? `Không thể tải bộ đề để chỉnh sửa (${err.message}).`
            : 'Không thể tải bộ đề để chỉnh sửa. Vui lòng thử lại.',
        );
        setLoadingExistingQuiz(false);
      }
    }
    loadExisting();
    return () => {
      active = false;
    };
  }, [quizId, user?.id, user?.email, isAdmin, reloadExistingTick]);

  useEffect(() => {
    if (!quizId) return;
    let active = true;
    const handleReportsUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ quizId?: string | null }>).detail;
      if (detail?.quizId && detail.quizId !== quizId) return;
      const ctx = reportsContextRef.current;
      if (!ctx || ctx.quizId !== quizId) return;
      void fetchQuizReportsForEdit({
        quizId: ctx.quizId,
        quizAuthorId: ctx.quizAuthorId,
        userId: user?.id,
        userEmail: user?.email,
        questionIds: ctx.questionIds,
      }).then((repData) => {
        if (active) setQuizReports(repData);
      });
    };
    window.addEventListener('hnue:reports-updated', handleReportsUpdated);
    return () => {
      active = false;
      window.removeEventListener('hnue:reports-updated', handleReportsUpdated);
    };
  }, [quizId, user?.id, user?.email]);

  useEffect(() => {
    const wantsReportsFocus =
      location.hash === '#author-reports' ||
      searchParams.get('reports') === '1' ||
      searchParams.get('tab') === 'reports';
    if (!isEditing || !quizId || !wantsReportsFocus || quizReports.length === 0) return;
    const scrollKey = `${quizId}:${location.hash}:${searchParams.toString()}`;
    if (scrolledToReportsRef.current === scrollKey) return;
    scrolledToReportsRef.current = scrollKey;
    const timer = window.setTimeout(() => {
      document
        .getElementById('author-reports')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [isEditing, quizId, location.hash, searchParams, quizReports.length]);

  const handleResolveReport = async (reportId: string) => {
    setResolvingReportId(reportId);
    const noteClean = (reportResolutionNotes[reportId] ?? '').trim();
    const resolveOk = await resolveQuizReportRecord(reportId, noteClean || null);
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
  const isMatrixTheoryCourse = isMatrixTheoryCourseContext({
    courseCode: selectedCourse?.code,
    courseName: selectedCourseName,
    title: title.trim(),
  });
  const isThptMathCourse = isThptMathCourseContext({
    courseCode: selectedCourse?.code,
    courseSchool: selectedCourse?.school,
    courseName: selectedCourseName,
  });
  const previewShortAnswerWeight = isMatrixTheoryCourse || isThptMathCourse ? 2 : 1;

  useEffect(() => {
    if (!isEnglishCourse || isEditing) return;
    if (isThptCourse && !hasThptEnglishParts(englishParts)) {
      setEnglishParts({ ...DEFAULT_THPT_ENGLISH_PARTS });
      setTimeLimit(50);
    } else if (!isThptCourse) {
      const certId = resolveEnglishCertificateId({
        courseCode: selectedCourse?.code,
        courseName: selectedCourseName,
      });
      const certConfigs = getEnglishCertificateConfigs(certId);
      const hasMatchingPart = certConfigs.some((cfg) => Number(englishParts[cfg.key]) > 0);
      if (hasThptEnglishParts(englishParts) || !hasMatchingPart) {
        const preset = getDefaultEnglishPresetForCourse(selectedCourse?.code || certId);
        setEnglishParts(preset.parts);
        setTimeLimit(preset.timeLimit);
      }
    }
  }, [isEnglishCourse, isThptCourse, isEditing, selectedCourse?.code, selectedCourseName, englishParts]);

  const {
    aiProvider,
    setAiProvider,
    azureModel,
    setAzureModel,
    geminiModel,
    setGeminiModel,
    convertInstruction,
    setConvertInstruction,
    convertImportReport,
    totalUploadedSize,
    binaryFiles,
    totalBinarySize,
    exceedsEdgeLimit,
    scopedEnglishParts,
    activeEnglishPartsCount,
    englishTotalQuestions,
    totalRequestedQuestions,
    promptText,
    convertPromptText,
    promptBatches,
    aiRequestBatchCount,
    batchPrompts,
    handleFileUpload,
    handleRemoveFile,
    handleGenerateAI,
    handleToggleEnglishPart,
    handleToggleEnglishSkill,
    handleChangeEnglishPartCount,
    handleApplyThptEnglishPreset,
    handleApplyEnglishCertPreset,
    handleCopyPrompt,
    handleCopyBatchPrompt,
    handleImportJson,
    handleJsonFileUpload,
  } = useQuizAiAndPrompt({
    courseId,
    selectedCourse,
    selectedCourseName,
    isEnglishCourse,
    isEducationPsychCourse,
    isThptCourse,
    personalKeyPresent,
    title,
    setTitle,
    description,
    topic,
    sourceText,
    uploadedFiles,
    setUploadedFiles,
    quizFormat,
    mcqPartCount,
    tfQuestionCount,
    shortAnswerPartCount,
    multiSelectPartCount,
    dropdownMatchPartCount,
    tfSubItemCount,
    questionCount,
    difficulty,
    customDifficultyRatios,
    quizPurpose,
    quizLanguage,
    gradeLevel,
    englishParts,
    setEnglishParts,
    setTimeLimit,
    activeTab,
    promptMode,
    convertHasAnswers,
    convertExplanationMode,
    rawJsonInput,
    setRawJsonInput,
    visibility,
    questions,
    setQuestions,
    pushDiscreteUndoCheckpoint,
    recordRecentCourse,
    recordHistory,
    setGenerating,
    setAiBatchProgress,
    setImportingJson,
    setCopiedPrompt,
    setLintIssues,
    setInspectIssuesMode,
    setAiStatus,
    setError,
  });

  const {
    buildBulkJsonString,
    handleRunQuizLint,
    handleAutoFixQuizSafe,
    handleRemoveDuplicateQuizQuestion,
    handleJumpAndFocusIssue,
    handleCopyQuizIssueForAI,
    lintHighlightsByTempId,
    questionSummary,
    allCollapsed,
    handleToggleCollapseAll,
    handleMoveQuestion,
    handleBalanceMcqAnswers,
    handleSmartPasteImport,
    handleImportFromQuiz,
    handleDuplicateQuestion,
    handleToggleBulkJsonEditor,
    handleCopyBulkJson,
    handleApplyBulkJson,
    handleToggleSingleQuestionJson,
    handleCopySingleQuestionJson,
    handleApplySingleQuestionJson,
    handleExportJson,
    addBlankQuestion,
    updateTrueFalseAnswer,
    addTrueFalseSubItem,
    removeTrueFalseSubItem,
    switchQuestionType,
    updateShortAnswerItem,
    addShortAnswerVariant,
    removeShortAnswerVariant,
    updateQuestion,
    updateOption,
  } = useQuizQuestionsController({
    title,
    description,
    courseId,
    visibility,
    timeLimit,
    selectedCourse,
    selectedCourseName,
    questions,
    setQuestions,
    lintIssues,
    setLintIssues,
    inspectIssuesMode,
    setInspectIssuesMode,
    copiedIssuePromptId,
    setCopiedIssuePromptId,
    collapsedIds,
    setCollapsedIds,
    setPreviewIdx,
    showBulkJsonEditor,
    setShowBulkJsonEditor,
    bulkJsonText,
    setBulkJsonText,
    setBulkJsonError,
    setCopiedBulkJson,
    questionJsonDrafts,
    setQuestionJsonDrafts,
    setQuestionJsonErrors,
    setCopiedQuestionJsonId,
    pushDiscreteUndoCheckpoint,
    setAiStatus,
    setError,
  });

  const [generatingListeningBatch, setGeneratingListeningBatch] = useState(false);
  const [listeningBatchProgress, setListeningBatchProgress] = useState<string | null>(null);
  const [generatingPart1ImagesBatch, setGeneratingPart1ImagesBatch] = useState(false);
  const [part1ImageBatchProgress, setPart1ImageBatchProgress] = useState<string | null>(null);
  const [imageEngine, setImageEngine] = useState<AiImageEngine>('cf-workers-ai');

  const pendingListeningGroups = useMemo(
    () => findPendingListeningGroups(questions),
    [questions],
  );

  const pendingPart1ImageTargets = useMemo(() => {
    const targets: Array<{ tempId: string; qNum: number; optionIndices: number[] }> = [];
    questions.forEach((qItem, qIdx) => {
      if (!Array.isArray(qItem.option_image_prompts)) return;
      const optionIndices: number[] = [];
      for (let i = 0; i < qItem.options.length; i += 1) {
        const promptText = (qItem.option_image_prompts[i] || '').trim();
        const existingImg = (qItem.option_images?.[i] || '').trim();
        if (promptText && !existingImg) {
          optionIndices.push(i);
        }
      }
      if (optionIndices.length > 0) {
        targets.push({ tempId: qItem.tempId, qNum: qIdx + 1, optionIndices });
      }
    });
    return targets;
  }, [questions]);

  const handleUpdatePassageRange = (startIdx: number, endIdx: number, nextPassage: string) => {
    pushDiscreteUndoCheckpoint();
    setQuestions((prev) =>
      prev.map((item, idx) =>
        idx >= startIdx && idx <= endIdx ? { ...item, passage: nextPassage } : item,
      ),
    );
  };

  const handleGenerateAllPart1Images = async () => {
    if (generatingPart1ImagesBatch || pendingPart1ImageTargets.length === 0) return;
    setError('');
    setAiStatus('');
    setGeneratingPart1ImagesBatch(true);
    const totalImages = pendingPart1ImageTargets.reduce((s, t) => s + t.optionIndices.length, 0);
    let attempted = 0;
    let succeeded = 0;
    const blockedLabels: string[] = [];
    const errorLabels: string[] = [];
    let fatalErrorMsg = '';
    try {
      pushDiscreteUndoCheckpoint();
      outer: for (const target of pendingPart1ImageTargets) {
        const currentQ = questions.find((item) => item.tempId === target.tempId);
        if (!currentQ) continue;
        const workingImages: (string | null)[] = currentQ.options.map(
          (_, i) => currentQ.option_images?.[i] ?? null,
        );
        for (const optIdx of target.optionIndices) {
          const promptText = (currentQ.option_image_prompts?.[optIdx] || '').trim();
          if (!promptText || workingImages[optIdx]?.trim()) continue;
          attempted += 1;
          const letter = String.fromCharCode(65 + optIdx);
          const itemLabel = `Câu ${target.qNum} (${letter})`;
          setPart1ImageBatchProgress(
            `Đang vẽ tranh AI (${attempted}/${totalImages}) — ${itemLabel}...`,
          );
          try {
            let res;
            try {
              res = await cfAiImage.generate({ prompt: promptText, engine: imageEngine });
            } catch (firstErr) {
              const firstCfErr = firstErr as Error & {
                code?: string;
                status?: number;
                retryAfter?: number;
              };
              if (firstCfErr.status === 429) {
                const waitMs = Math.min(
                  5000,
                  Math.max(1500, Math.round((firstCfErr.retryAfter || 3) * 1000)),
                );
                setPart1ImageBatchProgress(
                  `Chạm giới hạn tốc độ AI, đợi ${Math.ceil(waitMs / 1000)}s rồi thử lại ${itemLabel}...`,
                );
                await new Promise((resolve) => setTimeout(resolve, waitMs));
                res = await cfAiImage.generate({ prompt: promptText, engine: imageEngine });
              } else {
                throw firstErr;
              }
            }
            workingImages[optIdx] = res.url;
            succeeded += 1;
            const snapshotImages = [...workingImages];
            const allOptsHaveImg =
              snapshotImages.length >= currentQ.options.length &&
              snapshotImages.every((img) => Boolean(img?.trim()));
            setQuestions((prev) =>
              prev.map((qItem) =>
                qItem.tempId === target.tempId
                  ? {
                      ...qItem,
                      option_images: snapshotImages,
                      ...(allOptsHaveImg ? { needs_image: false } : {}),
                    }
                  : qItem,
              ),
            );
            if (
              (res.engine === 'azure-flux2-pro' || res.engine === 'azure-flux2-flex') &&
              attempted < totalImages
            ) {
              await new Promise((resolve) => setTimeout(resolve, 600));
            }
          } catch (imgErr) {
            const cfErr = imgErr as Error & { code?: string; status?: number };
            if (cfErr.status === 401 || cfErr.status === 429) {
              fatalErrorMsg = cfErr.message || 'Phiên đăng nhập hoặc giới hạn tạo ảnh bị gián đoạn.';
              break outer;
            }
            const errStr = cfErr.message || '';
            if (cfErr.code === 'NSFW_FILTERED' || cfErr.status === 422 || /8007|nsfw/i.test(errStr)) {
              blockedLabels.push(itemLabel);
            } else {
              errorLabels.push(`${itemLabel}${errStr ? `: ${errStr}` : ''}`);
            }
          }
        }
      }

      const failedCount = blockedLabels.length + errorLabels.length;
      if (fatalErrorMsg) {
        setError(
          `Đã dừng sớm (đã vẽ ${succeeded}/${totalImages} tranh): ${fatalErrorMsg}`,
        );
      } else if (failedCount === 0) {
        setAiStatus(
          `Đã vẽ & gắn xong ${succeeded}/${totalImages} tranh minh họa PET Part 1 bằng Workers AI!`,
        );
      } else {
        const parts: string[] = [];
        if (blockedLabels.length > 0) {
          parts.push(
            `${blockedLabels.length} tranh bị bộ lọc an toàn chặn (${blockedLabels.join(', ')})`,
          );
        }
        if (errorLabels.length > 0) {
          parts.push(`${errorLabels.length} tranh gặp lỗi (${errorLabels.join('; ')})`);
        }
        const summary = `Đã vẽ ${succeeded}/${totalImages} tranh (${parts.join('; ')} — giữ nguyên SVG fallback hoặc sửa mô tả để vẽ lại).`;
        if (succeeded > 0) {
          setAiStatus(summary);
        }
        setError(summary);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? `Lỗi khi vẽ hàng loạt tranh Part 1 (đã lưu ${succeeded}/${totalImages} tranh trước đó): ${err.message}`
          : 'Không thể vẽ hàng loạt tranh Part 1 lúc này.',
      );
    } finally {
      setGeneratingPart1ImagesBatch(false);
      setPart1ImageBatchProgress(null);
    }
  };

  const handleGenerateAllPendingListening = async (accent: 'en-US' | 'en-GB') => {
    if (generatingListeningBatch || pendingListeningGroups.length === 0) return;
    setError('');
    setAiStatus('');
    setGeneratingListeningBatch(true);
    try {
      const replacementMap = new Map<string, string>();
      for (let i = 0; i < pendingListeningGroups.length; i += 1) {
        const group = pendingListeningGroups[i];
        setListeningBatchProgress(
          `Đang tạo Audio Azure AI (${i + 1}/${pendingListeningGroups.length})...`,
        );
        const res = await generateListeningAudioWithAzure({
          script: group.block.transcript,
          accent,
          rate: '+0%',
        });
        const nextBlock = composeAudioFenceBlock({
          url: res.publicUrl,
          transcript: group.block.transcript,
          maxPlays: group.block.maxPlays,
          title: group.block.title,
        });
        const nextPassage = insertOrReplaceAudioBlockInPassage(group.rawPassage, nextBlock);
        replacementMap.set(group.rawPassage, nextPassage);
      }

      if (replacementMap.size > 0) {
        pushDiscreteUndoCheckpoint();
        setQuestions((prev) =>
          prev.map((qItem) => {
            const key = qItem.passage?.trim() || '';
            const nextPassage = replacementMap.get(key);
            return nextPassage ? { ...qItem, passage: nextPassage } : qItem;
          }),
        );
        setAiStatus(
          `Đã tạo & gắn xong ${replacementMap.size} file Audio Listening bằng Azure AI!`,
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? `Lỗi khi tạo hàng loạt Audio Listening: ${err.message}`
          : 'Không thể tạo hàng loạt Audio Listening lúc này.',
      );
    } finally {
      setGeneratingListeningBatch(false);
      setListeningBatchProgress(null);
    }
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
    const cleanReferenceNote = referenceNote.trim().normalize('NFC');
    const composedDescription = composeQuizDescription(cleanDescription, cleanReferenceNote);

    let effectiveVisibility = visibility;
    let downgradedModeration: { reason: string; issues: ModerationIssue[] } | null = null;
    if (visibility === 'public' || visibility === 'unlisted') {
      const moderation = moderateQuizForPublish({
        title: cleanTitle,
        description: cleanDescription,
        questions,
        visibility,
        language: quizLanguage,
        courseCode: selectedCourse?.code,
        courseName: selectedCourse?.name,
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
      const preparedQuestionRows = prepareQuestionRowsForSave(questions);
      const { savedQuizId, useCfPrimary } = await persistQuizWithQuestions({
        isEditing,
        quizId,
        userId: user.id,
        courseId,
        cleanTitle,
        cleanDescription: composedDescription,
        effectiveVisibility,
        quizDifficulty,
        quizLanguage,
        quizPurpose,
        isThptCourse,
        gradeLevel,
        isArchived,
        timeLimit,
        shuffleQuestions,
        shuffleOptions,
        activeTab,
        questions,
        preparedQuestionRows,
      });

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

      markR2CatalogJustUpdated();
      invalidateCache('quizzes:');
      invalidateCache('notes:');
      invalidateCache('courses:material-counts');
      invalidateCache('collections:');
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
      setError(formatQuizSaveError(err));
    } finally {
      setSaving(false);
    }
  };

  if (!user) {
    return <CreateQuizAuthGate />;
  }

  if (creatorMode === 'note' && !isEditing) {
    return (
      <NoteCreatorSection
        creatorMode={creatorMode}
        onSwitchCreatorMode={handleSwitchCreatorMode}
        urlNoteId={urlNoteId}
        urlCourseId={urlCourseId}
        fallbackCourseId={courseId}
        personalKeyPresent={personalKeyPresent}
        courses={trackCreateCourses}
        recentCourses={recentCourses}
        customCoursesCount={customCoursesCount}
        onRecordRecentCourse={recordRecentCourse}
        onCourseCreated={(created) => {
          setAllCourses((prev) => [...prev, created]);
          invalidateCache('courses:');
        }}
        onBusyChange={setNotePanelBusy}
        onDetectedVideoNote={() => handleSwitchCreatorMode('video')}
      />
    );
  }

  if (creatorMode === 'video' && !isEditing) {
    return (
      <VideoCreatorPanel
        creatorMode={creatorMode}
        onSwitchCreatorMode={handleSwitchCreatorMode}
        urlNoteId={urlNoteId}
        urlCourseId={urlCourseId}
        fallbackCourseId={courseId}
        courses={trackCreateCourses}
        recentCourses={recentCourses}
        onRecordRecentCourse={recordRecentCourse}
        onBusyChange={setNotePanelBusy}
      />
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <CreateQuizHeaderAndBanners
        isEditing={isEditing}
        creatorMode={creatorMode}
        onSwitchCreatorMode={handleSwitchCreatorMode}
        personalKeyPresent={personalKeyPresent}
        onOpenVideoGuide={() => setShowVideoGuide(true)}
        pendingPrefill={pendingPrefill}
        currentQuestionsCount={questions.length}
        onReplaceWithPrefill={() => {
          if (!pendingPrefill) return;
          if (pendingPrefill.prefillTitle) setTitle(pendingPrefill.prefillTitle);
          if (pendingPrefill.prefillCourseId) setCourseId(pendingPrefill.prefillCourseId);
          if (pendingPrefill.prefillVisibility) setVisibility(pendingPrefill.prefillVisibility);
          setQuestions(pendingPrefill.prefillQuestions || []);
          setActiveTab('manual');
          setPendingPrefill(null);
        }}
        onAppendPrefill={() => {
          if (!pendingPrefill) return;
          setQuestions((prev) => [...prev, ...(pendingPrefill.prefillQuestions || [])]);
          setActiveTab('manual');
          setPendingPrefill(null);
        }}
        onDismissPrefill={() => setPendingPrefill(null)}
        isAdminEditingOther={isAdminEditingOther}
        adminEditNote={adminEditNote}
        setAdminEditNote={setAdminEditNote}
      />

      {isEditing && loadingExistingQuiz && (
        <div className="hnue-glass-surface hnue-spotlight-card flex flex-col items-center justify-center gap-3 rounded-2xl p-10 text-center">
          <Loader2 className="h-8 w-8 animate-spin text-indigo-600 dark:text-indigo-400" />
          <div className="space-y-1">
            <p className="text-base font-bold text-slate-900 dark:text-slate-100">
              Đang tải dữ liệu bộ đề để chỉnh sửa...
            </p>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Đang đồng bộ thông tin đề thi và danh sách câu hỏi.
            </p>
          </div>
        </div>
      )}

      {isEditing && !loadingExistingQuiz && loadExistingError && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50/90 p-6 shadow-sm dark:border-rose-900/60 dark:bg-rose-950/40">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600 dark:bg-rose-900/60 dark:text-rose-300">
              <AlertCircle className="h-6 w-6" />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <h2 className="text-base font-bold text-rose-900 dark:text-rose-100">
                Không thể tải bộ đề để chỉnh sửa
              </h2>
              <p className="text-sm text-rose-700 dark:text-rose-300">
                {loadExistingError}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReloadExistingTick((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-rose-700"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Thử tải lại
                </button>
                {quizId && (
                  <Link
                    to={`/quiz/${quizId}`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-200 dark:hover:bg-rose-950"
                  >
                    Xem trang đề thi
                  </Link>
                )}
                <Link
                  to="/courses"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Quay lại Kho học phần
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {(!isEditing || (!loadingExistingQuiz && !loadExistingError)) && (
        <>
          {/* Author Reports Inbox (when editing) */}
          {isEditing && (
        <AuthorReportsInbox
          quizReports={quizReports}
          questions={questions}
          showResolvedReports={showResolvedReports}
          setShowResolvedReports={setShowResolvedReports}
          resolvingReportId={resolvingReportId}
          reportResolutionNotes={reportResolutionNotes}
          setReportResolutionNotes={setReportResolutionNotes}
          onResolveReport={handleResolveReport}
        />
      )}

      {/* Quiz Metadata Card */}
      <QuizMetadataCard
        isEditing={isEditing}
        lastLocalSavedAt={lastLocalSavedAt}
        hasRestoredEditDraft={hasRestoredEditDraft}
        editBaselineSnapshot={editBaselineSnapshot}
        currentEditSnapshot={currentEditSnapshot}
        onRestoreEditBaseline={handleRestoreEditBaseline}
        onResetDraft={handleResetDraft}
        title={title}
        setTitle={setTitle}
        description={description}
        setDescription={setDescription}
        referenceNote={referenceNote}
        setReferenceNote={setReferenceNote}
        courseId={courseId}
        courses={courses}
        trackCreateCourses={trackCreateCourses}
        pinnedThptCourses={pinnedThptCourses}
        recentCourses={recentCourses}
        onSelectCourse={handleSelectCourse}
        timeLimit={timeLimit}
        setTimeLimit={setTimeLimit}
        showQuickCourse={showQuickCourse}
        setShowQuickCourse={setShowQuickCourse}
        quickCourseCode={quickCourseCode}
        setQuickCourseCode={setQuickCourseCode}
        quickCourseName={quickCourseName}
        setQuickCourseName={setQuickCourseName}
        quickCourseCat={quickCourseCat}
        setQuickCourseCat={setQuickCourseCat}
        quickCourseDesc={quickCourseDesc}
        setQuickCourseDesc={setQuickCourseDesc}
        creatingQuickCourse={creatingQuickCourse}
        quickCourseError={quickCourseError}
        setQuickCourseError={setQuickCourseError}
        customCoursesCount={customCoursesCount}
        onQuickCreateCourse={handleQuickCreateCourse}
        quizDifficulty={quizDifficulty}
        setQuizDifficulty={setQuizDifficulty}
        isQuizDifficultyManualOverride={isQuizDifficultyManualOverride}
        setIsQuizDifficultyManualOverride={setIsQuizDifficultyManualOverride}
        isThptCourse={isThptCourse}
        gradeLevel={gradeLevel}
        setGradeLevel={setGradeLevel}
        quizLanguage={quizLanguage}
        setQuizLanguage={setQuizLanguage}
        visibility={visibility}
        setVisibility={setVisibility}
        shuffleQuestions={shuffleQuestions}
        setShuffleQuestions={setShuffleQuestions}
        shuffleOptions={shuffleOptions}
        setShuffleOptions={setShuffleOptions}
        isArchived={isArchived}
        setIsArchived={setIsArchived}
        history={history}
        renderHistoryChips={renderHistoryChips}
      />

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
          onToggleEnglishSkill={handleToggleEnglishSkill}
          onChangeEnglishPartCount={handleChangeEnglishPartCount}
          onApplyThptEnglishPreset={handleApplyThptEnglishPreset}
          onApplyPetReadingPreset={() => handleApplyEnglishCertPreset('pet')}
          onApplyPetWritingPreset={() => handleApplyEnglishCertPreset('pet_writing')}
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
          aiProvider={aiProvider}
          setAiProvider={setAiProvider}
          azureModel={azureModel}
          setAzureModel={setAzureModel}
          geminiModel={geminiModel}
          setGeminiModel={setGeminiModel}
          personalKeyPresent={personalKeyPresent}
          isAdmin={canUsePremiumAi}
          promptText={promptText}
          promptBatches={promptBatches}
          aiBatchCount={aiRequestBatchCount}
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
          convertInstruction={convertInstruction}
          setConvertInstruction={setConvertInstruction}
          convertImportReport={convertImportReport}
          convertPromptText={convertPromptText}
          onJumpToQuestionIndex={(idx) => {
            const target = questions[idx];
            if (!target) return;
            document
              .getElementById(`question-editor-${target.tempId}`)
              ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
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
        <QuizToolbarBar
          questions={questions}
          questionSummary={questionSummary}
          isEditing={isEditing}
          isEnglishCourse={isEnglishCourse}
          totalRequestedQuestions={totalRequestedQuestions}
          jumpToInput={jumpToInput}
          setJumpToInput={setJumpToInput}
          showJumpGrid={showJumpGrid}
          setShowJumpGrid={setShowJumpGrid}
          setCollapsedIds={setCollapsedIds}
          allCollapsed={allCollapsed}
          onToggleCollapseAll={handleToggleCollapseAll}
          onBalanceMcqAnswers={handleBalanceMcqAnswers}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onOpenSmartPaste={() => setShowSmartPaste(true)}
          onOpenImportFromQuiz={() => setShowImportFromQuiz(true)}
          onRunQuizLint={() => handleRunQuizLint()}
          onOpenQuizPreview={() => setShowQuizPreview(true)}
          saving={saving}
          onSaveQuiz={handleSaveQuiz}
          onAddBlankQuestion={addBlankQuestion}
          showBulkJsonEditor={showBulkJsonEditor}
          onToggleBulkJsonEditor={handleToggleBulkJsonEditor}
          onExportJson={handleExportJson}
          moderationBanner={moderationBanner}
          onDismissModerationBanner={() => setModerationBanner(null)}
          pendingListeningCount={pendingListeningGroups.length}
          generatingListeningBatch={generatingListeningBatch}
          listeningBatchProgress={listeningBatchProgress}
          onGenerateAllPendingListening={handleGenerateAllPendingListening}
          pendingPart1ImageCount={pendingPart1ImageTargets.length}
          generatingPart1ImagesBatch={generatingPart1ImagesBatch}
          part1ImageBatchProgress={part1ImageBatchProgress}
          onGenerateAllPart1Images={handleGenerateAllPart1Images}
          imageEngine={imageEngine}
          onChangeImageEngine={setImageEngine}
          canUsePremiumAi={canUsePremiumAi}
        />

        {lintIssues !== null && (
          <QuizTroubleshootPanel
            lintIssues={lintIssues}
            lintFilter={lintFilter}
            setLintFilter={setLintFilter}
            inspectIssuesMode={inspectIssuesMode}
            onToggleInspectMode={() => {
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
            onAutoFixSafe={handleAutoFixQuizSafe}
            onRemoveDuplicate={handleRemoveDuplicateQuizQuestion}
            onJumpAndFocus={handleJumpAndFocusIssue}
            onCopyIssueForAI={handleCopyQuizIssueForAI}
            copiedIssuePromptId={copiedIssuePromptId}
            onClose={() => {
              setLintIssues(null);
              setInspectIssuesMode(false);
            }}
          />
        )}

        <CreateQuizQuestionList
          questions={questions}
          selectedCourse={selectedCourse}
          targetQuestionId={targetQuestionId}
          imageEngine={imageEngine}
          onChangeImageEngine={setImageEngine}
          canUsePremiumAi={canUsePremiumAi}
          previewIdx={previewIdx}
          setPreviewIdx={setPreviewIdx}
          collapsedIds={collapsedIds}
          setCollapsedIds={setCollapsedIds}
          showBulkJsonEditor={showBulkJsonEditor}
          setShowBulkJsonEditor={setShowBulkJsonEditor}
          bulkJsonText={bulkJsonText}
          setBulkJsonText={setBulkJsonText}
          bulkJsonError={bulkJsonError}
          setBulkJsonError={setBulkJsonError}
          copiedBulkJson={copiedBulkJson}
          buildBulkJsonString={buildBulkJsonString}
          onCopyBulkJson={handleCopyBulkJson}
          onApplyBulkJson={handleApplyBulkJson}
          questionJsonDrafts={questionJsonDrafts}
          setQuestionJsonDrafts={setQuestionJsonDrafts}
          questionJsonErrors={questionJsonErrors}
          setQuestionJsonErrors={setQuestionJsonErrors}
          copiedQuestionJsonId={copiedQuestionJsonId}
          lintHighlightsByTempId={lintHighlightsByTempId}
          onSwitchType={switchQuestionType}
          onUpdateQuestion={updateQuestion}
          onUpdatePassageRange={handleUpdatePassageRange}
          onUpdateOption={updateOption}
          onUpdateTrueFalseAnswer={updateTrueFalseAnswer}
          onAddTrueFalseSubItem={addTrueFalseSubItem}
          onRemoveTrueFalseSubItem={removeTrueFalseSubItem}
          onUpdateShortAnswerItem={updateShortAnswerItem}
          onAddShortAnswerVariant={addShortAnswerVariant}
          onRemoveShortAnswerVariant={removeShortAnswerVariant}
          onMoveQuestion={handleMoveQuestion}
          onDuplicateQuestion={handleDuplicateQuestion}
          onDeleteQuestion={(idx) => {
            if (!window.confirm(`Xóa câu hỏi #${idx + 1}?`)) return;
            pushDiscreteUndoCheckpoint();
            setQuestions((prev) => prev.filter((_, i) => i !== idx));
          }}
          onToggleSingleQuestionJson={handleToggleSingleQuestionJson}
          onCopySingleQuestionJson={handleCopySingleQuestionJson}
          onApplySingleQuestionJson={handleApplySingleQuestionJson}
        />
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
        courseCode={selectedCourse?.code}
        courseName={selectedCourse?.name}
        isEnglishCourse={isEnglishCourse}
        timeLimit={timeLimit}
        questions={questions}
        isEducationPsychCourse={isEducationPsychCourse}
        shortAnswerWeight={previewShortAnswerWeight}
        onClose={() => setShowQuizPreview(false)}
      />

      <QuizVideoGuideModal open={showVideoGuide} onClose={() => setShowVideoGuide(false)} />
        </>
      )}
    </div>
  );
};
