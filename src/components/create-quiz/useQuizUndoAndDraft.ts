import { useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import type { QuizPurpose } from '../../lib/ai';
import type {
  Difficulty,
  DraftQuestion,
  QuizLanguage,
  Visibility,
} from '../../types/database';
import {
  buildEditQuizSnapshot,
  clearEditDraft,
  CREATE_DRAFT_KEY,
  saveEditDraft,
  writeStorageJson,
  type CreateDraft,
} from './quizDraftHelpers';
import {
  areQuizSnapshotsEqual,
  cloneDraftQuestions,
  cloneQuizSnapshot,
  isTextEditableEventTarget,
  MAX_QUIZ_UNDO_STEPS,
  type QuizEditorSnapshot,
} from './quizEditorHistory';

interface UseQuizUndoAndDraftParams {
  isEditing: boolean;
  quizId?: string;
  creatorMode: 'quiz' | 'note' | 'video';
  title: string;
  setTitle: (val: string) => void;
  description: string;
  setDescription: (val: string) => void;
  referenceNote: string;
  setReferenceNote: (val: string) => void;
  topic: string;
  sourceText: string;
  courseId: string;
  setCourseId: (val: string) => void;
  visibility: Visibility;
  setVisibility: (val: Visibility) => void;
  quizDifficulty: Difficulty;
  setQuizDifficulty: (val: Difficulty) => void;
  setIsQuizDifficultyManualOverride: (v: boolean) => void;
  isArchived: boolean;
  setIsArchived: (v: boolean) => void;
  quizLanguage: QuizLanguage;
  setQuizLanguage: (val: QuizLanguage) => void;
  quizPurpose: QuizPurpose;
  setQuizPurpose: (val: QuizPurpose) => void;
  timeLimit: number;
  setTimeLimit: (val: number) => void;
  shuffleQuestions: boolean;
  setShuffleQuestions: (v: boolean) => void;
  shuffleOptions: boolean;
  setShuffleOptions: (v: boolean) => void;
  adminEditNote: string;
  setAdminEditNote: (val: string) => void;
  questions: DraftQuestion[];
  setQuestions: React.Dispatch<React.SetStateAction<DraftQuestion[]>>;
  editBaselineSnapshot: string | null;
  editServerBaselineRef: React.MutableRefObject<QuizEditorSnapshot | null>;
  setHasRestoredEditDraft: (v: boolean) => void;
  setLastLocalSavedAt: (val: string) => void;
  setAiStatus: (val: string) => void;
  justPublishedRef: React.MutableRefObject<boolean>;
  skipAutoDraftRef: React.MutableRefObject<boolean>;
  modalOpenFlags: {
    showSmartPaste: boolean;
    showImportFromQuiz: boolean;
    showQuizPreview: boolean;
    showVideoGuide: boolean;
    showBulkJsonEditor: boolean;
  };
}

export function useQuizUndoAndDraft(params: UseQuizUndoAndDraftParams) {
  const {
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
    modalOpenFlags,
  } = params;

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

  const currentEditSnapshot = useMemo(
    () =>
      isEditing
        ? buildEditQuizSnapshot({
            title,
            description,
            referenceNote,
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
      referenceNote,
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

  // Keep synchronous snapshot reference for Undo/Redo and background draft flushes
  const currentEditorSnapshotObj: QuizEditorSnapshot = {
    title,
    description,
    referenceNote,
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

  const clearHistoryStacksOnly = () => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    setUndoCount(0);
    setRedoCount(0);
    setHasUncommittedTyping(false);
    committedSnapRef.current = null;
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
    setReferenceNote(snap.referenceNote);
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
        modalOpenFlags.showSmartPaste ||
        modalOpenFlags.showImportFromQuiz ||
        modalOpenFlags.showQuizPreview ||
        modalOpenFlags.showVideoGuide ||
        modalOpenFlags.showBulkJsonEditor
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
        referenceNote,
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

    if (!title && !description && !referenceNote && !topic && !sourceText && questions.length === 0) {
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
      referenceNote,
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
      } else if (!title && !description && !referenceNote && !topic && !sourceText && questions.length === 0) {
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
    referenceNote,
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
    setReferenceNote(baseline.referenceNote);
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

  const canUndo = undoCount > 0 || hasUncommittedTyping;
  const canRedo = redoCount > 0;

  return {
    currentEditSnapshot,
    currentEditorSnapshotObj,
    flushDraftNow: () => flushQuizDraftRef.current(),
    resetHistoryBaseline,
    clearHistoryStacksOnly,
    pushDiscreteUndoCheckpoint,
    handleUndo,
    handleRedo,
    canUndo,
    canRedo,
    handleRestoreEditBaseline,
  };
}
