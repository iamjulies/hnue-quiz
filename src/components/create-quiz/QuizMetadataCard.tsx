import React from 'react';
import { Archive, History, Loader2, Plus, RotateCcw, X } from 'lucide-react';
import { getCourseColor } from '../../lib/courseColors';
import { COURSE_CATEGORIES, groupCoursesByCategory } from '../../lib/courses';
import {
  CHEMISTRY_REFERENCE_TEMPLATE,
  detectReferenceTemplateSubject,
  PHYSICS_REFERENCE_TEMPLATE,
} from '../../lib/quizReferenceNote';
import { GRADE_LEVEL_OPTIONS } from '../../lib/studyTrack';
import type {
  Course,
  Difficulty,
  GradeLevel,
  QuizLanguage,
  Visibility,
} from '../../types/database';
import { ClampedNumberInput } from '../ClampedNumberInput';
import { CustomSelect } from '../CustomSelect';
import { QUIZ_DIFFICULTY_OPTIONS } from '../QuizDifficultyBadge';
import { SearchableCombobox } from '../SearchableCombobox';
import type { CreateHistory } from './quizDraftHelpers';

interface QuizMetadataCardProps {
  isEditing: boolean;
  lastLocalSavedAt: string;
  hasRestoredEditDraft: boolean;
  editBaselineSnapshot: string | null;
  currentEditSnapshot: string;
  onRestoreEditBaseline: () => void;
  onResetDraft: () => void;
  title: string;
  setTitle: (val: string) => void;
  description: string;
  setDescription: (val: string) => void;
  referenceNote: string;
  setReferenceNote: (val: string) => void;
  courseId: string;
  courses: Course[];
  trackCreateCourses: Course[];
  pinnedThptCourses: Course[];
  recentCourses: Course[];
  onSelectCourse: (id: string) => void;
  timeLimit: number;
  setTimeLimit: (val: number) => void;
  showQuickCourse: boolean;
  setShowQuickCourse: React.Dispatch<React.SetStateAction<boolean>>;
  quickCourseCode: string;
  setQuickCourseCode: (val: string) => void;
  quickCourseName: string;
  setQuickCourseName: (val: string) => void;
  quickCourseCat: string;
  setQuickCourseCat: (val: string) => void;
  quickCourseDesc: string;
  setQuickCourseDesc: (val: string) => void;
  creatingQuickCourse: boolean;
  quickCourseError: string;
  setQuickCourseError: (val: string) => void;
  customCoursesCount: number;
  onQuickCreateCourse: () => void;
  quizDifficulty: Difficulty;
  setQuizDifficulty: (d: Difficulty) => void;
  isQuizDifficultyManualOverride: boolean;
  setIsQuizDifficultyManualOverride: (v: boolean) => void;
  isThptCourse: boolean;
  gradeLevel: GradeLevel;
  setGradeLevel: (g: GradeLevel) => void;
  quizLanguage: QuizLanguage;
  setQuizLanguage: (lang: QuizLanguage) => void;
  visibility: Visibility;
  setVisibility: (v: Visibility) => void;
  shuffleQuestions: boolean;
  setShuffleQuestions: (v: boolean) => void;
  shuffleOptions: boolean;
  setShuffleOptions: (v: boolean) => void;
  isArchived: boolean;
  setIsArchived: React.Dispatch<React.SetStateAction<boolean>>;
  history: CreateHistory;
  renderHistoryChips: (items: string[], onSelect: (val: string) => void) => React.ReactNode;
}

export const QuizMetadataCard: React.FC<QuizMetadataCardProps> = ({
  isEditing,
  lastLocalSavedAt,
  hasRestoredEditDraft,
  editBaselineSnapshot,
  currentEditSnapshot,
  onRestoreEditBaseline,
  onResetDraft,
  title,
  setTitle,
  description,
  setDescription,
  referenceNote,
  setReferenceNote,
  courseId,
  courses,
  trackCreateCourses,
  pinnedThptCourses,
  recentCourses,
  onSelectCourse,
  timeLimit,
  setTimeLimit,
  showQuickCourse,
  setShowQuickCourse,
  quickCourseCode,
  setQuickCourseCode,
  quickCourseName,
  setQuickCourseName,
  quickCourseCat,
  setQuickCourseCat,
  quickCourseDesc,
  setQuickCourseDesc,
  creatingQuickCourse,
  quickCourseError,
  setQuickCourseError,
  customCoursesCount,
  onQuickCreateCourse,
  quizDifficulty,
  setQuizDifficulty,
  isQuizDifficultyManualOverride,
  setIsQuizDifficultyManualOverride,
  isThptCourse,
  gradeLevel,
  setGradeLevel,
  quizLanguage,
  setQuizLanguage,
  visibility,
  setVisibility,
  shuffleQuestions,
  setShuffleQuestions,
  shuffleOptions,
  setShuffleOptions,
  isArchived,
  setIsArchived,
  history,
  renderHistoryChips,
}) => {
  const selectedCourseObj = courses.find((c) => c.id === courseId) ?? null;
  const refSubjectHint = detectReferenceTemplateSubject(selectedCourseObj);
  const highlightRefTemplates = isThptCourse || refSubjectHint.highlightTemplates;

  const handleInsertRefTemplate = (tpl: string) => {
    const trimmed = referenceNote.trim();
    if (!trimmed) {
      setReferenceNote(tpl);
      return;
    }
    if (trimmed.includes(tpl)) return;
    setReferenceNote(`${trimmed}\n${tpl}`);
  };

  return (
    <>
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
                onClick={onRestoreEditBaseline}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 transition hover:border-amber-300 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-900/50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Bỏ nháp / Khôi phục bản gốc
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={onResetDraft}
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
                  return selected
                    ? selected.code
                      ? `${selected.code} — ${selected.name}`
                      : selected.name
                    : '';
                })()}
                onChange={(label) => {
                  const found = courses.find(
                    (c) => (c.code ? `${c.code} — ${c.name}` : c.name) === label,
                  );
                  if (found) onSelectCourse(found.id);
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
                      onClick={() => onSelectCourse(c.id)}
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
                    onClick={() => onSelectCourse(c.id)}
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
                    onClick={onQuickCreateCourse}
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

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Dữ kiện / Hằng số đầu đề (hiển thị xuyên suốt khi làm bài &amp; đầu trang in)
              </label>
              {referenceNote.trim() && (
                <button
                  type="button"
                  onClick={() => setReferenceNote('')}
                  className="text-[11px] font-semibold text-rose-500 hover:underline dark:text-rose-400"
                >
                  Xóa
                </button>
              )}
            </div>
            <div className="mb-1.5 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => handleInsertRefTemplate(CHEMISTRY_REFERENCE_TEMPLATE)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                  highlightRefTemplates || refSubjectHint.isChem
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200 dark:hover:bg-emerald-950/80'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300'
                }`}
              >
                + Mẫu Hóa (NTK &amp; kí hiệu)
              </button>
              <button
                type="button"
                onClick={() => handleInsertRefTemplate(PHYSICS_REFERENCE_TEMPLATE)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                  highlightRefTemplates || refSubjectHint.isPhysics
                    ? 'border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-200 dark:hover:bg-sky-950/80'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300'
                }`}
              >
                + Mẫu Vật lí (Hằng số)
              </button>
            </div>
            <textarea
              rows={2}
              value={referenceNote}
              onChange={(e) => setReferenceNote(e.target.value)}
              placeholder="VD: Cho biết nguyên tử khối: H = 1; C = 12; O = 16... hoặc các hằng số vật lí ($R = 8{,}31\\text{ J/(mol}\\cdot\\text{K)}$...)"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
            />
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
    </>
  );
};
