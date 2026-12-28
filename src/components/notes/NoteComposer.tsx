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
  ImagePlus,
  Loader2,
  Pencil,
  Redo2,
  RotateCcw,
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
import { uploadQuestionImage } from '../../lib/imageCompression';
import type { Course, QuizLanguage } from '../../types/database';
import {
  autoFixMarkdownNoteSafe,
  lintMarkdownNoteDetailed,
  type NoteTroubleshootIssue,
} from '../../lib/editorTroubleshoot';
import { MathChemRenderer } from '../MathChemRenderer';
import { SearchableCombobox, type ComboboxOption } from '../SearchableCombobox';

export type NoteComposerTab = 'ai' | 'prompt' | 'manual';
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

interface ToolbarSnippet {
  label: string;
  title: string;
  before: string;
  after?: string;
  placeholder?: string;
  isMath?: boolean;
}

const TOOLBAR_SNIPPETS: ToolbarSnippet[] = [
  { label: 'H2', title: 'Tiêu đề lớn (##)', before: '\n## ', placeholder: 'Tiêu đề mục' },
  { label: 'H3', title: 'Tiêu đề nhỏ (###)', before: '\n### ', placeholder: 'Tiêu đề phụ' },
  { label: 'B', title: 'In đậm (**...**)', before: '**', after: '**', placeholder: 'chữ đậm' },
  { label: 'I', title: 'In nghiêng (*...*)', before: '*', after: '*', placeholder: 'chữ nghiêng' },
  {
    label: 'Ghi chú',
    title: 'Khối ghi chú / Callout (> )',
    before: '\n> **Lưu ý:** ',
    placeholder: 'Nội dung ghi chú quan trọng',
  },
  {
    label: 'Bảng 2×2',
    title: 'Bảng so sánh 2×2',
    before:
      '\n| Tiêu chí | Khái niệm A | Khái niệm B |\n| :--- | :--- | :--- |\n| Đặc điểm | ... | ... |\n| Ví dụ | ... | ... |\n',
    placeholder: '',
  },
  { label: '$...$', title: 'Công thức cùng dòng', before: '$', after: '$', placeholder: 'x', isMath: true },
  {
    label: '$$...$$',
    title: 'Công thức riêng dòng',
    before: '\n$$\n',
    after: '\n$$\n',
    placeholder: 'E = mc^2',
    isMath: true,
  },
  { label: '\\ce{}', title: 'Công thức Hóa học', before: '$\\ce{', after: '}$', placeholder: 'H2SO4', isMath: true },
  { label: '\\frac', title: 'Phân số', before: '\\frac{', after: '}{b}', placeholder: 'a', isMath: true },
  { label: '\\sqrt', title: 'Căn bậc hai', before: '\\sqrt{', after: '}', placeholder: 'x', isMath: true },
  { label: 'x^{}', title: 'Số mũ / Lũy thừa', before: '^{', after: '}', placeholder: '2', isMath: true },
  { label: 'x_{}', title: 'Chỉ số dưới', before: '_{', after: '}', placeholder: 'i', isMath: true },
  {
    label: 'pmatrix',
    title: 'Ma trận 2×2',
    before: '\\begin{pmatrix} ',
    after: ' & b \\\\ c & d \\end{pmatrix}',
    placeholder: 'a',
    isMath: true,
  },
];

export const NoteComposer: React.FC<NoteComposerProps> = ({
  editingNoteId,
  onCancelEdit,
  courses,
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
  const { user } = useAuth();
  const summaryInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const noteImageInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingNoteImage, setUploadingNoteImage] = useState(false);
  const [noteImageError, setNoteImageError] = useState<string | null>(null);
  const [importingFile, setImportingFile] = useState(false);
  const [noteIssues, setNoteIssues] = useState<NoteTroubleshootIssue[] | null>(null);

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

  const insertSnippet = (snippet: ToolbarSnippet) => {
    const el = textareaRef.current;
    if (!el) {
      setContent(content + snippet.before + (snippet.placeholder ?? '') + (snippet.after ?? ''));
      return;
    }

    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const selected = content.slice(start, end);
    const inner = selected || snippet.placeholder || '';
    const inserted = `${snippet.before}${inner}${snippet.after ?? ''}`;
    const nextValue = `${content.slice(0, start)}${inserted}${content.slice(end)}`;
    setContent(nextValue);

    window.requestAnimationFrame(() => {
      el.focus();
      const cursorStart = start + snippet.before.length;
      const cursorEnd = cursorStart + inner.length;
      el.setSelectionRange(cursorStart, cursorEnd);
    });
  };

  const handleNoteImageUpload = async (file: File | Blob) => {
    if (!user?.id) {
      setNoteImageError('Vui lòng đăng nhập để tải ảnh minh họa.');
      return;
    }
    setNoteImageError(null);
    setUploadingNoteImage(true);
    try {
      const url = await uploadQuestionImage(file, user.id);
      insertSnippet({
        label: 'img',
        title: 'Chèn ảnh',
        before: '\n![Hình minh họa](',
        placeholder: url,
        after: ')\n',
      });
    } catch (err) {
      setNoteImageError(
        err instanceof Error ? err.message : 'Không thể nén và tải ảnh lên.',
      );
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

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-4 rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm dark:border-indigo-900/50 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800 love:border-pink-100">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-extrabold text-slate-900 dark:text-white">
            {editingNoteId ? 'Chỉnh sửa bài tóm tắt' : 'Soạn & chia sẻ bản tóm tắt mới'}
          </span>
          {hasLocalDraft && (
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              {lastSavedAt ? `Đã tự động lưu nháp lúc ${lastSavedAt}` : 'Đã lưu nháp tự động'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onUndo && (
            <button
              type="button"
              disabled={undoCount === 0}
              onClick={onUndo}
              title="Hoàn tác (Ctrl+Z)"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Undo2 className="h-3.5 w-3.5" /> Hoàn tác{undoCount > 0 ? ` (${undoCount})` : ''}
            </button>
          )}
          {onRedo && (
            <button
              type="button"
              disabled={redoCount === 0}
              onClick={onRedo}
              title="Làm lại (Ctrl+Y / Ctrl+Shift+Z)"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleRunNoteTroubleshoot}
            title="Kiểm tra lỗi KaTeX, \ce{}, bảng Markdown và cấu trúc"
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
              noteIssues && noteIssues.some((it) => it.severity === 'error')
                ? 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>Kiểm tra lỗi</span>
            {noteIssues && noteIssues.length > 0 && (
              <span className="rounded-full bg-rose-600 px-1.5 py-0.2 text-[10px] font-extrabold text-white">
                {noteIssues.length}
              </span>
            )}
          </button>
          {hasLocalDraft && (
            <button
              type="button"
              onClick={onClearDraft}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-1 text-xs font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <RotateCcw className="h-3 w-3" />{' '}
              {editingNoteId ? 'Bỏ nháp / Khôi phục bản gốc' : 'Bỏ nháp / Làm lại'}
            </button>
          )}
          {editingNoteId && (
            <button
              type="button"
              onClick={onCancelEdit}
              className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Hủy chỉnh sửa
            </button>
          )}
        </div>
      </div>

      {/* Course SearchableCombobox + Title + Summary */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="min-w-0">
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
        <input
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Tiêu đề (VD: Tóm tắt Chương 3 - Chuẩn độ)"
          className="w-full min-w-0 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white sm:col-span-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:focus:border-pink-400"
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <input
          ref={summaryInputRef}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="Mô tả ngắn 1–2 câu (hỗ trợ $\ce{...}$ và LaTeX)"
          className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white sm:col-span-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:focus:border-pink-400"
        />
        <div
          className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950"
          role="radiogroup"
          aria-label="Ngôn ngữ bài viết"
        >
          {(
            [
              { value: 'vi' as const, label: 'Tiếng Việt' },
              { value: 'en' as const, label: '🌐 Tiếng Anh' },
            ] as const
          ).map((opt) => {
            const active = language === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setLanguage(opt.value)}
                className={`rounded-lg px-2 py-1.5 text-xs font-bold transition ${
                  active
                    ? opt.value === 'en'
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'bg-indigo-600 text-white shadow-xs love:bg-pink-500'
                    : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3-tab Mode Switcher */}
      <div className="flex flex-wrap gap-2 border-b border-slate-100 pb-3 dark:border-slate-800 love:border-pink-100">
        <button
          type="button"
          onClick={() => setComposerTab('ai')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
            composerTab === 'ai'
              ? 'bg-indigo-600 text-white love:bg-pink-500'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" /> 1. Up tài liệu & AI tóm tắt
        </button>
        <button
          type="button"
          onClick={() => setComposerTab('prompt')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
            composerTab === 'prompt'
              ? 'bg-indigo-600 text-white love:bg-pink-500'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          <ClipboardCopy className="h-3.5 w-3.5" /> 2. Copy Prompt (Free vô hạn)
        </button>
        <button
          type="button"
          onClick={() => setComposerTab('manual')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
            composerTab === 'manual'
              ? 'bg-indigo-600 text-white love:bg-pink-500'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          <FileText className="h-3.5 w-3.5" /> 3. Soạn & Xem trước
        </button>
      </div>

      {/* Tab 1 & 2 */}
      {(composerTab === 'ai' || composerTab === 'prompt') && (
        <div className="space-y-4">
          <input
            type="text"
            value={aiTopic}
            onChange={(e) => setAiTopic(e.target.value)}
            placeholder="Chủ đề / Chương cần tóm tắt (VD: Chương 3 - Nhiệt động học hóa học, Unit 4 Travel)"
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Tải lên tài liệu (PDF, DOCX, TXT/MD, hoặc ảnh bài giảng)
                </label>
                <span className="text-[11px] font-semibold text-slate-400">
                  {uploadedFiles.length}/{MAX_UPLOAD_FILES} tệp • {formatFileSize(totalUploadedSize)}/15 MB
                </span>
              </div>
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-5 text-center transition hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950">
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
                    Tổng tệp PDF/Ảnh đang là <strong>{formatFileSize(totalBinarySize)}</strong> (vượt
                    ngưỡng ~6MB của AI chung). Hãy xóa bớt tệp, nhập Key cá nhân trong Cài đặt hoặc
                    chuyển sang tab Copy Prompt.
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
                placeholder="Dán nội dung chương học, công thức, khái niệm hoặc ghi chú bài giảng..."
                className="w-full rounded-2xl border border-slate-300 bg-slate-50 p-3 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          {composerTab === 'ai' ? (
            <div className="space-y-3 rounded-2xl border border-indigo-100 bg-indigo-50/40 p-3.5 dark:border-indigo-900/40 dark:bg-indigo-950/20 love:border-pink-200 love:bg-pink-50/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-600 dark:text-slate-300">
                  AI sẽ hệ thống hóa tài liệu và tự chuyển sang màn hình Song song để bạn kiểm tra lại.
                </span>
                <button
                  type="button"
                  disabled={generating}
                  onClick={onGenerateAI}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-md transition hover:opacity-95 disabled:opacity-70 love:from-pink-500 love:to-sky-500"
                >
                  {generating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Wand2 className="h-4 w-4" />
                  )}
                  {generating
                    ? `Đang phân tích tài liệu & tóm tắt... (${elapsedSeconds}s)`
                    : 'AI tóm tắt tài liệu ngay'}
                </button>
              </div>

              {generating && (
                <div className="flex items-start gap-3 rounded-xl border border-indigo-200 bg-white/80 p-3 text-xs text-indigo-900 dark:border-indigo-900/60 dark:bg-slate-900/70 dark:text-indigo-200">
                  <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-indigo-600 dark:text-indigo-400" />
                  <div>
                    <div className="font-bold">
                      AI đang đọc tài liệu & hệ thống hóa lý thuyết ({elapsedSeconds}s)...
                    </div>
                    <p className="text-indigo-800/80 dark:text-indigo-300/80">
                      File PDF nhiều trang thường mất 15–45 giây. Vui lòng giữ nguyên trang chờ hoàn tất.
                    </p>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  Copy Prompt gửi Gemini / ChatGPT / NotebookLM (xuất Markdown trong 1 code block)
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onCopyPrompt}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 love:bg-pink-500"
                  >
                    {copiedPrompt ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                    {copiedPrompt ? 'Đã copy Prompt!' : 'Copy Prompt'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setComposerTab('manual');
                      setEditorLayout('split');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Sang Tab 3 dán Markdown <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <textarea
                readOnly
                rows={7}
                value={promptText}
                className="w-full rounded-xl border border-slate-200 bg-white p-3 font-mono text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
              />
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Split-view Live Editor + Toolbar + Direct File Import */}
      {composerTab === 'manual' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300 love:border-pink-200 love:bg-pink-50 love:text-pink-700">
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

              <span className="text-[11px] font-medium text-slate-400">
                {wordStats.words.toLocaleString('vi-VN')} từ • ~{wordStats.readMinutes} phút đọc
              </span>
            </div>

            {/* 3-mode Layout Switcher */}
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-950 love:border-pink-200">
              {(
                [
                  { id: 'edit', label: 'Soạn thảo', icon: Pencil },
                  { id: 'split', label: 'Song song', icon: Columns2 },
                  { id: 'preview', label: 'Xem trước', icon: Eye },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = editorLayout === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setEditorLayout(m.id)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white love:bg-pink-500 love:text-white'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick Markdown & Formula Toolbar */}
          {editorLayout !== 'preview' && (
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-50/80 p-1.5 dark:border-slate-800 dark:bg-slate-950/70 love:border-pink-200 love:bg-pink-50/40">
              {TOOLBAR_SNIPPETS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  title={s.title}
                  onClick={() => insertSnippet(s)}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                    s.isMath
                      ? 'border-indigo-200/80 bg-white font-mono text-indigo-700 hover:bg-indigo-50 dark:border-indigo-900/60 dark:bg-slate-900 dark:text-indigo-300 love:border-pink-200 love:text-pink-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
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
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2 py-1 text-[11px] font-bold text-emerald-700 transition hover:bg-emerald-50 disabled:opacity-60 dark:border-emerald-800/70 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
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

          {noteIssues !== null && (() => {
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
                        <span>Không phát hiện lỗi KaTeX, bảng Markdown hay khối chưa đóng nào!</span>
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
                          {errCount} Lỗi nghiêm trọng • {warnCount} Cảnh báo (bấm vào để bôi chọn
                          dòng lỗi)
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

          {/* Editor & Live Preview Grid */}
          <div
            className={`grid gap-4 ${
              editorLayout === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
            }`}
          >
            {editorLayout !== 'preview' && (
              <div className="flex flex-col">
                <div className="mb-1 text-[11px] font-bold text-slate-400">
                  Markdown + Công thức (\ce&#123;...&#125; / LaTeX)
                </div>
                <textarea
                  ref={textareaRef}
                  required
                  rows={16}
                  value={content}
                  onPaste={handleEditorPaste}
                  onChange={(e) => setContent(e.target.value)}
                  className="min-h-[340px] w-full flex-1 rounded-xl border border-slate-300 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:focus:border-pink-400 love:focus:bg-white"
                />
              </div>
            )}

            {editorLayout !== 'edit' && (
              <div className="flex flex-col">
                <div className="mb-1 text-[11px] font-bold text-slate-400">
                  Xem trước trực tiếp (Times New Roman)
                </div>
                <div className="study-note-prose min-h-[340px] max-h-[520px] overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-[16.5px] text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 love:border-pink-200 love:bg-white">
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

      {/* Bottom Publish Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800 love:border-pink-100">
        <span className="text-[11px] text-slate-400">
          {composerTab !== 'manual'
            ? 'Sau khi AI tạo xong hoặc dán Markdown ở Tab 3, bấm nút bên phải để đăng.'
            : 'Sẵn sàng lưu vào Kho Tóm Tắt Lý Thuyết của lớp.'}
        </span>
        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60 love:bg-pink-500 love:hover:bg-pink-600"
        >
          {saving
            ? 'Đang lưu...'
            : editingNoteId
              ? 'Lưu cập nhật bài tóm tắt'
              : 'Đăng lên thư viện lớp'}
        </button>
      </div>
    </form>
  );
};
