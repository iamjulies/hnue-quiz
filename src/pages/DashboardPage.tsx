import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Atom,
  BarChart3,
  Bookmark,
  BookOpen,
  Calendar,
  Clock,
  CloudUpload,
  ExternalLink,
  Flame,
  FlaskConical,
  GraduationCap,
  History,
  LayoutDashboard,
  Loader2,
  LogIn,
  Mail,
  MessageSquareHeart,
  PlayCircle,
  Plus,
  RotateCcw,
  Sparkles,
  Star,
  Target,
  Trash2,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { markR2CatalogJustUpdated, supabase, syncRecordToD1 } from '../lib/supabase';
import { cfAttempts, cfContent, cfFollows, cfMedia, cfProfile, cfReports, isCfPrimaryActive } from '../lib/cfDataApi';
import { saveCachedUserStreak } from '../lib/streakStorage';
import { useAuth } from '../lib/auth';
import { parseQuizDescription } from '../lib/quizReferenceNote';
import { isAdminEmail } from '../lib/admin';
import {
  getBrandConfig,
  matchesStudyTrackCourse,
  resolveEffectiveStudyTrack,
  useStudyTrack,
} from '../lib/studyTrack';
import { getCached, invalidateCache, loadSWR } from '../lib/cache';
import { applyQuizHypeState, canQuizBeHyped, toggleQuizAuthorHype } from '../lib/quizHype';
import { AppReviewsModal } from '../components/AppReviewsModal';
import { LiquidSegmentedTabs } from '../components/LiquidSegmentedTabs';
import {
  BOOKMARKS_CHANGED_EVENT,
  fetchBookmarkedQuizzes,
  toggleQuizBookmark,
} from '../lib/bookmarks';
import {
  QUESTION_BOOKMARKS_CHANGED_EVENT,
  fetchBookmarkedQuestionItems,
  toggleQuestionBookmark,
  type BookmarkedQuestionItem,
} from '../lib/questionBookmarks';
import { getCourseColor } from '../lib/courseColors';
import { formatShortSchoolName } from '../lib/courses';
import {
  aggregateUserQuizProgress,
  fetchUserQuizProgress,
  getUserQuizProgressCacheKey,
  type UserQuizProgress,
} from '../lib/userQuizProgress';
import { QuizAttemptedBadge } from '../components/QuizAttemptedBadge';
import {
  clearGuestAttempts,
  deleteGuestAttempt,
  GUEST_SYNCED_EVENT,
  getGuestAttempts,
  getGuestWrongQuestionIds,
  guestRecordsToAttempts,
  loadGuestWrongItems,
  markGuestQuestionMastered,
} from '../lib/guestStorage';
import {
  clearUserWrongBank,
  fetchUserWrongBankItems,
  markWrongBankMastered,
  type WrongQuestionItem,
} from '../lib/wrongBank';
import { formatProfileAffiliation } from '../lib/profile';
import { isEnglishQuizContext } from '../lib/ai';
import { buildDropdownPrintBank, printWithKatexReady, sanitizeFileTitle } from '../lib/print';
import {
  formatShortAnswerKey,
  formatTrueFalseKeySummary,
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedShortAnswers,
  getTrueFalseSubLabel,
  isDropdownMatchQuestion,
  isMultiSelectQuestion,
  isShortAnswerQuestion,
  isTrueFalseQuestion,
} from '../lib/scoring';
import {
  clearAllQuizDraft,
  fetchUserQuizDraftSummaries,
  type QuizDraftSummary,
} from '../lib/quizDrafts';
import { moderateQuizForPublish } from '../lib/quizModeration';
import type { Attempt, DraftQuestion, Quiz, Visibility } from '../types/database';
import { MathChemRenderer } from '../components/MathChemRenderer';
import { CourseArtwork } from '../components/CourseArtwork';
import { QuizDifficultyBadge } from '../components/QuizDifficultyBadge';
import { QuizArchivedBadge } from '../components/QuizArchivedBadge';
import { AttemptReviewModal } from '../components/AttemptReviewModal';
import { EquippedBadgePill } from '../components/EquippedBadgePill';
import { FollowListModal } from '../components/FollowListModal';
import { SettingsModal } from '../components/SettingsModal';
import { StudyOverviewCards, StudyTrendAndCourses } from '../components/StudyStatsSection';
import { UserAvatar } from '../components/UserAvatar';
import { SocialLinksBar } from '../components/SocialLinksBar';
import { useLeaderboardRewards } from '../lib/leaderboardRewards';
import { DashboardHistoryTab } from '../components/dashboard/DashboardHistoryTab';
import { DashboardMistakesTab } from '../components/dashboard/DashboardMistakesTab';
import { DashboardMyQuizzesTab } from '../components/dashboard/DashboardMyQuizzesTab';
import { ActivityHeatmap } from '../components/dashboard/ActivityHeatmap';
import { BadgesSection } from '../components/dashboard/BadgesSection';
import { QuizWrappedModal } from '../components/dashboard/QuizWrappedModal';
import { SavedQuestionsPanel } from '../components/dashboard/SavedQuestionsPanel';
import {
  computeStreaksAndHeatmap,
  computeUserBadges,
  getWrappedAvailability,
} from '../components/dashboard/streakAndBadges';

function shouldCenterPrintOption(opt: string): boolean {
  return /\\begin\{(?:pmatrix|bmatrix|vmatrix|matrix|Bmatrix|Vmatrix)\}|\\(?:d|c)?frac\{/.test(opt);
}

function getWrongPassageRange(
  items: WrongQuestionItem[],
  index: number,
  trimmedPassage: string,
): { startNum: number; endNum: number } {
  let startIdx = index;
  while (startIdx > 0 && (items[startIdx - 1].question.passage?.trim() || '') === trimmedPassage) {
    startIdx--;
  }
  let endIdx = index;
  while (
    endIdx + 1 < items.length &&
    (items[endIdx + 1].question.passage?.trim() || '') === trimmedPassage
  ) {
    endIdx++;
  }
  return { startNum: startIdx + 1, endNum: endIdx + 1 };
}

const DASHBOARD_CACHE_TTL_MS = 4 * 60 * 1000;
const DASHBOARD_ATTEMPTS_PAGE_SIZE = 30;
const DASHBOARD_ATTEMPT_SELECT_COLS =
  'id, quiz_id, user_id, mode, score, correct_count, total_questions, duration_seconds, tab_switch_count, omr_image_path, completed_at, quiz:quizzes(id, title, share_code, time_limit_minutes, course:courses(id, code, name, category))';
const DASHBOARD_MY_QUIZ_SELECT_COLS =
  'id, course_id, title, description, author_id, visibility, share_code, time_limit_minutes, shuffle_questions, shuffle_options, source_type, difficulty, language, purpose, is_official, is_archived, is_author_featured, created_at, updated_at, course:courses(id, code, name, category, school), author:profiles!quizzes_author_id_fkey(id, full_name, student_class, avatar_url), questions(count), attempts(count)';

interface DashboardCachePayload {
  attempts: Attempt[];
  hasMoreAttempts?: boolean;
  myQuizzes: Quiz[];
  wrongItems: WrongQuestionItem[];
  bookmarkedQuizzes: Quiz[];
  followersCount: number;
  followingCount: number;
}

type DashboardTab = 'stats' | 'drafts' | 'history' | 'mistakes' | 'saved' | 'my-quizzes';

const DASHBOARD_TAB_FROM_PARAM: Record<string, DashboardTab> = {
  stats: 'stats',
  drafts: 'drafts',
  saved: 'saved',
  'my-quizzes': 'my-quizzes',
  history: 'history',
  'wrong-bank': 'mistakes',
  mistakes: 'mistakes',
};

const DASHBOARD_TAB_TO_PARAM: Record<DashboardTab, string> = {
  stats: 'stats',
  drafts: 'drafts',
  saved: 'saved',
  'my-quizzes': 'my-quizzes',
  history: 'history',
  mistakes: 'wrong-bank',
};

export const DashboardPage: React.FC = () => {
  const { user, profile, refreshProfile } = useAuth();
  const { studyTrack, isThpt, isEnglish, brand } = useStudyTrack(profile?.school);
  const courseTerm = isEnglish ? 'chứng chỉ' : isThpt ? 'môn học' : 'học phần';
  const courseTermTitle = isEnglish ? 'Chứng chỉ' : isThpt ? 'Môn học' : 'Học phần';
  const [profileScope, setProfileScope] = useState<'track' | 'all'>('track');
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const rewards = useLeaderboardRewards(Boolean(user));
  const myRankReward = user ? rewards?.rewardsByUser[user.id] ?? null : null;
  const dashboardCacheKey = user ? `dashboard:${user.id}` : null;
  const initialDashboardCache = dashboardCacheKey
    ? getCached<DashboardCachePayload>(dashboardCacheKey, DASHBOARD_CACHE_TTL_MS, {
        persist: true,
      })
    : null;

  const tab: DashboardTab =
    DASHBOARD_TAB_FROM_PARAM[searchParams.get('tab') || ''] ?? 'stats';
  const setTab = (nextOrUpdater: React.SetStateAction<DashboardTab>) => {
    const nextTab = typeof nextOrUpdater === 'function' ? nextOrUpdater(tab) : nextOrUpdater;
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      const paramVal = DASHBOARD_TAB_TO_PARAM[nextTab];
      if (paramVal === 'stats') {
        next.delete('tab');
      } else {
        next.set('tab', paramVal);
      }
      return next;
    });
  };
  const [savedSubTab, setSavedSubTab] = useState<'quizzes' | 'questions'>('quizzes');
  const [bookmarkedQuestions, setBookmarkedQuestions] = useState<BookmarkedQuestionItem[]>([]);
  const [drafts, setDrafts] = useState<QuizDraftSummary[]>([]);
  const [wrappedOpen, setWrappedOpen] = useState(false);
  const [equippingBadgeId, setEquippingBadgeId] = useState<string | null>(null);
  const [weeklyGoal, setWeeklyGoal] = useState<number>(() => {
    const profileGoal = Number(profile?.weekly_goal);
    if (Number.isFinite(profileGoal) && profileGoal >= 1 && profileGoal <= 30) {
      return profileGoal;
    }
    try {
      const saved = Number(localStorage.getItem('hnue_weekly_goal'));
      return Number.isFinite(saved) && saved >= 1 && saved <= 30 ? saved : 5;
    } catch {
      return 5;
    }
  });

  useEffect(() => {
    const profileGoal = Number(profile?.weekly_goal);
    if (Number.isFinite(profileGoal) && profileGoal >= 1 && profileGoal <= 30) {
      setWeeklyGoal(profileGoal);
      try {
        localStorage.setItem('hnue_weekly_goal', String(profileGoal));
      } catch {
        // ignore
      }
    }
  }, [profile?.weekly_goal]);
  const [attempts, setAttempts] = useState<Attempt[]>(
    () => initialDashboardCache?.data.attempts ?? [],
  );
  const [hasMoreAttempts, setHasMoreAttempts] = useState<boolean>(
    () => Boolean(initialDashboardCache?.data.hasMoreAttempts),
  );
  const [loadingMoreAttempts, setLoadingMoreAttempts] = useState(false);
  const [wrongItems, setWrongItems] = useState<WrongQuestionItem[]>(
    () => initialDashboardCache?.data.wrongItems ?? [],
  );
  const [myQuizzes, setMyQuizzes] = useState<Quiz[]>(
    () => initialDashboardCache?.data.myQuizzes ?? [],
  );
  const [bookmarkedQuizzes, setBookmarkedQuizzes] = useState<Quiz[]>(
    () => initialDashboardCache?.data.bookmarkedQuizzes ?? [],
  );
  const [swrProgressByQuiz, setSwrProgressByQuiz] = useState<Record<string, UserQuizProgress>>(() => {
    const cached = getCached<Record<string, UserQuizProgress>>(
      getUserQuizProgressCacheKey(user?.id),
      5 * 60 * 1000,
      { persist: true },
    );
    return cached?.data ?? {};
  });

  useEffect(() => {
    let active = true;
    void loadSWR<Record<string, UserQuizProgress>>(
      getUserQuizProgressCacheKey(user?.id),
      () => fetchUserQuizProgress(user?.id),
      (map) => {
        if (active) setSwrProgressByQuiz(map);
      },
      { isActive: () => active },
    );
    return () => {
      active = false;
    };
  }, [user?.id]);

  const progressByQuiz = useMemo(() => {
    const fromAttempts = aggregateUserQuizProgress(attempts);
    return { ...fromAttempts, ...swrProgressByQuiz };
  }, [attempts, swrProgressByQuiz]);
  const [followersCount, setFollowersCount] = useState<number>(
    () => initialDashboardCache?.data.followersCount ?? 0,
  );
  const [followingCount, setFollowingCount] = useState<number>(
    () => initialDashboardCache?.data.followingCount ?? 0,
  );
  const [followModalTab, setFollowModalTab] = useState<'followers' | 'following' | null>(null);
  const [appReviewsOpen, setAppReviewsOpen] = useState(false);
  const [loading, setLoading] = useState<boolean>(() =>
    user ? !initialDashboardCache : true,
  );
  const [revealedIds, setRevealedIds] = useState<Record<string, number>>({});
  const [revealedTfIds, setRevealedTfIds] = useState<Record<string, boolean>>({});
  const [revealedShortIds, setRevealedShortIds] = useState<Record<string, boolean>>({});
  const [wrongCourseFilter, setWrongCourseFilter] = useState<string>('all');
  const [wrongPracticeLimit, setWrongPracticeLimit] = useState<'20' | '30' | 'all'>('30');
  const [practicingWrongItems, setPracticingWrongItems] = useState<WrongQuestionItem[] | null>(null);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [showWrongPrintMenu, setShowWrongPrintMenu] = useState(false);
  const [wrongPrintIncludeAnswers, setWrongPrintIncludeAnswers] = useState(false);
  const [preparingWrongPrint, setPreparingWrongPrint] = useState(false);
  const [omrPreviewAttempt, setOmrPreviewAttempt] = useState<Attempt | null>(null);
  const [omrPreviewUrl, setOmrPreviewUrl] = useState('');
  const [loadingOmrPreview, setLoadingOmrPreview] = useState(false);
  const [changingVisibilityQuizId, setChangingVisibilityQuizId] = useState<string | null>(null);
  const [visibilityNotice, setVisibilityNotice] = useState<{
    quizId: string;
    message: string;
    isError?: boolean;
  } | null>(null);
  const [omrPreviewError, setOmrPreviewError] = useState('');
  const [reviewAttempt, setReviewAttempt] = useState<Attempt | null>(null);
  const [confirmDeleteAttemptId, setConfirmDeleteAttemptId] = useState<string | null>(null);
  const [deletingAttemptId, setDeletingAttemptId] = useState<string | null>(null);
  const [confirmClearAllHistory, setConfirmClearAllHistory] = useState(false);
  const [clearingAllHistory, setClearingAllHistory] = useState(false);
  const [togglingArchiveQuizId, setTogglingArchiveQuizId] = useState<string | null>(null);
  const [togglingFeaturedQuizId, setTogglingFeaturedQuizId] = useState<string | null>(null);
  const [historyActionError, setHistoryActionError] = useState('');
  const wrongPrintMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showWrongPrintMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (wrongPrintMenuRef.current && !wrongPrintMenuRef.current.contains(e.target as Node)) {
        setShowWrongPrintMenu(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowWrongPrintMenu(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showWrongPrintMenu]);

  useEffect(() => {
    let active = true;
    void fetchUserQuizDraftSummaries(user?.id).then((list) => {
      if (active) setDrafts(list);
    });
    return () => {
      active = false;
    };
  }, [user?.id]);

  useEffect(() => {
    let active = true;
    const loadSavedQuestions = () => {
      void fetchBookmarkedQuestionItems(user?.id)
        .then((list) => {
          if (active) setBookmarkedQuestions(list);
        })
        .catch(() => {
          if (active) setBookmarkedQuestions([]);
        });
    };
    loadSavedQuestions();
    window.addEventListener(QUESTION_BOOKMARKS_CHANGED_EVENT, loadSavedQuestions);
    window.addEventListener(GUEST_SYNCED_EVENT, loadSavedQuestions);
    return () => {
      active = false;
      window.removeEventListener(QUESTION_BOOKMARKS_CHANGED_EVENT, loadSavedQuestions);
      window.removeEventListener(GUEST_SYNCED_EVENT, loadSavedQuestions);
    };
  }, [user?.id]);

  const handleRemoveBookmarkedQuestion = async (questionId: string, quizId: string) => {
    setBookmarkedQuestions((prev) => prev.filter((item) => item.question.id !== questionId));
    try {
      await toggleQuestionBookmark({
        questionId,
        quizId,
        currentlyBookmarked: true,
        userId: user?.id,
      });
    } catch {
      void fetchBookmarkedQuestionItems(user?.id)
        .then(setBookmarkedQuestions)
        .catch(() => {});
    }
  };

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

      if (guestRecords.length === 0 && getGuestWrongQuestionIds().size === 0) {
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
      const useCfPrimary = isCfPrimaryActive();
      const [attRes, myQRes, nextWrongItems, cfFollowSummary, followersRes, followingRes, savedQuizzes] =
        await Promise.all([
          useCfPrimary
            ? cfAttempts
                .list({ limit: DASHBOARD_ATTEMPTS_PAGE_SIZE, offset: 0 })
                .then((data) => ({ data, error: null }))
                .catch((error) => ({ data: null, error }))
            : supabase
                .from('attempts')
                .select(DASHBOARD_ATTEMPT_SELECT_COLS)
                .eq('user_id', userId)
                .order('completed_at', { ascending: false })
                .limit(DASHBOARD_ATTEMPTS_PAGE_SIZE),
          useCfPrimary
            ? cfContent
                .listMyQuizzes(200)
                .then((data) => ({ data, error: null }))
                .catch((error) => ({ data: null, error }))
            : supabase
                .from('quizzes')
                .select(DASHBOARD_MY_QUIZ_SELECT_COLS)
                .eq('author_id', userId)
                .order('created_at', { ascending: false }),
          fetchUserWrongBankItems(userId).catch(() => [] as WrongQuestionItem[]),
          useCfPrimary
            ? cfFollows.getCounts(userId).catch(() => null)
            : Promise.resolve(null),
          useCfPrimary
            ? Promise.resolve({ count: 0 })
            : supabase
                .from('user_follows')
                .select('follower_id', { count: 'exact', head: true })
                .eq('following_id', userId),
          useCfPrimary
            ? Promise.resolve({ count: 0 })
            : supabase
                .from('user_follows')
                .select('following_id', { count: 'exact', head: true })
                .eq('follower_id', userId),
          fetchBookmarkedQuizzes(userId).catch(() => [] as Quiz[]),
        ]);

      const nextAttempts = (attRes.data as unknown as Attempt[]) ?? [];
      const nextHasMoreAttempts = nextAttempts.length >= DASHBOARD_ATTEMPTS_PAGE_SIZE;
      let nextMyQuizzes: Quiz[] = [];

      if (myQRes.data) {
        const rawMine = myQRes.data as unknown as Array<
          Quiz & { questions?: Array<{ count: number }>; attempts?: Array<{ count: number }> }
        >;
        const myQuizIds = new Set(rawMine.map((q) => q.id));
        const reportCounts = new Map<string, number>();

        if (myQuizIds.size > 0) {
          if (useCfPrimary) {
            const byQuiz = await cfReports.getMyOpenCounts().catch(() => ({} as Record<string, number>));
            for (const [qid, cnt] of Object.entries(byQuiz)) {
              reportCounts.set(qid, Number(cnt ?? 0));
            }
          } else {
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
        }

        nextMyQuizzes = rawMine.map((q) => ({
          ...q,
          question_count: q.question_count ?? q.questions?.[0]?.count ?? 0,
          attempt_count: q.attempt_count ?? q.attempts?.[0]?.count ?? 0,
          open_reports_count: reportCounts.get(q.id) ?? 0,
        }));
      }

      return {
        attempts: nextAttempts,
        hasMoreAttempts: nextHasMoreAttempts,
        myQuizzes: nextMyQuizzes,
        wrongItems: nextWrongItems,
        bookmarkedQuizzes: savedQuizzes,
        followersCount: cfFollowSummary ? cfFollowSummary.followersCount : (followersRes.count ?? 0),
        followingCount: cfFollowSummary ? cfFollowSummary.followingCount : (followingRes.count ?? 0),
      };
    }

    const runLoad = () =>
      loadSWR<DashboardCachePayload>(
        cacheKey,
        fetchDashboardPayload,
        (payload) => {
          setAttempts(payload.attempts);
          setHasMoreAttempts(Boolean(payload.hasMoreAttempts));
          setMyQuizzes(payload.myQuizzes);
          setWrongItems(payload.wrongItems);
          setBookmarkedQuizzes(payload.bookmarkedQuizzes);
          setFollowersCount(payload.followersCount);
          setFollowingCount(payload.followingCount);
        },
        {
          ttlMs: DASHBOARD_CACHE_TTL_MS,
          persist: true,
          isActive: () => active,
          onLoading: (val) => setLoading(val),
        },
      );

    void runLoad();

    const refreshMyOpenReportCounts = () => {
      if (!active || !isCfPrimaryActive()) return;
      void cfReports
        .getMyOpenCounts()
        .then((byQuiz) => {
          if (!active) return;
          setMyQuizzes((prev) =>
            prev.map((q) => ({
              ...q,
              open_reports_count: Number(byQuiz[q.id] ?? 0),
            })),
          );
        })
        .catch(() => {});
    };

    refreshMyOpenReportCounts();

    const handleReportsUpdated = () => {
      if (!active) return;
      invalidateCache('dashboard:');
      if (isCfPrimaryActive()) {
        refreshMyOpenReportCounts();
      } else {
        void runLoad();
      }
    };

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
    window.addEventListener('hnue:reports-updated', handleReportsUpdated);
    window.addEventListener(GUEST_SYNCED_EVENT, handleGuestSynced);
    window.addEventListener(BOOKMARKS_CHANGED_EVENT, handleBookmarksChanged);

    return () => {
      active = false;
      window.removeEventListener('hnue:reports-updated', handleReportsUpdated);
      window.removeEventListener(GUEST_SYNCED_EVENT, handleGuestSynced);
      window.removeEventListener(BOOKMARKS_CHANGED_EVENT, handleBookmarksChanged);
    };
  }, [user?.id]);

  const handleLoadMoreAttempts = async () => {
    if (!user?.id || loadingMoreAttempts || !hasMoreAttempts) return;
    setLoadingMoreAttempts(true);
    try {
      const from = attempts.length;
      const extra: Attempt[] = isCfPrimaryActive()
        ? await cfAttempts.list({ limit: DASHBOARD_ATTEMPTS_PAGE_SIZE, offset: from })
        : await (async () => {
            const to = from + DASHBOARD_ATTEMPTS_PAGE_SIZE - 1;
            const { data, error } = await supabase
              .from('attempts')
              .select(DASHBOARD_ATTEMPT_SELECT_COLS)
              .eq('user_id', user.id)
              .order('completed_at', { ascending: false })
              .range(from, to);
            return !error && Array.isArray(data) ? (data as unknown as Attempt[]) : [];
          })();
      setAttempts((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        return [...prev, ...extra.filter((item) => !seen.has(item.id))];
      });
      setHasMoreAttempts(extra.length >= DASHBOARD_ATTEMPTS_PAGE_SIZE);
    } finally {
      setLoadingMoreAttempts(false);
    }
  };

  const handleRemoveBookmark = async (quizId: string) => {
    setBookmarkedQuizzes((prev) => prev.filter((q) => q.id !== quizId));
    try {
      await toggleQuizBookmark(quizId, true, user?.id);
    } catch {
      void fetchBookmarkedQuizzes(user?.id).then(setBookmarkedQuizzes).catch(() => {});
    }
  };

  const handleToggleArchiveQuiz = async (quiz: Quiz) => {
    if (togglingArchiveQuizId) return;
    const nextArchived = !Boolean(quiz.is_archived);
    const nextFeatured = nextArchived ? false : quiz.is_author_featured;
    setTogglingArchiveQuizId(quiz.id);
    setMyQuizzes((prev) =>
      prev.map((item) =>
        item.id === quiz.id
          ? { ...item, is_archived: nextArchived, is_author_featured: nextFeatured }
          : item,
      ),
    );
    try {
      if (isCfPrimaryActive()) {
        await cfContent.bulkUpdateQuizzes([quiz.id], { is_archived: nextArchived });
      } else {
        const { error } = await supabase
          .from('quizzes')
          .update({
            is_archived: nextArchived,
            ...(nextArchived ? { is_author_featured: false } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq('id', quiz.id);
        if (error) throw error;
      }
      markR2CatalogJustUpdated();
      invalidateCache('dashboard:');
      invalidateCache('quizzes:');
      invalidateCache('notes:');
      invalidateCache('courses:material-counts');
      invalidateCache('collections:');
      invalidateCache('courses:');
    } catch {
      setMyQuizzes((prev) =>
        prev.map((item) =>
          item.id === quiz.id
            ? {
                ...item,
                is_archived: quiz.is_archived,
                is_author_featured: quiz.is_author_featured,
              }
            : item,
        ),
      );
    } finally {
      setTogglingArchiveQuizId(null);
    }
  };

  const handleChangeQuizVisibility = async (quiz: Quiz, nextVisibility: Visibility) => {
    if (changingVisibilityQuizId || quiz.visibility === nextVisibility) return;
    setChangingVisibilityQuizId(quiz.id);
    setVisibilityNotice(null);

    try {
      if (nextVisibility === 'public') {
        const { data: qRows, error: qErr } = await supabase
          .from('questions')
          .select('*')
          .eq('quiz_id', quiz.id)
          .order('order_index', { ascending: true });
        if (qErr) throw qErr;

        const draftQuestions: DraftQuestion[] = (qRows || []).map((row) => ({
          tempId: row.id,
          question_type: row.question_type || 'mcq',
          content: row.content || '',
          passage: row.passage || '',
          options: Array.isArray(row.options) ? row.options : [],
          correct_index: row.correct_index ?? 0,
          correct_indices: Array.isArray(row.correct_indices) ? row.correct_indices : undefined,
          tf_answers: Array.isArray(row.tf_answers) ? row.tf_answers : undefined,
          short_answers: Array.isArray(row.short_answers) ? row.short_answers : undefined,
          match_items: Array.isArray(row.match_items) ? row.match_items : undefined,
          explanation: row.explanation || '',
          difficulty: row.difficulty || 'medium',
          image_url: row.image_url ?? null,
        }));

        const modResult = moderateQuizForPublish({
          title: quiz.title,
          description: quiz.description || '',
          questions: draftQuestions,
          visibility: 'public',
        });

        if (!modResult.passed) {
          if (quiz.visibility !== 'private') {
            await supabase
              .from('quizzes')
              .update({
                visibility: 'private',
                is_author_featured: false,
                updated_at: new Date().toISOString(),
              })
              .eq('id', quiz.id);
            setMyQuizzes((prev) =>
              prev.map((item) =>
                item.id === quiz.id
                  ? { ...item, visibility: 'private', is_author_featured: false }
                  : item,
              ),
            );
            invalidateCache('dashboard:');
            invalidateCache('quizzes:');
            invalidateCache('courses:');
          }
          const topReasons = modResult.issues
            .slice(0, 2)
            .map((i) => i.message)
            .join(' • ');
          setVisibilityNotice({
            quizId: quiz.id,
            isError: true,
            message: `Chưa đủ điều kiện Công khai (giữ ở Riêng tư): ${topReasons}`,
          });
          return;
        }
      }

      const nextFeatured = nextVisibility !== 'public' ? false : quiz.is_author_featured;
      setMyQuizzes((prev) =>
        prev.map((item) =>
          item.id === quiz.id
            ? { ...item, visibility: nextVisibility, is_author_featured: nextFeatured }
            : item,
        ),
      );
      if (isCfPrimaryActive()) {
        await cfContent.bulkUpdateQuizzes([quiz.id], { visibility: nextVisibility });
      } else {
        const { error } = await supabase
          .from('quizzes')
          .update({
            visibility: nextVisibility,
            ...(nextVisibility !== 'public' ? { is_author_featured: false } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq('id', quiz.id);
        if (error) throw error;
      }
      markR2CatalogJustUpdated();
      invalidateCache('dashboard:');
      invalidateCache('quizzes:');
      invalidateCache('notes:');
      invalidateCache('courses:material-counts');
      invalidateCache('collections:');
      invalidateCache('courses:');
    } catch {
      setMyQuizzes((prev) =>
        prev.map((item) =>
          item.id === quiz.id
            ? {
                ...item,
                visibility: quiz.visibility,
                is_author_featured: quiz.is_author_featured,
              }
            : item,
        ),
      );
      setVisibilityNotice({
        quizId: quiz.id,
        isError: true,
        message: 'Không thể cập nhật chế độ hiển thị. Vui lòng thử lại.',
      });
    } finally {
      setChangingVisibilityQuizId(null);
    }
  };

  const handleToggleFeaturedQuiz = async (quiz: Quiz) => {
    if (togglingFeaturedQuizId || !user) return;
    const nextFeatured = !Boolean(quiz.is_author_featured);
    if (nextFeatured && !canQuizBeHyped(quiz)) {
      return;
    }

    const previousQuizzes = myQuizzes;
    setTogglingFeaturedQuizId(quiz.id);
    setMyQuizzes((prev) => applyQuizHypeState(prev, quiz, nextFeatured));

    try {
      await toggleQuizAuthorHype(quiz, user.id);
    } catch {
      setMyQuizzes(previousQuizzes);
    } finally {
      setTogglingFeaturedQuizId(null);
    }
  };

  const handleBulkUpdateQuizzes = async (
    quizIds: string[],
    patch: Partial<Quiz> & { course?: Quiz['course'] },
  ) => {
    if (!user || quizIds.length === 0) return;
    const { course: nextCourse, ...dbPatch } = patch;
    const payload: Record<string, unknown> = {
      ...dbPatch,
      updated_at: new Date().toISOString(),
    };
    if (dbPatch.visibility && dbPatch.visibility !== 'public') {
      payload.is_author_featured = false;
    }

    if (isCfPrimaryActive()) {
      await cfContent.bulkUpdateQuizzes(quizIds, dbPatch);
    } else {
      const { error } = await supabase
        .from('quizzes')
        .update(payload)
        .in('id', quizIds)
        .eq('author_id', user.id);

      if (error) {
        throw error;
      }
    }

    const idSet = new Set(quizIds);
    setMyQuizzes((prev) =>
      prev.map((item) => {
        if (!idSet.has(item.id)) return item;
        return {
          ...item,
          ...dbPatch,
          ...(nextCourse !== undefined ? { course: nextCourse } : {}),
          ...(dbPatch.visibility && dbPatch.visibility !== 'public'
            ? { is_author_featured: false }
            : {}),
        };
      }),
    );

    if (!isCfPrimaryActive()) {
      void Promise.all(quizIds.map((id) => syncRecordToD1('quizzes', id)));
    }
    invalidateCache('dashboard:');
    invalidateCache('quizzes:');
    invalidateCache('courses:');
  };

  const handleBulkDeleteQuizzes = async (quizIds: string[]) => {
    if (!user || quizIds.length === 0) return;
    if (isCfPrimaryActive()) {
      await cfContent.deleteQuizzes(quizIds);
    } else {
      const { error } = await supabase
        .from('quizzes')
        .delete()
        .in('id', quizIds)
        .eq('author_id', user.id);

      if (error) {
        throw error;
      }
    }

    const idSet = new Set(quizIds);
    setMyQuizzes((prev) => prev.filter((item) => !idSet.has(item.id)));
    if (!isCfPrimaryActive()) {
      void Promise.all(quizIds.map((id) => syncRecordToD1('quizzes', id)));
    }
    markR2CatalogJustUpdated();
    invalidateCache('dashboard:');
    invalidateCache('quizzes:');
    invalidateCache('notes:');
    invalidateCache('courses:material-counts');
    invalidateCache('collections:');
    invalidateCache('omr:');
    invalidateCache('leaderboard:');
  };

  const handleMasteredWrongQuestion = async (questionId: string) => {
    setWrongItems((prev) => prev.filter((item) => item.question.id !== questionId));
    if (user) {
      try {
        await markWrongBankMastered(user.id, questionId);
        invalidateCache('dashboard:');
      } catch {
        // Restore list on failure
        void fetchUserWrongBankItems(user.id).then(setWrongItems).catch(() => {});
      }
    } else {
      markGuestQuestionMastered(questionId);
    }
  };

  const handleCreateQuizFromWrongBank = () => {
    if (wrongPracticePool.length === 0) return;
    const prefillQuestions: DraftQuestion[] = wrongPracticePool.map((item) => {
      const q = item.question;
      const qType = q.question_type || 'mcq';
      const baseTempId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `wb-${q.id}-${Math.random().toString(36).slice(2, 8)}`;

      if (qType === 'short_answer') {
        return {
          tempId: baseTempId,
          question_type: 'short_answer',
          passage: q.passage || '',
          content: q.content,
          options: [],
          correct_index: 0,
          short_answers: Array.isArray(q.short_answers) && q.short_answers.length > 0 ? [...q.short_answers] : ['0'],
          explanation: q.explanation || '',
          difficulty: q.difficulty || 'medium',
          image_url: q.image_url ?? null,
        };
      }
      if (qType === 'dropdown_match') {
        return {
          tempId: baseTempId,
          question_type: 'dropdown_match',
          passage: q.passage || '',
          content: q.content,
          options: [],
          correct_index: 0,
          match_items: Array.isArray(q.match_items)
            ? q.match_items.map((m) => ({
                label: m.label,
                choices: [...m.choices],
                answer: m.answer,
              }))
            : [],
          explanation: q.explanation || '',
          difficulty: q.difficulty || 'medium',
          image_url: q.image_url ?? null,
        };
      }
      if (qType === 'true_false') {
        return {
          tempId: baseTempId,
          question_type: 'true_false',
          passage: q.passage || '',
          content: q.content,
          options: Array.isArray(q.options) ? [...q.options] : [],
          correct_index: 0,
          tf_answers: Array.isArray(q.tf_answers) ? [...q.tf_answers] : [],
          explanation: q.explanation || '',
          difficulty: q.difficulty || 'medium',
          image_url: q.image_url ?? null,
        };
      }
      if (qType === 'multi_select') {
        return {
          tempId: baseTempId,
          question_type: 'multi_select',
          passage: q.passage || '',
          content: q.content,
          options: Array.isArray(q.options) ? [...q.options] : [],
          correct_index: q.correct_index ?? 0,
          correct_indices: Array.isArray(q.correct_indices) ? [...q.correct_indices] : [0],
          explanation: q.explanation || '',
          difficulty: q.difficulty || 'medium',
          image_url: q.image_url ?? null,
        };
      }
      return {
        tempId: baseTempId,
        question_type: 'mcq',
        passage: q.passage || '',
        content: q.content,
        options: Array.isArray(q.options) ? [...q.options] : [],
        correct_index: q.correct_index ?? 0,
        explanation: q.explanation || '',
        difficulty: q.difficulty || 'medium',
        image_url: q.image_url ?? null,
      };
    });

    const prefillTitle = selectedWrongCourseOption
      ? `Ôn tập câu hay sai — ${selectedWrongCourseOption.label}`
      : 'Tổng hợp câu hay sai';
    const prefillCourseId =
      wrongCourseFilter !== 'all' &&
      wrongPracticePool.some((item) => item.courseId === wrongCourseFilter)
        ? wrongCourseFilter
        : wrongPracticePool.find((item) => item.courseId)?.courseId || '';

    navigate('/create', {
      state: {
        prefillTitle,
        prefillCourseId,
        prefillVisibility: 'private' as Visibility,
        prefillQuestions,
      },
    });
  };

  useEffect(() => {
    setWrongCourseFilter('all');
  }, [studyTrack, profileScope]);

  const scopedAttempts = useMemo(
    () =>
      profileScope === 'all'
        ? attempts
        : attempts.filter((a) => matchesStudyTrackCourse(a.quiz?.course, studyTrack)),
    [attempts, profileScope, studyTrack],
  );

  const scopedWrongItems = useMemo(
    () =>
      profileScope === 'all'
        ? wrongItems
        : wrongItems.filter((item) =>
            matchesStudyTrackCourse({ code: item.courseCode }, studyTrack),
          ),
    [wrongItems, profileScope, studyTrack],
  );

  const scopedDrafts = useMemo(
    () =>
      profileScope === 'all'
        ? drafts
        : drafts.filter((d) => matchesStudyTrackCourse({ code: d.courseCode }, studyTrack)),
    [drafts, profileScope, studyTrack],
  );

  const scopedMyQuizzes = useMemo(
    () =>
      profileScope === 'all'
        ? myQuizzes
        : myQuizzes.filter((q) => matchesStudyTrackCourse(q.course, studyTrack)),
    [myQuizzes, profileScope, studyTrack],
  );

  const scopedBookmarkedQuizzes = useMemo(
    () =>
      profileScope === 'all'
        ? bookmarkedQuizzes
        : bookmarkedQuizzes.filter((q) => matchesStudyTrackCourse(q.course, studyTrack)),
    [bookmarkedQuizzes, profileScope, studyTrack],
  );

  const scopedBookmarkedQuestions = useMemo(
    () =>
      profileScope === 'all'
        ? bookmarkedQuestions
        : bookmarkedQuestions.filter((item) =>
            matchesStudyTrackCourse({ code: item.courseCode }, studyTrack),
          ),
    [bookmarkedQuestions, profileScope, studyTrack],
  );

  const wrongCourseOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string; count: number }>();
    for (const item of scopedWrongItems) {
      if (!item.courseId && !item.courseName) continue;
      const id = item.courseId || item.courseName || 'other';
      const label = item.courseCode
        ? `${item.courseCode} — ${item.courseName || ''}`
        : item.courseName || courseTermTitle;
      const existing = map.get(id);
      if (existing) existing.count += 1;
      else map.set(id, { id, label, count: 1 });
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [scopedWrongItems, courseTermTitle]);

  const filteredWrongItems = useMemo(() => {
    if (wrongCourseFilter === 'all') return scopedWrongItems;
    return scopedWrongItems.filter(
      (item) => (item.courseId || item.courseName || 'other') === wrongCourseFilter,
    );
  }, [scopedWrongItems, wrongCourseFilter]);

  const wrongPracticePool = useMemo(() => {
    if (wrongPracticeLimit === 'all') return filteredWrongItems;
    const cap = wrongPracticeLimit === '20' ? 20 : 30;
    return filteredWrongItems.slice(0, cap);
  }, [filteredWrongItems, wrongPracticeLimit]);

  const selectedWrongCourseOption = useMemo(
    () => wrongCourseOptions.find((opt) => opt.id === wrongCourseFilter) ?? null,
    [wrongCourseOptions, wrongCourseFilter],
  );

  const selectedWrongCourseFileName = useMemo(() => {
    if (!selectedWrongCourseOption) return 'Tong hop';
    const match = wrongItems.find(
      (item) => (item.courseId || item.courseName || 'other') === wrongCourseFilter,
    );
    return match?.courseName || selectedWrongCourseOption.label || 'Tong hop';
  }, [selectedWrongCourseOption, wrongItems, wrongCourseFilter]);

  const isWrongPrintEnglish = useMemo(() => {
    if (wrongPracticePool.length === 0) return false;
    const first = wrongPracticePool[0];
    return isEnglishQuizContext({
      courseName: first.courseName,
      courseCode: first.courseCode,
      title: selectedWrongCourseOption?.label || first.quizTitle,
    });
  }, [wrongPracticePool, selectedWrongCourseOption]);

  const handlePrintWrongBank = async (includeAnswers: boolean) => {
    if (preparingWrongPrint || wrongPracticePool.length === 0) return;
    setWrongPrintIncludeAnswers(includeAnswers);
    setShowWrongPrintMenu(false);

    const coursePart = sanitizeFileTitle(selectedWrongCourseFileName) || 'Tong hop';
    await printWithKatexReady({
      fileTitle: `${brand.name} - Ngan hang cau sai - ${coursePart}`,
      printMode: 'wrong-bank',
      onBefore: () => setPreparingWrongPrint(true),
      onAfter: () => setPreparingWrongPrint(false),
    });
  };

  const stats = useMemo(() => {
    const totalAttempts = scopedAttempts.length;
    const examCount = scopedAttempts.filter((a) => a.mode === 'exam').length;
    const studyCount = scopedAttempts.filter((a) => a.mode === 'study').length;
    const mistakesCount = scopedAttempts.filter((a) => a.mode === 'mistakes').length;

    const scores = scopedAttempts.map((a) => Number(a.score));
    const avgScore =
      totalAttempts > 0 ? (scores.reduce((s, v) => s + v, 0) / totalAttempts).toFixed(2) : '—';
    const bestScore = totalAttempts > 0 ? Math.max(...scores).toFixed(2) : '—';

    const totalCorrect = scopedAttempts.reduce((s, a) => s + (a.correct_count || 0), 0);
    const totalQuestions = scopedAttempts.reduce((s, a) => s + (a.total_questions || 0), 0);
    const accuracyPct = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;
    const totalDurationSec = scopedAttempts.reduce((s, a) => s + (a.duration_seconds || 0), 0);

    // Recent 10 attempts (chronological left -> right)
    const recent10 = [...scopedAttempts]
      .slice(0, 10)
      .reverse()
      .map((a) => ({
        id: a.id,
        score: Number(a.score),
        completedAt: a.completed_at,
        title: a.quiz?.title || 'Bộ đề',
      }));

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

    for (const a of scopedAttempts) {
      const c = a.quiz?.course;
      const key = c?.id || 'other';
      const existing = courseMap.get(key) || {
        key,
        code: c?.code || 'CHUNG',
        name: c?.name || `${courseTermTitle} khác`,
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
  }, [scopedAttempts, courseTermTitle]);

  const weaknessAnalysis = useMemo(() => {
    const wrongByCourse = new Map<string, WrongQuestionItem[]>();
    const wrongByQuiz = new Map<
      string,
      { quizId: string; title: string; courseName: string; items: WrongQuestionItem[] }
    >();

    for (const item of scopedWrongItems) {
      const courseKey = item.courseId || 'other';
      const cList = wrongByCourse.get(courseKey) ?? [];
      cList.push(item);
      wrongByCourse.set(courseKey, cList);

      if (item.quizId) {
        const existing = wrongByQuiz.get(item.quizId) ?? {
          quizId: item.quizId,
          title: item.quizTitle || 'Bộ đề ôn tập',
          courseName: item.courseName || `${courseTermTitle} chung`,
          items: [],
        };
        existing.items.push(item);
        wrongByQuiz.set(item.quizId, existing);
      }
    }

    const weakCourses = stats.courseStats
      .map((c) => ({
        ...c,
        wrongItemsList: wrongByCourse.get(c.key) ?? [],
      }))
      .filter((c) => c.accuracy < 65 || c.wrongItemsList.length > 0)
      .sort((a, b) => {
        if (a.accuracy !== b.accuracy) return a.accuracy - b.accuracy;
        return b.wrongItemsList.length - a.wrongItemsList.length;
      })
      .slice(0, 4);

    const weakQuizzes = Array.from(wrongByQuiz.values())
      .sort((a, b) => b.items.length - a.items.length)
      .slice(0, 4);

    return { weakCourses, weakQuizzes };
  }, [stats.courseStats, scopedWrongItems, courseTermTitle]);

  const isGuestMode = !user;

  useEffect(() => {
    if (!omrPreviewAttempt) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOmrPreviewAttempt(null);
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [omrPreviewAttempt]);

  const removeOmrScanPaths = async (rawPaths: string[]) => {
    const clean = rawPaths.filter(Boolean);
    if (clean.length === 0) return;
    const r2Paths = clean.filter((p) => p.startsWith('r2:'));
    const supaPaths = clean.filter((p) => !p.startsWith('r2:'));
    await Promise.all([
      r2Paths.length > 0 ? cfMedia.removeKeys(r2Paths).catch(() => {}) : Promise.resolve(),
      supaPaths.length > 0 ? supabase.storage.from('omr-scans').remove(supaPaths) : Promise.resolve(),
    ]);
  };

  const handleOpenOmrPreview = async (attempt: Attempt) => {
    if (!attempt.omr_image_path) return;
    setOmrPreviewAttempt(attempt);
    setOmrPreviewUrl('');
    setOmrPreviewError('');
    setLoadingOmrPreview(true);
    try {
      if (attempt.omr_image_path.startsWith('r2:')) {
        const signedUrl = await cfMedia.getSignedViewUrl(attempt.omr_image_path);
        setOmrPreviewUrl(signedUrl);
        return;
      }
      const { data, error } = await supabase.storage
        .from('omr-scans')
        .createSignedUrl(attempt.omr_image_path, 300);
      if (error || !data?.signedUrl) {
        setOmrPreviewError(error?.message || 'Không thể tải liên kết xem ảnh phiếu.');
        return;
      }
      setOmrPreviewUrl(data.signedUrl);
    } catch {
      setOmrPreviewError('Lỗi kết nối khi mở ảnh phiếu đã lưu.');
    } finally {
      setLoadingOmrPreview(false);
    }
  };

  const handleDeleteAttempt = async (attempt: Attempt) => {
    if (deletingAttemptId || clearingAllHistory) return;
    setHistoryActionError('');
    setDeletingAttemptId(attempt.id);

    try {
      if (user) {
        if (attempt.omr_image_path) {
          await removeOmrScanPaths([attempt.omr_image_path]);
        }

        if (isCfPrimaryActive()) {
          await cfAttempts.remove(attempt.id);
        } else {
          const { error: delErr } = await supabase
            .from('attempts')
            .delete()
            .eq('id', attempt.id)
            .eq('user_id', user.id);

          if (delErr) {
            setHistoryActionError(`Không thể xóa lượt làm bài: ${delErr.message}`);
            return;
          }
        }

        setAttempts((prev) => prev.filter((item) => item.id !== attempt.id));
        if (omrPreviewAttempt?.id === attempt.id) {
          setOmrPreviewAttempt(null);
        }
        setConfirmDeleteAttemptId(null);
        invalidateCache('dashboard:');
        invalidateCache('leaderboard:');

        const refreshedWrong = await fetchUserWrongBankItems(user.id).catch(() => null);
        if (refreshedWrong !== null) {
          setWrongItems(refreshedWrong);
        }
      } else {
        deleteGuestAttempt(attempt.id);
        setAttempts((prev) => prev.filter((item) => item.id !== attempt.id));
        setConfirmDeleteAttemptId(null);
        invalidateCache('dashboard:');
        invalidateCache('leaderboard:');

        const refreshedWrong = await loadGuestWrongItems().catch(() => []);
        setWrongItems(refreshedWrong);
      }
    } catch {
      setHistoryActionError('Đã có lỗi kết nối khi xóa lượt làm bài.');
    } finally {
      setDeletingAttemptId(null);
    }
  };

  const handleClearAllHistory = async () => {
    if (clearingAllHistory || deletingAttemptId || attempts.length === 0) return;
    setHistoryActionError('');
    setClearingAllHistory(true);

    try {
      if (user) {
        const pathSet = new Set<string>(
          attempts
            .map((a) => a.omr_image_path)
            .filter((p): p is string => Boolean(p)),
        );
        const extraImgRows = isCfPrimaryActive()
          ? await cfAttempts.list({ hasOmrImage: true, limit: 500 })
          : ((
              await supabase
                .from('attempts')
                .select('omr_image_path')
                .eq('user_id', user.id)
                .not('omr_image_path', 'is', null)
            ).data ?? []);
        if (Array.isArray(extraImgRows)) {
          extraImgRows.forEach((row) => {
            if (typeof row.omr_image_path === 'string' && row.omr_image_path) {
              pathSet.add(row.omr_image_path);
            }
          });
        }

        const paths = Array.from(pathSet);
        if (paths.length > 0) {
          await removeOmrScanPaths(paths);
        }

        if (isCfPrimaryActive()) {
          await cfAttempts.removeAll();
        } else {
          const { error: delErr } = await supabase
            .from('attempts')
            .delete()
            .eq('user_id', user.id);

          if (delErr) {
            setHistoryActionError(`Không thể xóa toàn bộ lịch sử: ${delErr.message}`);
            return;
          }
        }
        await clearUserWrongBank(user.id).catch(() => {});
      } else {
        clearGuestAttempts();
      }

      setAttempts([]);
      setWrongItems([]);
      setOmrPreviewAttempt(null);
      setConfirmDeleteAttemptId(null);
      setConfirmClearAllHistory(false);
      invalidateCache('dashboard:');
      invalidateCache('leaderboard:');
    } catch {
      setHistoryActionError('Đã có lỗi kết nối khi xóa toàn bộ lịch sử.');
    } finally {
      setClearingAllHistory(false);
    }
  };

  const weeklyCompletedCount = useMemo(() => {
    const now = new Date();
    const startOfWeek = new Date(now);
    const day = startOfWeek.getDay();
    const diffToMonday = day === 0 ? 6 : day - 1;
    startOfWeek.setDate(startOfWeek.getDate() - diffToMonday);
    startOfWeek.setHours(0, 0, 0, 0);
    const cutoff = startOfWeek.getTime();

    return scopedAttempts.filter(
      (a) => a.mode !== 'mistakes' && new Date(a.completed_at).getTime() >= cutoff,
    ).length;
  }, [scopedAttempts]);

  const streakHeatmap = useMemo(
    () =>
      computeStreaksAndHeatmap(attempts, {
        persistedFreezeDates: profile?.streak_freeze_dates,
        isPrevWeekTop5: Boolean(myRankReward?.isPrevWeekTop5),
      }),
    [attempts, profile?.streak_freeze_dates, myRankReward?.isPrevWeekTop5],
  );

  useEffect(() => {
    if (!user?.id || loading) return;
    saveCachedUserStreak(user.id, streakHeatmap.currentStreak);
  }, [user?.id, loading, streakHeatmap.currentStreak]);

  const lastPersistedFreezeKeyRef = useRef<string>('');
  useEffect(() => {
    if (!user || streakHeatmap.newlyFrozenDates.length === 0) return;
    const signature = streakHeatmap.freezeDateKeys.join(',');
    if (lastPersistedFreezeKeyRef.current === signature) return;
    lastPersistedFreezeKeyRef.current = signature;

    if (isCfPrimaryActive()) {
      void cfProfile
        .update({ streak_freeze_dates: streakHeatmap.freezeDateKeys })
        .then(() => refreshProfile())
        .catch(() => {});
    } else {
      void supabase
        .from('profiles')
        .update({ streak_freeze_dates: streakHeatmap.freezeDateKeys })
        .eq('id', user.id)
        .then(({ error }) => {
          if (!error) void refreshProfile();
        });
    }
  }, [user, streakHeatmap.newlyFrozenDates.length, streakHeatmap.freezeDateKeys, refreshProfile]);
  const wrappedAvailability = useMemo(() => getWrappedAvailability(), []);
  const userBadges = useMemo(
    () =>
      computeUserBadges({
        attempts,
        myQuizzes,
        bestStreak: streakHeatmap.bestStreak,
        isTop3Week: Boolean(myRankReward?.isTop3WeekAny),
        isTop3Month: Boolean(myRankReward?.isTop3MonthAny),
      }),
    [
      attempts,
      myQuizzes,
      streakHeatmap.bestStreak,
      myRankReward?.isTop3WeekAny,
      myRankReward?.isTop3MonthAny,
    ],
  );

  const handleAdjustWeeklyGoal = (delta: number) => {
    setWeeklyGoal((prev) => {
      const next = Math.max(1, Math.min(30, prev + delta));
      try {
        localStorage.setItem('hnue_weekly_goal', String(next));
      } catch {
        // ignore
      }
      if (user?.id) {
        if (isCfPrimaryActive()) {
          void cfProfile
            .update({ weekly_goal: next })
            .then(() => refreshProfile())
            .catch(() => {});
        } else {
          void supabase
            .from('profiles')
            .update({ weekly_goal: next })
            .eq('id', user.id)
            .then(({ error }) => {
              if (!error) void refreshProfile();
            });
        }
      }
      return next;
    });
  };

  const handleDeleteDraft = async (quizId: string) => {
    await clearAllQuizDraft(quizId, user?.id);
    setDrafts((prev) => prev.filter((d) => d.quizId !== quizId));
  };

  const handleToggleEquipBadge = async (badgeId: string) => {
    if (!user?.id) return;
    const nextId = profile?.equipped_badge_id === badgeId ? null : badgeId;
    setEquippingBadgeId(badgeId);
    try {
      if (isCfPrimaryActive()) {
        await cfProfile.update({ equipped_badge_id: nextId });
        await refreshProfile();
        invalidateCache('leaderboard:');
      } else {
        const { error } = await supabase
          .from('profiles')
          .update({ equipped_badge_id: nextId })
          .eq('id', user.id);
        if (!error) {
          await refreshProfile();
          invalidateCache('leaderboard:');
        }
      }
    } finally {
      setEquippingBadgeId(null);
    }
  };

  if (
    isGuestMode &&
    !loading &&
    attempts.length === 0 &&
    drafts.length === 0 &&
    bookmarkedQuestions.length === 0
  ) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-3xl border border-slate-200/80 bg-white p-8 dark:border-white/10 dark:bg-slate-900">
          <LayoutDashboard className="mx-auto mb-3 h-10 w-10 text-indigo-500" />
          <h1 className="font-editorial text-2xl font-bold">Đăng nhập hoặc làm đề ngay</h1>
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

  return (
    <>
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 print:hidden sm:px-6">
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
        <div className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200/80 bg-white/95 p-5 shadow-xs sm:p-6 dark:border-white/10 dark:bg-slate-900/95">
          {!isGuestMode && (
            <div className="mb-3 flex justify-end">
              <button
                type="button"
                onClick={() => setWrappedOpen(true)}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                  wrappedAvailability.anyOpen
                    ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs hover:bg-indigo-700 love:border-pink-400 love:bg-pink-500'
                    : 'border-indigo-200 bg-indigo-50/80 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300'
                }`}
              >
                <Sparkles className="h-3 w-3" /> {wrappedAvailability.bannerLabel}
              </button>
            </div>
          )}
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
            <div className="flex min-w-0 items-start gap-3.5">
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
                    rankFrame={myRankReward?.frame ?? null}
                    isOnline={profile?.show_active_status !== false}
                    className="shadow-lg shadow-indigo-500/20"
                  />
                  <span className="absolute inset-0 flex items-center justify-center rounded-full bg-slate-950/45 text-[10px] font-bold text-white opacity-0 transition group-hover:opacity-100">
                    Đổi ảnh
                  </span>
                </button>
              )}
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-editorial text-2xl font-bold text-slate-900 sm:text-[26px] dark:text-white">
                    {displayName}
                  </h1>
                  {!isGuestMode && myRankReward?.titleBadge && (
                    <span className="inline-flex items-center rounded-full border border-amber-300/80 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-300">
                      {myRankReward.titleBadge}
                    </span>
                  )}
                  {!isGuestMode && (
                    <EquippedBadgePill badgeId={profile?.equipped_badge_id} />
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  {!isGuestMode && user?.email && (
                    <span className="inline-flex items-center gap-1">
                      <Mail className="h-3.5 w-3.5 text-slate-400" />
                      {user.email}
                    </span>
                  )}
                  {!isGuestMode && formatProfileAffiliation(profile) && (
                    <>
                      {user?.email && <span className="text-slate-300 dark:text-slate-700">•</span>}
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                        <GraduationCap className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        {formatProfileAffiliation(profile)}
                      </span>
                    </>
                  )}
                  {joinedDate ? (
                    <>
                      {!isGuestMode && (user?.email || formatProfileAffiliation(profile)) && (
                        <span className="text-slate-300 dark:text-slate-700">•</span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5 text-slate-400" />
                        Tham gia từ {joinedDate}
                      </span>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <History className="h-3.5 w-3.5 text-slate-400" />
                      Chế độ khách • Tối đa 50 lượt gần nhất
                    </span>
                  )}
                </div>

                {!isGuestMode && profile?.bio && (
                  <p className="pt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {profile.bio}
                  </p>
                )}

                {!isGuestMode && <SocialLinksBar links={profile?.social_links} className="pt-1" />}

                {!isGuestMode && user && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setFollowModalTab('followers')}
                      className="inline-flex items-center gap-1 rounded-lg py-0.5 pr-2 pl-0 transition hover:text-indigo-700 dark:hover:text-indigo-300"
                    >
                      <strong className="text-slate-900 dark:text-white">{followersCount}</strong>
                      <span className="text-slate-500 dark:text-slate-400">Người theo dõi</span>
                    </button>
                    <span className="text-slate-300 dark:text-slate-700">•</span>
                    <button
                      type="button"
                      onClick={() => setFollowModalTab('following')}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 transition hover:text-indigo-700 dark:hover:text-indigo-300"
                    >
                      <strong className="text-slate-900 dark:text-white">{followingCount}</strong>
                      <span className="text-slate-500 dark:text-slate-400">Đang theo dõi</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="shrink-0">
              {isGuestMode ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to="/login"
                    state={{ from: '/user/profile' }}
                    className="hnue-cta-gloss hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
                  >
                    <CloudUpload className="h-4 w-4" /> Đăng nhập đồng bộ
                  </Link>
                  <Link
                    to="/courses"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <BookOpen className="h-4 w-4" /> Tiếp tục làm đề
                  </Link>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    to="/create"
                    className="hnue-cta-gloss hnue-spring-btn inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 love:bg-pink-500 love:hover:bg-pink-600"
                  >
                    <Plus className="h-4 w-4" /> Tạo bộ đề mới
                  </Link>
                  <button
                    type="button"
                    onClick={() => setEditProfileOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <UserCog className="h-3.5 w-3.5" /> Chỉnh sửa hồ sơ
                  </button>
                  {isAdminEmail(user?.email) && (
                    <>
                      <Link
                        to="/admin/metrics"
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-extrabold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-950"
                      >
                        <BarChart3 className="h-3.5 w-3.5" /> 📊 Metrics Admin
                      </Link>
                      <Link
                        to="/admin/orders"
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-extrabold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950"
                      >
                        💰 Quản trị Doanh thu
                      </Link>
                    </>
                  )}
                  {user && (
                    <>
                      <Link
                        to={`/user/${user.id}`}
                        title="Xem trang công khai"
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Trang công khai</span>
                      </Link>
                      <button
                        type="button"
                        onClick={() => setAppReviewsOpen(true)}
                        title="Đánh giá & Góp ý HNUE Quiz"
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-200/90 bg-amber-50/80 px-3 py-2 text-xs font-bold text-amber-700 transition hover:bg-amber-100 dark:border-amber-700/50 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/70"
                      >
                        <MessageSquareHeart className="h-3.5 w-3.5" />
                        <span>Gửi Feedback</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Hybrid Learning Data Scope Pill */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3.5 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-extrabold tracking-wide text-slate-700 uppercase dark:text-slate-200">
                Dữ liệu học tập
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                (Streak &amp; Huy hiệu luôn đồng bộ toàn tài khoản)
              </span>
            </div>
            <div
              role="group"
              aria-label="Phạm vi dữ liệu học tập"
              className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 text-[11px] font-bold dark:border-slate-700 dark:bg-slate-950/80"
            >
              <button
                type="button"
                onClick={() => setProfileScope('track')}
                className={`hnue-spring-btn rounded-lg px-2.5 py-1 transition ${
                  profileScope === 'track'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-white/70 dark:text-slate-300 dark:hover:bg-slate-800'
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
                    : 'text-slate-600 hover:bg-white/70 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                Tất cả
              </button>
            </div>
          </div>

          {/* Compact Weekly Goal Strip */}
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex shrink-0 items-center gap-2 text-xs">
              <Target className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                Mục tiêu tuần này:
              </span>
              <strong className="font-extrabold text-indigo-600 dark:text-indigo-400">
                {weeklyCompletedCount}/{weeklyGoal} đề
              </strong>
              {weeklyCompletedCount >= weeklyGoal && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  Đạt mục tiêu!
                </span>
              )}
            </div>

            <div className="mx-1 h-2 min-w-[100px] flex-1 overflow-hidden rounded-full bg-slate-200 sm:mx-4 dark:bg-slate-800">
              <div
                className={`h-full rounded-full transition-all ${
                  weeklyCompletedCount >= weeklyGoal ? 'bg-emerald-500' : 'bg-indigo-600'
                }`}
                style={{
                  width: `${Math.min(100, Math.round((weeklyCompletedCount / weeklyGoal) * 100))}%`,
                }}
              />
            </div>

            <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleAdjustWeeklyGoal(-1)}
                  className="h-6 w-6 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  -
                </button>
                <span className="min-w-[20px] text-center text-xs font-extrabold text-slate-800 dark:text-slate-100">
                  {weeklyGoal}
                </span>
                <button
                  type="button"
                  onClick={() => handleAdjustWeeklyGoal(1)}
                  className="h-6 w-6 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  +
                </button>
              </div>

              {!isEnglish && (
                <Link
                  to={isThpt ? '/gpa?mode=thpt' : '/gpa'}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50/80 px-2.5 py-1 text-[11px] font-bold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-950/80"
                >
                  {isThpt ? '🧮 Tính điểm Tốt nghiệp & Tổ hợp' : '🧮 Tính điểm Học phần / GPA'}
                </Link>
              )}
          </div>

          {/* 4 Interactive KPI Cards */}
          <StudyOverviewCards
            className="mt-3"
            stats={stats}
            onAttemptsClick={() => setTab('history')}
            extraCard={
              <button
                type="button"
                onClick={() => setTab('mistakes')}
                style={{ '--stagger-i': 3 } as React.CSSProperties}
                className="hnue-glass-card hnue-spotlight-card hnue-stagger-in min-w-0 w-full cursor-pointer rounded-2xl border border-amber-200/70 bg-amber-50/70 p-4 text-left hover:ring-2 hover:ring-amber-400/60 dark:border-amber-900/50 dark:bg-amber-950/30"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                  <span className="inline-flex min-w-0 items-center gap-2">
                    <Flame className="h-4 w-4 shrink-0" /> Ngân hàng câu sai
                  </span>
                  <span className="shrink-0 whitespace-nowrap rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white shadow-xs">
                    Ôn lại ngay →
                  </span>
                </div>
                <div className="mt-1.5 text-2xl font-black text-slate-900 dark:text-white">
                  {scopedWrongItems.length}{' '}
                  <span className="text-xs font-normal text-slate-500">câu cần ôn</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Tổng hợp các câu làm sai để luyện lại
                </div>
              </button>
            }
          />
        </div>

        {/* Top Resume Banner for In-Progress Drafts */}
        {scopedDrafts.length > 0 && (
          <div className="hnue-glass-surface hnue-spotlight-card flex flex-col justify-between gap-3 rounded-2xl border border-indigo-300/80 bg-gradient-to-r from-indigo-50 via-white to-sky-50 px-5 py-3.5 shadow-xs sm:flex-row sm:items-center dark:border-indigo-800/70 dark:from-indigo-950/50 dark:via-slate-900 dark:to-slate-900">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-700 dark:text-indigo-300">
                <PlayCircle className="h-4 w-4 shrink-0" />
                Tiếp tục đề đang làm dở
                {scopedDrafts.length > 1 && (
                  <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] dark:bg-indigo-900/60">
                    +{scopedDrafts.length - 1} đề khác
                  </span>
                )}
              </div>
              <div className="truncate text-sm font-bold text-slate-900 dark:text-white">
                {scopedDrafts[0].title}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Đã làm{' '}
                <strong>
                  {scopedDrafts[0].answeredCount}/{scopedDrafts[0].totalQuestions}
                </strong>{' '}
                câu • {scopedDrafts[0].mode === 'exam' ? 'Thi thử' : 'Ôn tập'}
                {scopedDrafts[0].courseName ? ` • ${scopedDrafts[0].courseName}` : ''}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {scopedDrafts.length > 1 && (
                <button
                  type="button"
                  onClick={() => setTab('drafts')}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  Xem tất cả ({scopedDrafts.length})
                </button>
              )}
              <Link
                to={`/quiz/${scopedDrafts[0].quizId}`}
                className="hnue-cta-gloss hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
              >
                <PlayCircle className="h-4 w-4" /> Làm tiếp ngay
              </Link>
            </div>
          </div>
        )}

        {/* Navigation Tabs (4 Core Tabs) */}
        {(() => {
          const totalOpenReports = scopedMyQuizzes.reduce(
            (sum, q) => sum + (q.open_reports_count ?? 0),
            0,
          );
          const activeSegTab =
            tab === 'stats' || tab === 'drafts' || tab === 'saved' || tab === 'my-quizzes'
              ? tab
              : 'stats';
          const items = [
            {
              id: 'stats' as const,
              label: 'Thống kê chi tiết',
              icon: <BarChart3 className="h-3.5 w-3.5" />,
            },
            {
              id: 'drafts' as const,
              label: `Đang làm dở (${scopedDrafts.length})`,
              icon: <PlayCircle className="h-3.5 w-3.5" />,
            },
            {
              id: 'saved' as const,
              label: `Đã lưu (${scopedBookmarkedQuizzes.length + scopedBookmarkedQuestions.length})`,
              icon: <Bookmark className="h-3.5 w-3.5" />,
              capsuleClassName: 'bg-gradient-to-b from-amber-500 to-amber-600',
            },
            ...(isGuestMode
              ? []
              : [
                  {
                    id: 'my-quizzes' as const,
                    label: `Bộ đề tôi tạo (${scopedMyQuizzes.length})`,
                    icon: <BookOpen className="h-3.5 w-3.5" />,
                    badge:
                      totalOpenReports > 0 ? (
                        <span
                          title={`${totalOpenReports} báo lỗi chưa xử lý`}
                          className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] leading-none font-extrabold text-white"
                        >
                          {totalOpenReports}
                        </span>
                      ) : null,
                  },
                ]),
          ];
          return (
            <LiquidSegmentedTabs
              value={activeSegTab}
              onChange={(nextId) => setTab(nextId)}
              scrollable
              ariaLabel="Chuyển mục hồ sơ cá nhân"
              itemClassName="text-xs px-3.5 py-2"
              items={items}
            />
          );
        })()}

        {/* Tab Content */}
        {loading ? (
          <div className="h-56 animate-pulse rounded-3xl bg-slate-200 dark:bg-slate-800" />
        ) : tab === 'stats' ? (
          <div className="space-y-6">
            <StudyTrendAndCourses
              recent10={stats.recent10}
              courseStats={stats.courseStats}
              courseTerm={courseTerm}
              emptyCoursesText={`Chưa có ${courseTerm} nào được thống kê.`}
              emptyChartAction={
                <Link to="/courses" className="mt-2 text-xs font-bold text-indigo-600 underline">
                  Làm thử một bộ đề ngay
                </Link>
              }
            />

            {(weaknessAnalysis.weakCourses.length > 0 ||
              weaknessAnalysis.weakQuizzes.length > 0) && (
              <section className="hnue-glass-surface hnue-spotlight-card min-w-0 overflow-hidden rounded-3xl border border-rose-200/85 bg-gradient-to-br from-rose-50/60 via-white to-amber-50/50 p-5 shadow-xs sm:p-6 dark:border-rose-900/50 dark:from-rose-950/25 dark:via-slate-900 dark:to-amber-950/20">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                      <Target className="h-4 w-4 shrink-0 text-rose-500" />
                      Phân tích điểm yếu theo {courseTermTitle} &amp; Bộ đề
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Ưu tiên ôn lại các {courseTerm} có tỷ lệ đúng &lt; 65% hoặc đang tồn đọng nhiều câu sai nhất
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  {weaknessAnalysis.weakCourses.length > 0 && (
                    <div className="min-w-0 space-y-2.5">
                      <div className="text-[11px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                        {courseTermTitle} cần củng cố
                      </div>
                      {weaknessAnalysis.weakCourses.map((c) => {
                        const wrongCount = c.wrongItemsList.length;
                        return (
                          <div
                            key={c.key}
                            className="flex flex-col items-stretch justify-between gap-2 rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2.5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900/90"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                                {c.code} — {c.name}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Tỷ lệ đúng:{' '}
                                <strong
                                  className={
                                    c.accuracy < 65
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                  }
                                >
                                  {c.accuracy}%
                                </strong>
                                {wrongCount > 0 ? ` • ${wrongCount} câu sai tồn đọng` : ''}
                              </p>
                            </div>
                            {wrongCount > 0 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setWrongCourseFilter(c.key);
                                  setTab('mistakes');
                                  setPracticingWrongItems(c.wrongItemsList);
                                }}
                                className="inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-rose-700"
                              >
                                <RotateCcw className="h-3 w-3 shrink-0" />
                                Ôn ngay {wrongCount} câu yếu
                              </button>
                            ) : (
                              <Link
                                to="/courses"
                                className="inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-xl border border-slate-200 px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                              >
                                Luyện thêm
                              </Link>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {weaknessAnalysis.weakQuizzes.length > 0 && (
                    <div className="min-w-0 space-y-2.5">
                      <div className="text-[11px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                        Bộ đề nhiều câu sai nhất
                      </div>
                      {weaknessAnalysis.weakQuizzes.map((qz) => (
                        <div
                          key={qz.quizId}
                          className="flex flex-col items-stretch justify-between gap-2 rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2.5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900/90"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                              {qz.title}
                            </p>
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {qz.courseName} •{' '}
                              <strong className="text-rose-600 dark:text-rose-400">
                                {qz.items.length} câu sai
                              </strong>
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setTab('mistakes');
                              setPracticingWrongItems(qz.items);
                            }}
                            className="inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-amber-600"
                          >
                            <RotateCcw className="h-3 w-3 shrink-0" />
                            Ôn ngay {qz.items.length} câu yếu
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}
            <ActivityHeatmap data={streakHeatmap} />
            <BadgesSection
              badges={userBadges}
              equippedBadgeId={profile?.equipped_badge_id}
              equippingBadgeId={equippingBadgeId}
              canEquip={!isGuestMode && Boolean(user)}
              onToggleEquipBadge={(id) => void handleToggleEquipBadge(id)}
            />
          </div>
        ) : tab === 'drafts' ? (
          <div className="grid gap-4 md:grid-cols-2">
            {scopedDrafts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 md:col-span-2 dark:border-slate-800 dark:bg-slate-900">
                <PlayCircle className="mx-auto mb-2 h-8 w-8 text-indigo-400" />
                Bạn không có bộ đề nào đang làm dở{profileScope === 'track' ? ` trong ${brand.name}` : ''}. Khi thoát giữa chừng lúc làm bài, tiến độ sẽ tự động lưu tại đây (đồng bộ xuyên thiết bị khi đã đăng nhập).
              </div>
            ) : (
              scopedDrafts.map((d, draftIdx) => {
                const pct =
                  d.totalQuestions > 0
                    ? Math.min(100, Math.round((d.answeredCount / d.totalQuestions) * 100))
                    : 0;
                return (
                  <div
                    key={d.quizId}
                    style={{ '--stagger-i': draftIdx } as React.CSSProperties}
                    className="hnue-glass-card hnue-spotlight-card hnue-stagger-in flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200 bg-white/95 p-5 dark:border-slate-800 dark:bg-slate-900/95"
                  >
                    <div>
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-lg px-2.5 py-0.5 text-[11px] font-semibold ${
                              getCourseColor(d.courseCode).badge
                            }`}
                          >
                            {d.courseName || d.courseCode || `${courseTermTitle} chung`}
                          </span>
                          <span
                            className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                              d.mode === 'exam'
                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            }`}
                          >
                            {d.mode === 'exam' ? 'Thi thử' : 'Ôn tập'}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] whitespace-nowrap text-slate-400 dark:text-slate-500">
                          <Clock className="h-3 w-3 shrink-0" />
                          {new Date(d.updatedAt).toLocaleString('vi-VN')}
                        </span>
                      </div>

                      <div className="flex items-start gap-3">
                        <CourseArtwork
                          code={d.courseCode}
                          name={d.courseName}
                          size="sm"
                          className="mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <h3 className="text-base font-bold leading-snug text-slate-900 dark:text-white">
                            {d.title}
                          </h3>
                          <div className="mt-2.5">
                            <div className="mb-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                              <span>
                                Đã làm{' '}
                                <strong className="text-slate-800 dark:text-slate-200">
                                  {d.answeredCount}/{d.totalQuestions}
                                </strong>{' '}
                                câu
                              </span>
                              <span className="font-bold text-indigo-600 dark:text-indigo-400">
                                {pct}%
                              </span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                              <div
                                className="h-full rounded-full bg-indigo-600 transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => void handleDeleteDraft(d.quizId)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-500 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Xóa nháp
                      </button>
                      <Link
                        to={`/quiz/${d.quizId}`}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700"
                      >
                        <PlayCircle className="h-3.5 w-3.5" /> Làm tiếp
                      </Link>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : tab === 'history' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setTab('stats')}
                className="inline-flex items-center gap-1.5 font-bold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Quay lại Thống kê chi tiết
              </button>
              <span className="font-extrabold text-slate-800 dark:text-slate-100">
                Lịch sử làm bài ({scopedAttempts.length})
              </span>
            </div>
            <DashboardHistoryTab
              attempts={scopedAttempts}
              hasMoreAttempts={hasMoreAttempts}
              loadingMoreAttempts={loadingMoreAttempts}
              onLoadMoreAttempts={() => void handleLoadMoreAttempts()}
              historyActionError={historyActionError}
              onDismissError={() => setHistoryActionError('')}
              confirmClearAllHistory={confirmClearAllHistory}
              onToggleConfirmClearAll={setConfirmClearAllHistory}
              clearingAllHistory={clearingAllHistory}
              onClearAllHistory={() => void handleClearAllHistory()}
              confirmDeleteAttemptId={confirmDeleteAttemptId}
              onSelectConfirmDelete={setConfirmDeleteAttemptId}
              deletingAttemptId={deletingAttemptId}
              onDeleteAttempt={(a) => void handleDeleteAttempt(a)}
              onOpenOmrPreview={(a) => void handleOpenOmrPreview(a)}
              onOpenReview={setReviewAttempt}
            />
          </div>
        ) : tab === 'mistakes' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setTab('stats')}
                className="inline-flex items-center gap-1.5 font-bold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Quay lại Thống kê chi tiết
              </button>
              <span className="font-extrabold text-amber-600 dark:text-amber-400">
                Ngân hàng câu sai ({scopedWrongItems.length})
              </span>
            </div>
            <DashboardMistakesTab
            wrongItems={scopedWrongItems}
            courseTerm={courseTerm}
            filteredWrongItems={filteredWrongItems}
            wrongPracticePool={wrongPracticePool}
            wrongCourseOptions={wrongCourseOptions}
            wrongCourseFilter={wrongCourseFilter}
            onChangeWrongCourseFilter={setWrongCourseFilter}
            wrongPracticeLimit={wrongPracticeLimit}
            onChangeWrongPracticeLimit={setWrongPracticeLimit}
            practicingWrongItems={practicingWrongItems}
            onStartPracticingWrong={setPracticingWrongItems}
            onClosePracticingWrong={() => setPracticingWrongItems(null)}
            onMasteredWrongQuestion={handleMasteredWrongQuestion}
            onCreateQuizFromWrongBank={handleCreateQuizFromWrongBank}
            wrongPrintMenuRef={wrongPrintMenuRef}
            showWrongPrintMenu={showWrongPrintMenu}
            onToggleWrongPrintMenu={() => setShowWrongPrintMenu((v) => !v)}
            preparingWrongPrint={preparingWrongPrint}
            onPrintWrongBank={(includeAnswers) => void handlePrintWrongBank(includeAnswers)}
            revealedIds={revealedIds}
            onRevealMcq={(qId, idx) => setRevealedIds((prev) => ({ ...prev, [qId]: idx }))}
            revealedTfIds={revealedTfIds}
            onRevealTf={(qId) => setRevealedTfIds((prev) => ({ ...prev, [qId]: true }))}
            revealedShortIds={revealedShortIds}
            onRevealShort={(qId) => setRevealedShortIds((prev) => ({ ...prev, [qId]: true }))}
          />
          </div>
        ) : tab === 'saved' ? (
          <div className="space-y-4">
            <div className="hnue-glass-surface flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white/95 p-2 dark:border-slate-800 dark:bg-slate-900/95">
              <button
                type="button"
                onClick={() => setSavedSubTab('quizzes')}
                className={`hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
                  savedSubTab === 'quizzes'
                    ? 'hnue-tab-active bg-amber-500 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Bookmark className="h-3.5 w-3.5" /> Bộ đề đã lưu ({scopedBookmarkedQuizzes.length})
              </button>
              <button
                type="button"
                onClick={() => setSavedSubTab('questions')}
                className={`hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
                  savedSubTab === 'questions'
                    ? 'hnue-tab-active bg-indigo-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" /> Câu hỏi học thuộc ({scopedBookmarkedQuestions.length})
              </button>
            </div>

            {savedSubTab === 'questions' ? (
              <SavedQuestionsPanel
                items={scopedBookmarkedQuestions}
                courseTerm={courseTerm}
                onRemoveBookmark={handleRemoveBookmarkedQuestion}
              />
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {scopedBookmarkedQuizzes.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 md:col-span-2 dark:border-slate-800 dark:bg-slate-900">
                    <Bookmark className="mx-auto mb-2 h-8 w-8 text-amber-400" />
                    Bạn chưa lưu bộ đề nào{profileScope === 'track' ? ` trong ${brand.name}` : ''}. Hãy bấm biểu tượng Bookmark trên thẻ đề để lưu lại ôn tập sau!
                  </div>
                ) : (
              scopedBookmarkedQuizzes.map((q, savedIdx) => {
                const isFeatured = Boolean(q.is_author_featured && !q.is_archived);
                const shortSchool = formatShortSchoolName(q.course?.school);
                const progress = progressByQuiz[q.id];
                const hasDone = Boolean(progress?.userAttempts);
                return (
                  <div
                    key={q.id}
                    style={{ '--stagger-i': savedIdx } as React.CSSProperties}
                    className={`hnue-glass-card hnue-spotlight-card hnue-stagger-in flex min-w-0 flex-col justify-between rounded-2xl border p-5 ${
                      isFeatured
                        ? 'border-rose-400 bg-gradient-to-b from-rose-50/45 via-white to-white ring-2 ring-rose-300/75 shadow-xs dark:border-orange-500/80 dark:bg-slate-900 dark:bg-none dark:ring-orange-700/50 love:border-pink-500 love:ring-pink-300/80'
                        : hasDone
                          ? 'border-emerald-300/85 bg-gradient-to-b from-emerald-50/35 via-white to-white dark:border-emerald-800/70 dark:bg-slate-900 dark:bg-none'
                          : 'border-slate-200 bg-white/95 dark:border-slate-800 dark:bg-slate-900/95'
                    }`}
                  >
                    <div>
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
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
                          {isFeatured && (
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
                          <h3 className="text-base font-bold leading-snug text-slate-900 dark:text-white">
                            {q.title}
                          </h3>
                          {(() => {
                            const cleanDesc = parseQuizDescription(q.description).cleanDescription;
                            return cleanDesc ? (
                              <div className="mt-1.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                                <MathChemRenderer content={cleanDesc} />
                              </div>
                            ) : null;
                          })()}
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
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
                        {(q.rating_count ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-amber-600 dark:text-amber-400">
                            <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />
                            {Number(q.rating_avg).toFixed(1)} ({q.rating_count})
                          </span>
                        )}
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
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleRemoveBookmark(q.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-amber-700 transition hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300"
                        >
                          <Bookmark className="h-3 w-3 shrink-0 fill-amber-500 dark:fill-amber-400" />
                          Bỏ lưu
                        </button>
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <QuizAttemptedBadge progress={progress} />
                          <Link
                            to={`/quiz/${q.id}`}
                            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-white hover:bg-indigo-700"
                          >
                            {hasDone ? (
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
                  </div>
                );
              })
            )}
              </div>
            )}
          </div>
        ) : (
          <DashboardMyQuizzesTab
            myQuizzes={scopedMyQuizzes}
            courseTerm={courseTerm}
            progressByQuiz={progressByQuiz}
            togglingArchiveQuizId={togglingArchiveQuizId}
            onToggleArchiveQuiz={(q) => void handleToggleArchiveQuiz(q)}
            togglingFeaturedQuizId={togglingFeaturedQuizId}
            onToggleFeaturedQuiz={(q) => void handleToggleFeaturedQuiz(q)}
            changingVisibilityQuizId={changingVisibilityQuizId}
            onChangeQuizVisibility={(q, v) => void handleChangeQuizVisibility(q, v)}
            visibilityNotice={visibilityNotice}
            onDismissVisibilityNotice={() => setVisibilityNotice(null)}
            onBulkUpdateQuizzes={handleBulkUpdateQuizzes}
            onBulkDeleteQuizzes={handleBulkDeleteQuizzes}
          />
        )}
      </div>

      {/* Dedicated Printable Wrong Bank Exam Sheet */}
      {wrongPracticePool.length > 0 && (
        <div
          className={`print-exam-sheet ${isWrongPrintEnglish ? 'cambridge-exam' : ''} ${
            preparingWrongPrint
              ? 'fixed top-0 -left-[9999px] opacity-0 pointer-events-none print:static print:left-0 print:opacity-100 print:block'
              : 'hidden print:block'
          }`}
        >
          <header className="mb-5 grid grid-cols-2 items-start gap-6 border-b-2 border-black pb-3">
            <div className="flex items-start gap-3 text-left">
              <img
                src={`${import.meta.env.BASE_URL}${getBrandConfig(resolveEffectiveStudyTrack()).logoFile}`}
                alt={getBrandConfig(resolveEffectiveStudyTrack()).name}
                className="h-10 w-10 shrink-0 rounded-lg border border-slate-300 object-cover"
              />
              <div className="min-w-0 flex-1">
                <h1 className="cambridge-title text-[14pt] font-bold uppercase leading-snug text-balance">
                  {(selectedWrongCourseOption
                    ? `TỔNG HỢP CÂU HAY SAI — ${selectedWrongCourseOption.label}`
                    : 'TỔNG HỢP CÂU HAY SAI'
                  ).normalize('NFC')}
                </h1>
                <div className="cambridge-label mt-1 text-[11pt]">
                  <span className="font-bold">Ngân hàng câu sai</span> • Số lượng:{' '}
                  <strong>{wrongPracticePool.length} câu</strong>
                </div>
              </div>
            </div>

            <div className="text-center">
              <div className="cambridge-title font-bold uppercase leading-snug">
                {(isThpt
                  ? 'THPT QUIZ • ÔN THI THPT QUỐC GIA'
                  : isEnglish
                    ? 'ENG QUIZ • ÔN THI TIẾNG ANH QUỐC TẾ'
                    : 'HNUE QUIZ • ÔN THI CỘNG ĐỒNG'
                ).normalize('NFC')}
              </div>
              <div className="cambridge-label mt-0.5 text-[11pt]">
                Người ôn:{' '}
                <strong>
                  {(
                    (!isGuestMode && profile?.full_name?.trim()) ||
                    (!isGuestMode && user?.email?.split('@')[0]) ||
                    `Thành viên ${brand.name}`
                  ).normalize('NFC')}
                </strong>
              </div>
              <div className="cambridge-label mt-0.5 text-[11pt] italic">
                Ngày xuất: {new Date().toLocaleDateString('vi-VN')}
              </div>
            </div>
          </header>

          <div className="space-y-4">
            {wrongPracticePool.map((item, idx) => {
              const q = item.question;
              const trimmedPassage = q.passage?.trim() || '';
              const prevPassage =
                idx > 0 ? wrongPracticePool[idx - 1].question.passage?.trim() || '' : '';
              const showPassageHeader = Boolean(trimmedPassage) && trimmedPassage !== prevPassage;
              const passageRange = showPassageHeader
                ? getWrongPassageRange(wrongPracticePool, idx, trimmedPassage)
                : null;
              const isShortOrMedium =
                trimmedPassage.length <= 2600 && trimmedPassage.split('\n').length <= 35;

              return (
                <React.Fragment key={`print-wrong-${q.id}`}>
                  {showPassageHeader && passageRange && (
                    <div
                      className={`mb-2 border border-black p-3 ${
                        isShortOrMedium ? 'print:break-inside-avoid' : ''
                      }`}
                    >
                      <div className="cambridge-label mb-1 font-bold">
                        Đoạn văn / Dữ kiện tham khảo (
                        {passageRange.startNum === passageRange.endNum
                          ? `dùng cho Câu ${passageRange.startNum}`
                          : `dùng cho Câu ${passageRange.startNum} – Câu ${passageRange.endNum}`}
                        ):
                      </div>
                      <div className="cambridge-reading">
                        <MathChemRenderer content={trimmedPassage} />
                      </div>
                    </div>
                  )}

                  <div className={isTrueFalseQuestion(q) && q.options.length >= 6 ? undefined : 'print:break-inside-avoid'}>
                    <div className="mb-1.5 print:break-inside-avoid print:break-after-avoid">
                      <strong className="cambridge-label mr-1.5">Câu {idx + 1}:</strong>
                      <MathChemRenderer
                        content={q.content}
                        inline
                        className="cambridge-question-text"
                      />
                    </div>
                    {isShortAnswerQuestion(q) ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2 pl-4 text-[10.5pt]">
                        <span className="cambridge-label font-bold">Đáp án:</span>
                        <div className="inline-flex items-center gap-1" aria-hidden="true">
                          {Array.from({ length: 4 }, (_, boxIdx) => (
                            <span
                              key={boxIdx}
                              className="inline-block h-6 w-6 border border-black"
                            />
                          ))}
                        </div>
                        {(getNormalizedShortAnswers(q)[0]?.length ?? 0) > 4 && (
                          <span
                            aria-hidden="true"
                            className="inline-block min-w-[72px] border-b border-dotted border-black pb-0.5"
                          />
                        )}
                      </div>
                    ) : isTrueFalseQuestion(q) ? (
                      <div className="mt-1.5 space-y-1.5 pl-4 text-[10.5pt]">
                        {q.options.map((opt, optIdx) => (
                          <div
                            key={optIdx}
                            className="flex items-start gap-2 print:break-inside-avoid"
                          >
                            <span
                              aria-hidden="true"
                              className="mt-[3px] inline-block h-3.5 w-3.5 shrink-0 border border-black"
                            />
                            <strong className="shrink-0">{getTrueFalseSubLabel(optIdx)})</strong>
                            <div className="min-w-0 flex-1">
                              <MathChemRenderer content={opt} inline />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : isDropdownMatchQuestion(q) ? (
                      (() => {
                        const matchItems = getNormalizedMatchItems(q);
                        const { bank } = buildDropdownPrintBank(matchItems);
                        return (
                          <div className="mt-1.5 space-y-2 pl-4 text-[10.5pt]">
                            <div className="space-y-1">
                              {matchItems.map((mItem, mIdx) => (
                                <div key={mIdx} className="flex items-start gap-2">
                                  <strong className="shrink-0">
                                    {String.fromCharCode(97 + mIdx)})
                                  </strong>
                                  <div className="min-w-0 flex-1">
                                    <MathChemRenderer content={mItem.label} inline />
                                  </div>
                                </div>
                              ))}
                            </div>
                            {bank.length > 0 && (
                              <div className="rounded border border-black/40 px-2.5 py-1.5 text-[10pt]">
                                <strong>Ngân hàng lựa chọn:</strong>{' '}
                                {bank.map((choiceText, bIdx) => (
                                  <span key={bIdx} className="mr-3 inline-block">
                                    <strong>{bIdx + 1}.</strong>{' '}
                                    <MathChemRenderer content={choiceText} inline />
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })()
                    ) : isMultiSelectQuestion(q) ? (
                      <div className="grid grid-cols-2 gap-x-6 gap-y-1 pl-4">
                        {q.options.map((opt, optIdx) => (
                          <div
                            key={optIdx}
                            className={`cambridge-option flex gap-1.5 ${
                              shouldCenterPrintOption(opt) ? 'items-center' : 'items-start'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className="mt-[3px] inline-block h-3.5 w-3.5 shrink-0 border border-black"
                            />
                            <strong className="shrink-0">{String.fromCharCode(65 + optIdx)}.</strong>
                            <div className="min-w-0 flex-1">
                              <MathChemRenderer content={opt} inline />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-x-6 gap-y-1 pl-4">
                        {q.options.map((opt, optIdx) => (
                          <div
                            key={optIdx}
                            className={`cambridge-option flex gap-1.5 ${
                              shouldCenterPrintOption(opt) ? 'items-center' : 'items-start'
                            }`}
                          >
                            <strong className="shrink-0">{String.fromCharCode(65 + optIdx)}.</strong>
                            <div className="min-w-0 flex-1">
                              <MathChemRenderer content={opt} inline />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </React.Fragment>
              );
            })}
          </div>

          <div className="mt-8 text-center print:break-inside-avoid">
            <div className="cambridge-label font-bold">--- HẾT ---</div>
            <p className="mt-1 italic">
              Tổng hợp từ Ngân hàng câu sai trên {brand.name} • Chúc bạn ôn tập hiệu quả!
            </p>
          </div>

          {wrongPrintIncludeAnswers && (
            <section className="print:break-before-page pt-2">
              <h2 className="cambridge-title mb-3 border-b border-black pb-1.5 text-center text-[13pt] font-bold uppercase">
                Đáp án &amp; Hướng dẫn giải chi tiết —{' '}
                {(selectedWrongCourseOption
                  ? `Ngân hàng câu sai (${selectedWrongCourseOption.label})`
                  : 'Ngân hàng câu sai'
                ).normalize('NFC')}
              </h2>

              <div className="cambridge-label mb-5 grid grid-cols-4 gap-1.5 border border-black p-2.5 text-[10.5pt]">
                {wrongPracticePool.map((item, idx) => (
                  <div key={`key-wrong-${item.question.id}`}>
                    <strong>Câu {idx + 1}:</strong>{' '}
                    {isTrueFalseQuestion(item.question)
                      ? formatTrueFalseKeySummary(item.question, true)
                      : isShortAnswerQuestion(item.question)
                        ? formatShortAnswerKey(item.question, false)
                        : isMultiSelectQuestion(item.question)
                          ? getNormalizedCorrectIndices(item.question)
                              .map((i) => String.fromCharCode(65 + i))
                              .join(', ')
                          : isDropdownMatchQuestion(item.question)
                            ? buildDropdownPrintBank(getNormalizedMatchItems(item.question))
                                .compactSummary
                            : String.fromCharCode(65 + item.question.correct_index)}
                  </div>
                ))}
              </div>

              <div className="space-y-3">
                {wrongPracticePool.map((item, idx) => {
                  const q = item.question;
                  const isTf = isTrueFalseQuestion(q);
                  const isShort = isShortAnswerQuestion(q);
                  const isMulti = isMultiSelectQuestion(q);
                  const isDropdown = isDropdownMatchQuestion(q);
                  return (
                    <div key={`exp-wrong-${q.id}`} className="print:break-inside-avoid">
                      <div>
                        <strong className="cambridge-label">
                          Câu {idx + 1} — Đáp án đúng:{' '}
                          {isTf
                            ? formatTrueFalseKeySummary(q, false)
                            : isShort
                              ? formatShortAnswerKey(q, true)
                              : isMulti
                                ? getNormalizedCorrectIndices(q)
                                    .map((i) => String.fromCharCode(65 + i))
                                    .join(', ')
                                : isDropdown
                                  ? ''
                                  : `${String.fromCharCode(65 + q.correct_index)}.`}
                        </strong>{' '}
                        {isDropdown ? (
                          <MathChemRenderer
                            content={buildDropdownPrintBank(getNormalizedMatchItems(q)).answerSummary}
                            inline
                            className="cambridge-option"
                          />
                        ) : (
                          !isTf &&
                          !isShort &&
                          !isMulti && (
                            <MathChemRenderer
                              content={q.options[q.correct_index] || ''}
                              inline
                              className="cambridge-option"
                            />
                          )
                        )}
                      </div>
                      {q.explanation?.trim() && (
                        <div className="cambridge-explanation pl-4">
                          <span className="cambridge-label italic underline">Giải thích:</span>{' '}
                          <MathChemRenderer content={q.explanation} inline />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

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

      <AttemptReviewModal
        attempt={reviewAttempt}
        isGuestMode={isGuestMode}
        onClose={() => setReviewAttempt(null)}
      />

      {omrPreviewAttempt && (
        <div
          className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 print:hidden"
          onClick={() => setOmrPreviewAttempt(null)}
        >
          <div
            className="hnue-liquid-modal flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                  Ảnh phiếu OMR — {omrPreviewAttempt.quiz?.title || 'Bộ đề trắc nghiệm'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {Number(omrPreviewAttempt.score).toFixed(2)}/10 ({omrPreviewAttempt.correct_count}/
                  {omrPreviewAttempt.total_questions} câu) •{' '}
                  {new Date(omrPreviewAttempt.completed_at).toLocaleString('vi-VN')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOmrPreviewAttempt(null)}
                aria-label="Đóng xem ảnh phiếu"
                className="rounded-xl p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto bg-slate-100 p-4 dark:bg-slate-950">
              {loadingOmrPreview ? (
                <div className="flex min-h-[260px] flex-col items-center justify-center gap-2 text-xs font-medium text-slate-500">
                  <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
                  Đang tải ảnh phiếu riêng tư...
                </div>
              ) : omrPreviewError ? (
                <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
                  <AlertTriangle className="h-6 w-6" />
                  {omrPreviewError}
                </div>
              ) : omrPreviewUrl ? (
                <img
                  src={omrPreviewUrl}
                  alt="Ảnh phiếu tô OMR đã lưu"
                  className="mx-auto max-h-[75vh] w-auto rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800"
                />
              ) : null}
            </div>
          </div>
        </div>
      )}
      <AppReviewsModal
        open={appReviewsOpen}
        onClose={() => setAppReviewsOpen(false)}
      />
      <QuizWrappedModal
        open={wrappedOpen}
        onClose={() => setWrappedOpen(false)}
        displayName={displayName}
        affiliation={formatProfileAffiliation(profile) || 'Sinh viên'}
        rankLabel={isGuestMode ? 'Khách ôn thi' : `${stats.totalAttempts} lượt luyện tập`}
        avatarUrl={profile?.avatar_url}
        attempts={attempts}
        myQuizzes={myQuizzes}
        isGoldChampionUnlocked={Boolean(
          myRankReward?.isTop3WeekAny ||
            myRankReward?.isTop3MonthAny ||
            streakHeatmap.bestStreak >= 14,
        )}
      />
    </>
  );
};
