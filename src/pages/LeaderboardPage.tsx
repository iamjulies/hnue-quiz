import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Award,
  BookOpen,
  Calendar,
  Clock,
  Crown,
  Flame,
  Medal,
  PenLine,
  Search,
  Sparkles,
  Trophy,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { fetchFromR2Cdn, queryPublicWithFallback, supabase } from '../lib/supabase';
import {
  cfFollows,
  isCfPrimaryActive,
  type WeeklyLeaderboardSnapshot,
} from '../lib/cfDataApi';
import { useAuth } from '../lib/auth';
import { formatPresenceLabel, usePresence } from '../lib/presence';
import { getCached, loadSWR } from '../lib/cache';
import { COURSES_CACHE_KEY, fetchAllCourses, filterVisibleCourses } from '../lib/courses';
import { getCourseColor } from '../lib/courseColors';
import { fetchPublicProfilesWithFallback, formatProfileAffiliation, sanitizeDisplayName, searchPublicProfiles, type PublicProfileSearchItem } from '../lib/profile';
import { normalizeVietnamese } from '../lib/vietnamese';
import type { Course, Donation, Profile, QuestionType } from '../types/database';
import { UserAvatar } from '../components/UserAvatar';
import { LeaderboardPodium } from '../components/LeaderboardPodium';
import { RaceSummaryBanner } from '../components/RaceSummaryBanner';
import { EquippedBadgePill } from '../components/EquippedBadgePill';
import { RankDeltaBadge } from '../components/RankDeltaBadge';
import { SearchableCombobox } from '../components/SearchableCombobox';
import { DonationsLeaderboardTab } from '../components/DonationsLeaderboardTab';
import { DonateModal } from '../components/DonateModal';
import { LiquidSegmentedTabs } from '../components/LiquidSegmentedTabs';
import { formatNoodlePacks, formatVnd } from '../lib/donations';
import {
  computeLeaderboardRewards,
  computeQuizWeightsAndCounts,
  computeRankDeltaMap,
  fetchAllPublicAttemptsPaged,
  fetchLeaderboardAttemptsFromR2,
  fetchPublicQuizzesForLeaderboard,
  getDailyComparisonMilestoneMs,
  getVietnamPeriodBounds,
} from '../lib/leaderboardRewards';
import { usePageMeta } from '../lib/pageMeta';
import { matchesStudyTrackCourse, useStudyTrack } from '../lib/studyTrack';

const LEADERBOARD_CACHE_KEY = 'leaderboard:data:v5';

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
  created_at?: string | null;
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
      bestMode: string;
    }
  >();

  for (const row of attempts) {
    if (!row.quiz || row.quiz.visibility !== 'public') continue;
    if (row.mode === 'mistakes') continue;
    const expectedCount = quizQuestionCounts[row.quiz_id] ?? 0;
    if (expectedCount > 0 && expectedCount < 10) continue;
    if (expectedCount > 0 && (Number(row.total_questions) || 0) < expectedCount) continue;
    if (courseIdFilter && row.quiz.course_id !== courseIdFilter) continue;

    const key = `${row.user_id}::${row.quiz_id}`;
    const score = Number(row.score) || 0;
    const correct = Number(row.correct_count) || 0;
    const duration = Number(row.duration_seconds) || 0;
    const attemptMode = row.mode || 'exam';

    const existing = bestByUserQuiz.get(key);
    if (!existing) {
      bestByUserQuiz.set(key, {
        quizId: row.quiz_id,
        userId: row.user_id,
        profile: row.profile,
        bestScore: score,
        bestCorrectCount: correct,
        bestDuration: duration,
        bestMode: attemptMode,
      });
    } else {
      const isBetter =
        score > existing.bestScore ||
        (score === existing.bestScore && correct > existing.bestCorrectCount) ||
        (score === existing.bestScore &&
          correct === existing.bestCorrectCount &&
          duration < existing.bestDuration) ||
        (score === existing.bestScore &&
          correct === existing.bestCorrectCount &&
          duration === existing.bestDuration &&
          attemptMode === 'exam' &&
          existing.bestMode !== 'exam');
      if (isBetter) {
        bestByUserQuiz.set(key, {
          quizId: row.quiz_id,
          userId: row.user_id,
          profile: row.profile || existing.profile,
          bestScore: score,
          bestCorrectCount: correct,
          bestDuration: duration,
          bestMode: attemptMode,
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
    const modeMultiplier = item.bestMode === 'study' ? 0.75 : 1;
    const xp = Math.round(item.bestScore * weightedCorrect * 10 * modeMultiplier);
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
    .filter((entry) => entry.avgScore >= 4)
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
  range?: { startMs: number; endMs: number },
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
    if (range) {
      const ts = row.completed_at ? new Date(row.completed_at).getTime() : 0;
      if (ts < range.startMs || ts >= range.endMs) continue;
    }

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
  const { studyTrack, isThpt, isEnglish, brand } = useStudyTrack();
  usePageMeta(
    `Bảng Xếp Hạng ${brand.name}`,
    `Vinh danh những thành viên tích cực ôn luyện trên ${brand.name}.`,
  );
  const { canSeePresence, isUserOnline } = usePresence();
  const initialCoursesCache = getCached<Course[]>(COURSES_CACHE_KEY, 30 * 60 * 1000, {
    persist: true,
  });
  const initialDataCache = getCached<LeaderboardPayload>(LEADERBOARD_CACHE_KEY, 3 * 60 * 1000, {
    persist: true,
  });

  const [searchParams, setSearchParams] = useSearchParams();
  type LbTab = 'global' | 'course' | 'creators' | 'donations';
  const LB_TAB_FROM_PARAM: Record<string, LbTab> = {
    overall: 'global',
    global: 'global',
    course: 'course',
    authors: 'creators',
    creators: 'creators',
    donations: 'donations',
  };
  const LB_TAB_TO_PARAM: Record<LbTab, string> = {
    global: 'overall',
    course: 'course',
    creators: 'authors',
    donations: 'donations',
  };
  const tab: LbTab = LB_TAB_FROM_PARAM[searchParams.get('tab') || ''] ?? 'global';
  const setTab = (nextTab: LbTab) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      const paramVal = LB_TAB_TO_PARAM[nextTab];
      if (paramVal === 'overall') next.delete('tab');
      else next.set('tab', paramVal);
      return next;
    });
  };
  const [timeframe, setTimeframe] = useState<'all' | 'week'>('week');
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
  const [liveProfilePatches, setLiveProfilePatches] = useState<
    Record<
      string,
      {
        last_seen_at: string | null;
        show_active_status: boolean;
        equipped_badge_id: string | null;
      }
    >
  >({});
  const livePatchedKeyRef = useRef('');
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
  const [recentPaidDonations, setRecentPaidDonations] = useState<Donation[]>([]);
  const [donateModalOpen, setDonateModalOpen] = useState(false);
  const [weeklySnapshots, setWeeklySnapshots] = useState<WeeklyLeaderboardSnapshot[]>([]);
  const [snapshotsDrawerOpen, setSnapshotsDrawerOpen] = useState(false);
  const [selectedSnapshotKey, setSelectedSnapshotKey] = useState<string>('');
  const [snapshotListKind, setSnapshotListKind] = useState<'learners' | 'creators'>('learners');

  useEffect(() => {
    let active = true;
    void fetchFromR2Cdn<{ snapshots?: WeeklyLeaderboardSnapshot[] }>(
      'catalog/leaderboard-snapshots.json',
    ).then((res) => {
      if (!active || !res || !Array.isArray(res.snapshots)) return;
      setWeeklySnapshots(res.snapshots);
      if (res.snapshots.length > 0) {
        setSelectedSnapshotKey((prev) => prev || res.snapshots![0].week_key);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const isActive = () => active;

    let latestCourses = initialCoursesCache ? filterVisibleCourses(initialCoursesCache.data) : [];
    let latestAttempts = initialDataCache?.data.attempts ?? [];

    const syncDefaultCourse = (courseList: Course[], attemptList: RawLeaderboardAttempt[]) => {
      const scopedList = courseList.filter((c) => matchesStudyTrackCourse(c, studyTrack));
      if (scopedList.length === 0) return;
      const activeCourseIds = new Set(
        attemptList.map((a) => a.quiz?.course_id).filter(Boolean) as string[],
      );
      const firstActive = scopedList.find((c) => activeCourseIds.has(c.id)) || scopedList[0];
      setSelectedCourseId((prev) =>
        prev && scopedList.some((c) => c.id === prev) ? prev : firstActive.id,
      );
    };

    void loadSWR<Course[]>(
      COURSES_CACHE_KEY,
      fetchAllCourses,
      (raw) => {
        latestCourses = filterVisibleCourses(raw);
        setCourses(latestCourses);
        syncDefaultCourse(latestCourses, latestAttempts);
      },
      { isActive, ttlMs: 30 * 60 * 1000, persist: true },
    );

    void queryPublicWithFallback((client) =>
      client
        .from('donations')
        .select(
          'id, user_id, donor_name, is_anonymous, amount, note, created_at, paid_at, profile:profiles(id, full_name, avatar_url, equipped_badge_id, last_seen_at, show_active_status)',
        )
        .eq('status', 'paid')
        .order('paid_at', { ascending: false })
        .limit(150),
    ).then(({ data }) => {
      if (active && Array.isArray(data)) {
        setRecentPaidDonations(data as unknown as Donation[]);
      }
    });

    void loadSWR<LeaderboardPayload>(
      LEADERBOARD_CACHE_KEY,
      async () => {
        const [r2Payload, rawQuizzesMeta] = await Promise.all([
          fetchLeaderboardAttemptsFromR2(),
          fetchPublicQuizzesForLeaderboard(),
        ]);

        const rawAttempts = r2Payload
          ? (r2Payload.attempts as unknown as Array<Omit<RawLeaderboardAttempt, 'profile'>>)
          : await fetchAllPublicAttemptsPaged<Omit<RawLeaderboardAttempt, 'profile'>>({
              select:
                'id, quiz_id, user_id, mode, score, correct_count, total_questions, duration_seconds, completed_at, quiz:quizzes!inner(id, course_id, visibility, author_id)',
            });

        const rawQuizzes: Array<Omit<RawPublicQuiz, 'profile'>> = rawQuizzesMeta.map((q) => ({
          id: q.id,
          course_id: q.course_id ?? null,
          author_id: q.author_id ?? null,
          visibility: q.visibility ?? 'public',
          created_at: q.created_at ?? null,
          questions: q.questions,
        }));

        const profileMap = new Map<string, Profile>(
          Object.entries(r2Payload?.profiles ?? {}),
        );
        const missingProfileIds = Array.from(
          new Set(
            [
              ...rawAttempts.map((r) => r.user_id),
              ...rawQuizzes.map((q) => q.author_id || ''),
            ].filter((id) => Boolean(id) && !profileMap.has(id)),
          ),
        );

        if (missingProfileIds.length > 0) {
          const fallbackProfiles = await fetchPublicProfilesWithFallback(missingProfileIds);
          for (const [uid, p] of fallbackProfiles.entries()) {
            profileMap.set(uid, {
              id: p.id,
              full_name: p.full_name,
              student_class: p.student_class,
              faculty: '',
              school: p.school,
              bio: '',
              avatar_url: p.avatar_url,
              created_at: p.updated_at || '',
            });
          }
        }

        const {
          quizTotalWeights: nextQuizTotalWeights,
          quizQuestionCounts: nextQuizQuestionCounts,
        } = computeQuizWeightsAndCounts(rawQuizzesMeta);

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
        ttlMs: 3 * 60 * 1000,
        persist: true,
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
    if (isCfPrimaryActive()) {
      void cfFollows.getIds(user.id).then(({ followingIds }) => {
        if (!active) return;
        setFollowingIds(new Set(followingIds));
      }).catch(() => {});
      return () => {
        active = false;
      };
    }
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

  useEffect(() => {
    const targetIds = Array.from(
      new Set(
        [
          ...attempts.map((a) => a.user_id),
          ...publicQuizzes.map((q) => q.author_id || ''),
        ].filter(Boolean),
      ),
    ).slice(0, 60);
    if (targetIds.length === 0) return;

    const batchKey = `${targetIds.length}:${targetIds[0]}:${targetIds[targetIds.length - 1]}`;
    if (livePatchedKeyRef.current === batchKey) return;
    livePatchedKeyRef.current = batchKey;

    if (isCfPrimaryActive()) return;
    let active = true;
    void supabase
      .from('profiles')
      .select('id, last_seen_at, show_active_status, equipped_badge_id')
      .in('id', targetIds)
      .then(({ data }) => {
        if (!active || !data) return;
        const next: Record<
          string,
          {
            last_seen_at: string | null;
            show_active_status: boolean;
            equipped_badge_id: string | null;
          }
        > = {};
        for (const p of data as Array<{
          id: string;
          last_seen_at: string | null;
          show_active_status: boolean | null;
          equipped_badge_id: string | null;
        }>) {
          next[p.id] = {
            last_seen_at: p.last_seen_at ?? null,
            show_active_status: Boolean(p.show_active_status ?? true),
            equipped_badge_id: p.equipped_badge_id ?? null,
          };
        }
        setLiveProfilePatches(next);
      });

    return () => {
      active = false;
    };
  }, [attempts, publicQuizzes]);

  const trackCourses = useMemo(
    () => courses.filter((c) => matchesStudyTrackCourse(c, studyTrack)),
    [courses, studyTrack],
  );

  const trackQuizMetaMap = useMemo(() => {
    const courseById = new Map(courses.map((c) => [c.id, c]));
    const allowedIds = new Set<string>();
    const map = new Map<string, boolean>();
    for (const q of publicQuizzes) {
      const resolvedCourse = q.course_id ? courseById.get(q.course_id) : undefined;
      const inTrack = matchesStudyTrackCourse(resolvedCourse, studyTrack);
      map.set(q.id, inTrack);
      if (inTrack) allowedIds.add(q.id);
    }
    return { allowedIds, map, courseById };
  }, [courses, publicQuizzes, studyTrack]);

  useEffect(() => {
    if (trackCourses.length === 0) return;
    if (!selectedCourseId || !trackCourses.some((c) => c.id === selectedCourseId)) {
      const firstActive =
        trackCourses.find((c) =>
          attempts.some((a) => a.quiz?.course_id === c.id && trackQuizMetaMap.allowedIds.has(a.quiz_id)),
        ) || trackCourses[0];
      setSelectedCourseId(firstActive.id);
    }
    if (creatorCourseId && !trackCourses.some((c) => c.id === creatorCourseId)) {
      setCreatorCourseId('');
    }
  }, [trackCourses, selectedCourseId, creatorCourseId, attempts, trackQuizMetaMap.allowedIds]);

  const patchedAttempts = useMemo(() => {
    const trackFiltered = attempts.filter((a) => {
      if (trackQuizMetaMap.map.has(a.quiz_id)) {
        return trackQuizMetaMap.map.get(a.quiz_id);
      }
      const cid = a.quiz?.course_id;
      const cObj = cid ? trackQuizMetaMap.courseById.get(cid) : undefined;
      return matchesStudyTrackCourse(cObj, studyTrack);
    });
    if (Object.keys(liveProfilePatches).length === 0) return trackFiltered;
    return trackFiltered.map((a) => {
      const patch = liveProfilePatches[a.user_id];
      if (!patch || !a.profile) return a;
      return { ...a, profile: { ...a.profile, ...patch } };
    });
  }, [attempts, liveProfilePatches, trackQuizMetaMap, studyTrack]);

  const patchedPublicQuizzes = useMemo(() => {
    const trackFiltered = publicQuizzes.filter((q) => trackQuizMetaMap.allowedIds.has(q.id));
    if (Object.keys(liveProfilePatches).length === 0) return trackFiltered;
    return trackFiltered.map((q) => {
      if (!q.author_id || !q.profile) return q;
      const patch = liveProfilePatches[q.author_id];
      if (!patch) return q;
      return { ...q, profile: { ...q.profile, ...patch } };
    });
  }, [publicQuizzes, liveProfilePatches, trackQuizMetaMap]);

  const filteredAttemptsByTimeframe = useMemo(() => {
    if (timeframe === 'all') return patchedAttempts;
    const { currWeekStartMs } = getVietnamPeriodBounds();
    return patchedAttempts.filter((row) => {
      if (!row.completed_at) return false;
      return new Date(row.completed_at).getTime() >= currWeekStartMs;
    });
  }, [patchedAttempts, timeframe]);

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

  const allEntries = useMemo(() => {
    const list = buildLeaderboard(
      filteredAttemptsByTimeframe,
      tab === 'course' ? selectedCourseId || null : null,
      quizTotalWeights,
      quizQuestionCounts,
    );
    return friendsOnly && user?.id
      ? list.filter((e) => e.userId === user.id || followingIds.has(e.userId))
      : list;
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

  const entries = useMemo(() => allEntries.slice(0, 100), [allEntries]);

  const creatorEntries = useMemo(() => {
    const list = buildCreatorLeaderboard(patchedPublicQuizzes, patchedAttempts, creatorCourseId || null);
    if (friendsOnly && user?.id) {
      return list.filter((e) => e.authorId === user.id || followingIds.has(e.authorId));
    }
    return list;
  }, [patchedPublicQuizzes, patchedAttempts, creatorCourseId, friendsOnly, user?.id, followingIds]);

  const dailyMilestoneMs = useMemo(
    () => getDailyComparisonMilestoneMs(),
    [attempts, publicQuizzes],
  );

  const learnerRankDeltas = useMemo(() => {
    const { currWeekStartMs, prevWeekStartMs } = getVietnamPeriodBounds();
    const isWeekMondayComparison = timeframe === 'week' && dailyMilestoneMs <= currWeekStartMs;
    const prevAttempts = isWeekMondayComparison
      ? patchedAttempts.filter((row) => {
          if (!row.completed_at) return false;
          const ts = new Date(row.completed_at).getTime();
          return Number.isFinite(ts) && ts >= prevWeekStartMs && ts < currWeekStartMs;
        })
      : filteredAttemptsByTimeframe.filter((row) => {
          if (!row.completed_at) return false;
          const ts = new Date(row.completed_at).getTime();
          return Number.isFinite(ts) && ts <= dailyMilestoneMs;
        });
    let prevList = buildLeaderboard(
      prevAttempts,
      tab === 'course' ? selectedCourseId || null : null,
      quizTotalWeights,
      quizQuestionCounts,
    );
    if (friendsOnly && user?.id) {
      prevList = prevList.filter((e) => e.userId === user.id || followingIds.has(e.userId));
    }
    return computeRankDeltaMap(
      entries.map((e) => e.userId),
      prevList.map((e) => e.userId),
    );
  }, [
    timeframe,
    patchedAttempts,
    filteredAttemptsByTimeframe,
    dailyMilestoneMs,
    tab,
    selectedCourseId,
    quizTotalWeights,
    quizQuestionCounts,
    friendsOnly,
    user?.id,
    followingIds,
    entries,
  ]);

  const rewards = useMemo(
    () => computeLeaderboardRewards(patchedAttempts, quizTotalWeights, quizQuestionCounts),
    [patchedAttempts, quizTotalWeights, quizQuestionCounts],
  );

  const creatorRankDeltas = useMemo(() => {
    const prevQuizzes = patchedPublicQuizzes.filter((q) => {
      if (!q.created_at) return true;
      const ts = new Date(q.created_at).getTime();
      return Number.isFinite(ts) && ts <= dailyMilestoneMs;
    });
    const prevAttempts = patchedAttempts.filter((row) => {
      if (!row.completed_at) return false;
      const ts = new Date(row.completed_at).getTime();
      return Number.isFinite(ts) && ts <= dailyMilestoneMs;
    });
    let prevList = buildCreatorLeaderboard(prevQuizzes, prevAttempts, creatorCourseId || null);
    if (friendsOnly && user?.id) {
      prevList = prevList.filter((e) => e.authorId === user.id || followingIds.has(e.authorId));
    }
    return computeRankDeltaMap(
      creatorEntries.map((e) => e.authorId),
      prevList.map((e) => e.authorId),
    );
  }, [
    patchedPublicQuizzes,
    patchedAttempts,
    dailyMilestoneMs,
    creatorCourseId,
    friendsOnly,
    user?.id,
    followingIds,
    creatorEntries,
  ]);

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

  const prevWeekBounds = useMemo(() => getVietnamPeriodBounds(), []);

  const prevWeekTopCreator = useMemo(() => {
    const list = buildCreatorLeaderboard(patchedPublicQuizzes, patchedAttempts, null, {
      startMs: prevWeekBounds.prevWeekStartMs,
      endMs: prevWeekBounds.prevWeekEndMs,
    });
    const top = list[0];
    return top && top.otherAttemptsCount > 0 ? top : null;
  }, [patchedAttempts, prevWeekBounds.prevWeekEndMs, prevWeekBounds.prevWeekStartMs, patchedPublicQuizzes]);

  const prevWeekTopDonor = useMemo(() => {
    const inPrevWeek = recentPaidDonations.filter((d) => {
      const ts = new Date(d.paid_at || d.created_at).getTime();
      return ts >= prevWeekBounds.prevWeekStartMs && ts < prevWeekBounds.prevWeekEndMs;
    });
    if (inPrevWeek.length === 0) return null;

    const nonAnon = inPrevWeek.filter((d) => !d.is_anonymous);
    const pool = nonAnon.length > 0 ? nonAnon : inPrevWeek;
    const isAnonFallback = nonAnon.length === 0;

    const aggMap = new Map<
      string,
      {
        userId: string | null;
        displayName: string;
        isAnonymous: boolean;
        totalAmount: number;
        profile: Donation['profile'] | null;
      }
    >();

    for (const d of pool) {
      const key = isAnonFallback
        ? 'anon-top'
        : d.user_id
          ? `user:${d.user_id}`
          : `guest:${d.donor_name.trim().toLowerCase() || d.id}`;
      const name = isAnonFallback
        ? 'Nhà hảo tâm ẩn danh'
        : d.profile?.full_name?.trim() || d.donor_name.trim() || 'Nhà hảo tâm ẩn danh';
      const existing = aggMap.get(key);
      if (!existing) {
        aggMap.set(key, {
          userId: isAnonFallback ? null : d.user_id,
          displayName: name,
          isAnonymous: isAnonFallback,
          totalAmount: Number(d.amount || 0),
          profile: isAnonFallback ? null : (d.profile ?? null),
        });
      } else {
        existing.totalAmount += Number(d.amount || 0);
      }
    }

    return Array.from(aggMap.values()).sort((a, b) => b.totalAmount - a.totalAmount)[0] ?? null;
  }, [prevWeekBounds.prevWeekEndMs, prevWeekBounds.prevWeekStartMs, recentPaidDonations]);

  const activeTotalCount = tab === 'creators' ? creatorEntries.length : allEntries.length;
  const podiumSlots = [1, 2, 3].map((rank) => {
    const learnerEntry = entries[rank - 1] ?? null;
    const creatorEntry = creatorEntries[rank - 1] ?? null;
    const activeProfile = tab === 'creators' ? creatorEntry?.profile : learnerEntry?.profile;
    const activeUid = tab === 'creators' ? creatorEntry?.authorId : learnerEntry?.userId;
    const online = isUserOnline(
      activeUid,
      activeProfile?.show_active_status,
      activeProfile?.last_seen_at,
    );
    const presence = formatPresenceLabel(
      online,
      activeProfile?.last_seen_at,
      canSeePresence && activeProfile?.show_active_status !== false,
    );
    const rankDelta =
      tab === 'creators'
        ? creatorEntry
          ? (creatorRankDeltas[creatorEntry.authorId] ?? null)
          : null
        : learnerEntry
          ? (learnerRankDeltas[learnerEntry.userId] ?? null)
          : null;
    return {
      rank: rank as 1 | 2 | 3,
      learnerEntry,
      creatorEntry,
      rankDelta,
      isOnline: online,
      offlineBadge: presence?.shortBadge ?? null,
      lastSeenAt: activeProfile?.last_seen_at ?? null,
      showActiveStatus: activeProfile?.show_active_status ?? true,
    };
  });
  const [searchQuery, setSearchQuery] = useState('');
  const normalizedSearch = useMemo(() => normalizeVietnamese(searchQuery), [searchQuery]);
  const isSearching = normalizedSearch.length > 0;
  const [remoteProfiles, setRemoteProfiles] = useState<PublicProfileSearchItem[]>([]);
  const [searchingRemoteProfiles, setSearchingRemoteProfiles] = useState(false);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setRemoteProfiles([]);
      setSearchingRemoteProfiles(false);
      return;
    }
    let active = true;
    setSearchingRemoteProfiles(true);
    const timer = window.setTimeout(() => {
      void searchPublicProfiles(q, 8)
        .then((rows) => {
          if (!active) return;
          setRemoteProfiles(rows);
        })
        .catch(() => {
          if (!active) return;
          setRemoteProfiles([]);
        })
        .finally(() => {
          if (active) setSearchingRemoteProfiles(false);
        });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  const displayedListEntries = useMemo(() => {
    const ranked = entries.map((entry, idx) => ({ entry, rank: idx + 1 }));
    if (!isSearching) return ranked.slice(3, 100);
    return ranked.filter(({ entry }) =>
      normalizeVietnamese(
        `${sanitizeDisplayName(entry.profile?.full_name, 'Thành viên')} ${entry.profile?.student_class || ''} ${entry.profile?.school || ''}`,
      ).includes(normalizedSearch),
    );
  }, [entries, isSearching, normalizedSearch]);

  const displayedListCreatorEntries = useMemo(() => {
    const ranked = creatorEntries.slice(0, 100).map((entry, idx) => ({ entry, rank: idx + 1 }));
    if (!isSearching) return ranked.slice(3, 100);
    return ranked.filter(({ entry }) =>
      normalizeVietnamese(
        `${sanitizeDisplayName(entry.profile?.full_name, 'Thành viên')} ${entry.profile?.student_class || ''} ${entry.profile?.school || ''}`,
      ).includes(normalizedSearch),
    );
  }, [creatorEntries, isSearching, normalizedSearch]);

  const suggestedRemoteProfiles = useMemo(() => {
    if (tab === 'donations') return remoteProfiles;
    const matchedIds = new Set(
      tab === 'creators'
        ? displayedListCreatorEntries.map((item) => item.entry.authorId)
        : displayedListEntries.map((item) => item.entry.userId),
    );
    return remoteProfiles.filter((p) => !matchedIds.has(p.id));
  }, [displayedListCreatorEntries, displayedListEntries, remoteProfiles, tab]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="rounded-3xl border border-slate-200 bg-gradient-to-br from-indigo-600 via-blue-700 to-emerald-600 p-5 text-white shadow-lg sm:p-6 dark:border-slate-800">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold backdrop-blur-xs">
            <Trophy className="h-3.5 w-3.5 text-amber-300" /> Bảng Vinh Danh Học Tập
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
            Bảng Xếp Hạng {brand.name}
          </h1>
          <p className="max-w-2xl text-xs leading-relaxed text-blue-100 sm:text-sm">
            {isEnglish
              ? 'Vinh danh các bạn chăm chỉ luyện thi Tiếng Anh Quốc tế (PET, TOEIC, VSTEP, IELTS) trên toàn hệ thống và theo từng chứng chỉ.'
              : isThpt
                ? 'Vinh danh các sĩ tử chăm chỉ ôn thi Tốt nghiệp THPT 2025+ toàn hệ thống và theo từng môn học.'
                : 'Vinh danh những thành viên tích cực ôn luyện trên toàn hệ thống và theo từng học phần.'}
          </p>
        </div>
      </div>

      {/* Hall of Fame: Prev Week 3-Column Showcase + Prev Month Champion */}
      {(rewards.prevWeekChampion ||
        prevWeekTopCreator ||
        prevWeekTopDonor ||
        rewards.prevMonthChampion) && (
        <section className="space-y-3 rounded-3xl border border-amber-200/80 bg-gradient-to-br from-amber-50/80 via-white to-orange-50/70 p-4 shadow-2xs sm:p-5 dark:border-amber-900/50 dark:from-amber-950/30 dark:via-slate-900 dark:to-orange-950/20 love:border-pink-200 love:from-pink-50/70 love:via-[#fffbfc] love:to-amber-50/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-amber-900 dark:text-amber-200 love:text-pink-900">
              <Crown className="h-4 w-4 text-amber-500" />
              Vinh danh Tuần trước
            </h2>
            <span className="text-[11px] font-medium text-amber-700/80 dark:text-amber-300/70 love:text-pink-700/80">
              Top 1–3 kỳ trước được trao khung Avatar &amp; danh hiệu toàn trang
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {/* 1. Quán quân Tuần trước */}
            {rewards.prevWeekChampion ? (
              (() => {
                const champ = rewards.prevWeekChampion;
                const champName = sanitizeDisplayName(champ.profile?.full_name, 'Thành viên');
                const topCourse = champ.topCourseId
                  ? courses.find((c) => c.id === champ.topCourseId)
                  : null;
                const online = isUserOnline(
                  champ.userId,
                  champ.profile?.show_active_status,
                  champ.profile?.last_seen_at,
                );
                const presence = formatPresenceLabel(
                  online,
                  champ.profile?.last_seen_at,
                  canSeePresence && champ.profile?.show_active_status !== false,
                );
                return (
                  <div className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-200/80 bg-white/95 p-3.5 dark:border-amber-800/50 dark:bg-slate-900/85 love:border-pink-200 love:bg-white">
                    <div className="flex min-w-0 items-center gap-3">
                      <UserAvatar
                        src={champ.profile?.avatar_url}
                        name={champName}
                        size="md"
                        rankFrame="gold"
                        isOnline={online}
                        offlineBadge={presence?.shortBadge ?? null}
                      />
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300 love:text-pink-600">
                          🥇 Quán quân Tuần trước
                        </div>
                        <Link
                          to={`/user/${champ.userId}`}
                          className="block truncate text-sm font-extrabold text-slate-900 hover:text-indigo-600 hover:underline dark:text-white"
                        >
                          {champName}
                        </Link>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                          <span className="font-bold text-indigo-600 dark:text-indigo-400">
                            {champ.totalXp.toLocaleString('vi-VN')} XP
                          </span>
                          {topCourse && (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                getCourseColor(topCourse.code, topCourse.category).badge
                              }`}
                            >
                              {topCourse.code || topCourse.name}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <Link
                      to={topCourse ? `/courses/${topCourse.id}` : '/courses'}
                      className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-amber-600 love:bg-pink-500 love:hover:bg-pink-600"
                    >
                      {champ.userId === user?.id ? '🔥 Giữ vững ngôi đầu' : '⚡ Vượt mặt ngay'}
                    </Link>
                  </div>
                );
              })()
            ) : (
              <div className="flex flex-col justify-between gap-2 rounded-2xl border border-dashed border-amber-200 bg-white/60 p-3.5 text-xs text-slate-500 dark:border-amber-900/40 dark:bg-slate-900/40 dark:text-slate-400">
                <div className="font-bold text-amber-700 dark:text-amber-300">
                  🥇 Quán quân Tuần trước
                </div>
                <p>Chưa có dữ liệu XP tuần trước. Hãy làm đề ngay để tranh ngôi đầu!</p>
                <Link
                  to="/courses"
                  className="inline-flex w-full items-center justify-center rounded-xl border border-amber-300 bg-white px-3 py-1.5 font-bold text-amber-700 hover:bg-amber-50 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-300"
                >
                  Làm đề ngay →
                </Link>
              </div>
            )}

            {/* 2. Tác giả của Tuần */}
            {prevWeekTopCreator ? (
              (() => {
                const author = prevWeekTopCreator;
                const authorName = sanitizeDisplayName(author.profile?.full_name, 'Thành viên');
                const online = isUserOnline(
                  author.authorId,
                  author.profile?.show_active_status,
                  author.profile?.last_seen_at,
                );
                const presence = formatPresenceLabel(
                  online,
                  author.profile?.last_seen_at,
                  canSeePresence && author.profile?.show_active_status !== false,
                );
                return (
                  <div className="flex flex-col justify-between gap-3 rounded-2xl border border-indigo-200/80 bg-white/95 p-3.5 dark:border-indigo-800/50 dark:bg-slate-900/85 love:border-sky-200 love:bg-white">
                    <div className="flex min-w-0 items-center gap-3">
                      <UserAvatar
                        src={author.profile?.avatar_url}
                        name={authorName}
                        size="md"
                        rankFrame="silver"
                        isOnline={online}
                        offlineBadge={presence?.shortBadge ?? null}
                      />
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-indigo-600 dark:text-indigo-300 love:text-sky-600">
                          ✍️ Tác giả của Tuần
                        </div>
                        <Link
                          to={`/user/${author.authorId}`}
                          className="block truncate text-sm font-extrabold text-slate-900 hover:text-indigo-600 hover:underline dark:text-white"
                        >
                          {authorName}
                        </Link>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <strong className="text-emerald-600 dark:text-emerald-400">
                            {author.otherAttemptsCount.toLocaleString('vi-VN')} lượt làm
                          </strong>{' '}
                          • {author.uniqueLearnersCount} người học
                        </div>
                      </div>
                    </div>
                    <Link
                      to={`/user/${author.authorId}`}
                      className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-indigo-700 love:bg-sky-500 love:hover:bg-sky-600"
                    >
                      📚 Xem bộ đề tác giả
                    </Link>
                  </div>
                );
              })()
            ) : (
              <div className="flex flex-col justify-between gap-2 rounded-2xl border border-dashed border-indigo-200 bg-white/60 p-3.5 text-xs text-slate-500 dark:border-indigo-900/40 dark:bg-slate-900/40 dark:text-slate-400">
                <div className="font-bold text-indigo-600 dark:text-indigo-300">
                  ✍️ Tác giả của Tuần
                </div>
                <p>Chưa có lượt làm đề cộng đồng tuần trước. Hãy chia sẻ đề công khai!</p>
                <Link
                  to="/create"
                  className="inline-flex w-full items-center justify-center rounded-xl border border-indigo-200 bg-white px-3 py-1.5 font-bold text-indigo-600 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
                >
                  Tạo đề ngay →
                </Link>
              </div>
            )}

            {/* 3. Nhà Hảo Tâm của Tuần */}
            {prevWeekTopDonor ? (
              (() => {
                const donor = prevWeekTopDonor;
                const online =
                  donor.userId && donor.profile
                    ? isUserOnline(
                        donor.userId,
                        donor.profile.show_active_status,
                        donor.profile.last_seen_at,
                      )
                    : false;
                const presence =
                  donor.userId && donor.profile
                    ? formatPresenceLabel(
                        online,
                        donor.profile.last_seen_at,
                        canSeePresence && donor.profile.show_active_status !== false,
                      )
                    : null;
                return (
                  <div className="flex flex-col justify-between gap-3 rounded-2xl border border-rose-200/80 bg-white/95 p-3.5 dark:border-rose-800/50 dark:bg-slate-900/85 love:border-pink-200 love:bg-white">
                    <div className="flex min-w-0 items-center gap-3">
                      <UserAvatar
                        src={donor.isAnonymous ? null : donor.profile?.avatar_url}
                        name={donor.displayName}
                        size="md"
                        rankFrame="bronze"
                        isOnline={online}
                        offlineBadge={presence?.shortBadge ?? null}
                      />
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-rose-600 dark:text-rose-300 love:text-pink-600">
                          🍜 Nhà Hảo Tâm của Tuần
                        </div>
                        {donor.userId && !donor.isAnonymous ? (
                          <Link
                            to={`/user/${donor.userId}`}
                            className="block truncate text-sm font-extrabold text-slate-900 hover:text-indigo-600 hover:underline dark:text-white"
                          >
                            {donor.displayName}
                          </Link>
                        ) : (
                          <div className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                            {donor.displayName}
                          </div>
                        )}
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <strong className="text-amber-600 dark:text-amber-400">
                            {formatNoodlePacks(donor.totalAmount)}
                          </strong>{' '}
                          ({formatVnd(donor.totalAmount)})
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDonateModalOpen(true)}
                      className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:from-amber-600 hover:to-orange-600 love:from-pink-500 love:to-rose-500"
                    >
                      🍜 Mời gói mì
                    </button>
                  </div>
                );
              })()
            ) : (
              <div className="flex flex-col justify-between gap-2 rounded-2xl border border-dashed border-rose-200 bg-white/60 p-3.5 text-xs text-slate-500 dark:border-rose-900/40 dark:bg-slate-900/40 dark:text-slate-400 love:border-pink-200">
                <div className="font-bold text-rose-600 dark:text-rose-300 love:text-pink-600">
                  🍜 Nhà Hảo Tâm của Tuần
                </div>
                <p>Chưa có lượt tiếp sức tuần trước. Mời dev gói mì để lên Bảng Vàng!</p>
                <button
                  type="button"
                  onClick={() => setDonateModalOpen(true)}
                  className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-3 py-1.5 font-bold text-white shadow-2xs transition hover:from-amber-600 hover:to-orange-600 love:from-pink-500 love:to-rose-500"
                >
                  🍜 Mời gói mì
                </button>
              </div>
            )}
          </div>

          {rewards.prevMonthChampion &&
            (() => {
              const champ = rewards.prevMonthChampion;
              const champName = champ.profile?.full_name?.trim() || 'Thành viên';
              const topCourse = champ.topCourseId
                ? courses.find((c) => c.id === champ.topCourseId)
                : null;
              const online = isUserOnline(
                champ.userId,
                champ.profile?.show_active_status,
                champ.profile?.last_seen_at,
              );
              const presence = formatPresenceLabel(
                online,
                champ.profile?.last_seen_at,
                canSeePresence && champ.profile?.show_active_status !== false,
              );
              return (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/80 bg-white/95 px-4 py-3 dark:border-amber-800/50 dark:bg-slate-900/85 love:border-pink-200 love:bg-white">
                  <div className="flex min-w-0 items-center gap-3">
                    <UserAvatar
                      src={champ.profile?.avatar_url}
                      name={champName}
                      size="sm"
                      rankFrame="gold"
                      isOnline={online}
                      offlineBadge={presence?.shortBadge ?? null}
                    />
                    <div className="min-w-0 text-xs">
                      <span className="font-bold text-amber-700 dark:text-amber-300 love:text-pink-600">
                        👑 Quán quân Tháng {rewards.prevMonthNumber}:{' '}
                      </span>
                      <Link
                        to={`/user/${champ.userId}`}
                        className="font-extrabold text-slate-900 hover:text-indigo-600 hover:underline dark:text-white"
                      >
                        {champName}
                      </Link>
                      <span className="ml-2 font-bold text-indigo-600 tabular-nums dark:text-indigo-400">
                        • {champ.totalXp.toLocaleString('vi-VN')} XP
                      </span>
                    </div>
                  </div>
                  <Link
                    to={topCourse ? `/courses/${topCourse.id}` : '/courses'}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-amber-500 px-3 py-1 text-xs font-bold text-white transition hover:bg-amber-600 love:bg-pink-500 love:hover:bg-pink-600"
                  >
                    {champ.userId === user?.id ? '🔥 Giữ vững ngôi đầu' : '⚡ Vượt mặt ngay'}
                  </Link>
                </div>
              );
            })()}
        </section>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <LiquidSegmentedTabs
            value={tab}
            onChange={setTab}
            scrollable
            ariaLabel="Danh mục bảng xếp hạng"
            itemClassName="text-xs px-3.5 py-2"
            items={[
              {
                id: 'global',
                label: 'BXH Toàn Server',
                icon: <Crown className="h-4 w-4" />,
              },
              {
                id: 'course',
                label: 'BXH Theo Học phần',
                icon: <BookOpen className="h-4 w-4" />,
              },
              {
                id: 'creators',
                label: 'Top Người soạn đề',
                icon: <PenLine className="h-4 w-4" />,
              },
              {
                id: 'donations',
                label: 'Bảng Vàng Tiếp Sức',
                icon: <span>🍜</span>,
                capsuleClassName:
                  'bg-gradient-to-r from-amber-500 to-orange-500 love:from-pink-500 love:to-rose-500',
              },
            ]}
          />
          {weeklySnapshots.length > 0 && (
            <button
              type="button"
              onClick={() => setSnapshotsDrawerOpen((v) => !v)}
              aria-expanded={snapshotsDrawerOpen}
              className={`hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
                snapshotsDrawerOpen
                  ? 'border border-violet-500 bg-violet-600 text-white shadow-xs'
                  : 'hnue-glass-surface border border-violet-200/80 bg-violet-50/75 text-violet-800 hover:bg-violet-100/80 dark:border-violet-800/60 dark:bg-violet-950/40 dark:text-violet-300'
              }`}
            >
              <Trophy className="h-3.5 w-3.5" />
              Lịch sử Vinh danh các tuần ({weeklySnapshots.length})
            </button>
          )}
        </div>

        {tab !== 'donations' && (
          <div className="flex flex-wrap items-center gap-2">
          {tab !== 'creators' && (
            <LiquidSegmentedTabs
              value={timeframe}
              onChange={setTimeframe}
              variant="compact"
              ariaLabel="Khoảng thời gian xếp hạng"
              items={[
                {
                  id: 'week',
                  label: 'Tuần này',
                  icon: <Calendar className="h-3.5 w-3.5" />,
                },
                {
                  id: 'all',
                  label: 'Toàn thời gian',
                },
              ]}
            />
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
              : timeframe === 'all' && activeTotalCount > 100
                ? `Top 100 / ${activeTotalCount} thành viên`
                : `${activeTotalCount} thành viên đã tham gia`}
          </span>
          {tab !== 'creators' && (
            <span className="inline-flex items-center rounded-full border border-amber-200/80 bg-amber-50/80 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
              Điều kiện ghi danh BXH: Điểm trung bình từ 4.00 trở lên
            </span>
          )}
        </div>
        )}
      </div>

      {/* Weekly Hall of Fame Snapshots Drawer */}
      {snapshotsDrawerOpen && weeklySnapshots.length > 0 && (() => {
        const activeSnap =
          weeklySnapshots.find((s) => s.week_key === selectedSnapshotKey) ?? weeklySnapshots[0];
        const snapLearners = activeSnap.top_learners.slice(0, 10);
        const snapCreators = activeSnap.top_creators.slice(0, 10);
        return (
          <section className="hnue-glass-surface rounded-3xl border border-violet-200/85 bg-gradient-to-br from-violet-50/75 via-white to-amber-50/60 p-4 shadow-xs sm:p-5 dark:border-violet-900/60 dark:from-violet-950/30 dark:via-slate-900 dark:to-amber-950/20">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
                  <Trophy className="h-4 w-4 text-amber-500" />
                  Lịch sử Vinh danh các tuần (Weekly Hall of Fame)
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Bảng xếp hạng được chốt vĩnh viễn lúc 00:01 Thứ Hai hàng tuần ({activeSnap.total_attempts.toLocaleString('vi-VN')} lượt thi trong tuần)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-[11px] font-bold dark:border-slate-700 dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => setSnapshotListKind('learners')}
                    className={`rounded-lg px-2.5 py-1 ${
                      snapshotListKind === 'learners'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    Top 10 Học viên
                  </button>
                  <button
                    type="button"
                    onClick={() => setSnapshotListKind('creators')}
                    className={`rounded-lg px-2.5 py-1 ${
                      snapshotListKind === 'creators'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    Top 10 Tác giả
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setSnapshotsDrawerOpen(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-600 dark:hover:bg-slate-800"
                  title="Đóng"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Week pills */}
            <div className="mb-3 flex flex-wrap gap-1.5">
              {weeklySnapshots.map((snap) => {
                const active = snap.week_key === activeSnap.week_key;
                return (
                  <button
                    key={snap.week_key}
                    type="button"
                    onClick={() => setSelectedSnapshotKey(snap.week_key)}
                    className={`rounded-xl border px-3 py-1.5 text-[11px] font-bold transition ${
                      active
                        ? 'border-violet-600 bg-violet-600 text-white shadow-2xs'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {snap.week_label} ({snap.week_key})
                  </button>
                );
              })}
            </div>

            {snapshotListKind === 'learners' ? (
              snapLearners.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-400">
                  Không có dữ liệu học viên cho tuần này.
                </p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {snapLearners.map((entry) => (
                    <Link
                      key={entry.userId}
                      to={`/user/${entry.userId}`}
                      className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white/95 px-3 py-2 transition hover:border-violet-300 dark:border-slate-800 dark:bg-slate-900/90"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <span
                          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-black ${
                            entry.rank === 1
                              ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                              : entry.rank === 2
                                ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                                : entry.rank === 3
                                  ? 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300'
                                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          #{entry.rank}
                        </span>
                        <UserAvatar
                          src={entry.avatar_url}
                          name={entry.full_name}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                              {sanitizeDisplayName(entry.full_name)}
                            </span>
                            <EquippedBadgePill badgeId={entry.equipped_badge_id ?? undefined} />
                          </div>
                          <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                            {entry.quizzesCompleted} đề • ĐTB {Number(entry.avgScore).toFixed(2)}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 whitespace-nowrap text-xs font-black text-indigo-600 tabular-nums dark:text-indigo-400">
                        {entry.totalXp.toLocaleString('vi-VN')} XP
                      </span>
                    </Link>
                  ))}
                </div>
              )
            ) : snapCreators.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400">
                Không có dữ liệu tác giả cho tuần này.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {snapCreators.map((entry) => (
                  <Link
                    key={entry.authorId}
                    to={`/user/${entry.authorId}`}
                    className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white/95 px-3 py-2 transition hover:border-violet-300 dark:border-slate-800 dark:bg-slate-900/90"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-xs font-black text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                        #{entry.rank}
                      </span>
                      <UserAvatar
                        src={entry.avatar_url}
                        name={entry.full_name}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                            {sanitizeDisplayName(entry.full_name)}
                          </span>
                          <EquippedBadgePill badgeId={entry.equipped_badge_id ?? undefined} />
                        </div>
                        <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                          {entry.publicQuizzesCount} đề công khai • {entry.uniqueLearnersCount} người học
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 whitespace-nowrap text-xs font-black text-amber-600 tabular-nums dark:text-amber-400">
                      {entry.otherAttemptsCount.toLocaleString('vi-VN')} lượt
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        );
      })()}

      {/* Member Search Bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Tìm tên thành viên, lớp hoặc trường..."
          className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pr-9 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Xóa từ khóa tìm kiếm"
            className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Course Selector for Tab 2 */}
      {tab === 'course' && (
        <div className="hnue-glass-surface hnue-spotlight-card space-y-3 rounded-2xl border border-slate-200 bg-white/95 p-4 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
              Chọn học phần để xem bảng xếp hạng:
            </label>
            <div className="w-full sm:w-96">
              <SearchableCombobox
                value={(() => {
                  const found = trackCourses.find((c) => c.id === selectedCourseId);
                  if (!found) return '';
                  const count = courseParticipantCounts.get(found.id)?.size ?? 0;
                  return `${found.code} — ${found.name} (${count} người)`;
                })()}
                onChange={(label) => {
                  const found = trackCourses.find((c) => {
                    const count = courseParticipantCounts.get(c.id)?.size ?? 0;
                    return `${c.code} — ${c.name} (${count} người)` === label;
                  });
                  if (found) setSelectedCourseId(found.id);
                }}
                options={trackCourses.map((c) => {
                  const count = courseParticipantCounts.get(c.id)?.size ?? 0;
                  return {
                    name: `${c.code} — ${c.name} (${count} người)`,
                    abbr: c.code,
                  };
                })}
                placeholder="Chọn học phần..."
                searchPlaceholder="Tìm mã hoặc tên học phần..."
                hideAnonymous
                allowClear={false}
                triggerClassName="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-300 bg-slate-50 py-2 pl-3 pr-8 text-left text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:bg-white love:text-rose-950"
              />
            </div>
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
        <div className="hnue-glass-surface hnue-spotlight-card space-y-3 rounded-2xl border border-slate-200 bg-white/95 p-4 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
              Lọc Top Người soạn đề theo phạm vi:
            </label>
            <div className="w-full sm:w-96">
              <SearchableCombobox
                value={(() => {
                  if (!creatorCourseId) return '';
                  const found = trackCourses.find((c) => c.id === creatorCourseId);
                  if (!found) return '';
                  const count = courseCreatorCounts.get(found.id)?.size ?? 0;
                  return `${found.code} — ${found.name} (${count} tác giả)`;
                })()}
                onChange={(label) => {
                  if (!label) {
                    setCreatorCourseId('');
                    return;
                  }
                  const found = trackCourses.find((c) => {
                    const count = courseCreatorCounts.get(c.id)?.size ?? 0;
                    return `${c.code} — ${c.name} (${count} tác giả)` === label;
                  });
                  if (found) setCreatorCourseId(found.id);
                }}
                options={trackCourses.map((c) => {
                  const count = courseCreatorCounts.get(c.id)?.size ?? 0;
                  return {
                    name: `${c.code} — ${c.name} (${count} tác giả)`,
                    abbr: c.code,
                  };
                })}
                placeholder="Tất cả học phần"
                searchPlaceholder="Tìm mã hoặc tên học phần..."
                hideAnonymous
                allOptionLabel="Tất cả học phần"
                triggerClassName="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-300 bg-slate-50 py-2 pl-3 pr-8 text-left text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:bg-white love:text-rose-950"
              />
            </div>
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
              Toàn hệ thống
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

      {tab === 'donations' && <DonationsLeaderboardTab searchQuery={searchQuery} />}

      {/* Weekly Top 10 Reward Congratulation Banner */}
      {tab !== 'donations' &&
        user &&
        !loading &&
        rewards.rewardsByUser[user.id]?.prevWeekRank &&
        (rewards.rewardsByUser[user.id].prevWeekRank ?? 99) <= 10 && (() => {
          const myReward = rewards.rewardsByUser[user.id];
          return (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cyan-300/80 bg-gradient-to-r from-cyan-50/80 via-indigo-50/70 to-purple-50/80 px-4 py-3 text-xs shadow-2xs dark:border-cyan-800/60 dark:from-cyan-950/35 dark:via-indigo-950/35 dark:to-purple-950/35">
              <div className="flex items-center gap-3">
                <UserAvatar
                  src={user.user_metadata?.avatar_url}
                  name={user.user_metadata?.full_name || 'Bạn'}
                  size="sm"
                  rankFrame={myReward.frame}
                />
                <div className="space-y-0.5">
                  <div className="font-extrabold text-slate-900 dark:text-white">
                    Chúc mừng bạn đã đạt Hạng #{myReward.prevWeekRank} tuần trước &amp; nhận danh hiệu{' '}
                    <span className="text-indigo-600 dark:text-cyan-300">
                      {myReward.titleBadge}
                    </span>
                    !
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    Khung Avatar và danh hiệu vinh danh của bạn đang hiển thị trên toàn hệ thống trong tuần này.
                  </p>
                </div>
              </div>
            </div>
          );
        })()}

      {/* Self Rank Highlight */}
      {tab !== 'donations' && user && !loading && (
        <div className="hnue-glass-surface hnue-spotlight-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-5 py-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/30">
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
                        <span>(Toàn hệ thống)</span>
                      )}
                      <RankDeltaBadge
                        delta={creatorRankDeltas[myCreatorEntry.authorId]}
                        suffix="so với hôm qua"
                      />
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
                  className="hnue-cta-gloss hnue-spring-btn rounded-xl bg-indigo-600 px-3.5 py-1.5 font-bold text-white hover:bg-indigo-700"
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
                    <RankDeltaBadge
                      delta={learnerRankDeltas[myEntry.userId]}
                      suffix="so với hôm qua"
                    />
                  </div>
                  <div className="text-xs text-indigo-700 tabular-nums dark:text-indigo-300">
                    Đã hoàn thành <strong>{myEntry.quizzesCompleted}</strong> bộ đề • Điểm:{' '}
                    <strong>{myEntry.avgScore.toFixed(2)}/10</strong>
                  </div>
                </div>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-1.5 text-sm font-black text-indigo-600 tabular-nums shadow-xs dark:bg-slate-900 dark:text-indigo-400">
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
                className="hnue-cta-gloss hnue-spring-btn rounded-xl bg-indigo-600 px-3.5 py-1.5 font-bold text-white hover:bg-indigo-700"
              >
                Vào làm đề ngay
              </Link>
            </div>
          )}
        </div>
      )}

      {tab === 'donations' ? null : loading ? (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="hnue-glass-surface hnue-shimmer h-44 rounded-3xl border border-slate-200/80 bg-white/80 dark:border-white/10 dark:bg-slate-900/75"
              />
            ))}
          </div>
          <div className="hnue-glass-surface hnue-shimmer h-64 rounded-3xl border border-slate-200/80 bg-white/80 dark:border-white/10 dark:bg-slate-900/75" />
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
            className="hnue-cta-gloss hnue-spring-btn mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
          >
            {tab === 'creators' ? 'Tạo đề chia sẻ ngay' : 'Khám phá kho đề'}
          </Link>
        </div>
      ) : (
        <>
          <RaceSummaryBanner
            metricLabel={
              tab === 'creators'
                ? 'Tổng lượt luyện bộ đề'
                : timeframe === 'week'
                  ? 'Tổng XP đua top Tuần này'
                  : 'Tổng XP tích lũy toàn thời gian'
            }
            metricValue={
              tab === 'creators'
                ? `${creatorEntries
                    .reduce((sum, e) => sum + e.otherAttemptsCount, 0)
                    .toLocaleString('vi-VN')} lượt`
                : `${allEntries.reduce((sum, e) => sum + e.totalXp, 0).toLocaleString('vi-VN')} XP`
            }
            metricSubtitle={
              tab === 'creators'
                ? creatorEntries.length > 100
                  ? `Top 100 / ${creatorEntries.length} tác giả chia sẻ`
                  : `${creatorEntries.length} tác giả chia sẻ`
                : allEntries.length > 100
                  ? `Top 100 / ${allEntries.length} thành viên • ${allEntries
                      .reduce((sum, e) => sum + e.quizzesCompleted, 0)
                      .toLocaleString('vi-VN')} lượt`
                  : `${allEntries.length} thành viên • ${allEntries
                      .reduce((sum, e) => sum + e.quizzesCompleted, 0)
                      .toLocaleString('vi-VN')} lượt`
            }
            icon={
              tab === 'creators' ? <PenLine className="h-5 w-5" /> : <Trophy className="h-5 w-5" />
            }
          />

          {/* 3D Cylindrical Top 3 Podium (Mobile: 1 -> 2 -> 3, Desktop: 2 - 1 - 3) */}
          {!isSearching && (
            <LeaderboardPodium
              slots={podiumSlots}
              mode={tab === 'creators' ? 'creators' : 'learner'}
              emptyTargetUrl={
                tab === 'creators'
                  ? '/create'
                  : tab === 'course' && selectedCourseId
                    ? `/courses/${selectedCourseId}`
                    : '/courses'
              }
              transitionTitle={
                tab === 'creators'
                  ? 'ĐÓNG GÓP TRI THỨC • LAN TỎA ĐỀ HAY'
                  : 'CHINH PHỤC BẢNG XẾP HẠNG • ĐUA TOP NHẬN DANH HIỆU'
              }
              transitionSubtitle={
                tab === 'creators'
                  ? 'Mỗi lượt sinh viên khác vào luyện đề công khai của bạn sẽ được ghi nhận trên bảng vinh danh tác giả.'
                  : 'Top 1–10 tuần nhận khung Avatar & danh hiệu vinh danh (Gold #1, Silver #2, Bronze #3, Sapphire #4–5, Amethyst #6–10) • Điều kiện BXH: ĐTB từ 4.00 trở lên.'
              }
            />
          )}

          {/* Detail List (Rank #4+ or Search Results) */}
          <div className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200/90 bg-white/95 p-4 shadow-xs sm:p-6 dark:border-slate-800 dark:bg-slate-900/95">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                <Medal className="h-5 w-5 text-indigo-500" />
                {isSearching
                  ? `Kết quả tìm kiếm trên BXH (${
                      (tab === 'creators' ? displayedListCreatorEntries : displayedListEntries).length
                    })`
                  : tab === 'creators'
                    ? selectedCreatorCourse
                      ? `Top Người soạn đề: ${selectedCreatorCourse.name} (từ hạng #4)`
                      : 'Top Người soạn đề Toàn hệ thống (từ hạng #4)'
                    : tab === 'global'
                      ? 'Bảng xếp hạng chi tiết (từ hạng #4)'
                      : `Bảng xếp hạng: ${selectedCourse?.name || 'Học phần'} (từ hạng #4)`}
              </h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Award className="h-3.5 w-3.5" />{' '}
                  {tab === 'creators' ? 'Xếp theo Lượt người khác làm' : 'Xếp theo Tổng XP'}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 dark:text-slate-500">
                  <Clock className="h-3 w-3" /> Cập nhật biến động hạng mỗi ngày (00:00)
                </span>
              </div>
            </div>

            {(tab === 'creators' ? displayedListCreatorEntries : displayedListEntries).length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                {isSearching
                  ? 'Không tìm thấy thành viên phù hợp trên bảng xếp hạng hiện tại.'
                  : `Hiện có ${activeTotalCount} ${
                      tab === 'creators' ? 'tác giả' : 'thành viên'
                    } đang giữ Top đầu; các hạng từ #4 trở đi sẽ hiển thị tại đây.`}
              </div>
            ) : (
              <div className="space-y-2">
                {/* Column Header */}
                <div className="hidden grid-cols-12 items-center gap-3 px-4 py-1.5 text-[11px] font-bold tracking-wider text-slate-400 uppercase md:grid dark:text-slate-500">
                  <div className="col-span-1">#</div>
                  <div className="col-span-5">
                    {tab === 'creators' ? 'Người soạn đề' : 'Thành viên'}
                  </div>
                  <div className="col-span-2">
                    {tab === 'creators' ? 'Số đề' : 'Số đề'}
                  </div>
                  <div className="col-span-2">
                    {tab === 'creators' ? 'Người luyện' : 'Điểm'}
                  </div>
                  <div className="col-span-2 text-right">
                    {tab === 'creators' ? 'Tổng lượt làm' : 'Tổng XP'}
                  </div>
                </div>

                {(tab === 'creators'
                  ? displayedListCreatorEntries.map(({ entry, rank }) => ({
                      id: entry.authorId,
                      rank,
                      profile: entry.profile,
                      rankDelta: creatorRankDeltas[entry.authorId],
                      col1: `${entry.publicQuizzesCount} đề`,
                      col2: `${entry.uniqueLearnersCount} người`,
                      col3: `${entry.otherAttemptsCount.toLocaleString('vi-VN')} lượt`,
                    }))
                  : displayedListEntries.map(({ entry, rank }) => ({
                      id: entry.userId,
                      rank,
                      profile: entry.profile,
                      rankDelta: learnerRankDeltas[entry.userId],
                      col1: `${entry.quizzesCompleted} đề`,
                      col2: entry.avgScore.toFixed(2),
                      col3: `${entry.totalXp.toLocaleString('vi-VN')} XP`,
                    }))
                ).map((row) => {
                  const rank = row.rank;
                  const isMe = user?.id === row.id;
                  const name = sanitizeDisplayName(row.profile?.full_name, 'Thành viên');
                  const affiliation = formatProfileAffiliation(row.profile);
                  const reward = rewards.rewardsByUser[row.id];
                  const online = isUserOnline(
                    row.id,
                    row.profile?.show_active_status,
                    row.profile?.last_seen_at,
                  );
                  const presence = formatPresenceLabel(
                    online,
                    row.profile?.last_seen_at,
                    canSeePresence && row.profile?.show_active_status !== false,
                  );

                  return (
                    <div
                      key={row.id}
                      className={`flex items-center justify-between gap-2.5 rounded-2xl border px-3 py-2.5 transition md:grid md:grid-cols-12 md:gap-3 md:px-4 md:py-3 ${
                        isMe
                          ? 'border-indigo-300 bg-indigo-50/75 dark:border-indigo-700/60 dark:bg-indigo-950/35'
                          : 'border-slate-200/80 bg-slate-50/60 hover:border-slate-300 hover:bg-white dark:border-slate-800/90 dark:bg-slate-950/45 dark:hover:border-slate-700 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex w-10 shrink-0 flex-col items-center justify-center gap-0.5 md:col-span-1 md:w-auto md:flex-row md:justify-start md:gap-1.5">
                        <span className="inline-flex h-6 min-w-[26px] items-center justify-center rounded-lg bg-slate-200/70 px-1.5 text-xs font-extrabold text-slate-700 tabular-nums md:h-7 md:min-w-[28px] dark:bg-slate-800 dark:text-slate-300">
                          {rank}
                        </span>
                        <RankDeltaBadge delta={row.rankDelta} compact />
                      </div>

                      <div className="min-w-0 flex-1 md:col-span-5">
                        <Link
                          to={`/user/${row.id}`}
                          className="group flex items-center gap-2.5"
                        >
                          <UserAvatar
                            src={row.profile?.avatar_url}
                            name={name}
                            size="sm"
                            rankFrame={reward?.frame ?? null}
                            isOnline={online}
                            offlineBadge={presence?.shortBadge ?? null}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-xs font-bold text-slate-900 group-hover:text-indigo-600 group-hover:underline sm:text-sm dark:text-white dark:group-hover:text-indigo-400">
                                {name}
                              </span>
                              {reward?.titleBadge && (
                                <span className="rounded-full border border-amber-300/80 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300">
                                  {reward.titleBadge}
                                </span>
                              )}
                              <EquippedBadgePill
                                badgeId={row.profile?.equipped_badge_id}
                                compact
                              />
                              {isMe && (
                                <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                                  Bạn
                                </span>
                              )}
                            </div>
                            {affiliation && (
                              <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                                {affiliation}
                              </div>
                            )}
                          </div>
                        </Link>
                      </div>

                      <div className="hidden text-xs font-semibold text-slate-600 tabular-nums md:col-span-2 md:block dark:text-slate-300">
                        {row.col1}
                      </div>

                      <div className="hidden text-xs font-bold text-emerald-600 tabular-nums md:col-span-2 md:block dark:text-emerald-400">
                        {row.col2}
                      </div>

                      <div className="shrink-0 text-right tabular-nums md:col-span-2">
                        <div className="text-xs font-black text-indigo-600 sm:text-sm dark:text-teal-400">
                          {row.col3}
                        </div>
                        <div className="text-[10px] font-semibold text-slate-400 md:hidden">
                          {row.col1} • {row.col2}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {searchQuery.trim().length >= 2 &&
        (searchingRemoteProfiles || suggestedRemoteProfiles.length > 0) && (
          <section className="space-y-2.5 rounded-3xl border border-slate-200/90 bg-white/95 p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900/95">
            <div className="flex items-center justify-between gap-2">
              <h3 className="inline-flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white">
                <Users className="h-4 w-4 text-indigo-500" />
                Thành viên khác trên HNUE Quiz
              </h3>
              {searchingRemoteProfiles && (
                <span className="text-[11px] text-slate-400">Đang tìm...</span>
              )}
            </div>
            {suggestedRemoteProfiles.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {suggestedRemoteProfiles.map((member) => {
                  const sub = formatProfileAffiliation(member);
                  return (
                    <Link
                      key={member.id}
                      to={`/user/${member.id}`}
                      className="group flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 transition hover:-translate-y-0.5 hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40"
                    >
                      <UserAvatar
                        src={member.avatar_url}
                        name={member.full_name}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900 group-hover:text-indigo-600 dark:text-white dark:group-hover:text-indigo-400">
                          {member.full_name}
                        </p>
                        {sub && (
                          <p className="max-w-[200px] truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {sub}
                          </p>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        )}

      <DonateModal open={donateModalOpen} onClose={() => setDonateModalOpen(false)} />
    </div>
  );
};
