import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Columns2,
  Eye,
  FileText,
  FileUp,
  History,
  ImagePlus,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  ShieldAlert,
  Sparkles,
  Undo2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  EDGE_UPLOAD_BINARY_LIMIT_BYTES,
  formatFileSize,
  MAX_UPLOAD_FILES,
  type UploadedSourceFile,
} from '../../lib/fileUpload';
import { useAuth } from '../../lib/auth';
import { isAdminEmail } from '../../lib/admin';
import {
  AZURE_TEXT_MODEL_OPTIONS,
  GEMINI_TEXT_MODEL_OPTIONS,
  type AiProviderMode,
} from '../../lib/ai';
import { cfContent, isCfPrimaryActive } from '../../lib/cfDataApi';
import { getCourseColor } from '../../lib/courseColors';
import {
  COURSE_CATEGORIES,
  CUSTOM_COURSE_DEFAULT_CATEGORY,
  HNUE_SCHOOL_NAME,
  isThptCourseContext,
  validateNewCourse,
} from '../../lib/courses';
import { uploadQuestionImage } from '../../lib/imageCompression';
import { GRADE_LEVEL_OPTIONS, normalizeGradeLevel } from '../../lib/studyTrack';
import { supabase } from '../../lib/supabase';
import type { Course, GradeLevel, QuizLanguage } from '../../types/database';
import {
  autoFixMarkdownNoteSafe,
  lintMarkdownNoteDetailed,
  type NoteTroubleshootIssue,
} from '../../lib/editorTroubleshoot';
import { CustomSelect } from '../CustomSelect';
import { LiquidSegmentedTabs } from '../LiquidSegmentedTabs';
import { MathChemRenderer } from '../MathChemRenderer';
import { SearchableCombobox, type ComboboxOption } from '../SearchableCombobox';

export type NoteComposerTab = 'prompt' | 'ai' | 'manual';
export type NoteEditorLayout = 'edit' | 'split' | 'preview';

export const NOTE_COMPOSER_DRAFT_KEY = 'hnue-note-composer-draft';

export interface NoteDraftSnapshot {
  courseId: string;
  title: string;
  summary: string;
  content: string;
  updatedAt: number;
}

export function loadNoteComposerDraft(): NoteDraftSnapshot | null {
  try {
    const raw = localStorage.getItem(NOTE_COMPOSER_DRAFT_KEY);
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

export function saveNoteComposerDraft(draft: NoteDraftSnapshot): void {
  try {
    localStorage.setItem(NOTE_COMPOSER_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage errors
  }
}

export function clearNoteComposerDraft(): void {
  try {
    localStorage.removeItem(NOTE_COMPOSER_DRAFT_KEY);
  } catch {
    // ignore storage errors
  }
}

interface NoteComposerProps {
  editingNoteId: string | null;
  onCancelEdit: () => void;
  courses: Course[];
  allCourses?: Course[];
  recentCourses?: Course[];
  customCoursesCount?: number;
  onCourseCreated?: (course: Course) => void;
  courseId: string;
  setCourseId: (id: string) => void;
  title: string;
  setTitle: (val: string) => void;
  summary: string;
  setSummary: (val: string) => void;
  content: string;
  setContent: (val: string) => void;
  language: QuizLanguage;
  setLanguage: (lang: QuizLanguage) => void;
  gradeLevel?: GradeLevel;
  setGradeLevel?: (grade: GradeLevel) => void;
  composerTab: NoteComposerTab;
  setComposerTab: (tab: NoteComposerTab) => void;
  editorLayout: NoteEditorLayout;
  setEditorLayout: (layout: NoteEditorLayout) => void;
  aiTopic: string;
  setAiTopic: (val: string) => void;
  sourceText: string;
  setSourceText: (val: string) => void;
  uploadedFiles: UploadedSourceFile[];
  totalUploadedSize: number;
  totalBinarySize: number;
  exceedsEdgeLimit: boolean;
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveFile: (id: string) => void;
  generating: boolean;
  elapsedSeconds: number;
  onGenerateAI: () => void;
  aiProvider?: AiProviderMode;
  setAiProvider?: (val: AiProviderMode) => void;
  azureModel?: string;
  setAzureModel?: (val: string) => void;
  geminiModel?: string;
  setGeminiModel?: (val: string) => void;
  personalKeyPresent?: boolean;
  isAdmin?: boolean;
  promptText: string;
  copiedPrompt: boolean;
  onCopyPrompt: () => void;
  aiError: string;
  setAiError: (val: string) => void;
  aiStatus: string;
  setAiStatus: (val: string) => void;
  saving: boolean;
  onSubmit: (e: React.FormEvent) => void;
  hasLocalDraft: boolean;
  lastSavedAt?: string;
  onClearDraft: () => void;
  undoCount?: number;
  redoCount?: number;
  onUndo?: () => void;
  onRedo?: () => void;
  onBeforeDiscreteEdit?: () => void;
}

const TOOLBAR_SNIPPETS: Array<{
  label: string;
  title: string;
  snippet: string;
  cursorOffset?: number;
  isMath?: boolean;
}> = [
  { label: '## Mục lớn', title: 'Chèn tiêu đề mục lớn', snippet: '\n## Tiêu đề mục\n\n' },
  { label: '### Mục nhỏ', title: 'Chèn tiêu đề mục nhỏ', snippet: '\n### Mục nhỏ\n\n' },
  { label: '**Đậm**', title: 'In đậm từ khóa', snippet: '**từ khóa**' },
  { label: '$...$', title: 'Công thức toán/hóa trong dòng', snippet: '$x$', cursorOffset: -1, isMath: true },
  {
    label: '$$...$$',
    title: 'Khối công thức căn giữa',
    snippet: '\n$$\n\\frac{a}{b}\n$$\n',
    isMath: true,
  },
  { label: '\\ce{}', title: 'Phương trình hóa học (mhchem)', snippet: '$\\ce{A + B -> C}$', isMath: true },
  { label: '\\frac', title: 'Phân số LaTeX', snippet: '\\frac{tử}{mẫu}', isMath: true },
  { label: '\\int', title: 'Tích phân LaTeX', snippet: '\\int_{a}^{b} f(x)\\,dx', isMath: true },
  {
    label: 'Bảng',
    title: 'Chèn bảng so sánh 2 cột',
    snippet: '\n| Khái niệm | Đặc điểm / Công thức |\n| --- | --- |\n| ... | ... |\n',
  },
  { label: '> Ghi nhớ', title: 'Khối lưu ý / bẫy hay gặp', snippet: '\n> **Lưu ý:** ...\n' },
];

export const NoteComposer: React.FC<NoteComposerProps> = ({
  editingNoteId,
  onCancelEdit,
  courses,
  allCourses = courses,
  recentCourses = [],
  customCoursesCount = 0,
  onCourseCreated,
  courseId,
  setCourseId,
  title,
  setTitle,
  summary,
  setSummary,
  content,
  setContent,
  language,
  setLanguage,
  gradeLevel = 'thptqg',
  setGradeLevel,
  composerTab,
  setComposerTab,
  editorLayout,
  setEditorLayout,
  aiTopic,
  setAiTopic,
  sourceText,
  setSourceText,
  uploadedFiles,
  totalUploadedSize,
  totalBinarySize,
  exceedsEdgeLimit,
  onFileUpload,
  onRemoveFile,
  generating,
  elapsedSeconds,
  onGenerateAI,
  aiProvider = 'azure',
  setAiProvider,
  azureModel = 'gpt-5.4-nano',
  setAzureModel,
  geminiModel = 'auto',
  setGeminiModel,
  personalKeyPresent = false,
  isAdmin,
  promptText,
  copiedPrompt,
  onCopyPrompt,
  aiError,
  setAiError,
  aiStatus,
  setAiStatus,
  saving,
  onSubmit,
  hasLocalDraft,
  lastSavedAt,
  onClearDraft,
  undoCount = 0,
  redoCount = 0,
  onUndo,
  onRedo,
  onBeforeDiscreteEdit,
}) => {
  const { user, profile } = useAuth();
  const selectedCourseObj =
    courses.find((c) => c.id === courseId) ?? allCourses.find((c) => c.id === courseId);
  const isSelectedThptCourse = isThptCourseContext({
    courseCode: selectedCourseObj?.code,
    courseSchool: selectedCourseObj?.school,
  });
  const summaryInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const noteImageInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingNoteImage, setUploadingNoteImage] = useState(false);
  const [noteImageError, setNoteImageError] = useState<string | null>(null);
  const [importingFile, setImportingFile] = useState(false);
  const [noteIssues, setNoteIssues] = useState<NoteTroubleshootIssue[] | null>(null);

  // Inline quick-create custom course state
  const [showQuickCourse, setShowQuickCourse] = useState(false);
  const [quickCourseCode, setQuickCourseCode] = useState('');
  const [quickCourseName, setQuickCourseName] = useState('');
  const [quickCourseCat, setQuickCourseCat] = useState<string>(CUSTOM_COURSE_DEFAULT_CATEGORY);
  const [quickCourseDesc, setQuickCourseDesc] = useState('');
  const [creatingQuickCourse, setCreatingQuickCourse] = useState(false);
  const [quickCourseError, setQuickCourseError] = useState('');

  const courseOptions = useMemo<ComboboxOption[]>(
    () =>
      courses.map((c) => ({
        name: c.code ? `${c.code} — ${c.name}` : c.name,
        abbr: c.code,
      })),
    [courses],
  );

  const selectedCourseLabel = useMemo(() => {
    const found = courses.find((c) => c.id === courseId);
    if (!found) return '';
    return found.code ? `${found.code} — ${found.name}` : found.name;
  }, [courses, courseId]);

  const handleSelectCourseLabel = (label: string) => {
    const found = courses.find(
      (c) => (c.code ? `${c.code} — ${c.name}` : c.name) === label,
    );
    if (found) setCourseId(found.id);
  };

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
        onCourseCreated?.(created);
        setCourseId(created.id);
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
      onCourseCreated?.(created);
      setCourseId(created.id);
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

  const wordStats = useMemo(() => {
    const words = content.trim() ? content.trim().split(/\s+/).length : 0;
    const readMinutes = Math.max(1, Math.ceil(words / 220));
    return { words, readMinutes };
  }, [content]);

  const handleRunNoteTroubleshoot = () => {
    const found = lintMarkdownNoteDetailed({ summary, content });
    setNoteIssues(found);
    if (composerTab !== 'manual') {
      setComposerTab('manual');
    }
  };

  const handleJumpToNoteIssue = (issue: NoteTroubleshootIssue) => {
    if (issue.target === 'summary') {
      const inp = summaryInputRef.current;
      if (!inp) return;
      inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
      requestAnimationFrame(() => {
        inp.focus();
        const s = Math.max(0, Math.min(inp.value.length, issue.startOffset));
        const e = Math.max(s, Math.min(inp.value.length, issue.endOffset));
        inp.setSelectionRange(s, e);
      });
      return;
    }

    if (composerTab !== 'manual') setComposerTab('manual');
    if (editorLayout === 'preview') setEditorLayout('split');
    requestAnimationFrame(() => {
      setTimeout(() => {
        const ta = textareaRef.current;
        if (!ta) return;
        ta.focus();
        const s = Math.max(0, Math.min(ta.value.length, issue.startOffset));
        const e = Math.max(s, Math.min(ta.value.length, issue.endOffset));
        ta.setSelectionRange(s, e);
        const totalLines = Math.max(1, ta.value.split('\n').length);
        const ratio = Math.max(0, Math.min(1, (issue.line - 3) / totalLines));
        ta.scrollTop = ratio * ta.scrollHeight;
        ta.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 40);
    });
  };

  const handleAutoFixNote = () => {
    onBeforeDiscreteEdit?.();
    const result = autoFixMarkdownNoteSafe({ summary, content });
    if (result.fixCount === 0) {
      setAiStatus('Không có lỗi định dạng cơ học nào cần sửa tự động.');
      return;
    }
    setSummary(result.summary);
    setContent(result.content);
    setNoteIssues(lintMarkdownNoteDetailed({ summary: result.summary, content: result.content }));
    setAiStatus(
      `Đã tự sửa ${result.fixCount} lỗi định dạng an toàn (có thể bấm Hoàn tác Ctrl+Z nếu muốn quay lại).`,
    );
  };

  const insertSnippet = (item: (typeof TOOLBAR_SNIPPETS)[number]) => {
    onBeforeDiscreteEdit?.();
    if (editorLayout === 'preview') {
      setEditorLayout('split');
    }
    const ta = textareaRef.current;
    if (!ta) {
      setContent(`${content}${item.snippet}`);
      return;
    }
    const start = ta.selectionStart ?? content.length;
    const end = ta.selectionEnd ?? content.length;
    const next = content.slice(0, start) + item.snippet + content.slice(end);
    setContent(next);
    requestAnimationFrame(() => {
      ta.focus();
      const targetPos = start + item.snippet.length + (item.cursorOffset ?? 0);
      ta.setSelectionRange(targetPos, targetPos);
    });
  };

  const handleNoteImageUpload = async (file: File) => {
    if (!user?.id) {
      setNoteImageError('Vui lòng đăng nhập để tải ảnh lên.');
      return;
    }
    setNoteImageError(null);
    setUploadingNoteImage(true);
    try {
      const publicUrl = await uploadQuestionImage(file, user.id);
      const mdImage = `\n![Minh họa](${publicUrl})\n`;
      onBeforeDiscreteEdit?.();
      if (editorLayout === 'preview') setEditorLayout('split');
      const ta = textareaRef.current;
      if (ta) {
        const start = ta.selectionStart ?? content.length;
        const end = ta.selectionEnd ?? content.length;
        const next = content.slice(0, start) + mdImage + content.slice(end);
        setContent(next);
        requestAnimationFrame(() => {
          ta.focus();
          const pos = start + mdImage.length;
          ta.setSelectionRange(pos, pos);
        });
      } else {
        setContent(`${content}${mdImage}`);
      }
    } catch (err) {
      setNoteImageError(err instanceof Error ? err.message : 'Không tải được ảnh lên.');
    } finally {
      setUploadingNoteImage(false);
    }
  };

  const handleEditorPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleNoteImageUpload(file);
          return;
        }
      }
    }
  };

  const handleImportDirectFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setAiError('');
    setImportingFile(true);
    try {
      const lower = file.name.toLowerCase();
      let extracted = '';
      if (lower.endsWith('.docx')) {
        const buf = await file.arrayBuffer();
        const mammoth = (await import('mammoth')).default;
        const res = await mammoth.extractRawText({ arrayBuffer: buf });
        extracted = (res.value || '').trim();
      } else if (lower.endsWith('.md') || lower.endsWith('.txt')) {
        extracted = (await file.text()).trim();
      } else {
        throw new Error('Chỉ hỗ trợ nhập trực tiếp file .docx, .md hoặc .txt.');
      }

      if (!extracted) {
        throw new Error('File không có nội dung văn bản để nhập.');
      }

      onBeforeDiscreteEdit?.();
      setContent(extracted);
      if (!title.trim()) {
        setTitle(file.name.replace(/\.(docx|md|txt)$/i, ''));
      }
      setComposerTab('manual');
      setEditorLayout('split');
      setAiStatus(`Đã nhập trực tiếp nội dung từ tệp "${file.name}" vào trình soạn thảo.`);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Không thể đọc tệp đã chọn.');
    } finally {
      setImportingFile(false);
    }
  };

  const issueErrorCount = noteIssues
    ? noteIssues.filter((it) => it.severity === 'error').length
    : 0;
  const issueTotalCount = noteIssues ? noteIssues.length : 0;

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      {/* KHỐI 1: Card Thông tin & Cấu hình bài tóm tắt */}
      <section className="hnue-glass-surface hnue-spotlight-card grid gap-4 rounded-2xl border border-slate-200 bg-white/95 p-5 sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 sm:col-span-12 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              Thông tin &amp; cấu hình lý thuyết
            </span>
            {hasLocalDraft && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                {lastSavedAt ? `Đã tự động lưu nháp lúc ${lastSavedAt}` : 'Đã lưu nháp tự động'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasLocalDraft && (
              <button
                type="button"
                onClick={onClearDraft}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-1 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {editingNoteId ? 'Bỏ nháp / Khôi phục bản gốc' : 'Bỏ nháp / Làm lại'}
              </button>
            )}
            {editingNoteId && (
              <button
                type="button"
                onClick={onCancelEdit}
                className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Hủy chỉnh sửa
              </button>
            )}
          </div>
        </div>

        {/* Cột trái: Tên bài lý thuyết + Học phần + Thêm môn + Gần đây */}
        <div className="min-w-0 space-y-4 sm:col-span-7">
          <div className="text-xs font-extrabold tracking-wide text-slate-800 dark:text-slate-200">
            Nội dung &amp; Học phần
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Tên bài lý thuyết *
            </label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="VD: Tóm tắt Chương 3 - Cân bằng axit bazơ & Chuẩn độ"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:focus:border-pink-400"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Học phần
              </label>
              {user && !editingNoteId && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickCourseError('');
                    setShowQuickCourse((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/40"
                >
                  <Plus className="h-3 w-3" />
                  Thêm môn khác
                </button>
              )}
            </div>
            <SearchableCombobox
              value={selectedCourseLabel}
              onChange={handleSelectCourseLabel}
              options={courseOptions}
              placeholder="Chọn học phần..."
              searchPlaceholder="Tìm mã hoặc tên học phần..."
              hideAnonymous
              allowClear={false}
              leadingIcon={<BookOpen className="h-4 w-4 text-indigo-500 love:text-pink-500" />}
              triggerClassName="w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pl-9 pr-8 text-left text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          {!editingNoteId && recentCourses.length > 0 && (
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
                    onClick={() => setCourseId(c.id)}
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
                  Thêm nhanh học phần (Tự chọn / Ngành &amp; Trường khác)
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
                    placeholder="Mô tả ngắn (tùy chọn)"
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
        </div>

        {/* Cột phải: Mô tả ngắn + Ngôn ngữ + Đếm từ */}
        <div className="min-w-0 space-y-4 border-t border-slate-100 pt-4 sm:col-span-5 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5 dark:border-slate-800">
          <div className="text-xs font-extrabold tracking-wide text-slate-800 dark:text-slate-200">
            Cấu hình hiển thị
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Mô tả ngắn (hỗ trợ $\ce&#123;...&#125;$ &amp; LaTeX)
            </label>
            <input
              ref={summaryInputRef}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Mô tả 1–2 câu để bạn cùng lớp dễ tìm..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:focus:border-pink-400"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Ngôn ngữ bài viết
            </label>
            <LiquidSegmentedTabs
              variant="compact"
              value={language}
              onChange={setLanguage}
              ariaLabel="Ngôn ngữ bài viết"
              items={[
                { id: 'vi', label: '🇻🇳 Tiếng Việt' },
                { id: 'en', label: '🌐 Tiếng Anh' },
              ]}
            />
          </div>

          {isSelectedThptCourse && setGradeLevel && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Khối lớp (GDPT 2018)
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {GRADE_LEVEL_OPTIONS.map((opt) => {
                  const active = normalizeGradeLevel(gradeLevel) === opt.value;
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

          <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/70">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              Độ dài hiện tại
            </span>
            <span className="font-bold text-indigo-600 tabular-nums dark:text-indigo-400">
              {wordStats.words.toLocaleString('vi-VN')} từ • ~{wordStats.readMinutes} phút đọc
            </span>
          </div>
        </div>
      </section>

      {/* KHỐI 2: Card Công cụ AI & Trình soạn thảo Markdown */}
      <section className="hnue-glass-surface hnue-spotlight-card space-y-5 rounded-2xl border border-slate-200 bg-white/95 p-5 dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex justify-center border-b border-slate-100 pb-4 dark:border-slate-800">
          <LiquidSegmentedTabs
            justify="center"
            wrap
            value={composerTab}
            onChange={setComposerTab}
            ariaLabel="Chọn công cụ tạo bài lý thuyết"
            items={[
              {
                id: 'prompt',
                label: '1. Copy Prompt (Free vô hạn)',
                icon: <ClipboardCopy className="h-3.5 w-3.5" />,
              },
              {
                id: 'ai',
                label: '2. AI từ tài liệu (API)',
                icon: <Sparkles className="h-3.5 w-3.5" />,
              },
              {
                id: 'manual',
                label: '3. Tự soạn & Xem trước',
                icon: <FileText className="h-3.5 w-3.5" />,
              },
            ]}
          />
        </div>

        {/* Tab 1 & Tab 2: Nguồn tài liệu + AI / Prompt */}
        {(composerTab === 'prompt' || composerTab === 'ai') && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-12 sm:items-center">
              <input
                type="text"
                value={aiTopic}
                onChange={(e) => setAiTopic(e.target.value)}
                placeholder="Chủ đề / Chương cần tóm tắt (VD: Chương 3 - Nhiệt động học hóa học, Unit 4 Travel)"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white sm:col-span-8 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
              />
              <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/75 px-3 py-2 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 sm:col-span-4 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300 love:border-pink-200 love:bg-pink-50 love:text-pink-700">
                {importingFile ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                <span>Nhập thẳng (.docx / .md / .txt)</span>
                <input
                  type="file"
                  accept=".docx,.md,.txt"
                  onChange={handleImportDirectFile}
                  disabled={importingFile}
                  className="hidden"
                />
              </label>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Tải lên tài liệu (PDF, DOCX, TXT/MD, hoặc ảnh bài giảng)
                  </label>
                  <span className="text-[11px] font-semibold text-slate-400">
                    {uploadedFiles.length}/{MAX_UPLOAD_FILES} tệp •{' '}
                    {formatFileSize(totalUploadedSize)}/15 MB
                  </span>
                </div>
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/90 p-5 text-center transition hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950/80 dark:hover:border-indigo-600">
                  <FileUp className="mb-2 h-7 w-7 text-indigo-500 love:text-pink-500" />
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Bấm chọn nhiều tệp PDF / DOCX / TXT / Ảnh cùng lúc
                  </span>
                  <span className="mt-1 text-[11px] text-slate-400">
                    Tối đa {MAX_UPLOAD_FILES} tệp • 8MB/tệp • Tổng 15MB (AI chung ≤{' '}
                    {formatFileSize(EDGE_UPLOAD_BINARY_LIMIT_BYTES)})
                  </span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.docx,.txt,.md,image/*"
                    onChange={onFileUpload}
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
                            ({formatFileSize(f.size)})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveFile(f.id)}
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
                      Tổng tệp PDF/Ảnh đang là <strong>{formatFileSize(totalBinarySize)}</strong>{' '}
                      (vượt ngưỡng ~6MB của AI chung). Hãy xóa bớt tệp, nhập Key cá nhân trong Cài
                      đặt hoặc dùng tab Copy Prompt.
                    </span>
                  </div>
                )}
              </div>

              <div className="flex flex-col">
                <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Hoặc dán nội dung giáo trình / đề cương vào đây
                </label>
                <textarea
                  rows={6}
                  value={sourceText}
                  onChange={(e) => setSourceText(e.target.value)}
                  placeholder="Dán nội dung chương học, công thức, khái niệm hoặc ghi chú bài giảng..."
                  className="w-full flex-1 rounded-2xl border border-slate-300 bg-slate-50 p-3 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                />
              </div>
            </div>

            {composerTab === 'prompt' ? (
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/90 p-4 dark:border-slate-800 dark:bg-slate-950/90">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    Copy Prompt gửi Gemini / ChatGPT / NotebookLM (xuất Markdown trong 1 code block)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={onCopyPrompt}
                      className="hnue-cta-gloss hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 love:bg-pink-500"
                    >
                      {copiedPrompt ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <ClipboardCopy className="h-3.5 w-3.5" />
                      )}
                      {copiedPrompt ? 'Đã copy Prompt!' : 'Copy Prompt'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setComposerTab('manual');
                        setEditorLayout('split');
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Sang Tab 3 dán Markdown <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <textarea
                  readOnly
                  rows={7}
                  value={promptText}
                  className="w-full rounded-xl border border-slate-200 bg-white p-3 font-mono text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                />
              </div>
            ) : (
              <div className="space-y-3 rounded-2xl border border-indigo-200/70 bg-indigo-50/45 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/25 love:border-pink-200 love:bg-pink-50/40">
                {setAiProvider && (
                  <div className="flex flex-col gap-2.5 rounded-xl border border-indigo-200/75 bg-white/75 p-3 text-xs dark:border-indigo-900/50 dark:bg-slate-900/65 love:border-pink-200/80">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-700 dark:text-slate-200">
                        Nguồn xử lý AI
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAiProvider('azure')}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold transition ${
                            aiProvider === 'azure'
                              ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          Azure AI (Server - Không cần Key)
                        </button>
                        <button
                          type="button"
                          onClick={() => setAiProvider('gemini')}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold transition ${
                            aiProvider === 'gemini'
                              ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          Gemini API (Key cá nhân)
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                              personalKeyPresent
                                ? aiProvider === 'gemini'
                                  ? 'bg-white/20 text-white'
                                  : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : aiProvider === 'gemini'
                                  ? 'bg-white/20 text-white'
                                  : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {personalKeyPresent ? 'Đã có Key' : 'Chưa nhập'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {aiProvider === 'azure' ? (
                      <div className="space-y-2 border-t border-indigo-200/60 pt-2 dark:border-indigo-900/40">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            Chọn Model Azure AI:
                          </span>
                          <span>
                            Hỗ trợ text dán &amp; tệp <strong>.docx / .txt / .md</strong>
                          </span>
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {AZURE_TEXT_MODEL_OPTIONS.map((m) => {
                            const hasVip = Boolean(isAdmin ?? isAdminEmail(user?.email));
                            const isLocked = m.tier === 'vip' && !hasVip;
                            const isSelected = azureModel === m.id && !isLocked;
                            return (
                              <button
                                key={m.id}
                                type="button"
                                disabled={isLocked}
                                onClick={() => {
                                  if (!isLocked) setAzureModel?.(m.id);
                                }}
                                title={
                                  isLocked
                                    ? 'Model cao cấp chỉ dành cho tài khoản VIP / Admin'
                                    : m.description
                                }
                                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left transition ${
                                  isLocked
                                    ? 'cursor-not-allowed border-slate-200/80 bg-slate-100/80 text-slate-400 opacity-80 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-500'
                                    : isSelected
                                      ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                                      : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/70 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 font-bold">
                                    {isLocked && <Lock className="h-3 w-3 shrink-0" />}
                                    <span>{m.label}</span>
                                  </div>
                                  <div
                                    className={`text-[10px] ${
                                      isSelected
                                        ? 'text-white/85'
                                        : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                  >
                                    {m.description}
                                  </div>
                                </div>
                                <span
                                  className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                                    m.tier === 'free'
                                      ? isSelected
                                        ? 'bg-white/20 text-white'
                                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : isSelected
                                        ? 'bg-white/20 text-white'
                                        : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                  }`}
                                >
                                  {m.tier === 'free' ? 'Miễn phí' : 'VIP'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-indigo-200/60 pt-2 text-[11px] text-slate-600 dark:border-indigo-900/40 dark:text-slate-300">
                        <span>
                          {personalKeyPresent
                            ? 'Đang dùng Gemini API Key cá nhân (hỗ trợ đọc PDF & Ảnh tới 15MB).'
                            : 'Chưa nhập Gemini Key cá nhân. Hãy nhập trong Hồ sơ/Cài đặt hoặc chọn Azure AI.'}
                        </span>
                        {setGeminiModel && (
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-slate-700 dark:text-slate-200">
                              Model Gemini:
                            </span>
                            <select
                              value={geminiModel}
                              onChange={(e) => setGeminiModel(e.target.value)}
                              className="rounded-lg border border-indigo-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 outline-none dark:border-indigo-800 dark:bg-slate-900 dark:text-slate-100"
                            >
                              {GEMINI_TEXT_MODEL_OPTIONS.map((gm) => (
                                <option key={gm.id} value={gm.id}>
                                  {gm.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    )}

                    {aiProvider === 'azure' && uploadedFiles.some((f) => f.kind === 'binary') && (
                      <div className="flex items-start gap-2 rounded-lg border border-amber-300/80 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          Tệp PDF/Ảnh cần <strong>Gemini API Key cá nhân</strong> hoặc tab{' '}
                          <strong>Copy Prompt</strong>. Azure AI Server đọc văn bản (.docx/.txt/.md/text dán).
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-600 dark:text-slate-300">
                    AI sẽ hệ thống hóa tài liệu và tự chuyển sang màn hình Song song để bạn kiểm
                    tra lại trước khi đăng.
                  </span>
                  <button
                    type="button"
                    disabled={generating}
                    onClick={onGenerateAI}
                    className="hnue-cta-gloss hnue-spring-btn inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-md transition hover:opacity-95 disabled:opacity-70 love:from-pink-500 love:to-sky-500"
                  >
                    {generating ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Wand2 className="h-4 w-4" />
                    )}
                    {generating
                      ? `Đang phân tích tài liệu & tóm tắt... (${elapsedSeconds}s)`
                      : aiProvider === 'azure'
                        ? 'Tóm tắt bằng Azure AI'
                        : 'Tóm tắt bằng Gemini AI'}
                  </button>
                </div>

                {generating && (
                  <div className="flex items-start gap-3 rounded-xl border border-indigo-200 bg-white/80 p-3 text-xs text-indigo-900 dark:border-indigo-900/60 dark:bg-slate-900/75 dark:text-indigo-200">
                    <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-indigo-600 dark:text-indigo-400" />
                    <div>
                      <div className="font-bold">
                        AI đang đọc tài liệu &amp; hệ thống hóa lý thuyết ({elapsedSeconds}s)...
                      </div>
                      <p className="text-indigo-800/80 dark:text-indigo-300/80">
                        File PDF nhiều trang thường mất 15–45 giây. Vui lòng giữ nguyên trang chờ
                        hoàn tất.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Trình soạn thảo Markdown & Xem trước trực tiếp */}
        {composerTab === 'manual' && (
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/75 px-3 py-1.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300 love:border-pink-200 love:bg-pink-50 love:text-pink-700">
                  {importingFile ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  <span>Nhập từ file (.docx / .md / .txt)</span>
                  <input
                    type="file"
                    accept=".docx,.md,.txt"
                    onChange={handleImportDirectFile}
                    disabled={importingFile}
                    className="hidden"
                  />
                </label>

                <span className="text-[11px] font-semibold text-slate-400">
                  {wordStats.words.toLocaleString('vi-VN')} từ • ~{wordStats.readMinutes} phút đọc
                </span>
              </div>

              <LiquidSegmentedTabs
                variant="compact"
                value={editorLayout}
                onChange={setEditorLayout}
                ariaLabel="Chế độ xem khung soạn lý thuyết"
                items={[
                  { id: 'edit', label: 'Soạn thảo', icon: <Pencil className="h-3.5 w-3.5" /> },
                  { id: 'split', label: 'Song song', icon: <Columns2 className="h-3.5 w-3.5" /> },
                  { id: 'preview', label: 'Xem trước', icon: <Eye className="h-3.5 w-3.5" /> },
                ]}
              />
            </div>

            {editorLayout !== 'preview' && (
              <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/75 p-1.5 dark:border-slate-800 dark:bg-slate-950/80 love:border-pink-200 love:bg-pink-50/40">
                {TOOLBAR_SNIPPETS.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    title={s.title}
                    onClick={() => insertSnippet(s)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                      s.isMath
                        ? 'border-indigo-200/80 bg-white font-mono text-indigo-700 hover:bg-indigo-50 dark:border-indigo-900/60 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/60 love:border-pink-200 love:text-pink-700'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
                <input
                  ref={noteImageInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void handleNoteImageUpload(file);
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingNoteImage}
                  onClick={() => noteImageInputRef.current?.click()}
                  title="Tải ảnh hoặc Ctrl+V dán trực tiếp vào khung soạn thảo"
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-700 transition hover:bg-emerald-50 disabled:opacity-60 dark:border-emerald-800/70 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
                >
                  {uploadingNoteImage ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Đang tải ảnh...
                    </>
                  ) : (
                    <>
                      <ImagePlus className="h-3 w-3" />
                      Chèn ảnh (Ctrl+V)
                    </>
                  )}
                </button>
              </div>
            )}

            {noteImageError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                {noteImageError}
              </div>
            )}

            {noteIssues !== null &&
              (() => {
                const errCount = noteIssues.filter((it) => it.severity === 'error').length;
                const warnCount = noteIssues.filter((it) => it.severity === 'warning').length;
                const fixableCount = noteIssues.filter((it) => it.autoFixable).length;
                return (
                  <div
                    className={`rounded-xl border p-3 text-xs ${
                      noteIssues.length === 0
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200'
                        : errCount > 0
                          ? 'border-rose-300 bg-rose-50/90 text-rose-950 dark:border-rose-900/70 dark:bg-rose-950/35 dark:text-rose-100'
                          : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-extrabold">
                        {noteIssues.length === 0 ? (
                          <>
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            <span>
                              Không phát hiện lỗi KaTeX, bảng Markdown hay khối chưa đóng nào!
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
                              {errCount} Lỗi nghiêm trọng • {warnCount} Cảnh báo (bấm vào để bôi
                              chọn dòng lỗi)
                            </span>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {fixableCount > 0 && (
                          <button
                            type="button"
                            onClick={handleAutoFixNote}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                          >
                            <Wand2 className="h-3 w-3" /> Sửa nhanh tự động ({fixableCount})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setNoteIssues(null)}
                          aria-label="Đóng kiểm tra lỗi lý thuyết"
                          className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    {noteIssues.length > 0 && (
                      <ul className="mt-2 max-h-48 space-y-1.5 overflow-y-auto">
                        {noteIssues.map((issue) => (
                          <li key={issue.id}>
                            <button
                              type="button"
                              onClick={() => handleJumpToNoteIssue(issue)}
                              className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-1.5 text-left transition ${
                                issue.severity === 'error'
                                  ? 'border-rose-200 bg-white/90 text-rose-900 hover:bg-white dark:border-rose-900/60 dark:bg-slate-900/80 dark:text-rose-200'
                                  : 'border-amber-200 bg-white/90 text-amber-900 hover:bg-white dark:border-amber-800/60 dark:bg-slate-900/80 dark:text-amber-200'
                              }`}
                            >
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
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })()}

            <div
              className={`grid gap-4 ${
                editorLayout === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {editorLayout !== 'preview' && (
                <div className="flex flex-col rounded-2xl border border-slate-200/80 bg-slate-50/75 p-3 dark:border-slate-800 dark:bg-slate-950/75">
                  <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    <span>Markdown + Công thức (\ce&#123;...&#125; / LaTeX)</span>
                    <span className="font-mono text-[10px] opacity-75">Ctrl+Z hoàn tác</span>
                  </div>
                  <textarea
                    ref={textareaRef}
                    required
                    rows={16}
                    value={content}
                    onPaste={handleEditorPaste}
                    onChange={(e) => setContent(e.target.value)}
                    className="min-h-[360px] w-full flex-1 rounded-xl border border-slate-200 bg-white p-3.5 font-mono text-xs leading-relaxed text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-500 love:border-pink-200 love:focus:border-pink-400"
                  />
                </div>
              )}

              {editorLayout !== 'edit' && (
                <div className="flex flex-col rounded-2xl border border-slate-200/80 bg-slate-50/75 p-3 dark:border-slate-800 dark:bg-slate-950/75">
                  <div className="mb-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    Xem trước trực tiếp (Times New Roman)
                  </div>
                  <div className="study-note-prose min-h-[360px] max-h-[540px] flex-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 text-[16.5px] text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 love:border-pink-200 love:bg-white">
                    {content.trim() ? (
                      <MathChemRenderer content={content} />
                    ) : (
                      <p className="text-sm italic text-slate-400">
                        Nội dung xem trước sẽ hiển thị tại đây theo thời gian thực...
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {aiError && (
          <div className="flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{aiError}</span>
          </div>
        )}

        {aiStatus && (
          <div className="flex items-start gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{aiStatus}</span>
          </div>
        )}
      </section>

      {/* Sticky Bottom Action Bar */}
      <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200/90 bg-white/95 px-4 py-3 shadow-lg backdrop-blur-md dark:border-slate-700/80 dark:bg-slate-900/95 love:border-pink-200 love:bg-white/95">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
          {composerTab !== 'manual'
            ? 'Sau khi AI tạo xong hoặc dán Markdown ở Tab 3, bấm nút bên phải để đăng.'
            : `${wordStats.words.toLocaleString('vi-VN')} từ • ~${wordStats.readMinutes} phút đọc`}
        </span>

        <div className="flex flex-wrap items-center gap-2">
          {onUndo && (
            <button
              type="button"
              disabled={undoCount === 0}
              onClick={onUndo}
              title="Hoàn tác (Ctrl+Z)"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40"
            >
              <Undo2 className="h-3.5 w-3.5" />
              <span>Hoàn tác</span>
              {undoCount > 0 && (
                <span className="text-[10px] font-semibold text-slate-400">({undoCount})</span>
              )}
            </button>
          )}
          {onRedo && (
            <button
              type="button"
              disabled={redoCount === 0}
              onClick={onRedo}
              title="Làm lại (Ctrl+Y / Ctrl+Shift+Z)"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleRunNoteTroubleshoot}
            title="Kiểm tra lỗi KaTeX, \ce{}, bảng Markdown và cấu trúc"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
              issueErrorCount > 0
                ? 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>Kiểm tra lỗi</span>
            {issueTotalCount > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] font-extrabold text-white ${
                  issueErrorCount > 0 ? 'bg-rose-600' : 'bg-amber-600'
                }`}
              >
                {issueTotalCount}
              </span>
            )}
          </button>

          <button
            type="submit"
            disabled={saving}
            className="hnue-cta-gloss hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-md hover:bg-indigo-700 disabled:opacity-60 sm:text-sm love:bg-pink-500 love:hover:bg-pink-600"
          >
            <Save className="h-4 w-4" />
            {saving
              ? 'Đang lưu...'
              : editingNoteId
                ? 'Lưu cập nhật bài tóm tắt'
                : 'Đăng lên thư viện lớp'}
          </button>
        </div>
      </div>
    </form>
  );
};
