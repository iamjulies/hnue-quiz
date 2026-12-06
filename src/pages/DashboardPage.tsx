import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Atom,
  Award,
  BarChart3,
  Bookmark,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  CloudUpload,
  Edit3,
  EyeOff,
  Flame,
  FlaskConical,
  GraduationCap,
  History,
  LayoutDashboard,
  LogIn,
  Mail,
  Plus,
  RotateCcw,
  Star,
  Target,
  TrendingUp,
  UserCog,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { getCached, invalidateCache, loadSWR } from '../lib/cache';
import {
  BOOKMARKS_CHANGED_EVENT,
  fetchBookmarkedQuizzes,
  toggleQuizBookmark,
} from '../lib/bookmarks';
import { getCourseColor } from '../lib/courseColors';
import {
  GUEST_SYNCED_EVENT,
  getGuestAttempts,
  guestRecordsToAttempts,
  loadGuestWrongItems,
} from '../lib/guestStorage';
import { formatProfileAffiliation } from '../lib/profile';
import type { Attempt, Question, Quiz } from '../types/database';
import { MathChemRenderer } from '../components/MathChemRenderer';
import { FollowListModal } from '../components/FollowListModal';
import { SettingsModal } from '../components/SettingsModal';
import { UserAvatar } from '../components/UserAvatar';

interface WrongQuestionItem {
  question: Question;
  quizTitle: string;
  quizId: string;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatTotalStudyTime(totalSec: number): string {
  if (totalSec <= 0) return '0 phút';
  const mins = Math.round(totalSec / 60);
  if (mins < 60) return `${Math.max(1, mins)} phút`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours} giờ ${remMins} phút` : `${hours} giờ`;
}

interface DashboardCachePayload {
  attempts: Attempt[];
  myQuizzes: Quiz[];
  wrongItems: WrongQuestionItem[];
  bookmarkedQuizzes: Quiz[];
  followersCount: number;
  followingCount: number;
}

export const DashboardPage: React.FC = () => {
  const { user, profile } = useAuth();
  const dashboardCacheKey = user ? `dashboard:${user.id}` : null;
  const initialDashboardCache = dashboardCacheKey
    ? getCached<DashboardCachePayload>(dashboardCacheKey)
    : null;

  const [tab, setTab] = useState<'stats' | 'history' | 'mistakes' | 'saved' | 'my-quizzes'>('stats');
  const [attempts, setAttempts] = useState<Attempt[]>(
    () => initialDashboardCache?.data.attempts ?? [],
  );
  const [wrongItems, setWrongItems] = useState<WrongQuestionItem[]>(
    () => initialDashboardCache?.data.wrongItems ?? [],
  );
  const [myQuizzes, setMyQuizzes] = useState<Quiz[]>(
    () => initialDashboardCache?.data.myQuizzes ?? [],
  );
  const [bookmarkedQuizzes, setBookmarkedQuizzes] = useState<Quiz[]>(
    () => initialDashboardCache?.data.bookmarkedQuizzes ?? [],
  );
  const [followersCount, setFollowersCount] = useState<number>(
    () => initialDashboardCache?.data.followersCount ?? 0,
  );
  const [followingCount, setFollowingCount] = useState<number>(
    () => initialDashboardCache?.data.followingCount ?? 0,
  );
  const [followModalTab, setFollowModalTab] = useState<'followers' | 'following' | null>(null);
  const [loading, setLoading] = useState<boolean>(() =>
    user ? !initialDashboardCache : true,
  );
  const [revealedIds, setRevealedIds] = useState<Record<string, number>>({});
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [hoveredPoint, setHoveredPoint] = useState<number | null>(null);

  useEffect(() => {
    let active = true;

    if (!user) {
      setTab((prev) => (prev === 'my-quizzes' ? 'stats' : prev));
      setMyQuizzes([]);
      setFollowersCount(0);
      setFollowingCount(0);
      const guestRecords = getGuestAttempts();
      setAttempts(guestRecordsToAttempts(guestRecords));

      const refreshGuestSaved = () => {
        fetchBookmarkedQuizzes(null)
          .then((list) => {
            if (active) setBookmarkedQuizzes(list);
          })
          .catch(() => {
            if (active) setBookmarkedQuizzes([]);
          });
      };
      refreshGuestSaved();

      if (guestRecords.length === 0) {
        setWrongItems([]);
        setLoading(false);
      } else {
        setLoading(true);
        loadGuestWrongItems()
          .then((items) => {
            if (active) setWrongItems(items);
          })
          .catch(() => {
            if (active) setWrongItems([]);
          })
          .finally(() => {
            if (active) setLoading(false);
          });
      }

      window.addEventListener(BOOKMARKS_CHANGED_EVENT, refreshGuestSaved);
      return () => {
        active = false;
        window.removeEventListener(BOOKMARKS_CHANGED_EVENT, refreshGuestSaved);
      };
    }

    const userId = user.id;
    const cacheKey = `dashboard:${userId}`;

    async function fetchDashboardPayload(): Promise<DashboardCachePayload> {
      const [attRes, myQRes, ansRes, followersRes, followingRes, savedQuizzes] = await Promise.all([
        supabase
          .from('attempts')
          .select('*, quiz:quizzes(id, title, share_code, course:courses(id, code, name, category))')
          .eq('user_id', userId)
          .order('completed_at', { ascending: false })
          .limit(100),
        supabase
          .from('quizzes')
          .select('*, course:courses(*), questions(count)')
          .eq('author_id', userId)
          .order('created_at', { ascending: false }),
        supabase
          .from('attempt_answers')
          .select('question_id, is_correct, created_at, question:questions(*, quiz:quizzes(id, title))')
          .order('created_at', { ascending: false })
          .limit(200),
        supabase
          .from('user_follows')
          .select('*', { count: 'exact', head: true })
          .eq('following_id', userId),
        supabase
          .from('user_follows')
          .select('*', { count: 'exact', head: true })
          .eq('follower_id', userId),
        fetchBookmarkedQuizzes(userId).catch(() => [] as Quiz[]),
      ]);

      const nextAttempts = (attRes.data as Attempt[]) ?? [];
      let nextMyQuizzes: Quiz[] = [];

      if (myQRes.data) {
        const rawMine = myQRes.data as Array<Quiz & { questions?: Array<{ count: number }> }>;
        const myQuizIds = new Set(rawMine.map((q) => q.id));
        const reportCounts = new Map<string, number>();

        if (myQuizIds.size > 0) {
          const { data: repData } = await supabase
            .from('question_reports')
            .select('id, question:questions!inner(quiz_id)')
            .eq('status', 'open');
          if (repData) {
            for (const row of repData as unknown as Array<{
              id: string;
              question?: { quiz_id?: string } | null;
            }>) {
              const qid = row.question?.quiz_id;
              if (qid && myQuizIds.has(qid)) {
                reportCounts.set(qid, (reportCounts.get(qid) ?? 0) + 1);
              }
            }
          }
        }

        nextMyQuizzes = rawMine.map((q) => ({
          ...q,
          question_count: q.questions?.[0]?.count ?? 0,
          open_reports_count: reportCounts.get(q.id) ?? 0,
        }));
      }

      const nextWrongItems: WrongQuestionItem[] = [];
      if (ansRes.data) {
        const latestByQuestion = new Map<
          string,
          { isCorrect: boolean; question: Question; quizTitle: string; quizId: string }
        >();

        for (const row of ansRes.data as unknown as Array<{
          question_id: string;
          is_correct: boolean;
          question: (Question & { quiz?: { id: string; title: string } }) | null;
        }>) {
          if (!latestByQuestion.has(row.question_id) && row.question) {
            latestByQuestion.set(row.question_id, {
              isCorrect: row.is_correct,
              question: row.question,
              quizTitle: row.question.quiz?.title || 'Bộ đề trắc nghiệm',
              quizId: row.question.quiz?.id || row.question.quiz_id,
            });
          }
        }

        latestByQuestion.forEach((val) => {
          if (!val.isCorrect) {
            nextWrongItems.push({
              question: val.question,
              quizTitle: val.quizTitle,
              quizId: val.quizId,
            });
          }
        });
      }

      return {
        attempts: nextAttempts,
        myQuizzes: nextMyQuizzes,
        wrongItems: nextWrongItems,
        bookmarkedQuizzes: savedQuizzes,
        followersCount: followersRes.count ?? 0,
        followingCount: followingRes.count ?? 0,
      };
    }

    const runLoad = () =>
      loadSWR<DashboardCachePayload>(
        cacheKey,
        fetchDashboardPayload,
        (payload) => {
          setAttempts(payload.attempts);
          setMyQuizzes(payload.myQuizzes);
          setWrongItems(payload.wrongItems);
          setBookmarkedQuizzes(payload.bookmarkedQuizzes);
          setFollowersCount(payload.followersCount);
          setFollowingCount(payload.followingCount);
        },
        {
          isActive: () => active,
          onLoading: (val) => setLoading(val),
        },
      );

    void runLoad();

    const handleGuestSynced = () => {
      if (active) {
        invalidateCache('dashboard:');
        invalidateCache('leaderboard:');
        void runLoad();
      }
    };
    const handleBookmarksChanged = () => {
      if (!active) return;
      fetchBookmarkedQuizzes(userId)
        .then((list) => {
          if (active) setBookmarkedQuizzes(list);
        })
        .catch(() => {});
    };
    window.addEventListener(GUEST_SYNCED_EVENT, handleGuestSynced);
    window.addEventListener(BOOKMARKS_CHANGED_EVENT, handleBookmarksChanged);

    return () => {
      active = false;
      window.removeEventListener(GUEST_SYNCED_EVENT, handleGuestSynced);
      window.removeEventListener(BOOKMARKS_CHANGED_EVENT, handleBookmarksChanged);
    };
  }, [user?.id]);

  const handleRemoveBookmark = async (quizId: string) => {
    setBookmarkedQuizzes((prev) => prev.filter((q) => q.id !== quizId));
    try {
      await toggleQuizBookmark(quizId, true, user?.id);
    } catch {
      void fetchBookmarkedQuizzes(user?.id).then(setBookmarkedQuizzes).catch(() => {});
    }
  };

  const stats = useMemo(() => {
    const totalAttempts = attempts.length;
    const examCount = attempts.filter((a) => a.mode === 'exam').length;
    const studyCount = attempts.filter((a) => a.mode === 'study').length;
    const mistakesCount = attempts.filter((a) => a.mode === 'mistakes').length;

    const scores = attempts.map((a) => Number(a.score));
    const avgScore =
      totalAttempts > 0 ? (scores.reduce((s, v) => s + v, 0) / totalAttempts).toFixed(2) : '—';
    const bestScore = totalAttempts > 0 ? Math.max(...scores).toFixed(2) : '—';

    const totalCorrect = attempts.reduce((s, a) => s + (a.correct_count || 0), 0);
    const totalQuestions = attempts.reduce((s, a) => s + (a.total_questions || 0), 0);
    const accuracyPct = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;
    const totalDurationSec = attempts.reduce((s, a) => s + (a.duration_seconds || 0), 0);

    // Recent 10 attempts (chronological left -> right)
    const recent10 = [...attempts].slice(0, 10).reverse();

    // Group by course
    const courseMap = new Map<
      string,
      {
        key: string;
        code: string;
        name: string;
        count: number;
        scoreSum: number;
        best: number;
        correctSum: number;
        totalSum: number;
      }
    >();

    for (const a of attempts) {
      const c = a.quiz?.course;
      const key = c?.id || 'other';
      const existing = courseMap.get(key) || {
        key,
        code: c?.code || 'CHUNG',
        name: c?.name || 'Học phần khác',
        count: 0,
        scoreSum: 0,
        best: 0,
        correctSum: 0,
        totalSum: 0,
      };
      const sc = Number(a.score);
      existing.count += 1;
      existing.scoreSum += sc;
      existing.best = Math.max(existing.best, sc);
      existing.correctSum += a.correct_count || 0;
      existing.totalSum += a.total_questions || 0;
      courseMap.set(key, existing);
    }

    const courseStats = Array.from(courseMap.values())
      .map((item) => ({
        ...item,
        avg: item.count > 0 ? item.scoreSum / item.count : 0,
        accuracy: item.totalSum > 0 ? Math.round((item.correctSum / item.totalSum) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    return {
      totalAttempts,
      examCount,
      studyCount,
      mistakesCount,
      avgScore,
      bestScore,
      totalCorrect,
      totalQuestions,
      accuracyPct,
      totalDurationSec,
      recent10,
      courseStats,
    };
  }, [attempts]);

  const isGuestMode = !user;

  if (isGuestMode && !loading && attempts.length === 0) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
          <LayoutDashboard className="mx-auto mb-3 h-10 w-10 text-indigo-500" />
          <h1 className="text-xl font-extrabold">Đăng nhập hoặc làm đề ngay</h1>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            Bạn chưa có lượt làm bài nào trên trình duyệt này. Kết quả của khách sẽ được lưu tạm cục
            bộ và tự động đồng bộ lên Cloud khi bạn đăng nhập.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link
              to="/login"
              state={{ from: '/user/profile' }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white"
            >
              <LogIn className="h-4 w-4" /> Đăng nhập ngay
            </Link>
            <Link
              to="/courses"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <BookOpen className="h-4 w-4" /> Chọn môn luyện tập
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const displayName = isGuestMode
    ? 'Khách (Lưu tạm trên trình duyệt)'
    : profile?.full_name?.trim() || user?.email?.split('@')[0] || 'Thành viên';
  const joinedDate =
    !isGuestMode && (profile?.created_at || user?.created_at)
      ? new Date(profile?.created_at || user!.created_at).toLocaleDateString('vi-VN')
      : null;

  // SVG Chart dimensions
  const chartW = 640;
  const chartH = 210;
  const padL = 34;
  const padR = 20;
  const padT = 20;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const chartPoints = stats.recent10.map((a, idx) => {
    const n = stats.recent10.length;
    const x = n === 1 ? padL + plotW / 2 : padL + (idx / (n - 1)) * plotW;
    const score = Math.min(10, Math.max(0, Number(a.score)));
    const y = padT + (1 - score / 10) * plotH;
    return { x, y, score, attempt: a, idx };
  });

  const linePath =
    chartPoints.length > 0
      ? chartPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
      : '';
  const areaPath =
    chartPoints.length > 1
      ? `${linePath} L ${chartPoints[chartPoints.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${chartPoints[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  return (
    <>
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        {isGuestMode && (
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3.5 text-amber-900 sm:flex-row sm:items-center dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200">
            <div className="flex items-start gap-2.5 text-xs sm:items-center sm:text-sm">
              <CloudUpload className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 sm:mt-0 dark:text-amber-400" />
              <span className="font-medium">
                Dữ liệu đang lưu tạm trên trình duyệt này — Đăng nhập để đồng bộ lên Cloud &amp; Bảng xếp hạng
              </span>
            </div>
            <Link
              to="/login"
              state={{ from: '/user/profile' }}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-amber-600"
            >
              <LogIn className="h-3.5 w-3.5" /> Đăng nhập &amp; Đồng bộ
            </Link>
          </div>
        )}

        {/* Profile Header */}
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:p-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
            <div className="flex items-start gap-4">
              {isGuestMode ? (
                <div className="shrink-0 rounded-full">
                  <UserAvatar
                    src={null}
                    name="Khách"
                    size="lg"
                    className="shadow-lg shadow-indigo-500/20"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditProfileOpen(true)}
                  title="Đổi ảnh đại diện"
                  className="group relative shrink-0 rounded-full focus:outline-none"
                >
                  <UserAvatar
                    src={profile?.avatar_url}
                    name={displayName}
                    size="lg"
                    className="shadow-lg shadow-indigo-500/20"
                  />
                  <span className="absolute inset-0 flex items-center justify-center rounded-full bg-slate-950/45 text-[10px] font-bold text-white opacity-0 transition group-hover:opacity-100">
                    Đổi ảnh
                  </span>
                </button>
              )}
              <div className="space-y-1">
                <h1 className="text-xl font-extrabold text-slate-900 sm:text-2xl dark:text-white">
                  {displayName}
                </h1>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  {!isGuestMode && user?.email && (
                    <span className="inline-flex items-center gap-1">
                      <Mail className="h-3.5 w-3.5 text-slate-400" />
                      {user.email}
                    </span>
                  )}
                  {!isGuestMode && formatProfileAffiliation(profile) && (
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                      <GraduationCap className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      {formatProfileAffiliation(profile)}
                    </span>
                  )}
                  {joinedDate ? (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" />
                      Tham gia từ {joinedDate}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <History className="h-3.5 w-3.5 text-slate-400" />
                      Chế độ khách • Tối đa 50 lượt gần nhất
                    </span>
                  )}
                </div>

                {!isGuestMode && profile?.bio && (
                  <p className="pt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {profile.bio}
                  </p>
                )}

                {!isGuestMode && user && (
                  <div className="flex flex-wrap items-center gap-3 pt-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setFollowModalTab('followers')}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 transition hover:bg-indigo-50 hover:text-indigo-700 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300"
                    >
                      <strong className="text-slate-900 dark:text-white">{followersCount}</strong>
                      <span className="text-slate-500 dark:text-slate-400">Người theo dõi</span>
                    </button>
                    <span className="text-slate-300 dark:text-slate-700">•</span>
                    <button
                      type="button"
                      onClick={() => setFollowModalTab('following')}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 transition hover:bg-indigo-50 hover:text-indigo-700 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300"
                    >
                      <strong className="text-slate-900 dark:text-white">{followingCount}</strong>
                      <span className="text-slate-500 dark:text-slate-400">Đang theo dõi</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {isGuestMode ? (
                <>
                  <Link
                    to="/login"
                    state={{ from: '/user/profile' }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
                  >
                    <CloudUpload className="h-4 w-4" /> Đăng nhập đồng bộ
                  </Link>
                  <Link
                    to="/courses"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <BookOpen className="h-4 w-4" /> Tiếp tục làm đề
                  </Link>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setEditProfileOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <UserCog className="h-4 w-4" /> Chỉnh sửa hồ sơ
                  </button>
                  <Link
                    to="/create"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
                  >
                    <Plus className="h-4 w-4" /> Tạo bộ đề mới
                  </Link>
                </>
              )}
            </div>
          </div>

          {/* 4 KPI Cards */}
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl bg-indigo-50/70 p-4 dark:bg-indigo-950/30">
              <div className="flex items-center gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                <History className="h-4 w-4" /> Tổng lượt làm bài
              </div>
              <div className="mt-1.5 text-2xl font-black text-slate-900 dark:text-white">
                {stats.totalAttempts}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Thi thử: {stats.examCount} • Ôn tập: {stats.studyCount}
                {stats.mistakesCount > 0 ? ` • Câu sai: ${stats.mistakesCount}` : ''}
              </div>
            </div>

            <div className="rounded-2xl bg-emerald-50/70 p-4 dark:bg-emerald-950/30">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <Award className="h-4 w-4" /> Điểm trung bình
              </div>
              <div className="mt-1.5 text-2xl font-black text-slate-900 dark:text-white">
                {stats.avgScore}{' '}
                <span className="text-xs font-normal text-slate-500">/ 10</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Điểm cao nhất từng đạt: <strong className="text-emerald-700 dark:text-emerald-300">{stats.bestScore}</strong>
              </div>
            </div>

            <div className="rounded-2xl bg-sky-50/70 p-4 dark:bg-sky-950/30">
              <div className="flex items-center gap-2 text-xs font-semibold text-sky-600 dark:text-sky-400">
                <Target className="h-4 w-4" /> Tỷ lệ trả lời đúng
              </div>
              <div className="mt-1.5 text-2xl font-black text-slate-900 dark:text-white">
                {stats.accuracyPct}%
                <span className="ml-1.5 text-xs font-normal text-slate-500">
                  ({stats.totalCorrect}/{stats.totalQuestions} câu)
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Tổng thời gian ôn: <strong className="text-sky-700 dark:text-sky-300">{formatTotalStudyTime(stats.totalDurationSec)}</strong>
              </div>
            </div>

            <div className="rounded-2xl bg-amber-50/70 p-4 dark:bg-amber-950/30">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-600 dark:text-amber-400">
                <Flame className="h-4 w-4" /> Ngân hàng câu sai
              </div>
              <div className="mt-1.5 text-2xl font-black text-slate-900 dark:text-white">
                {wrongItems.length}{' '}
                <span className="text-xs font-normal text-slate-500">câu cần ôn</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Tự động cập nhật sau mỗi lượt làm bài
              </div>
            </div>
          </div>
        </div>

        {(() => {
          const quizzesWithReports = myQuizzes.filter((q) => (q.open_reports_count ?? 0) > 0);
          const totalOpenReports = quizzesWithReports.reduce(
            (sum, q) => sum + (q.open_reports_count ?? 0),
            0,
          );
          if (loading || totalOpenReports === 0) return null;

          return (
            <div className="flex flex-col justify-between gap-3 rounded-2xl border border-rose-300/80 bg-rose-50/85 px-5 py-4 sm:flex-row sm:items-center dark:border-rose-900/60 dark:bg-rose-950/30">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
                <div className="space-y-0.5 text-xs">
                  <div className="font-extrabold text-rose-900 dark:text-rose-100">
                    Bạn có {totalOpenReports} báo lỗi câu hỏi chưa xử lý ({quizzesWithReports.length}{' '}
                    bộ đề)
                  </div>
                  <p className="text-rose-700 dark:text-rose-300">
                    Người học vừa gửi góp ý sửa câu hỏi. Hãy mở trang chỉnh sửa đề để kiểm tra và
                    đánh dấu đã xử lý.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {quizzesWithReports.slice(0, 2).map((q) => (
                  <Link
                    key={q.id}
                    to={`/edit/${q.id}`}
                    className="inline-flex max-w-[230px] items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-rose-700"
                  >
                    <Edit3 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      Sửa ngay ({q.open_reports_count}): {q.title}
                    </span>
                  </Link>
                ))}
                {quizzesWithReports.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setTab('my-quizzes')}
                    className="rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300"
                  >
                    Xem tất cả →
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('stats')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === 'stats'
                ? 'bg-indigo-600 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" /> Thống kê chi tiết
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === 'history'
                ? 'bg-indigo-600 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <History className="h-3.5 w-3.5" /> Lịch sử làm bài ({attempts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('mistakes')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === 'mistakes'
                ? 'bg-amber-500 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Flame className="h-3.5 w-3.5" /> Ngân hàng câu sai ({wrongItems.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('saved')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === 'saved'
                ? 'bg-amber-500 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" /> Đề đã lưu ({bookmarkedQuizzes.length})
          </button>
          {!isGuestMode && (
            <button
              type="button"
              onClick={() => setTab('my-quizzes')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                tab === 'my-quizzes'
                  ? 'bg-indigo-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" /> Bộ đề tôi tạo ({myQuizzes.length})
              {(() => {
                const totalOpen = myQuizzes.reduce(
                  (sum, q) => sum + (q.open_reports_count ?? 0),
                  0,
                );
                return totalOpen > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-extrabold text-white shadow-xs">
                    <AlertTriangle className="h-3 w-3" /> {totalOpen} báo lỗi
                  </span>
                ) : null;
              })()}
            </button>
          )}
        </div>

        {/* Tab Content */}
        {loading ? (
          <div className="h-56 animate-pulse rounded-3xl bg-slate-200 dark:bg-slate-800" />
        ) : tab === 'stats' ? (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Score Trend SVG Chart */}
            <div className="min-w-0 rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                    <TrendingUp className="h-4 w-4 text-indigo-500" />
                    Xu hướng điểm 10 lượt gần nhất
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Di chuột vào từng điểm để xem tên bộ đề và thời gian làm bài
                  </p>
                </div>
                {hoveredPoint !== null && chartPoints[hoveredPoint] && (
                  <div className="rounded-xl bg-indigo-50 px-3 py-1.5 text-right text-xs dark:bg-indigo-950/60">
                    <div className="font-bold text-indigo-700 dark:text-indigo-300">
                      {chartPoints[hoveredPoint].score.toFixed(2)} / 10
                    </div>
                    <div className="max-w-[180px] truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {chartPoints[hoveredPoint].attempt.quiz?.title || 'Bộ đề'}
                    </div>
                  </div>
                )}
              </div>

              {chartPoints.length === 0 ? (
                <div className="flex h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 text-center text-sm text-slate-400 dark:border-slate-800">
                  <BarChart3 className="mb-2 h-8 w-8" />
                  Chưa có dữ liệu điểm để vẽ biểu đồ.
                  <Link to="/courses" className="mt-2 text-xs font-bold text-indigo-600 underline">
                    Làm thử một bộ đề ngay
                  </Link>
                </div>
              ) : (
                <div className="w-full overflow-x-auto">
                  <svg
                    viewBox={`0 0 ${chartW} ${chartH}`}
                    className="h-56 w-full min-w-[420px]"
                    role="img"
                    aria-label="Biểu đồ xu hướng điểm gần nhất"
                  >
                    <defs>
                      <linearGradient id="scoreAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.28" />
                        <stop offset="100%" stopColor="#4f46e5" stopOpacity="0.02" />
                      </linearGradient>
                    </defs>

                    {[0, 2.5, 5, 7.5, 10].map((tick) => {
                      const y = padT + (1 - tick / 10) * plotH;
                      return (
                        <g key={tick}>
                          <line
                            x1={padL}
                            y1={y}
                            x2={chartW - padR}
                            y2={y}
                            stroke="currentColor"
                            className="text-slate-200 dark:text-slate-800"
                            strokeDasharray="4 4"
                          />
                          <text
                            x={padL - 8}
                            y={y + 3.5}
                            textAnchor="end"
                            className="fill-slate-400 text-[10px] font-medium"
                          >
                            {tick}
                          </text>
                        </g>
                      );
                    })}

                    {areaPath && <path d={areaPath} fill="url(#scoreAreaGrad)" />}
                    {linePath && (
                      <path
                        d={linePath}
                        fill="none"
                        stroke="#4f46e5"
                        strokeWidth="2.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {chartPoints.map((pt) => {
                      const isHovered = hoveredPoint === pt.idx;
                      const d = new Date(pt.attempt.completed_at);
                      const shortDate = `${d.getDate()}/${d.getMonth() + 1}`;
                      return (
                        <g
                          key={pt.attempt.id}
                          onMouseEnter={() => setHoveredPoint(pt.idx)}
                          onMouseLeave={() => setHoveredPoint(null)}
                          className="cursor-pointer"
                        >
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r={isHovered ? 6.5 : 4.5}
                            className="fill-white stroke-indigo-600 dark:fill-slate-900 dark:stroke-indigo-400"
                            strokeWidth="2.5"
                          />
                          <text
                            x={pt.x}
                            y={pt.y - 10}
                            textAnchor="middle"
                            className="fill-slate-700 text-[10px] font-bold dark:fill-slate-200"
                          >
                            {pt.score.toFixed(1)}
                          </text>
                          <text
                            x={pt.x}
                            y={chartH - 10}
                            textAnchor="middle"
                            className="fill-slate-400 text-[10px]"
                          >
                            {shortDate}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )}
            </div>

            {/* Per-Course Breakdown */}
            <div className="min-w-0 rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-1 flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                <BookOpen className="h-4 w-4 text-emerald-500" />
                Thống kê theo học phần
              </h2>
              <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                Tổng hợp điểm trung bình và mức độ thành thạo từng môn
              </p>

              {stats.courseStats.length === 0 ? (
                <div className="flex h-48 items-center justify-center rounded-2xl border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-800">
                  Chưa có học phần nào được thống kê.
                </div>
              ) : (
                <div className="space-y-3.5">
                  {stats.courseStats.map((c) => {
                    const pct = Math.min(100, Math.round((c.avg / 10) * 100));
                    return (
                      <div
                        key={c.key}
                        className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            <span className="shrink-0 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                              {c.code}
                            </span>
                            <span className="min-w-0 truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                              {c.name}
                            </span>
                          </div>
                          <span className="shrink-0 text-xs font-black text-indigo-600 dark:text-indigo-400">
                            {c.avg.toFixed(2)}/10
                          </span>
                        </div>

                        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>

                        <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>{c.count} lượt làm</span>
                          <span>
                            Đúng {c.accuracy}% • Cao nhất {c.best.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : tab === 'history' ? (
          <div className="space-y-3">
            {attempts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                Bạn chưa làm bài kiểm tra nào.{' '}
                <Link to="/courses" className="font-bold text-indigo-600 underline">
                  Vào kho đề thử ngay!
                </Link>
              </div>
            ) : (
              attempts.map((a) => (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {a.quiz?.course?.name && (
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            getCourseColor(a.quiz.course.code, a.quiz.course.category).badge
                          }`}
                        >
                          {a.quiz.course.name}
                        </span>
                      )}
                      <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                        {a.mode === 'exam' ? 'Thi thử' : a.mode === 'study' ? 'Ôn tập' : 'Ôn câu sai'}
                      </span>
                      {a.mode === 'exam' && (a.tab_switch_count ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                          <EyeOff className="h-3 w-3" /> Rời tab {a.tab_switch_count} lần
                        </span>
                      )}
                      <span className="text-xs text-slate-400">
                        {new Date(a.completed_at).toLocaleString('vi-VN')}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {a.quiz?.title || 'Bộ đề trắc nghiệm'}
                    </h3>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <div className="text-base font-black text-indigo-600 dark:text-indigo-400">
                        {Number(a.score).toFixed(2)}/10
                      </div>
                      <div className="flex items-center justify-end gap-1.5 text-[11px] text-slate-500">
                        <span>
                          {a.correct_count}/{a.total_questions} câu
                        </span>
                        <span>•</span>
                        <span className="inline-flex items-center gap-0.5">
                          <Clock className="h-3 w-3" /> {formatDuration(a.duration_seconds)}
                        </span>
                      </div>
                    </div>
                    <Link
                      to={`/quiz/${a.quiz_id}`}
                      className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      Làm lại
                    </Link>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : tab === 'mistakes' ? (
          <div className="space-y-4">
            {wrongItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
                <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-emerald-500" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  Tuyệt vời! Bạn không còn câu sai nào tồn đọng.
                </p>
              </div>
            ) : (
              wrongItems.map(({ question, quizTitle, quizId }) => {
                const picked = revealedIds[question.id];
                return (
                  <div
                    key={question.id}
                    className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-amber-600 dark:text-amber-400">
                        Từ đề: {quizTitle}
                      </span>
                      <Link
                        to={`/quiz/${quizId}`}
                        className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        <RotateCcw className="h-3 w-3" /> Luyện lại trong đề
                      </Link>
                    </div>

                    <div className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
                      <MathChemRenderer content={question.content} />
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      {question.options.map((opt, idx) => {
                        const isRevealed = picked !== undefined;
                        const isCorrect = idx === question.correct_index;
                        const isPicked = idx === picked;
                        let cls =
                          'border-slate-200 bg-slate-50 hover:border-indigo-400 dark:border-slate-800 dark:bg-slate-950';
                        if (isRevealed) {
                          if (isCorrect) {
                            cls = 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40';
                          } else if (isPicked) {
                            cls = 'border-rose-500 bg-rose-50 dark:bg-rose-950/40';
                          }
                        }
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() =>
                              setRevealedIds((prev) => ({ ...prev, [question.id]: idx }))
                            }
                            className={`rounded-xl border p-3.5 text-left text-sm leading-relaxed transition ${cls}`}
                          >
                            <strong className="mr-1.5">{String.fromCharCode(65 + idx)}.</strong>
                            <MathChemRenderer content={opt} inline />
                          </button>
                        );
                      })}
                    </div>

                    {picked !== undefined && question.explanation && (
                      <div className="mt-3 rounded-xl bg-indigo-50/60 p-3.5 text-sm leading-relaxed text-slate-700 dark:bg-indigo-950/30 dark:text-slate-300">
                        <strong>Giải thích: </strong>
                        <MathChemRenderer content={question.explanation} />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : tab === 'saved' ? (
          <div className="grid gap-4 md:grid-cols-2">
            {bookmarkedQuizzes.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 md:col-span-2 dark:border-slate-800 dark:bg-slate-900">
                <Bookmark className="mx-auto mb-2 h-8 w-8 text-amber-400" />
                Bạn chưa lưu bộ đề nào. Hãy bấm biểu tượng Bookmark trên thẻ đề để lưu lại ôn tập sau!
              </div>
            ) : (
              bookmarkedQuizzes.map((q) => (
                <div
                  key={q.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 transition hover:shadow-sm dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {q.course?.name && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              getCourseColor(q.course.code, q.course.category).badge
                            }`}
                          >
                            {q.course.code || q.course.name}
                          </span>
                        )}
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                          Mã: {q.share_code}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveBookmark(q.id)}
                        title="Bỏ lưu đề này"
                        className="rounded-lg bg-amber-50 p-1.5 text-amber-500 transition hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-400"
                      >
                        <Bookmark className="h-3.5 w-3.5 fill-amber-500 dark:fill-amber-400" />
                      </button>
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">{q.title}</h3>
                    {q.description && (
                      <div className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                        <MathChemRenderer content={q.description} />
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                    <div className="flex items-center gap-3 text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Atom className="h-3.5 w-3.5 text-indigo-500" />
                        {q.question_count ?? 0} câu
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-emerald-500" />
                        {q.time_limit_minutes}p
                      </span>
                      {(q.rating_count ?? 0) > 0 && (
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          {Number(q.rating_avg).toFixed(1)}
                        </span>
                      )}
                    </div>
                    <Link
                      to={`/quiz/${q.id}`}
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                    >
                      <FlaskConical className="h-3.5 w-3.5" /> Làm bài
                    </Link>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {myQuizzes.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 md:col-span-2 dark:border-slate-800 dark:bg-slate-900">
                Bạn chưa tạo bộ đề nào.
              </div>
            ) : (
              [...myQuizzes]
                .sort((a, b) => (b.open_reports_count ?? 0) - (a.open_reports_count ?? 0))
                .map((q) => (
                <div
                  key={q.id}
                  className={`flex items-center justify-between gap-3 rounded-2xl border p-4 ${
                    (q.open_reports_count ?? 0) > 0
                      ? 'border-rose-300 bg-rose-50/40 dark:border-rose-900/60 dark:bg-rose-950/20'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {q.course?.name && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            getCourseColor(q.course.code, q.course.category).badge
                          }`}
                        >
                          {q.course.code || q.course.name}
                        </span>
                      )}
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        Mã: {q.share_code}
                      </span>
                      <span className="text-slate-400">• {q.question_count ?? 0} câu</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {q.visibility === 'public'
                          ? 'Công khai'
                          : q.visibility === 'unlisted'
                            ? 'Qua link'
                            : 'Riêng tư'}
                      </span>
                      {(q.open_reports_count ?? 0) > 0 && (
                        <Link
                          to={`/edit/${q.id}`}
                          className="inline-flex items-center gap-1 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-200 dark:bg-rose-950/60 dark:text-rose-300"
                        >
                          <AlertTriangle className="h-3 w-3" /> {q.open_reports_count} báo lỗi
                        </Link>
                      )}
                    </div>
                    <h3 className="mt-1 truncate text-sm font-bold text-slate-900 dark:text-white">
                      {q.title}
                    </h3>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Link
                      to={`/edit/${q.id}`}
                      className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      title="Chỉnh sửa"
                    >
                      <Edit3 className="h-4 w-4" />
                    </Link>
                    <Link
                      to={`/quiz/${q.id}`}
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white"
                    >
                      <BookOpen className="h-3.5 w-3.5" /> Mở
                    </Link>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {!isGuestMode && (
        <SettingsModal open={editProfileOpen} onClose={() => setEditProfileOpen(false)} />
      )}

      {!isGuestMode && user && (
        <FollowListModal
          userId={user.id}
          initialTab={followModalTab ?? 'followers'}
          open={followModalTab !== null}
          onClose={() => setFollowModalTab(null)}
          titleName={displayName}
          onCountsSync={({ followersCount: f1, followingCount: f2 }) => {
            setFollowersCount(f1);
            setFollowingCount(f2);
          }}
          onFollowingDelta={(delta) => {
            setFollowingCount((c) => Math.max(0, c + delta));
            invalidateCache('dashboard:');
          }}
        />
      )}
    </>
  );
};
