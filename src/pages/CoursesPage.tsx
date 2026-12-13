import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Archive,
  Atom,
  Bookmark,
  BookOpen,
  ChevronDown,
  Clock,
  Copy,
  Check,
  Filter,
  FlaskConical,
  Plus,
  QrCode,
  RotateCcw,
  ScanLine,
  Search,
  Star,
  Trash2,
  Users,
  Edit3,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { getCached, invalidateCache, loadSWR } from '../lib/cache';
import {
  BOOKMARKS_CHANGED_EVENT,
  fetchBookmarkIds,
  getBookmarkCacheKey,
  toggleQuizBookmark,
} from '../lib/bookmarks';
import {
  COURSE_CATEGORIES,
  COURSE_FILTER_TABS,
  COURSE_MATERIAL_COUNTS_CACHE_KEY,
  COURSES_CACHE_KEY,
  CUSTOM_COURSE_DEFAULT_CATEGORY,
  fetchAllCourses,
  fetchCourseMaterialCounts,
  filterVisibleCourses,
  getCourseMaterialCount,
  groupCoursesByCategory,
  sortCoursesByMaterials,
  validateNewCourse,
  type CourseMaterialCountsMap,
} from '../lib/courses';
import { getCourseColor } from '../lib/courseColors';
import { GUEST_SYNCED_EVENT } from '../lib/guestStorage';
import { aggregateRatingsByQuiz } from '../lib/ratings';
import { getQuestionMaxWeight } from '../lib/scoring';
import {
  fetchUserQuizProgress,
  getUserQuizProgressCacheKey,
  type UserQuizProgress,
} from '../lib/userQuizProgress';
import { normalizeVietnamese } from '../lib/vietnamese';
import type { Course, Difficulty, QuestionType, Quiz } from '../types/database';
import { CourseCard } from '../components/CourseCard';
import { MathChemRenderer } from '../components/MathChemRenderer';
import { GuestNoticeBanner } from '../components/GuestNoticeBanner';
import {
  normalizeQuizDifficulty,
  QUIZ_DIFFICULTY_OPTIONS,
  QuizDifficultyBadge,
} from '../components/QuizDifficultyBadge';
import { QuizArchivedBadge } from '../components/QuizArchivedBadge';
import { QuizAttemptedBadge } from '../components/QuizAttemptedBadge';
import { QuizQrModal } from '../components/QuizQrModal';

interface CourseQuizItem extends Quiz {
  total_weight?: number;
  has_mcq?: boolean;
  has_true_false?: boolean;
  has_short_answer?: boolean;
}

interface RawQuizQuestionMeta {
  question_type?: QuestionType | null;
  options?: string[] | null;
}

interface CoursesQuizzesCachePayload {
  quizzes: CourseQuizItem[];
  followingIds: string[];
}

export const CoursesPage: React.FC = () => {
  const { courseId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const quizzesCacheKey = `quizzes:courses:v2:${user?.id ?? 'guest'}`;
  const progressCacheKey = getUserQuizProgressCacheKey(user?.id);

  const initialCoursesCache = getCached<Course[]>(COURSES_CACHE_KEY);
  const initialCountsCache = getCached<CourseMaterialCountsMap>(COURSE_MATERIAL_COUNTS_CACHE_KEY);
  const initialQuizzesCache = getCached<CoursesQuizzesCachePayload>(quizzesCacheKey);
  const initialBookmarksCache = getCached<string[]>(getBookmarkCacheKey(user?.id));
  const initialProgressCache = getCached<Record<string, UserQuizProgress>>(progressCacheKey);

  const [allCourses, setAllCourses] = useState<Course[]>(() => initialCoursesCache?.data ?? []);
  const [materialCounts, setMaterialCounts] = useState<CourseMaterialCountsMap>(
    () => initialCountsCache?.data ?? {},
  );
  const [showCourseDirectory, setShowCourseDirectory] = useState(false);
  const [quizzes, setQuizzes] = useState<CourseQuizItem[]>(() => initialQuizzesCache?.data.quizzes ?? []);
  const [selectedCategory, setSelectedCategory] = useState<string>('Tất cả');
  const [selectedCourseId, setSelectedCourseId] = useState<string>(courseId || 'all');
  const [selectedDifficulty, setSelectedDifficulty] = useState<'all' | Difficulty>('all');
  const [completionFilter, setCompletionFilter] = useState<'all' | 'todo' | 'done' | 'improve'>('all');
  const [formatFilter, setFormatFilter] = useState<'all' | 'tf' | 'short' | 'full_3'>('all');
  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [onlyMine, setOnlyMine] = useState(false);
  const [onlyFollowing, setOnlyFollowing] = useState(false);
  const [onlyBookmarked, setOnlyBookmarked] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [sortBy, setSortBy] = useState<
    'newest' | 'highest_rated' | 'most_attempted' | 'heaviest' | 'lightest'
  >('newest');
  const [followingIds, setFollowingIds] = useState<Set<string>>(
    () => new Set(initialQuizzesCache?.data.followingIds ?? []),
  );
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(
    () => new Set(initialBookmarksCache?.data ?? []),
  );
  const [progressByQuiz, setProgressByQuiz] = useState<Record<string, UserQuizProgress>>(
    () => initialProgressCache?.data ?? {},
  );
  const [loading, setLoading] = useState<boolean>(() => !initialQuizzesCache);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [qrQuiz, setQrQuiz] = useState<Quiz | null>(null);

  // Add custom course modal
  const [showAddCourse, setShowAddCourse] = useState(false);
  const [newCourseCode, setNewCourseCode] = useState('');
  const [newCourseName, setNewCourseName] = useState('');
  const [newCourseCat, setNewCourseCat] = useState<string>(CUSTOM_COURSE_DEFAULT_CATEGORY);
  const [newCourseDesc, setNewCourseDesc] = useState('');
  const [creatingCourse, setCreatingCourse] = useState(false);
  const [courseError, setCourseError] = useState('');

  useEffect(() => {
    setSelectedCourseId(courseId || 'all');
  }, [courseId]);

  useEffect(() => {
    let active = true;
    const isActive = () => active;

    void loadSWR<Course[]>(
      COURSES_CACHE_KEY,
      fetchAllCourses,
      (list) => setAllCourses(list),
      { isActive },
    );

    void loadSWR<CourseMaterialCountsMap>(
      COURSE_MATERIAL_COUNTS_CACHE_KEY,
      fetchCourseMaterialCounts,
      (map) => setMaterialCounts(map),
      { isActive },
    );

    void loadSWR<CoursesQuizzesCachePayload>(
      quizzesCacheKey,
      async () => {
        const [qRes, rRes, fRes] = await Promise.all([
          supabase
            .from('quizzes')
            .select(
              '*, course:courses(*), author:profiles!quizzes_author_id_fkey(id, full_name, student_class), questions(question_type, options), attempts(count)',
            )
            .order('is_official', { ascending: false })
            .order('created_at', { ascending: false }),
          supabase.from('quiz_ratings').select('quiz_id, rating'),
          user
            ? supabase.from('user_follows').select('following_id').eq('follower_id', user.id)
            : Promise.resolve({ data: null }),
        ]);

        if (qRes.error) throw qRes.error;
        const ratingMap = rRes.data
          ? aggregateRatingsByQuiz(rRes.data as Array<{ quiz_id: string; rating: number }>)
          : new Map();
        const mapped: CourseQuizItem[] = (
          (qRes.data as Array<
            Quiz & { questions?: RawQuizQuestionMeta[]; attempts?: Array<{ count: number }> }
          >) ?? []
        ).map((q) => {
          const r = ratingMap.get(q.id);
          const qRows = Array.isArray(q.questions) ? q.questions : [];
          let totalWeight = 0;
          let hasMcq = false;
          let hasTf = false;
          let hasShort = false;
          for (const item of qRows) {
            totalWeight += getQuestionMaxWeight({
              question_type: item.question_type ?? undefined,
              options: item.options,
            });
            if (item.question_type === 'true_false') hasTf = true;
            else if (item.question_type === 'short_answer') hasShort = true;
            else hasMcq = true;
          }
          return {
            ...q,
            question_count: qRows.length,
            total_weight: totalWeight,
            has_mcq: hasMcq,
            has_true_false: hasTf,
            has_short_answer: hasShort,
            attempt_count: q.attempts?.[0]?.count ?? 0,
            rating_avg: r?.avg ?? 0,
            rating_count: r?.count ?? 0,
          };
        });
        const fIds = fRes.data
          ? (fRes.data as Array<{ following_id: string }>).map((r) => r.following_id)
          : [];
        return { quizzes: mapped, followingIds: fIds };
      },
      (payload) => {
        setQuizzes(payload.quizzes);
        setFollowingIds(new Set(payload.followingIds));
      },
      {
        isActive,
        onLoading: (val) => setLoading(val),
      },
    );

    return () => {
      active = false;
    };
  }, [quizzesCacheKey, user?.id]);

  useEffect(() => {
    let active = true;
    const loadBookmarks = () => {
      void loadSWR<string[]>(
        getBookmarkCacheKey(user?.id),
        () => fetchBookmarkIds(user?.id),
        (ids) => setBookmarkedIds(new Set(ids)),
        { isActive: () => active },
      );
    };
    loadBookmarks();
    window.addEventListener(BOOKMARKS_CHANGED_EVENT, loadBookmarks);
    return () => {
      active = false;
      window.removeEventListener(BOOKMARKS_CHANGED_EVENT, loadBookmarks);
    };
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    const loadProgress = () => {
      void loadSWR<Record<string, UserQuizProgress>>(
        progressCacheKey,
        () => fetchUserQuizProgress(user?.id),
        (map) => setProgressByQuiz(map),
        { isActive: () => active },
      );
    };
    loadProgress();
    window.addEventListener(GUEST_SYNCED_EVENT, loadProgress);
    return () => {
      active = false;
      window.removeEventListener(GUEST_SYNCED_EVENT, loadProgress);
    };
  }, [progressCacheKey, user?.id]);

  const handleToggleBookmark = async (quizId: string) => {
    const currently = bookmarkedIds.has(quizId);
    setBookmarkedIds((prev) => {
      const next = new Set(prev);
      if (currently) next.delete(quizId);
      else next.add(quizId);
      return next;
    });
    try {
      await toggleQuizBookmark(quizId, currently, user?.id);
    } catch {
      setBookmarkedIds((prev) => {
        const next = new Set(prev);
        if (currently) next.add(quizId);
        else next.delete(quizId);
        return next;
      });
    }
  };

  const baseFilteredQuizzes = useMemo(() => {
    const qNorm = normalizeVietnamese(query);
    return quizzes.filter((quiz) => {
      if (selectedCategory !== 'Tất cả' && quiz.course?.category !== selectedCategory) return false;
      if (selectedCourseId !== 'all' && quiz.course_id !== selectedCourseId) return false;
      if (
        selectedDifficulty !== 'all' &&
        normalizeQuizDifficulty(quiz.difficulty) !== selectedDifficulty
      ) {
        return false;
      }
      const prog = progressByQuiz[quiz.id];
      const hasDone = Boolean(prog?.userAttempts);
      if (completionFilter === 'done' && !hasDone) return false;
      if (completionFilter === 'todo' && hasDone) return false;
      if (completionFilter === 'improve' && (!hasDone || prog.bestScore >= 8)) return false;
      if (formatFilter === 'tf' && !quiz.has_true_false) return false;
      if (formatFilter === 'short' && !quiz.has_short_answer) return false;
      if (
        formatFilter === 'full_3' &&
        !(quiz.has_mcq && quiz.has_true_false && quiz.has_short_answer)
      ) {
        return false;
      }
      if (onlyMine && quiz.author_id !== user?.id) return false;
      if (onlyFollowing && (!quiz.author_id || !followingIds.has(quiz.author_id))) return false;
      if (onlyBookmarked && !bookmarkedIds.has(quiz.id)) return false;
      if (!qNorm) return true;
      return normalizeVietnamese(
        `${quiz.title} ${quiz.description} ${quiz.share_code} ${quiz.course?.name || ''} ${quiz.course?.code || ''}`,
      ).includes(qNorm);
    });
  }, [
    quizzes,
    selectedCategory,
    selectedCourseId,
    selectedDifficulty,
    completionFilter,
    formatFilter,
    progressByQuiz,
    onlyMine,
    onlyFollowing,
    onlyBookmarked,
    followingIds,
    bookmarkedIds,
    user?.id,
    query,
  ]);

  const archivedCount = useMemo(
    () => baseFilteredQuizzes.filter((q) => Boolean(q.is_archived)).length,
    [baseFilteredQuizzes],
  );

  const filteredQuizzes = useMemo(() => {
    const visible = showArchived
      ? baseFilteredQuizzes
      : baseFilteredQuizzes.filter((q) => !q.is_archived);

    return [...visible].sort((a, b) => {
      const aArchived = a.is_archived ? 1 : 0;
      const bArchived = b.is_archived ? 1 : 0;
      if (aArchived !== bArchived) return aArchived - bArchived;

      if (sortBy === 'highest_rated') {
        const aAvg = a.rating_avg ?? 0;
        const bAvg = b.rating_avg ?? 0;
        if (bAvg !== aAvg) return bAvg - aAvg;
        const aCnt = a.rating_count ?? 0;
        const bCnt = b.rating_count ?? 0;
        if (bCnt !== aCnt) return bCnt - aCnt;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
      if (sortBy === 'most_attempted') {
        const diff = (b.attempt_count ?? 0) - (a.attempt_count ?? 0);
        if (diff !== 0) return diff;
        const rDiff = (b.rating_count ?? 0) - (a.rating_count ?? 0);
        if (rDiff !== 0) return rDiff;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
      if (sortBy === 'heaviest') {
        const aW = a.total_weight ?? a.question_count ?? 0;
        const bW = b.total_weight ?? b.question_count ?? 0;
        if (bW !== aW) return bW - aW;
        const qDiff = (b.question_count ?? 0) - (a.question_count ?? 0);
        if (qDiff !== 0) return qDiff;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
      if (sortBy === 'lightest') {
        const aW = a.total_weight ?? a.question_count ?? 0;
        const bW = b.total_weight ?? b.question_count ?? 0;
        if (aW !== bW) return aW - bW;
        const qDiff = (a.question_count ?? 0) - (b.question_count ?? 0);
        if (qDiff !== 0) return qDiff;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
      return 0;
    });
  }, [baseFilteredQuizzes, showArchived, sortBy]);

  const handleCopyShareLink = (quiz: Quiz) => {
    const url = `${window.location.origin}/hnue-quiz/#/quiz/${quiz.id}`;
    navigator.clipboard.writeText(url);
    setCopiedId(quiz.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDeleteQuiz = async (quizId: string) => {
    if (!window.confirm('Bạn chắc chắn muốn xóa bộ đề này? Mọi câu hỏi và lịch sử làm bài của đề sẽ bị xóa.')) {
      return;
    }
    const { error } = await supabase.from('quizzes').delete().eq('id', quizId);
    if (!error) {
      setQuizzes((prev) => prev.filter((q) => q.id !== quizId));
      invalidateCache('quizzes:');
      invalidateCache('leaderboard:');
      invalidateCache('dashboard:');
    }
  };

  const courses = useMemo(
    () =>
      sortCoursesByMaterials(
        filterVisibleCourses(allCourses, selectedCourseId !== 'all' ? [selectedCourseId] : []),
        materialCounts,
      ),
    [allCourses, selectedCourseId, materialCounts],
  );

  const filteredCourseCards = useMemo(() => {
    const qNorm = normalizeVietnamese(query);
    return courses.filter((c) => {
      if (selectedCategory !== 'Tất cả' && c.category !== selectedCategory) return false;
      if (!qNorm) return true;
      return normalizeVietnamese(`${c.code} ${c.name} ${c.description} ${c.category}`).includes(
        qNorm,
      );
    });
  }, [courses, selectedCategory, query]);

  const customCoursesCount = useMemo(
    () => allCourses.filter((c) => !c.is_official && c.created_by === user?.id).length,
    [allCourses, user?.id],
  );

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setCourseError('');

    const codeClean = newCourseCode.trim().toUpperCase();
    const nameClean = newCourseName.trim();

    const validationError = validateNewCourse(
      { code: codeClean, name: nameClean },
      allCourses,
      customCoursesCount,
    );
    if (validationError) {
      setCourseError(validationError);
      return;
    }

    setCreatingCourse(true);
    const { data, error } = await supabase
      .from('courses')
      .insert({
        code: codeClean,
        name: nameClean,
        category: newCourseCat,
        description: newCourseDesc.trim(),
        created_by: user.id,
        is_official: false,
      })
      .select('*')
      .single();
    setCreatingCourse(false);
    if (!error && data) {
      const created = data as Course;
      setAllCourses((prev) => [...prev, created]);
      invalidateCache('courses:');
      setSelectedCategory('Tất cả');
      setSelectedCourseId(created.id);
      setShowAddCourse(false);
      setNewCourseCode('');
      setNewCourseName('');
      setNewCourseDesc('');
    } else if (error) {
      setCourseError(
        error.code === '23505'
          ? `Mã học phần "${codeClean}" đã tồn tại trong hệ thống.`
          : error.message,
      );
    }
  };

  const selectedCourse = courses.find((c) => c.id === selectedCourseId);
  const selectedCourseCounts = selectedCourse
    ? getCourseMaterialCount(materialCounts, selectedCourse.id)
    : null;

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
              {selectedCourse
                ? `${selectedCourse.code} — ${selectedCourse.name}`
                : 'Kho Đề Thi & Học Phần'}
            </h1>
            {selectedCourseCounts && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs ${
                  selectedCourseCounts.quizzesCount + selectedCourseCounts.notesCount > 0
                    ? 'bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                    : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                }`}
              >
                {selectedCourseCounts.quizzesCount + selectedCourseCounts.notesCount > 0
                  ? `${selectedCourseCounts.quizzesCount} đề • ${selectedCourseCounts.notesCount} lý thuyết`
                  : 'Chưa có tài liệu'}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {selectedCourse
              ? selectedCourse.description
              : 'Tìm kiếm và luyện tập theo từng học phần HNUE hoặc môn tự chọn từ ngành & trường khác'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {user && (
            <button
              type="button"
              onClick={() => setShowAddCourse((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" /> Thêm học phần
            </button>
          )}
          <Link
            to="/omr"
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70"
          >
            <ScanLine className="h-4 w-4" /> Quét phiếu OMR
          </Link>
          <Link
            to="/create"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" /> Tạo bộ đề mới
          </Link>
        </div>
      </div>

      {!user && <GuestNoticeBanner />}

      {showAddCourse && user && (
        <form
          onSubmit={handleCreateCourse}
          className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/20"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-indigo-800 dark:text-indigo-200">
              Thêm học phần mới (Mã 3–15 ký tự, Tên 3–80 ký tự)
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 font-bold ${
                customCoursesCount >= 5
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                  : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
              }`}
            >
              Đã tạo {customCoursesCount}/5 học phần tự thêm
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <input
              required
              minLength={3}
              maxLength={15}
              value={newCourseCode}
              onChange={(e) => setNewCourseCode(e.target.value)}
              placeholder="Mã môn (VD: CHEM405)"
              className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 uppercase dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <input
              required
              minLength={3}
              maxLength={80}
              value={newCourseName}
              onChange={(e) => setNewCourseName(e.target.value)}
              placeholder="Tên học phần"
              className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <input
              value={newCourseDesc}
              onChange={(e) => setNewCourseDesc(e.target.value)}
              placeholder="Mô tả ngắn"
              className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <div className="flex min-w-0 gap-2">
              <select
                value={newCourseCat}
                onChange={(e) => setNewCourseCat(e.target.value)}
                className="min-w-0 max-w-full flex-1 rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {COURSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={creatingCourse || customCoursesCount >= 5}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                Lưu
              </button>
            </div>
          </div>

          {courseError && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {courseError}
            </p>
          )}
        </form>
      )}

      {/* Category Pills */}
      <div className="flex flex-wrap gap-2">
        {COURSE_FILTER_TABS.map((cat) => {
          const active = selectedCategory === cat;
          const count =
            cat === 'Tất cả'
              ? courses.length
              : courses.filter((c) => c.category === cat).length;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setSelectedCategory(cat);
                if (
                  cat !== 'Tất cả' &&
                  selectedCourseId !== 'all' &&
                  courses.find((c) => c.id === selectedCourseId)?.category !== cat
                ) {
                  setSelectedCourseId('all');
                }
              }}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                active
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {cat} ({count})
            </button>
          );
        })}
      </div>

      {/* Search & Course Filter Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="relative w-full min-w-0">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchParams(e.target.value ? { q: e.target.value } : {});
            }}
            placeholder="Tìm theo tên đề, mã đề (CHEM01), học phần..."
            className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
          />
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
            <Filter className="h-3.5 w-3.5" /> Học phần:
          </div>
          <select
            value={selectedCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            className="w-full min-w-0 max-w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none sm:w-auto sm:max-w-xs dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="all">
              {selectedCategory === 'Tất cả' ? 'Tất cả học phần' : `Tất cả môn (${selectedCategory})`}
            </option>
            {groupCoursesByCategory(
              selectedCategory === 'Tất cả'
                ? courses
                : courses.filter((c) => c.category === selectedCategory),
            ).map((group) => (
              <optgroup key={group.category} label={group.category}>
                {group.items.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <select
            value={selectedDifficulty}
            onChange={(e) => setSelectedDifficulty(e.target.value as 'all' | Difficulty)}
            aria-label="Lọc theo độ khó"
            className="w-full min-w-0 max-w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none sm:w-auto dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="all">Tất cả mức độ</option>
            {QUIZ_DIFFICULTY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <select
            value={completionFilter}
            onChange={(e) =>
              setCompletionFilter(e.target.value as 'all' | 'todo' | 'done' | 'improve')
            }
            aria-label="Lọc theo trạng thái đã làm"
            className="w-full min-w-0 max-w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none sm:w-auto dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="todo">Chưa làm</option>
            <option value="done">Đã làm</option>
            <option value="improve">Cần cải thiện (&lt; 8đ)</option>
          </select>
          <select
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value as 'all' | 'tf' | 'short' | 'full_3')}
            aria-label="Lọc theo dạng đề"
            className="w-full min-w-0 max-w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none sm:w-auto dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="all">Tất cả dạng đề</option>
            <option value="tf">Có Đúng/Sai</option>
            <option value="short">Có Trả lời ngắn</option>
            <option value="full_3">Form đủ 3 phần</option>
          </select>
          <select
            value={sortBy}
            onChange={(e) =>
              setSortBy(
                e.target.value as
                  | 'newest'
                  | 'highest_rated'
                  | 'most_attempted'
                  | 'heaviest'
                  | 'lightest',
              )
            }
            aria-label="Sắp xếp bộ đề"
            className="w-full min-w-0 max-w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none sm:w-auto dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="newest">Mới nhất</option>
            <option value="highest_rated">Đánh giá cao nhất</option>
            <option value="most_attempted">Phổ biến nhất</option>
            <option value="heaviest">Nặng nhất (nhiều trọng số)</option>
            <option value="lightest">Nhẹ nhất (làm nhanh)</option>
          </select>
          <button
            type="button"
            onClick={() => setOnlyBookmarked((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              onlyBookmarked
                ? 'border-amber-500 bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Bookmark className={`h-3.5 w-3.5 ${onlyBookmarked ? 'fill-amber-500' : ''}`} />
            Đề đã lưu ({bookmarkedIds.size})
          </button>
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              showArchived
                ? 'border-amber-500 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Archive className="h-3.5 w-3.5" />
            Hiện đề form cũ / lưu trữ ({archivedCount})
          </button>
          {user && (
            <>
              <button
                type="button"
                onClick={() => setOnlyMine((v) => !v)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  onlyMine
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                Đề của tôi
              </button>
              <button
                type="button"
                onClick={() => setOnlyFollowing((v) => !v)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  onlyFollowing
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                Đang theo dõi ({followingIds.size})
              </button>
            </>
          )}
        </div>
      </div>

      {/* Quiz Grid */}
      {loading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-44 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
          ))}
        </div>
      ) : filteredQuizzes.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-700 dark:bg-slate-900">
          <BookOpen className="mx-auto mb-3 h-10 w-10 text-slate-400" />
          <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
            Chưa có bộ đề phù hợp
          </h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Hãy thử bộ lọc khác hoặc dùng AI tạo bộ đề đầu tiên cho học phần này!
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {!showArchived && archivedCount > 0 && (
              <button
                type="button"
                onClick={() => setShowArchived(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
              >
                <Archive className="h-4 w-4" /> Xem {archivedCount} đề form cũ / lưu trữ
              </button>
            )}
            <Link
              to="/create"
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" /> Tạo đề ngay
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredQuizzes.map((quiz) => {
            const isAuthor = user?.id && quiz.author_id === user.id;
            const quizProgress = progressByQuiz[quiz.id];
            const hasDoneQuiz = Boolean(quizProgress?.userAttempts);
            return (
              <div
                key={quiz.id}
                className="flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`rounded-lg px-2.5 py-0.5 text-[11px] font-semibold ${
                        getCourseColor(quiz.course?.code, quiz.course?.category).badge
                      }`}
                    >
                      {quiz.course?.name || 'Học phần chung'}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <QuizDifficultyBadge difficulty={quiz.difficulty} />
                      <QuizAttemptedBadge progress={quizProgress} />
                      <QuizArchivedBadge isArchived={quiz.is_archived} />
                      {quiz.visibility === 'private' && (
                        <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                          Riêng tư
                        </span>
                      )}
                      <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        {quiz.share_code}
                      </span>
                    </div>
                  </div>

                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{quiz.title}</h3>
                  {quiz.description && (
                    <div className="mt-1.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                      <MathChemRenderer content={quiz.description} />
                    </div>
                  )}

                  <p className="mt-3 text-[11px] text-slate-400">
                    Tác giả:{' '}
                    {quiz.is_official ? (
                      <span className="font-medium text-slate-600 dark:text-slate-300">
                        Khoa Hóa học HNUE
                      </span>
                    ) : quiz.author_id ? (
                      <Link
                        to={`/user/${quiz.author_id}`}
                        className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        {quiz.author?.full_name || 'Thành viên'}
                      </Link>
                    ) : (
                      <span className="font-medium text-slate-600 dark:text-slate-300">
                        Thành viên
                      </span>
                    )}
                  </p>
                </div>

                <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <Atom className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                      {quiz.question_count ?? 0} câu
                      {typeof quiz.total_weight === 'number' &&
                        quiz.total_weight > (quiz.question_count ?? 0) && (
                          <span className="text-[11px] text-slate-400">
                            ({quiz.total_weight} trọng số)
                          </span>
                        )}
                    </span>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      {quiz.time_limit_minutes}p
                    </span>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <Users className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                      {(quiz.attempt_count ?? 0).toLocaleString('vi-VN')} lượt làm
                    </span>
                    {(quiz.rating_count ?? 0) > 0 && (
                      <span className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-amber-600 dark:text-amber-400">
                        <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />
                        {Number(quiz.rating_avg).toFixed(1)} ({quiz.rating_count})
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleBookmark(quiz.id)}
                        title={bookmarkedIds.has(quiz.id) ? 'Bỏ lưu đề' : 'Lưu đề yêu thích'}
                        aria-label={bookmarkedIds.has(quiz.id) ? 'Bỏ lưu đề' : 'Lưu đề yêu thích'}
                        className={`rounded-lg border p-1.5 transition ${
                          bookmarkedIds.has(quiz.id)
                            ? 'border-amber-300 bg-amber-50 text-amber-500 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-400'
                            : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Bookmark
                          className={`h-3.5 w-3.5 ${
                            bookmarkedIds.has(quiz.id) ? 'fill-amber-500 dark:fill-amber-400' : ''
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyShareLink(quiz)}
                        title="Sao chép link chia sẻ"
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800"
                      >
                        {copiedId === quiz.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setQrQuiz(quiz)}
                        title="Chia sẻ qua QR Code"
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                      </button>
                      {isAuthor && (
                        <>
                          <Link
                            to={`/edit/${quiz.id}`}
                            title="Chỉnh sửa bộ đề"
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => handleDeleteQuiz(quiz.id)}
                            title="Xóa bộ đề"
                            className="rounded-lg border border-slate-200 p-1.5 text-rose-500 hover:bg-rose-50 dark:border-slate-800 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                    <Link
                      to={`/quiz/${quiz.id}`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-white hover:bg-indigo-700"
                    >
                      {hasDoneQuiz ? (
                        <>
                          <RotateCcw className="h-3.5 w-3.5 shrink-0" /> Làm lại
                        </>
                      ) : (
                        <>
                          <FlaskConical className="h-3.5 w-3.5 shrink-0" /> Vào thi
                        </>
                      )}
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Collapsible Course Directory below the quiz grid */}
      {selectedCourseId === 'all' && filteredCourseCards.length > 0 && (
        <section className="pt-2">
          <button
            type="button"
            onClick={() => setShowCourseDirectory((v) => !v)}
            aria-expanded={showCourseDirectory}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/70"
          >
            <span className="inline-flex items-center gap-2 text-xs font-extrabold tracking-wide text-slate-700 uppercase sm:text-sm dark:text-slate-200">
              <BookOpen className="h-4 w-4 text-indigo-500" />
              Duyệt theo học phần ({filteredCourseCards.length})
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
                showCourseDirectory ? 'rotate-180' : ''
              }`}
            />
          </button>

          {showCourseDirectory && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredCourseCards.map((course) => (
                <CourseCard
                  key={course.id}
                  course={course}
                  counts={getCourseMaterialCount(materialCounts, course.id)}
                  actionLabel="Xem kho đề"
                />
              ))}
            </div>
          )}
        </section>
      )}
      <QuizQrModal open={Boolean(qrQuiz)} onClose={() => setQrQuiz(null)} quiz={qrQuiz} />
    </div>
  );
};
