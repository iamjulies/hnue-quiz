import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Beaker,
  BookOpen,
  Flower2,
  Heart,
  Keyboard,
  Leaf,
  Moon,
  Pin,
  PlayCircle,
  Search,
  Sparkles,
  Star,
  Sun,
  Sunrise,
  Swords,
  Users,
  Wand2,
  Waves,
  X,
} from 'lucide-react';
import { fetchFromR2Cdn, queryPublicWithFallback } from '../lib/supabase';
import {
  fetchLiveQuizCounts,
  isCfPrimaryActive,
  LIVE_QUIZ_COUNTS_CACHE_KEY,
  type LiveQuizCountsPayload,
} from '../lib/cfDataApi';
import { cfRealtime } from '../lib/cfRealtime';
import {
  SemanticSearchPanel,
  useSemanticSearch,
} from '../components/SemanticSearchPanel';
import { useAuth } from '../lib/auth';
import { usePinnedCourses } from '../lib/pinnedCourses';
import { useTheme } from '../lib/theme';
import { parseQuizDescription } from '../lib/quizReferenceNote';
import { getCached, invalidateCache, loadSWR, setCached } from '../lib/cache';
import {
  fetchMyUnlockedCollectionIdList,
  fetchPaidCollectionUnlockCounts,
  getUserCollectionUnlocksCacheKey,
  PAID_COLLECTION_COUNTS_CACHE_KEY,
  PAID_COLLECTION_COUNTS_CACHE_TTL_MS,
} from '../lib/collectionOrders';
import {
  buildPaidCollectionInfoMap,
  COLLECTIONS_CHANGED_EVENT,
  fetchPublicCollections,
  PUBLIC_COLLECTIONS_CACHE_KEY,
  PUBLIC_COLLECTIONS_CACHE_TTL_MS,
} from '../lib/quizCollections';
import { applyQuizHypeState, canQuizBeHyped, toggleQuizAuthorHype } from '../lib/quizHype';
import {
  BOOKMARKS_CHANGED_EVENT,
  fetchBookmarkIds,
  getBookmarkCacheKey,
  toggleQuizBookmark,
} from '../lib/bookmarks';
import {
  COURSE_FILTER_TABS,
  COURSE_MATERIAL_COUNTS_CACHE_KEY,
  COURSE_MATERIAL_COUNTS_CACHE_TTL_MS,
  COURSES_CACHE_KEY,
  COURSES_CACHE_TTL_MS,
  fetchAllCourses,
  fetchCourseMaterialCounts,
  filterVisibleCourses,
  getCourseMaterialCount,
  sortCoursesByMaterials,
  type CourseMaterialCountsMap,
} from '../lib/courses';
import { usePageMeta } from '../lib/pageMeta';
import { matchesStudyTrackCourse, useStudyTrack } from '../lib/studyTrack';
import { GUEST_SYNCED_EVENT } from '../lib/guestStorage';
import {
  fetchDailyContent,
  getCachedDailyContent,
  type DailyContentPayload,
} from '../lib/dailyContent';
import { fetchUserQuizDraftSummaries, type QuizDraftSummary } from '../lib/quizDrafts';
import { aggregateRatingsByQuiz } from '../lib/ratings';
import { getQuestionMaxWeight } from '../lib/scoring';
import {
  fetchUserQuizProgress,
  getUserQuizProgressCacheKey,
  type UserQuizProgress,
} from '../lib/userQuizProgress';
import { normalizeVietnamese } from '../lib/vietnamese';
import { searchPublicProfiles, type PublicProfileSearchItem } from '../lib/profile';
import type { Course, QuestionType, Quiz, QuizCollection } from '../types/database';
import { CollectionPurchaseModal } from '../components/CollectionPurchaseModal';
import { CourseCard } from '../components/CourseCard';
import { GlassCardSkeleton } from '../components/GlassCardSkeleton';
import { HeroMiniQuizCard } from '../components/home/HeroMiniQuizCard';
import { ExamTrapFlashcardsSection } from '../components/home/ExamTrapFlashcardsSection';
import { CommunityReviewsStrip } from '../components/home/CommunityReviewsStrip';
import { ThptCountdownBanner } from '../components/home/ThptCountdownBanner';
import { QuizCard, QuizCardSkeleton, type QuizCardItem } from '../components/QuizCard';
import { StudyTrackSwitch } from '../components/StudyTrackSwitch';
import { UserAvatar } from '../components/UserAvatar';
import { InstallPwaButton } from '../components/InstallPwaButton';
import { AppReviewsModal } from '../components/AppReviewsModal';
import { TetFortuneModal } from '../components/TetFortuneModal';
import {
  TetEnvelopeIcon,
  TetMinimalBlossomBranch,
  TetMinimalLantern,
} from '../components/TetDecor';
import { getTet2027Countdown } from '../lib/tetSeason';
import {
  GutsDoodleScribble,
  GutsLightningDoodle,
  GutsPadlockDoodle,
  GutsPaintDripsSvg,
  GutsPaperclip,
  GutsSafetyPin,
  GutsSilverChain,
  GutsSparkleStar,
  GutsTornPaperEdge,
  GutsWashiTape,
} from '../components/GutsDecor';
import {
  GirlInLoveDaisy,
  GirlInLoveMoonStars,
  GirlInLovePinkBow,
  GirlInLoveWashiTape,
} from '../components/GirlInLoveDecor';

const HOME_QUIZZES_CACHE_KEY = 'quizzes:home:v3';

export const HomePage: React.FC = () => {
  const { user, profile } = useAuth();
  const { studyTrack, isThpt, isEnglish, brand } = useStudyTrack(profile?.school);
  usePageMeta(brand.defaultTitle, brand.defaultDescription);
  const { pinnedIds, isPinned, togglePin } = usePinnedCourses(user?.id);
  const [appReviewsOpen, setAppReviewsOpen] = useState(false);
  const [tetFortuneOpen, setTetFortuneOpen] = useState(false);
  const tetCountdown = useMemo(() => getTet2027Countdown(), []);
  const { theme } = useTheme();
  const isLoveTheme = theme === 'girl_in_love';
  const isSourTheme = theme === 'sour';
  const isGutsTheme = theme === 'guts';
  const isZTheme = theme === 'z';
  const isCtrlTheme = theme === 'ctrl';
  const isSosTheme = theme === 'sos';
  const isPetalTheme = theme === 'petal';
  const isChristmasTheme = theme === 'christmas';
  const isTetTheme = theme === 'tet';
  const isLightEraHero = isLoveTheme || isSourTheme || isZTheme || isCtrlTheme;
  const isStandardTheme = theme === 'light' || theme === 'dark';
  const isThptStandardHero = isThpt && isStandardTheme;
  const isEnglishStandardHero = isEnglish && isStandardTheme;
  const eraQuoteIndex = useMemo(() => Math.floor(Date.now() / 60_000) % 2, []);
  const sourDiaryQuote =
    eraQuoteIndex === 0
      ? 'golden years • do you have the guts to pass this exam?'
      : 'enjoy your youth • nhưng nhớ ôn đề nhé';
  const gutsDiaryQuote = 'bad idea right? – đi ngủ khi chưa làm xong đề!';
  const zDiaryQuote =
    eraQuoteIndex === 0
      ? 'sweet november • cứ thong thả ôn từng chương'
      : 'babylon mist • tập trung và giữ nhịp riêng';
  const ctrlDiaryQuote =
    eraQuoteIndex === 0
      ? '20 something • take control of your finals'
      : 'ctrl + s kiến thức • giữ vững phong độ nhé';
  const sosDiaryQuote = `... --- ... • vượt sóng đề thi cùng ${brand.name}`;
  const christmasDiaryQuote =
    eraQuoteIndex === 0
      ? 'cozy winter nights • chúc bạn mùa thi thật ấm áp & rực rỡ'
      : 'noel ’26 • ôn thật chắc tay để đón Giáng Sinh trọn vẹn';
  const tetDiaryQuote =
    eraQuoteIndex === 0
      ? 'xuân Đinh Mùi • khai bút đầu năm, ôn chắc tay để cả năm hanh thông'
      : 'tết ’27 • chúc bạn vạn sự như ý, điểm số rực rỡ như hoa mai hoa đào';
  const progressCacheKey = getUserQuizProgressCacheKey(user?.id);
  const initialCoursesCache = getCached<Course[]>(COURSES_CACHE_KEY, COURSES_CACHE_TTL_MS, {
    persist: true,
  });
  const initialCountsCache = getCached<CourseMaterialCountsMap>(
    COURSE_MATERIAL_COUNTS_CACHE_KEY,
    COURSE_MATERIAL_COUNTS_CACHE_TTL_MS,
    { persist: true },
  );
  const initialQuizzesCache = getCached<QuizCardItem[]>(HOME_QUIZZES_CACHE_KEY, 25 * 1000, {
    persist: true,
  });
  const initialBookmarkCache = getCached<string[]>(getBookmarkCacheKey(user?.id));
  const initialProgressCache = getCached<Record<string, UserQuizProgress>>(progressCacheKey);

  const [courses, setCourses] = useState<Course[]>(() =>
    initialCoursesCache ? filterVisibleCourses(initialCoursesCache.data) : [],
  );
  const [materialCounts, setMaterialCounts] = useState<CourseMaterialCountsMap>(
    () => initialCountsCache?.data ?? {},
  );
  const [quizzes, setQuizzes] = useState<QuizCardItem[]>(() => initialQuizzesCache?.data ?? []);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(
    () => new Set(initialBookmarkCache?.data ?? []),
  );
  const [progressByQuiz, setProgressByQuiz] = useState<Record<string, UserQuizProgress>>(
    () => initialProgressCache?.data ?? {},
  );
  const [selectedCategory, setSelectedCategory] = useState<string>('Tất cả');
  const [showAllCourses, setShowAllCourses] = useState(false);
  const [showEmptyCourses, setShowEmptyCourses] = useState(false);

  useEffect(() => {
    setSelectedCategory('Tất cả');
    setShowAllCourses(false);
  }, [studyTrack]);
  const [search, setSearch] = useState('');
  const [aiSearchMode, setAiSearchMode] = useState(false);
  const semanticSearch = useSemanticSearch(search, aiSearchMode, 'all', 12);
  const [loading, setLoading] = useState<boolean>(() => !initialCoursesCache);
  const [loadingQuizzes, setLoadingQuizzes] = useState<boolean>(() => !initialQuizzesCache);
  const [publicCollections, setPublicCollections] = useState<QuizCollection[]>(
    () =>
      getCached<QuizCollection[]>(PUBLIC_COLLECTIONS_CACHE_KEY, PUBLIC_COLLECTIONS_CACHE_TTL_MS, {
        persist: true,
      })?.data ?? [],
  );
  const [unlockedCollectionIdList, setUnlockedCollectionIdList] = useState<string[]>(
    () =>
      (user?.id
        ? getCached<string[]>(getUserCollectionUnlocksCacheKey(user.id), 2 * 60 * 1000, {
            persist: true,
          })?.data
        : undefined) ?? [],
  );
  const [collectionOwnerCounts, setCollectionOwnerCounts] = useState<Record<string, number>>(
    () =>
      getCached<Record<string, number>>(
        PAID_COLLECTION_COUNTS_CACHE_KEY,
        PAID_COLLECTION_COUNTS_CACHE_TTL_MS,
        {
          persist: true,
        },
      )?.data ?? {},
  );
  const [unlockCollectionTarget, setUnlockCollectionTarget] = useState<QuizCollection | null>(null);
  const [dailyContent, setDailyContent] = useState<DailyContentPayload | null>(() =>
    getCachedDailyContent(studyTrack),
  );
  const [liveQuizCounts, setLiveQuizCounts] = useState<Record<string, number>>(
    () =>
      getCached<LiveQuizCountsPayload>(LIVE_QUIZ_COUNTS_CACHE_KEY, 5_000, {
        persist: false,
      })?.data?.counts ?? {},
  );
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    void loadSWR<LiveQuizCountsPayload>(
      LIVE_QUIZ_COUNTS_CACHE_KEY,
      fetchLiveQuizCounts,
      (payload) => {
        if (active && payload?.counts) setLiveQuizCounts(payload.counts);
      },
      { ttlMs: 5_000, isActive: () => active },
    );
    const unsub = isCfPrimaryActive()
      ? cfRealtime.subscribeLiveQuizCounts((evt) => {
          if (!active) return;
          const nextCounts = evt.counts ?? {};
          setLiveQuizCounts(nextCounts);
          setCached(LIVE_QUIZ_COUNTS_CACHE_KEY, {
            counts: nextCounts,
            totalOnline: evt.totalOnline,
            updatedAt: evt.updatedAt,
          });
        })
      : undefined;
    const pollTimer = window.setInterval(() => {
      if (!active || document.visibilityState !== 'visible') return;
      void fetchLiveQuizCounts().then((payload) => {
        if (!active) return;
        setLiveQuizCounts(payload.counts ?? {});
        setCached(LIVE_QUIZ_COUNTS_CACHE_KEY, payload);
      });
    }, 12_000);
    return () => {
      active = false;
      window.clearInterval(pollTimer);
      if (unsub) unsub();
    };
  }, []);

  useEffect(() => {
    let active = true;
    setDailyContent(getCachedDailyContent(studyTrack));
    void fetchDailyContent(studyTrack).then((payload) => {
      if (active) {
        setDailyContent(payload);
      }
    });
    return () => {
      active = false;
    };
  }, [studyTrack]);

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

  const [togglingHypeQuizId, setTogglingHypeQuizId] = useState<string | null>(null);

  const handleToggleHype = async (quiz: Quiz) => {
    if (togglingHypeQuizId || !user || quiz.author_id !== user.id) return;
    const nextFeatured = !Boolean(quiz.is_author_featured);
    if (nextFeatured && !canQuizBeHyped(quiz)) return;

    const previousQuizzes = quizzes;
    setTogglingHypeQuizId(quiz.id);
    setQuizzes((prev) => applyQuizHypeState(prev, quiz, nextFeatured));
    try {
      await toggleQuizAuthorHype(quiz, user.id);
    } catch {
      setQuizzes(previousQuizzes);
    } finally {
      setTogglingHypeQuizId(null);
    }
  };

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

  const [matchedProfiles, setMatchedProfiles] = useState<PublicProfileSearchItem[]>([]);
  const [searchingProfiles, setSearchingProfiles] = useState(false);

  useEffect(() => {
    const q = search.trim();
    if (q.length < 2) {
      setMatchedProfiles([]);
      setSearchingProfiles(false);
      return;
    }
    let active = true;
    setSearchingProfiles(true);
    const timer = window.setTimeout(() => {
      void searchPublicProfiles(q, 8)
        .then((rows) => {
          if (!active) return;
          setMatchedProfiles(rows);
        })
        .catch(() => {
          if (!active) return;
          setMatchedProfiles([]);
        })
        .finally(() => {
          if (active) setSearchingProfiles(false);
        });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [search]);

  const [inProgressDraft, setInProgressDraft] = useState<QuizDraftSummary | null>(null);

  useEffect(() => {
    if (!user?.id) {
      setInProgressDraft(null);
      return;
    }
    let active = true;
    void fetchUserQuizDraftSummaries(user.id).then((list) => {
      if (!active) return;
      setInProgressDraft(list[0] ?? null);
    });
    return () => {
      active = false;
    };
  }, [user?.id]);

  const [homeQuizSort, setHomeQuizSort] = useState<'popular' | 'newest'>('popular');

  const displayedHomeQuizzes = useMemo(() => {
    const activeQuizzes = quizzes.filter(
      (q) => !q.is_archived && matchesStudyTrackCourse(q.course, studyTrack),
    );
    const sorted = [...activeQuizzes].sort((a, b) => {
      if (homeQuizSort === 'popular') {
        const diff = (b.attempt_count ?? 0) - (a.attempt_count ?? 0);
        if (diff !== 0) return diff;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
    if (!normalizedSearch) return sorted.slice(0, 6);
    return sorted.filter((q) =>
      normalizeVietnamese(
        `${q.title} ${parseQuizDescription(q.description).cleanDescription} ${q.share_code} ${q.course?.name || ''} ${q.course?.code || ''} ${q.author?.full_name || ''}`,
      ).includes(normalizedSearch),
    );
  }, [quizzes, normalizedSearch, homeQuizSort, studyTrack]);

  useEffect(() => {
    let active = true;
    const isActive = () => active;

    void loadSWR<Course[]>(
      COURSES_CACHE_KEY,
      fetchAllCourses,
      (list) => setCourses(filterVisibleCourses(list)),
      {
        isActive,
        ttlMs: COURSES_CACHE_TTL_MS,
        persist: true,
        onLoading: (val) => setLoading(val),
      },
    );

    void loadSWR<CourseMaterialCountsMap>(
      COURSE_MATERIAL_COUNTS_CACHE_KEY,
      fetchCourseMaterialCounts,
      (map) => setMaterialCounts(map),
      { isActive, ttlMs: COURSE_MATERIAL_COUNTS_CACHE_TTL_MS, persist: true },
    );

    void loadSWR<QuizCollection[]>(
      PUBLIC_COLLECTIONS_CACHE_KEY,
      () => fetchPublicCollections(),
      (cols) => setPublicCollections(cols),
      { isActive, ttlMs: PUBLIC_COLLECTIONS_CACHE_TTL_MS, persist: true },
    );

    void loadSWR<Record<string, number>>(
      PAID_COLLECTION_COUNTS_CACHE_KEY,
      fetchPaidCollectionUnlockCounts,
      (map) => setCollectionOwnerCounts(map),
      { isActive, ttlMs: PAID_COLLECTION_COUNTS_CACHE_TTL_MS, persist: true },
    );

    if (user?.id) {
      void loadSWR<string[]>(
        getUserCollectionUnlocksCacheKey(user.id),
        () => fetchMyUnlockedCollectionIdList(user.id),
        (ids) => setUnlockedCollectionIdList(ids),
        { isActive, ttlMs: 2 * 60 * 1000, persist: true },
      );
    } else {
      setUnlockedCollectionIdList([]);
    }

    void loadSWR<QuizCardItem[]>(
      HOME_QUIZZES_CACHE_KEY,
      async () => {
        type RawHomeQuizRow = Quiz & {
          questions?: Array<{ question_type?: QuestionType | null }>;
          attempts?: Array<{ count: number }>;
        };
        let rawQuizzes: RawHomeQuizRow[] | null = null;
        const cdnQuizzes = await fetchFromR2Cdn<RawHomeQuizRow[]>('catalog/quizzes.json');
        const usedR2Cdn = Array.isArray(cdnQuizzes) && cdnQuizzes.length > 0;
        if (usedR2Cdn) {
          rawQuizzes = cdnQuizzes.filter((q) => !q.is_archived);
        } else {
          const { data, error } = await queryPublicWithFallback((client) =>
            client
              .from('quizzes')
              .select(
                '*, course:courses(*), author:profiles!quizzes_author_id_fkey(id, full_name, student_class, avatar_url), questions(question_type), attempts(count)',
              )
              .eq('visibility', 'public')
              .eq('is_archived', false)
              .order('is_official', { ascending: false })
              .order('created_at', { ascending: false })
              .limit(40),
          );

          if (error) throw error;
          rawQuizzes = (data as RawHomeQuizRow[]) ?? [];
        }
        const quizIds = rawQuizzes.slice(0, 40).map((q) => q.id);
        let ratingMap = new Map<string, { avg: number; count: number }>();
        if (!usedR2Cdn && quizIds.length > 0) {
          const { data: rData } = await queryPublicWithFallback((client) =>
            client
              .from('quiz_ratings')
              .select('quiz_id, rating')
              .in('quiz_id', quizIds),
          );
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
              }),
            0,
          );
          return {
            ...q,
            question_count: qRows.length,
            total_weight: totalWeight,
            attempt_count: q.attempt_count ?? q.attempts?.[0]?.count ?? 0,
            rating_avg: r?.avg ?? q.rating_avg ?? 0,
            rating_count: r?.count ?? q.rating_count ?? 0,
          };
        });
      },
      (mapped) => setQuizzes(mapped),
      {
        isActive,
        ttlMs: 25 * 1000,
        persist: true,
        onLoading: (val) => setLoadingQuizzes(val),
      },
    );

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const onCollectionsChanged = (event: Event) => {
      const detail = (event as CustomEvent<QuizCollection[] | undefined>).detail;
      if (Array.isArray(detail)) {
        setPublicCollections(detail);
        return;
      }
      void fetchPublicCollections({ bypassCache: true })
        .then((fresh) => {
          if (active) setPublicCollections(fresh);
        })
        .catch(() => {
          // ignore transient refresh errors
        });
    };
    window.addEventListener(COLLECTIONS_CHANGED_EVENT, onCollectionsChanged);
    return () => {
      active = false;
      window.removeEventListener(COLLECTIONS_CHANGED_EVENT, onCollectionsChanged);
    };
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (aiSearchMode) {
      document.getElementById('home-semantic-results')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
      return;
    }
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
  const dailyQuote = dailyContent?.daily_quote?.trim() || null;
  const dailyQuestions = dailyContent?.mini_questions ?? null;
  const dailyTrapCards = dailyContent?.trap_cards ?? null;

  const paidCollectionInfoByQuiz = useMemo(
    () =>
      buildPaidCollectionInfoMap(
        publicCollections,
        new Set(unlockedCollectionIdList),
        collectionOwnerCounts,
      ),
    [publicCollections, unlockedCollectionIdList, collectionOwnerCounts],
  );

  const handleOpenUnlockCollection = (collectionId: string) => {
    if (!user) {
      navigate('/login', {
        state: { from: `/courses?tab=collections&collection=${collectionId}` },
      });
      return;
    }
    const target = publicCollections.find((c) => c.id === collectionId) ?? null;
    if (target) {
      setUnlockCollectionTarget(target);
    } else {
      navigate(`/courses?tab=collections&collection=${collectionId}`);
    }
  };

  return (
    <div
      className={`relative mx-auto max-w-7xl space-y-8 overflow-x-clip px-4 sm:space-y-10 sm:px-6 ${
        isGutsTheme ? 'pt-12 pb-6 sm:pt-16 sm:pb-8' : 'py-6 sm:py-8'
      }`}
    >
      {/* Dải sáp/sơn chảy SVG thuần nền trong suốt 100%, full-bleed sát dưới SiteNoticeBanner */}
      {isGutsTheme && (
        <GutsPaintDripsSvg className="absolute top-0 left-1/2 z-10 h-14 w-screen -translate-x-1/2 sm:h-20" />
      )}

      {/* Unified Greeting + Hero Banner */}
      <div className="relative">
        {isGutsTheme && (
          <>
            {/* Băng dính tím chéo & kẹp giấy đặt ở mép ngoài thoáng, không đè pill "Chào buổi tối" */}
            <GutsWashiTape className="absolute -top-2.5 left-4 z-20 h-5 w-16 -rotate-12 sm:left-6 sm:h-6 sm:w-20" />
            <GutsPaperclip className="absolute top-1/2 -left-2.5 z-20 hidden h-8 w-4 -translate-y-1/2 -rotate-12 sm:block" />
            <GutsWashiTape
              variant="checker"
              className="absolute -bottom-2 left-3 z-20 hidden h-5 w-16 rotate-6 sm:block sm:w-20"
            />
            <GutsWashiTape className="absolute -bottom-2.5 right-6 z-20 hidden h-5 w-16 -rotate-6 sm:block sm:w-20" />
          </>
        )}

      <section
        className={`hnue-spotlight-card relative rounded-3xl border p-5 shadow-xl sm:p-8 ${
          isLoveTheme ? 'overflow-visible pb-10 sm:pb-12' : 'overflow-hidden'
        } ${
          isLoveTheme
            ? 'border-2 border-[#f3c6d7] bg-gradient-to-br from-[#fff7fa] via-[#fdf0f6] to-[#fcecf3] text-[#3b1d2e] shadow-[0_14px_34px_-14px_rgba(244,114,182,0.28)]'
            : isSourTheme
              ? 'border-2 border-violet-700/65 bg-gradient-to-br from-violet-100 via-purple-100 to-fuchsia-100 text-[#2e1065] shadow-[4px_4px_0px_rgba(124,58,237,0.28)]'
              : isGutsTheme
                ? 'border border-purple-300/30 bg-gradient-to-br from-[#17092b] via-[#240c42] to-[#340b2e] pb-9 text-white shadow-[0_18px_45px_-12px_rgba(225,29,72,0.36)] sm:pb-12'
                : isZTheme
                  ? 'border border-[#d8bec4] bg-gradient-to-br from-[#faf5f6] via-[#f2e6e8] to-[#ebdadd] text-[#2b1d22] shadow-[0_14px_34px_-12px_rgba(122,46,67,0.22)]'
                  : isCtrlTheme
                    ? 'border border-[#16a34a]/35 bg-gradient-to-br from-[#fbfaf4] via-[#f3f1e7] to-[#e6e9da] text-[#1c2419] shadow-[0_4px_0px_rgba(21,128,61,0.2)]'
                    : isSosTheme
                      ? 'border border-sky-400/30 bg-gradient-to-br from-[#061121] via-[#0b1f3b] to-[#0e2d52] text-[#e2f1ff] shadow-[0_18px_45px_-12px_rgba(56,189,248,0.28)]'
                      : isPetalTheme
                        ? 'border border-zinc-400/35 bg-gradient-to-br from-[#111113] via-[#1d1a1f] to-[#2a1c23] text-white shadow-[0_18px_45px_-14px_rgba(17,17,19,0.55)]'
                        : isChristmasTheme
                          ? 'border border-amber-300/25 bg-gradient-to-br from-[#0e2a24] via-[#10232b] to-[#3b1220] text-white shadow-[0_18px_50px_-18px_rgba(225,29,72,0.35)]'
                          : isTetTheme
                            ? 'border border-amber-300/30 bg-gradient-to-br from-[#290810] via-[#400c18] to-[#5e1220] text-white shadow-[0_18px_50px_-18px_rgba(251,191,36,0.28)]'
                            : isThptStandardHero
                            ? 'border-violet-300/30 bg-gradient-to-br from-[#1b0b4f] via-[#3b1785] to-[#5e28b8] text-white shadow-[0_20px_50px_-14px_rgba(59,23,133,0.55)] dark:border-violet-300/25'
                            : isEnglishStandardHero
                              ? 'border-emerald-300/30 bg-gradient-to-br from-[#04281E] via-[#043D2D] to-[#0F766E] text-white shadow-[0_20px_50px_-14px_rgba(4,61,45,0.58)] dark:border-emerald-300/25'
                              : 'border-slate-200/80 bg-gradient-to-br from-indigo-600 via-blue-700 to-emerald-600 text-white dark:border-slate-800'
        }`}
      >
        {isLoveTheme ? (
          <>
            {/* Lớp nền glow bo góc bên dưới */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
              <div className="absolute -top-16 -left-16 h-60 w-60 rounded-full bg-pink-200/25 blur-3xl" />
              <div className="absolute -bottom-20 right-1/4 h-64 w-64 rounded-full bg-purple-200/20 blur-3xl" />
            </div>

            {/* 4 góc trang trí scrapbook coquette tràn tự do ra ngoài viền */}
            <img
              src={`${import.meta.env.BASE_URL}girl-in-love/footer-corner-left.webp`}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute -top-3 -left-2 z-20 w-24 select-none opacity-85 sm:-top-5 sm:-left-6 sm:w-36 sm:opacity-95 lg:w-44"
            />
            <img
              src={`${import.meta.env.BASE_URL}girl-in-love/footer-corner-right.webp`}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute -top-3 -right-2 z-20 w-24 select-none opacity-85 sm:-top-5 sm:-right-6 sm:w-36 sm:opacity-95 lg:w-44"
            />
            <img
              src={`${import.meta.env.BASE_URL}girl-in-love/cassette-pink.webp`}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-7 -left-3 z-0 hidden w-20 -rotate-6 select-none opacity-95 drop-shadow-sm sm:-left-5 md:block md:-bottom-8 lg:w-24"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-6 left-14 z-0 hidden h-8 w-8 items-center justify-center rounded-full border border-pink-300 bg-gradient-to-br from-pink-200 via-rose-200 to-purple-200 opacity-95 shadow-sm lg:flex lg:-bottom-7 lg:left-16"
            >
              <div className="h-2.5 w-2.5 rounded-full border border-pink-300 bg-white" />
            </div>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -top-2 right-[42%] z-20 hidden text-sm opacity-80 select-none md:inline"
            >
              🦋
            </span>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-2 bottom-10 z-20 hidden text-sm opacity-80 select-none sm:inline"
            >
              🦋
            </span>
            <GirlInLoveDaisy className="absolute -right-2 -bottom-2 z-20 h-8 w-8 opacity-95 sm:-right-3 sm:-bottom-3 sm:h-9 sm:w-9" />
          </>
        ) : isGutsTheme ? (
          <>
            {/* Hào quang tím - đỏ rượu & sao 4 cánh lấp lánh */}
            <div className="pointer-events-none absolute -top-20 -right-12 h-72 w-72 rounded-full bg-fuchsia-600/20 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-24 left-1/4 h-64 w-64 rounded-full bg-rose-600/20 blur-3xl" />

            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden select-none">
              <GutsSparkleStar className="guts-star-glint absolute top-8 left-[40%] h-4 w-4 text-purple-200/75" />
              <GutsSparkleStar
                className="guts-star-glint absolute top-16 left-[52%] h-5 w-5 text-white/80"
                style={{ animationDelay: '0.9s' }}
              />
              <GutsSparkleStar className="guts-star-glint absolute bottom-14 left-[20%] h-3.5 w-3.5 text-rose-200/65" />
              <GutsSparkleStar className="guts-star-glint absolute bottom-20 left-[46%] h-4 w-4 text-purple-200/60" />

              {/* Doodle trắng pop-punk đặt gọn trong biên an toàn (không bị cắt bởi overflow-hidden) */}
              <GutsLightningDoodle className="absolute top-6 right-[42%] hidden h-8 w-6 -rotate-12 text-purple-200/45 lg:block" />
              <GutsPadlockDoodle className="absolute top-5 right-5 hidden h-9 w-7 rotate-12 text-purple-200/40 md:block" />
              <GutsDoodleScribble className="absolute bottom-11 left-6 h-4 w-20 text-purple-200/35" />
              <GutsSilverChain className="absolute top-4 right-14 hidden w-36 rotate-[16deg] opacity-55 xl:block" />
            </div>

            {/* Đường giấy xé rách tự nhiên viền dưới Hero */}
            <GutsTornPaperEdge className="absolute inset-x-0 bottom-0 z-10 h-6 w-full sm:h-8" />
          </>
        ) : isSosTheme ? (
          <>
            {/* Ảnh nền đại dương đêm trăng theme SOS */}
            <img
              src={`${import.meta.env.BASE_URL}themes/sos-ocean.webp`}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-right opacity-90"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(90deg, rgba(6,17,33,0.92) 0%, rgba(6,17,33,0.74) 44%, rgba(6,17,33,0.22) 82%, rgba(6,17,33,0.34) 100%), linear-gradient(180deg, rgba(6,17,33,0.2) 0%, transparent 35%, rgba(6,17,33,0.82) 100%)',
              }}
            />

            {/* Hạt sao đêm dịu nhẹ */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden select-none">
              <span className="sos-star-twinkle absolute top-8 left-[28%] h-1 w-1 rounded-full bg-sky-100/75" />
              <span
                className="sos-star-twinkle absolute top-16 left-[52%] h-1.5 w-1.5 rounded-full bg-sky-200/65"
                style={{ animationDelay: '1.1s' }}
              />
              <span
                className="sos-star-twinkle absolute top-10 left-[68%] h-1 w-1 rounded-full bg-white/70"
                style={{ animationDelay: '2.2s' }}
              />
              <span
                className="sos-star-twinkle absolute top-24 left-[38%] h-1 w-1 rounded-full bg-sky-200/60"
                style={{ animationDelay: '1.7s' }}
              />
            </div>

            {/* Vòng tròn sóng radar lan tỏa mờ ở góc trên trái */}
            <svg
              aria-hidden="true"
              viewBox="0 0 220 220"
              className="sos-radar-ring pointer-events-none absolute -top-6 -left-6 h-48 w-48 select-none text-sky-300/20 sm:h-56 sm:w-56"
              fill="none"
            >
              <circle cx="30" cy="30" r="46" stroke="currentColor" strokeWidth="1" strokeDasharray="3 4" />
              <circle cx="30" cy="30" r="88" stroke="currentColor" strokeWidth="1" />
              <circle cx="30" cy="30" r="132" stroke="currentColor" strokeWidth="0.9" strokeDasharray="5 6" />
              <circle cx="30" cy="30" r="176" stroke="currentColor" strokeWidth="0.8" />
            </svg>

            {/* Chữ S.O.S. chìm trên mặt nước góc dưới trái */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-3 left-5 -rotate-6 select-none font-mono text-2xl font-black tracking-[0.22em] text-sky-200/[0.13] sm:bottom-4 sm:left-7 sm:text-3xl"
            >
              S.O.S.
            </span>

            {/* Phao cứu sinh SVG lắc nhẹ ở góc trên phải */}
            <svg
              aria-hidden="true"
              viewBox="0 0 64 64"
              className="sos-buoy-rock pointer-events-none absolute top-3 right-3 z-20 h-10 w-10 select-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.45)] sm:top-4 sm:right-4 sm:h-12 sm:w-12"
            >
              <circle cx="32" cy="32" r="22" fill="none" stroke="#f8fafc" strokeWidth="11" />
              <path d="M24 11 A22 22 0 0 1 40 11" fill="none" stroke="#e11d48" strokeWidth="11" />
              <path d="M53 24 A22 22 0 0 1 53 40" fill="none" stroke="#e11d48" strokeWidth="11" />
              <path d="M40 53 A22 22 0 0 1 24 53" fill="none" stroke="#e11d48" strokeWidth="11" />
              <path d="M11 40 A22 22 0 0 1 11 24" fill="none" stroke="#e11d48" strokeWidth="11" />
              <circle cx="32" cy="32" r="27" fill="none" stroke="#cbd5e1" strokeWidth="1.2" strokeDasharray="6 6" opacity="0.7" />
            </svg>
          </>
        ) : isPetalTheme ? (
          <>
            <div className="pointer-events-none absolute -top-16 -left-16 h-64 w-64 rounded-full bg-zinc-200/10 blur-3xl" />
            <div
              className="pointer-events-none absolute -top-12 -right-12 h-80 w-80 rounded-full blur-3xl"
              style={{ background: 'radial-gradient(circle, rgba(217, 56, 112, 0.24) 0%, transparent 70%)' }}
            />
          </>
        ) : isChristmasTheme ? (
          <>
            <div className="pointer-events-none absolute -top-20 -right-16 h-72 w-72 rounded-full bg-amber-200/12 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-rose-500/15 blur-3xl" />
          </>
        ) : isTetTheme ? (
          <>
            <div className="pointer-events-none absolute -top-20 -right-16 h-72 w-72 rounded-full bg-amber-300/14 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-24 left-1/4 h-64 w-64 rounded-full bg-rose-400/14 blur-3xl" />
            <TetMinimalLantern
              className="pointer-events-none absolute top-0 right-12 hidden h-14 w-9 opacity-55 sm:block"
              swayDelay="0.6s"
            />
            <TetMinimalBlossomBranch
              side="right"
              variant="mai"
              className="pointer-events-none absolute top-0 right-0 h-28 w-44 opacity-[0.22]"
            />
            <TetMinimalBlossomBranch
              side="left"
              variant="dao"
              className="pointer-events-none absolute bottom-0 left-0 h-24 w-40 opacity-[0.16]"
            />
          </>
        ) : isThptStandardHero ? (
          <>
            <div className="pointer-events-none absolute -top-20 -left-12 h-64 w-64 rounded-full bg-violet-400/20 blur-3xl" />
            <div className="pointer-events-none absolute -right-16 -bottom-24 h-72 w-72 rounded-full bg-[#fcd38d]/18 blur-3xl" />
            <svg
              aria-hidden="true"
              viewBox="0 0 600 260"
              className="pointer-events-none absolute inset-0 h-full w-full select-none opacity-65"
              fill="none"
            >
              <path
                d="M-30,220 C120,250 470,185 570,55"
                stroke="#fcd38d"
                strokeOpacity="0.22"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <path
                d="M320,16 L325,30 L339,35 L325,40 L320,54 L315,40 L301,35 L315,30 Z"
                fill="#fcd38d"
                fillOpacity="0.45"
              />
              <path
                d="M526,188 L529,197 L538,200 L529,203 L526,212 L523,203 L514,200 L523,197 Z"
                fill="#fcd38d"
                fillOpacity="0.4"
              />
              <path
                d="M92,46 L94,52 L100,54 L94,56 L92,62 L90,56 L84,54 L90,52 Z"
                fill="#ddd6fe"
                fillOpacity="0.4"
              />
            </svg>
          </>
        ) : isEnglishStandardHero ? (
          <>
            <div className="pointer-events-none absolute -top-20 -left-10 h-64 w-64 rounded-full bg-[#6ee7b7]/18 blur-3xl" />
            <div className="pointer-events-none absolute -right-16 -bottom-24 h-72 w-72 rounded-full bg-[#fcd38d]/16 blur-3xl" />
            <svg
              aria-hidden="true"
              viewBox="0 0 600 260"
              className="pointer-events-none absolute inset-0 h-full w-full select-none opacity-65"
              fill="none"
            >
              <path
                d="M-30,220 C120,250 470,185 570,55"
                stroke="#fcd38d"
                strokeOpacity="0.22"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <path
                d="M320,16 L325,30 L339,35 L325,40 L320,54 L315,40 L301,35 L315,30 Z"
                fill="#fcd38d"
                fillOpacity="0.45"
              />
              <path
                d="M92,46 L94,52 L100,54 L94,56 L92,62 L90,56 L84,54 L90,52 Z"
                fill="#6ee7b7"
                fillOpacity="0.45"
              />
            </svg>
          </>
        ) : (
          <>
            <div className="pointer-events-none absolute -top-20 -right-20 h-72 w-72 rounded-full bg-white/10 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-emerald-400/20 blur-3xl" />
          </>
        )}

        <div className="relative z-10 grid items-center gap-6 sm:gap-8 lg:grid-cols-12">
          <div className="min-w-0 space-y-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className={`relative inline-flex max-w-full items-center gap-2 rounded-full px-3.5 py-1 text-xs font-semibold ${
                    isLoveTheme
                      ? 'border border-pink-200 bg-white/85 text-[#3b1d36] shadow-xs'
                      : isSourTheme
                        ? 'border border-violet-300 bg-white/85 text-[#2e1065] shadow-xs'
                        : isZTheme
                          ? 'border border-[#d8bec4] bg-[#faf5f6]/90 text-[#2b1d22] shadow-xs'
                          : isCtrlTheme
                            ? 'border border-[#16a34a]/35 bg-[#fbfaf4] text-[#1c2419] shadow-xs'
                            : 'bg-white/15 text-white backdrop-blur-xs'
                  }`}
                >
                  <GreetingIcon
                    className={`h-4 w-4 shrink-0 ${
                      isLoveTheme
                        ? 'text-pink-500'
                        : isSourTheme
                          ? 'text-violet-600'
                          : isGutsTheme
                            ? 'text-rose-300'
                            : isZTheme
                              ? 'text-[#9d4e63]'
                              : isCtrlTheme
                                ? 'text-[#16a34a]'
                                : isSosTheme
                                  ? 'text-sky-300'
                                  : isPetalTheme
                                    ? 'text-[#f9a8d4]'
                                    : isChristmasTheme || isTetTheme
                                      ? 'text-amber-300'
                                      : isThptStandardHero
                                        ? 'text-[#fcd38d]'
                                        : isEnglishStandardHero
                                          ? 'text-[#fcd38d]'
                                          : 'text-amber-200'
                    }`}
                  />
                  <span className="truncate">
                    {greetingMeta.label},{' '}
                    {user ? welcomeName : `Chào mừng đến với ${brand.name}`}
                  </span>
                </div>
                {isSourTheme && (
                  <span className="sour-tagline sour-sticker inline-flex items-center gap-1 rounded border-2 border-violet-900/80 bg-yellow-100/95 px-2.5 py-1 text-[11px] font-bold tracking-wide text-violet-950 shadow-[2px_2px_0px_#2e1065]">
                    <Sparkles className="h-3 w-3 text-violet-600" />
                    SOUR ★
                  </span>
                )}
                {isGutsTheme && (
                  <span className="guts-tagline inline-flex items-center gap-1 rounded-full border border-rose-400/45 bg-purple-950/75 px-2.5 py-1 text-[11px] font-bold tracking-wide text-rose-100 shadow-[0_0_12px_rgba(225,29,72,0.3)]">
                    <span aria-hidden="true">💧</span>
                    GUTS • spilled
                  </span>
                )}
                {isLoveTheme && (
                  <span className="love-tagline inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50/90 px-2.5 py-1 text-[11px] font-bold tracking-wide text-sky-700">
                    <Heart className="h-3 w-3 fill-pink-500 text-pink-500" />
                    a girl so in love
                  </span>
                )}
                {isZTheme && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#9d4e63]/35 bg-[#faf5f6]/90 px-2.5 py-1 font-serif text-[11px] font-bold italic text-[#7a2e43]">
                    <Leaf className="h-3 w-3 text-[#9d4e63]" />
                    Z · &apos;14
                  </span>
                )}
                {isCtrlTheme && (
                  <span className="ctrl-keycap inline-flex items-center gap-1 rounded-md bg-[#fbfaf4] px-2.5 py-1 text-[11px] font-extrabold text-[#15803d]">
                    <Keyboard className="h-3 w-3" />
                    Ctrl
                  </span>
                )}
                {isSosTheme && (
                  <span className="sos-morse-badge inline-flex items-center gap-1 rounded-full border border-sky-400/40 bg-sky-950/75 px-2.5 py-1 font-mono text-[11px] font-bold tracking-wider text-sky-300">
                    <Waves className="h-3 w-3 text-sky-400" />
                    ... --- ...
                  </span>
                )}
                {isPetalTheme && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-pink-200">
                    <Flower2 className="h-3 w-3 text-[#f472b6]" />
                    petal • &apos;50s film
                  </span>
                )}
                {isChristmasTheme && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/35 bg-emerald-950/75 px-2.5 py-1 text-[11px] font-bold tracking-wide text-amber-200 shadow-xs">
                    <span aria-hidden="true">❄️</span>
                    Noel &apos;26
                  </span>
                )}
                {isTetTheme && (
                  <>
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/40 bg-[#1c070b]/80 px-2.5 py-1 text-[11px] font-bold tracking-wide text-amber-200 shadow-xs">
                      <span aria-hidden="true">🏮</span>
                      {tetCountdown.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => setTetFortuneOpen(true)}
                      className="hnue-spring-btn inline-flex items-center gap-1 rounded-full border border-amber-300/45 bg-amber-400/20 px-2.5 py-1 text-[11px] font-bold text-amber-100 shadow-xs transition hover:bg-amber-400/30"
                    >
                      <TetEnvelopeIcon className="h-3.5 w-3.5" />
                      Rút quẻ đầu năm
                    </button>
                  </>
                )}
              </div>
            </div>

            {isLoveTheme ? (
              <div className="space-y-2">
                <p className="love-tagline text-xs font-semibold text-pink-700 sm:text-sm">
                  ôn thi trắc nghiệm <del className="opacity-55">căng thẳng</del> nhẹ nhàng hơn xíu 💗
                </p>
                <p className="love-diary-note text-xs text-pink-600/90 sm:text-[13px]">
                  {dailyQuote || 'pink moon • hanging upside down on a swing, still memorizing flashcards'}
                </p>
                <h1 className="font-editorial text-2xl leading-tight font-bold tracking-tight text-[#3b1d2e] sm:text-3xl lg:text-4xl">
                  Chúc {welcomeName} ôn tập thật chill hôm nay!{' '}
                  <span className="text-pink-600">
                    {isEnglish ? 'Chọn chứng chỉ hoặc đề mới nhất' : isThpt ? 'Chọn môn học hoặc đề mới nhất' : 'Chọn học phần hoặc đề mới nhất'}
                  </span>
                </h1>
              </div>
            ) : isSourTheme ? (
              <div className="space-y-2">
                <p className="sour-diary-note text-xs text-violet-800/90 sm:text-[13px]">
                  {dailyQuote || sourDiaryQuote}
                </p>
                <h1 className="font-editorial text-2xl leading-tight font-bold tracking-tight text-[#2e1065] sm:text-3xl lg:text-4xl">
                  Chúc {welcomeName} ôn tập thật tập trung hôm nay!{' '}
                  <span className="text-violet-700">
                    {isEnglish ? 'Chọn chứng chỉ hoặc đề mới nhất' : isThpt ? 'Chọn môn học hoặc đề mới nhất' : 'Chọn học phần hoặc đề mới nhất'}
                  </span>
                </h1>
              </div>
            ) : isGutsTheme ? (
              <div className="space-y-2">
                <p className="guts-diary-note text-xs text-rose-200/90 sm:text-[13px]">
                  {dailyQuote || gutsDiaryQuote}
                </p>
                <h1 className="font-editorial text-2xl leading-tight font-bold tracking-tight sm:text-3xl lg:text-4xl">
                  Chúc {welcomeName} bứt phá hết mình hôm nay!{' '}
                  <span className="text-rose-300">
                    {isEnglish ? 'Chọn chứng chỉ hoặc đề mới nhất' : isThpt ? 'Chọn môn học hoặc đề mới nhất' : 'Chọn học phần hoặc đề mới nhất'}
                  </span>
                </h1>
              </div>
            ) : isZTheme ? (
              <div className="space-y-2">
                <p className="font-serif text-xs italic text-[#9d4e63] sm:text-[13px]">
                  {dailyQuote || zDiaryQuote}
                </p>
                <h1 className="font-editorial text-2xl leading-tight font-bold tracking-tight text-[#2b1d22] sm:text-3xl lg:text-4xl">
                  Chúc {welcomeName} giữ nhịp ôn tập thật êm hôm nay!{' '}
                  <span className="text-[#9d4e63]">
                    {isEnglish ? 'Chọn chứng chỉ hoặc đề mới nhất' : isThpt ? 'Chọn môn học hoặc đề mới nhất' : 'Chọn học phần hoặc đề mới nhất'}
                  </span>
                </h1>
              </div>
            ) : isCtrlTheme ? (
              <div className="space-y-2">
                <p className="font-mono text-xs text-[#15803d] sm:text-[13px]">
                  {dailyQuote || ctrlDiaryQuote}
                </p>
                <h1 className="font-editorial text-2xl leading-tight font-bold tracking-tight text-[#1c2419] sm:text-3xl lg:text-4xl">
                  Làm chủ kỳ thi cùng {welcomeName} hôm nay!{' '}
                  <span className="text-[#16a34a]">
                    {isEnglish ? 'Chọn chứng chỉ hoặc đề mới nhất' : isThpt ? 'Chọn môn học hoặc đề mới nhất' : 'Chọn học phần hoặc đề mới nhất'}
                  </span>
                </h1>
              </div>
            ) : isSosTheme ? (
              <div className="space-y-2">
                <p className="font-mono text-xs text-sky-300/90 sm:text-[13px]">
                  {dailyQuote || sosDiaryQuote}
                </p>
                <h1 className="font-editorial text-2xl leading-tight font-bold tracking-tight sm:text-3xl lg:text-4xl">
                  Chúc {welcomeName} vượt mọi con sóng đề thi!{' '}
                  <span className="text-sky-300">
                    {isEnglish ? 'Chọn chứng chỉ hoặc đề mới nhất' : isThpt ? 'Chọn môn học hoặc đề mới nhất' : 'Chọn học phần hoặc đề mới nhất'}
                  </span>
                </h1>
              </div>
            ) : isPetalTheme ? (
              <div className="space-y-2">
                <p className="font-serif text-xs italic text-pink-200/90 sm:text-[13px]">
                  {dailyQuote || 'a petal in the pavement • kiên trì giữa áp lực, bông hoa sẽ nở'}
                </p>
                <h1 className="font-editorial text-2xl leading-tight font-bold tracking-tight sm:text-3xl lg:text-4xl">
                  Chúc {welcomeName} bứt phá rực rỡ hôm nay!{' '}
                  <span className="text-[#f9a8d4]">
                    {isEnglish ? 'Chọn chứng chỉ hoặc đề mới nhất' : isThpt ? 'Chọn môn học hoặc đề mới nhất' : 'Chọn học phần hoặc đề mới nhất'}
                  </span>
                </h1>
              </div>
            ) : isChristmasTheme ? (
              <div className="space-y-2">
                <p className="font-serif text-xs italic text-amber-200/90 sm:text-[13px]">
                  {dailyQuote || christmasDiaryQuote}
                </p>
                <h1 className="font-editorial text-2xl leading-tight font-bold tracking-tight sm:text-3xl lg:text-4xl">
                  Chúc {welcomeName} mùa thi thật ấm áp &amp; rực rỡ!{' '}
                  <span className="text-amber-300">
                    {isEnglish ? 'Chọn chứng chỉ hoặc đề mới nhất' : isThpt ? 'Chọn môn học hoặc đề mới nhất' : 'Chọn học phần hoặc đề mới nhất'}
                  </span>
                </h1>
              </div>
            ) : isTetTheme ? (
              <div className="space-y-2">
                <p className="font-serif text-xs italic text-amber-200/95 sm:text-[13px]">
                  {dailyQuote || tetDiaryQuote}
                </p>
                <h1 className="font-editorial text-2xl leading-tight font-bold tracking-tight sm:text-3xl lg:text-4xl">
                  Chúc {welcomeName} năm mới bứt phá rực rỡ!{' '}
                  <span className="text-amber-300">
                    {isEnglish ? 'Chọn chứng chỉ hoặc đề mới nhất' : isThpt ? 'Chọn môn học hoặc đề mới nhất' : 'Chọn học phần hoặc đề mới nhất'}
                  </span>
                </h1>
              </div>
            ) : user ? (
              <div className="space-y-2">
                {dailyQuote && (
                  <p
                    className={`text-xs font-medium sm:text-[13px] ${
                      isThptStandardHero
                        ? 'text-violet-100/95'
                        : isEnglishStandardHero
                          ? 'text-emerald-100/95'
                          : 'text-emerald-100/95'
                    }`}
                  >
                    {dailyQuote}
                  </p>
                )}
                <h1 className="font-editorial text-2xl leading-tight font-bold tracking-tight sm:text-3xl lg:text-4xl">
                  Chúc bạn ôn tập hiệu quả hôm nay!{' '}
                  <span
                    className={
                      isThptStandardHero
                        ? 'text-[#fcd38d]'
                        : isEnglishStandardHero
                          ? 'text-[#fcd38d]'
                          : 'text-emerald-200'
                    }
                  >
                    {isEnglish ? 'Chọn chứng chỉ hoặc đề mới nhất' : isThpt ? 'Chọn môn học hoặc đề mới nhất' : 'Chọn học phần hoặc đề mới nhất'}
                  </span>
                </h1>
              </div>
            ) : isEnglish ? (
              <div className="space-y-2">
                {dailyQuote && (
                  <p
                    className={`text-xs font-medium sm:text-[13px] ${
                      isEnglishStandardHero ? 'text-emerald-100/95' : 'text-emerald-100/95'
                    }`}
                  >
                    {dailyQuote}
                  </p>
                )}
                <h1 className="font-editorial text-2xl leading-tight font-bold tracking-tight sm:text-4xl lg:text-5xl">
                  Luyện Thi Tiếng Anh Quốc Tế{' '}
                  <span className={isEnglishStandardHero ? 'text-[#fcd38d]' : 'text-emerald-200'}>
                    PET • TOEIC • VSTEP • IELTS
                  </span>
                </h1>
              </div>
            ) : isThpt ? (
              <div className="space-y-2">
                {dailyQuote && (
                  <p
                    className={`text-xs font-medium sm:text-[13px] ${
                      isThptStandardHero ? 'text-violet-100/95' : 'text-emerald-100/95'
                    }`}
                  >
                    {dailyQuote}
                  </p>
                )}
                <h1 className="font-editorial text-2xl leading-tight font-bold tracking-tight sm:text-4xl lg:text-5xl">
                  Ôn Thi Tốt Nghiệp THPT 2025+{' '}
                  <span className={isThptStandardHero ? 'text-[#fcd38d]' : 'text-emerald-200'}>
                    11 Môn GDPT 2018 &amp; Chuẩn BGD
                  </span>
                </h1>
              </div>
            ) : (
              <div className="space-y-2">
                {dailyQuote && (
                  <p className="text-xs font-medium text-emerald-100/95 sm:text-[13px]">
                    {dailyQuote}
                  </p>
                )}
                <h1 className="font-editorial text-2xl leading-tight font-bold tracking-tight sm:text-4xl lg:text-5xl">
                  Ôn Thi Trắc Nghiệm ĐHSP Hà Nội{' '}
                  <span className="text-emerald-200">Miễn Phí &amp; Không Giới Hạn</span>
                </h1>
              </div>
            )}

            <p
              className={`max-w-2xl text-xs leading-relaxed sm:text-sm ${
                isLoveTheme
                  ? 'text-[#6d4c64]'
                  : isSourTheme
                    ? 'text-violet-900/80'
                    : isGutsTheme
                      ? 'text-purple-100/90'
                      : isZTheme
                        ? 'text-[#443037]'
                        : isCtrlTheme
                          ? 'text-[#33402e]'
                          : isSosTheme
                            ? 'text-sky-100/90'
                            : isPetalTheme
                              ? 'text-zinc-200/90'
                              : isChristmasTheme || isTetTheme
                                ? 'text-amber-50/88'
                                : isThptStandardHero
                                  ? 'text-violet-100/90'
                                  : isEnglishStandardHero
                                    ? 'text-emerald-50/95'
                                    : 'text-blue-100'
              }`}
            >
              {isEnglish
                ? 'Luyện Reading & Use of English chuẩn Cambridge PET B1, TOEIC (Part 5–7), VSTEP B1–C1, IELTS Reading và Ngữ pháp nâng cao — AI tạo đề theo form chuẩn, giải thích song ngữ chi tiết và đấu trường trực tiếp.'
                : isThpt
                  ? 'Luyện đề 3 phần chuẩn Bộ GD&ĐT (Trắc nghiệm, Đúng/Sai, Trả lời ngắn), lọc theo Lớp 10–12 & tổng ôn THPTQG, tính điểm Tốt nghiệp 50/50 & Tổ hợp Đại học và Đấu Trường trực tiếp.'
                  : 'Tải lên slide, giáo trình PDF/Word để AI tạo đề có công thức Toán – Hóa chuẩn LaTeX, lưu ngân hàng đề online cho cả lớp cùng thi thử, quét phiếu OMR và tự động gom câu hay sai.'}
            </p>

            <form onSubmit={handleSearchSubmit} className="flex max-w-xl flex-col gap-2.5 sm:flex-row">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={
                    aiSearchMode
                      ? isEnglish
                        ? 'Mô tả chủ điểm ngữ pháp hoặc câu hỏi cần tìm bằng AI (VD: đảo ngữ, conditional)...'
                        : 'Mô tả ý hoặc câu hỏi cần tìm bằng AI (VD: cân bằng hóa học)...'
                      : isEnglish
                        ? 'Tìm chứng chỉ, bộ đề PET, TOEIC, VSTEP, IELTS hoặc Ngữ pháp B1–C1...'
                        : isThpt
                          ? 'Tìm môn học, bộ đề Lớp 10–12 hoặc tổng ôn THPTQG (Toán, Lý, Hóa, Văn...)'
                          : 'Tìm học phần, bộ đề (Hóa hữu cơ, Hóa lý, Tâm lý học...)'
                  }
                  className={`w-full rounded-2xl bg-white py-2.5 pr-4 pl-10 text-sm text-slate-900 placeholder:text-slate-400 outline-none sm:py-3 ${
                    isLoveTheme
                      ? 'border border-pink-200 shadow-xs focus:ring-2 focus:ring-pink-300'
                      : isSourTheme
                        ? 'border border-violet-300 shadow-xs focus:ring-2 focus:ring-violet-400'
                        : isZTheme
                          ? 'border border-[#d8bec4] shadow-xs focus:ring-2 focus:ring-[#9d4e63]/35'
                          : isCtrlTheme
                            ? 'border border-[#16a34a]/35 shadow-xs focus:ring-2 focus:ring-[#16a34a]/40'
                            : isThptStandardHero
                              ? 'shadow-lg focus:ring-2 focus:ring-[#fcd38d]'
                              : isEnglishStandardHero
                                ? 'shadow-lg focus:ring-2 focus:ring-[#fcd38d]'
                                : 'shadow-lg focus:ring-2 focus:ring-emerald-300'
                  }`}
                />
              </div>
              <button
                type="submit"
                className={`hnue-spring-btn hnue-cta-gloss inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-bold sm:py-3 ${
                  isLoveTheme
                    ? 'bg-pink-500 text-white hover:bg-pink-600'
                    : isSourTheme
                      ? 'bg-violet-600 text-white hover:bg-violet-700'
                      : isGutsTheme
                        ? 'bg-rose-600 text-white hover:bg-rose-500'
                        : isZTheme
                          ? 'bg-[#9d4e63] text-white hover:bg-[#7a2e43]'
                          : isCtrlTheme
                            ? 'bg-[#16a34a] text-white hover:bg-[#15803d]'
                            : isSosTheme
                              ? 'bg-rose-600 text-white hover:bg-rose-500'
                              : isPetalTheme
                                ? 'bg-[#d93870] text-white hover:bg-[#be185d]'
                                : isChristmasTheme
                                  ? 'bg-rose-600 text-white hover:bg-rose-500'
                                  : isTetTheme
                                    ? 'bg-amber-400 text-[#24070d] hover:bg-amber-300'
                                    : isThptStandardHero
                                    ? 'bg-[#fcd38d] text-[#1b0b4f] hover:bg-[#fde68a]'
                                    : isEnglishStandardHero
                                      ? 'bg-[#fcd38d] text-[#04281E] hover:bg-[#fde68a]'
                                      : 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
                }`}
              >
                {aiSearchMode ? 'Tìm bằng AI' : 'Tìm kiếm'} <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setAiSearchMode((v) => !v)}
                aria-pressed={aiSearchMode}
                className={`hnue-spring-btn inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition ${
                  aiSearchMode
                    ? 'border-amber-300 bg-amber-300 text-slate-950 shadow-sm'
                    : isLoveTheme || isSourTheme || isZTheme || isCtrlTheme
                      ? 'border-slate-300/80 bg-white/80 text-slate-700 hover:bg-white'
                      : 'border-white/25 bg-white/10 text-white/90 hover:bg-white/20'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                ✨ Tìm theo ý AI {aiSearchMode ? '(Đang bật)' : ''}
              </button>

              <StudyTrackSwitch variant="hero" isLightSurface={isLightEraHero} />
            </div>

            <div className="relative z-10 flex flex-wrap gap-2.5 pt-0.5">
              <Link
                to={isEnglish ? '/courses?scope=english' : isThpt ? '/courses?scope=thpt' : '/courses'}
                className={`hnue-spring-btn hnue-cta-gloss hnue-wiggle-trigger inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold sm:text-sm ${
                  isLoveTheme
                    ? 'border border-pink-200 bg-white text-pink-600 hover:bg-pink-50'
                    : isSourTheme
                      ? 'border border-violet-300 bg-white text-violet-700 hover:bg-violet-50'
                      : isPetalTheme
                        ? 'bg-white text-[#111113] hover:bg-zinc-100'
                        : isThptStandardHero
                          ? 'bg-white text-[#4c1d95] hover:bg-violet-50'
                          : isEnglishStandardHero
                            ? 'bg-white text-[#065F46] hover:bg-emerald-50'
                            : 'bg-white text-indigo-700 hover:bg-blue-50'
                }`}
              >
                Khám phá kho đề
                <span className="hnue-icon-wiggle">
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                </span>
              </Link>
              <Link
                to="/create"
                className={`hnue-spring-btn hnue-wiggle-trigger inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] sm:text-sm ${
                  isLoveTheme
                    ? 'border-sky-200 bg-sky-50/90 text-sky-700 hover:bg-sky-100'
                    : isSourTheme
                      ? 'border-violet-300 bg-violet-50/90 text-violet-800 hover:bg-violet-100'
                      : 'border-white/25 bg-white/20 text-white backdrop-blur-xs hover:bg-white/30'
                }`}
              >
                <span className="hnue-icon-wiggle">
                  <Wand2
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isLoveTheme
                        ? 'text-sky-600'
                        : isSourTheme
                          ? 'text-violet-600'
                          : isGutsTheme
                            ? 'text-rose-300'
                            : isThptStandardHero
                              ? 'text-[#fcd38d]'
                              : isEnglishStandardHero
                                ? 'text-[#fcd38d]'
                                : 'text-emerald-200'
                    }`}
                  />
                </span>
                Soạn đề AI
              </Link>
              <Link
                to="/notes"
                className={`hnue-spring-btn hnue-wiggle-trigger inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold sm:text-sm ${
                  isLightEraHero
                    ? 'border-pink-200 bg-white/80 text-[#3b1d36] hover:bg-white'
                    : 'border-white/20 bg-white/15 text-white backdrop-blur-xs hover:bg-white/25'
                }`}
              >
                <span className="hnue-icon-wiggle">
                  <BookOpen
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isLoveTheme ? 'text-pink-500' : isSourTheme ? 'text-violet-600' : 'text-amber-200'
                    }`}
                  />
                </span>
                Lý thuyết
              </Link>
              <Link
                to="/arena"
                className={`hnue-spring-btn hnue-wiggle-trigger inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold sm:text-sm ${
                  isLightEraHero
                    ? 'border-violet-200 bg-violet-50/90 text-violet-800 hover:bg-violet-100'
                    : 'border-amber-300/40 bg-amber-400/20 text-amber-100 backdrop-blur-xs hover:bg-amber-400/30'
                }`}
              >
                <span className="hnue-icon-wiggle">
                  <Swords className="h-3.5 w-3.5 shrink-0" />
                </span>
                ⚔️ Đấu Trường Live
              </Link>
              <button
                type="button"
                onClick={() => setAppReviewsOpen(true)}
                className={`hnue-spring-btn hnue-wiggle-trigger inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold sm:text-sm ${
                  isLightEraHero
                    ? 'border-amber-200 bg-amber-50/85 text-amber-900 hover:bg-amber-100/90'
                    : 'border-white/20 bg-white/15 text-white backdrop-blur-xs hover:bg-white/25'
                }`}
              >
                <span className="hnue-icon-wiggle">
                  <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />
                </span>
                Đánh giá &amp; Góp ý
              </button>
              <InstallPwaButton variant="hero" />
            </div>
          </div>

          {/* Interactive 3-Question Mini Quiz Card */}
          <HeroMiniQuizCard
            isLoveTheme={isLoveTheme}
            isGutsTheme={isGutsTheme}
            isSosTheme={isSosTheme}
            isPetalTheme={isPetalTheme}
            isChristmasTheme={isChristmasTheme}
            isTetTheme={isTetTheme}
            isThpt={isThpt}
            isEnglish={isEnglish}
            dailyQuestions={dailyQuestions}
          />
          {isGutsTheme && (
            <img
              src={`${import.meta.env.BASE_URL}themes/guts/guts-hero-collage.webp`}
              alt=""
              aria-hidden="true"
              className="pointer-events-none ml-auto mt-3 hidden w-44 select-none opacity-100 drop-shadow-[0_8px_18px_rgba(0,0,0,0.65)] lg:col-span-12 lg:block xl:w-48"
            />
          )}
        </div>
      </section>
      </div>

      {isThpt && <ThptCountdownBanner />}

      {isSosTheme && (
        <div
          aria-hidden="true"
          className="relative flex items-center justify-center py-0.5 select-none"
        >
          <svg
            viewBox="0 0 1200 28"
            preserveAspectRatio="none"
            className="h-5 w-full text-sky-400/35"
          >
            <path
              d="M0,14 Q75,4 150,14 T300,14 T450,14 T600,14 T750,14 T900,14 T1050,14 T1200,14"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
            />
          </svg>
          <span className="sos-morse-badge absolute rounded-full border border-sky-400/25 bg-[#061121] px-3 py-0.5 font-mono text-[10px] tracking-[0.25em] text-sky-300/80">
            ... --- ...
          </span>
        </div>
      )}

      {search.trim().length >= 2 && (searchingProfiles || matchedProfiles.length > 0) && (
        <section className="space-y-2.5 rounded-2xl border border-slate-200 bg-white/90 p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900/90 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white">
              <Users className="h-4 w-4 text-indigo-500" />
              Thành viên / Tác giả
            </h2>
            {searchingProfiles && (
              <span className="text-[11px] text-slate-400">Đang tìm...</span>
            )}
          </div>
          {matchedProfiles.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {matchedProfiles.map((member) => {
                const sub = [member.student_class, member.school]
                  .map((s) => s?.trim())
                  .filter(Boolean)
                  .join(' • ');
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
                        <p className="max-w-[190px] truncate text-[11px] text-slate-500 dark:text-slate-400">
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

      {/* Quick Study Corner (logged in) or Feature Highlights (guest) */}
      {user ? (
        <section className={`space-y-3 ${isLoveTheme ? 'pt-3 sm:pt-4' : ''}`}>
          <div className="flex items-center justify-between">
            <h2 className="inline-flex items-center gap-2 text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              <span>Góc học nhanh</span>
              {isLoveTheme && (
                <span className="inline-flex items-center gap-1">
                  <GirlInLovePinkBow className="h-5 w-7" />
                  <GirlInLoveDaisy className="h-4 w-4" />
                </span>
              )}
              {isGutsTheme && (
                <GutsDoodleScribble className="h-4 w-16 text-purple-200/65 sm:w-20" />
              )}
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Lối tắt ôn thi dành riêng cho bạn
            </span>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {inProgressDraft && (
              <Link
                to={`/quiz/${inProgressDraft.quizId}`}
                className="hnue-spotlight-card group relative flex flex-col justify-between rounded-2xl border-2 border-indigo-400/80 bg-gradient-to-br from-indigo-50 via-white to-sky-50 p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md dark:border-indigo-700/80 dark:from-indigo-950/50 dark:via-slate-900 dark:to-slate-900"
              >
                {isLoveTheme && (
                  <>
                    <GirlInLoveWashiTape
                      variant="gingham"
                      className="absolute -top-2 left-1/2 h-3.5 w-14 -translate-x-1/2 -rotate-1"
                    />
                    <GirlInLovePinkBow className="absolute right-2.5 bottom-2.5 h-5 w-7 opacity-85" />
                  </>
                )}
                {isGutsTheme && (
                  <GutsWashiTape className="absolute -top-2 right-3 h-4 w-12 rotate-6" />
                )}
                <div className="relative z-10">
                  <div className="mb-2 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-extrabold text-white">
                    <PlayCircle className="h-3.5 w-3.5" /> Tiếp tục đề đang làm dở
                  </div>
                  <h3 className="line-clamp-2 text-sm font-extrabold text-slate-900 dark:text-white">
                    {inProgressDraft.title}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Đã làm{' '}
                    <strong>
                      {inProgressDraft.answeredCount}/{inProgressDraft.totalQuestions}
                    </strong>{' '}
                    câu
                    {inProgressDraft.courseName ? ` • ${inProgressDraft.courseName}` : ''}
                  </p>
                </div>
                <span className="relative z-10 mt-3 inline-flex items-center gap-1 text-xs font-bold text-indigo-600 group-hover:underline dark:text-indigo-400">
                  Làm tiếp ngay <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </Link>
            )}

            <Link
              to="/user/profile?tab=wrong-bank"
              className="hnue-spotlight-card hnue-wiggle-trigger group relative flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 transition hover:-translate-y-0.5 hover:border-rose-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
            >
              {isLoveTheme && (
                <>
                  <GirlInLoveWashiTape
                    variant="lavender"
                    className="absolute -top-2 left-1/2 h-3.5 w-14 -translate-x-1/2 rotate-1"
                  />
                  <GirlInLoveDaisy className="absolute right-2.5 bottom-2.5 h-5 w-5 opacity-85" />
                </>
              )}
              {isGutsTheme && (
                <GutsWashiTape
                  variant="checker"
                  className="absolute -top-2 right-3 h-3.5 w-12 rotate-6 sm:w-14"
                />
              )}
              <div className="relative z-10">
                <div className="hnue-icon-wiggle mb-2.5 inline-flex">
                  <img
                    src={`${import.meta.env.BASE_URL}cute/shortcut-wrong-bank.webp`}
                    alt=""
                    aria-hidden="true"
                    decoding="async"
                    className="h-11 w-11 object-contain drop-shadow-[0_6px_12px_rgba(244,63,94,0.18)] transition-transform duration-300 group-hover:-translate-y-0.5 sm:h-12 sm:w-12"
                  />
                </div>
                <h3 className="font-bold text-slate-900 dark:text-white">Ôn câu hay sai</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Mở Ngân hàng câu sai để luyện lại các câu bạn từng chọn nhầm.
                </p>
              </div>
              <span className="relative z-10 mt-3 inline-flex items-center gap-1 text-xs font-bold text-rose-600 group-hover:underline dark:text-rose-400">
                Vào ôn ngay <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>

            <Link
              to="/courses"
              className="hnue-spotlight-card hnue-wiggle-trigger group relative flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 transition hover:-translate-y-0.5 hover:border-amber-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
            >
              {isLoveTheme && (
                <>
                  <GirlInLoveWashiTape
                    variant="sky"
                    className="absolute -top-2 left-1/2 h-3.5 w-14 -translate-x-1/2 -rotate-2"
                  />
                  <GirlInLoveWashiTape
                    variant="gingham"
                    className="absolute right-2.5 bottom-3 h-3 w-10 rotate-12 opacity-85"
                  />
                </>
              )}
              {isGutsTheme && (
                <GutsSafetyPin className="absolute -bottom-2.5 right-3 h-4 w-10 rotate-12" />
              )}
              <div className="relative z-10">
                <div className="hnue-icon-wiggle mb-2.5 inline-flex">
                  <img
                    src={`${import.meta.env.BASE_URL}cute/shortcut-courses.webp`}
                    alt=""
                    aria-hidden="true"
                    decoding="async"
                    className="h-11 w-11 object-contain drop-shadow-[0_6px_12px_rgba(245,158,11,0.18)] transition-transform duration-300 group-hover:-translate-y-0.5 sm:h-12 sm:w-12"
                  />
                </div>
                <h3 className="font-bold text-slate-900 dark:text-white">
                  {isEnglish ? 'Kho chứng chỉ' : isThpt ? 'Kho môn học' : 'Kho học phần'}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {isEnglish
                    ? 'Khám phá chứng chỉ PET, TOEIC, VSTEP, IELTS và các bộ đề tiếng Anh mới nhất.'
                    : isThpt
                      ? 'Khám phá môn học, tuyển tập và các bộ đề ôn thi THPTQG mới nhất.'
                      : 'Khám phá học phần, tuyển tập và các bộ đề ôn thi KTHP mới nhất.'}
                </p>
              </div>
              <span className="relative z-10 mt-3 inline-flex items-center gap-1 text-xs font-bold text-amber-600 group-hover:underline dark:text-amber-400">
                {isEnglish ? 'Mở kho chứng chỉ' : isThpt ? 'Mở kho môn học' : 'Mở kho học phần'} <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>

            <Link
              to="/omr"
              className="hnue-spotlight-card hnue-wiggle-trigger group relative flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
            >
              {isLoveTheme && (
                <>
                  <GirlInLoveWashiTape
                    variant="gingham"
                    className="absolute -top-2 left-1/2 h-3.5 w-14 -translate-x-1/2 rotate-2"
                  />
                  <GirlInLoveMoonStars className="absolute right-2.5 bottom-2.5 h-5 w-6 opacity-85" />
                </>
              )}
              {isGutsTheme && (
                <GutsSafetyPin className="absolute -top-2 right-3 h-4 w-10 -rotate-12" />
              )}
              <div className="relative z-10">
                <div className="hnue-icon-wiggle mb-2.5 inline-flex">
                  <img
                    src={`${import.meta.env.BASE_URL}cute/shortcut-omr.webp`}
                    alt=""
                    aria-hidden="true"
                    decoding="async"
                    className="h-11 w-11 object-contain drop-shadow-[0_6px_12px_rgba(16,185,129,0.18)] transition-transform duration-300 group-hover:-translate-y-0.5 sm:h-12 sm:w-12"
                  />
                </div>
                <h3 className="font-bold text-slate-900 dark:text-white">Chấm phiếu OMR</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Quét phiếu tô giấy 3 phần bằng camera điện thoại, chấm điểm tức thì.
                </p>
              </div>
              <span className="relative z-10 mt-3 inline-flex items-center gap-1 text-xs font-bold text-emerald-600 group-hover:underline dark:text-emerald-400">
                Mở máy quét <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>

            {!inProgressDraft && (
              <Link
                to="/create"
                className="hnue-spotlight-card hnue-wiggle-trigger group relative flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 transition hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
              >
                {isLoveTheme && (
                  <>
                    <GirlInLoveWashiTape
                      variant="lavender"
                      className="absolute -top-2 left-1/2 h-3.5 w-14 -translate-x-1/2 -rotate-1"
                    />
                    <GirlInLovePinkBow className="absolute right-2.5 bottom-2.5 h-5 w-7 opacity-85" />
                  </>
                )}
                {isGutsTheme && (
                  <GutsWashiTape className="absolute -top-2 right-3 h-3.5 w-12 rotate-6" />
                )}
                <div className="relative z-10">
                  <div className="hnue-icon-wiggle mb-2.5 inline-flex">
                    <img
                      src={`${import.meta.env.BASE_URL}cute/shortcut-create.webp`}
                      alt=""
                      aria-hidden="true"
                      decoding="async"
                      className="h-11 w-11 object-contain drop-shadow-[0_6px_12px_rgba(99,102,241,0.18)] transition-transform duration-300 group-hover:-translate-y-0.5 sm:h-12 sm:w-12"
                    />
                  </div>
                  <h3 className="font-bold text-slate-900 dark:text-white">Tạo đề mới</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    Tạo đề bằng AI, dán đề thô miễn phí hoặc lấy câu từ đề có sẵn.
                  </p>
                </div>
                <span className="relative z-10 mt-3 inline-flex items-center gap-1 text-xs font-bold text-indigo-600 group-hover:underline dark:text-indigo-400">
                  Soạn đề ngay <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </Link>
            )}
          </div>
        </section>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              img: 'cute/shortcut-create.webp',
              title: 'AI tạo đề & Kho Lý thuyết',
              desc: 'Đọc PDF slide, DOCX bằng Gemini AI, dán đề thô miễn phí và tóm tắt lý thuyết chuẩn LaTeX.',
            },
            {
              img: 'cute/shortcut-courses.webp',
              title: 'Đủ 3 dạng câu hỏi THPT',
              desc: 'Hỗ trợ trắc nghiệm 4 lựa chọn, Đúng/Sai 4–10 ý (a–j) và Trả lời ngắn kèm chấm điểm chuẩn.',
            },
            {
              img: 'cute/shortcut-omr.webp',
              title: 'In đề PDF & Quét OMR',
              desc: 'Xuất đề PDF chuẩn + phiếu tô OMR riêng biệt, quét chấm điểm bằng camera điện thoại.',
            },
            {
              img: 'cute/shortcut-wrong-bank.webp',
              title: 'Bảng xếp hạng & Ôn câu sai',
              desc: 'Đua top XP cùng bạn bè, lưu bộ đề hay và cày lại các câu từng làm sai trong Ngân hàng.',
            },
          ].map((item) => (
            <div
              key={item.title}
              className="hnue-spotlight-card hnue-wiggle-trigger group rounded-2xl border border-slate-200 bg-white p-5 transition hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="hnue-icon-wiggle mb-3 inline-flex">
                <img
                  src={`${import.meta.env.BASE_URL}${item.img}`}
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  className="h-11 w-11 object-contain drop-shadow-[0_6px_12px_rgba(15,23,42,0.14)] transition-transform duration-300 group-hover:-translate-y-0.5 sm:h-12 sm:w-12"
                />
              </div>
              <h3 className="font-bold text-slate-900 dark:text-white">{item.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {item.desc}
              </p>
            </div>
          ))}
        </section>
      )}

      {/* Pinned Courses Shortcut Strip */}
      {(() => {
        const pinnedCourses = pinnedIds
          .map((id) => courses.find((c) => c.id === id))
          .filter((c): c is Course => Boolean(c) && matchesStudyTrackCourse(c, studyTrack));
        if (pinnedCourses.length === 0) return null;
        return (
          <section className="rounded-2xl border border-amber-200/80 bg-amber-50/50 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-amber-800 uppercase sm:text-sm dark:text-amber-300">
                <Pin className="h-3.5 w-3.5 fill-current" />
                {isEnglish ? 'Chứng chỉ đã ghim của tôi' : isThpt ? 'Môn học đã ghim của tôi' : 'Học phần đã ghim của tôi'} ({pinnedCourses.length})
              </h2>
              <Link
                to="/courses?tab=courses"
                className="text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Quản lý ghim →
              </Link>
            </div>
            <div className="flex flex-wrap gap-2">
              {pinnedCourses.map((c) => {
                const cCounts = getCourseMaterialCount(materialCounts, c.id);
                return (
                  <div
                    key={c.id}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-white px-3 py-1.5 text-xs text-slate-800 transition hover:border-indigo-300 hover:bg-indigo-50/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <Link to={`/courses/${c.id}`} className="inline-flex items-center gap-1.5 font-bold">
                      <span className="font-extrabold text-indigo-600 dark:text-indigo-400">
                        {c.code}
                      </span>
                      <span className="max-w-[180px] truncate font-semibold">{c.name}</span>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">
                        ({cCounts.quizzesCount}đ • {cCounts.notesCount} LT)
                      </span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => togglePin(c.id)}
                      title="Bỏ ghim"
                      aria-label={`Bỏ ghim ${c.name}`}
                      className="ml-0.5 rounded-md p-0.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })()}

      {/* 3D Flip Trap Cards & Community Reviews */}
      <ExamTrapFlashcardsSection dailyTrapCards={dailyTrapCards} isThpt={isThpt} isEnglish={isEnglish} />
      <CommunityReviewsStrip onOpenReviewsModal={() => setAppReviewsOpen(true)} />

      {/* Courses Grid (isolated 100% by StudyTrack: HNUE / University vs THPTQG 2025+) */}
      {(() => {
        const trackCoursesBase = courses.filter((c) =>
          matchesStudyTrackCourse(c, studyTrack),
        );
        const sortedCourses = sortCoursesByMaterials(trackCoursesBase, materialCounts);
        const categoryMatched = sortedCourses.filter((c) => {
          if (normalizedSearch) {
            const hay = normalizeVietnamese(`${c.code} ${c.name} ${c.description} ${c.category}`);
            if (!hay.includes(normalizedSearch)) return false;
          }
          return selectedCategory === 'Tất cả' ? true : c.category === selectedCategory;
        });
        let emptyCoursesCount = 0;
        for (const c of categoryMatched) {
          const counts = getCourseMaterialCount(materialCounts, c.id);
          if (counts.quizzesCount + counts.notesCount === 0) emptyCoursesCount += 1;
        }
        const matching =
          showEmptyCourses || isThpt || isEnglish || Boolean(normalizedSearch)
            ? categoryMatched
            : categoryMatched.filter((c) => {
                const counts = getCourseMaterialCount(materialCounts, c.id);
                return counts.quizzesCount + counts.notesCount > 0;
              });
        const displayed = showAllCourses || isThpt || isEnglish ? matching : matching.slice(0, 9);

        return (
          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="inline-flex flex-wrap items-center gap-2 text-xl font-extrabold text-slate-900 dark:text-white sm:text-2xl">
                  <span>
                    {isEnglish
                      ? 'Chứng chỉ & Học phần Tiếng Anh Quốc tế'
                      : isThpt
                        ? 'Môn ôn thi Tốt nghiệp THPTQG 2025+'
                        : 'Học phần Trường Đại học Sư phạm Hà Nội'}
                  </span>
                  {isLoveTheme && (
                    <span className="inline-flex items-center gap-1">
                      <GirlInLovePinkBow className="h-5 w-8" />
                      <GirlInLoveDaisy className="h-4 w-4" />
                    </span>
                  )}
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {isEnglish
                    ? 'Luyện Reading & Use of English chuẩn Cambridge PET B1, TOEIC, VSTEP, IELTS cùng kho Tiếng Anh học thuật HNUE'
                    : isThpt
                      ? '11 môn chuẩn chương trình GDPT 2018 — Toán, Văn, KHTN, KHXH, Ngoại ngữ, Tin & Công nghệ'
                      : 'Chọn nhóm môn học chuẩn HNUE hoặc học phần tự chọn / ngành & trường khác để ôn tập'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StudyTrackSwitch variant="compact" />
                <Link
                  to={isEnglish ? '/courses?scope=english' : isThpt ? '/courses?scope=thpt' : '/courses'}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Xem tất cả <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {COURSE_FILTER_TABS.map((cat) => {
                const count =
                  cat === 'Tất cả'
                    ? trackCoursesBase.length
                    : trackCoursesBase.filter((c) => c.category === cat).length;
                const active = selectedCategory === cat;
                if (!active && count === 0) return null;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(cat);
                      setShowAllCourses(false);
                    }}
                    className={`hnue-spring-btn rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                      active
                        ? 'hnue-cta-gloss hnue-tab-active bg-indigo-600 text-white'
                        : 'hnue-glass-surface border border-white/75 bg-white/75 text-slate-600 hover:bg-white/95 dark:border-white/10 dark:bg-slate-900/75 dark:text-slate-300 dark:hover:bg-slate-800/80'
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
                  <GlassCardSkeleton key={n} variant="course" />
                ))}
              </div>
            ) : matching.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                <span>
                  {isEnglish
                    ? 'Chưa có chứng chỉ nào có đề trong nhóm này. '
                    : isThpt
                      ? 'Chưa có môn học nào có đề trong nhóm này. '
                      : 'Chưa có học phần nào có đề trong nhóm này. '}
                </span>
                {emptyCoursesCount > 0 && !showEmptyCourses ? (
                  <button
                  type="button"
                  onClick={() => setShowEmptyCourses(true)}
                  className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Hiện cả {emptyCoursesCount} môn chưa có đề →
                </button>
              ) : (
                <Link to="/courses" className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400">
                  Vào Kho đề để thêm môn học mới →
                </Link>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {displayed.map((course, idx) => (
                  <CourseCard
                    key={course.id}
                    course={course}
                    counts={getCourseMaterialCount(materialCounts, course.id)}
                    isPinned={isPinned(course.id)}
                    onTogglePin={(c) => togglePin(c.id)}
                    staggerIndex={idx < 12 ? idx : undefined}
                  />
                ))}
              </div>
              {((!isThpt && !isEnglish && matching.length > 9) || (!isThpt && !isEnglish && emptyCoursesCount > 0 && !normalizedSearch)) && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {!isThpt && !isEnglish && matching.length > 9 && (
                    <button
                      type="button"
                      onClick={() => setShowAllCourses((v) => !v)}
                      className="hnue-spring-btn rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {showAllCourses
                        ? 'Thu gọn danh sách'
                        : `Xem thêm ${matching.length - 9} ${isThpt ? 'môn học' : 'học phần'} khác`}
                    </button>
                  )}
                  {!isThpt && !isEnglish && emptyCoursesCount > 0 && !normalizedSearch && (
                    <button
                      type="button"
                      onClick={() => setShowEmptyCourses((v) => !v)}
                      className="hnue-spring-btn rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {showEmptyCourses
                        ? 'Ẩn môn chưa có đề'
                        : `Hiện cả môn chưa có đề (${emptyCoursesCount})`}
                    </button>
                  )}
                </div>
              )}
            </div>
            )}
          </section>
        );
      })()}

      {aiSearchMode && (
        <section id="home-semantic-results" className="scroll-mt-20 space-y-3">
          <SemanticSearchPanel
            query={search}
            loading={semanticSearch.loading}
            error={semanticSearch.error}
            results={semanticSearch.results}
            unavailable={semanticSearch.unavailable}
            onDisableAiSearch={() => setAiSearchMode(false)}
          />
        </section>
      )}

      {/* Featured Quizzes */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white sm:text-2xl">
              {homeQuizSort === 'popular' ? 'Đề thi phổ biến nhất' : 'Đề thi mới nhất'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {isEnglish
                ? 'Khám phá các đề luyện Reading, Grammar & Vocabulary chuẩn PET, TOEIC, VSTEP, IELTS được làm nhiều nhất.'
                : isThpt
                  ? 'Khám phá các bộ đề ôn thi THPTQG 2025+ & kiểm tra Lớp 10, 11, 12 nổi bật theo chuẩn GDPT 2018.'
                  : 'Khám phá các bộ đề ôn thi KTHP được sinh viên HNUE làm nhiều nhất — từ Đại cương, Lý luận đến Chuyên ngành.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="hnue-glass-surface inline-flex rounded-xl border border-white/75 bg-white/80 p-1 text-xs font-bold dark:border-white/12 dark:bg-slate-900/80">
              <button
                type="button"
                onClick={() => setHomeQuizSort('popular')}
                className={`hnue-spring-btn rounded-lg px-2.5 py-1.5 ${
                  homeQuizSort === 'popular'
                    ? 'hnue-tab-active bg-indigo-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                Phổ biến nhất
              </button>
              <button
                type="button"
                onClick={() => setHomeQuizSort('newest')}
                className={`hnue-spring-btn rounded-lg px-2.5 py-1.5 ${
                  homeQuizSort === 'newest'
                    ? 'hnue-tab-active bg-indigo-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                Mới nhất
              </button>
            </div>
            <Link
              to="/create"
              className="hnue-spring-btn hnue-cta-gloss hnue-wiggle-trigger inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <span className="hnue-icon-wiggle">
                <Beaker className="h-3.5 w-3.5" />
              </span>
              Đóng góp đề mới
            </Link>
          </div>
        </div>

        {loadingQuizzes && displayedHomeQuizzes.length === 0 ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[1, 2].map((n) => (
              <QuizCardSkeleton key={n} />
            ))}
          </div>
        ) : displayedHomeQuizzes.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white/90 p-10 text-center dark:border-slate-700 dark:bg-slate-900/85">
            <img
              src={`${import.meta.env.BASE_URL}cute/mascot-search.webp`}
              alt="Mèo tìm kiếm"
              loading="lazy"
              decoding="async"
              className="mx-auto mb-3 h-24 w-24 object-contain drop-shadow-[0_8px_16px_rgba(15,23,42,0.16)]"
            />
            <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
              Không tìm thấy bộ đề phù hợp
            </h3>
            <p className="mt-1 text-xs text-slate-500 sm:text-sm dark:text-slate-400">
              Thử đổi từ khóa khác hoặc vào {isEnglish ? 'Kho chứng chỉ' : isThpt ? 'Kho môn học' : 'Kho học phần'} để xem tất cả bộ đề nhé.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {!aiSearchMode && search.trim().length >= 3 && (
                <button
                  type="button"
                  onClick={() => setAiSearchMode(true)}
                  className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:brightness-105"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Không thấy từ khóa khớp? Tìm theo ý nghĩa bằng AI ✨
                </button>
              )}
              {search.trim() && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="hnue-spring-btn rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Xóa bộ lọc tìm kiếm
                </button>
              )}
              <Link
                to="/courses"
                className="hnue-spring-btn hnue-cta-gloss rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
              >
                Khám phá kho đề
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {displayedHomeQuizzes.map((quiz, idx) => (
              <QuizCard
                key={quiz.id}
                quiz={quiz}
                progress={progressByQuiz[quiz.id]}
                isBookmarked={bookmarkedIds.has(quiz.id)}
                onToggleBookmark={handleToggleBookmark}
                onToggleHype={handleToggleHype}
                togglingHype={togglingHypeQuizId === quiz.id}
                showOfficialAuthor={false}
                paidCollectionInfo={paidCollectionInfoByQuiz.get(quiz.id)}
                onOpenUnlockCollection={handleOpenUnlockCollection}
                liveLearnerCount={liveQuizCounts[quiz.id]}
                staggerIndex={idx < 12 ? idx : undefined}
              />
            ))}
          </div>
        )}
      </section>
      <AppReviewsModal open={appReviewsOpen} onClose={() => setAppReviewsOpen(false)} />
      <TetFortuneModal open={tetFortuneOpen} onClose={() => setTetFortuneOpen(false)} />
      {user?.id && (
        <CollectionPurchaseModal
          open={Boolean(unlockCollectionTarget)}
          onClose={() => setUnlockCollectionTarget(null)}
          collection={unlockCollectionTarget}
          userId={user.id}
          onUnlocked={(colId) => {
            setUnlockedCollectionIdList((prev) =>
              prev.includes(colId) ? prev : [...prev, colId],
            );
            setCollectionOwnerCounts((prev) => ({
              ...prev,
              [colId]: (prev[colId] ?? 0) + 1,
            }));
            invalidateCache('collections:');
          }}
        />
      )}
    </div>
  );
};
