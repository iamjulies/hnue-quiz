import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { DEFAULT_ADMIN_EDIT_NOTE, isAdminEmail, sendAdminEditNotification } from '../../lib/admin';
import {
  buildStudyNoteCopyPrompt,
  generateStudyNoteWithAI,
  getPersonalGeminiKey,
  shouldDefaultToEnglishLanguage,
  stripCitationTags,
  type AiProviderMode,
} from '../../lib/ai';
import { invalidateCache } from '../../lib/cache';
import { cfContent, isCfPrimaryActive } from '../../lib/cfDataApi';
import { isThptCourseContext } from '../../lib/courses';
import { normalizeGradeLevel } from '../../lib/studyTrack';
import {
  EDGE_UPLOAD_BINARY_LIMIT_BYTES,
  formatFileSize,
  MAX_UPLOAD_FILES,
  parseUploadedSourceFiles,
  type UploadedSourceFile,
} from '../../lib/fileUpload';
import {
  fetchFromR2Cdn,
  markR2CatalogJustUpdated,
  supabase,
  syncRecordToD1,
} from '../../lib/supabase';
import { parseVideoStudyNote } from '../../lib/videoNotes';
import type { Course, GradeLevel, QuizLanguage, StudyNote } from '../../types/database';
import {
  clearNoteComposerDraft,
  loadNoteComposerDraft,
  NoteComposer,
  saveNoteComposerDraft,
  type NoteComposerTab,
  type NoteDraftSnapshot,
  type NoteEditorLayout,
} from './NoteComposer';

const DEFAULT_NOTE_TEMPLATE =
  '## Công thức trọng tâm\n\n$$\\ce{A + B <=> C + D}$$\n\n- Ghi chú 1: $\\Delta G^\\circ = -RT\\ln K$';

const MAX_UNDO_STEPS = 40;

interface NoteUndoSnapshot {
  title: string;
  summary: string;
  content: string;
  courseId: string;
}

function getEditNoteDraftKey(noteId: string): string {
  return `hnue-note-edit-draft:${noteId}`;
}

function loadEditNoteDraft(noteId: string): NoteDraftSnapshot | null {
  try {
    const raw = localStorage.getItem(getEditNoteDraftKey(noteId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NoteDraftSnapshot>;
    if (!parsed || typeof parsed.content !== 'string') return null;
    return {
      courseId: typeof parsed.courseId === 'string' ? parsed.courseId : '',
      title: typeof parsed.title === 'string' ? parsed.title : '',
      summary: typeof parsed.summary === 'string' ? parsed.summary : '',
      content: parsed.content,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function saveEditNoteDraft(noteId: string, draft: NoteDraftSnapshot): void {
  try {
    localStorage.setItem(getEditNoteDraftKey(noteId), JSON.stringify(draft));
  } catch {
    // ignore storage errors
  }
}

function clearEditNoteDraft(noteId: string): void {
  try {
    localStorage.removeItem(getEditNoteDraftKey(noteId));
  } catch {
    // ignore storage errors
  }
}

function formatHm(ts = Date.now()): string {
  return new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

function snapshotsEqual(a: NoteUndoSnapshot, b: NoteUndoSnapshot): boolean {
  return (
    a.title === b.title &&
    a.summary === b.summary &&
    a.content === b.content &&
    a.courseId === b.courseId
  );
}

interface StudyNoteEditorPanelProps {
  noteId?: string | null;
  courses: Course[];
  allCourses?: Course[];
  recentCourses?: Course[];
  customCoursesCount?: number;
  onRecordRecentCourse?: (courseId: string) => void;
  onCourseCreated?: (course: Course) => void;
  initialCourseId?: string;
  onBusyChange?: (busy: boolean) => void;
  onDetectedVideoNote?: () => void;
}

export const StudyNoteEditorPanel: React.FC<StudyNoteEditorPanelProps> = ({
  noteId = null,
  courses,
  allCourses = courses,
  recentCourses = [],
  customCoursesCount = 0,
  onRecordRecentCourse,
  onCourseCreated,
  initialCourseId = '',
  onBusyChange,
  onDetectedVideoNote,
}) => {
  const { user } = useAuth();
  const isAdmin = isAdminEmail(user?.email);
  const navigate = useNavigate();

  const [editingNoteId, setEditingNoteId] = useState<string | null>(noteId ?? null);
  const [editingNoteAuthorId, setEditingNoteAuthorId] = useState<string | null>(null);
  const [adminEditNote, setAdminEditNote] = useState('');
  const [loadingNote, setLoadingNote] = useState(Boolean(noteId));

  const [initialCreateDraft] = useState<NoteDraftSnapshot | null>(() =>
    noteId ? null : loadNoteComposerDraft(),
  );

  const [courseId, setCourseId] = useState<string>(() => {
    if (!noteId && initialCreateDraft?.courseId) return initialCreateDraft.courseId;
    return initialCourseId || courses[0]?.id || '';
  });
  const [title, setTitle] = useState<string>(() =>
    !noteId && initialCreateDraft?.title ? initialCreateDraft.title : '',
  );
  const [summary, setSummary] = useState<string>(() =>
    !noteId && initialCreateDraft?.summary ? initialCreateDraft.summary : '',
  );
  const [content, setContent] = useState<string>(() =>
    !noteId && initialCreateDraft?.content ? initialCreateDraft.content : DEFAULT_NOTE_TEMPLATE,
  );
  const [noteLanguage, setNoteLanguage] = useState<QuizLanguage>('vi');
  const [gradeLevel, setGradeLevel] = useState<GradeLevel>('thptqg');
  const [composerTab, setComposerTab] = useState<NoteComposerTab>(() =>
    noteId ||
    (!noteId && initialCreateDraft?.content && initialCreateDraft.content !== DEFAULT_NOTE_TEMPLATE)
      ? 'manual'
      : 'prompt',
  );
  const [editorLayout, setEditorLayout] = useState<NoteEditorLayout>('split');
  const [aiTopic, setAiTopic] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState<UploadedSourceFile[]>([]);
  const [generating, setGenerating] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiStatus, setAiStatus] = useState('');
  const [saving, setSaving] = useState(false);

  const [hasLocalDraft, setHasLocalDraft] = useState<boolean>(() =>
    Boolean(!noteId && initialCreateDraft),
  );
  const [lastSavedAt, setLastSavedAt] = useState<string>(() =>
    !noteId && initialCreateDraft?.updatedAt ? formatHm(initialCreateDraft.updatedAt) : '',
  );

  const serverBaselineRef = useRef<NoteUndoSnapshot | null>(null);
  const justSavedRef = useRef(false);
  const skipNextAutoDraftRef = useRef(false);

  // Undo / Redo state
  const undoStackRef = useRef<NoteUndoSnapshot[]>([]);
  const redoStackRef = useRef<NoteUndoSnapshot[]>([]);
  const committedSnapRef = useRef<NoteUndoSnapshot>({
    title,
    summary,
    content,
    courseId,
  });
  const applyingHistoryRef = useRef(false);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);

  const syncHistoryCounts = useCallback(() => {
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);
  }, []);

  const currentSnap: NoteUndoSnapshot = useMemo(
    () => ({ title, summary, content, courseId }),
    [title, summary, content, courseId],
  );
  const latestSnapRef = useRef<NoteUndoSnapshot>(currentSnap);
  latestSnapRef.current = currentSnap;

  useEffect(() => {
    onBusyChange?.(saving || generating);
    return () => onBusyChange?.(false);
  }, [saving, generating, onBusyChange]);

  useEffect(() => {
    if (!generating) {
      setElapsedSeconds(0);
      return;
    }
    setElapsedSeconds(0);
    const id = window.setInterval(() => setElapsedSeconds((p) => p + 1), 1000);
    return () => window.clearInterval(id);
  }, [generating]);

  useEffect(() => {
    if (!noteId && !courseId && courses.length > 0) {
      const target = initialCourseId && courses.some((c) => c.id === initialCourseId)
        ? initialCourseId
        : courses[0].id;
      setCourseId(target);
    }
  }, [noteId, courseId, courses, initialCourseId]);

  const applyDefaultLanguageForCourse = useCallback(
    (targetCourseId?: string) => {
      const targetCourse = courses.find((c) => c.id === targetCourseId);
      setNoteLanguage(
        targetCourse &&
          shouldDefaultToEnglishLanguage({
            courseCode: targetCourse.code,
            courseName: targetCourse.name,
            courseSchool: targetCourse.school,
          })
          ? 'en'
          : 'vi',
      );
    },
    [courses],
  );

  // Load note when editing (?mode=note&noteId=...)
  useEffect(() => {
    if (!noteId) {
      setEditingNoteId(null);
      setEditingNoteAuthorId(null);
      serverBaselineRef.current = null;
      setLoadingNote(false);
      return;
    }
    let active = true;
    setLoadingNote(true);
    setAiError('');
    setAiStatus('');

    const loadNote = async () => {
      try {
        let fetched: StudyNote | null = null;
        if (isCfPrimaryActive()) {
          fetched = await fetchFromR2Cdn<StudyNote>(`notes/${noteId}.json`).catch(() => null);
          if (!fetched) {
            const list = await fetchFromR2Cdn<StudyNote[]>('catalog/study_notes.json').catch(
              () => null,
            );
            fetched = Array.isArray(list) ? list.find((n) => n.id === noteId) ?? null : null;
          }
        }
        if (!fetched || !fetched.content) {
          const { data } = await supabase
            .from('study_notes')
            .select('*, course:courses(*), author:profiles(id, full_name, student_class, school, avatar_url)')
            .eq('id', noteId)
            .single();
          if (data) fetched = data as StudyNote;
        }
        if (!active) return;
        if (!fetched) {
          setAiError('Không tìm thấy bài lý thuyết để chỉnh sửa.');
          setLoadingNote(false);
          return;
        }

        if (onDetectedVideoNote && parseVideoStudyNote(fetched).isVideo) {
          onDetectedVideoNote();
          return;
        }

        const baseline: NoteUndoSnapshot = {
          courseId: fetched.course_id || courses[0]?.id || '',
          title: fetched.title || '',
          summary: fetched.summary || '',
          content: fetched.content || DEFAULT_NOTE_TEMPLATE,
        };
        serverBaselineRef.current = baseline;
        setEditingNoteId(fetched.id);
        setEditingNoteAuthorId(fetched.author_id ?? null);
        setNoteLanguage(fetched.language === 'en' ? 'en' : 'vi');
        setGradeLevel(normalizeGradeLevel(fetched.grade_level) ?? 'thptqg');
        setComposerTab('manual');
        setEditorLayout('split');

        const localEdit = loadEditNoteDraft(fetched.id);
        const differsFromBaseline =
          localEdit &&
          (localEdit.title !== baseline.title ||
            localEdit.summary !== baseline.summary ||
            localEdit.content !== baseline.content ||
            (localEdit.courseId && localEdit.courseId !== baseline.courseId));

        applyingHistoryRef.current = true;
        if (differsFromBaseline && localEdit) {
          const restored: NoteUndoSnapshot = {
            courseId: localEdit.courseId || baseline.courseId,
            title: localEdit.title,
            summary: localEdit.summary,
            content: localEdit.content,
          };
          setCourseId(restored.courseId);
          setTitle(restored.title);
          setSummary(restored.summary);
          setContent(restored.content);
          committedSnapRef.current = restored;
          setHasLocalDraft(true);
          setLastSavedAt(formatHm(localEdit.updatedAt));
        } else {
          setCourseId(baseline.courseId);
          setTitle(baseline.title);
          setSummary(baseline.summary);
          setContent(baseline.content);
          committedSnapRef.current = baseline;
          setHasLocalDraft(false);
          setLastSavedAt('');
        }
        undoStackRef.current = [];
        redoStackRef.current = [];
        syncHistoryCounts();
        requestAnimationFrame(() => {
          applyingHistoryRef.current = false;
        });
      } catch (err) {
        if (active) {
          setAiError(err instanceof Error ? err.message : 'Không thể tải bài lý thuyết.');
        }
      } finally {
        if (active) setLoadingNote(false);
      }
    };

    void loadNote();
    return () => {
      active = false;
    };
  }, [noteId]);

  // Debounced Undo checkpoint for typing edits (~700ms)
  useEffect(() => {
    if (loadingNote) return;
    if (applyingHistoryRef.current) return;
    if (snapshotsEqual(currentSnap, committedSnapRef.current)) return;

    const timer = window.setTimeout(() => {
      if (applyingHistoryRef.current) return;
      if (snapshotsEqual(latestSnapRef.current, committedSnapRef.current)) return;
      undoStackRef.current = [
        ...undoStackRef.current.slice(-(MAX_UNDO_STEPS - 1)),
        committedSnapRef.current,
      ];
      redoStackRef.current = [];
      committedSnapRef.current = latestSnapRef.current;
      syncHistoryCounts();
    }, 700);

    return () => window.clearTimeout(timer);
  }, [currentSnap, loadingNote, syncHistoryCounts]);

  const flushDraftToStorage = useCallback(
    (snap: NoteUndoSnapshot) => {
      if (justSavedRef.current || skipNextAutoDraftRef.current || loadingNote) return;
      const now = Date.now();
      if (editingNoteId) {
        const base = serverBaselineRef.current;
        if (base && snapshotsEqual(snap, base)) {
          clearEditNoteDraft(editingNoteId);
          setHasLocalDraft(false);
          setLastSavedAt('');
          return;
        }
        saveEditNoteDraft(editingNoteId, { ...snap, updatedAt: now });
        setHasLocalDraft(true);
        setLastSavedAt(formatHm(now));
      } else {
        const hasMeaningful =
          Boolean(snap.title.trim()) ||
          Boolean(snap.summary.trim()) ||
          (Boolean(snap.content.trim()) && snap.content !== DEFAULT_NOTE_TEMPLATE);
        if (!hasMeaningful) {
          clearNoteComposerDraft();
          setHasLocalDraft(false);
          setLastSavedAt('');
          return;
        }
        saveNoteComposerDraft({ ...snap, updatedAt: now });
        setHasLocalDraft(true);
        setLastSavedAt(formatHm(now));
      }
    },
    [editingNoteId, loadingNote],
  );

  // Auto-save debounce (~400ms) + flush on unmount / route change / pagehide / hidden
  useEffect(() => {
    if (loadingNote) return;
    const timer = window.setTimeout(() => {
      flushDraftToStorage(currentSnap);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [currentSnap, loadingNote, flushDraftToStorage]);

  useEffect(() => {
    const flushNow = () => flushDraftToStorage(latestSnapRef.current);
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisChange);
      flushNow();
    };
  }, [flushDraftToStorage]);

  const applySnapshot = useCallback((target: NoteUndoSnapshot) => {
    applyingHistoryRef.current = true;
    setCourseId(target.courseId);
    setTitle(target.title);
    setSummary(target.summary);
    setContent(target.content);
    committedSnapRef.current = target;
    requestAnimationFrame(() => {
      applyingHistoryRef.current = false;
    });
  }, []);

  const handleUndo = useCallback(() => {
    const latest = latestSnapRef.current;
    // If uncommitted typing delta exists, first revert back to committedSnapRef
    if (!snapshotsEqual(latest, committedSnapRef.current)) {
      redoStackRef.current = [...redoStackRef.current.slice(-(MAX_UNDO_STEPS - 1)), latest];
      applySnapshot(committedSnapRef.current);
      syncHistoryCounts();
      return;
    }
    if (undoStackRef.current.length === 0) return;
    const prev = undoStackRef.current[undoStackRef.current.length - 1];
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    redoStackRef.current = [...redoStackRef.current.slice(-(MAX_UNDO_STEPS - 1)), latest];
    applySnapshot(prev);
    syncHistoryCounts();
  }, [applySnapshot, syncHistoryCounts]);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0) return;
    const next = redoStackRef.current[redoStackRef.current.length - 1];
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    undoStackRef.current = [
      ...undoStackRef.current.slice(-(MAX_UNDO_STEPS - 1)),
      latestSnapRef.current,
    ];
    applySnapshot(next);
    syncHistoryCounts();
  }, [applySnapshot, syncHistoryCounts]);

  // Global Ctrl+Z / Ctrl+Y shortcut (outside text inputs/textareas so Vietnamese typing is preserved)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;

      const active = document.activeElement as HTMLElement | null;
      const isTextControl = Boolean(
        active &&
          (active.tagName === 'TEXTAREA' ||
            active.isContentEditable ||
            (active.tagName === 'INPUT' &&
              !['checkbox', 'radio', 'button', 'submit', 'range', 'file'].includes(
                (active as HTMLInputElement).type,
              ))),
      );
      if (isTextControl) return;

      e.preventDefault();
      if (key === 'y' || (key === 'z' && e.shiftKey)) {
        handleRedo();
      } else {
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const pushInstantCheckpoint = useCallback(
    (beforeSnap: NoteUndoSnapshot) => {
      undoStackRef.current = [
        ...undoStackRef.current.slice(-(MAX_UNDO_STEPS - 1)),
        beforeSnap,
      ];
      redoStackRef.current = [];
      syncHistoryCounts();
    },
    [syncHistoryCounts],
  );

  const handleClearDraft = () => {
    skipNextAutoDraftRef.current = true;
    pushInstantCheckpoint(latestSnapRef.current);
    if (editingNoteId && serverBaselineRef.current) {
      clearEditNoteDraft(editingNoteId);
      applySnapshot(serverBaselineRef.current);
      setHasLocalDraft(false);
      setLastSavedAt('');
      setAiStatus('Đã khôi phục nội dung gốc của bài lý thuyết.');
    } else {
      clearNoteComposerDraft();
      const resetCid = initialCourseId || courses[0]?.id || courseId;
      applySnapshot({
        courseId: resetCid,
        title: '',
        summary: '',
        content: DEFAULT_NOTE_TEMPLATE,
      });
      setHasLocalDraft(false);
      setLastSavedAt('');
      setAiTopic('');
      setSourceText('');
      setUploadedFiles([]);
    }
    requestAnimationFrame(() => {
      skipNextAutoDraftRef.current = false;
    });
  };

  const selectedCourse = courses.find((c) => c.id === courseId);
  const isSelectedThptCourse = isThptCourseContext({
    courseCode: selectedCourse?.code,
    courseSchool: selectedCourse?.school,
  });
  const selectedCourseName = selectedCourse
    ? `${selectedCourse.code} — ${selectedCourse.name}`
    : 'Học phần HNUE';
  const totalUploadedSize = uploadedFiles.reduce((sum, f) => sum + f.size, 0);
  const binaryFiles = uploadedFiles.filter((f) => f.kind === 'binary' && f.base64);
  const totalBinarySize = binaryFiles.reduce((sum, f) => sum + f.size, 0);
  const personalKeyPresent = Boolean(getPersonalGeminiKey());
  const [aiProvider, setAiProvider] = useState<AiProviderMode>(() =>
    personalKeyPresent ? 'gemini' : 'azure',
  );
  const [azureModel, setAzureModel] = useState<string>('gpt-5.4-nano');
  const [geminiModel, setGeminiModel] = useState<string>('auto');
  const exceedsEdgeLimit =
    aiProvider === 'gemini' && !personalKeyPresent && totalBinarySize > EDGE_UPLOAD_BINARY_LIMIT_BYTES;

  const combinedTextContent = [
    ...uploadedFiles
      .filter((f) => f.kind === 'text' && f.extractedText)
      .map((f) => `--- Nội dung từ tệp ${f.name} ---\n${f.extractedText}`),
    sourceText.trim(),
  ]
    .filter(Boolean)
    .join('\n\n');

  const promptText = buildStudyNoteCopyPrompt({
    courseName: selectedCourseName,
    courseCode: selectedCourse?.code,
    courseCategory: selectedCourse?.category,
    topic: aiTopic.trim() || title.trim() || selectedCourseName,
    language: noteLanguage,
    gradeLevel: isSelectedThptCourse ? gradeLevel : null,
    textContent: combinedTextContent,
    attachedFileNames: binaryFiles.map((f) => f.name),
  });

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = '';
    if (selected.length === 0) return;
    setAiError('');
    const { added, error: uploadErr } = await parseUploadedSourceFiles(selected, uploadedFiles);
    if (added.length > 0) {
      setUploadedFiles((prev) => [...prev, ...added]);
      setAiStatus(
        `Đã thêm ${added.length} tệp tài liệu (${uploadedFiles.length + added.length}/${MAX_UPLOAD_FILES} tệp).`,
      );
    }
    if (uploadErr) setAiError(uploadErr);
  };

  const handleRemoveFile = (id: string) => {
    setUploadedFiles((prev) => prev.filter((f) => f.id !== id));
    setAiError('');
  };

  const handleGenerateSummaryAI = async () => {
    setAiError('');
    setAiStatus('');
    if (!combinedTextContent.trim() && binaryFiles.length === 0 && !aiTopic.trim()) {
      setAiError('Hãy nhập chủ đề, dán giáo trình hoặc tải tệp PDF/DOCX lên để AI tóm tắt.');
      return;
    }
    if (aiProvider === 'azure' && binaryFiles.length > 0) {
      setAiError(
        'Azure AI Server hiện chỉ xử lý nội dung văn bản (DOCX, TXT/MD hoặc text dán). Để AI đọc tệp PDF/Ảnh trực tiếp, hãy chuyển sang "Gemini API Key cá nhân" hoặc dùng tab Copy Prompt.',
      );
      return;
    }
    if (aiProvider === 'gemini' && !personalKeyPresent) {
      setAiError(
        'Bạn chưa nhập Gemini API Key cá nhân. Hãy thêm key trong Hồ sơ/Cài đặt hoặc chọn nguồn "Azure AI Server (Miễn phí - Không cần Key)".',
      );
      return;
    }
    if (exceedsEdgeLimit) {
      setAiError(
        `Tổng dung lượng tệp PDF/Ảnh (${formatFileSize(totalBinarySize)}) đang vượt ngưỡng ~6MB của AI chung. Hãy xóa bớt tệp, nhập Gemini API Key cá nhân trong Cài đặt (hỗ trợ tối đa 15MB), hoặc dùng tab Copy Prompt.`,
      );
      return;
    }

    setGenerating(true);
    try {
      const { note, source, model } = await generateStudyNoteWithAI({
        courseName: selectedCourseName,
        courseCode: selectedCourse?.code,
        courseCategory: selectedCourse?.category,
        topic: aiTopic.trim() || title.trim(),
        language: noteLanguage,
        gradeLevel: isSelectedThptCourse ? gradeLevel : null,
        textContent: combinedTextContent,
        files: binaryFiles.map((f) => ({
          name: f.name,
          mimeType: f.mimeType,
          base64: f.base64!,
        })),
        aiProvider,
        azureModel,
        geminiModel,
      });

      const nextTitle =
        !title.trim() || !editingNoteId
          ? note.title || aiTopic.trim() || `Tóm tắt ${selectedCourseName}`
          : title;
      const nextSummary = note.summary || '';
      const nextContent = note.content;
      pushInstantCheckpoint(latestSnapRef.current);
      applySnapshot({
        courseId,
        title: nextTitle,
        summary: nextSummary,
        content: nextContent,
      });
      setComposerTab('manual');
      setEditorLayout('split');
      const sourceLabel =
        source === 'azure-server'
          ? 'Azure AI Server'
          : source === 'personal-key'
            ? 'Gemini Key cá nhân'
            : 'AI chung của lớp';
      setAiStatus(
        `Đã tạo xong bản tóm tắt (${sourceLabel}${
          model ? ` • ${model}` : ''
        }). Kiểm tra lại bên dưới rồi bấm đăng lên thư viện lớp!`,
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Lỗi khi gọi AI tóm tắt tài liệu.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyPrompt = () => {
    navigator.clipboard.writeText(promptText);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!title.trim() || !content.trim()) {
      setAiError('Vui lòng nhập đầy đủ tiêu đề và nội dung tóm tắt.');
      return;
    }

    setAiError('');
    setSaving(true);
    const cleanTitle = stripCitationTags(title).trim().normalize('NFC');
    const cleanSummary = stripCitationTags(summary).trim().normalize('NFC');
    const cleanContent = stripCitationTags(content).trim().normalize('NFC');
    const isAdminEditingOtherNote = Boolean(
      editingNoteId && isAdmin && editingNoteAuthorId && editingNoteAuthorId !== user.id,
    );

    try {
      let savedNoteId = editingNoteId || '';
      if (editingNoteId) {
        const nextGradeLevel = isSelectedThptCourse ? gradeLevel : null;
        if (isCfPrimaryActive()) {
          const updated = await cfContent.saveStudyNote({
            id: editingNoteId,
            course_id: courseId,
            title: cleanTitle,
            summary: cleanSummary,
            content: cleanContent,
            language: noteLanguage,
            grade_level: nextGradeLevel,
          });
          savedNoteId = updated.id;
        } else {
          const { data, error } = await supabase
            .from('study_notes')
            .update({
              course_id: courseId,
              title: cleanTitle,
              summary: cleanSummary,
              content: cleanContent,
              language: noteLanguage,
              grade_level: nextGradeLevel,
              updated_at: new Date().toISOString(),
            })
            .eq('id', editingNoteId)
            .select('id')
            .single();
          if (error) throw error;
          savedNoteId = data?.id || editingNoteId;
          syncRecordToD1('study_notes', savedNoteId);
        }

        if (isAdminEditingOtherNote && user?.id) {
          await sendAdminEditNotification({
            ownerId: editingNoteAuthorId,
            adminUserId: user.id,
            targetType: 'study_note',
            targetId: savedNoteId,
            targetTitle: cleanTitle,
            editNote: adminEditNote,
          });
        }
        clearEditNoteDraft(editingNoteId);
      } else {
        const nextGradeLevel = isSelectedThptCourse ? gradeLevel : null;
        if (isCfPrimaryActive()) {
          const created = await cfContent.saveStudyNote({
            course_id: courseId,
            title: cleanTitle,
            summary: cleanSummary,
            content: cleanContent,
            language: noteLanguage,
            grade_level: nextGradeLevel,
          });
          savedNoteId = created.id;
        } else {
          const { data, error } = await supabase
            .from('study_notes')
            .insert({
              course_id: courseId,
              title: cleanTitle,
              summary: cleanSummary,
              content: cleanContent,
              language: noteLanguage,
              grade_level: nextGradeLevel,
              author_id: user.id,
              is_official: false,
            })
            .select('id')
            .single();
          if (error) throw error;
          savedNoteId = data?.id || '';
          if (savedNoteId) syncRecordToD1('study_notes', savedNoteId);
        }
        clearNoteComposerDraft();
      }

      justSavedRef.current = true;
      markR2CatalogJustUpdated();
      invalidateCache('quizzes:');
      invalidateCache('notes:');
      invalidateCache('courses:material-counts');
      invalidateCache('collections:');
      navigate(savedNoteId ? `/notes/${savedNoteId}` : '/courses?tab=notes');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Không thể lưu bài tóm tắt.');
    } finally {
      setSaving(false);
    }
  };

  if (loadingNote) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-12 text-sm font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-900">
        <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
        Đang tải bài lý thuyết để chỉnh sửa...
      </div>
    );
  }

  const isAdminEditingOtherNote = Boolean(
    editingNoteId && isAdmin && editingNoteAuthorId && editingNoteAuthorId !== user?.id,
  );

  return (
    <div className="space-y-4">
      {isAdminEditingOtherNote && (
        <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-100">
          <div className="flex items-center gap-2 font-extrabold">
            <ShieldCheck className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              Đang chỉnh sửa bài lý thuyết với quyền Admin — Tác giả gốc sẽ nhận thông báo sau khi lưu.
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

      <NoteComposer
        editingNoteId={editingNoteId}
        onCancelEdit={() => navigate(editingNoteId ? `/notes/${editingNoteId}` : '/courses?tab=notes')}
        courses={courses}
        allCourses={allCourses}
        recentCourses={recentCourses}
        customCoursesCount={customCoursesCount}
        onCourseCreated={onCourseCreated}
        courseId={courseId}
        setCourseId={(nextCid) => {
          setCourseId(nextCid);
          onRecordRecentCourse?.(nextCid);
          if (!editingNoteId) applyDefaultLanguageForCourse(nextCid);
        }}
        title={title}
        setTitle={setTitle}
        summary={summary}
        setSummary={setSummary}
        content={content}
        setContent={setContent}
        language={noteLanguage}
        setLanguage={setNoteLanguage}
        gradeLevel={gradeLevel}
        setGradeLevel={setGradeLevel}
        composerTab={composerTab}
        setComposerTab={setComposerTab}
        editorLayout={editorLayout}
        setEditorLayout={setEditorLayout}
        aiTopic={aiTopic}
        setAiTopic={setAiTopic}
        sourceText={sourceText}
        setSourceText={setSourceText}
        uploadedFiles={uploadedFiles}
        totalUploadedSize={totalUploadedSize}
        totalBinarySize={totalBinarySize}
        exceedsEdgeLimit={exceedsEdgeLimit}
        onFileUpload={handleFileUpload}
        onRemoveFile={handleRemoveFile}
        generating={generating}
        elapsedSeconds={elapsedSeconds}
        onGenerateAI={handleGenerateSummaryAI}
        aiProvider={aiProvider}
        setAiProvider={setAiProvider}
        azureModel={azureModel}
        setAzureModel={setAzureModel}
        geminiModel={geminiModel}
        setGeminiModel={setGeminiModel}
        personalKeyPresent={personalKeyPresent}
        isAdmin={isAdmin}
        promptText={promptText}
        copiedPrompt={copiedPrompt}
        onCopyPrompt={handleCopyPrompt}
        aiError={aiError}
        setAiError={setAiError}
        aiStatus={aiStatus}
        setAiStatus={setAiStatus}
        saving={saving}
        onSubmit={handleSaveNote}
        hasLocalDraft={hasLocalDraft}
        lastSavedAt={lastSavedAt}
        onClearDraft={handleClearDraft}
        undoCount={undoCount}
        redoCount={redoCount}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onBeforeDiscreteEdit={() => pushInstantCheckpoint(latestSnapRef.current)}
      />
    </div>
  );
};
