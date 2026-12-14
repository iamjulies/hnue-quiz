import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  BookOpen,
  Calendar,
  Crown,
  Flame,
  Info,
  Medal,
  PenLine,
  Sparkles,
  Trophy,
  UserCheck,
  Users,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { getCached, loadSWR } from '../lib/cache';
import { COURSES_CACHE_KEY, fetchAllCourses, filterVisibleCourses } from '../lib/courses';
import { getCourseColor } from '../lib/courseColors';
import { formatProfileAffiliation } from '../lib/profile';
import { getQuestionMaxWeight } from '../lib/scoring';
import type { Course, Profile, QuestionType } from '../types/database';
import { UserAvatar } from '../components/UserAvatar';

const LEADERBOARD_CACHE_KEY = 'leaderboard:data:v4';

interface RawLeaderboardAttempt {
  id: string;
  quiz_id: string;
  user_id: string;
  mode?: string;
  score: number;
  correct_count: number;
  total_questions: number;
  duration_seconds: number;
  completed_at?: string | null;
  profile: Profile | null;
  quiz: {
    id: string;
    course_id: string | null;
    visibility: string;
    author_id: string | null;
  } | null;
}

interface RawQuizQuestionMeta {
  question_type?: QuestionType | null;
  options?: string[] | null;
}

interface RawPublicQuiz {
  id: string;
  course_id: string | null;
  author_id: string | null;
  visibility: string;
  profile: Profile | null;
  questions?: RawQuizQuestionMeta[];
}

interface LeaderboardPayload {
  attempts: RawLeaderboardAttempt[];
  publicQuizzes: RawPublicQuiz[];
  quizTotalWeights: Record<string, number>;
  quizQuestionCounts?: Record<string, number>;
}

interface LeaderboardEntry {
  userId: string;
  profile: Profile | null;
  quizzesCompleted: number;
  avgScore: number;
  totalXp: number;
}

interface CreatorLeaderboardEntry {
  authorId: string;
  profile: Profile | null;
  publicQuizzesCount: number;
  uniqueLearnersCount: number;
  otherAttemptsCount: number;
}

function buildLeaderboard(
  attempts: RawLeaderboardAttempt[],
  courseIdFilter: string | null,
  quizTotalWeights: Record<string, number>,
  quizQuestionCounts: Record<string, number> = {},
): LeaderboardEntry[] {
  // Keep only the single best attempt per (user_id, quiz_id) to prevent score farming
  const bestByUserQuiz = new Map<
    string,
    {
      quizId: string;
      userId: string;
      profile: Profile | null;
      bestScore: number;
      bestCorrectCount: number;
      bestDuration: number;
    }
  >();

  for (const row of attempts) {
    if (!row.quiz || row.quiz.visibility !== 'public') continue;
    if (row.mode === 'mistakes') continue;
    const expectedCount = quizQuestionCounts[row.quiz_id] ?? 0;
    if (expectedCount > 0 && (Number(row.total_questions) || 0) < expectedCount) continue;
    if (courseIdFilter && row.quiz.course_id !== courseIdFilter) continue;

    const key = `${row.user_id}::${row.quiz_id}`;
    const score = Number(row.score) || 0;
    const correct = Number(row.correct_count) || 0;
    const duration = Number(row.duration_seconds) || 0;

    const existing = bestByUserQuiz.get(key);
    if (!existing) {
      bestByUserQuiz.set(key, {
        quizId: row.quiz_id,
        userId: row.user_id,
        profile: row.profile,
        bestScore: score,
        bestCorrectCount: correct,
        bestDuration: duration,
      });
    } else {
      const isBetter =
        score > existing.bestScore ||
        (score === existing.bestScore && correct > existing.bestCorrectCount) ||
        (score === existing.bestScore &&
          correct === existing.bestCorrectCount &&
          duration < existing.bestDuration);
      if (isBetter) {
        bestByUserQuiz.set(key, {
          quizId: row.quiz_id,
          userId: row.user_id,
          profile: row.profile || existing.profile,
          bestScore: score,
          bestCorrectCount: correct,
          bestDuration: duration,
        });
      }
    }
  }

  const perUser = new Map<
    string,
    {
      userId: string;
      profile: Profile | null;
      quizzesCompleted: number;
      scoreSum: number;
      totalXp: number;
    }
  >();

  for (const item of bestByUserQuiz.values()) {
    const quizTotalWeight = quizTotalWeights[item.quizId] ?? 0;
    const weightedCorrect =
      quizTotalWeight > 0 ? (item.bestScore / 10) * quizTotalWeight : item.bestCorrectCount;
    const xp = Math.round(item.bestScore * weightedCorrect * 10);
    const agg = perUser.get(item.userId) || {
      userId: item.userId,
      profile: item.profile,
      quizzesCompleted: 0,
      scoreSum: 0,
      totalXp: 0,
    };
    agg.quizzesCompleted += 1;
    agg.scoreSum += item.bestScore;
    agg.totalXp += xp;
    if (!agg.profile && item.profile) agg.profile = item.profile;
    perUser.set(item.userId, agg);
  }

  return Array.from(perUser.values())
    .map((u) => ({
      userId: u.userId,
      profile: u.profile,
      quizzesCompleted: u.quizzesCompleted,
      avgScore: u.quizzesCompleted > 0 ? u.scoreSum / u.quizzesCompleted : 0,
      totalXp: u.totalXp,
    }))
    .sort((a, b) => {
      if (b.totalXp !== a.totalXp) return b.totalXp - a.totalXp;
      if (b.avgScore !== a.avgScore) return b.avgScore - a.avgScore;
      return b.quizzesCompleted - a.quizzesCompleted;
    });
}

function buildCreatorLeaderboard(
  publicQuizzes: RawPublicQuiz[],
  attempts: RawLeaderboardAttempt[],
  courseIdFilter: string | null,
): CreatorLeaderboardEntry[] {
  const quizAuthorMap = new Map<string, string>();
  const perAuthor = new Map<
    string,
    {
      authorId: string;
      profile: Profile | null;
      publicQuizzesCount: number;
      otherLearners: Set<string>;
      otherAttemptsCount: number;
    }
  >();

  for (const q of publicQuizzes) {
    if (q.visibility !== 'public' || !q.author_id) continue;
    if (courseIdFilter && q.course_id !== courseIdFilter) continue;

    quizAuthorMap.set(q.id, q.author_id);
    const agg = perAuthor.get(q.author_id) || {
      authorId: q.author_id,
      profile: q.profile,
      publicQuizzesCount: 0,
      otherLearners: new Set<string>(),
      otherAttemptsCount: 0,
    };
    agg.publicQuizzesCount += 1;
    if (!agg.profile && q.profile) agg.profile = q.profile;
    perAuthor.set(q.author_id, agg);
  }

  for (const row of attempts) {
    if (!row.quiz || row.quiz.visibility !== 'public') continue;
    if (courseIdFilter && row.quiz.course_id !== courseIdFilter) continue;

    const authorId = quizAuthorMap.get(row.quiz_id) ?? row.quiz.author_id;
    if (!authorId) continue;
    // Anti-spam: exclude attempts made by the quiz creator themselves
    if (!row.user_id || row.user_id === authorId) continue;

    let agg = perAuthor.get(authorId);
    if (!agg) {
      agg = {
        authorId,
        profile: null,
        publicQuizzesCount: 1,
        otherLearners: new Set<string>(),
        otherAttemptsCount: 0,
      };
      perAuthor.set(authorId, agg);
    }
    agg.otherAttemptsCount += 1;
    agg.otherLearners.add(row.user_id);
  }

  return Array.from(perAuthor.values())
    .map((u) => ({
      authorId: u.authorId,
      profile: u.profile,
      publicQuizzesCount: u.publicQuizzesCount,
      uniqueLearnersCount: u.otherLearners.size,
      otherAttemptsCount: u.otherAttemptsCount,
    }))
    .sort((a, b) => {
      if (b.otherAttemptsCount !== a.otherAttemptsCount) {
        return b.otherAttemptsCount - a.otherAttemptsCount;
      }
      if (b.uniqueLearnersCount !== a.uniqueLearnersCount) {
        return b.uniqueLearnersCount - a.uniqueLearnersCount;
      }
      return b.publicQuizzesCount - a.publicQuizzesCount;
    });
}

export const LeaderboardPage: React.FC = () => {
  const { user } = useAuth();
  const initialCoursesCache = getCached<Course[]>(COURSES_CACHE_KEY);
  const initialDataCache = getCached<LeaderboardPayload>(LEADERBOARD_CACHE_KEY);

  const [tab, setTab] = useState<'global' | 'course' | 'creators'>('global');
  const [timeframe, setTimeframe] = useState<'all' | 'week' | 'month'>('all');
  const [friendsOnly, setFriendsOnly] = useState(false);
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [courses, setCourses] = useState<Course[]>(() =>
    initialCoursesCache ? filterVisibleCourses(initialCoursesCache.data) : [],
  );
  const [attempts, setAttempts] = useState<RawLeaderboardAttempt[]>(
    () => initialDataCache?.data.attempts ?? [],
  );
  const [publicQuizzes, setPublicQuizzes] = useState<RawPublicQuiz[]>(
    () => initialDataCache?.data.publicQuizzes ?? [],
  );
  const [quizTotalWeights, setQuizTotalWeights] = useState<Record<string, number>>(
    () => initialDataCache?.data.quizTotalWeights ?? {},
  );
  const [quizQuestionCounts, setQuizQuestionCounts] = useState<Record<string, number>>(
    () => initialDataCache?.data.quizQuestionCounts ?? {},
  );
  const [selectedCourseId, setSelectedCourseId] = useState<string>(() => {
    const courseList = initialCoursesCache ? filterVisibleCourses(initialCoursesCache.data) : [];
    const attemptList = initialDataCache?.data.attempts ?? [];
    if (courseList.length === 0) return '';
    const activeCourseIds = new Set(
      attemptList.map((a) => a.quiz?.course_id).filter(Boolean) as string[],
    );
    const firstActive = courseList.find((c) => activeCourseIds.has(c.id)) || courseList[0];
    return firstActive.id;
  });
  const [creatorCourseId, setCreatorCourseId] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(() => !initialDataCache);

  useEffect(() => {
    let active = true;
    const isActive = () => active;

    let latestCourses = initialCoursesCache ? filterVisibleCourses(initialCoursesCache.data) : [];
    let latestAttempts = initialDataCache?.data.attempts ?? [];

    const syncDefaultCourse = (courseList: Course[], attemptList: RawLeaderboardAttempt[]) => {
      if (courseList.length === 0) return;
      const activeCourseIds = new Set(
        attemptList.map((a) => a.quiz?.course_id).filter(Boolean) as string[],
      );
      const firstActive = courseList.find((c) => activeCourseIds.has(c.id)) || courseList[0];
      setSelectedCourseId((prev) => prev || firstActive.id);
    };

    void loadSWR<Course[]>(
      COURSES_CACHE_KEY,
      fetchAllCourses,
      (raw) => {
        latestCourses = filterVisibleCourses(raw);
        setCourses(latestCourses);
        syncDefaultCourse(latestCourses, latestAttempts);
      },
      { isActive },
    );

    void loadSWR<LeaderboardPayload>(
      LEADERBOARD_CACHE_KEY,
      async () => {
        const [attemptsRes, quizzesRes] = await Promise.all([
          supabase
            .from('attempts')
            .select(
              'id, quiz_id, user_id, mode, score, correct_count, total_questions, duration_seconds, completed_at, quiz:quizzes!inner(id, course_id, visibility, author_id)',
            )
            .eq('quiz.visibility', 'public')
            .in('mode', ['exam', 'study'])
            .limit(5000),
          supabase
            .from('quizzes')
            .select('id, course_id, author_id, visibility, questions(question_type, options)')
            .eq('visibility', 'public')
            .limit(5000),
        ]);

        if (attemptsRes.error) throw attemptsRes.error;
        if (quizzesRes.error) throw quizzesRes.error;

        const rawAttempts =
          (attemptsRes.data as unknown as Array<Omit<RawLeaderboardAttempt, 'profile'>>) ?? [];
        const rawQuizzes =
          (quizzesRes.data as unknown as Array<Omit<RawPublicQuiz, 'profile'>>) ?? [];

        const uniqueProfileIds = Array.from(
          new Set(
            [
              ...rawAttempts.map((r) => r.user_id),
              ...rawQuizzes.map((q) => q.author_id || ''),
            ].filter(Boolean),
          ),
        );

        let profileMap = new Map<string, Profile>();
        if (uniqueProfileIds.length > 0) {
          const { data: profilesData } = await supabase
            .from('profiles')
            .select('id, full_name, student_class, faculty, school, avatar_url')
            .in('id', uniqueProfileIds);
          if (profilesData) {
            profileMap = new Map((profilesData as Profile[]).map((p) => [p.id, p]));
          }
        }

        const nextQuizTotalWeights: Record<string, number> = {};
        const nextQuizQuestionCounts: Record<string, number> = {};
        for (const q of rawQuizzes) {
          if (Array.isArray(q.questions) && q.questions.length > 0) {
            nextQuizQuestionCounts[q.id] = q.questions.length;
            nextQuizTotalWeights[q.id] = q.questions.reduce(
              (sum, item) =>
                sum +
                getQuestionMaxWeight({
                  question_type: item.question_type ?? undefined,
                  options: item.options,
                }),
              0,
            );
          }
        }

        return {
          attempts: rawAttempts.map((row) => ({
            ...row,
            profile: profileMap.get(row.user_id) ?? null,
          })),
          publicQuizzes: rawQuizzes.map((q) => ({
            ...q,
            profile: q.author_id ? (profileMap.get(q.author_id) ?? null) : null,
          })),
          quizTotalWeights: nextQuizTotalWeights,
          quizQuestionCounts: nextQuizQuestionCounts,
        };
      },
      (payload) => {
        latestAttempts = payload.attempts;
        setAttempts(payload.attempts);
        setPublicQuizzes(payload.publicQuizzes);
        setQuizTotalWeights(payload.quizTotalWeights || {});
        setQuizQuestionCounts(payload.quizQuestionCounts || {});
        syncDefaultCourse(latestCourses, payload.attempts);
      },
      {
        isActive,
        onLoading: (val) => setLoading(val),
      },
    );

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user?.id) {
      setFollowingIds(new Set());
      setFriendsOnly(false);
      return;
    }
    let active = true;
    void supabase
      .from('user_follows')
      .select('following_id')
      .eq('follower_id', user.id)
      .then(({ data }) => {
        if (!active || !data) return;
        setFollowingIds(new Set(data.map((r) => r.following_id)));
      });
    return () => {
      active = false;
    };
  }, [user?.id]);

  const filteredAttemptsByTimeframe = useMemo(() => {
    if (timeframe === 'all') return attempts;
    const now = new Date();
    let cutoffMs = 0;
    if (timeframe === 'week') {
      const startOfWeek = new Date(now);
      const day = startOfWeek.getDay();
      const diffToMonday = day === 0 ? 6 : day - 1;
      startOfWeek.setDate(startOfWeek.getDate() - diffToMonday);
      startOfWeek.setHours(0, 0, 0, 0);
      cutoffMs = startOfWeek.getTime();
    } else {
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      cutoffMs = startOfMonth.getTime();
    }
    return attempts.filter((row) => {
      if (!row.completed_at) return false;
      return new Date(row.completed_at).getTime() >= cutoffMs;
    });
  }, [attempts, timeframe]);

  const courseParticipantCounts = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const row of filteredAttemptsByTimeframe) {
      const cid = row.quiz?.course_id;
      if (!cid) continue;
      if (!map.has(cid)) map.set(cid, new Set());
      map.get(cid)!.add(row.user_id);
    }
    return map;
  }, [filteredAttemptsByTimeframe]);

  const courseCreatorCounts = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const q of publicQuizzes) {
      if (!q.course_id || !q.author_id) continue;
      if (!map.has(q.course_id)) map.set(q.course_id, new Set());
      map.get(q.course_id)!.add(q.author_id);
    }
    return map;
  }, [publicQuizzes]);

  const entries = useMemo(() => {
    const list = buildLeaderboard(
      filteredAttemptsByTimeframe,
      tab === 'course' ? selectedCourseId || null : null,
      quizTotalWeights,
      quizQuestionCounts,
    );
    if (friendsOnly && user?.id) {
      return list.filter((e) => e.userId === user.id || followingIds.has(e.userId));
    }
    return list;
  }, [
    filteredAttemptsByTimeframe,
    tab,
    selectedCourseId,
    quizTotalWeights,
    quizQuestionCounts,
    friendsOnly,
    user?.id,
    followingIds,
  ]);

  const creatorEntries = useMemo(() => {
    const list = buildCreatorLeaderboard(publicQuizzes, attempts, creatorCourseId || null);
    if (friendsOnly && user?.id) {
      return list.filter((e) => e.authorId === user.id || followingIds.has(e.authorId));
    }
    return list;
  }, [publicQuizzes, attempts, creatorCourseId, friendsOnly, user?.id, followingIds]);

  const myRankIndex = useMemo(() => {
    if (!user) return -1;
    return entries.findIndex((e) => e.userId === user.id);
  }, [entries, user]);

  const myCreatorRankIndex = useMemo(() => {
    if (!user) return -1;
    return creatorEntries.findIndex((e) => e.authorId === user.id);
  }, [creatorEntries, user]);

  const myEntry = myRankIndex >= 0 ? entries[myRankIndex] : null;
  const myCreatorEntry = myCreatorRankIndex >= 0 ? creatorEntries[myCreatorRankIndex] : null;
  const selectedCourse = courses.find((c) => c.id === selectedCourseId);
  const selectedCreatorCourse = courses.find((c) => c.id === creatorCourseId);

  const activeTotalCount = tab === 'creators' ? creatorEntries.length : entries.length;
  const podiumSlots = [1, 2, 3].map((rank) => ({
    rank: rank as 1 | 2 | 3,
    learnerEntry: entries[rank - 1] ?? null,
    creatorEntry: creatorEntries[rank - 1] ?? null,
  }));
  const restEntries = entries.slice(3);
  const restCreatorEntries = creatorEntries.slice(3);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="rounded-3xl border border-slate-200 bg-gradient-to-br from-indigo-600 via-blue-700 to-emerald-600 p-6 text-white shadow-lg sm:p-8 dark:border-slate-800">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold backdrop-blur-xs">
              <Trophy className="h-3.5 w-3.5 text-amber-300" /> Bảng Vinh Danh Học Tập
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              Bảng Xếp Hạng HNUE Quiz
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed text-blue-100 sm:text-sm">
              Vinh danh những thành viên tích cực ôn luyện trên toàn hệ thống và theo từng học phần.
            </p>
          </div>

          <div className="rounded-2xl border border-white/20 bg-white/10 p-3.5 text-xs backdrop-blur-xs md:max-w-xs">
            <div className="mb-1 flex items-center gap-1.5 font-bold text-amber-200">
              <Info className="h-3.5 w-3.5 shrink-0" />{' '}
              {tab === 'creators' ? 'Cơ chế xếp hạng soạn đề' : 'Cơ chế tính XP công bằng'}
            </div>
            {tab === 'creators' ? (
              <p className="leading-relaxed text-blue-50/90">
                Chỉ thống kê các bộ đề <strong>công khai (public)</strong>. Chỉ tính lượt Thi thử/Ôn
                tập của người khác trên đề công khai (không tính lượt tự làm và ôn câu sai), xếp hạng
                theo <strong>lượt người khác làm</strong>, sau đó đến số người luyện và số đề công khai.
              </p>
            ) : (
              <p className="leading-relaxed text-blue-50/90">
                Mỗi bộ đề công khai chỉ lấy <strong>1 kết quả cao nhất</strong> (không cộng dồn khi
                cày lại nhiều lần). Công thức:{' '}
                <code className="rounded bg-white/15 px-1">
                  round(Điểm × Đúng quy đổi theo trọng số × 10)
                </code>{' '}
                (quy đổi công bằng cả câu Đúng/Sai nhiều ý theo tổng trọng số).
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('global')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === 'global'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Crown className="h-4 w-4" /> BXH Toàn Server
          </button>
          <button
            type="button"
            onClick={() => setTab('course')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === 'course'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <BookOpen className="h-4 w-4" /> BXH Theo Học phần
          </button>
          <button
            type="button"
            onClick={() => setTab('creators')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === 'creators'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <PenLine className="h-4 w-4" /> Top Người soạn đề
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tab !== 'creators' && (
            <div className="inline-flex items-center overflow-hidden rounded-xl border border-slate-200 bg-white p-0.5 text-xs font-bold dark:border-slate-800 dark:bg-slate-900">
              <Calendar className="mr-1 ml-2 h-3.5 w-3.5 text-slate-400" />
              {(
                [
                  { id: 'week', label: 'Tuần này' },
                  { id: 'month', label: 'Tháng này' },
                  { id: 'all', label: 'Tất cả' },
                ] as const
              ).map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTimeframe(tf.id)}
                  className={`rounded-lg px-2.5 py-1.5 transition ${
                    timeframe === tf.id
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>
          )}

          {user && (
            <button
              type="button"
              onClick={() => setFriendsOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                friendsOnly
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
              title="Chỉ hiện bản thân và những người bạn đang theo dõi"
            >
              <UserCheck className="h-3.5 w-3.5" />
              Bạn bè / Đang theo dõi
            </button>
          )}

          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Users className="h-4 w-4" />{' '}
            {tab === 'creators'
              ? `${activeTotalCount} tác giả đã chia sẻ đề`
              : `${activeTotalCount} thành viên đã tham gia`}
          </span>
        </div>
      </div>

      {/* Course Selector for Tab 2 */}
      {tab === 'course' && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
              Chọn học phần để xem bảng xếp hạng:
            </label>
            <select
              value={selectedCourseId}
              onChange={(e) => setSelectedCourseId(e.target.value)}
              className="w-full min-w-0 max-w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white sm:w-96 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
            >
              {courses.map((c) => {
                const count = courseParticipantCounts.get(c.id)?.size ?? 0;
                return (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name} ({count} người)
                  </option>
                );
              })}
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {courses
              .filter((c) => (courseParticipantCounts.get(c.id)?.size ?? 0) > 0)
              .slice(0, 8)
              .map((c) => {
                const color = getCourseColor(c.code, c.category);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCourseId(c.id)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                      selectedCourseId === c.id
                        ? color.pillActive
                        : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {c.name} ({courseParticipantCounts.get(c.id)?.size})
                  </button>
                );
              })}
          </div>
        </div>
      )}

      {/* Course Selector for Creator Tab */}
      {tab === 'creators' && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
              Lọc Top Người soạn đề theo phạm vi:
            </label>
            <select
              value={creatorCourseId}
              onChange={(e) => setCreatorCourseId(e.target.value)}
              className="w-full min-w-0 max-w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white sm:w-96 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
            >
              <option value="">Toàn trường (Tất cả học phần)</option>
              {courses.map((c) => {
                const count = courseCreatorCounts.get(c.id)?.size ?? 0;
                return (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name} ({count} tác giả)
                  </option>
                );
              })}
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCreatorCourseId('')}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                creatorCourseId === ''
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              Toàn trường
            </button>
            {courses
              .filter((c) => (courseCreatorCounts.get(c.id)?.size ?? 0) > 0)
              .slice(0, 8)
              .map((c) => {
                const color = getCourseColor(c.code, c.category);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCreatorCourseId(c.id)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                      creatorCourseId === c.id
                        ? color.pillActive
                        : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {c.name} ({courseCreatorCounts.get(c.id)?.size})
                  </button>
                );
              })}
          </div>
        </div>
      )}

      {/* Self Rank Highlight */}
      {user && !loading && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-5 py-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/30">
          {tab === 'creators' ? (
            myCreatorEntry ? (
              <>
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-sm font-black text-white">
                    #{myCreatorRankIndex + 1}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-indigo-900 dark:text-indigo-200">
                      <span>Thứ hạng người soạn đề của bạn</span>
                      {selectedCreatorCourse ? (
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            getCourseColor(selectedCreatorCourse.code, selectedCreatorCourse.category)
                              .badge
                          }`}
                        >
                          {selectedCreatorCourse.code} — {selectedCreatorCourse.name}
                        </span>
                      ) : (
                        <span>(Toàn trường)</span>
                      )}
                    </div>
                    <div className="text-xs text-indigo-700 dark:text-indigo-300">
                      Đã chia sẻ <strong>{myCreatorEntry.publicQuizzesCount}</strong> đề công khai •{' '}
                      <strong>{myCreatorEntry.uniqueLearnersCount}</strong> người đã luyện
                    </div>
                  </div>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-1.5 text-sm font-black text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400">
                  <Users className="h-4 w-4 text-emerald-500" />
                  {myCreatorEntry.otherAttemptsCount.toLocaleString('vi-VN')} lượt làm
                </div>
              </>
            ) : (
              <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs text-indigo-900 dark:text-indigo-200">
                <span>
                  Bạn chưa có bộ đề công khai nào ở mục này. Hãy tạo và chia sẻ đề công khai để lên
                  Top Người soạn đề!
                </span>
                <Link
                  to="/create"
                  className="rounded-xl bg-indigo-600 px-3.5 py-1.5 font-bold text-white hover:bg-indigo-700"
                >
                  Tạo đề ngay
                </Link>
              </div>
            )
          ) : myEntry ? (
            <>
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-sm font-black text-white">
                  #{myRankIndex + 1}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-indigo-900 dark:text-indigo-200">
                    <span>Thứ hạng hiện tại của bạn</span>
                    {tab === 'course' && selectedCourse ? (
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                          getCourseColor(selectedCourse.code, selectedCourse.category).badge
                        }`}
                      >
                        {selectedCourse.code} — {selectedCourse.name}
                      </span>
                    ) : (
                      <span>(Toàn Server)</span>
                    )}
                  </div>
                  <div className="text-xs text-indigo-700 dark:text-indigo-300">
                    Đã hoàn thành <strong>{myEntry.quizzesCompleted}</strong> bộ đề • Điểm TB:{' '}
                    <strong>{myEntry.avgScore.toFixed(2)}/10</strong>
                  </div>
                </div>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-1.5 text-sm font-black text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400">
                <Flame className="h-4 w-4 text-amber-500" />
                {myEntry.totalXp.toLocaleString('vi-VN')} XP
              </div>
            </>
          ) : (
            <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs text-indigo-900 dark:text-indigo-200">
              <span>
                Bạn chưa có điểm xếp hạng ở mục này. Hãy hoàn thành ít nhất 1 bộ đề công khai để
                lên bảng vàng!
              </span>
              <Link
                to={tab === 'course' && selectedCourseId ? `/courses/${selectedCourseId}` : '/courses'}
                className="rounded-xl bg-indigo-600 px-3.5 py-1.5 font-bold text-white hover:bg-indigo-700"
              >
                Vào làm đề ngay
              </Link>
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-44 animate-pulse rounded-3xl bg-slate-200 dark:bg-slate-800" />
            ))}
          </div>
          <div className="h-64 animate-pulse rounded-3xl bg-slate-200 dark:bg-slate-800" />
        </div>
      ) : activeTotalCount === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
          <Sparkles className="mx-auto mb-3 h-10 w-10 text-slate-400" />
          <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
            Chưa có dữ liệu xếp hạng
          </h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {tab === 'creators'
              ? selectedCreatorCourse
                ? `Chưa có ai chia sẻ bộ đề công khai nào trong môn ${selectedCreatorCourse.name}.`
                : 'Chưa có bộ đề công khai nào được chia sẻ trên hệ thống.'
              : tab === 'course' && selectedCourse
                ? `Chưa có ai hoàn thành bộ đề công khai nào trong môn ${selectedCourse.name}.`
                : 'Hãy là người đầu tiên làm bài để ghi danh lên Bảng xếp hạng!'}
          </p>
          <Link
            to={
              tab === 'creators'
                ? '/create'
                : tab === 'course' && selectedCourseId
                  ? `/courses/${selectedCourseId}`
                  : '/courses'
            }
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
          >
            {tab === 'creators' ? 'Tạo đề chia sẻ ngay' : 'Khám phá kho đề'}
          </Link>
        </div>
      ) : (
        <>
          {/* 3D Olympic Top 3 Podium (Mobile: 1 -> 2 -> 3, Desktop md+: 2 - 1 - 3) */}
          <div className="relative overflow-hidden rounded-3xl border border-slate-200/80 bg-gradient-to-b from-indigo-50/70 via-white to-slate-50/90 p-5 shadow-xs sm:p-7 dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-slate-950">
            {/* Ambient Stage Spotlights */}
            <div className="pointer-events-none absolute -top-12 left-1/2 h-48 w-72 -translate-x-1/2 rounded-full bg-amber-400/20 blur-3xl dark:bg-amber-400/15" />
            <div className="pointer-events-none absolute top-12 left-1/4 h-36 w-36 -translate-x-1/2 rounded-full bg-violet-400/15 blur-3xl dark:bg-indigo-500/15" />

            <div className="relative z-10 grid items-end gap-4 pt-2 md:grid-cols-3 md:gap-5">
              {podiumSlots.map(({ learnerEntry, creatorEntry, rank }) => {
                const isFirst = rank === 1;
                const isSecond = rank === 2;
                const badge = isFirst ? '🥇' : isSecond ? '🥈' : '🥉';
                const orderClass = isFirst
                  ? 'order-1 md:order-2'
                  : isSecond
                    ? 'order-2 md:order-1'
                    : 'order-3 md:order-3';
                const courseTarget =
                  tab === 'creators'
                    ? '/create'
                    : tab === 'course' && selectedCourseId
                      ? `/courses/${selectedCourseId}`
                      : '/courses';

                const pedestalBase = isFirst ? (
                  <div className="relative flex h-16 flex-col items-center justify-center overflow-hidden rounded-b-3xl border-t-4 border-yellow-200/90 bg-gradient-to-b from-amber-400 via-yellow-500 to-amber-600 px-3 text-amber-950 shadow-lg shadow-amber-500/25 md:h-28 dark:border-amber-300/70">
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-2 bg-white/25" />
                    <span className="text-3xl leading-none font-black tracking-tight drop-shadow-xs md:text-5xl">
                      1
                    </span>
                    <span className="mt-1 text-[10px] font-black tracking-widest uppercase opacity-90">
                      Quán quân • Top 1
                    </span>
                  </div>
                ) : isSecond ? (
                  <div className="relative flex h-12 flex-col items-center justify-center overflow-hidden rounded-b-3xl border-t-4 border-white/80 bg-gradient-to-b from-slate-300 via-slate-400 to-slate-500 px-3 text-slate-900 shadow-md md:h-20 dark:border-slate-300/60 dark:from-slate-500 dark:via-slate-600 dark:to-slate-700 dark:text-white">
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-white/25" />
                    <span className="text-2xl leading-none font-black md:text-4xl">2</span>
                    <span className="mt-0.5 text-[10px] font-bold tracking-wider uppercase opacity-80">
                      Top 2
                    </span>
                  </div>
                ) : (
                  <div className="relative flex h-10 flex-col items-center justify-center overflow-hidden rounded-b-3xl border-t-4 border-orange-200/80 bg-gradient-to-b from-orange-400 via-amber-600 to-amber-800 px-3 text-orange-50 shadow-md md:h-14 dark:border-orange-300/50">
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-white/20" />
                    <span className="text-xl leading-none font-black md:text-3xl">3</span>
                  </div>
                );

                const activeEntry = tab === 'creators' ? creatorEntry : learnerEntry;

                if (!activeEntry) {
                  return (
                    <div key={`placeholder-${rank}`} className={`flex min-w-0 flex-col ${orderClass}`}>
                      <div className="flex flex-1 flex-col items-center justify-center rounded-t-3xl border border-b-0 border-dashed border-slate-300 bg-white/75 p-5 text-center backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/65">
                        <div className="mb-2 text-2xl opacity-50">{badge}</div>
                        <span className="rounded-full bg-slate-200/80 px-2.5 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          Hạng #{rank}
                        </span>
                        <p className="mt-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Vị trí Top {rank} đang chờ bạn
                        </p>
                        <Link
                          to={courseTarget}
                          className="mt-3 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-[11px] font-bold text-indigo-600 transition hover:bg-indigo-50 dark:border-indigo-900/60 dark:bg-slate-950 dark:text-indigo-400 dark:hover:bg-indigo-950/40"
                        >
                          {tab === 'creators' ? 'Tạo đề ngay →' : 'Làm đề ghi điểm →'}
                        </Link>
                      </div>
                      {pedestalBase}
                    </div>
                  );
                }

                const entryUserId =
                  tab === 'creators'
                    ? (activeEntry as CreatorLeaderboardEntry).authorId
                    : (activeEntry as LeaderboardEntry).userId;
                const name = activeEntry.profile?.full_name?.trim() || 'Thành viên';
                const sub = formatProfileAffiliation(activeEntry.profile);
                const cardStyle = isFirst
                  ? 'border-amber-300/90 bg-gradient-to-b from-amber-50/95 via-white to-white shadow-[0_10px_30px_-8px_rgba(251,191,36,0.35)] dark:border-amber-500/60 dark:from-amber-950/45 dark:via-slate-900 dark:to-slate-900'
                  : isSecond
                    ? 'border-slate-300/90 bg-gradient-to-b from-slate-100/90 via-white to-white shadow-[0_8px_24px_-8px_rgba(148,163,184,0.35)] dark:border-slate-600/80 dark:from-slate-800/60 dark:via-slate-900 dark:to-slate-900'
                    : 'border-orange-300/80 bg-gradient-to-b from-orange-50/85 via-white to-white shadow-[0_8px_24px_-8px_rgba(251,146,60,0.28)] dark:border-amber-800/70 dark:from-orange-950/30 dark:via-slate-900 dark:to-slate-900';

                const avatarClass = isFirst
                  ? 'ring-4 ring-amber-400/80 ring-offset-2 ring-offset-amber-50 shadow-[0_0_30px_rgba(251,191,36,0.45)] dark:ring-offset-slate-900'
                  : isSecond
                    ? 'ring-2 ring-slate-300 ring-offset-2 ring-offset-white shadow-md dark:ring-slate-500 dark:ring-offset-slate-900'
                    : 'ring-2 ring-orange-300 ring-offset-2 ring-offset-white shadow-md dark:ring-amber-700 dark:ring-offset-slate-900';

                const primaryMetricLabel =
                  tab === 'creators'
                    ? `${(activeEntry as CreatorLeaderboardEntry).otherAttemptsCount.toLocaleString('vi-VN')} lượt làm`
                    : `${(activeEntry as LeaderboardEntry).totalXp.toLocaleString('vi-VN')} XP`;

                return (
                  <Link
                    key={entryUserId}
                    to={`/user/${entryUserId}`}
                    className={`group flex min-w-0 flex-col transition-all duration-300 hover:-translate-y-1.5 ${orderClass}`}
                  >
                    <div
                      className={`relative flex flex-col items-center overflow-hidden rounded-t-3xl border border-b-0 p-5 text-center ${cardStyle}`}
                    >
                      {isFirst && (
                        <>
                          <div className="pointer-events-none absolute -top-10 left-1/2 h-32 w-32 -translate-x-1/2 rounded-full bg-amber-400/25 blur-2xl dark:bg-amber-400/20" />
                          <div className="animate-podium-shimmer pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/45 to-transparent dark:via-amber-200/15" />
                        </>
                      )}

                      <div className="relative z-10 flex w-full flex-col items-center">
                        {isFirst ? (
                          <div className="animate-float-slow mb-1.5 flex items-center justify-center">
                            <Crown className="h-7 w-7 fill-amber-400 text-amber-500 drop-shadow-[0_2px_8px_rgba(251,191,36,0.65)]" />
                          </div>
                        ) : (
                          <div className="mb-2 flex items-center gap-1.5">
                            <span className="text-xl">{badge}</span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              #{rank}
                            </span>
                          </div>
                        )}

                        <UserAvatar
                          src={activeEntry.profile?.avatar_url}
                          name={name}
                          size={isFirst ? 'lg' : 'md'}
                          className={avatarClass}
                        />
                        <h3 className="mt-3 max-w-full truncate text-base font-extrabold text-slate-900 group-hover:text-indigo-600 dark:text-white dark:group-hover:text-indigo-400">
                          {name}
                        </h3>
                        {sub && (
                          <p className="mt-0.5 max-w-full truncate text-xs text-slate-500 dark:text-slate-400">
                            {sub}
                          </p>
                        )}

                        {isFirst ? (
                          <div className="relative mt-3 inline-flex items-center gap-1.5 overflow-hidden rounded-full bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 px-4 py-1.5 text-xs font-black text-amber-950 shadow-md shadow-amber-500/25">
                            <span className="animate-podium-shimmer pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/55 to-transparent" />
                            {tab === 'creators' ? (
                              <Users className="relative z-10 h-3.5 w-3.5 text-emerald-700" />
                            ) : (
                              <Flame className="relative z-10 h-3.5 w-3.5 text-rose-600" />
                            )}
                            <span className="relative z-10">{primaryMetricLabel}</span>
                          </div>
                        ) : (
                          <div className="mt-3 inline-flex items-center gap-1 rounded-full bg-indigo-600 px-3.5 py-1 text-xs font-black text-white shadow-xs">
                            {tab === 'creators' ? (
                              <Users className="h-3.5 w-3.5 text-emerald-300" />
                            ) : (
                              <Flame className="h-3.5 w-3.5 text-amber-300" />
                            )}
                            {primaryMetricLabel}
                          </div>
                        )}

                        {tab === 'creators' ? (
                          <div className="mt-2.5 flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>
                              <strong>
                                {(activeEntry as CreatorLeaderboardEntry).publicQuizzesCount}
                              </strong>{' '}
                              đề công khai
                            </span>
                            <span>
                              <strong>
                                {(activeEntry as CreatorLeaderboardEntry).uniqueLearnersCount}
                              </strong>{' '}
                              người luyện
                            </span>
                          </div>
                        ) : (
                          <div className="mt-2.5 flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>
                              <strong>{(activeEntry as LeaderboardEntry).quizzesCompleted}</strong> đề
                            </span>
                            <span>
                              TB:{' '}
                              <strong>
                                {(activeEntry as LeaderboardEntry).avgScore.toFixed(2)}
                              </strong>
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {pedestalBase}
                  </Link>
                );
              })}
            </div>
          </div>

          {/* Detail Table (Rank #4+) */}
          <div className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                <Medal className="h-5 w-5 text-indigo-500" />
                {tab === 'creators'
                  ? selectedCreatorCourse
                    ? `Top Người soạn đề: ${selectedCreatorCourse.name} (từ hạng #4)`
                    : 'Top Người soạn đề Toàn trường (từ hạng #4)'
                  : tab === 'global'
                    ? 'Bảng xếp hạng chi tiết (từ hạng #4)'
                    : `Bảng xếp hạng: ${selectedCourse?.name || 'Học phần'} (từ hạng #4)`}
              </h2>
              <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                <Award className="h-3.5 w-3.5" />{' '}
                {tab === 'creators' ? 'Xếp theo Lượt người khác làm' : 'Xếp theo Tổng XP'}
              </span>
            </div>

            {(tab === 'creators' ? restCreatorEntries : restEntries).length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                Hiện có {activeTotalCount}{' '}
                {tab === 'creators' ? 'tác giả' : 'thành viên'} đang giữ Top đầu; các hạng từ #4 trở đi
                sẽ hiển thị tại đây.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
                      <th className="py-2.5 pr-3">Hạng</th>
                      <th className="py-2.5 pr-3">
                        {tab === 'creators' ? 'Người soạn đề' : 'Thành viên'}
                      </th>
                      <th className="py-2.5 pr-3">Lớp / Khoa / Trường</th>
                      {tab === 'creators' ? (
                        <>
                          <th className="py-2.5 pr-3">Số đề công khai</th>
                          <th className="py-2.5 pr-3">Người đã luyện</th>
                          <th className="py-2.5 text-right">Tổng lượt làm</th>
                        </>
                      ) : (
                        <>
                          <th className="py-2.5 pr-3">Số đề đã làm</th>
                          <th className="py-2.5 pr-3">Điểm TB</th>
                          <th className="py-2.5 text-right">Tổng XP</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(tab === 'creators'
                      ? restCreatorEntries.map((entry) => ({
                          id: entry.authorId,
                          profile: entry.profile,
                          col1: String(entry.publicQuizzesCount),
                          col2: String(entry.uniqueLearnersCount),
                          col3: `${entry.otherAttemptsCount.toLocaleString('vi-VN')} lượt`,
                        }))
                      : restEntries.map((entry) => ({
                          id: entry.userId,
                          profile: entry.profile,
                          col1: String(entry.quizzesCompleted),
                          col2: entry.avgScore.toFixed(2),
                          col3: `${entry.totalXp.toLocaleString('vi-VN')} XP`,
                        }))
                    ).map((row, idx) => {
                      const rank = idx + 4;
                      const isMe = user?.id === row.id;
                      const name = row.profile?.full_name?.trim() || 'Thành viên';
                      return (
                        <tr
                          key={row.id}
                          className={`text-xs sm:text-sm ${
                            isMe ? 'bg-indigo-50/70 dark:bg-indigo-950/30' : ''
                          }`}
                        >
                          <td className="py-3 pr-3 font-extrabold text-slate-600 dark:text-slate-300">
                            #{rank}
                          </td>
                          <td className="py-3 pr-3">
                            <Link
                              to={`/user/${row.id}`}
                              className="inline-flex items-center gap-2.5 font-semibold text-slate-900 hover:text-indigo-600 hover:underline dark:text-white dark:hover:text-indigo-400"
                            >
                              <UserAvatar src={row.profile?.avatar_url} name={name} size="sm" />
                              <span>{name}</span>
                              {isMe && (
                                <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                                  Bạn
                                </span>
                              )}
                            </Link>
                          </td>
                          <td className="py-3 pr-3 text-slate-500 dark:text-slate-400">
                            {formatProfileAffiliation(row.profile) || '—'}
                          </td>
                          <td className="py-3 pr-3 font-medium text-slate-700 dark:text-slate-300">
                            {row.col1}
                          </td>
                          <td className="py-3 pr-3 font-bold text-emerald-600 dark:text-emerald-400">
                            {row.col2}
                          </td>
                          <td className="py-3 text-right font-black text-indigo-600 dark:text-indigo-400">
                            {row.col3}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
