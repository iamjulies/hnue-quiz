import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookOpen, Eye, Plus, Sparkles, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { filterVisibleCourses, groupCoursesByCategory } from '../lib/courses';
import { getCourseColor } from '../lib/courseColors';
import type { Course, StudyNote } from '../types/database';
import { MathChemRenderer } from '../components/MathChemRenderer';
import { GuestNoticeBanner } from '../components/GuestNoticeBanner';

export const NotesPage: React.FC = () => {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const targetNoteId = searchParams.get('note');
  const [allCourses, setAllCourses] = useState<Course[]>([]);
  const [notes, setNotes] = useState<StudyNote[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('all');
  const [activeNote, setActiveNote] = useState<StudyNote | null>(null);
  const [loading, setLoading] = useState(true);

  // Composer state
  const [composing, setComposing] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [courseId, setCourseId] = useState('');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [content, setContent] = useState(
    '## Công thức trọng tâm\n\n$$\\ce{A + B <=> C + D}$$\n\n- Ghi chú 1: $\\Delta G^\\circ = -RT\\ln K$',
  );
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    const [cRes, nRes] = await Promise.all([
      supabase.from('courses').select('*').order('is_official', { ascending: false }).order('code'),
      supabase
        .from('study_notes')
        .select('*, course:courses(*), author:profiles(id, full_name, student_class)')
        .order('is_official', { ascending: false })
        .order('created_at', { ascending: false }),
    ]);
    if (cRes.data) {
      const raw = cRes.data as Course[];
      setAllCourses(raw);
      const visible = filterVisibleCourses(raw);
      if (!courseId && visible.length) setCourseId(visible[0].id);
    }
    if (nRes.data) {
      const list = nRes.data as StudyNote[];
      setNotes(list);
      if (list.length) {
        const matched = targetNoteId ? list.find((item) => item.id === targetNoteId) : undefined;
        setActiveNote((prev) => matched || prev || list[0]);
      }
    }
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const courses = useMemo(
    () =>
      filterVisibleCourses(allCourses, [
        courseId,
        selectedCourseId !== 'all' ? selectedCourseId : null,
      ]),
    [allCourses, courseId, selectedCourseId],
  );

  const filteredNotes = notes.filter(
    (n) => selectedCourseId === 'all' || n.course_id === selectedCourseId,
  );

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    const { data, error } = await supabase
      .from('study_notes')
      .insert({
        course_id: courseId,
        title: title.trim(),
        summary: summary.trim(),
        content,
        author_id: user.id,
        is_official: false,
      })
      .select('*, course:courses(*), author:profiles(id, full_name, student_class)')
      .single();

    setSaving(false);
    if (!error && data) {
      const created = data as StudyNote;
      setNotes((prev) => [created, ...prev]);
      setActiveNote(created);
      setComposing(false);
      setTitle('');
      setSummary('');
    } else if (error) {
      alert(error.message);
    }
  };

  const handleDeleteNote = async (id: string) => {
    if (!window.confirm('Xóa bài tóm tắt này?')) return;
    const { error } = await supabase.from('study_notes').delete().eq('id', id);
    if (!error) {
      setNotes((prev) => prev.filter((n) => n.id !== id));
      if (activeNote?.id === id) setActiveNote(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold text-slate-900 dark:text-white">
            <Sparkles className="h-6 w-6 text-indigo-500" />
            Kho Tóm Tắt Lý Thuyết & Công Thức Hóa Học
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Ôn nhanh phản ứng, cơ chế và công thức trọng tâm trước khi vào làm bài thi thử (học hỏi từ
            LetQA)
          </p>
        </div>

        {user && (
          <button
            type="button"
            onClick={() => setComposing((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            {composing ? 'Đóng trình soạn' : 'Chia sẻ tóm tắt mới'}
          </button>
        )}
      </div>

      {!user && (
        <GuestNoticeBanner message="Bạn đang đọc tài liệu tóm tắt lý thuyết công khai ở chế độ Khách." />
      )}

      {composing && user && (
        <form
          onSubmit={handleSaveNote}
          className="space-y-4 rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm dark:border-indigo-900/50 dark:bg-slate-900"
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <select
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
              className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
              className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 sm:col-span-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <input
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Mô tả ngắn (hỗ trợ $\ce{...}$ và LaTeX)"
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />

          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              Nội dung Markdown + Hóa học (<code className="text-indigo-500">\ce&#123;...&#125;</code>)
            </span>
            <button
              type="button"
              onClick={() => setPreviewMode((p) => !p)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold dark:border-slate-700"
            >
              <Eye className="h-3.5 w-3.5" /> {previewMode ? 'Chỉnh sửa' : 'Xem trước LaTeX'}
            </button>
          </div>

          {previewMode ? (
            <div className="min-h-[200px] rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <MathChemRenderer content={content} />
            </div>
          ) : (
            <textarea
              required
              rows={8}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 font-mono text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950"
            />
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-bold text-white hover:bg-indigo-700"
            >
              {saving ? 'Đang đăng...' : 'Đăng lên thư viện lớp'}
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
              : 'bg-white text-slate-600 border border-slate-200 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-300'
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
        <div className="space-y-3 lg:col-span-4">
          {loading ? (
            <div className="h-40 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
          ) : filteredNotes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
              Chưa có tài liệu tóm tắt nào cho mục này.
            </div>
          ) : (
            filteredNotes.map((note) => (
              <button
                key={note.id}
                type="button"
                onClick={() => setActiveNote(note)}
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

        <div className="lg:col-span-8">
          {activeNote ? (
            <article className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-4 flex items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
                <div>
                  <span
                    className={`inline-block rounded-lg px-2.5 py-1 text-xs font-bold ${
                      getCourseColor(activeNote.course?.code, activeNote.course?.category).badge
                    }`}
                  >
                    {activeNote.course?.code} • {activeNote.course?.name}
                  </span>
                  <h2 className="mt-1 text-xl font-extrabold text-slate-900 dark:text-white">
                    {activeNote.title}
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Biên soạn:{' '}
                    {activeNote.is_official ? (
                      'Khoa Hóa học HNUE'
                    ) : activeNote.author_id ? (
                      <Link
                        to={`/user/${activeNote.author_id}`}
                        className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        {activeNote.author?.full_name || 'Thành viên'}
                      </Link>
                    ) : (
                      'Thành viên'
                    )}
                  </p>
                </div>
                {user?.id && activeNote.author_id === user.id && (
                  <button
                    type="button"
                    onClick={() => handleDeleteNote(activeNote.id)}
                    className="rounded-xl p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    title="Xóa tài liệu"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="text-sm text-slate-700 dark:text-slate-200">
                <MathChemRenderer content={activeNote.content} />
              </div>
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
  );
};
