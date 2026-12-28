import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Clock,
  KeyRound,
  Link2,
  List,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Pencil,
  Play,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { fetchFromR2Cdn, queryPublicWithFallback, supabase, syncRecordToD1 } from '../lib/supabase';
import { cfContent, isCfPrimaryActive } from '../lib/cfDataApi';
import {
  SemanticSearchPanel,
  useSemanticSearch,
} from '../components/SemanticSearchPanel';
import { DEFAULT_ADMIN_EDIT_NOTE, isAdminEmail, sendAdminEditNotification } from '../lib/admin';
import { SearchableCombobox } from '../components/SearchableCombobox';
import { useAuth } from '../lib/auth';
import { getCached, invalidateCache, loadSWR } from '../lib/cache';
import {
  buildStudyNoteCopyPrompt,
  generateStudyNoteWithAI,
  getPersonalGeminiKey,
  isEnglish1To5CourseContext,
  stripCitationTags,
} from '../lib/ai';
import {
  COURSES_CACHE_KEY,
  fetchAllCourses,
  filterVisibleCourses,
} from '../lib/courses';
import { getCourseColor } from '../lib/courseColors';
import {
  BROWSER_TTS_MAX_CHUNK_CHARS,
  clearNoteAudioProgress,
  EDGE_TTS_MAX_CHUNK_CHARS,
  extractEdgeVoiceName,
  extractGeminiVoiceName,
  fetchEdgeTtsAudioUrl,
  fetchGeminiTtsAudioUrl,
  formatVoiceDisplayName,
  GEMINI_TTS_MAX_CHUNK_CHARS,
  GEMINI_TTS_VOICES,
  getEdgeVoicesForLanguage,
  getVoicesForLanguage,
  isEdgeVoiceId,
  isGeminiQuotaError,
  isGeminiVoiceId,
  isSpeechSynthesisSupported,
  loadNoteAudioProgress,
  markdownToSpeakableText,
  pickBestVoice,
  saveNoteAudioProgress,
  splitSpeechChunks,
} from '../lib/speech';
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
import type { Course, QuizLanguage, StudyNote } from '../types/database';
import { MathChemRenderer } from '../components/MathChemRenderer';
import { GuestNoticeBanner } from '../components/GuestNoticeBanner';
import {
  clearNoteComposerDraft,
  loadNoteComposerDraft,
  NoteComposer,
  saveNoteComposerDraft,
  type NoteComposerTab,
  type NoteEditorLayout,
} from '../components/notes/NoteComposer';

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

export interface NotesPageProps {
  embedded?: boolean;
  externalCourseId?: string;
  externalSearchQuery?: string;
}

export const NotesPage: React.FC<NotesPageProps> = ({
  embedded = false,
  externalCourseId,
  externalSearchQuery,
}) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { noteId: paramNoteId } = useParams<{ noteId?: string }>();
  const [searchParams] = useSearchParams();
  const targetNoteId = embedded ? null : paramNoteId || searchParams.get('note');

  const initialCoursesCache = getCached<Course[]>(COURSES_CACHE_KEY, 60 * 1000, {
    persist: true,
  });
  const initialNotesCache = getCached<StudyNote[]>(NOTES_CACHE_KEY, 60 * 1000, {
    persist: true,
  });

  const [allCourses, setAllCourses] = useState<Course[]>(() => initialCoursesCache?.data ?? []);
  const [notes, setNotes] = useState<StudyNote[]>(() => initialNotesCache?.data ?? []);
  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    embedded && externalCourseId ? externalCourseId : 'all',
  );
  const [languageFilter, setLanguageFilter] = useState<'all' | QuizLanguage>('all');
  const [searchQuery, setSearchQuery] = useState(
    embedded && externalSearchQuery !== undefined ? externalSearchQuery : '',
  );
  const [aiSearchMode, setAiSearchMode] = useState(false);
  const semanticNoteSearch = useSemanticSearch(searchQuery, aiSearchMode, 'note', 10);
  const [preparingPrint, setPreparingPrint] = useState(false);
  const [loadingNoteContent, setLoadingNoteContent] = useState(false);
  const noteContentCacheRef = useRef<Map<string, string>>(new Map());
  const [activeNote, setActiveNote] = useState<StudyNote | null>(() => {
    const cached = initialNotesCache?.data;
    if (!cached?.length) return null;
    const matched = targetNoteId ? cached.find((item) => item.id === targetNoteId) : undefined;
    return matched || cached[0];
  });
  const [mobileListOpen, setMobileListOpen] = useState<boolean>(() => !targetNoteId);
  usePageMeta(
    !embedded && activeNote ? `${activeNote.title} | Lý thuyết - HNUE Quiz` : undefined,
    !embedded && activeNote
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
  const [editingNoteAuthorId, setEditingNoteAuthorId] = useState<string | null>(null);
  const [adminEditNote, setAdminEditNote] = useState('');
  const isAdmin = isAdminEmail(user?.email);
  const isAdminEditingOtherNote = Boolean(
    editingNoteId && isAdmin && editingNoteAuthorId && editingNoteAuthorId !== user?.id,
  );
  const [composerTab, setComposerTab] = useState<NoteComposerTab>('ai');
  const [editorLayout, setEditorLayout] = useState<NoteEditorLayout>('split');
  const [hasLocalDraft, setHasLocalDraft] = useState(() => Boolean(loadNoteComposerDraft()));
  const [courseId, setCourseId] = useState(() => {
    const raw = initialCoursesCache?.data;
    if (!raw?.length) return '';
    return filterVisibleCourses(raw)[0]?.id || '';
  });
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [content, setContent] = useState(DEFAULT_NOTE_TEMPLATE);
  const [noteLanguage, setNoteLanguage] = useState<QuizLanguage>('vi');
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
      { isActive, ttlMs: 60 * 1000, persist: true },
    );

    void loadSWR<StudyNote[]>(
      NOTES_CACHE_KEY,
      async () => {
        const cdnNotes = await fetchFromR2Cdn<Array<Omit<StudyNote, 'content'>>>(
          'catalog/study_notes.json',
        );
        if (Array.isArray(cdnNotes) && cdnNotes.length > 0) {
          return cdnNotes.map((row) => ({
            ...row,
            content: noteContentCacheRef.current.get(row.id) ?? '',
          }));
        }

        const { data, error } = await queryPublicWithFallback((client) =>
          client
            .from('study_notes')
            .select(
              'id, title, summary, course_id, language, is_official, author_id, created_at, updated_at, course:courses(*), author:profiles(id, full_name, student_class, school)',
            )
            .order('is_official', { ascending: false })
            .order('created_at', { ascending: false }),
        );
        if (error) throw error;
        return ((data as unknown as Array<Omit<StudyNote, 'content'>>) ?? []).map((row) => ({
          ...row,
          content: noteContentCacheRef.current.get(row.id) ?? '',
        }));
      },
      (list) => {
        const hydrated = list.map((item) => {
          if (item.content) {
            noteContentCacheRef.current.set(item.id, item.content);
            return item;
          }
          const cachedContent = noteContentCacheRef.current.get(item.id);
          return cachedContent ? { ...item, content: cachedContent } : item;
        });
        setNotes(hydrated);
        if (hydrated.length) {
          const matched = targetNoteId
            ? hydrated.find((item) => item.id === targetNoteId)
            : undefined;
          setActiveNote((prev) => {
            if (matched) return matched;
            if (prev) {
              const latest = hydrated.find((item) => item.id === prev.id);
              return latest ?? prev;
            }
            return hydrated[0];
          });
        }
      },
      {
        isActive,
        ttlMs: 60 * 1000,
        persist: true,
        onLoading: (val) => setLoading(val),
      },
    );

    return () => {
      active = false;
    };
  }, [targetNoteId]);

  const ensureNoteContent = async (
    note: StudyNote,
    options?: { forceDirect?: boolean },
  ): Promise<StudyNote> => {
    if (!options?.forceDirect) {
      if (note.content) {
        noteContentCacheRef.current.set(note.id, note.content);
        return note;
      }
      const cached = noteContentCacheRef.current.get(note.id);
      if (cached) {
        return { ...note, content: cached };
      }
    }
    if (!options?.forceDirect) {
      const cdnNote = await fetchFromR2Cdn<{ id: string; content: string }>(
        `notes/${note.id}.json`,
        note.updated_at,
      );
      if (cdnNote && typeof cdnNote.content === 'string') {
        noteContentCacheRef.current.set(note.id, cdnNote.content);
        return { ...note, content: cdnNote.content };
      }
    }
    const { data, error } = options?.forceDirect
      ? await supabase
          .from('study_notes')
          .select('id, title, summary, content, course_id, language, author_id')
          .eq('id', note.id)
          .maybeSingle()
      : await queryPublicWithFallback((client) =>
          client
            .from('study_notes')
            .select('id, content')
            .eq('id', note.id)
            .maybeSingle(),
        );
    if (error || !data) return note;
    const row = data as Partial<StudyNote>;
    const loadedContent = row.content || '';
    noteContentCacheRef.current.set(note.id, loadedContent);
    const hydratedNote: StudyNote = options?.forceDirect
      ? {
          ...note,
          title: row.title ?? note.title,
          summary: row.summary ?? note.summary,
          content: loadedContent,
          course_id: row.course_id ?? note.course_id,
          language: row.language ?? note.language,
          author_id: row.author_id !== undefined ? row.author_id : note.author_id,
        }
      : { ...note, content: loadedContent };
    setNotes((prev) =>
      prev.map((n) => (n.id === note.id ? hydratedNote : n)),
    );
    setActiveNote((prev) =>
      prev?.id === note.id ? hydratedNote : prev,
    );
    return hydratedNote;
  };

  useEffect(() => {
    if (!activeNote?.id || activeNote.content) {
      setLoadingNoteContent(false);
      return;
    }
    const cached = noteContentCacheRef.current.get(activeNote.id);
    if (cached) {
      setActiveNote((prev) => (prev?.id === activeNote.id ? { ...prev, content: cached } : prev));
      setNotes((prev) =>
        prev.map((n) => (n.id === activeNote.id ? { ...n, content: cached } : n)),
      );
      setLoadingNoteContent(false);
      return;
    }

    let active = true;
    setLoadingNoteContent(true);
    void queryPublicWithFallback((client) =>
      client
        .from('study_notes')
        .select('id, content')
        .eq('id', activeNote.id)
        .maybeSingle(),
    ).then(({ data, error }) => {
      if (!active) return;
      setLoadingNoteContent(false);
      if (error || !data) return;
      const loadedContent = (data as { id: string; content?: string | null }).content || '';
      noteContentCacheRef.current.set(activeNote.id, loadedContent);
      setNotes((prev) =>
        prev.map((n) => (n.id === activeNote.id ? { ...n, content: loadedContent } : n)),
      );
      setActiveNote((prev) =>
        prev?.id === activeNote.id ? { ...prev, content: loadedContent } : prev,
      );
    });

    return () => {
      active = false;
    };
  }, [activeNote?.content, activeNote?.id]);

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

  useEffect(() => {
    if (!embedded || externalCourseId === undefined) return;
    setSelectedCourseId(externalCourseId);
  }, [embedded, externalCourseId]);

  useEffect(() => {
    if (!embedded || externalSearchQuery === undefined) return;
    setSearchQuery(externalSearchQuery);
  }, [embedded, externalSearchQuery]);

  const filteredNotes = useMemo(() => {
    const qNorm = normalizeVietnamese(searchQuery);
    return notes.filter((n) => {
      if (selectedCourseId !== 'all' && n.course_id !== selectedCourseId) return false;
      if (languageFilter !== 'all' && (n.language || 'vi') !== languageFilter) return false;
      if (!qNorm) return true;
      return normalizeVietnamese(
        `${n.title} ${n.summary} ${n.content} ${n.course?.name || ''} ${n.course?.code || ''}`,
      ).includes(qNorm);
    });
  }, [notes, selectedCourseId, languageFilter, searchQuery]);

  useEffect(() => {
    if (!embedded) return;
    if (filteredNotes.length === 0) {
      setActiveNote(null);
      return;
    }
    if (!activeNote || !filteredNotes.some((n) => n.id === activeNote.id)) {
      setActiveNote(filteredNotes[0]);
    }
  }, [embedded, filteredNotes, activeNote]);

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

  // Web Speech API + Gemini AI TTS state for reading notes aloud
  const speechSupported = useMemo(() => isSpeechSynthesisSupported(), []);
  const [speechStatus, setSpeechStatus] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [speechLoading, setSpeechLoading] = useState(false);
  const [speechError, setSpeechError] = useState('');
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [speechChunkIndex, setSpeechChunkIndex] = useState<number>(0);
  const [speechVoices, setSpeechVoices] = useState<SpeechSynthesisVoice[]>(() =>
    isSpeechSynthesisSupported() ? window.speechSynthesis.getVoices() : [],
  );
  const activeSpeechLang: 'vi' | 'en' = activeNote?.language === 'en' ? 'en' : 'vi';
  const [selectedVoiceUri, setSelectedVoiceUri] = useState<string>(() => {
    try {
      return localStorage.getItem(`hnue_quiz_speech_voice:${activeSpeechLang}`) || '';
    } catch {
      return '';
    }
  });
  const [fallbackBrowserVoiceUri, setFallbackBrowserVoiceUri] = useState<string | null>(null);
  const speechSessionRef = useRef<number>(0);
  const geminiAudioRef = useRef<HTMLAudioElement | null>(null);
  const geminiAbortRef = useRef<AbortController | null>(null);
  const geminiPrefetchAbortRef = useRef<AbortController | null>(null);
  const geminiCacheRef = useRef<Map<string, string>>(new Map());
  const geminiPendingRef = useRef<Map<string, Promise<string>>>(new Map());

  useEffect(() => {
    if (!speechSupported) return;
    const syncVoices = () => {
      setSpeechVoices(window.speechSynthesis.getVoices());
    };
    syncVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    // Fallback for browsers that only support onvoiceschanged property
    const prevHandler = window.speechSynthesis.onvoiceschanged;
    window.speechSynthesis.onvoiceschanged = syncVoices;
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
      if (window.speechSynthesis.onvoiceschanged === syncVoices) {
        window.speechSynthesis.onvoiceschanged = prevHandler ?? null;
      }
    };
  }, [speechSupported]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(`hnue_quiz_speech_voice:${activeSpeechLang}`) || '';
      setSelectedVoiceUri(saved);
    } catch {
      setSelectedVoiceUri('');
    }
  }, [activeSpeechLang]);

  const availableSpeechVoices = useMemo(
    () => getVoicesForLanguage(speechVoices, activeSpeechLang),
    [activeSpeechLang, speechVoices],
  );

  const edgeVoicesForLang = useMemo(
    () => getEdgeVoicesForLanguage(activeSpeechLang),
    [activeSpeechLang],
  );

  const effectiveBrowserVoice = useMemo(
    () =>
      pickBestVoice(
        speechVoices,
        activeSpeechLang,
        isGeminiVoiceId(selectedVoiceUri) || isEdgeVoiceId(selectedVoiceUri)
          ? null
          : selectedVoiceUri,
      ),
    [activeSpeechLang, selectedVoiceUri, speechVoices],
  );

  const effectiveSelectedVoiceId = useMemo(() => {
    if (
      isEdgeVoiceId(selectedVoiceUri) &&
      edgeVoicesForLang.some((v) => v.id === selectedVoiceUri)
    ) {
      return selectedVoiceUri;
    }
    if (
      personalKeyPresent &&
      isGeminiVoiceId(selectedVoiceUri) &&
      GEMINI_TTS_VOICES.some((v) => v.id === selectedVoiceUri)
    ) {
      return selectedVoiceUri;
    }
    if (
      selectedVoiceUri &&
      !isGeminiVoiceId(selectedVoiceUri) &&
      !isEdgeVoiceId(selectedVoiceUri) &&
      availableSpeechVoices.some((v) => v.voiceURI === selectedVoiceUri)
    ) {
      return selectedVoiceUri;
    }
    return personalKeyPresent
      ? GEMINI_TTS_VOICES[0].id
      : edgeVoicesForLang[0]?.id ?? effectiveBrowserVoice?.voiceURI ?? '';
  }, [
    availableSpeechVoices,
    edgeVoicesForLang,
    effectiveBrowserVoice?.voiceURI,
    personalKeyPresent,
    selectedVoiceUri,
  ]);

  const usingGeminiTts = personalKeyPresent && isGeminiVoiceId(effectiveSelectedVoiceId);
  const usingEdgeTts = isEdgeVoiceId(effectiveSelectedVoiceId);
  const activeVoiceId = fallbackBrowserVoiceUri ?? effectiveSelectedVoiceId;
  const activeUsingGeminiTts = personalKeyPresent && isGeminiVoiceId(activeVoiceId);
  const activeUsingEdgeTts = isEdgeVoiceId(activeVoiceId);
  const usingCloudAudio = activeUsingGeminiTts || activeUsingEdgeTts;

  const speakableFullText = useMemo(() => {
    if (!activeNote?.content) return '';
    const lang = activeNote.language === 'en' ? 'en' : 'vi';
    const bodyText = markdownToSpeakableText(activeNote.content, lang);
    return activeNote.title ? `${activeNote.title}. ${bodyText}` : bodyText;
  }, [activeNote?.content, activeNote?.language, activeNote?.title]);

  const speechChunks = useMemo(() => {
    if (!speakableFullText) return [];
    const maxLen = activeUsingGeminiTts
      ? GEMINI_TTS_MAX_CHUNK_CHARS
      : activeUsingEdgeTts
        ? EDGE_TTS_MAX_CHUNK_CHARS
        : BROWSER_TTS_MAX_CHUNK_CHARS;
    return splitSpeechChunks(speakableFullText, maxLen);
  }, [activeUsingEdgeTts, activeUsingGeminiTts, speakableFullText]);

  const stopSpeechPlayback = (resetIndex = false) => {
    speechSessionRef.current += 1;
    geminiAbortRef.current?.abort();
    geminiAbortRef.current = null;
    geminiPrefetchAbortRef.current?.abort();
    geminiPrefetchAbortRef.current = null;
    if (geminiAudioRef.current) {
      geminiAudioRef.current.ontimeupdate = null;
      geminiAudioRef.current.onended = null;
      geminiAudioRef.current.onerror = null;
      geminiAudioRef.current.pause();
      geminiAudioRef.current.src = '';
      geminiAudioRef.current = null;
    }
    if (isSpeechSynthesisSupported()) {
      window.speechSynthesis.cancel();
    }
    setSpeechLoading(false);
    setSpeechStatus('idle');
    if (resetIndex) {
      setSpeechChunkIndex(0);
    }
  };

  useEffect(() => {
    stopSpeechPlayback(false);
    setSpeechError('');
    setFallbackBrowserVoiceUri(null);
    if (activeNote?.id && speechChunks.length > 1) {
      setSpeechChunkIndex(loadNoteAudioProgress(activeNote.id, speechChunks.length));
    } else {
      setSpeechChunkIndex(0);
    }
    for (const blobUrl of geminiCacheRef.current.values()) {
      URL.revokeObjectURL(blobUrl);
    }
    geminiCacheRef.current.clear();
    geminiPendingRef.current.clear();

    return () => {
      speechSessionRef.current += 1;
      geminiAbortRef.current?.abort();
      geminiPrefetchAbortRef.current?.abort();
      if (geminiAudioRef.current) {
        geminiAudioRef.current.pause();
        geminiAudioRef.current.src = '';
        geminiAudioRef.current = null;
      }
      if (isSpeechSynthesisSupported()) {
        window.speechSynthesis.cancel();
      }
      for (const blobUrl of geminiCacheRef.current.values()) {
        URL.revokeObjectURL(blobUrl);
      }
      geminiCacheRef.current.clear();
      geminiPendingRef.current.clear();
    };
  }, [activeNote?.id]);

  const mapChunkIndexToTargetChunks = (
    fromChunks: string[],
    fromIndex: number,
    targetMaxLen: number,
  ): { chunks: string[]; index: number } => {
    const targetChunks = splitSpeechChunks(speakableFullText, targetMaxLen);
    if (targetChunks.length <= 1 || fromIndex <= 0) {
      return { chunks: targetChunks, index: 0 };
    }
    let charOffset = 0;
    for (let i = 0; i < Math.min(fromIndex, fromChunks.length); i += 1) {
      charOffset += fromChunks[i].length + 1;
    }
    let acc = 0;
    for (let i = 0; i < targetChunks.length; i += 1) {
      acc += targetChunks[i].length + 1;
      if (acc > charOffset) {
        return { chunks: targetChunks, index: i };
      }
    }
    return { chunks: targetChunks, index: Math.max(0, targetChunks.length - 1) };
  };

  const getOrFetchCloudAudio = (
    index: number,
    voiceId: string,
    signal: AbortSignal,
    chunksList: string[],
    langCode: 'vi' | 'en',
  ): Promise<string> => {
    const cacheKey = `${activeNote?.id || 'note'}:${voiceId}:${index}`;
    const cached = geminiCacheRef.current.get(cacheKey);
    if (cached) return Promise.resolve(cached);

    const existingPromise = geminiPendingRef.current.get(cacheKey);
    if (existingPromise) return existingPromise;

    const text = chunksList[index] || '';
    const fetchPromise = isGeminiVoiceId(voiceId)
      ? fetchGeminiTtsAudioUrl({
          apiKey: getPersonalGeminiKey(),
          text,
          voiceName: extractGeminiVoiceName(voiceId),
          signal,
        })
      : fetchEdgeTtsAudioUrl({
          text,
          voiceName: extractEdgeVoiceName(voiceId, langCode),
          signal,
        });

    const promise = fetchPromise
      .then((blobUrl) => {
        geminiCacheRef.current.set(cacheKey, blobUrl);
        return blobUrl;
      })
      .finally(() => {
        geminiPendingRef.current.delete(cacheKey);
      });

    geminiPendingRef.current.set(cacheKey, promise);
    return promise;
  };

  const speakChunkAt = (
    index: number,
    rateOverride?: number,
    voiceUriOverride?: string,
    chunksOverride?: string[],
    noticeMessage = '',
  ) => {
    const targetVoiceId = voiceUriOverride ?? effectiveSelectedVoiceId;
    const isGemini = Boolean(getPersonalGeminiKey()) && isGeminiVoiceId(targetVoiceId);
    const isEdge = isEdgeVoiceId(targetVoiceId);
    const activeRate = rateOverride ?? speechRate;
    const activeChunks = chunksOverride ?? speechChunks;
    const langCode: 'vi' | 'en' = activeNote?.language === 'en' ? 'en' : 'vi';

    geminiAbortRef.current?.abort();
    geminiPrefetchAbortRef.current?.abort();
    if (geminiAudioRef.current) {
      geminiAudioRef.current.ontimeupdate = null;
      geminiAudioRef.current.onended = null;
      geminiAudioRef.current.onerror = null;
      geminiAudioRef.current.pause();
      geminiAudioRef.current.src = '';
      geminiAudioRef.current = null;
    }
    if (isSpeechSynthesisSupported()) {
      window.speechSynthesis.cancel();
    }

    const sessionId = ++speechSessionRef.current;
    setSpeechError(noticeMessage);

    if (index < 0 || index >= activeChunks.length) {
      setSpeechLoading(false);
      setSpeechStatus('idle');
      setSpeechChunkIndex(0);
      if (activeNote?.id) clearNoteAudioProgress(activeNote.id);
      return;
    }

    if (activeNote?.id && activeChunks.length > 1) {
      saveNoteAudioProgress(activeNote.id, index, activeChunks.length);
    }

    if (isGemini || isEdge) {
      if (isGemini && !getPersonalGeminiKey()) {
        setSpeechStatus('idle');
        return;
      }
      const ctrl = new AbortController();
      geminiAbortRef.current = ctrl;

      const cacheKey = `${activeNote?.id || 'note'}:${targetVoiceId}:${index}`;
      if (!geminiCacheRef.current.has(cacheKey)) {
        setSpeechLoading(true);
      }
      setSpeechChunkIndex(index);

      void getOrFetchCloudAudio(index, targetVoiceId, ctrl.signal, activeChunks, langCode)
        .then((blobUrl) => {
          if (speechSessionRef.current !== sessionId || ctrl.signal.aborted) return;
          setSpeechLoading(false);

          const audio = new Audio(blobUrl);
          audio.playbackRate = activeRate;
          geminiAudioRef.current = audio;

          let prefetchedNext = false;
          audio.ontimeupdate = () => {
            if (prefetchedNext || speechSessionRef.current !== sessionId) return;
            const nextIdx = index + 1;
            if (nextIdx >= activeChunks.length) return;
            if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
            if (audio.currentTime / audio.duration <= 0.5) return;
            prefetchedNext = true;
            const prefetchCtrl = new AbortController();
            geminiPrefetchAbortRef.current = prefetchCtrl;
            void getOrFetchCloudAudio(
              nextIdx,
              targetVoiceId,
              prefetchCtrl.signal,
              activeChunks,
              langCode,
            ).catch(() => {});
          };

          audio.onended = () => {
            if (speechSessionRef.current !== sessionId) return;
            const nextIdx = index + 1;
            if (nextIdx < activeChunks.length) {
              speakChunkAt(nextIdx, activeRate, targetVoiceId, activeChunks);
            } else {
              setSpeechStatus('idle');
              setSpeechChunkIndex(0);
              if (activeNote?.id) clearNoteAudioProgress(activeNote.id);
            }
          };

          audio.onerror = () => {
            if (speechSessionRef.current !== sessionId) return;
            setSpeechStatus('idle');
            setSpeechError('Không thể phát đoạn audio này.');
          };

          setSpeechStatus('playing');
          void audio.play().catch(() => {
            if (speechSessionRef.current === sessionId) {
              setSpeechStatus('idle');
            }
          });
        })
        .catch((err) => {
          if (ctrl.signal.aborted || speechSessionRef.current !== sessionId) return;
          setSpeechLoading(false);

          if (isGemini && isGeminiQuotaError(err)) {
            const fallbackEdgeId = getEdgeVoicesForLanguage(langCode)[0]?.id;
            if (fallbackEdgeId) {
              const mapped = mapChunkIndexToTargetChunks(
                activeChunks,
                index,
                EDGE_TTS_MAX_CHUNK_CHARS,
              );
              setFallbackBrowserVoiceUri(null);
              setSelectedVoiceUri(fallbackEdgeId);
              speakChunkAt(
                mapped.index,
                activeRate,
                fallbackEdgeId,
                mapped.chunks,
                'Gemini TTS đã hết lượt miễn phí — đã tự chuyển sang giọng AI miễn phí.',
              );
              return;
            }
          }

          const errDetail =
            err instanceof Error && err.message ? err.message.trim().slice(0, 120) : '';

          if (isSpeechSynthesisSupported()) {
            const fallbackBrowserVoice = pickBestVoice(speechVoices, langCode);
            const fallbackUri = fallbackBrowserVoice?.voiceURI ?? '';
            const mapped = mapChunkIndexToTargetChunks(
              activeChunks,
              index,
              BROWSER_TTS_MAX_CHUNK_CHARS,
            );
            setFallbackBrowserVoiceUri(fallbackUri);
            speakChunkAt(
              mapped.index,
              activeRate,
              fallbackUri,
              mapped.chunks,
              isGemini && isGeminiQuotaError(err)
                ? 'Gemini TTS đã hết lượt miễn phí — đang tạm đọc bằng giọng trình duyệt.'
                : errDetail
                  ? `Không kết nối được giọng AI (${errDetail}) — đang tạm đọc bằng giọng trình duyệt.`
                  : 'Không kết nối được giọng AI — đang tạm đọc bằng giọng trình duyệt.',
            );
            return;
          }

          setSpeechStatus('idle');
          setSpeechError(
            isGemini && isGeminiQuotaError(err)
              ? 'Gemini TTS đã hết lượt miễn phí hôm nay.'
              : errDetail
                ? `Không thể tạo giọng AI lúc này (${errDetail}).`
                : 'Không thể tạo giọng AI lúc này. Vui lòng thử lại sau.',
          );
        });
      return;
    }

    if (!isSpeechSynthesisSupported()) return;
    const utter = new SpeechSynthesisUtterance(activeChunks[index]);
    utter.lang = langCode === 'en' ? 'en-US' : 'vi-VN';
    utter.rate = activeRate;
    utter.pitch = 1.0;
    const voices = window.speechSynthesis.getVoices();
    const bestVoice = pickBestVoice(
      voices.length > 0 ? voices : speechVoices,
      langCode,
      targetVoiceId,
    );
    if (bestVoice) utter.voice = bestVoice;

    utter.onend = () => {
      if (speechSessionRef.current !== sessionId) return;
      const nextIdx = index + 1;
      if (nextIdx < activeChunks.length) {
        speakChunkAt(nextIdx, activeRate, targetVoiceId, activeChunks);
      } else {
        setSpeechStatus('idle');
        setSpeechChunkIndex(0);
        if (activeNote?.id) clearNoteAudioProgress(activeNote.id);
      }
    };

    utter.onerror = () => {
      if (speechSessionRef.current !== sessionId) return;
      setSpeechStatus('idle');
    };

    setSpeechChunkIndex(index);
    setSpeechStatus('playing');
    window.speechSynthesis.speak(utter);
  };

  const handleChangeSpeechVoice = (nextUri: string) => {
    setFallbackBrowserVoiceUri(null);
    setSelectedVoiceUri(nextUri);
    try {
      localStorage.setItem(`hnue_quiz_speech_voice:${activeSpeechLang}`, nextUri);
    } catch {
      // ignore
    }
    if (speechStatus !== 'idle' || speechLoading) {
      const targetMaxLen = isGeminiVoiceId(nextUri)
        ? GEMINI_TTS_MAX_CHUNK_CHARS
        : isEdgeVoiceId(nextUri)
          ? EDGE_TTS_MAX_CHUNK_CHARS
          : BROWSER_TTS_MAX_CHUNK_CHARS;
      const mapped = mapChunkIndexToTargetChunks(speechChunks, speechChunkIndex, targetMaxLen);
      speakChunkAt(mapped.index, undefined, nextUri, mapped.chunks);
    }
  };

  const handleRetryAiVoice = () => {
    const aiVoiceId = effectiveSelectedVoiceId;
    if (!aiVoiceId) return;
    setFallbackBrowserVoiceUri(null);
    setSpeechError('');
    const targetMaxLen = isGeminiVoiceId(aiVoiceId)
      ? GEMINI_TTS_MAX_CHUNK_CHARS
      : isEdgeVoiceId(aiVoiceId)
        ? EDGE_TTS_MAX_CHUNK_CHARS
        : BROWSER_TTS_MAX_CHUNK_CHARS;
    const mapped = mapChunkIndexToTargetChunks(speechChunks, speechChunkIndex, targetMaxLen);
    speakChunkAt(mapped.index, speechRate, aiVoiceId, mapped.chunks);
  };

  const handleToggleSpeechPlay = () => {
    if (speechChunks.length === 0) return;
    if (speechStatus === 'idle') {
      if (!speechLoading) {
        if (fallbackBrowserVoiceUri !== null) {
          handleRetryAiVoice();
          return;
        }
        const startIdx =
          speechChunkIndex > 0 && speechChunkIndex < speechChunks.length ? speechChunkIndex : 0;
        speakChunkAt(startIdx);
      }
    } else if (speechStatus === 'playing') {
      if (usingCloudAudio && geminiAudioRef.current) {
        geminiAudioRef.current.pause();
      } else if (speechSupported) {
        window.speechSynthesis.pause();
      }
      setSpeechStatus('paused');
    } else {
      if (usingCloudAudio && geminiAudioRef.current) {
        void geminiAudioRef.current.play();
      } else if (speechSupported) {
        window.speechSynthesis.resume();
      }
      setSpeechStatus('playing');
    }
  };

  const handleRestartSpeech = () => {
    if (speechChunks.length === 0) return;
    if (activeNote?.id) clearNoteAudioProgress(activeNote.id);
    if (fallbackBrowserVoiceUri !== null) {
      setFallbackBrowserVoiceUri(null);
      setSpeechError('');
      const targetMaxLen = usingGeminiTts
        ? GEMINI_TTS_MAX_CHUNK_CHARS
        : usingEdgeTts
          ? EDGE_TTS_MAX_CHUNK_CHARS
          : BROWSER_TTS_MAX_CHUNK_CHARS;
      const targetChunks = splitSpeechChunks(speakableFullText, targetMaxLen);
      speakChunkAt(0, speechRate, effectiveSelectedVoiceId, targetChunks);
      return;
    }
    speakChunkAt(0);
  };

  const handleCycleSpeechRate = () => {
    const rates = [0.8, 1.0, 1.25, 1.5];
    const currentIdx = rates.indexOf(speechRate);
    const nextRate = rates[(currentIdx + 1) % rates.length];
    setSpeechRate(nextRate);
    if (usingCloudAudio && geminiAudioRef.current) {
      geminiAudioRef.current.playbackRate = nextRate;
    } else if (speechStatus === 'playing') {
      speakChunkAt(speechChunkIndex, nextRate);
    }
  };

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
      setMobileListOpen(false);
      requestAnimationFrame(() => {
        setTimeout(() => {
          document.getElementById('note-reader-panel')?.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
          });
        }, 40);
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
    language: noteLanguage,
    textContent: combinedTextContent,
    attachedFileNames: binaryFiles.map((f) => f.name),
  });

  const applyDefaultLanguageForCourse = (targetCourseId?: string) => {
    const targetCourse = courses.find((c) => c.id === targetCourseId);
    setNoteLanguage(
      targetCourse &&
        isEnglish1To5CourseContext({
          courseCode: targetCourse.code,
          courseName: targetCourse.name,
        })
        ? 'en'
        : 'vi',
    );
  };

  const resetComposerForm = (defaultCourseId?: string) => {
    setEditingNoteId(null);
    setComposerTab('ai');
    setEditorLayout('split');
    setTitle('');
    setSummary('');
    setContent(DEFAULT_NOTE_TEMPLATE);
    setAiTopic('');
    setSourceText('');
    setUploadedFiles([]);
    setAiStatus('');
    setAiError('');
    if (defaultCourseId) setCourseId(defaultCourseId);
    applyDefaultLanguageForCourse(defaultCourseId || courseId);
  };

  useEffect(() => {
    if (!composing || editingNoteId) return;
    const hasMeaningfulContent =
      Boolean(title.trim()) ||
      Boolean(summary.trim()) ||
      (Boolean(content.trim()) && content !== DEFAULT_NOTE_TEMPLATE);
    if (!hasMeaningfulContent) return;

    const timer = window.setTimeout(() => {
      saveNoteComposerDraft({
        courseId,
        title,
        summary,
        content,
        updatedAt: Date.now(),
      });
      setHasLocalDraft(true);
    }, 400);

    return () => window.clearTimeout(timer);
  }, [composing, editingNoteId, courseId, title, summary, content]);

  const handleClearDraft = () => {
    clearNoteComposerDraft();
    setHasLocalDraft(false);
    const defaultCid = selectedCourseId !== 'all' ? selectedCourseId : courses[0]?.id || courseId;
    resetComposerForm(defaultCid);
  };

  const handleToggleNewComposer = () => {
    if (composing) {
      setComposing(false);
      setEditingNoteId(null);
      return;
    }
    const defaultCid = selectedCourseId !== 'all' ? selectedCourseId : courses[0]?.id || courseId;
    const draft = loadNoteComposerDraft();
    if (draft && (draft.title.trim() || draft.summary.trim() || draft.content.trim())) {
      resetComposerForm(draft.courseId || defaultCid);
      setTitle(draft.title);
      setSummary(draft.summary);
      setContent(draft.content || DEFAULT_NOTE_TEMPLATE);
      setHasLocalDraft(true);
      if (draft.content.trim() && draft.content !== DEFAULT_NOTE_TEMPLATE) {
        setComposerTab('manual');
        setEditorLayout('split');
      }
    } else {
      resetComposerForm(defaultCid);
    }
    setComposing(true);
  };

  const handleStartEditNote = async (note: StudyNote) => {
    const hydrated = await ensureNoteContent(note, { forceDirect: true });
    setEditingNoteId(hydrated.id);
    setEditingNoteAuthorId(hydrated.author_id ?? null);
    setAdminEditNote('');
    setCourseId(hydrated.course_id || courses[0]?.id || '');
    setTitle(hydrated.title);
    setSummary(hydrated.summary || '');
    setContent(hydrated.content);
    setNoteLanguage(hydrated.language === 'en' ? 'en' : 'vi');
    setComposerTab('manual');
    setEditorLayout('split');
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
        language: noteLanguage,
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
      setEditorLayout('split');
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
      if (isCfPrimaryActive()) {
        try {
          const updated = await cfContent.saveStudyNote({
            id: editingNoteId,
            course_id: courseId,
            title: cleanTitle,
            summary: cleanSummary,
            content: cleanContent,
            language: noteLanguage,
          });
          setSaving(false);
          if (isAdminEditingOtherNote && user?.id) {
            await sendAdminEditNotification({
              ownerId: editingNoteAuthorId,
              adminUserId: user.id,
              targetType: 'study_note',
              targetId: updated.id,
              targetTitle: cleanTitle,
              editNote: adminEditNote,
            });
          }
          noteContentCacheRef.current.set(updated.id, updated.content);
          setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
          setActiveNote(updated);
          invalidateCache('notes:');
          invalidateCache('courses:material-counts');
          setComposing(false);
          setEditingNoteAuthorId(null);
          setAdminEditNote('');
          resetComposerForm();
        } catch (err) {
          setSaving(false);
          setAiError(err instanceof Error ? err.message : 'Không thể lưu bài tóm tắt.');
        }
        return;
      }

      const { data, error } = await supabase
        .from('study_notes')
        .update({
          course_id: courseId,
          title: cleanTitle,
          summary: cleanSummary,
          content: cleanContent,
          language: noteLanguage,
          updated_at: new Date().toISOString(),
        })
        .eq('id', editingNoteId)
        .select('*, course:courses(*), author:profiles(id, full_name, student_class, school)')
        .single();

      setSaving(false);
      if (!error && data) {
        const updated = data as StudyNote;
        if (isAdminEditingOtherNote && user?.id) {
          await sendAdminEditNotification({
            ownerId: editingNoteAuthorId,
            adminUserId: user.id,
            targetType: 'study_note',
            targetId: updated.id,
            targetTitle: cleanTitle,
            editNote: adminEditNote,
          });
        }
        noteContentCacheRef.current.set(updated.id, updated.content);
        setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
        setActiveNote(updated);
        invalidateCache('notes:');
        invalidateCache('courses:material-counts');
        syncRecordToD1('study_notes', updated.id);
        setComposing(false);
        setEditingNoteAuthorId(null);
        setAdminEditNote('');
        resetComposerForm();
      } else if (error) {
        setAiError(error.message);
      }
      return;
    }

    if (isCfPrimaryActive()) {
      try {
        const created = await cfContent.saveStudyNote({
          course_id: courseId,
          title: cleanTitle,
          summary: cleanSummary,
          content: cleanContent,
          language: noteLanguage,
        });
        setSaving(false);
        noteContentCacheRef.current.set(created.id, created.content);
        setNotes((prev) => [created, ...prev]);
        setActiveNote(created);
        invalidateCache('notes:');
        clearNoteComposerDraft();
        setHasLocalDraft(false);
        setComposing(false);
        resetComposerForm();
      } catch (err) {
        setSaving(false);
        setAiError(err instanceof Error ? err.message : 'Không thể tạo bài tóm tắt.');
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
        language: noteLanguage,
        author_id: user.id,
        is_official: false,
      })
      .select('*, course:courses(*), author:profiles(id, full_name, student_class, school)')
      .single();

    setSaving(false);
    if (!error && data) {
      const created = data as StudyNote;
      noteContentCacheRef.current.set(created.id, created.content);
      setNotes((prev) => [created, ...prev]);
      setActiveNote(created);
      invalidateCache('notes:');
      syncRecordToD1('study_notes', created.id);
      clearNoteComposerDraft();
      setHasLocalDraft(false);
      setComposing(false);
      resetComposerForm();
    } else if (error) {
      setAiError(error.message);
    }
  };

  const handleDeleteNote = async (id: string) => {
    if (!window.confirm('Xóa bài tóm tắt này?')) return;
    let deletedOk = false;
    if (isCfPrimaryActive()) {
      try {
        await cfContent.deleteStudyNote(id);
        deletedOk = true;
      } catch {
        deletedOk = false;
      }
    } else {
      const { error } = await supabase.from('study_notes').delete().eq('id', id);
      deletedOk = !error;
      if (deletedOk) syncRecordToD1('study_notes', id);
    }
    if (deletedOk) {
      setNotes((prev) => prev.filter((n) => n.id !== id));
      invalidateCache('notes:');
      invalidateCache('courses:material-counts');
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
      printMode: 'note',
      onBefore: () => setPreparingPrint(true),
      onAfter: () => setPreparingPrint(false),
    });
  };

  const printSchoolLabel = (
    activeNote?.language === 'en'
      ? 'HNUE QUIZ • COMMUNITY NOTES'
      : 'HNUE QUIZ • ÔN THI CỘNG ĐỒNG'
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
    <div
      className={
        embedded
          ? 'space-y-4 print:hidden'
          : 'mx-auto max-w-7xl space-y-6 px-4 py-8 print:hidden sm:px-6'
      }
    >
      {embedded ? (
        user && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <KeyRound
                className={`h-4 w-4 ${personalKeyPresent ? 'text-emerald-500' : 'text-indigo-500'}`}
              />
              <span>{personalKeyPresent ? 'Đang dùng Key cá nhân' : 'Đang dùng AI chung'}</span>
            </div>
            <button
              type="button"
              onClick={handleToggleNewComposer}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
            >
              {composing ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {composing ? 'Đóng trình soạn' : 'Chia sẻ / AI tóm tắt mới'}
            </button>
          </div>
        )
      ) : (
        <>
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h1 className="font-editorial flex items-center gap-2 text-2xl font-bold text-slate-900 sm:text-3xl dark:text-white">
                <Sparkles className="h-6 w-6 shrink-0 text-indigo-500" />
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
        </>
      )}

      {composing && user && (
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
          onCancelEdit={() => {
            setComposing(false);
            setEditingNoteAuthorId(null);
            setAdminEditNote('');
            resetComposerForm();
          }}
          courses={courses}
          courseId={courseId}
          setCourseId={(nextCid) => {
            setCourseId(nextCid);
            if (!editingNoteId) {
              applyDefaultLanguageForCourse(nextCid);
            }
          }}
          title={title}
          setTitle={setTitle}
          summary={summary}
          setSummary={setSummary}
          content={content}
          setContent={setContent}
          language={noteLanguage}
          setLanguage={setNoteLanguage}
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
          onClearDraft={handleClearDraft}
        />
        </div>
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
            {activeNote && !mobileListOpen && (
              <button
                type="button"
                onClick={() => setMobileListOpen(true)}
                className="flex w-full items-center justify-between gap-2 rounded-2xl border border-indigo-200/80 bg-indigo-50/70 px-3.5 py-2.5 text-left text-xs font-bold text-indigo-700 shadow-2xs transition hover:bg-indigo-100/70 lg:hidden dark:border-indigo-800/60 dark:bg-indigo-950/40 dark:text-indigo-200"
              >
                <span className="truncate">
                  📚 Đổi bài khác ({filteredNotes.length} bài) • {activeNote.title}
                </span>
                <ChevronDown className="h-4 w-4 shrink-0" />
              </button>
            )}

            <div className={`${activeNote && !mobileListOpen ? 'hidden lg:block' : 'block'} space-y-3`}>
              {activeNote && mobileListOpen && (
                <div className="flex items-center justify-between lg:hidden">
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                    Chọn bài lý thuyết ({filteredNotes.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobileListOpen(false)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    Thu gọn <X className="h-3 w-3" />
                  </button>
                </div>
              )}
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  aiSearchMode
                    ? 'Mô tả kiến thức cần tìm lý thuyết bằng AI...'
                    : 'Tìm kiếm nhanh tiêu đề, nội dung...'
                }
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

            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={() => setAiSearchMode((v) => !v)}
                aria-pressed={aiSearchMode}
                className={`hnue-spring-btn inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition ${
                  aiSearchMode
                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                    : 'border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300'
                }`}
              >
                <Sparkles className="h-3 w-3" /> ✨ Tìm theo ý AI
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { value: 'all' as const, label: 'Tất cả' },
                  { value: 'vi' as const, label: 'Tiếng Việt' },
                  { value: 'en' as const, label: '🌐 Tiếng Anh' },
                ] as const
              ).map((opt) => {
                const active = languageFilter === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setLanguageFilter(opt.value)}
                    className={`rounded-xl border px-2.5 py-1 text-[11px] font-bold transition ${
                      active
                        ? opt.value === 'en'
                          ? 'border-sky-500 bg-sky-600 text-white shadow-xs'
                          : 'border-indigo-500 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {aiSearchMode ? (
              <SemanticSearchPanel
                query={searchQuery}
                loading={semanticNoteSearch.loading}
                error={semanticNoteSearch.error}
                results={semanticNoteSearch.results}
                unavailable={semanticNoteSearch.unavailable}
                onSelectNote={(noteId) => {
                  const found = notes.find((n) => n.id === noteId);
                  if (found) {
                    handleSelectNote(found, true);
                  } else {
                    navigate(`/notes/${noteId}`);
                  }
                }}
                onDisableAiSearch={() => setAiSearchMode(false)}
              />
            ) : loading ? (
              <div className="h-40 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
            ) : filteredNotes.length === 0 ? (
              <div className="space-y-3 rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
                <p>
                  {searchQuery
                    ? 'Không tìm thấy bài tóm tắt phù hợp.'
                    : 'Chưa có tài liệu tóm tắt nào cho mục này.'}
                </p>
                {searchQuery.trim().length >= 3 && (
                  <button
                    type="button"
                    onClick={() => setAiSearchMode(true)}
                    className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:brightness-105"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Không thấy từ khóa khớp? Tìm theo ý nghĩa bằng AI ✨
                  </button>
                )}
              </div>
            ) : (
              <div className="max-h-[42vh] space-y-2.5 overflow-y-auto pr-1 lg:max-h-none lg:overflow-visible lg:pr-0">
              {filteredNotes.map((note) => (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => handleSelectNote(note, true)}
                  className={`hnue-glass-card hnue-spotlight-card w-full rounded-2xl border p-4 text-left ${
                    activeNote?.id === note.id
                      ? 'border-indigo-500 bg-indigo-50/70 shadow-sm dark:border-indigo-500 dark:bg-indigo-950/30'
                      : 'border-slate-200 bg-white/95 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/95'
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
                    <div className="flex shrink-0 items-center gap-1">
                      {note.language === 'en' && (
                        <span
                          title="Bài viết Tiếng Anh học thuật (hệ K / EMI)"
                          className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 font-bold text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300"
                        >
                          🌐 EN
                        </span>
                      )}
                      {note.is_official && (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                          Chuẩn HNUE
                        </span>
                      )}
                    </div>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{note.title}</h3>
                  {note.summary && (
                    <div className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                      <MathChemRenderer content={note.summary} />
                    </div>
                  )}
                </button>
              ))}
              </div>
            )}
            </div>
          </div>
        )}

        <div
          id="note-reader-panel"
          className={`min-w-0 scroll-mt-20 ${focusReadingMode ? 'lg:col-span-12' : 'lg:col-span-8'}`}
        >
          {filteredNotes.length > 1 && (
            <div className="mb-3 flex items-center gap-2 lg:hidden">
              <span className="shrink-0 text-xs font-bold text-slate-500">Chuyển bài:</span>
              <div className="min-w-0 flex-1">
                <SearchableCombobox
                  value={
                    activeNote
                      ? `${activeNote.course?.code ? `[${activeNote.course.code}] ` : ''}${activeNote.title}`
                      : ''
                  }
                  onChange={(label) => {
                    const found = filteredNotes.find(
                      (n) => `${n.course?.code ? `[${n.course.code}] ` : ''}${n.title}` === label,
                    );
                    if (found) handleSelectNote(found, false);
                  }}
                  options={filteredNotes.map((n) => ({
                    name: `${n.course?.code ? `[${n.course.code}] ` : ''}${n.title}`,
                    abbr: n.course?.code || undefined,
                  }))}
                  placeholder="Chọn bài lý thuyết..."
                  searchPlaceholder="Tìm bài lý thuyết..."
                  hideAnonymous
                  allowClear={false}
                  triggerClassName="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white py-2 pl-3 pr-8 text-left text-xs font-semibold text-slate-800 outline-none transition focus:border-indigo-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 love:border-pink-200 love:bg-white love:text-rose-950"
                />
              </div>
            </div>
          )}

          {activeNote ? (
            <article className="hnue-glass-surface hnue-spotlight-card min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900/95">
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
                    {activeNote.language === 'en' && (
                      <span
                        title="Bài viết Tiếng Anh học thuật (hệ K / EMI)"
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300"
                      >
                        🌐 EN • Tiếng Anh
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <Clock className="h-3 w-3" /> ~{readingTimeMinutes} phút đọc
                    </span>
                  </div>
                  <h2 className="font-editorial mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
                    {activeNote.title}
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Sưu tầm &amp; Tổng hợp:{' '}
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

                  {speechChunks.length > 0 && (
                    <div className="inline-flex flex-wrap items-center gap-1.5">
                      <div className="inline-flex items-center overflow-hidden rounded-xl border border-indigo-200 bg-indigo-50/80 dark:border-indigo-800/70 dark:bg-indigo-950/50">
                        <button
                          type="button"
                          onClick={handleToggleSpeechPlay}
                          disabled={speechLoading}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-70 dark:text-indigo-200 dark:hover:bg-indigo-900/60"
                          title={
                            speechLoading
                              ? 'Đang tạo giọng AI...'
                              : speechStatus === 'playing'
                                ? 'Tạm dừng đọc'
                                : speechStatus === 'paused'
                                  ? 'Tiếp tục đọc'
                                  : 'Đọc thành tiếng bài lý thuyết'
                          }
                        >
                          {speechLoading ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Đang tạo giọng AI...
                            </>
                          ) : speechStatus === 'playing' ? (
                            <>
                              <Pause className="h-3.5 w-3.5" /> Tạm dừng
                            </>
                          ) : speechStatus === 'paused' ? (
                            <>
                              <Play className="h-3.5 w-3.5" /> Tiếp tục
                            </>
                          ) : speechChunkIndex > 0 && speechChunkIndex < speechChunks.length ? (
                            <>
                              <Play className="h-3.5 w-3.5" /> Nghe tiếp (Đoạn {speechChunkIndex + 1}/
                              {speechChunks.length})
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-3.5 w-3.5" /> Nghe bài
                            </>
                          )}
                        </button>

                        {speechChunkIndex > 0 && (
                          <button
                            type="button"
                            onClick={handleRestartSpeech}
                            className="inline-flex items-center gap-1 border-l border-indigo-200 px-2.5 py-2 text-[11px] font-bold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800/70 dark:text-indigo-200 dark:hover:bg-indigo-900/60"
                            title="Nghe lại từ đoạn 1"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Từ đầu</span>
                          </button>
                        )}

                        {(speechStatus !== 'idle' || speechLoading) && (
                          <>
                            <button
                              type="button"
                              onClick={() => stopSpeechPlayback(false)}
                              className="border-l border-indigo-200 px-2.5 py-2 text-xs font-bold text-rose-600 transition hover:bg-rose-50 dark:border-indigo-800/70 dark:text-rose-300 dark:hover:bg-rose-950/50"
                              title="Dừng đọc"
                              aria-label="Dừng đọc"
                            >
                              <Square className="h-3.5 w-3.5 fill-current" />
                            </button>
                            <span className="border-l border-indigo-200 px-2.5 py-2 text-[11px] font-semibold text-indigo-700 dark:border-indigo-800/70 dark:text-indigo-300">
                              Đoạn {speechChunkIndex + 1}/{speechChunks.length}
                            </span>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={handleCycleSpeechRate}
                          className="border-l border-indigo-200 px-2.5 py-2 text-[11px] font-extrabold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800/70 dark:text-indigo-200 dark:hover:bg-indigo-900/60"
                          title="Đổi tốc độ đọc"
                        >
                          {speechRate === 1 ? '1.0×' : `${speechRate}×`}
                        </button>

                        {(edgeVoicesForLang.length > 0 || personalKeyPresent || availableSpeechVoices.length > 0) && (
                          <select
                            aria-label="Chọn giọng đọc"
                            title="Chọn giọng đọc"
                            value={effectiveSelectedVoiceId}
                            onChange={(e) => handleChangeSpeechVoice(e.target.value)}
                            className="max-w-[185px] truncate border-l border-indigo-200 bg-transparent px-2 py-2 text-[11px] font-semibold text-indigo-700 outline-none hover:bg-indigo-100/70 dark:border-indigo-800/70 dark:text-indigo-200 dark:hover:bg-indigo-900/60 [&>option]:bg-white [&>option]:text-slate-900 [&>optgroup]:bg-white [&>optgroup]:text-slate-500 dark:[&>option]:bg-slate-900 dark:[&>option]:text-slate-100 dark:[&>optgroup]:bg-slate-900"
                          >
                            {edgeVoicesForLang.length > 0 && (
                              <optgroup label="🎙️ Giọng AI Miễn phí (Khuyên dùng)">
                                {edgeVoicesForLang.map((ev) => (
                                  <option key={ev.id} value={ev.id}>
                                    {ev.label}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {personalKeyPresent && (
                              <optgroup label="✨ Giọng AI (Gemini TTS)">
                                {GEMINI_TTS_VOICES.map((gv) => (
                                  <option key={gv.id} value={gv.id}>
                                    {gv.label}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {availableSpeechVoices.length > 0 && (
                              <optgroup label="Giọng trình duyệt (Offline)">
                                {availableSpeechVoices.map((v) => (
                                  <option key={v.voiceURI} value={v.voiceURI}>
                                    {formatVoiceDisplayName(v)}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        )}
                      </div>

                      {speechError && (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                            {speechError}
                          </span>
                          {(usingEdgeTts || usingGeminiTts) && (
                            <button
                              type="button"
                              onClick={handleRetryAiVoice}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-300/80 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 transition hover:bg-amber-100 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900/60"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Thử lại giọng AI
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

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
                  {isAdmin && activeNote.author_id !== user?.id && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleStartEditNote(activeNote)}
                        className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200"
                        title="Sửa bài lý thuyết với quyền Admin"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Sửa (Admin)
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteNote(activeNote.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
                        title="Xóa bài lý thuyết với quyền Admin"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Xóa (Admin)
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
                {loadingNoteContent && !activeNote.content ? (
                  <div className="space-y-3 py-4">
                    <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-4 w-full animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-4 w-5/6 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-4 w-2/3 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                  </div>
                ) : (
                  <MathChemRenderer content={activeNote.content} />
                )}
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
