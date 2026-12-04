import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  BookOpen,
  Crown,
  Flame,
  Info,
  Medal,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { filterVisibleCourses } from '../lib/courses';
import { getCourseColor } from '../lib/courseColors';
import type { Course, Profile } from '../types/database';
import { UserAvatar } from '../components/UserAvatar';

interface RawLeaderboardAttempt {
  id: string;
  quiz_id: string;
  user_id: string;
  score: number;
  correct_count: number;
  total_questions: number;
  duration_seconds: number;
  profile: Profile | null;
  quiz: {
    id: string;
    course_id: string | null;
    visibility: string;
  } | null;
}

interface LeaderboardEntry {
  userId: string;
  profile: Profile | null;
  quizzesCompleted: number;
  avgScore: number;
  totalXp: number;
}

function buildLeaderboard(
  attempts: RawLeaderboardAttempt[],
  courseIdFilter: string | null,
): LeaderboardEntry[] {
  // Keep only the single best attempt per (user_id, quiz_id) to prevent score farming
  const bestByUserQuiz = new Map<
    string,
    {
      userId: string;
      profile: Profile | null;
      bestScore: number;
      bestCorrectCount: number;
      bestDuration: number;
    }
  >();

  for (const row of attempts) {
    if (!row.quiz || row.quiz.visibility !== 'public') continue;
    if (courseIdFilter && row.quiz.course_id !== courseIdFilter) continue;

    const key = `${row.user_id}::${row.quiz_id}`;
    const score = Number(row.score) || 0;
    const correct = Number(row.correct_count) || 0;
    const duration = Number(row.duration_seconds) || 0;

    const existing = bestByUserQuiz.get(key);
    if (!existing) {
      bestByUserQuiz.set(key, {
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
    const xp = Math.round(item.bestScore * item.bestCorrectCount * 10);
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

export const LeaderboardPage: React.FC = () => {
  const { user } = useAuth();
  const [tab, setTab] = useState<'global' | 'course'>('global');
  const [courses, setCourses] = useState<Course[]>([]);
  const [attempts, setAttempts] = useState<RawLeaderboardAttempt[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      const [cRes, aRes] = await Promise.all([
        supabase.from('courses').select('*').order('is_official', { ascending: false }).order('code'),
        supabase
          .from('attempts')
          .select(
            'id, quiz_id, user_id, score, correct_count, total_questions, duration_seconds, profile:profiles(id, full_name, student_class, school, avatar_url), quiz:quizzes!inner(id, course_id, visibility)',
          )
          .eq('quiz.visibility', 'public')
          .limit(5000),
      ]);

      if (!active) return;

      const courseList = filterVisibleCourses((cRes.data as Course[]) || []);
      const attemptList = (aRes.data as unknown as RawLeaderboardAttempt[]) || [];
      setCourses(courseList);
      setAttempts(attemptList);

      // Default to first course that actually has attempts, otherwise first course
      if (courseList.length > 0) {
        const activeCourseIds = new Set(
          attemptList.map((a) => a.quiz?.course_id).filter(Boolean) as string[],
        );
        const firstActive = courseList.find((c) => activeCourseIds.has(c.id)) || courseList[0];
        setSelectedCourseId((prev) => prev || firstActive.id);
      }

      setLoading(false);
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const courseParticipantCounts = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const row of attempts) {
      const cid = row.quiz?.course_id;
      if (!cid) continue;
      if (!map.has(cid)) map.set(cid, new Set());
      map.get(cid)!.add(row.user_id);
    }
    return map;
  }, [attempts]);

  const entries = useMemo(() => {
    return buildLeaderboard(attempts, tab === 'course' ? selectedCourseId || null : null);
  }, [attempts, tab, selectedCourseId]);

  const myRankIndex = useMemo(() => {
    if (!user) return -1;
    return entries.findIndex((e) => e.userId === user.id);
  }, [entries, user]);

  const myEntry = myRankIndex >= 0 ? entries[myRankIndex] : null;
  const selectedCourse = courses.find((c) => c.id === selectedCourseId);

  const top3 = entries.slice(0, 3);
  // Podium visual order on desktop: [2nd, 1st, 3rd]
  const podiumOrder =
    top3.length >= 3
      ? [
          { entry: top3[1], rank: 2 },
          { entry: top3[0], rank: 1 },
          { entry: top3[2], rank: 3 },
        ]
      : top3.map((entry, i) => ({ entry, rank: i + 1 }));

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
              <Info className="h-3.5 w-3.5 shrink-0" /> Cơ chế tính XP công bằng
            </div>
            <p className="leading-relaxed text-blue-50/90">
              Mỗi bộ đề công khai chỉ lấy <strong>1 kết quả cao nhất</strong> (không cộng dồn khi
              cày lại nhiều lần). Công thức: <code className="rounded bg-white/15 px-1">round(Điểm × Số câu đúng × 10)</code>.
            </p>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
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
        </div>

        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
          <Users className="h-4 w-4" /> {entries.length} thành viên đã tham gia
        </span>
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
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white sm:w-96 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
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

      {/* Self Rank Highlight */}
      {user && !loading && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-5 py-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/30">
          {myEntry ? (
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
      ) : entries.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
          <Sparkles className="mx-auto mb-3 h-10 w-10 text-slate-400" />
          <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
            Chưa có dữ liệu xếp hạng
          </h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {tab === 'course' && selectedCourse
              ? `Chưa có ai hoàn thành bộ đề công khai nào trong môn ${selectedCourse.name}.`
              : 'Hãy là người đầu tiên làm bài để ghi danh lên Bảng xếp hạng!'}
          </p>
          <Link
            to={tab === 'course' && selectedCourseId ? `/courses/${selectedCourseId}` : '/courses'}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
          >
            Khám phá kho đề
          </Link>
        </div>
      ) : (
        <>
          {/* Top 3 Podium */}
          <div className="grid items-end gap-4 md:grid-cols-3">
            {podiumOrder.map(({ entry, rank }) => {
              const name = entry.profile?.full_name?.trim() || 'Thành viên';
              const sub = entry.profile?.student_class || entry.profile?.school || '';
              const isFirst = rank === 1;
              const badge = rank === 1 ? '🥇' : rank === 2 ? '🥈' : '🥉';
              const borderStyle =
                rank === 1
                  ? 'border-amber-300 bg-gradient-to-b from-amber-50/90 to-white shadow-md dark:border-amber-700/70 dark:from-amber-950/30 dark:to-slate-900 md:-mt-3'
                  : rank === 2
                    ? 'border-slate-300 bg-gradient-to-b from-slate-100/80 to-white dark:border-slate-700 dark:from-slate-800/40 dark:to-slate-900'
                    : 'border-orange-200 bg-gradient-to-b from-orange-50/70 to-white dark:border-orange-900/60 dark:from-orange-950/20 dark:to-slate-900';

              return (
                <Link
                  key={entry.userId}
                  to={`/user/${entry.userId}`}
                  className={`group flex flex-col items-center rounded-3xl border p-5 text-center transition hover:-translate-y-0.5 hover:shadow-lg ${borderStyle} ${
                    isFirst ? 'order-first md:order-none' : ''
                  }`}
                >
                  <div className="mb-2 text-2xl">{badge}</div>
                  <UserAvatar
                    src={entry.profile?.avatar_url}
                    name={name}
                    size={isFirst ? 'lg' : 'md'}
                    className="shadow-md"
                  />
                  <h3 className="mt-3 max-w-full truncate text-base font-extrabold text-slate-900 group-hover:text-indigo-600 dark:text-white dark:group-hover:text-indigo-400">
                    {name}
                  </h3>
                  {sub && (
                    <p className="mt-0.5 max-w-full truncate text-xs text-slate-500 dark:text-slate-400">
                      {sub}
                    </p>
                  )}

                  <div className="mt-3 inline-flex items-center gap-1 rounded-full bg-indigo-600 px-3.5 py-1 text-xs font-black text-white">
                    <Flame className="h-3.5 w-3.5 text-amber-300" />
                    {entry.totalXp.toLocaleString('vi-VN')} XP
                  </div>

                  <div className="mt-3 flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      <strong>{entry.quizzesCompleted}</strong> đề
                    </span>
                    <span>
                      TB: <strong>{entry.avgScore.toFixed(2)}</strong>
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>

          {/* Full Table */}
          <div className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                <Medal className="h-5 w-5 text-indigo-500" />
                {tab === 'global'
                  ? 'Bảng xếp hạng chi tiết Toàn Server'
                  : `Bảng xếp hạng: ${selectedCourse?.name || 'Học phần'}`}
              </h2>
              <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                <Award className="h-3.5 w-3.5" /> Xếp theo Tổng XP
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
                    <th className="py-2.5 pr-3">Hạng</th>
                    <th className="py-2.5 pr-3">Thành viên</th>
                    <th className="py-2.5 pr-3">Lớp / Trường</th>
                    <th className="py-2.5 pr-3">Số đề đã làm</th>
                    <th className="py-2.5 pr-3">Điểm TB</th>
                    <th className="py-2.5 text-right">Tổng XP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {entries.map((entry, idx) => {
                    const rank = idx + 1;
                    const isMe = user?.id === entry.userId;
                    const name = entry.profile?.full_name?.trim() || 'Thành viên';
                    return (
                      <tr
                        key={entry.userId}
                        className={`text-xs sm:text-sm ${
                          isMe ? 'bg-indigo-50/70 dark:bg-indigo-950/30' : ''
                        }`}
                      >
                        <td className="py-3 pr-3 font-extrabold">
                          {rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `#${rank}`}
                        </td>
                        <td className="py-3 pr-3">
                          <Link
                            to={`/user/${entry.userId}`}
                            className="inline-flex items-center gap-2.5 font-semibold text-slate-900 hover:text-indigo-600 hover:underline dark:text-white dark:hover:text-indigo-400"
                          >
                            <UserAvatar src={entry.profile?.avatar_url} name={name} size="sm" />
                            <span>{name}</span>
                            {isMe && (
                              <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                                Bạn
                              </span>
                            )}
                          </Link>
                        </td>
                        <td className="py-3 pr-3 text-slate-500 dark:text-slate-400">
                          {entry.profile?.student_class || entry.profile?.school || '—'}
                        </td>
                        <td className="py-3 pr-3 font-medium text-slate-700 dark:text-slate-300">
                          {entry.quizzesCompleted}
                        </td>
                        <td className="py-3 pr-3 font-bold text-emerald-600 dark:text-emerald-400">
                          {entry.avgScore.toFixed(2)}
                        </td>
                        <td className="py-3 text-right font-black text-indigo-600 dark:text-indigo-400">
                          {entry.totalXp.toLocaleString('vi-VN')} XP
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
