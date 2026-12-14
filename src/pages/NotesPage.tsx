import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Clock,
  Eye,
  FileText,
  FileUp,
  KeyRound,
  Link2,
  List,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Printer,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { getCached, invalidateCache, loadSWR } from '../lib/cache';
import {
  buildStudyNoteCopyPrompt,
  generateStudyNoteWithAI,
  getPersonalGeminiKey,
  stripCitationTags,
} from '../lib/ai';
import {
  COURSES_CACHE_KEY,
  fetchAllCourses,
  filterVisibleCourses,
  groupCoursesByCategory,
} from '../lib/courses';
import { getCourseColor } from '../lib/courseColors';
import { normalizeVietnamese } from '../lib/vietnamese';
import { printWithKatexReady, sanitizeFileTitle } from '../lib/print';
import { usePageMeta } from '../lib/pageMeta';
import {
  EDGE_UPLOAD_BINARY_LIMIT_BYTES,
  formatFileSize,
  MAX_UPLOAD_FILES,
  parseUploadedSourceFiles,
  type UploadedSourceFile,
} from '../lib/fileUpload';
import type { Course, StudyNote } from '../types/database';
import { MathChemRenderer } from '../components/MathChemRenderer';
import { GuestNoticeBanner } from '../components/GuestNoticeBanner';

const DEFAULT_NOTE_TEMPLATE =
  '## Công thức trọng tâm\n\n$$\\ce{A + B <=> C + D}$$\n\n- Ghi chú 1: $\\Delta G^\\circ = -RT\\ln K$';
const NOTES_CACHE_KEY = 'notes:list';
const NOTE_FONT_SIZE_KEY = 'hnue_note_font_size';

type NoteFontSize = 'sm' | 'md' | 'lg';

interface TocHeadingItem {
  index: number;
  level: 2 | 3;
  text: string;
}

function cleanTocLabel(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/(^|\s)[*_]([^*_]+)[*_](?=\s|$)/g, '$1$2')
    .replace(/\$\$?/g, '')
    .replace(/\\ce\{([^}]*)\}/g, '$1')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\mathrm\{([^}]*)\}/g, '$1')
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '$1/$2')
    .replace(/\\sqrt\{([^}]*)\}/g, '√($1)')
    .replace(/\\le(?:q)?\b/g, '≤')
    .replace(/\\ge(?:q)?\b/g, '≥')
    .replace(/\\neq?\b/g, '≠')
    .replace(/\\approx\b/g, '≈')
    .replace(/\\pm\b/g, '±')
    .replace(/\\times\b/g, '×')
    .replace(/\\cdot\b/g, '·')
    .replace(/\\leftrightarrow\b/g, '↔')
    .replace(/\\rightarrow|\\to\b/g, '→')
    .replace(/\\leftarrow\b/g, '←')
    .replace(/\\varphi\b/g, 'φ')
    .replace(/\\phi\b/g, 'ϕ')
    .replace(/\\alpha\b/g, 'α')
    .replace(/\\beta\b/g, 'β')
    .replace(/\\gamma\b/g, 'γ')
    .replace(/\\Delta\b/g, 'Δ')
    .replace(/\\delta\b/g, 'δ')
    .replace(/\\theta\b/g, 'θ')
    .replace(/\\omega\b/g, 'ω')
    .replace(/\\Omega\b/g, 'Ω')
    .replace(/\\pi\b/g, 'π')
    .replace(/\\circ\b/g, '°')
    .replace(/\\infty\b/g, '∞')
    .replace(/\\([A-Za-z]+)/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTocHeadings(markdown: string): TocHeadingItem[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const items: TocHeadingItem[] = [];
  let inFence = false;
  let headingIdx = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const match = trimmed.match(/^(#{2,3})\s+(.+?)\s*#*$/);
    if (match) {
      const level = match[1].length as 2 | 3;
      const cleanText = cleanTocLabel(match[2]);
      if (cleanText) {
        items.push({ index: headingIdx, level, text: cleanText });
      }
      headingIdx += 1;
    }
  }
  return items;
}

export const NotesPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { noteId: paramNoteId } = useParams<{ noteId?: string }>();
  const [searchParams] = useSearchParams();
  const targetNoteId = paramNoteId || searchParams.get('note');

  const initialCoursesCache = getCached<Course[]>(COURSES_CACHE_KEY);
  const initialNotesCache = getCached<StudyNote[]>(NOTES_CACHE_KEY);

  const [allCourses, setAllCourses] = useState<Course[]>(() => initialCoursesCache?.data ?? []);
  const [notes, setNotes] = useState<StudyNote[]>(() => initialNotesCache?.data ?? []);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [preparingPrint, setPreparingPrint] = useState(false);
  const [activeNote, setActiveNote] = useState<StudyNote | null>(() => {
    const cached = initialNotesCache?.data;
    if (!cached?.length) return null;
    const matched = targetNoteId ? cached.find((item) => item.id === targetNoteId) : undefined;
    return matched || cached[0];
  });
  usePageMeta(
    activeNote ? `${activeNote.title} | Lý thuyết - HNUE Quiz` : undefined,
    activeNote
      ? cleanTocLabel(activeNote.content.replace(/[#>*`]/g, ' ').replace(/\s+/g, ' ').trim()).slice(
          0,
          155,
        )
      : undefined,
  );
  const [loading, setLoading] = useState<boolean>(() => !initialNotesCache);
  const [noteFontSize, setNoteFontSize] = useState<NoteFontSize>(() => {
    try {
      const saved = localStorage.getItem(NOTE_FONT_SIZE_KEY);
      if (saved === 'sm' || saved === 'md' || saved === 'lg') return saved;
    } catch {
      // ignore
    }
    return 'md';
  });
  const [focusReadingMode, setFocusReadingMode] = useState(false);
  const [tocOpen, setTocOpen] = useState(true);
  const [copiedNoteLink, setCopiedNoteLink] = useState(false);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const readerProseRef = useRef<HTMLDivElement | null>(null);

  // Composer / Editor state
  const [composing, setComposing] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [composerTab, setComposerTab] = useState<'ai' | 'prompt' | 'manual'>('ai');
  const [previewMode, setPreviewMode] = useState(false);
  const [courseId, setCourseId] = useState(() => {
    const raw = initialCoursesCache?.data;
    if (!raw?.length) return '';
    return filterVisibleCourses(raw)[0]?.id || '';
  });
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [content, setContent] = useState(DEFAULT_NOTE_TEMPLATE);
  const [saving, setSaving] = useState(false);

  // AI / Prompt source state
  const [aiTopic, setAiTopic] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState<UploadedSourceFile[]>([]);
  const [generating, setGenerating] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [aiStatus, setAiStatus] = useState('');
  const [aiError, setAiError] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const personalKeyPresent = Boolean(getPersonalGeminiKey());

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
    const isActive = () => active;

    void loadSWR<Course[]>(
      COURSES_CACHE_KEY,
      fetchAllCourses,
      (raw) => {
        setAllCourses(raw);
        const visible = filterVisibleCourses(raw);
        if (visible.length) {
          setCourseId((prev) => prev || visible[0].id);
        }
      },
      { isActive },
    );

    void loadSWR<StudyNote[]>(
      NOTES_CACHE_KEY,
      async () => {
        const { data, error } = await supabase
          .from('study_notes')
          .select('*, course:courses(*), author:profiles(id, full_name, student_class, school)')
          .order('is_official', { ascending: false })
          .order('created_at', { ascending: false });
        if (error) throw error;
        return (data as StudyNote[]) ?? [];
      },
      (list) => {
        setNotes(list);
        if (list.length) {
          const matched = targetNoteId ? list.find((item) => item.id === targetNoteId) : undefined;
          setActiveNote((prev) => matched || prev || list[0]);
        }
      },
      {
        isActive,
        onLoading: (val) => setLoading(val),
      },
    );

    return () => {
      active = false;
    };
  }, [targetNoteId]);

  const courses = useMemo(
    () =>
      filterVisibleCourses(allCourses, [
        courseId,
        selectedCourseId !== 'all' ? selectedCourseId : null,
      ]),
    [allCourses, courseId, selectedCourseId],
  );

  const selectedCourse = courses.find((c) => c.id === courseId);
  const selectedCourseName = selectedCourse?.name || 'Học phần đại học';

  const filteredNotes = useMemo(() => {
    const qNorm = normalizeVietnamese(searchQuery);
    return notes.filter((n) => {
      if (selectedCourseId !== 'all' && n.course_id !== selectedCourseId) return false;
      if (!qNorm) return true;
      return normalizeVietnamese(
        `${n.title} ${n.summary} ${n.content} ${n.course?.name || ''} ${n.course?.code || ''}`,
      ).includes(qNorm);
    });
  }, [notes, selectedCourseId, searchQuery]);

  const tocItems = useMemo(
    () => (activeNote?.content ? extractTocHeadings(activeNote.content) : []),
    [activeNote?.content],
  );

  const readingTimeMinutes = useMemo(() => {
    if (!activeNote?.content) return 1;
    const words = activeNote.content
      .replace(/[#>*`$_~\-\[\]()]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
    return Math.max(1, Math.ceil(words / 200));
  }, [activeNote?.content]);

  const activeNoteIndex = useMemo(() => {
    if (!activeNote) return -1;
    return filteredNotes.findIndex((n) => n.id === activeNote.id);
  }, [filteredNotes, activeNote]);

  const prevNote = activeNoteIndex > 0 ? filteredNotes[activeNoteIndex - 1] : null;
  const nextNote =
    activeNoteIndex >= 0 && activeNoteIndex < filteredNotes.length - 1
      ? filteredNotes[activeNoteIndex + 1]
      : null;

  const handleChangeFontSize = (size: NoteFontSize) => {
    setNoteFontSize(size);
    try {
      localStorage.setItem(NOTE_FONT_SIZE_KEY, size);
    } catch {
      // ignore
    }
  };

  const handleSelectNote = (note: StudyNote, scrollOnMobile = false) => {
    setActiveNote(note);
    navigate(`/notes/${note.id}`, { replace: true });
    if (scrollOnMobile && typeof window !== 'undefined' && window.innerWidth < 1024) {
      requestAnimationFrame(() => {
        document.getElementById('note-reader-panel')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      });
    }
  };

  const handleScrollToHeading = (headingIndex: number) => {
    const container = readerProseRef.current;
    if (!container) return;
    const headings = container.querySelectorAll('h2, h3');
    const target = headings[headingIndex];
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleCopyNoteLink = async () => {
    if (!activeNote) return;
    const url = `${window.location.origin}${import.meta.env.BASE_URL}notes/${activeNote.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedNoteLink(true);
      window.setTimeout(() => setCopiedNoteLink(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleCopyMarkdown = async () => {
    if (!activeNote) return;
    try {
      await navigator.clipboard.writeText(activeNote.content);
      setCopiedMarkdown(true);
      window.setTimeout(() => setCopiedMarkdown(false), 2000);
    } catch {
      // ignore
    }
  };

  const fontSizeClass =
    noteFontSize === 'sm'
      ? 'text-[15px]'
      : noteFontSize === 'lg'
        ? 'text-[18.5px]'
        : 'text-[16.5px]';

  const totalUploadedSize = uploadedFiles.reduce((sum, f) => sum + f.size, 0);
  const binaryFiles = uploadedFiles.filter((f) => f.kind === 'binary' && f.base64);
  const totalBinarySize = binaryFiles.reduce((sum, f) => sum + f.size, 0);
  const exceedsEdgeLimit = !personalKeyPresent && totalBinarySize > EDGE_UPLOAD_BINARY_LIMIT_BYTES;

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
    textContent: combinedTextContent,
    attachedFileNames: binaryFiles.map((f) => f.name),
  });

  const resetComposerForm = (defaultCourseId?: string) => {
    setEditingNoteId(null);
    setComposerTab('ai');
    setPreviewMode(false);
    setTitle('');
    setSummary('');
    setContent(DEFAULT_NOTE_TEMPLATE);
    setAiTopic('');
    setSourceText('');
    setUploadedFiles([]);
    setAiStatus('');
    setAiError('');
    if (defaultCourseId) setCourseId(defaultCourseId);
  };

  const handleToggleNewComposer = () => {
    if (composing) {
      setComposing(false);
      setEditingNoteId(null);
      return;
    }
    const defaultCid = selectedCourseId !== 'all' ? selectedCourseId : courses[0]?.id || courseId;
    resetComposerForm(defaultCid);
    setComposing(true);
  };

  const handleStartEditNote = (note: StudyNote) => {
    setEditingNoteId(note.id);
    setCourseId(note.course_id || courses[0]?.id || '');
    setTitle(note.title);
    setSummary(note.summary || '');
    setContent(note.content);
    setComposerTab('manual');
    setPreviewMode(false);
    setAiStatus('');
    setAiError('');
    setComposing(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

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
    if (uploadErr) {
      setAiError(uploadErr);
    }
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
        textContent: combinedTextContent,
        files: binaryFiles.map((f) => ({
          name: f.name,
          mimeType: f.mimeType,
          base64: f.base64!,
        })),
      });

      if (!title.trim() || !editingNoteId) {
        setTitle(note.title || aiTopic.trim() || `Tóm tắt ${selectedCourseName}`);
      }
      setSummary(note.summary || '');
      setContent(note.content);
      setComposerTab('manual');
      setPreviewMode(true);
      setAiStatus(
        `Đã tạo xong bản tóm tắt (${
          source === 'personal-key' ? 'dùng Key cá nhân' : 'dùng AI chung của lớp'
        }${model ? ` • ${model}` : ''}). Kiểm tra lại bên dưới rồi bấm đăng lên thư viện lớp!`,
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

    if (editingNoteId) {
      const { data, error } = await supabase
        .from('study_notes')
        .update({
          course_id: courseId,
          title: cleanTitle,
          summary: cleanSummary,
          content: cleanContent,
          updated_at: new Date().toISOString(),
        })
        .eq('id', editingNoteId)
        .select('*, course:courses(*), author:profiles(id, full_name, student_class, school)')
        .single();

      setSaving(false);
      if (!error && data) {
        const updated = data as StudyNote;
        setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
        setActiveNote(updated);
        invalidateCache('notes:');
        setComposing(false);
        resetComposerForm();
      } else if (error) {
        setAiError(error.message);
      }
      return;
    }

    const { data, error } = await supabase
      .from('study_notes')
      .insert({
        course_id: courseId,
        title: cleanTitle,
        summary: cleanSummary,
        content: cleanContent,
        author_id: user.id,
        is_official: false,
      })
      .select('*, course:courses(*), author:profiles(id, full_name, student_class, school)')
      .single();

    setSaving(false);
    if (!error && data) {
      const created = data as StudyNote;
      setNotes((prev) => [created, ...prev]);
      setActiveNote(created);
      invalidateCache('notes:');
      setComposing(false);
      resetComposerForm();
    } else if (error) {
      setAiError(error.message);
    }
  };

  const handleDeleteNote = async (id: string) => {
    if (!window.confirm('Xóa bài tóm tắt này?')) return;
    const { error } = await supabase.from('study_notes').delete().eq('id', id);
    if (!error) {
      setNotes((prev) => prev.filter((n) => n.id !== id));
      invalidateCache('notes:');
      if (activeNote?.id === id) setActiveNote(null);
      if (editingNoteId === id) {
        setComposing(false);
        resetComposerForm();
      }
    }
  };

  const handlePrintNote = async () => {
    if (!activeNote || preparingPrint) return;
    const coursePart = sanitizeFileTitle(activeNote.course?.name || 'Tong hop') || 'Tong hop';
    const titlePart = sanitizeFileTitle(activeNote.title) || 'Bai tom tat';
    await printWithKatexReady({
      fileTitle: `HNUE Quiz - Lý thuyết - ${coursePart} - ${titlePart}`,
      onBefore: () => setPreparingPrint(true),
      onAfter: () => setPreparingPrint(false),
    });
  };

  const printSchoolLabel = (
    activeNote?.is_official
      ? 'HNUE QUIZ • ÔN THI CỘNG ĐỒNG'
      : activeNote?.author?.school?.trim() || 'HNUE QUIZ • ÔN THI CỘNG ĐỒNG'
  ).normalize('NFC');
  const printUpdatedAt = activeNote
    ? new Date(activeNote.updated_at || activeNote.created_at).toLocaleDateString('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    : '';

  return (
    <>
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 print:hidden sm:px-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold text-slate-900 dark:text-white">
            <Sparkles className="h-6 w-6 text-indigo-500" />
            Kho Tóm Tắt Lý Thuyết & Công Thức Trọng Tâm
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Up slide/giáo trình để AI tổng hợp lý thuyết chuẩn học phần, ôn nhanh trước khi vào thi thử
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {user && (
            <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
              <KeyRound
                className={`h-4 w-4 ${personalKeyPresent ? 'text-emerald-500' : 'text-indigo-500'}`}
              />
              <span>{personalKeyPresent ? 'Đang dùng Key cá nhân' : 'Đang dùng AI chung'}</span>
            </div>
          )}

          {user && (
            <button
              type="button"
              onClick={handleToggleNewComposer}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
            >
              {composing ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {composing ? 'Đóng trình soạn' : 'Chia sẻ / AI tóm tắt mới'}
            </button>
          )}
        </div>
      </div>

      {!user && (
        <GuestNoticeBanner message="Bạn đang đọc tài liệu tóm tắt lý thuyết công khai ở chế độ Khách." />
      )}

      {composing && user && (
        <form
          onSubmit={handleSaveNote}
          className="space-y-4 rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm dark:border-indigo-900/50 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <span className="text-sm font-extrabold text-slate-900 dark:text-white">
              {editingNoteId ? 'Chỉnh sửa bài tóm tắt' : 'Soạn & chia sẻ bản tóm tắt mới'}
            </span>
            {editingNoteId && (
              <button
                type="button"
                onClick={() => {
                  setComposing(false);
                  resetComposerForm();
                }}
                className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Hủy chỉnh sửa
              </button>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <select
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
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
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Tiêu đề (VD: Tóm tắt Hóa phân tích - Chuẩn độ)"
              className="w-full min-w-0 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white sm:col-span-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
            />
          </div>

          <input
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Mô tả ngắn 1–2 câu (hỗ trợ $\ce{...}$ và LaTeX)"
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
          />

          {/* 3-tab Mode Switcher */}
          <div className="flex flex-wrap gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setComposerTab('ai')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                composerTab === 'ai'
                  ? 'bg-indigo-600 text-white'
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
                  ? 'bg-indigo-600 text-white'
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
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <FileText className="h-3.5 w-3.5" /> 3. Tự soạn Markdown
            </button>
          </div>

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
                    <FileUp className="mb-2 h-7 w-7 text-indigo-500" />
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Bấm chọn nhiều tệp PDF / DOCX / TXT / Ảnh cùng lúc
                    </span>
                    <span className="mt-1 text-[11px] text-slate-400">
                      Tối đa {MAX_UPLOAD_FILES} tệp • 8MB/tệp • Tổng 15MB (AI chung ≤ 6MB)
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
                              ({formatFileSize(f.size)})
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
                        Tổng tệp PDF/Ảnh đang là <strong>{formatFileSize(totalBinarySize)}</strong> (vượt
                        ngưỡng ~6MB của AI chung). Hãy xóa bớt tệp, nhập Key cá nhân trong Cài đặt
                        hoặc chuyển sang tab Copy Prompt.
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
                <div className="space-y-3">
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={generating}
                      onClick={handleGenerateSummaryAI}
                      className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-md transition hover:opacity-95 disabled:opacity-70"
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
                    <div className="flex items-start gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200">
                      <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-indigo-600 dark:text-indigo-400" />
                      <div className="space-y-1">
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
                        onClick={handleCopyPrompt}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                      >
                        {copiedPrompt ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                        {copiedPrompt ? 'Đã copy Prompt!' : 'Copy Prompt'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setComposerTab('manual');
                          setPreviewMode(false);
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

          {composerTab === 'manual' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-500">
                  Nội dung Markdown + Công thức (<code className="text-indigo-500">\ce&#123;...&#125;</code> / LaTeX)
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewMode((p) => !p)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  <Eye className="h-3.5 w-3.5" /> {previewMode ? 'Chỉnh sửa Markdown' : 'Xem trước LaTeX'}
                </button>
              </div>

              {previewMode ? (
                <div className="study-note-prose min-h-[220px] rounded-xl border border-slate-200 bg-slate-50 p-4 text-[16.5px] text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100">
                  <MathChemRenderer content={content} />
                </div>
              ) : (
                <textarea
                  required
                  rows={10}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 font-mono text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950"
                />
              )}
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

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <span className="text-[11px] text-slate-400">
              {composerTab !== 'manual'
                ? 'Sau khi AI tạo xong hoặc dán Markdown ở Tab 3, bấm nút lưu để chia sẻ.'
                : 'Sẵn sàng lưu vào Kho Tóm Tắt Lý Thuyết của lớp.'}
            </span>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving
                ? 'Đang lưu...'
                : editingNoteId
                  ? 'Lưu cập nhật bài tóm tắt'
                  : 'Đăng lên thư viện lớp'}
            </button>
          </div>
        </form>
      )}

      {/* Course Filter Pills */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSelectedCourseId('all')}
          className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
            selectedCourseId === 'all'
              ? 'bg-indigo-600 text-white'
              : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
          }`}
        >
          Tất cả
        </button>
        {courses
          .filter((c) => notes.some((n) => n.course_id === c.id) || selectedCourseId === c.id)
          .map((c) => {
            const color = getCourseColor(c.code, c.category);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCourseId(c.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  selectedCourseId === c.id
                    ? color.pillActive
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {c.code} — {c.name}
              </button>
            );
          })}
      </div>

      {/* Master-Detail Reader */}
      <div className="grid gap-6 lg:grid-cols-12">
        {!focusReadingMode && (
          <div className="min-w-0 space-y-3 lg:sticky lg:top-20 lg:col-span-4 lg:max-h-[calc(100vh-140px)] lg:self-start lg:overflow-y-auto lg:pr-1">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm kiếm nhanh tiêu đề, nội dung..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-8 pl-9 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  title="Xóa tìm kiếm"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {loading ? (
              <div className="h-40 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
            ) : filteredNotes.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
                {searchQuery
                  ? 'Không tìm thấy bài tóm tắt phù hợp.'
                  : 'Chưa có tài liệu tóm tắt nào cho mục này.'}
              </div>
            ) : (
              filteredNotes.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => handleSelectNote(note, true)}
                  className={`w-full rounded-2xl border p-4 text-left transition ${
                    activeNote?.id === note.id
                      ? 'border-indigo-500 bg-indigo-50/70 shadow-sm dark:border-indigo-500 dark:bg-indigo-950/30'
                      : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                    <span
                      className={`rounded-md px-2 py-0.5 font-bold ${
                        getCourseColor(note.course?.code, note.course?.category).badge
                      }`}
                    >
                      {note.course?.name || 'Học phần chung'}
                    </span>
                    {note.is_official && (
                      <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                        Chuẩn HNUE
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{note.title}</h3>
                  {note.summary && (
                    <div className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                      <MathChemRenderer content={note.summary} />
                    </div>
                  )}
                </button>
              ))
            )}
          </div>
        )}

        <div
          id="note-reader-panel"
          className={`min-w-0 scroll-mt-20 ${focusReadingMode ? 'lg:col-span-12' : 'lg:col-span-8'}`}
        >
          {filteredNotes.length > 1 && (
            <div className="mb-3 flex items-center gap-2 lg:hidden">
              <span className="shrink-0 text-xs font-bold text-slate-500">Chuyển bài:</span>
              <select
                value={activeNote?.id || ''}
                onChange={(e) => {
                  const found = filteredNotes.find((n) => n.id === e.target.value);
                  if (found) handleSelectNote(found, false);
                }}
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
              >
                {filteredNotes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.course?.code ? `[${n.course.code}] ` : ''}
                    {n.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {activeNote ? (
            <article className="min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-5 flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`study-note-label inline-block rounded-lg px-2.5 py-1 text-xs font-bold ${
                        getCourseColor(activeNote.course?.code, activeNote.course?.category).badge
                      }`}
                    >
                      {activeNote.course?.code} • {activeNote.course?.name}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <Clock className="h-3 w-3" /> ~{readingTimeMinutes} phút đọc
                    </span>
                  </div>
                  <h2 className="study-note-label mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                    {activeNote.title}
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Biên soạn:{' '}
                    {activeNote.author_id ? (
                      <Link
                        to={`/user/${activeNote.author_id}`}
                        className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        {activeNote.author?.full_name ||
                          (activeNote.is_official ? 'Tài liệu tổng hợp HNUE' : 'Thành viên')}
                      </Link>
                    ) : activeNote.is_official ? (
                      'Tài liệu tổng hợp HNUE'
                    ) : (
                      'Thành viên'
                    )}
                  </p>
                </div>

                <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                  <div
                    className="inline-flex items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-950"
                    title="Chỉnh cỡ chữ khi đọc"
                  >
                    {(
                      [
                        { id: 'sm', label: 'A-' },
                        { id: 'md', label: 'A' },
                        { id: 'lg', label: 'A+' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleChangeFontSize(opt.id)}
                        className={`px-2.5 py-1.5 text-xs font-bold transition ${
                          noteFontSize === opt.id
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setFocusReadingMode((v) => !v)}
                    className="hidden items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 lg:inline-flex dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                    title={focusReadingMode ? 'Hiện lại danh sách bên trái' : 'Mở rộng khung đọc toàn chiều ngang'}
                  >
                    {focusReadingMode ? (
                      <PanelLeftOpen className="h-3.5 w-3.5" />
                    ) : (
                      <PanelLeftClose className="h-3.5 w-3.5" />
                    )}
                    {focusReadingMode ? 'Hiện danh sách' : 'Đọc tập trung'}
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyNoteLink}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                    title="Sao chép đường dẫn trực tiếp tới bài này"
                  >
                    {copiedNoteLink ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5" />
                    )}
                    {copiedNoteLink ? 'Đã chép link' : 'Sao chép link'}
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyMarkdown}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                    title="Sao chép nội dung Markdown gốc"
                  >
                    {copiedMarkdown ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <ClipboardCopy className="h-3.5 w-3.5" />
                    )}
                    {copiedMarkdown ? 'Đã chép MD' : 'Chép MD'}
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintNote}
                    disabled={preparingPrint}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {preparingPrint ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Printer className="h-3.5 w-3.5" />
                    )}
                    {preparingPrint ? 'Đang tải font in...' : 'In / Xuất PDF'}
                  </button>
                  <Link
                    to={activeNote.course_id ? `/courses/${activeNote.course_id}` : '/courses'}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    Làm đề môn này
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>

                  {user?.id && activeNote.author_id === user.id && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleStartEditNote(activeNote)}
                        className="rounded-xl border border-slate-200 p-2 text-indigo-600 hover:bg-indigo-50 dark:border-slate-700 dark:text-indigo-400 dark:hover:bg-indigo-950/40"
                        title="Chỉnh sửa bài tóm tắt"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteNote(activeNote.id)}
                        className="rounded-xl border border-slate-200 p-2 text-rose-500 hover:bg-rose-50 dark:border-slate-700 dark:hover:bg-rose-950/40"
                        title="Xóa tài liệu"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {tocItems.length >= 2 && (
                <div className="mb-5 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <button
                    type="button"
                    onClick={() => setTocOpen((v) => !v)}
                    className="flex w-full items-center justify-between text-left text-xs font-extrabold text-slate-700 dark:text-slate-200"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <List className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      Mục lục bài viết ({tocItems.length} mục)
                    </span>
                    {tocOpen ? (
                      <ChevronUp className="h-4 w-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-slate-400" />
                    )}
                  </button>
                  {tocOpen && (
                    <div className="mt-2.5 columns-1 gap-x-6 space-y-1 border-t border-slate-200/70 pt-2.5 sm:columns-2 dark:border-slate-800">
                      {tocItems.map((item) => (
                        <button
                          key={`${item.index}-${item.text}`}
                          type="button"
                          onClick={() => handleScrollToHeading(item.index)}
                          title={item.text}
                          className={`block w-full break-inside-avoid truncate rounded-lg px-2 py-1 text-left text-xs transition hover:bg-indigo-50 hover:text-indigo-700 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300 ${
                            item.level === 3
                              ? 'pl-5 text-slate-500 dark:text-slate-400'
                              : 'font-semibold text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {item.level === 3 ? '↳ ' : '• '}
                          {item.text}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div
                ref={readerProseRef}
                className={`study-note-prose min-w-0 overflow-x-auto text-slate-800 dark:text-slate-200 ${fontSizeClass}`}
              >
                <MathChemRenderer content={activeNote.content} />
              </div>

              {(prevNote || nextNote) && (
                <div className="mt-8 grid gap-3 border-t border-slate-100 pt-5 sm:grid-cols-2 dark:border-slate-800">
                  {prevNote ? (
                    <button
                      type="button"
                      onClick={() => handleSelectNote(prevNote, true)}
                      className="flex min-w-0 items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-indigo-800"
                    >
                      <ArrowLeft className="h-4 w-4 shrink-0 text-slate-400" />
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold tracking-wide text-slate-400 uppercase">
                          Bài trước
                        </div>
                        <div className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                          {prevNote.title}
                        </div>
                      </div>
                    </button>
                  ) : (
                    <div className="hidden sm:block" />
                  )}

                  {nextNote && (
                    <button
                      type="button"
                      onClick={() => handleSelectNote(nextNote, true)}
                      className="flex min-w-0 items-center justify-end gap-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 text-right transition hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-indigo-800"
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold tracking-wide text-slate-400 uppercase">
                          Bài tiếp theo
                        </div>
                        <div className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                          {nextNote.title}
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  )}
                </div>
              )}
            </article>
          ) : (
            <div className="flex h-64 flex-col items-center justify-center rounded-3xl border border-dashed border-slate-300 bg-white text-slate-400 dark:border-slate-800 dark:bg-slate-900">
              <BookOpen className="mb-2 h-8 w-8" />
              <p className="text-sm">Chọn một bài tóm tắt ở danh sách bên trái để đọc</p>
            </div>
          )}
        </div>
      </div>
    </div>

    {/* Printable note sheet: rendered off-screen while preparing so KaTeX fonts load; visible only on print */}
    {activeNote && (
      <div
        className={`print-note-sheet ${
          preparingPrint
            ? 'fixed top-0 -left-[9999px] opacity-0 pointer-events-none print:static print:left-0 print:opacity-100 print:block'
            : 'hidden print:block'
        }`}
      >
        <header className="mb-5 grid grid-cols-2 items-start gap-6 border-b-2 border-black pb-3">
          <div className="text-left">
            <h1 className="study-note-label text-[14pt] font-bold leading-snug text-balance">
              {activeNote.title.normalize('NFC')}
            </h1>
          </div>
          <div className="text-center">
            <div className="study-note-label font-bold uppercase leading-snug">{printSchoolLabel}</div>
            <div className="study-note-label mt-0.5 text-[11pt] text-balance">
              Học phần:{' '}
              <strong>
                {(activeNote.course
                  ? `${activeNote.course.code} — ${activeNote.course.name}`
                  : 'Tổng hợp'
                ).normalize('NFC')}
              </strong>
            </div>
            <div className="study-note-label mt-0.5 text-[11pt] italic">
              Cập nhật: {printUpdatedAt}
            </div>
          </div>
        </header>

        <MathChemRenderer content={activeNote.content} />

        <p className="mt-8 text-center italic print:break-inside-avoid">
          Tài liệu tóm tắt chỉ mang tính tham khảo, cần đối chiếu với giáo trình và bài giảng chính thức.
        </p>
      </div>
    )}
    </>
  );
};
