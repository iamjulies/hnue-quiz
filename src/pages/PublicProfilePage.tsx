import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  Atom,
  BarChart3,
  BookOpen,
  Calendar,
  Check,
  Clock,
  FlaskConical,
  GraduationCap,
  Handshake,
  Lock,
  MessageCircle,
  Share2,
  Sparkles,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
} from 'lucide-react';
import { fetchFromR2Cdn, queryPublicWithFallback, supabase } from '../lib/supabase';
import { aggregateRatingsByQuiz, type RatingSummary } from '../lib/ratings';
import { cfFollows, cfFriendStats, isCfPrimaryActive } from '../lib/cfDataApi';
import { useAuth } from '../lib/auth';
import { formatPresenceLabel, usePresence } from '../lib/presence';
import { invalidateCache } from '../lib/cache';
import { getCourseColor } from '../lib/courseColors';
import { formatProfileAffiliation, sanitizeDisplayName } from '../lib/profile';
import { matchesStudyTrackCourse, useStudyTrack } from '../lib/studyTrack';
import { parseQuizDescription } from '../lib/quizReferenceNote';
import { appendUpdatedVersionParam, buildOriginPathUrl } from '../lib/shareUrl';
import type { Profile, Quiz, StudyNote } from '../types/database';
import { FollowListModal } from '../components/FollowListModal';
import { UserAvatar } from '../components/UserAvatar';
import { openDirectChatWithUser } from '../components/FloatingFriendChat';
import { SocialLinksBar } from '../components/SocialLinksBar';
import { QuizCollectionsSection } from '../components/QuizCollectionsSection';
import { useLeaderboardRewards } from '../lib/leaderboardRewards';
import { EquippedBadgePill } from '../components/EquippedBadgePill';
import { CourseArtwork } from '../components/CourseArtwork';
import { MathChemRenderer } from '../components/MathChemRenderer';
import {
  StudyOverviewCards,
  StudyTrendAndCourses,
  type CourseStatItem,
  type StudyOverviewData,
  type StudyTrendPoint,
} from '../components/StudyStatsSection';

interface FriendStatsRpcResponse {
  allowed: boolean;
  overview?: {
    totalAttempts: number;
    examCount: number;
    studyCount: number;
    mistakesCount: number;
    avgScore: number;
    bestScore: number;
    totalCorrect: number;
    totalQuestions: number;
    accuracyPct: number;
    totalDurationSec: number;
  };
  recent10?: Array<{
    id: string;
    score: number;
    completed_at: string;
    title: string;
  }>;
  courseStats?: CourseStatItem[];
}

export const PublicProfilePage: React.FC = () => {
  const { userId } = useParams();
  const { user } = useAuth();
  const { studyTrack, isThpt, isEnglish, brand } = useStudyTrack();
  const courseTerm = isEnglish ? 'chứng chỉ' : isThpt ? 'môn học' : 'học phần';
  const courseTermTitle = isEnglish ? 'Chứng chỉ' : isThpt ? 'Môn học' : 'Học phần';
  const { canSeePresence, isUserOnline } = usePresence();
  const rewards = useLeaderboardRewards(Boolean(userId));
  const profileRankReward = userId ? rewards?.rewardsByUser[userId] ?? null : null;
  const location = useLocation();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [notes, setNotes] = useState<StudyNote[]>([]);
  const [profileScope, setProfileScope] = useState<'track' | 'all'>('track');
  const [followerCount, setFollowerCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [isFollowing, setIsFollowing] = useState(false);
  const [targetFollowsMe, setTargetFollowsMe] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [copiedProfileLink, setCopiedProfileLink] = useState(false);
  const [followModalTab, setFollowModalTab] = useState<'followers' | 'following' | null>(null);
  const [tab, setTab] = useState<'quizzes' | 'notes' | 'stats'>('quizzes');
  const [friendStats, setFriendStats] = useState<{
    overview: StudyOverviewData;
    recent10: StudyTrendPoint[];
    courseStats: CourseStatItem[];
  } | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) return;
    let active = true;

    async function load() {
      setLoading(true);
      setFriendStats(null);

      const [
        profRes,
        quizRes,
        cdnQuizzes,
        noteRes,
        cfFollowSummary,
        followersRes,
        followingRes,
        myFollowRes,
        targetFollowRes,
      ] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, full_name, student_class, faculty, school, bio, avatar_url, equipped_badge_id, last_seen_at, show_active_status, social_links, created_at')
          .eq('id', userId)
          .maybeSingle(),
        queryPublicWithFallback((client) =>
          client
            .from('quizzes')
            .select('id, course_id, title, description, author_id, visibility, share_code, time_limit_minutes, shuffle_questions, shuffle_options, source_type, difficulty, language, purpose, is_official, is_archived, is_author_featured, created_at, updated_at, course:courses(id, code, name, icon, color, is_official, school), questions(count), attempts(count)')
            .eq('author_id', userId)
            .eq('visibility', 'public')
            .order('created_at', { ascending: false }),
        ),
        fetchFromR2Cdn<Quiz[]>('catalog/quizzes.json').catch(() => null),
        queryPublicWithFallback((client) =>
          client
            .from('study_notes')
            .select('id, title, summary, course_id, language, is_official, author_id, created_at, updated_at, course:courses(id, code, name, icon, color, is_official, school), author:profiles(id, full_name, student_class, school, avatar_url)')
            .eq('author_id', userId)
            .order('created_at', { ascending: false }),
        ),
        isCfPrimaryActive() && user
          ? cfFollows.getCounts(userId).catch(() => null)
          : Promise.resolve(null),
        isCfPrimaryActive() && user
          ? Promise.resolve({ count: 0 })
          : supabase
              .from('user_follows')
              .select('follower_id', { count: 'exact', head: true })
              .eq('following_id', userId),
        isCfPrimaryActive() && user
          ? Promise.resolve({ count: 0 })
          : supabase
              .from('user_follows')
              .select('following_id', { count: 'exact', head: true })
              .eq('follower_id', userId),
        isCfPrimaryActive() && user
          ? Promise.resolve({ data: null })
          : user && user.id !== userId
            ? supabase
                .from('user_follows')
                .select('follower_id')
                .eq('follower_id', user.id)
                .eq('following_id', userId)
                .maybeSingle()
            : Promise.resolve({ data: null }),
        isCfPrimaryActive() && user
          ? Promise.resolve({ data: null })
          : user && user.id !== userId
            ? supabase
                .from('user_follows')
                .select('follower_id')
                .eq('follower_id', userId)
                .eq('following_id', user.id)
                .maybeSingle()
            : Promise.resolve({ data: null }),
      ]);

      if (!active) return;
      setProfile((profRes.data as Profile) || null);
      if (quizRes.data) {
        const rawAuthorQuizzes = quizRes.data as unknown as Array<
          Quiz & { questions?: Array<{ count: number }>; attempts?: Array<{ count: number }> }
        >;
        const cdnById = new Map<string, Quiz>();
        if (Array.isArray(cdnQuizzes)) {
          for (const cq of cdnQuizzes) {
            if (cq?.id) cdnById.set(cq.id, cq);
          }
        }
        const missingRatingIds = rawAuthorQuizzes
          .filter((q) => !cdnById.has(q.id))
          .map((q) => q.id);

        let fallbackRatingMap = new Map<string, RatingSummary>();
        if (missingRatingIds.length > 0) {
          const { data: ratingRows } = await queryPublicWithFallback((client) =>
            client
              .from('quiz_ratings')
              .select('quiz_id, rating')
              .in('quiz_id', missingRatingIds),
          );
          if (!active) return;
          if (Array.isArray(ratingRows)) {
            fallbackRatingMap = aggregateRatingsByQuiz(
              ratingRows as Array<{ quiz_id: string; rating: number }>,
            );
          }
        }

        const mappedQuizzes = rawAuthorQuizzes.map((q) => {
          const cdnMeta = cdnById.get(q.id);
          const fallbackRating = fallbackRatingMap.get(q.id);
          const cdnRatingCount = Number(cdnMeta?.rating_count ?? 0);
          const fbRatingCount = Number(fallbackRating?.count ?? 0);
          const bestRatingCount = Math.max(cdnRatingCount, fbRatingCount, Number(q.rating_count ?? 0));
          const bestRatingAvg =
            fbRatingCount > cdnRatingCount
              ? Number(fallbackRating?.avg ?? 0)
              : Number(cdnMeta?.rating_avg ?? fallbackRating?.avg ?? q.rating_avg ?? 0);

          return {
            ...q,
            question_count: Math.max(
              Number(q.questions?.[0]?.count ?? 0),
              Number(cdnMeta?.question_count ?? 0),
            ),
            attempt_count: Math.max(
              Number(q.attempt_count ?? q.attempts?.[0]?.count ?? 0),
              Number(cdnMeta?.attempt_count ?? 0),
            ),
            rating_count: bestRatingCount,
            rating_avg: bestRatingCount > 0 ? bestRatingAvg : 0,
          };
        });
        mappedQuizzes.sort((a, b) => {
          const aFeatured = a.is_author_featured && !a.is_archived ? 1 : 0;
          const bFeatured = b.is_author_featured && !b.is_archived ? 1 : 0;
          if (bFeatured !== aFeatured) return bFeatured - aFeatured;
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        });
        setQuizzes(mappedQuizzes);
      }
      if (noteRes.data) {
        setNotes(
          (noteRes.data as unknown as Array<Omit<StudyNote, 'content'>>).map((n) => ({
            ...n,
            content: '',
          })),
        );
      }
      setFollowerCount(cfFollowSummary ? cfFollowSummary.followersCount : (followersRes.count || 0));
      setFollowingCount(cfFollowSummary ? cfFollowSummary.followingCount : (followingRes.count || 0));
      setIsFollowing(cfFollowSummary ? cfFollowSummary.isFollowing : Boolean(myFollowRes.data));
      setTargetFollowsMe(
        cfFollowSummary ? cfFollowSummary.targetFollowsMe : Boolean(targetFollowRes.data),
      );
      setLoading(false);
    }

    load();
    return () => {
      active = false;
    };
  }, [userId, user?.id]);

  const isMutualFriend = Boolean(user && userId && user.id !== userId && isFollowing && targetFollowsMe);

  useEffect(() => {
    setTab('quizzes');
  }, [userId]);

  useEffect(() => {
    if (!isMutualFriend || !userId) {
      setFriendStats(null);
      return;
    }

    let active = true;

    async function loadStats() {
      setStatsLoading(true);
      try {
        const payload: FriendStatsRpcResponse | null = isCfPrimaryActive()
          ? ((await cfFriendStats
              .get(userId!, profileScope === 'track' ? studyTrack : undefined)
              .catch(() => null)) as FriendStatsRpcResponse | null)
          : await (async () => {
              const { data, error } = await supabase.rpc('get_friend_study_stats', {
                target_user_id: userId,
              });
              return error ? null : (data as FriendStatsRpcResponse | null);
            })();
        if (!active) return;
        if (!payload?.allowed || !payload.overview) {
          setFriendStats(null);
          return;
        }
        const ov = payload.overview;
        const total = ov.totalAttempts || 0;
        setFriendStats({
          overview: {
            totalAttempts: total,
            examCount: ov.examCount || 0,
            studyCount: ov.studyCount || 0,
            mistakesCount: ov.mistakesCount || 0,
            avgScore: total > 0 ? Number(ov.avgScore).toFixed(2) : '—',
            bestScore: total > 0 ? Number(ov.bestScore).toFixed(2) : '—',
            totalCorrect: ov.totalCorrect || 0,
            totalQuestions: ov.totalQuestions || 0,
            accuracyPct: ov.accuracyPct || 0,
            totalDurationSec: ov.totalDurationSec || 0,
          },
          recent10: (payload.recent10 ?? []).map((item) => ({
            id: item.id,
            score: Number(item.score),
            completedAt: item.completed_at,
            title: item.title || 'Bộ đề',
          })),
          courseStats: payload.courseStats ?? [],
        });
      } finally {
        if (active) setStatsLoading(false);
      }
    }

    void loadStats();

    return () => {
      active = false;
    };
  }, [isMutualFriend, userId, profileScope, studyTrack]);

  const scopedQuizzes = useMemo(
    () =>
      profileScope === 'all'
        ? quizzes
        : quizzes.filter((q) => matchesStudyTrackCourse(q.course, studyTrack)),
    [quizzes, profileScope, studyTrack],
  );

  const scopedNotes = useMemo(
    () =>
      profileScope === 'all'
        ? notes
        : notes.filter((n) => matchesStudyTrackCourse(n.course, studyTrack)),
    [notes, profileScope, studyTrack],
  );

  const handleToggleFollow = async () => {
    if (!user || !userId || user.id === userId || followBusy) return;
    setFollowBusy(true);

    if (isCfPrimaryActive()) {
      try {
        if (isFollowing) {
          await cfFollows.unfollow(userId);
          setIsFollowing(false);
          setFollowerCount((c) => Math.max(0, c - 1));
        } else {
          await cfFollows.follow(userId);
          setIsFollowing(true);
          setFollowerCount((c) => c + 1);
        }
        invalidateCache('quizzes:courses:');
        invalidateCache('dashboard:');
      } finally {
        setFollowBusy(false);
      }
      return;
    }

    if (isFollowing) {
      const { error } = await supabase
        .from('user_follows')
        .delete()
        .eq('follower_id', user.id)
        .eq('following_id', userId);
      if (!error) {
        setIsFollowing(false);
        setFollowerCount((c) => Math.max(0, c - 1));
        invalidateCache('quizzes:courses:');
        invalidateCache('dashboard:');
      }
    } else {
      const { error } = await supabase.from('user_follows').insert({
        follower_id: user.id,
        following_id: userId,
      });
      if (!error) {
        setIsFollowing(true);
        setFollowerCount((c) => c + 1);
        invalidateCache('quizzes:courses:');
        invalidateCache('dashboard:');
      }
    }

    setFollowBusy(false);
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10">
        <div className="h-56 animate-pulse rounded-3xl bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
          <Users className="mx-auto mb-3 h-10 w-10 text-slate-400" />
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            Không tìm thấy hồ sơ người dùng
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Người dùng này chưa tồn tại hoặc liên kết không hợp lệ.
          </p>
          <Link
            to="/courses"
            className="mt-4 inline-block rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
          >
            Quay lại kho đề
          </Link>
        </div>
      </div>
    );
  }

  const isSelf = user?.id === profile.id;
  const displayName = sanitizeDisplayName(profile.full_name, 'Thành viên HNUE');
  const affiliation = formatProfileAffiliation(profile);
  const joinedDate = new Date(profile.created_at).toLocaleDateString('vi-VN');

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      {/* Public Profile Header */}
      <div className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs sm:p-8 dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
          <div className="flex items-start gap-4">
            {(() => {
              const online = isUserOnline(profile.id, profile.show_active_status, profile.last_seen_at);
              const presence = formatPresenceLabel(
                online,
                profile.last_seen_at,
                canSeePresence && profile.show_active_status !== false,
              );
              return (
                <UserAvatar
                  src={profile.avatar_url}
                  name={displayName}
                  size="lg"
                  rankFrame={profileRankReward?.frame ?? null}
                  isOnline={online}
                  offlineBadge={presence?.shortBadge ?? null}
                  className="shadow-lg shadow-indigo-500/20"
                />
              );
            })()}
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-extrabold text-slate-900 sm:text-2xl dark:text-white">
                  {displayName}
                </h1>
                {(() => {
                  const online = isUserOnline(profile.id, profile.show_active_status, profile.last_seen_at);
                  const presence = formatPresenceLabel(
                    online,
                    profile.last_seen_at,
                    canSeePresence && profile.show_active_status !== false,
                  );
                  if (!presence) return null;
                  return (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        presence.isOnline
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {presence.isOnline && (
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      )}
                      {presence.text}
                    </span>
                  );
                })()}
                <EquippedBadgePill badgeId={profile.equipped_badge_id} />
                {profileRankReward?.titleBadge && (
                  <span className="inline-flex items-center rounded-full border border-amber-300/80 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-300">
                    {profileRankReward.titleBadge}
                  </span>
                )}
                {isMutualFriend && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
                    <Handshake className="h-3.5 w-3.5" /> Bạn bè
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                {affiliation && (
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                    <GraduationCap className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    {affiliation}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  Tham gia từ {joinedDate}
                </span>
              </div>

              {profile.bio && (
                <p className="max-w-2xl pt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {profile.bio}
                </p>
              )}

              <SocialLinksBar links={profile.social_links} className="pt-1" />

              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => setFollowModalTab('followers')}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 transition hover:bg-indigo-50 hover:text-indigo-700 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300"
                >
                  <strong className="text-slate-900 dark:text-white">{followerCount}</strong>{' '}
                  <span className="text-slate-500 dark:text-slate-400">Người theo dõi</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFollowModalTab('following')}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 transition hover:bg-indigo-50 hover:text-indigo-700 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300"
                >
                  <strong className="text-slate-900 dark:text-white">{followingCount}</strong>{' '}
                  <span className="text-slate-500 dark:text-slate-400">Đang theo dõi</span>
                </button>
                <span className="px-1">
                  <strong className="text-slate-900 dark:text-white">{quizzes.length}</strong>{' '}
                  <span className="text-slate-500 dark:text-slate-400">Bộ đề công khai</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                const shareUrl = appendUpdatedVersionParam(
                  buildOriginPathUrl(`user/${profile.id}`),
                  profile,
                );
                try {
                  await navigator.clipboard.writeText(shareUrl);
                  setCopiedProfileLink(true);
                  window.setTimeout(() => setCopiedProfileLink(false), 2500);
                } catch {
                  // ignore clipboard errors
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {copiedProfileLink ? (
                <>
                  <Check className="h-4 w-4 text-emerald-500" /> Đã sao chép liên kết hồ sơ!
                </>
              ) : (
                <>
                  <Share2 className="h-4 w-4" /> Chia sẻ hồ sơ
                </>
              )}
            </button>
            {isSelf ? (
              <Link
                to="/user/profile"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <UserCog className="h-4 w-4" /> Chỉnh sửa hồ sơ của tôi
              </Link>
            ) : user ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={followBusy}
                  onClick={handleToggleFollow}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-bold transition disabled:opacity-60 ${
                    isFollowing
                      ? 'border border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'bg-indigo-600 text-white shadow-sm hover:bg-indigo-700'
                  }`}
                >
                  {isFollowing ? (
                    <>
                      <UserCheck className="h-4 w-4" /> Đang theo dõi
                    </>
                  ) : (
                    <>
                      <UserPlus className="h-4 w-4" /> Theo dõi
                    </>
                  )}
                </button>
                {isFollowing && (
                  <button
                    type="button"
                    onClick={() =>
                      openDirectChatWithUser({
                        id: profile.id,
                        full_name: profile.full_name,
                        avatar_url: profile.avatar_url,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-950/80"
                  >
                    <MessageCircle className="h-4 w-4" /> Nhắn tin
                  </button>
                )}
              </div>
            ) : (
              <Link
                to="/login"
                state={{ from: location.pathname }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
              >
                <UserPlus className="h-4 w-4" /> Đăng nhập để theo dõi
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Hybrid Data Scope Bar + Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('quizzes')}
            className={`hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
              tab === 'quizzes'
                ? 'hnue-tab-active bg-indigo-600 text-white'
                : 'hnue-glass-surface border border-white/75 bg-white/80 text-slate-600 hover:bg-white dark:border-white/12 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" /> Bộ đề công khai ({scopedQuizzes.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('notes')}
            className={`hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
              tab === 'notes'
                ? 'hnue-tab-active bg-indigo-600 text-white'
                : 'hnue-glass-surface border border-white/75 bg-white/80 text-slate-600 hover:bg-white dark:border-white/12 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" /> Tóm tắt lý thuyết ({scopedNotes.length})
          </button>
          {!isSelf && (
            <button
              type="button"
              onClick={() => setTab('stats')}
              className={`hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
                tab === 'stats'
                  ? 'hnue-tab-active bg-indigo-600 text-white'
                  : 'hnue-glass-surface border border-white/75 bg-white/80 text-slate-600 hover:bg-white dark:border-white/12 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {isMutualFriend ? (
                <BarChart3 className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5 opacity-75" />
              )}
              Thống kê học tập
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Phạm vi dữ liệu học tập"
          className="hnue-glass-surface inline-flex rounded-xl border border-slate-200/85 bg-white/90 p-1 text-[11px] font-bold dark:border-slate-700/80 dark:bg-slate-900/90"
        >
          <button
            type="button"
            onClick={() => setProfileScope('track')}
            className={`hnue-spring-btn rounded-lg px-2.5 py-1 transition ${
              profileScope === 'track'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            Chỉ {brand.name}
          </button>
          <button
            type="button"
            onClick={() => setProfileScope('all')}
            className={`hnue-spring-btn rounded-lg px-2.5 py-1 transition ${
              profileScope === 'all'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            Tất cả
          </button>
        </div>
      </div>

      {!isSelf && !isMutualFriend && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/80 px-4 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
          <span className="inline-flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            Follow qua lại để thành bạn bè và xem thống kê học tập của nhau
          </span>
          {user && isFollowing && !targetFollowsMe && (
            <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
              Đang chờ {displayName} follow lại
            </span>
          )}
        </div>
      )}

      {tab === 'stats' && !isSelf ? (
        !isMutualFriend ? (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
            <Lock className="mx-auto mb-3 h-9 w-9 text-slate-400" />
            <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
              Thống kê học tập đang khóa
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Follow qua lại để thành bạn bè và xem thống kê học tập của nhau.
            </p>
            {user && !isFollowing && (
              <button
                type="button"
                disabled={followBusy}
                onClick={handleToggleFollow}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                <UserPlus className="h-3.5 w-3.5" /> Theo dõi {displayName}
              </button>
            )}
          </div>
        ) : statsLoading ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-24 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800"
                />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-3xl bg-slate-200 dark:bg-slate-800" />
          </div>
        ) : friendStats ? (
          <div className="space-y-6">
            <div className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900/95">
              <StudyOverviewCards stats={friendStats.overview} />
            </div>
            <StudyTrendAndCourses
              recent10={friendStats.recent10}
              courseStats={friendStats.courseStats}
              courseTerm={courseTerm}
              emptyChartText={`${displayName} chưa có lượt làm bài nào.`}
              emptyCoursesText={`${displayName} chưa có ${courseTerm} nào được thống kê.`}
              gradientId="friendScoreAreaGrad"
            />
          </div>
        ) : (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            Không thể tải thống kê học tập lúc này.
          </div>
        )
      ) : tab === 'quizzes' ? (
        <div className="space-y-6">
          <QuizCollectionsSection
            profileAuthorId={profile.id}
            quizzesById={Object.fromEntries(quizzes.map((q) => [q.id, q]))}
            allowManage={false}
            compact
            title="Tuyển tập bộ đề công khai"
          />
          {scopedQuizzes.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              {displayName} chưa chia sẻ bộ đề công khai nào{profileScope === 'track' ? ` trong ${brand.name}` : ''}.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {scopedQuizzes.map((quiz, qIdx) => {
                const isFeatured = Boolean(quiz.is_author_featured && !quiz.is_archived);
                return (
                <div
                  key={quiz.id}
                  style={{ '--stagger-i': qIdx } as React.CSSProperties}
                  className={`hnue-glass-card hnue-spotlight-card hnue-stagger-in flex min-w-0 flex-col justify-between rounded-2xl border bg-white/95 p-5 dark:bg-slate-900/95 ${
                    isFeatured
                      ? 'border-orange-300/90 ring-1 ring-orange-200/70 dark:border-orange-700/70 dark:ring-orange-900/40 love:border-pink-400 love:ring-pink-200/70'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div>
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`rounded-lg px-2.5 py-0.5 text-[11px] font-semibold ${
                          getCourseColor(quiz.course?.code, quiz.course?.category).badge
                        }`}
                      >
                        {quiz.course?.name || `${courseTermTitle} chung`}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isFeatured && (
                        <span className="inline-flex items-center gap-0.5 rounded-lg border border-orange-300/80 bg-gradient-to-r from-amber-50 to-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-700 dark:border-orange-700/70 dark:from-amber-950/60 dark:to-orange-950/60 dark:text-orange-300 love:border-pink-300 love:from-pink-50 love:to-amber-50 love:text-pink-700">
                          🔥 Tâm đắc
                        </span>
                      )}
                      <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        {quiz.share_code}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <CourseArtwork
                      code={quiz.course?.code}
                      category={quiz.course?.category}
                      name={quiz.course?.name}
                      size="sm"
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base font-bold leading-snug text-slate-900 dark:text-white">
                        {quiz.title}
                      </h3>
                      {(() => {
                        const cleanDesc = parseQuizDescription(quiz.description).cleanDescription;
                        return cleanDesc ? (
                          <div className="mt-1.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                            <MathChemRenderer content={cleanDesc} />
                          </div>
                        ) : null;
                      })()}
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                  <div className="flex items-center gap-3 text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Atom className="h-3.5 w-3.5 text-indigo-500" />
                      {quiz.question_count ?? 0} câu
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-emerald-500" />
                      {quiz.time_limit_minutes}p
                    </span>
                  </div>
                  <Link
                    to={`/quiz/${quiz.id}`}
                    className="hnue-cta-gloss hnue-spring-btn inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700"
                  >
                    <FlaskConical className="h-3.5 w-3.5" /> Vào thi
                  </Link>
                </div>
              </div>
              );
            })}
            </div>
          )}
        </div>
      ) : notes.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          {displayName} chưa đóng góp bài tóm tắt lý thuyết nào.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {notes.map((note, noteIdx) => (
            <div
              key={note.id}
              style={{ '--stagger-i': noteIdx } as React.CSSProperties}
              className="hnue-glass-card hnue-spotlight-card hnue-stagger-in flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200 bg-white/95 p-5 dark:border-slate-800 dark:bg-slate-900/95"
            >
              <div>
                <span
                  className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold ${
                    getCourseColor(note.course?.code, note.course?.category).badge
                  }`}
                >
                  {note.course?.code} • {note.course?.name}
                </span>
                <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                  {note.title}
                </h3>
                {note.summary && (
                  <div className="mt-1.5 line-clamp-3 text-xs text-slate-600 dark:text-slate-300">
                    <MathChemRenderer content={note.summary} />
                  </div>
                )}
              </div>
              <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
                  <UserAvatar
                    src={note.author?.avatar_url ?? profile.avatar_url}
                    name={note.author?.full_name || displayName}
                    size="xs"
                  />
                  <span className="truncate font-semibold text-slate-600 dark:text-slate-300">
                    {note.author?.full_name || displayName}
                  </span>
                </div>
                <Link
                  to={`/notes?note=${note.id}`}
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  <BookOpen className="h-3.5 w-3.5" /> Đọc chi tiết
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}

      <FollowListModal
        userId={profile.id}
        initialTab={followModalTab ?? 'followers'}
        open={followModalTab !== null}
        onClose={() => setFollowModalTab(null)}
        titleName={displayName}
        onCountsSync={({ followersCount: f1, followingCount: f2 }) => {
          setFollowerCount(f1);
          setFollowingCount(f2);
        }}
        onTargetFollowChange={(targetId, isNowFollowing) => {
          if (targetId === profile.id) {
            setIsFollowing(isNowFollowing);
          }
          invalidateCache('dashboard:');
        }}
      />
    </div>
  );
};
