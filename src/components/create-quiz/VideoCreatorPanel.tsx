import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ExternalLink,
  History,
  Loader2,
  Play,
  PlayCircle,
  RefreshCw,
  Save,
  ShieldCheck,
  Tv,
  Video,
} from 'lucide-react';
import { DEFAULT_ADMIN_EDIT_NOTE, isAdminEmail, sendAdminEditNotification } from '../../lib/admin';
import { useAuth } from '../../lib/auth';
import { invalidateCache } from '../../lib/cache';
import { cfContent, isCfPrimaryActive } from '../../lib/cfDataApi';
import { isThptCourseContext } from '../../lib/courses';
import {
  GRADE_LEVEL_OPTIONS,
  normalizeGradeLevel,
} from '../../lib/studyTrack';
import {
  PUBLIC_CACHE_URL,
  fetchFromR2Cdn,
  markR2CatalogJustUpdated,
  supabase,
  syncRecordToD1,
} from '../../lib/supabase';
import { normalizeVietnamese } from '../../lib/vietnamese';
import {
  composeVideoStudyNoteContent,
  extractYouTubeVideoId,
  getYouTubeEmbedUrl,
  getYouTubeThumbnailUrl,
  parseVideoStudyNote,
} from '../../lib/videoNotes';
import type { Course, GradeLevel, StudyNote } from '../../types/database';
import { CustomSelect, type CustomSelectOption } from '../CustomSelect';
import { LiquidSegmentedTabs } from '../LiquidSegmentedTabs';

export type CreatorMode = 'quiz' | 'note' | 'video';

interface YoutubeOembedResult {
  title?: string;
  author_name?: string;
}

function inferThptGradeFromVideoTitle(rawTitle: string): GradeLevel | null {
  const norm = normalizeVietnamese(rawTitle);
  if (!norm) return null;
  if (
    /\b(?:thptqg|thpt quoc gia|tot nghiep thpt|on thi thpt|de minh hoa|luyen de thpt)\b/.test(
      norm,
    )
  ) {
    return 'thptqg';
  }
  if (
    /\b(?:lop|khoi|toan|van|ngu van|ly|vat ly|vat li|hoa|hoa hoc|sinh|su|lich su|dia|dia li|dia ly|anh|tieng anh|tin|tin hoc|gdktpl|cong nghe)\s*12\b/.test(
      norm,
    ) ||
    (/\b12\b/.test(norm) && !/\b12\s*(?:phut|giay|gio|cau|diem|de)\b/.test(norm))
  ) {
    return '12';
  }
  if (
    /\b(?:lop|khoi|toan|van|ngu van|ly|vat ly|vat li|hoa|hoa hoc|sinh|su|lich su|dia|dia li|dia ly|anh|tieng anh|tin|tin hoc|gdktpl|cong nghe)\s*11\b/.test(
      norm,
    ) ||
    (/\b11\b/.test(norm) && !/\b11\s*(?:phut|giay|gio|cau|diem|de)\b/.test(norm))
  ) {
    return '11';
  }
  if (
    /\b(?:lop|khoi|toan|van|ngu van|ly|vat ly|vat li|hoa|hoa hoc|sinh|su|lich su|dia|dia li|dia ly|anh|tieng anh|tin|tin hoc|gdktpl|cong nghe)\s*10\b/.test(
      norm,
    ) ||
    (/\b10\b/.test(norm) && !/\b10\s*(?:phut|giay|gio|cau|diem|de)\b|\btop\s*10\b/.test(norm))
  ) {
    return '10';
  }
  return null;
}

interface VideoCreatorPanelProps {
  creatorMode: CreatorMode;
  onSwitchCreatorMode: (nextMode: CreatorMode) => void;
  urlNoteId: string | null;
  urlCourseId: string;
  fallbackCourseId: string;
  courses: Course[];
  recentCourses?: Course[];
  onRecordRecentCourse?: (cid: string) => void;
  onBusyChange?: (busy: boolean) => void;
}

export const VideoCreatorPanel: React.FC<VideoCreatorPanelProps> = ({
  creatorMode,
  onSwitchCreatorMode,
  urlNoteId,
  urlCourseId,
  fallbackCourseId,
  courses,
  recentCourses = [],
  onRecordRecentCourse,
  onBusyChange,
}) => {
  const { user } = useAuth();
  const isAdmin = isAdminEmail(user?.email);
  const navigate = useNavigate();

  const [editingNoteId, setEditingNoteId] = useState<string | null>(urlNoteId);
  const [editingAuthorId, setEditingAuthorId] = useState<string | null>(null);
  const [loadingNote, setLoadingNote] = useState<boolean>(Boolean(urlNoteId));
  const [courseId, setCourseId] = useState<string>(urlCourseId || fallbackCourseId || '');
  const [gradeLevel, setGradeLevel] = useState<GradeLevel>('thptqg');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [title, setTitle] = useState('');
  const [channelName, setChannelName] = useState('');
  const [notesMarkdown, setNotesMarkdown] = useState('');
  const [adminEditNote, setAdminEditNote] = useState('');
  const [showLiveEmbedPreview, setShowLiveEmbedPreview] = useState(false);
  const [fetchingMeta, setFetchingMeta] = useState(false);
  const [metaHint, setMetaHint] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const titleRef = useRef(title);
  titleRef.current = title;
  const channelNameRef = useRef(channelName);
  channelNameRef.current = channelName;
  const autoFilledTitleRef = useRef('');
  const autoFilledChannelRef = useRef('');
  const gradeTouchedRef = useRef(Boolean(urlNoteId));
  const initialEditVideoIdRef = useRef<string | null>(null);
  const metaAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    onBusyChange?.(saving);
    return () => onBusyChange?.(false);
  }, [saving, onBusyChange]);

  useEffect(() => {
    if (urlNoteId) return;
    if (!courseId && courses.length > 0) {
      const target =
        urlCourseId && courses.some((c) => c.id === urlCourseId)
          ? urlCourseId
          : fallbackCourseId && courses.some((c) => c.id === fallbackCourseId)
            ? fallbackCourseId
            : courses[0].id;
      setCourseId(target);
    }
  }, [urlNoteId, courseId, courses, urlCourseId, fallbackCourseId]);

  useEffect(() => {
    if (!urlNoteId) {
      setEditingNoteId(null);
      setEditingAuthorId(null);
      setLoadingNote(false);
      return;
    }

    let active = true;
    setLoadingNote(true);
    setErrorMsg('');

    void (async () => {
      try {
        let fetched: StudyNote | null = null;
        if (isCfPrimaryActive()) {
          fetched = await fetchFromR2Cdn<StudyNote>(`notes/${urlNoteId}.json`).catch(() => null);
          if (!fetched) {
            const list = await fetchFromR2Cdn<StudyNote[]>('catalog/study_notes.json').catch(
              () => null,
            );
            fetched = Array.isArray(list) ? list.find((n) => n.id === urlNoteId) ?? null : null;
          }
        }
        if (!fetched || !fetched.content) {
          const { data } = await supabase
            .from('study_notes')
            .select('*, course:courses(*), author:profiles(id, full_name, student_class, school, avatar_url)')
            .eq('id', urlNoteId)
            .single();
          if (data) fetched = data as StudyNote;
        }
        if (!active) return;
        if (!fetched) {
          setErrorMsg('Không tìm thấy video để chỉnh sửa.');
          setLoadingNote(false);
          return;
        }

        const parsed = parseVideoStudyNote(fetched);
        initialEditVideoIdRef.current = parsed.youtubeId || null;
        gradeTouchedRef.current = true;
        setEditingNoteId(fetched.id);
        setEditingAuthorId(fetched.author_id ?? null);
        setCourseId(fetched.course_id || courses[0]?.id || '');
        setGradeLevel(normalizeGradeLevel(fetched.grade_level) ?? 'thptqg');
        setTitle(fetched.title || '');
        setYoutubeUrl(
          parsed.youtubeUrl ||
            (parsed.youtubeId ? `https://www.youtube.com/watch?v=${parsed.youtubeId}` : ''),
        );
        setChannelName(parsed.channelName || '');
        setNotesMarkdown(parsed.cleanMarkdown || fetched.summary || '');
      } catch (err) {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Không thể tải video để chỉnh sửa.');
        }
      } finally {
        if (active) setLoadingNote(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [urlNoteId]);

  const parsedYoutubeId = useMemo(() => extractYouTubeVideoId(youtubeUrl), [youtubeUrl]);

  const selectedCourseObj = useMemo(
    () => courses.find((c) => c.id === courseId) ?? null,
    [courses, courseId],
  );
  const isSelectedThptCourse = isThptCourseContext({
    courseCode: selectedCourseObj?.code,
    courseSchool: selectedCourseObj?.school,
  });
  const isSelectedThptRef = useRef(isSelectedThptCourse);
  isSelectedThptRef.current = isSelectedThptCourse;

  const fetchYoutubeMeta = useCallback(
    async (videoId: string, options?: { force?: boolean; signal?: AbortSignal }) => {
      const force = Boolean(options?.force);
      let controller: AbortController | null = null;
      let signal = options?.signal;
      if (!signal) {
        metaAbortRef.current?.abort();
        controller = new AbortController();
        metaAbortRef.current = controller;
        signal = controller.signal;
      }

      setFetchingMeta(true);
      setMetaHint('');

      const applyOembedPayload = (data: YoutubeOembedResult) => {
        const fetchedTitle =
          typeof data.title === 'string' ? data.title.trim().normalize('NFC') : '';
        const fetchedAuthor =
          typeof data.author_name === 'string' ? data.author_name.trim().normalize('NFC') : '';

        if (!fetchedTitle && !fetchedAuthor) {
          setMetaHint('Không tự lấy được tiêu đề từ YouTube, bạn có thể nhập tay bên dưới.');
          return;
        }

        const currentTitle = titleRef.current.trim();
        if (
          fetchedTitle &&
          (force || !currentTitle || currentTitle === autoFilledTitleRef.current)
        ) {
          autoFilledTitleRef.current = fetchedTitle;
          setTitle(fetchedTitle);
        }

        const currentChannel = channelNameRef.current.trim();
        if (
          fetchedAuthor &&
          (force || !currentChannel || currentChannel === autoFilledChannelRef.current)
        ) {
          autoFilledChannelRef.current = fetchedAuthor;
          setChannelName(fetchedAuthor);
        }

        if (isSelectedThptRef.current && fetchedTitle && (!gradeTouchedRef.current || force)) {
          const suggested = inferThptGradeFromVideoTitle(fetchedTitle);
          if (suggested) {
            setGradeLevel(suggested);
          }
        }
      };

      try {
        let payload: YoutubeOembedResult | null = null;
        try {
          const directUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
          const res = await fetch(directUrl, { signal });
          if (res.ok) {
            payload = (await res.json()) as YoutubeOembedResult;
          }
        } catch (directErr) {
          if (directErr instanceof DOMException && directErr.name === 'AbortError') {
            return;
          }
        }

        if (!payload && !signal.aborted && PUBLIC_CACHE_URL) {
          try {
            const proxyRes = await fetch(
              `${PUBLIC_CACHE_URL}/youtube-oembed?id=${encodeURIComponent(videoId)}`,
              { signal },
            );
            if (proxyRes.ok) {
              payload = (await proxyRes.json()) as YoutubeOembedResult;
            }
          } catch (proxyErr) {
            if (proxyErr instanceof DOMException && proxyErr.name === 'AbortError') {
              return;
            }
          }
        }

        if (signal.aborted) return;
        if (payload) {
          applyOembedPayload(payload);
        } else {
          setMetaHint('Không tự lấy được tiêu đề từ YouTube, bạn có thể nhập tay bên dưới.');
        }
      } finally {
        if (!signal.aborted) {
          setFetchingMeta(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    setShowLiveEmbedPreview(false);
    setMetaHint('');

    if (!parsedYoutubeId) {
      metaAbortRef.current?.abort();
      setFetchingMeta(false);
      return;
    }

    if (loadingNote) return;

    // When opening an existing video note for editing, skip auto-overwrite of its saved title
    if (editingNoteId && initialEditVideoIdRef.current === parsedYoutubeId) {
      return;
    }

    metaAbortRef.current?.abort();
    const controller = new AbortController();
    metaAbortRef.current = controller;

    const timer = window.setTimeout(() => {
      void fetchYoutubeMeta(parsedYoutubeId, { signal: controller.signal });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [parsedYoutubeId, loadingNote, editingNoteId, fetchYoutubeMeta]);

  const courseSelectOptions = useMemo<Array<CustomSelectOption<string>>>(
    () =>
      courses.map((c) => ({
        value: c.id,
        label: c.code ? `${c.code} — ${c.name}` : c.name,
        description: c.category || undefined,
      })),
    [courses],
  );

  const isAdminEditingOther = Boolean(
    editingNoteId && isAdmin && editingAuthorId && editingAuthorId !== user?.id,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setErrorMsg('');

    if (!courseId) {
      setErrorMsg('Vui lòng chọn Môn học / Học phần.');
      return;
    }
    if (!parsedYoutubeId) {
      setErrorMsg('Link YouTube chưa hợp lệ. Hỗ trợ youtube.com/watch?v=..., youtu.be/..., shorts/... hoặc embed/...');
      return;
    }
    const cleanTitle = title.trim().normalize('NFC');
    if (!cleanTitle) {
      setErrorMsg('Vui lòng nhập tiêu đề video.');
      return;
    }

    const cleanChannel = channelName.trim().normalize('NFC');
    const cleanNotes = notesMarkdown.trim().normalize('NFC');
    const summaryText = cleanNotes
      .replace(/[#>*`$_~\-\[\]()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180);
    const composedContent = composeVideoStudyNoteContent({
      youtubeId: parsedYoutubeId,
      url: youtubeUrl.trim(),
      channelName: cleanChannel,
      notesMarkdown: cleanNotes,
    });
    const nextGradeLevel = isSelectedThptCourse ? gradeLevel : null;

    setSaving(true);
    try {
      let savedNoteId = editingNoteId || '';
      if (editingNoteId) {
        if (isCfPrimaryActive()) {
          const updated = await cfContent.saveStudyNote({
            id: editingNoteId,
            course_id: courseId,
            title: cleanTitle,
            summary: summaryText,
            content: composedContent,
            language: 'vi',
            grade_level: nextGradeLevel,
          });
          savedNoteId = updated.id;
        } else {
          const { data, error } = await supabase
            .from('study_notes')
            .update({
              course_id: courseId,
              title: cleanTitle,
              summary: summaryText,
              content: composedContent,
              language: 'vi',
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

        if (isAdminEditingOther && user?.id) {
          await sendAdminEditNotification({
            ownerId: editingAuthorId,
            adminUserId: user.id,
            targetType: 'study_note',
            targetId: savedNoteId,
            targetTitle: cleanTitle,
            editNote: adminEditNote,
          });
        }
      } else {
        if (isCfPrimaryActive()) {
          const created = await cfContent.saveStudyNote({
            course_id: courseId,
            title: cleanTitle,
            summary: summaryText,
            content: composedContent,
            language: 'vi',
            grade_level: nextGradeLevel,
          });
          savedNoteId = created.id;
        } else {
          const { data, error } = await supabase
            .from('study_notes')
            .insert({
              course_id: courseId,
              title: cleanTitle,
              summary: summaryText,
              content: composedContent,
              language: 'vi',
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
      }

      onRecordRecentCourse?.(courseId);
      markR2CatalogJustUpdated();
      invalidateCache('quizzes:');
      invalidateCache('notes:');
      invalidateCache('courses:material-counts');
      invalidateCache('collections:');
      navigate(editingNoteId && savedNoteId ? `/notes/${savedNoteId}` : '/courses?tab=videos');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu video lên Kho Học Liệu.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      {!editingNoteId && (
        <div className="flex justify-center">
          <LiquidSegmentedTabs
            justify="center"
            value={creatorMode}
            onChange={onSwitchCreatorMode}
            items={[
              { id: 'quiz', label: '📝 Soạn Bộ đề thi' },
              { id: 'note', label: '📖 Chia sẻ Lý thuyết' },
              { id: 'video', label: '🎬 Thêm Video' },
            ]}
          />
        </div>
      )}

      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold text-slate-900 dark:text-white">
            <Video className="h-6 w-6 text-rose-500" />
            {editingNoteId ? 'Chỉnh Sửa Video Bài Giảng' : 'Thêm Video Bài Giảng / Ôn Tập'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Nhúng nhanh video YouTube kèm ghi chú trọng tâm vào tab Video trên Kho Học Liệu
          </p>
        </div>
      </div>

      {loadingNote ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-12 text-sm font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          <Loader2 className="h-5 w-5 animate-spin text-rose-500" />
          Đang tải thông tin video...
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="hnue-glass-surface hnue-spotlight-card space-y-5 rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-xs sm:p-7 dark:border-slate-800 dark:bg-slate-900/95"
        >
          {isAdminEditingOther && (
            <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-100">
              <div className="flex items-center gap-2 font-extrabold">
                <ShieldCheck className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  Đang chỉnh sửa video với quyền Admin — Tác giả gốc sẽ nhận thông báo sau khi lưu.
                </span>
              </div>
              <input
                type="text"
                value={adminEditNote}
                onChange={(e) => setAdminEditNote(e.target.value)}
                placeholder={DEFAULT_ADMIN_EDIT_NOTE}
                maxLength={240}
                className="w-full rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-amber-500 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Course & Grade Level */}
          <div className="grid gap-4 sm:grid-cols-12">
            <div className="min-w-0 sm:col-span-7">
              <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
                Môn học / Học phần *
              </label>
              <CustomSelect<string>
                value={courseId}
                onChange={(val) => {
                  setCourseId(val);
                  onRecordRecentCourse?.(val);
                }}
                options={courseSelectOptions}
                placeholder="Chọn môn học / học phần..."
                searchable
                searchPlaceholder="Tìm mã hoặc tên học phần..."
                ariaLabel="Chọn môn học / học phần"
              />
              {!editingNoteId && recentCourses.length > 0 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400">
                    <History className="h-3 w-3" /> Gần đây:
                  </span>
                  {recentCourses.slice(0, 4).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCourseId(c.id)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                        c.id === courseId
                          ? 'border-rose-400 bg-rose-50 text-rose-700 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-200'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-rose-300 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300'
                      }`}
                    >
                      {c.code || c.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {isSelectedThptCourse && (
              <div className="min-w-0 sm:col-span-5">
                <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Khối lớp (GDPT 2018)
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {GRADE_LEVEL_OPTIONS.map((opt) => {
                    const active = gradeLevel === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          gradeTouchedRef.current = true;
                          setGradeLevel(opt.value);
                        }}
                        className={`rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
                          active
                            ? 'border-emerald-500 bg-emerald-600 text-white shadow-xs'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                        }`}
                      >
                        {opt.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* YouTube Link + Instant Preview */}
          <div className="space-y-3">
            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
                Link YouTube *
              </label>
              <input
                type="url"
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... hoặc https://youtu.be/... hoặc .../shorts/..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-rose-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
              />
              {youtubeUrl.trim() && !parsedYoutubeId && (
                <p className="mt-1 text-xs font-semibold text-rose-600 dark:text-rose-400">
                  Chưa nhận diện được mã video YouTube từ đường dẫn này.
                </p>
              )}
              {fetchingMeta && (
                <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Đang lấy thông tin video...
                </p>
              )}
              {!fetchingMeta && metaHint && (
                <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                  {metaHint}
                </p>
              )}
            </div>

            {parsedYoutubeId && (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 dark:border-slate-800">
                {showLiveEmbedPreview ? (
                  <div className="aspect-video w-full">
                    <iframe
                      src={getYouTubeEmbedUrl(parsedYoutubeId)}
                      title={title.trim() || 'Xem trước video'}
                      className="h-full w-full border-0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                    />
                  </div>
                ) : (
                  <div className="group relative aspect-video w-full overflow-hidden">
                    <img
                      src={getYouTubeThumbnailUrl(parsedYoutubeId)}
                      alt={title.trim() || 'Xem trước thumbnail video'}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
                    />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/35">
                      <button
                        type="button"
                        onClick={() => setShowLiveEmbedPreview(true)}
                        className="hnue-spring-btn inline-flex items-center gap-2 rounded-full bg-rose-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-lg hover:bg-rose-500"
                      >
                        <Play className="h-4 w-4 fill-current" />
                        Phát thử ngay
                      </button>
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 px-3.5 py-2 text-[11px] text-slate-300">
                  <span className="inline-flex items-center gap-1.5 font-mono">
                    <PlayCircle className="h-3.5 w-3.5 text-rose-400" />
                    ID: {parsedYoutubeId}
                  </span>
                  <a
                    href={`https://www.youtube.com/watch?v=${parsedYoutubeId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-sky-300 hover:underline"
                  >
                    Mở trên YouTube <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            )}
          </div>

          {/* Title & Channel Credit */}
          <div className="grid gap-4 sm:grid-cols-12">
            <div className="sm:col-span-8">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Tiêu đề video *
                </label>
                {parsedYoutubeId && (
                  <button
                    type="button"
                    disabled={fetchingMeta}
                    onClick={() => void fetchYoutubeMeta(parsedYoutubeId, { force: true })}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600 transition hover:border-rose-300 hover:text-rose-600 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-rose-300"
                    title="Lấy lại Tiêu đề & Tên kênh từ YouTube"
                  >
                    <RefreshCw className={`h-3 w-3 ${fetchingMeta ? 'animate-spin' : ''}`} />
                    Lấy lại từ YouTube
                  </button>
                )}
              </div>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: Ôn tập nhanh Chương 3 — Cân bằng ion trong dung dịch"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-rose-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="mb-1.5 flex items-center gap-1 text-xs font-bold text-slate-700 dark:text-slate-300">
                <Tv className="h-3.5 w-3.5 text-rose-500" />
                Tên kênh / Nguồn
              </label>
              <input
                type="text"
                value={channelName}
                onChange={(e) => setChannelName(e.target.value)}
                placeholder="VD: @minifactsprq"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-rose-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
              />
            </div>
          </div>

          {/* Optional Markdown / LaTeX notes */}
          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
              Tóm tắt / Ghi chú thêm (tuỳ chọn — hỗ trợ Markdown &amp; LaTeX)
            </label>
            <textarea
              rows={4}
              value={notesMarkdown}
              onChange={(e) => setNotesMarkdown(e.target.value)}
              placeholder="Ghi chú các mốc thời gian quan trọng (02:15 Công thức tính nhanh...) hoặc công thức trọng tâm trong video..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 outline-none focus:border-rose-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() =>
                navigate(editingNoteId ? `/notes/${editingNoteId}` : '/courses?tab=videos')
              }
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="hnue-spring-btn inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-rose-600 to-pink-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:brightness-105 disabled:opacity-60"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang lưu...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  {editingNoteId ? 'Lưu thay đổi Video' : 'Đăng Video lên Kho Học Liệu'}
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
