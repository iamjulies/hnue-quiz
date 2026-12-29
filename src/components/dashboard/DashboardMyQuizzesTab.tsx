import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  Atom,
  BarChart2,
  BookOpen,
  Calendar,
  Check,
  Clock,
  Copy,
  Edit3,
  Flame,
  Layers,
  LayoutGrid,
  List,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { getCourseColor } from '../../lib/courseColors';
import {
  COURSES_CACHE_KEY,
  fetchAllCourses,
  filterVisibleCourses,
  formatShortSchoolName,
} from '../../lib/courses';
import { loadSWR } from '../../lib/cache';
import { appendUpdatedVersionParam, buildOriginPathUrl } from '../../lib/shareUrl';
import type { UserQuizProgress } from '../../lib/userQuizProgress';
import type { Course, Difficulty, Quiz, QuizPurpose, Visibility } from '../../types/database';
import { CourseArtwork } from '../CourseArtwork';
import { MathChemRenderer } from '../MathChemRenderer';
import { QuizDifficultyBadge } from '../QuizDifficultyBadge';
import { QuizArchivedBadge } from '../QuizArchivedBadge';
import { QuizAttemptedBadge } from '../QuizAttemptedBadge';
import { CustomSelect } from '../CustomSelect';
import { SearchableCombobox } from '../SearchableCombobox';
import { QuizQuestionErrorStatsModal } from './QuizQuestionErrorStatsModal';

interface DashboardMyQuizzesTabProps {
  myQuizzes: Quiz[];
  progressByQuiz?: Record<string, UserQuizProgress>;
  togglingArchiveQuizId: string | null;
  onToggleArchiveQuiz: (quiz: Quiz) => void;
  togglingFeaturedQuizId: string | null;
  onToggleFeaturedQuiz: (quiz: Quiz) => void;
  changingVisibilityQuizId?: string | null;
  onChangeQuizVisibility?: (quiz: Quiz, visibility: Visibility) => void;
  visibilityNotice?: { quizId: string; message: string; isError?: boolean } | null;
  onDismissVisibilityNotice?: () => void;
  onBulkUpdateQuizzes?: (
    quizIds: string[],
    patch: Partial<Quiz> & { course?: Quiz['course'] },
  ) => Promise<void>;
  onBulkDeleteQuizzes?: (quizIds: string[]) => Promise<void>;
  courseTerm?: string;
}

type StatusFilter =
  | 'all'
  | 'featured'
  | 'has_reports'
  | 'public'
  | 'unlisted'
  | 'private'
  | 'archived';
type SortOption = 'priority' | 'newest' | 'most_attempted' | 'most_questions';
type ViewMode = 'grid' | 'table';

const VIEW_MODE_KEY = 'hnue-creator-workspace-view';

function loadInitialViewMode(): ViewMode {
  try {
    return localStorage.getItem(VIEW_MODE_KEY) === 'table' ? 'table' : 'grid';
  } catch {
    return 'grid';
  }
}

export const DashboardMyQuizzesTab: React.FC<DashboardMyQuizzesTabProps> = ({
  myQuizzes,
  progressByQuiz = {},
  togglingArchiveQuizId,
  onToggleArchiveQuiz,
  togglingFeaturedQuizId,
  onToggleFeaturedQuiz,
  changingVisibilityQuizId = null,
  onChangeQuizVisibility,
  visibilityNotice = null,
  onDismissVisibilityNotice,
  onBulkUpdateQuizzes,
  onBulkDeleteQuizzes,
  courseTerm = 'học phần',
}) => {
  const courseTermTitle = courseTerm.charAt(0).toUpperCase() + courseTerm.slice(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [courseFilter, setCourseFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('priority');
  const [viewMode, setViewMode] = useState<ViewMode>(loadInitialViewMode);
  const [copiedQuizId, setCopiedQuizId] = useState<string | null>(null);
  const [statsQuiz, setStatsQuiz] = useState<Quiz | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkFeedback, setBulkFeedback] = useState<string | null>(null);
  const [bulkMinutes, setBulkMinutes] = useState('');
  const [bulkCommonOpen, setBulkCommonOpen] = useState(false);
  const [allCoursesList, setAllCoursesList] = useState<Course[]>([]);
  const [bulkCourseId, setBulkCourseId] = useState<string>('__keep__');
  const [bulkDifficulty, setBulkDifficulty] = useState<'__keep__' | Difficulty>('__keep__');
  const [bulkPurpose, setBulkPurpose] = useState<'__keep__' | QuizPurpose>('__keep__');
  const [bulkShuffleQ, setBulkShuffleQ] = useState<'__keep__' | 'on' | 'off'>('__keep__');
  const [bulkShuffleO, setBulkShuffleO] = useState<'__keep__' | 'on' | 'off'>('__keep__');

  useEffect(() => {
    if (!bulkCommonOpen || allCoursesList.length > 0) return;
    let active = true;
    void loadSWR<Course[]>(
      COURSES_CACHE_KEY,
      fetchAllCourses,
      (list) => {
        if (active) setAllCoursesList(filterVisibleCourses(list));
      },
      { isActive: () => active, ttlMs: 30 * 60 * 1000, persist: true },
    );
    return () => {
      active = false;
    };
  }, [allCoursesList.length, bulkCommonOpen]);

  const handleChangeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem(VIEW_MODE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  const handleCopyShareLink = async (quiz: Quiz) => {
    const shareUrl = appendUpdatedVersionParam(buildOriginPathUrl(`quiz/${quiz.id}`), quiz);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedQuizId(quiz.id);
      window.setTimeout(() => {
        setCopiedQuizId((prev) => (prev === quiz.id ? null : prev));
      }, 1800);
    } catch {
      // ignore clipboard failures
    }
  };

  const kpis = useMemo(() => {
    let publicCount = 0;
    let unlistedCount = 0;
    let privateCount = 0;
    let totalQuestions = 0;
    let totalAttempts = 0;
    let hypedCount = 0;
    let reportedQuizCount = 0;
    let totalOpenReports = 0;

    for (const q of myQuizzes) {
      if (q.visibility === 'public') publicCount += 1;
      else if (q.visibility === 'unlisted') unlistedCount += 1;
      else privateCount += 1;
      totalQuestions += q.question_count ?? 0;
      totalAttempts += q.attempt_count ?? 0;
      if (q.is_author_featured && !q.is_archived) hypedCount += 1;
      const openRep = q.open_reports_count ?? 0;
      if (openRep > 0) {
        reportedQuizCount += 1;
        totalOpenReports += openRep;
      }
    }

    return {
      total: myQuizzes.length,
      publicCount,
      unlistedCount,
      privateCount,
      totalQuestions,
      totalAttempts,
      hypedCount,
      reportedQuizCount,
      totalOpenReports,
    };
  }, [myQuizzes]);

  const courseOptions = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string }>();
    for (const q of myQuizzes) {
      if (q.course?.id) {
        map.set(q.course.id, {
          id: q.course.id,
          code: q.course.code || '',
          name: q.course.name || 'Học phần',
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      `${a.code} ${a.name}`.localeCompare(`${b.code} ${b.name}`, 'vi'),
    );
  }, [myQuizzes]);

  const filteredQuizzes = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    const list = myQuizzes.filter((q) => {
      if (courseFilter !== 'all' && q.course_id !== courseFilter) return false;
      if (statusFilter === 'featured' && !(q.is_author_featured && !q.is_archived)) return false;
      if (statusFilter === 'has_reports' && (q.open_reports_count ?? 0) <= 0) return false;
      if (statusFilter === 'public' && q.visibility !== 'public') return false;
      if (statusFilter === 'unlisted' && q.visibility !== 'unlisted') return false;
      if (statusFilter === 'private' && q.visibility !== 'private') return false;
      if (statusFilter === 'archived' && !q.is_archived) return false;
      if (qLower) {
        const hay = `${q.title} ${q.share_code} ${q.course?.code || ''} ${q.course?.name || ''}`.toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'priority') {
        const repDiff = (b.open_reports_count ?? 0) - (a.open_reports_count ?? 0);
        if (repDiff !== 0) return repDiff;
        const hypDiff =
          (b.is_author_featured && !b.is_archived ? 1 : 0) -
          (a.is_author_featured && !a.is_archived ? 1 : 0);
        if (hypDiff !== 0) return hypDiff;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
      if (sortBy === 'most_attempted') {
        const diff = (b.attempt_count ?? 0) - (a.attempt_count ?? 0);
        if (diff !== 0) return diff;
      } else if (sortBy === 'most_questions') {
        const diff = (b.question_count ?? 0) - (a.question_count ?? 0);
        if (diff !== 0) return diff;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [myQuizzes, searchQuery, courseFilter, statusFilter, sortBy]);

  const hasActiveFilters = Boolean(searchQuery.trim() || courseFilter !== 'all' || statusFilter !== 'all');

  const selectedArray = useMemo(() => Array.from(selectedIds), [selectedIds]);
  const allFilteredSelected =
    filteredQuizzes.length > 0 && filteredQuizzes.every((q) => selectedIds.has(q.id));

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const q of filteredQuizzes) next.delete(q.id);
      } else {
        for (const q of filteredQuizzes) next.add(q.id);
      }
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setBulkCommonOpen(false);
  };

  const runBulkPatch = async (
    patch: Partial<Quiz> & { course?: Quiz['course'] },
    successLabel: string,
  ) => {
    if (!onBulkUpdateQuizzes || selectedArray.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    setBulkFeedback(null);
    try {
      await onBulkUpdateQuizzes(selectedArray, patch);
      setBulkFeedback(`Đã cập nhật ${successLabel} cho ${selectedArray.length} bộ đề.`);
    } catch {
      setBulkFeedback('Không thể cập nhật hàng loạt lúc này. Vui lòng thử lại.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleApplyBulkMinutes = async () => {
    const mins = Math.round(Number(bulkMinutes));
    if (!Number.isFinite(mins) || mins < 1 || mins > 300) {
      setBulkFeedback('Vui lòng nhập số phút hợp lệ (1–300).');
      return;
    }
    await runBulkPatch({ time_limit_minutes: mins }, `thời gian ${mins} phút`);
    setBulkMinutes('');
  };

  const handleApplyBulkCommon = async () => {
    const patch: Partial<Quiz> & { course?: Quiz['course'] } = {};
    if (bulkCourseId !== '__keep__') {
      patch.course_id = bulkCourseId;
      const found = allCoursesList.find((c) => c.id === bulkCourseId);
      if (found) patch.course = found;
    }
    if (bulkDifficulty !== '__keep__') patch.difficulty = bulkDifficulty;
    if (bulkPurpose !== '__keep__') patch.purpose = bulkPurpose;
    if (bulkShuffleQ !== '__keep__') patch.shuffle_questions = bulkShuffleQ === 'on';
    if (bulkShuffleO !== '__keep__') patch.shuffle_options = bulkShuffleO === 'on';

    if (Object.keys(patch).length === 0) {
      setBulkFeedback('Bạn chưa chọn thuộc tính nào để thay đổi.');
      return;
    }
    await runBulkPatch(patch, 'thuộc tính chung');
    setBulkCommonOpen(false);
    setBulkCourseId('__keep__');
    setBulkDifficulty('__keep__');
    setBulkPurpose('__keep__');
    setBulkShuffleQ('__keep__');
    setBulkShuffleO('__keep__');
  };

  const handleBulkDelete = async () => {
    if (!onBulkDeleteQuizzes || selectedArray.length === 0 || bulkBusy) return;
    if (
      !window.confirm(
        `Bạn chắc chắn muốn XÓA VĨNH VIỄN ${selectedArray.length} bộ đề đã chọn? Mọi câu hỏi và lịch sử làm bài của các đề này sẽ bị xóa.`,
      )
    ) {
      return;
    }
    setBulkBusy(true);
    setBulkFeedback(null);
    try {
      const count = selectedArray.length;
      await onBulkDeleteQuizzes(selectedArray);
      setSelectedIds(new Set());
      setBulkCommonOpen(false);
      setBulkFeedback(`Đã xóa thành công ${count} bộ đề.`);
    } catch {
      setBulkFeedback('Không thể xóa hàng loạt lúc này. Vui lòng thử lại.');
    } finally {
      setBulkBusy(false);
    }
  };

  const clearFilters = () => {
    setSearchQuery('');
    setCourseFilter('all');
    setStatusFilter('all');
  };

  if (myQuizzes.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Bạn chưa tạo bộ đề nào. Hãy bắt đầu tạo bộ đề đầu tiên ngay!
        </p>
        <Link
          to="/create"
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-indigo-700 love:bg-pink-500 love:hover:bg-pink-600"
        >
          <Plus className="h-4 w-4" /> Tạo đề mới
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 1. KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span>Tổng bộ đề</span>
            <Layers className="h-3.5 w-3.5 text-indigo-500 love:text-pink-500" />
          </div>
          <div className="mt-1 text-xl font-black text-slate-900 dark:text-white">{kpis.total}</div>
          <div className="mt-0.5 text-[10px] text-slate-400">
            {kpis.publicCount} công khai • {kpis.unlistedCount} qua link • {kpis.privateCount} riêng tư
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span>Tổng câu hỏi</span>
            <BookOpen className="h-3.5 w-3.5 text-emerald-500" />
          </div>
          <div className="mt-1 text-xl font-black text-slate-900 dark:text-white">
            {kpis.totalQuestions.toLocaleString('vi-VN')}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-400">Đã biên soạn trên hệ thống</div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span>Tổng lượt làm</span>
            <Users className="h-3.5 w-3.5 text-sky-500" />
          </div>
          <div className="mt-1 text-xl font-black text-slate-900 dark:text-white">
            {kpis.totalAttempts.toLocaleString('vi-VN')}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-400">Lượt thi từ cộng đồng</div>
        </div>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === 'featured' ? 'all' : 'featured'))}
          className={`rounded-2xl border p-3.5 text-left shadow-2xs transition ${
            statusFilter === 'featured'
              ? 'border-orange-400 bg-orange-50/70 ring-1 ring-orange-300 dark:border-orange-700 dark:bg-orange-950/40 love:border-pink-400 love:bg-pink-50'
              : 'border-slate-200 bg-white hover:border-orange-300 dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span>Đề đang Hype</span>
            <Flame className="h-3.5 w-3.5 text-orange-500" />
          </div>
          <div className="mt-1 text-xl font-black text-orange-600 dark:text-orange-400 love:text-pink-600">
            {kpis.hypedCount}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-400">
            {statusFilter === 'featured' ? 'Đang lọc đề Hype • Bấm để bỏ' : 'Bấm để lọc đề tâm đắc'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === 'has_reports' ? 'all' : 'has_reports'))}
          className={`col-span-2 rounded-2xl border p-3.5 text-left shadow-2xs transition sm:col-span-1 ${
            statusFilter === 'has_reports'
              ? 'border-rose-400 bg-rose-50/80 ring-1 ring-rose-300 dark:border-rose-700 dark:bg-rose-950/40'
              : kpis.reportedQuizCount > 0
                ? 'border-rose-200 bg-rose-50/40 hover:border-rose-300 dark:border-rose-900/50 dark:bg-rose-950/20'
                : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span>Báo lỗi cần xử lý</span>
            <AlertTriangle
              className={`h-3.5 w-3.5 ${
                kpis.reportedQuizCount > 0 ? 'text-rose-500' : 'text-slate-400'
              }`}
            />
          </div>
          <div
            className={`mt-1 text-xl font-black ${
              kpis.reportedQuizCount > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            {kpis.reportedQuizCount}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-400">
            {kpis.totalOpenReports > 0
              ? `${kpis.totalOpenReports} báo lỗi mở • Bấm để lọc`
              : 'Không có báo lỗi tồn đọng'}
          </div>
        </button>
      </div>

      {/* 2. Creator Workspace Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search */}
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên đề hoặc mã đề (VD: PHIL105)..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-8 pl-9 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:focus:border-pink-400 love:focus:bg-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Xóa tìm kiếm"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Course Filter */}
          <div className="w-full min-w-0 sm:w-56">
            <SearchableCombobox
              value={(() => {
                if (courseFilter === 'all') return '';
                const found = courseOptions.find((c) => c.id === courseFilter);
                return found ? (found.code ? `${found.code} — ${found.name}` : found.name) : '';
              })()}
              onChange={(label) => {
                if (!label) {
                  setCourseFilter('all');
                  return;
                }
                const found = courseOptions.find(
                  (c) => (c.code ? `${c.code} — ${c.name}` : c.name) === label,
                );
                if (found) setCourseFilter(found.id);
              }}
              options={courseOptions.map((c) => ({
                name: c.code ? `${c.code} — ${c.name}` : c.name,
                abbr: c.code || undefined,
              }))}
              placeholder={`Tất cả ${courseTerm} (${courseOptions.length})`}
              searchPlaceholder={`Tìm ${courseTerm}...`}
              hideAnonymous
              allOptionLabel={`Tất cả ${courseTerm} (${courseOptions.length})`}
              triggerClassName="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 py-2 pl-3 pr-8 text-left text-xs font-semibold text-slate-700 outline-none transition focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 love:border-pink-200 love:bg-white love:text-rose-950"
            />
          </div>

          {/* Status Filter */}
          <div className="min-w-0 sm:w-52">
            <CustomSelect<StatusFilter>
              value={statusFilter}
              onChange={setStatusFilter}
              size="sm"
              ariaLabel="Lọc theo trạng thái"
              options={[
                { value: 'all', label: 'Mọi trạng thái' },
                { value: 'featured', label: 'Đang Hype 🔥' },
                { value: 'has_reports', label: 'Có báo lỗi ⚠️' },
                { value: 'public', label: 'Công khai' },
                { value: 'unlisted', label: 'Không công khai (Qua link)' },
                { value: 'private', label: 'Riêng tư' },
                { value: 'archived', label: 'Lưu trữ cũ' },
              ]}
            />
          </div>

          {/* Sort */}
          <div className="min-w-0 sm:w-48">
            <CustomSelect<SortOption>
              value={sortBy}
              onChange={setSortBy}
              size="sm"
              align="right"
              ariaLabel="Sắp xếp bộ đề"
              options={[
                { value: 'priority', label: 'Ưu tiên báo lỗi / Hype' },
                { value: 'newest', label: 'Mới nhất' },
                { value: 'most_attempted', label: 'Nhiều lượt làm nhất' },
                { value: 'most_questions', label: 'Nhiều câu nhất' },
              ]}
            />
          </div>

          {/* View Mode Toggle */}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-950 love:border-pink-200">
            <button
              type="button"
              onClick={() => handleChangeViewMode('grid')}
              title="Dạng thẻ (Grid)"
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                viewMode === 'grid'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white love:bg-pink-500 love:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Thẻ</span>
            </button>
            <button
              type="button"
              onClick={() => handleChangeViewMode('table')}
              title="Dạng bảng gọn (Table)"
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white love:bg-pink-500 love:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Bảng</span>
            </button>
          </div>

          {/* Primary Create CTA */}
          <Link
            to="/create"
            className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold whitespace-nowrap text-white shadow-xs transition hover:bg-indigo-700 love:bg-pink-500 love:hover:bg-pink-600"
          >
            <Plus className="h-4 w-4" /> Tạo đề mới
          </Link>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            Đang hiển thị <strong className="text-slate-800 dark:text-slate-200">{filteredQuizzes.length}</strong> / {myQuizzes.length} bộ đề
          </span>
          <div className="flex flex-wrap items-center gap-3">
            {filteredQuizzes.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAllFiltered}
                className="font-bold text-indigo-600 hover:underline dark:text-indigo-400 love:text-pink-600"
              >
                {allFilteredSelected
                  ? `Bỏ chọn (${filteredQuizzes.length})`
                  : `Chọn tất cả đang lọc (${filteredQuizzes.length})`}
              </button>
            )}
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={clearSelection}
                className="font-bold text-slate-500 hover:underline dark:text-slate-300"
              >
                Bỏ chọn tất cả
              </button>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="font-bold text-indigo-600 hover:underline dark:text-indigo-400 love:text-pink-600"
              >
                Xóa bộ lọc
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bulk Action Toolbar */}
      {(selectedIds.size > 0 || bulkFeedback) && (
        <div className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/75 p-3.5 shadow-xs dark:border-indigo-800/70 dark:bg-indigo-950/35 love:border-pink-200 love:bg-pink-50/70">
          {selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-extrabold text-white love:bg-pink-500">
                  Đã chọn {selectedIds.size} bộ đề
                </span>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={clearSelection}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Bỏ chọn
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void runBulkPatch({ visibility: 'public' }, 'Công khai')}
                  className="rounded-xl border border-emerald-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
                >
                  Công khai
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void runBulkPatch({ visibility: 'unlisted' }, 'Qua link')}
                  className="rounded-xl border border-sky-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-50 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-300"
                >
                  Qua link
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void runBulkPatch({ visibility: 'private' }, 'Riêng tư')}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Riêng tư
                </button>

                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void runBulkPatch({ is_archived: true }, 'Lưu trữ (Form cũ)')}
                  className="rounded-xl border border-amber-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-amber-800 hover:bg-amber-50 disabled:opacity-50 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-300"
                >
                  Bật lưu trữ
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void runBulkPatch({ is_archived: false }, 'Bỏ lưu trữ')}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Bỏ lưu trữ
                </button>

                <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
                  <input
                    type="number"
                    min={1}
                    max={300}
                    value={bulkMinutes}
                    onChange={(e) => setBulkMinutes(e.target.value)}
                    placeholder="Phút"
                    className="w-14 bg-transparent px-2 py-1 text-[11px] font-semibold text-slate-900 outline-none dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={bulkBusy || !bulkMinutes}
                    onClick={() => void handleApplyBulkMinutes()}
                    className="rounded-lg bg-indigo-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    Áp dụng
                  </button>
                </div>

                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setBulkCommonOpen((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition ${
                    bulkCommonOpen
                      ? 'border-indigo-500 bg-indigo-600 text-white'
                      : 'border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Sửa chung...
                </button>

                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkDelete()}
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Xóa ({selectedIds.size})
                </button>
              </div>
            </div>
          )}

          {bulkCommonOpen && selectedIds.size > 0 && (
            <div className="grid gap-2.5 rounded-2xl border border-indigo-200/80 bg-white p-3.5 sm:grid-cols-2 lg:grid-cols-5 dark:border-slate-700 dark:bg-slate-900">
              <div>
                <label className="mb-1 block text-[10px] font-bold text-slate-500 uppercase">
                  Chuyển {courseTerm}
                </label>
                <CustomSelect<string>
                  value={bulkCourseId}
                  onChange={setBulkCourseId}
                  searchable
                  searchPlaceholder="Tìm mã/tên môn..."
                  size="sm"
                  options={[
                    { value: '__keep__', label: 'Giữ nguyên' },
                    ...allCoursesList.map((c) => ({
                      value: c.id,
                      label: `${c.code} — ${c.name}`,
                    })),
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold text-slate-500 uppercase">
                  Độ khó
                </label>
                <CustomSelect<'__keep__' | Difficulty>
                  value={bulkDifficulty}
                  onChange={setBulkDifficulty}
                  size="sm"
                  options={[
                    { value: '__keep__', label: 'Giữ nguyên' },
                    { value: 'easy', label: 'Cơ bản' },
                    { value: 'medium', label: 'Trung bình' },
                    { value: 'hard', label: 'Nâng cao' },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold text-slate-500 uppercase">
                  Mục đích
                </label>
                <CustomSelect<'__keep__' | QuizPurpose>
                  value={bulkPurpose}
                  onChange={setBulkPurpose}
                  size="sm"
                  options={[
                    { value: '__keep__', label: 'Giữ nguyên' },
                    { value: 'exam', label: 'Kiểm tra' },
                    { value: 'learn_new', label: 'Ôn tập (Học bài mới)' },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold text-slate-500 uppercase">
                  Trộn câu hỏi
                </label>
                <CustomSelect<'__keep__' | 'on' | 'off'>
                  value={bulkShuffleQ}
                  onChange={setBulkShuffleQ}
                  size="sm"
                  options={[
                    { value: '__keep__', label: 'Giữ nguyên' },
                    { value: 'on', label: 'Bật trộn câu' },
                    { value: 'off', label: 'Tắt trộn câu' },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold text-slate-500 uppercase">
                  Đảo đáp án
                </label>
                <CustomSelect<'__keep__' | 'on' | 'off'>
                  value={bulkShuffleO}
                  onChange={setBulkShuffleO}
                  size="sm"
                  options={[
                    { value: '__keep__', label: 'Giữ nguyên' },
                    { value: 'on', label: 'Bật đảo đáp án' },
                    { value: 'off', label: 'Tắt đảo đáp án' },
                  ]}
                />
              </div>
              <div className="flex items-center justify-end gap-2 sm:col-span-2 lg:col-span-5">
                <button
                  type="button"
                  onClick={() => setBulkCommonOpen(false)}
                  className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleApplyBulkCommon()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {bulkBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Áp dụng thay đổi
                </button>
              </div>
            </div>
          )}

          {bulkFeedback && (
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-indigo-800 dark:text-indigo-200">
              <span>{bulkFeedback}</span>
              <button
                type="button"
                onClick={() => setBulkFeedback(null)}
                aria-label="Đóng thông báo"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* 3. Results: Empty / Grid / Table */}
      {filteredQuizzes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]">
          Không tìm thấy bộ đề nào khớp với bộ lọc hiện tại.
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredQuizzes.map((q) => {
            const canHype =
              q.visibility === 'public' && !q.is_archived && (q.question_count ?? 0) >= 10;
            const isHyped = Boolean(q.is_author_featured && !q.is_archived);
            const isCopied = copiedQuizId === q.id;
            const shortSchool = formatShortSchoolName(q.course?.school);
            const progress = progressByQuiz[q.id];
            const hasDone = Boolean(progress?.userAttempts);
            const isSelected = selectedIds.has(q.id);
            return (
              <div
                key={q.id}
                className={`flex min-w-0 flex-col justify-between rounded-2xl border p-5 transition hover:shadow-md ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-50/35 ring-2 ring-indigo-300/70 dark:border-indigo-500 dark:bg-indigo-950/25'
                    : (q.open_reports_count ?? 0) > 0
                      ? 'border-rose-300 bg-rose-50/40 dark:border-rose-900/60 dark:bg-rose-950/20'
                      : isHyped
                        ? 'border-rose-400 bg-gradient-to-b from-rose-50/45 via-white to-white ring-2 ring-rose-300/75 shadow-xs dark:border-orange-500/80 dark:bg-slate-900 dark:bg-none dark:ring-orange-700/50 love:border-pink-500 love:ring-pink-300/80'
                        : hasDone
                          ? 'border-emerald-300/85 bg-gradient-to-b from-emerald-50/35 via-white to-white dark:border-emerald-800/70 dark:bg-slate-900 dark:bg-none'
                          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]'
                }`}
              >
                <div className="min-w-0">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectId(q.id)}
                        aria-label={`Chọn bộ đề ${q.title}`}
                        className="h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span
                        className={`rounded-lg px-2.5 py-0.5 text-[11px] font-semibold ${
                          getCourseColor(q.course?.code, q.course?.category).badge
                        }`}
                      >
                        {q.course?.name || `${courseTermTitle} chung`}
                      </span>
                      {shortSchool && (
                        <span className="max-w-[140px] truncate rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-300">
                          {shortSchool}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isHyped && (
                        <span
                          title={`Đề tâm đắc do tác giả Hype trong ${courseTerm} này`}
                          className="inline-flex items-center gap-0.5 rounded-lg border border-orange-300/80 bg-gradient-to-r from-amber-50 to-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-700 dark:border-orange-700/70 dark:from-amber-950/60 dark:to-orange-950/60 dark:text-orange-300 love:border-pink-300 love:from-pink-50 love:to-amber-50 love:text-pink-700"
                        >
                          🔥 Tâm đắc
                        </span>
                      )}
                      <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        {q.share_code}
                      </span>
                      <QuizDifficultyBadge difficulty={q.difficulty} />
                      <span
                        className={`inline-flex items-center gap-0.5 rounded-lg border px-2 py-0.5 text-[11px] font-bold ${
                          q.purpose === 'learn_new'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300'
                        }`}
                      >
                        {q.purpose === 'learn_new' ? '🌱 Học bài mới' : '📝 Kiểm tra'}
                      </span>
                      {q.language === 'en' && (
                        <span
                          title="Bộ đề Tiếng Anh học thuật (hệ K / EMI)"
                          className="inline-flex items-center gap-0.5 rounded-lg border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300"
                        >
                          🌐 EN
                        </span>
                      )}
                      <QuizArchivedBadge isArchived={q.is_archived} />
                      {onChangeQuizVisibility ? (
                        <div className="w-28 shrink-0">
                          <CustomSelect<Visibility>
                            value={q.visibility}
                            onChange={(nextVal) => onChangeQuizVisibility(q, nextVal)}
                            disabled={changingVisibilityQuizId === q.id}
                            size="sm"
                            ariaLabel={`Đổi chế độ hiển thị cho ${q.title}`}
                            options={[
                              { value: 'public', label: 'Công khai' },
                              { value: 'unlisted', label: 'Qua link' },
                              { value: 'private', label: 'Riêng tư' },
                            ]}
                          />
                        </div>
                      ) : (
                        <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {q.visibility === 'public'
                            ? 'Công khai'
                            : q.visibility === 'unlisted'
                              ? 'Qua link'
                              : 'Riêng tư'}
                        </span>
                      )}
                      {(q.open_reports_count ?? 0) > 0 && (
                        <Link
                          to={`/edit/${q.id}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700 hover:bg-rose-200 dark:bg-rose-950/60 dark:text-rose-300"
                        >
                          <AlertTriangle className="h-3 w-3" /> {q.open_reports_count} báo lỗi
                        </Link>
                      )}
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <CourseArtwork
                      code={q.course?.code}
                      category={q.course?.category}
                      name={q.course?.name}
                      size="sm"
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base leading-snug font-bold text-slate-900 dark:text-white">
                        {q.title}
                      </h3>
                      {q.description && (
                        <div className="mt-1.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                          <MathChemRenderer content={q.description} />
                        </div>
                      )}
                    </div>
                  </div>

                  {visibilityNotice && visibilityNotice.quizId === q.id && (
                    <div className="mt-2.5 flex items-start justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
                      <span>{visibilityNotice.message}</span>
                      {onDismissVisibilityNotice && (
                        <button
                          type="button"
                          onClick={onDismissVisibilityNotice}
                          aria-label="Đóng thông báo"
                          className="shrink-0 text-amber-700 hover:text-amber-900 dark:text-amber-300"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800 love:border-pink-100">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <Atom className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                      {q.question_count ?? 0} câu
                    </span>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      {q.time_limit_minutes}p
                    </span>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <Users className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                      {(q.attempt_count ?? 0).toLocaleString('vi-VN')} lượt làm
                    </span>
                    {q.created_at && (
                      <span
                        title={`Ngày tạo: ${new Date(q.created_at).toLocaleString('vi-VN')}`}
                        className="inline-flex items-center gap-1 whitespace-nowrap text-slate-400 dark:text-slate-500"
                      >
                        <Calendar className="h-3.5 w-3.5 shrink-0" />
                        {new Date(q.created_at).toLocaleDateString('vi-VN', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                        })}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {canHype && (
                      <button
                        type="button"
                        disabled={togglingFeaturedQuizId === q.id}
                        onClick={() => onToggleFeaturedQuiz(q)}
                        title={
                          isHyped
                            ? 'Bỏ chọn Đề tâm đắc cho học phần này'
                            : 'Hype đề này thành Đề tâm đắc của bạn trong học phần'
                        }
                        className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition disabled:opacity-60 ${
                          isHyped
                            ? 'border-orange-400 bg-gradient-to-r from-amber-50 to-orange-100 text-orange-700 hover:from-amber-100 hover:to-orange-200 dark:border-orange-700 dark:from-amber-950/70 dark:to-orange-950/70 dark:text-orange-300 love:border-pink-400 love:from-pink-50 love:to-amber-50 love:text-pink-700'
                            : 'border-slate-200 text-slate-600 hover:border-orange-300 hover:bg-orange-50/70 hover:text-orange-700 dark:border-slate-700 dark:text-slate-300 dark:hover:border-orange-800 dark:hover:bg-orange-950/40 dark:hover:text-orange-300'
                        }`}
                      >
                        {togglingFeaturedQuizId === q.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Flame className={`h-3.5 w-3.5 ${isHyped ? 'fill-orange-500 text-orange-500' : ''}`} />
                        )}
                        <span>{isHyped ? 'Đang Hype ✓' : 'Hype'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleCopyShareLink(q)}
                      title="Copy link chia sẻ"
                      className={`rounded-xl border p-1.5 transition ${
                        isCopied
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-600 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-400'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {isCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>

                    <button
                      type="button"
                      disabled={togglingArchiveQuizId === q.id}
                      onClick={() => onToggleArchiveQuiz(q)}
                      title={
                        q.is_archived
                          ? 'Bỏ mác đề form cũ / hiển thị lại mặc định'
                          : 'Gắn mác Đề form cũ / Lưu trữ'
                      }
                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition disabled:opacity-60 ${
                        q.is_archived
                          ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/50'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {togglingArchiveQuizId === q.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Archive className="h-3.5 w-3.5" />
                      )}
                      <span className="hidden sm:inline">
                        {q.is_archived ? 'Bỏ lưu trữ' : 'Lưu trữ'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setStatsQuiz(q)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50/70 px-2 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                      title="Thống kê câu hay sai"
                    >
                      <BarChart2 className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Thống kê</span>
                    </button>

                    <Link
                      to={`/edit/${q.id}`}
                      className="rounded-xl border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      title="Chỉnh sửa"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </Link>

                    <QuizAttemptedBadge progress={progress} />

                    <Link
                      to={`/quiz/${q.id}`}
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 love:bg-pink-500 love:hover:bg-pink-600"
                    >
                      {hasDone ? (
                        <>
                          <RotateCcw className="h-3.5 w-3.5" /> Làm lại
                        </>
                      ) : (
                        <>
                          <BookOpen className="h-3.5 w-3.5" /> Mở
                        </>
                      )}
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Compact Table View */
        <div className="space-y-2.5">
          {visibilityNotice && (
            <div className="flex items-start justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
              <span>{visibilityNotice.message}</span>
              {onDismissVisibilityNotice && (
                <button
                  type="button"
                  onClick={onDismissVisibilityNotice}
                  aria-label="Đóng thông báo"
                  className="shrink-0 text-amber-700 hover:text-amber-900 dark:text-amber-300"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400 love:border-pink-100 love:bg-pink-50/40">
                <th className="w-10 px-3 py-3">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    aria-label="Chọn tất cả (đang hiển thị)"
                    className="h-4 w-4 cursor-pointer rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                </th>
                <th className="px-4 py-3">Bộ đề & Mã</th>
                <th className="px-3 py-3">{courseTermTitle}</th>
                <th className="px-3 py-3">Số câu / Lượt làm</th>
                <th className="px-3 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Thao tác nhanh</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 love:divide-pink-100">
              {filteredQuizzes.map((q) => {
                const canHype =
                  q.visibility === 'public' && !q.is_archived && (q.question_count ?? 0) >= 10;
                const isHyped = Boolean(q.is_author_featured && !q.is_archived);
                const isCopied = copiedQuizId === q.id;
                const isSelected = selectedIds.has(q.id);
                return (
                  <tr
                    key={q.id}
                    className={`transition hover:bg-slate-50/70 dark:hover:bg-slate-800/40 love:hover:bg-pink-50/40 ${
                      isSelected
                        ? 'bg-indigo-50/50 dark:bg-indigo-950/25'
                        : (q.open_reports_count ?? 0) > 0
                          ? 'bg-rose-50/30 dark:bg-rose-950/10'
                          : isHyped
                            ? 'bg-orange-50/20 dark:bg-orange-950/10'
                            : ''
                    }`}
                  >
                    <td className="w-10 px-3 py-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectId(q.id)}
                        aria-label={`Chọn bộ đề ${q.title}`}
                        className="h-4 w-4 cursor-pointer rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                    </td>
                    <td className="max-w-[300px] px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-emerald-600 dark:text-emerald-400">
                          {q.share_code}
                        </span>
                        <QuizDifficultyBadge difficulty={q.difficulty} compact />
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                            q.purpose === 'learn_new'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300'
                          }`}
                        >
                          {q.purpose === 'learn_new' ? '🌱 Học bài mới' : '📝 Kiểm tra'}
                        </span>
                        {q.language === 'en' && (
                          <span
                            title="Bộ đề Tiếng Anh học thuật"
                            className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300"
                          >
                            🌐 EN
                          </span>
                        )}
                        {isHyped && (
                          <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-orange-700 dark:bg-orange-950/70 dark:text-orange-300 love:bg-pink-100 love:text-pink-700">
                            🔥 Tâm đắc
                          </span>
                        )}
                      </div>
                      <Link
                        to={`/quiz/${q.id}`}
                        className="mt-0.5 line-clamp-1 font-bold text-slate-900 hover:text-indigo-600 dark:text-white dark:hover:text-indigo-400"
                      >
                        {q.title}
                      </Link>
                    </td>

                    <td className="px-3 py-3 whitespace-nowrap">
                      {q.course?.name ? (
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold ${
                            getCourseColor(q.course.code, q.course.category).badge
                          }`}
                        >
                          {q.course.code || q.course.name}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    <td className="px-3 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                      <span className="font-semibold">{q.question_count ?? 0}</span> câu •{' '}
                      <span className="font-semibold">
                        {(q.attempt_count ?? 0).toLocaleString('vi-VN')}
                      </span>{' '}
                      lượt
                    </td>

                    <td className="px-3 py-3">
                      <div className="flex flex-wrap items-center gap-1">
                        {onChangeQuizVisibility ? (
                          <div className="w-28">
                            <CustomSelect<Visibility>
                              value={q.visibility}
                              onChange={(nextVal) => onChangeQuizVisibility(q, nextVal)}
                              disabled={changingVisibilityQuizId === q.id}
                              size="sm"
                              ariaLabel={`Đổi chế độ hiển thị cho ${q.title}`}
                              options={[
                                { value: 'public', label: 'Công khai' },
                                { value: 'unlisted', label: 'Qua link' },
                                { value: 'private', label: 'Riêng tư' },
                              ]}
                            />
                          </div>
                        ) : (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {q.visibility === 'public'
                              ? 'Công khai'
                              : q.visibility === 'unlisted'
                                ? 'Qua link'
                                : 'Riêng tư'}
                          </span>
                        )}
                        <QuizArchivedBadge isArchived={q.is_archived} compact />
                        {(q.open_reports_count ?? 0) > 0 && (
                          <Link
                            to={`/edit/${q.id}`}
                            className="inline-flex items-center gap-0.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                          >
                            <AlertTriangle className="h-3 w-3" /> {q.open_reports_count}
                          </Link>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {canHype && (
                          <button
                            type="button"
                            disabled={togglingFeaturedQuizId === q.id}
                            onClick={() => onToggleFeaturedQuiz(q)}
                            title={isHyped ? 'Bỏ Hype' : 'Hype đề này'}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                              isHyped
                                ? 'border-orange-400 bg-orange-50 text-orange-700 dark:border-orange-700 dark:bg-orange-950/50 dark:text-orange-300 love:border-pink-400 love:bg-pink-50 love:text-pink-700'
                                : 'border-slate-200 text-slate-600 hover:bg-orange-50 dark:border-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {togglingFeaturedQuizId === q.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Flame className={`h-3 w-3 ${isHyped ? 'fill-orange-500 text-orange-500' : ''}`} />
                            )}
                            <span>{isHyped ? 'Hype ✓' : 'Hype'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCopyShareLink(q)}
                          title="Copy link"
                          className={`rounded-lg border p-1.5 transition ${
                            isCopied
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-600'
                              : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {isCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          disabled={togglingArchiveQuizId === q.id}
                          onClick={() => onToggleArchiveQuiz(q)}
                          title={q.is_archived ? 'Bỏ lưu trữ' : 'Lưu trữ'}
                          className={`rounded-lg border p-1.5 transition ${
                            q.is_archived
                              ? 'border-amber-300 bg-amber-50 text-amber-700'
                              : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {togglingArchiveQuizId === q.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Archive className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setStatsQuiz(q)}
                          title="Thống kê câu hay sai"
                          className="rounded-lg border border-rose-200 bg-rose-50/70 p-1.5 text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                        >
                          <BarChart2 className="h-3.5 w-3.5" />
                        </button>
                        <Link
                          to={`/edit/${q.id}`}
                          title="Chỉnh sửa"
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </Link>
                        <Link
                          to={`/quiz/${q.id}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700 love:bg-pink-500 love:hover:bg-pink-600"
                        >
                          Mở
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>
      )}

      <QuizQuestionErrorStatsModal quiz={statsQuiz} onClose={() => setStatsQuiz(null)} />
    </div>
  );
};
