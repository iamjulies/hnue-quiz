import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Atom,
  Beaker,
  Bookmark,
  BookOpen,
  Clock,
  FlaskConical,
  GraduationCap,
  Moon,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Sun,
  Sunrise,
  Trophy,
  Users,
  Wand2,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { getCached, loadSWR } from '../lib/cache';
import {
  BOOKMARKS_CHANGED_EVENT,
  fetchBookmarkIds,
  getBookmarkCacheKey,
  toggleQuizBookmark,
} from '../lib/bookmarks';
import {
  COURSE_FILTER_TABS,
  COURSE_MATERIAL_COUNTS_CACHE_KEY,
  COURSES_CACHE_KEY,
  fetchAllCourses,
  fetchCourseMaterialCounts,
  filterVisibleCourses,
  getCourseMaterialCount,
  sortCoursesByMaterials,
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
import type { Course, QuestionType, Quiz } from '../types/database';
import { CourseCard } from '../components/CourseCard';
import { MathChemRenderer } from '../components/MathChemRenderer';
import { QuizAttemptedBadge } from '../components/QuizAttemptedBadge';
import { QuizDifficultyBadge } from '../components/QuizDifficultyBadge';
import { InstallPwaButton } from '../components/InstallPwaButton';

const HOME_QUIZZES_CACHE_KEY = 'quizzes:home:v3';

interface HomeQuizItem extends Quiz {
  total_weight?: number;
}

export const HomePage: React.FC = () => {
  const { user, profile } = useAuth();
  const progressCacheKey = getUserQuizProgressCacheKey(user?.id);
  const initialCoursesCache = getCached<Course[]>(COURSES_CACHE_KEY);
  const initialCountsCache = getCached<CourseMaterialCountsMap>(COURSE_MATERIAL_COUNTS_CACHE_KEY);
  const initialQuizzesCache = getCached<HomeQuizItem[]>(HOME_QUIZZES_CACHE_KEY);
  const initialBookmarkCache = getCached<string[]>(getBookmarkCacheKey(user?.id));
  const initialProgressCache = getCached<Record<string, UserQuizProgress>>(progressCacheKey);

  const [courses, setCourses] = useState<Course[]>(() =>
    initialCoursesCache ? filterVisibleCourses(initialCoursesCache.data) : [],
  );
  const [materialCounts, setMaterialCounts] = useState<CourseMaterialCountsMap>(
    () => initialCountsCache?.data ?? {},
  );
  const [quizzes, setQuizzes] = useState<HomeQuizItem[]>(() => initialQuizzesCache?.data ?? []);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(
    () => new Set(initialBookmarkCache?.data ?? []),
  );
  const [progressByQuiz, setProgressByQuiz] = useState<Record<string, UserQuizProgress>>(
    () => initialProgressCache?.data ?? {},
  );
  const [selectedCategory, setSelectedCategory] = useState<string>('Tất cả');
  const [showAllCourses, setShowAllCourses] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState<boolean>(() => !initialCoursesCache);
  const navigate = useNavigate();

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

  const normalizedSearch = useMemo(() => normalizeVietnamese(search), [search]);

  const displayedHomeQuizzes = useMemo(() => {
    const activeQuizzes = quizzes.filter((q) => !q.is_archived);
    if (!normalizedSearch) return activeQuizzes;
    return activeQuizzes.filter((q) =>
      normalizeVietnamese(
        `${q.title} ${q.description} ${q.share_code} ${q.course?.name || ''} ${q.course?.code || ''}`,
      ).includes(normalizedSearch),
    );
  }, [quizzes, normalizedSearch]);

  useEffect(() => {
    let active = true;
    const isActive = () => active;

    void loadSWR<Course[]>(
      COURSES_CACHE_KEY,
      fetchAllCourses,
      (list) => setCourses(filterVisibleCourses(list)),
      {
        isActive,
        onLoading: (val) => setLoading(val),
      },
    );

    void loadSWR<CourseMaterialCountsMap>(
      COURSE_MATERIAL_COUNTS_CACHE_KEY,
      fetchCourseMaterialCounts,
      (map) => setMaterialCounts(map),
      { isActive },
    );

    void loadSWR<HomeQuizItem[]>(
      HOME_QUIZZES_CACHE_KEY,
      async () => {
        const { data, error } = await supabase
          .from('quizzes')
          .select(
            '*, course:courses(*), author:profiles!quizzes_author_id_fkey(id, full_name, student_class), questions(question_type, options), attempts(count)',
          )
          .eq('visibility', 'public')
          .eq('is_archived', false)
          .order('is_official', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(6);

        if (error) throw error;
        const rawQuizzes =
          (data as Array<
            Quiz & {
              questions?: Array<{ question_type?: QuestionType | null; options?: string[] | null }>;
              attempts?: Array<{ count: number }>;
            }
          >) ?? [];
        const quizIds = rawQuizzes.map((q) => q.id);
        let ratingMap = new Map<string, { avg: number; count: number }>();
        if (quizIds.length > 0) {
          const { data: rData } = await supabase
            .from('quiz_ratings')
            .select('quiz_id, rating')
            .in('quiz_id', quizIds);
          if (rData) {
            ratingMap = aggregateRatingsByQuiz(
              rData as Array<{ quiz_id: string; rating: number }>,
            );
          }
        }
        return rawQuizzes.map((q) => {
          const r = ratingMap.get(q.id);
          const qRows = Array.isArray(q.questions) ? q.questions : [];
          const totalWeight = qRows.reduce(
            (sum, item) =>
              sum +
              getQuestionMaxWeight({
                question_type: item.question_type ?? undefined,
                options: item.options,
              }),
            0,
          );
          return {
            ...q,
            question_count: qRows.length,
            total_weight: totalWeight,
            attempt_count: q.attempts?.[0]?.count ?? 0,
            rating_avg: r?.avg ?? 0,
            rating_count: r?.count ?? 0,
          };
        });
      },
      (mapped) => setQuizzes(mapped),
      { isActive },
    );

    return () => {
      active = false;
    };
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    navigate(`/courses${search.trim() ? `?q=${encodeURIComponent(search.trim())}` : ''}`);
  };

  const currentHour = new Date().getHours();
  const greetingMeta =
    currentHour >= 5 && currentHour < 12
      ? {
          label: 'Chào buổi sáng',
          Icon: Sunrise,
          badgeCls: 'bg-amber-100/90 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
        }
      : currentHour >= 12 && currentHour < 18
        ? {
            label: 'Chào buổi chiều',
            Icon: Sun,
            badgeCls: 'bg-sky-100/90 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300',
          }
        : {
            label: 'Chào buổi tối',
            Icon: Moon,
            badgeCls: 'bg-indigo-100/90 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300',
          };
  const GreetingIcon = greetingMeta.Icon;
  const welcomeName = profile?.full_name?.trim() || user?.email?.split('@')[0] || 'bạn';

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-8">
      {/* Personalized Welcome Card */}
      <section className="relative overflow-hidden rounded-3xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50 via-blue-50 to-emerald-50 p-5 shadow-xs sm:p-6 dark:border-indigo-900/60 dark:from-indigo-950/60 dark:via-slate-900 dark:to-emerald-950/50">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${greetingMeta.badgeCls}`}
            >
              <GreetingIcon className="h-3.5 w-3.5 shrink-0" />
              {greetingMeta.label}
            </span>
            <h2 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
              {user ? `Xin chào, ${welcomeName}` : 'Chào mừng bạn đến với HNUE Quiz'}
            </h2>
            <p className="max-w-2xl text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
              {user
                ? 'Chúc bạn ôn tập hiệu quả hôm nay! Chọn nhanh học phần, làm đề chuẩn cấu trúc mới hoặc quét phiếu OMR tức thì.'
                : 'Nền tảng ôn thi trắc nghiệm miễn phí theo học phần, hỗ trợ tạo đề AI từ tài liệu và chấm phiếu OMR.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
            <InstallPwaButton variant="welcome" onlyWhenDirectlyInstallable />
            <Link
              to="/courses"
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700"
            >
              Khám phá kho đề
              <ArrowRight className="h-4 w-4 shrink-0" />
            </Link>
          </div>
        </div>
      </section>

      {/* Hero Banner (LetQA-inspired clean & academic HNUE ChemHub) */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-200/80 bg-gradient-to-br from-indigo-600 via-blue-700 to-emerald-600 p-5 text-white shadow-xl sm:p-10 dark:border-slate-800">
        <div className="pointer-events-none absolute -top-20 -right-20 h-72 w-72 rounded-full bg-white/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-emerald-400/20 blur-3xl" />

        <div className="relative z-10 grid items-center gap-6 sm:gap-8 lg:grid-cols-12">
          <div className="min-w-0 space-y-5 lg:col-span-7">
            <div className="inline-flex max-w-full items-center gap-2 rounded-full bg-white/15 px-3.5 py-1 text-xs font-semibold backdrop-blur-xs">
              <GraduationCap className="h-4 w-4 shrink-0 text-emerald-300" />
              <span className="truncate">HNUE Quiz • Trường Đại học Sư phạm Hà Nội</span>
            </div>

            <h1 className="text-2xl leading-tight font-extrabold tracking-tight sm:text-4xl lg:text-5xl">
              Ôn Thi Trắc Nghiệm ĐHSP Hà Nội{' '}
              <span className="text-emerald-200">Miễn Phí & Không Giới Hạn</span>
            </h1>

            <p className="max-w-2xl text-sm leading-relaxed text-blue-100 sm:text-base">
              Tải lên slide, giáo trình PDF/Word để AI tạo đề chuẩn{' '}
              <code className="rounded bg-white/15 px-1.5 py-0.5 text-xs text-white">\ce&#123;...&#125;</code>{' '}
              & LaTeX, lưu ngân hàng đề online cho cả lớp cùng thi thử, ôn tập giải thích chi tiết
              và tự động gom lại các câu hay sai.
            </p>

            <form onSubmit={handleSearchSubmit} className="flex max-w-xl flex-col gap-2.5 sm:flex-row">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm học phần, bộ đề (Hóa hữu cơ, Hóa lý, Nhiệt động...)"
                  className="w-full rounded-2xl bg-white py-3 pr-4 pl-10 text-sm text-slate-900 placeholder:text-slate-400 shadow-lg outline-none focus:ring-2 focus:ring-emerald-300"
                />
              </div>
              <button
                type="submit"
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-emerald-400 px-5 py-3 text-sm font-bold text-slate-950 shadow-lg transition hover:bg-emerald-300"
              >
                Tìm kiếm <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                to="/create"
                className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/20 px-4 py-2.5 text-sm font-semibold text-white shadow-xs backdrop-blur-xs transition hover:bg-white/30"
              >
                <Wand2 className="h-4 w-4 shrink-0 text-emerald-200" />
                Soạn đề từ tài liệu
              </Link>
              <Link
                to="/notes"
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/15 px-4 py-2.5 text-sm font-semibold text-white backdrop-blur-xs transition hover:bg-white/25"
              >
                <BookOpen className="h-4 w-4 shrink-0 text-amber-200" />
                Kho tóm tắt lý thuyết
              </Link>
            </div>
          </div>

          {/* Live Chemistry LaTeX Preview Card */}
          <div className="min-w-0 lg:col-span-5">
            <div className="rounded-2xl border border-white/20 bg-white/95 p-4 text-slate-900 shadow-2xl sm:p-5 dark:bg-slate-900/95 dark:text-slate-100">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 shrink-0" /> Hiển thị chuẩn Hóa học & LaTeX
                </span>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                  KaTeX + mhchem
                </span>
              </div>
              <div className="space-y-3 text-xs sm:text-sm">
                <div className="max-w-full overflow-x-auto rounded-xl bg-slate-50 p-3 text-xs sm:text-sm dark:bg-slate-950">
                  <MathChemRenderer content="Cân bằng: $\ce{2KMnO4 + 16HCl -> 2KCl + 2MnCl2 + 5Cl2 ^ + 8H2O}$" />
                </div>
                <div className="max-w-full overflow-x-auto rounded-xl bg-slate-50 p-3 text-xs sm:text-sm dark:bg-slate-950">
                  <MathChemRenderer content="Nhiệt động học: $$\Delta G^\circ = \Delta H^\circ - T\Delta S^\circ = -RT\ln K$$" />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Hỗ trợ đầy đủ phương trình phản ứng, mũi tên thuận nghịch, đồng vị, cơ chế hữu cơ và
                  công thức Toán - Lý - Hóa.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Highlights (LetQA style) */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            icon: Wand2,
            color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/50 dark:text-indigo-400',
            title: 'Up tài liệu -> AI tạo đề',
            desc: 'Đọc trực tiếp PDF slide, DOCX hoặc văn bản bằng Gemini AI, kèm chế độ copy-paste prompt vô hạn.',
          },
          {
            icon: Clock,
            color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 dark:text-emerald-400',
            title: '3 chế độ luyện thi',
            desc: 'Thi thử bấm giờ, Ôn tập xem giải thích ngay, và Cày lại các câu bạn từng làm sai.',
          },
          {
            icon: Users,
            color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/50 dark:text-amber-400',
            title: 'Chia sẻ cho cả lớp',
            desc: 'Gửi link hoặc mã đề 6 ký tự cho bạn cùng lớp vào làm chung, góp ý sửa lỗi câu hỏi.',
          },
          {
            icon: Trophy,
            color: 'text-rose-600 bg-rose-50 dark:bg-rose-950/50 dark:text-rose-400',
            title: 'Bảng xếp hạng & Thống kê',
            desc: 'Theo dõi điểm số, tốc độ làm bài của cả lớp và tiến độ từng học phần theo kỳ học.',
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="rounded-2xl border border-slate-200 bg-white p-5 transition hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
            >
              <div className={`mb-3 inline-flex rounded-xl p-2.5 ${item.color}`}>
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="font-bold text-slate-900 dark:text-white">{item.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {item.desc}
              </p>
            </div>
          );
        })}
      </section>

      {/* HNUE Chemistry Courses Grid */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white sm:text-2xl">
              Học phần Trường Đại học Sư phạm Hà Nội
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Chọn nhóm môn học chuẩn HNUE hoặc học phần tự chọn / ngành & trường khác để ôn tập
            </p>
          </div>
          <Link
            to="/courses"
            className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
          >
            Xem tất cả <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="flex flex-wrap gap-2">
          {COURSE_FILTER_TABS.map((cat) => {
            const count =
              cat === 'Tất cả'
                ? courses.length
                : courses.filter((c) => c.category === cat).length;
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat);
                  setShowAllCourses(false);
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

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-32 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70"
              />
            ))}
          </div>
        ) : (() => {
          const sortedCourses = sortCoursesByMaterials(courses, materialCounts);
          const matching = sortedCourses.filter((c) => {
            if (normalizedSearch) {
              const hay = normalizeVietnamese(`${c.code} ${c.name} ${c.description} ${c.category}`);
              if (!hay.includes(normalizedSearch)) return false;
            }
            const counts = getCourseMaterialCount(materialCounts, c.id);
            const hasMaterials = counts.quizzesCount + counts.notesCount > 0;
            return selectedCategory === 'Tất cả'
              ? showAllCourses || Boolean(normalizedSearch) || c.is_official || hasMaterials
              : c.category === selectedCategory;
          });
          const displayed = showAllCourses ? matching : matching.slice(0, 9);
          return matching.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
              Chưa có học phần nào trong nhóm này.{' '}
              <Link to="/courses" className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400">
                Vào Kho đề để thêm môn học mới →
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {displayed.map((course) => (
                  <CourseCard
                    key={course.id}
                    course={course}
                    counts={getCourseMaterialCount(materialCounts, course.id)}
                  />
                ))}
              </div>
              {matching.length > 9 && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowAllCourses((v) => !v)}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    {showAllCourses
                      ? 'Thu gọn danh sách'
                      : `Xem thêm ${matching.length - 9} học phần khác`}
                  </button>
                </div>
              )}
            </div>
          );
        })()}
      </section>

      {/* Featured Quizzes */}
      <section className="space-y-4">
        <div className="flex items-end justify-between">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white sm:text-2xl">
              Đề thi thử mới nhất
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Vào làm ngay các bộ đề mẫu Hóa Đại cương, Hữu cơ hoặc đề do bạn cùng lớp chia sẻ
            </p>
          </div>
          <Link
            to="/create"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Beaker className="h-3.5 w-3.5" /> Đóng góp đề mới
          </Link>
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {displayedHomeQuizzes.map((quiz) => {
            const isBookmarked = bookmarkedIds.has(quiz.id);
            const quizProgress = progressByQuiz[quiz.id];
            const hasDoneQuiz = Boolean(quizProgress?.userAttempts);
            return (
            <div
              key={quiz.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
            >
              <div>
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {quiz.course && (
                      <span
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                          getCourseColor(quiz.course.code, quiz.course.category).badge
                        }`}
                      >
                        {quiz.course.name}
                      </span>
                    )}
                    <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      Mã: {quiz.share_code}
                    </span>
                    <QuizDifficultyBadge difficulty={quiz.difficulty} />
                    <QuizAttemptedBadge progress={quizProgress} />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleBookmark(quiz.id)}
                    title={isBookmarked ? 'Bỏ lưu đề' : 'Lưu đề yêu thích'}
                    aria-label={isBookmarked ? 'Bỏ lưu đề' : 'Lưu đề yêu thích'}
                    className={`rounded-lg p-1.5 transition ${
                      isBookmarked
                        ? 'bg-amber-50 text-amber-500 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-400'
                        : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Bookmark className={`h-4 w-4 ${isBookmarked ? 'fill-amber-500 dark:fill-amber-400' : ''}`} />
                  </button>
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">{quiz.title}</h3>
                {quiz.description && (
                  <div className="mt-1.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                    <MathChemRenderer content={quiz.description} />
                  </div>
                )}
                {!quiz.is_official && quiz.author_id && (
                  <p className="mt-2.5 text-[11px] text-slate-400">
                    Tác giả:{' '}
                    <Link
                      to={`/user/${quiz.author_id}`}
                      className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      {quiz.author?.full_name || 'Thành viên'}
                    </Link>
                  </p>
                )}
              </div>

              <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-500 dark:text-slate-400">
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
                  <button
                    type="button"
                    onClick={() => handleToggleBookmark(quiz.id)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition ${
                      isBookmarked
                        ? 'border-amber-300 bg-amber-50 text-amber-600 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-400'
                        : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Bookmark className={`h-3 w-3 shrink-0 ${isBookmarked ? 'fill-amber-500 dark:fill-amber-400' : ''}`} />
                    {isBookmarked ? 'Đã lưu' : 'Lưu đề'}
                  </button>
                  <Link
                    to={`/quiz/${quiz.id}`}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 font-semibold whitespace-nowrap text-white hover:bg-indigo-700"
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
      </section>
    </div>
  );
};
