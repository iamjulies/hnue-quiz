import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  Bookmark,
  BookOpen,
  Building2,
  ChevronDown,
  Dices,
  FileText,
  Filter,
  FolderKanban,
  Layers,
  Loader2,
  Pin,
  PlayCircle,
  Plus,
  ScanLine,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  fetchFromR2Cdn,
  markR2CatalogJustUpdated,
  queryPublicWithFallback,
  supabase,
  syncRecordToD1,
} from '../lib/supabase';
import {
  cfContent,
  cfFollows,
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
import { DEFAULT_ADMIN_EDIT_NOTE, isAdminEmail, sendAdminEditNotification } from '../lib/admin';
import { usePinnedCourses } from '../lib/pinnedCourses';
import { CustomSelect } from '../components/CustomSelect';
import { LiquidSegmentedTabs } from '../components/LiquidSegmentedTabs';
import { CollectionPurchaseModal } from '../components/CollectionPurchaseModal';
import { QuizCollectionsSection } from '../components/QuizCollectionsSection';
import { SearchableCombobox } from '../components/SearchableCombobox';
import { useAuth } from '../lib/auth';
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
  enrichCollectionQuiz,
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
  COURSE_CATEGORIES,
  COURSE_FILTER_TABS,
  COURSE_MATERIAL_COUNTS_CACHE_KEY,
  COURSE_MATERIAL_COUNTS_CACHE_TTL_MS,
  COURSES_CACHE_KEY,
  COURSES_CACHE_TTL_MS,
  CUSTOM_COURSE_DEFAULT_CATEGORY,
  ENGLISH_SCHOOL_NAME,
  fetchAllCourses,
  fetchCourseMaterialCounts,
  filterVisibleCourses,
  getCourseMaterialCount,
  groupCoursesByCategory,
  HNUE_SCHOOL_NAME,
  isBridgedEnglishCourseCode,
  isEnglishCourseContext,
  matchesCourseSchoolScope,
  THPT_SCHOOL_NAME,
  type CourseSchoolScope,
  SHARED_OTHER_SCHOOL_NAME,
  sortCoursesByMaterials,
  validateNewCourse,
  type CourseMaterialCountsMap,
} from '../lib/courses';
import { GUEST_SYNCED_EVENT } from '../lib/guestStorage';
import { usePageMeta } from '../lib/pageMeta';
import { aggregateRatingsByQuiz } from '../lib/ratings';
import { getQuestionMaxWeight } from '../lib/scoring';
import {
  ENGLISH_ORIGIN,
  GRADE_LEVEL_OPTIONS,
  isProductionIamJuliesDomain,
  matchesStudyTrackCourse,
  normalizeGradeLevel,
  useStudyTrack,
} from '../lib/studyTrack';
import {
  fetchUserQuizProgress,
  getUserQuizProgressCacheKey,
  type UserQuizProgress,
} from '../lib/userQuizProgress';
import { normalizeVietnamese } from '../lib/vietnamese';
import { appendUpdatedVersionParam, buildOriginPathUrl } from '../lib/shareUrl';
import { parseVideoStudyNote, STUDY_NOTES_CACHE_KEY } from '../lib/videoNotes';
import type { Course, Difficulty, GradeLevel, QuestionType, Quiz, QuizCollection, QuizLanguage, QuizPurpose, StudyNote } from '../types/database';
import { CourseCard } from '../components/CourseCard';
import { CourseIcon } from '../components/CourseIcon';
import { GlassCardSkeleton } from '../components/GlassCardSkeleton';
import { GuestNoticeBanner } from '../components/GuestNoticeBanner';
import { QuizCard, QuizCardSkeleton, type QuizCardItem } from '../components/QuizCard';

const EmbeddedNotesPage = React.lazy(() =>
  import('./NotesPage').then((m) => ({ default: m.NotesPage })),
);
import {
  normalizeQuizDifficulty,
  QUIZ_DIFFICULTY_OPTIONS,
} from '../components/QuizDifficultyBadge';
import { QuizQrModal } from '../components/QuizQrModal';
import { RandomQuizRouletteModal } from '../components/RandomQuizRouletteModal';
import { SchoolSelect } from '../components/SchoolSelect';

interface CourseQuizItem extends QuizCardItem {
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
  const { courseId, collectionId } = useParams<{
    courseId?: string;
    collectionId?: string;
  }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, profile } = useAuth();
  const { studyTrack, isThpt, isEnglish, setStudyTrack } = useStudyTrack();
  usePageMeta(
    isEnglish
      ? 'Kho Chứng Chỉ & Đề Thi Tiếng Anh | Eng Quiz'
      : isThpt
        ? 'Kho Học Liệu & Đề Thi THPTQG 2025+ | THPT Quiz'
        : 'Kho Học Phần & Đề Thi | HNUE Quiz',
    isEnglish
      ? 'Luyện thi Cambridge B1 Preliminary (PET), TOEIC Reading Part 5–7, VSTEP B1–C1, IELTS Reading và Grammar & Vocabulary miễn phí.'
      : isThpt
        ? 'Khám phá 11 môn THPT GDPT 2018 (Lớp 10, 11, 12 & tổng ôn THPTQG), bộ đề 3 phần chuẩn Bộ GD&ĐT và tuyển tập luyện thi.'
        : 'Khám phá học phần chuẩn ĐHSP Hà Nội, đề thi thử KTHP, tóm tắt lý thuyết và tuyển tập đề cương.',
  );
  const quizzesCacheKey = `quizzes:courses:v2:${user?.id ?? 'guest'}`;
  const progressCacheKey = getUserQuizProgressCacheKey(user?.id);

  const initialCoursesCache = getCached<Course[]>(COURSES_CACHE_KEY, COURSES_CACHE_TTL_MS, {
    persist: true,
  });
  const initialCountsCache = getCached<CourseMaterialCountsMap>(
    COURSE_MATERIAL_COUNTS_CACHE_KEY,
    COURSE_MATERIAL_COUNTS_CACHE_TTL_MS,
    { persist: true },
  );
  const initialQuizzesCache = getCached<CoursesQuizzesCachePayload>(
    quizzesCacheKey,
    20 * 1000,
    { persist: true },
  );
  const initialBookmarksCache = getCached<string[]>(getBookmarkCacheKey(user?.id));
  const initialProgressCache = getCached<Record<string, UserQuizProgress>>(progressCacheKey);

  const [allCourses, setAllCourses] = useState<Course[]>(() => initialCoursesCache?.data ?? []);
  const [materialCounts, setMaterialCounts] = useState<CourseMaterialCountsMap>(
    () => initialCountsCache?.data ?? {},
  );
  const { pinnedIds, isPinned, togglePin } = usePinnedCourses(user?.id);
  const [studyNotes, setStudyNotes] = useState<StudyNote[]>(
    () => getCached<StudyNote[]>(STUDY_NOTES_CACHE_KEY, 20 * 1000, { persist: true })?.data ?? [],
  );
  type CoursesTab = 'courses' | 'quizzes' | 'notes' | 'videos' | 'collections';
  const rawTabParam = searchParams.get('tab');
  const activeContentTab: CoursesTab =
    rawTabParam === 'quizzes' ||
    rawTabParam === 'collections' ||
    rawTabParam === 'courses' ||
    rawTabParam === 'notes' ||
    rawTabParam === 'videos'
      ? rawTabParam
      : collectionId
        ? 'collections'
        : courseId
          ? 'quizzes'
          : 'courses';
  const setActiveContentTab = (nextTab: CoursesTab) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      const defaultTabForRoute: CoursesTab = collectionId
        ? 'collections'
        : courseId
          ? 'quizzes'
          : 'courses';
      if (nextTab === defaultTabForRoute) next.delete('tab');
      else next.set('tab', nextTab);
      return next;
    });
  };
  const [rouletteState, setRouletteState] = useState<{
    open: boolean;
    picked: CourseQuizItem | null;
    pool: CourseQuizItem[];
    spinNonce: number;
  }>({ open: false, picked: null, pool: [], spinNonce: 0 });
  const [showEmptyCourses, setShowEmptyCourses] = useState(false);
  const [quizzes, setQuizzes] = useState<CourseQuizItem[]>(() => initialQuizzesCache?.data.quizzes ?? []);
  const [selectedCategory, setSelectedCategory] = useState<string>('Tất cả');
  const [selectedCourseId, setSelectedCourseId] = useState<string>(courseId || 'all');
  const [schoolScope, setSchoolScope] = useState<CourseSchoolScope>(() => {
    const scopeParam = searchParams.get('scope');
    if (
      scopeParam === 'my_school' ||
      scopeParam === 'hnue' ||
      scopeParam === 'thpt' ||
      scopeParam === 'english' ||
      scopeParam === 'all'
    ) {
      return scopeParam;
    }
    if (studyTrack === 'thpt' || profile?.school === THPT_SCHOOL_NAME) return 'thpt';
    if (studyTrack === 'english' || profile?.school === ENGLISH_SCHOOL_NAME) return 'english';
    return profile?.school && profile.school !== HNUE_SCHOOL_NAME ? 'my_school' : 'hnue';
  });
  const [selectedDifficulty, setSelectedDifficulty] = useState<'all' | Difficulty>('all');
  const [gradeFilter, setGradeFilter] = useState<'all' | GradeLevel>('all');
  const [languageFilter, setLanguageFilter] = useState<'all' | QuizLanguage>('all');
  const [purposeFilter, setPurposeFilter] = useState<'all' | QuizPurpose>('all');
  const [completionFilter, setCompletionFilter] = useState<'all' | 'todo' | 'done' | 'improve'>('all');
  const [formatFilter, setFormatFilter] = useState<'all' | 'tf' | 'short' | 'full_3'>('all');
  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [aiSearchMode, setAiSearchMode] = useState(false);
  const semanticSearch = useSemanticSearch(
    query,
    aiSearchMode && activeContentTab !== 'notes' && activeContentTab !== 'videos',
    'all',
    12,
  );
  const [onlyMine, setOnlyMine] = useState(false);
  const [onlyFollowing, setOnlyFollowing] = useState(false);
  const [onlyBookmarked, setOnlyBookmarked] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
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
  const [liveQuizCounts, setLiveQuizCounts] = useState<Record<string, number>>(
    () =>
      getCached<LiveQuizCountsPayload>(LIVE_QUIZ_COUNTS_CACHE_KEY, 5_000, {
        persist: false,
      })?.data?.counts ?? {},
  );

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

  // Add custom course modal
  const [showAddCourse, setShowAddCourse] = useState(false);
  const [newCourseCode, setNewCourseCode] = useState('');
  const [newCourseName, setNewCourseName] = useState('');
  const [newCourseCat, setNewCourseCat] = useState<string>(CUSTOM_COURSE_DEFAULT_CATEGORY);
  const [newCourseDesc, setNewCourseDesc] = useState('');
  const [newCourseSchool, setNewCourseSchool] = useState<string>(
    () => (studyTrack === 'thpt' ? THPT_SCHOOL_NAME : profile?.school || HNUE_SCHOOL_NAME),
  );
  const [creatingCourse, setCreatingCourse] = useState(false);
  const [courseError, setCourseError] = useState('');

  // Edit / Delete custom course modals
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [editCourseCode, setEditCourseCode] = useState('');
  const [editCourseName, setEditCourseName] = useState('');
  const [editCourseCat, setEditCourseCat] = useState<string>(CUSTOM_COURSE_DEFAULT_CATEGORY);
  const [editCourseDesc, setEditCourseDesc] = useState('');
  const [editCourseSchool, setEditCourseSchool] = useState('');
  const [editCourseError, setEditCourseError] = useState('');
  const [savingEditCourse, setSavingEditCourse] = useState(false);
  const [adminCourseEditNote, setAdminCourseEditNote] = useState('');
  const isAdmin = isAdminEmail(user?.email);

  const [deletingCourse, setDeletingCourse] = useState<Course | null>(null);
  const [deletingCourseBusy, setDeletingCourseBusy] = useState(false);
  const [deleteCourseError, setDeleteCourseError] = useState('');

  useEffect(() => {
    if (profile?.school) {
      setNewCourseSchool((prev) => prev || profile.school);
      if (
        !searchParams.get('scope') &&
        studyTrack === 'university' &&
        profile.school !== HNUE_SCHOOL_NAME &&
        profile.school !== THPT_SCHOOL_NAME &&
        profile.school !== ENGLISH_SCHOOL_NAME
      ) {
        setSchoolScope((prev) => (prev === 'hnue' ? 'my_school' : prev));
      }
    }
  }, [profile?.school, studyTrack, searchParams]);

  const prevStudyTrackRef = React.useRef(studyTrack);
  useEffect(() => {
    if (prevStudyTrackRef.current !== studyTrack) {
      prevStudyTrackRef.current = studyTrack;
      if (!searchParams.get('scope')) {
        setSchoolScope(
          studyTrack === 'thpt'
            ? 'thpt'
            : studyTrack === 'english'
              ? 'english'
              : profile?.school &&
                  profile.school !== HNUE_SCHOOL_NAME &&
                  profile.school !== THPT_SCHOOL_NAME &&
                  profile.school !== ENGLISH_SCHOOL_NAME
                ? 'my_school'
                : 'hnue',
        );
      }
    }
  }, [studyTrack, profile?.school, searchParams]);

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
      { isActive, ttlMs: COURSES_CACHE_TTL_MS, persist: true },
    );

    void loadSWR<CourseMaterialCountsMap>(
      COURSE_MATERIAL_COUNTS_CACHE_KEY,
      fetchCourseMaterialCounts,
      (map) => setMaterialCounts(map),
      { isActive, ttlMs: COURSE_MATERIAL_COUNTS_CACHE_TTL_MS, persist: true },
    );

    void loadSWR<StudyNote[]>(
      STUDY_NOTES_CACHE_KEY,
      async () => {
        const cdnNotes = await fetchFromR2Cdn<StudyNote[]>('catalog/study_notes.json');
        if (Array.isArray(cdnNotes) && cdnNotes.length > 0) {
          return cdnNotes;
        }
        const res = await queryPublicWithFallback((client) =>
          client
            .from('study_notes')
            .select(
              'id, title, summary, content, course_id, language, grade_level, is_official, author_id, created_at, updated_at, course:courses(*), author:profiles(id, full_name, student_class, school, avatar_url)',
            )
            .order('is_official', { ascending: false })
            .order('created_at', { ascending: false }),
        );
        return (res.data as unknown as StudyNote[]) ?? [];
      },
      (list) => setStudyNotes(list),
      { isActive, ttlMs: 20 * 1000, persist: true },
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

    void loadSWR<CoursesQuizzesCachePayload>(
      quizzesCacheKey,
      async () => {
        const cdnQuizzes = await fetchFromR2Cdn<Quiz[]>('catalog/quizzes.json');
        const usedR2Cdn = Array.isArray(cdnQuizzes) && cdnQuizzes.length > 0;
        const [publicRes, myRes, rRes, fRes] = await Promise.all([
          usedR2Cdn
            ? Promise.resolve({ data: cdnQuizzes, error: null })
            : queryPublicWithFallback((client) =>
                client
                  .from('quizzes')
                  .select(
                    '*, course:courses(*), author:profiles!quizzes_author_id_fkey(id, full_name, student_class, avatar_url), questions(question_type), attempts(count)',
                  )
                  .eq('visibility', 'public')
                  .order('is_official', { ascending: false })
                  .order('created_at', { ascending: false })
                  .limit(300),
              ),
          user
            ? supabase
                .from('quizzes')
                .select(
                  '*, course:courses(*), author:profiles!quizzes_author_id_fkey(id, full_name, student_class, avatar_url), questions(question_type), attempts(count)',
                )
                .eq('author_id', user.id)
                .neq('visibility', 'public')
                .order('created_at', { ascending: false })
                .limit(100)
            : Promise.resolve({ data: null, error: null }),
          usedR2Cdn
            ? Promise.resolve({ data: null })
            : queryPublicWithFallback((client) =>
                client.from('quiz_ratings').select('quiz_id, rating').limit(2000),
              ),
          user
            ? isCfPrimaryActive()
              ? cfFollows
                  .getIds(user.id)
                  .then((r) => ({ data: r.followingIds.map((id) => ({ following_id: id })) }))
                  .catch(() => ({ data: null }))
              : supabase.from('user_follows').select('following_id').eq('follower_id', user.id)
            : Promise.resolve({ data: null }),
        ]);

        if (publicRes.error) throw publicRes.error;
        const ratingMap = rRes.data
          ? aggregateRatingsByQuiz(rRes.data as Array<{ quiz_id: string; rating: number }>)
          : new Map();
        type RawCoursesQuizRow = Quiz & {
          questions?: RawQuizQuestionMeta[];
          attempts?: Array<{ count: number }>;
        };
        const mergedMap = new Map<string, RawCoursesQuizRow>();
        for (const row of (publicRes.data as RawCoursesQuizRow[]) ?? []) {
          mergedMap.set(row.id, row);
        }
        for (const row of (myRes.data as RawCoursesQuizRow[] | null) ?? []) {
          const existing = mergedMap.get(row.id);
          const existingCount = existing
            ? (existing.attempt_count ?? existing.attempts?.[0]?.count ?? 0)
            : 0;
          const myCount = row.attempt_count ?? row.attempts?.[0]?.count ?? 0;
          const bestCount = Math.max(existingCount, myCount);
          mergedMap.set(row.id, {
            ...row,
            attempt_count: bestCount,
            attempts: [{ count: bestCount }],
            rating_avg: existing?.rating_avg ?? row.rating_avg,
            rating_count: existing?.rating_count ?? row.rating_count,
          });
        }
        const mergedRows = Array.from(mergedMap.values()).sort((a, b) => {
          if (Boolean(a.is_official) !== Boolean(b.is_official)) {
            return a.is_official ? -1 : 1;
          }
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        });
        const mapped: CourseQuizItem[] = mergedRows.map((q) => {
          const r = ratingMap.get(q.id);
          const qRows = Array.isArray(q.questions) ? q.questions : [];
          let totalWeight = 0;
          let hasMcq = false;
          let hasTf = false;
          let hasShort = false;
          for (const item of qRows) {
            totalWeight += getQuestionMaxWeight({
              question_type: item.question_type ?? undefined,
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
            attempt_count: q.attempt_count ?? q.attempts?.[0]?.count ?? 0,
            rating_avg: r?.avg ?? q.rating_avg ?? 0,
            rating_count: r?.count ?? q.rating_count ?? 0,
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
        ttlMs: 20 * 1000,
        persist: true,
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

  const mergedQuizzes = useMemo(() => {
    const seenIds = new Set(quizzes.map((q) => q.id));
    const extraFromCollections: CourseQuizItem[] = [];

    for (const col of publicCollections) {
      if (col.visibility !== 'public') continue;
      for (const item of col.items ?? []) {
        const rawQuiz = item?.quiz;
        if (!rawQuiz?.id || rawQuiz.is_archived || seenIds.has(rawQuiz.id)) continue;
        seenIds.add(rawQuiz.id);
        extraFromCollections.push(enrichCollectionQuiz(rawQuiz, allCourses));
      }
    }

    if (extraFromCollections.length === 0) return quizzes;
    return [...quizzes, ...extraFromCollections].sort((a, b) => {
      if (Boolean(a.is_official) !== Boolean(b.is_official)) {
        return a.is_official ? -1 : 1;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [quizzes, publicCollections, allCourses]);

  useEffect(() => {
    if (!isThpt && gradeFilter !== 'all') setGradeFilter('all');
  }, [isThpt, gradeFilter]);

  const baseFilteredQuizzes = useMemo(() => {
    const qNorm = normalizeVietnamese(query);
    return mergedQuizzes.filter((quiz) => {
      if (selectedCourseId === 'all' && !matchesStudyTrackCourse(quiz.course, studyTrack)) {
        return false;
      }
      if (
        !isThpt &&
        !isEnglish &&
        selectedCourseId === 'all' &&
        !matchesCourseSchoolScope(quiz.course?.school, schoolScope, profile?.school)
      ) {
        return false;
      }
      if (selectedCategory !== 'Tất cả' && quiz.course?.category !== selectedCategory) return false;
      if (selectedCourseId !== 'all' && quiz.course_id !== selectedCourseId) return false;
      if (
        selectedDifficulty !== 'all' &&
        normalizeQuizDifficulty(quiz.difficulty) !== selectedDifficulty
      ) {
        return false;
      }
      if (isThpt && gradeFilter !== 'all' && normalizeGradeLevel(quiz.grade_level) !== gradeFilter) {
        return false;
      }
      if (languageFilter !== 'all' && (quiz.language || 'vi') !== languageFilter) {
        return false;
      }
      if (purposeFilter !== 'all' && (quiz.purpose || 'exam') !== purposeFilter) {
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
        `${quiz.title} ${parseQuizDescription(quiz.description).cleanDescription} ${quiz.share_code} ${quiz.course?.name || ''} ${quiz.course?.code || ''} ${quiz.author?.full_name || ''}`,
      ).includes(qNorm);
    });
  }, [
    mergedQuizzes,
    selectedCategory,
    selectedCourseId,
    selectedDifficulty,
    gradeFilter,
    isThpt,
    isEnglish,
    studyTrack,
    languageFilter,
    purposeFilter,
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
    schoolScope,
    profile?.school,
  ]);

  const archivedCount = useMemo(
    () => baseFilteredQuizzes.filter((q) => Boolean(q.is_archived)).length,
    [baseFilteredQuizzes],
  );

  const activeFilterCount =
    (selectedCourseId !== 'all' ? 1 : 0) +
    (selectedDifficulty !== 'all' ? 1 : 0) +
    (isThpt && gradeFilter !== 'all' ? 1 : 0) +
    (languageFilter !== 'all' ? 1 : 0) +
    (purposeFilter !== 'all' ? 1 : 0) +
    (completionFilter !== 'all' ? 1 : 0) +
    (formatFilter !== 'all' ? 1 : 0) +
    (onlyBookmarked ? 1 : 0) +
    (showArchived ? 1 : 0) +
    (onlyMine ? 1 : 0) +
    (onlyFollowing ? 1 : 0);

  const clearAllFilters = () => {
    setSelectedCourseId('all');
    setSelectedDifficulty('all');
    setGradeFilter('all');
    setLanguageFilter('all');
    setPurposeFilter('all');
    setCompletionFilter('all');
    setFormatFilter('all');
    setOnlyBookmarked(false);
    setShowArchived(false);
    setOnlyMine(false);
    setOnlyFollowing(false);
  };

  const filteredQuizzes = useMemo(() => {
    const visible = showArchived
      ? baseFilteredQuizzes
      : baseFilteredQuizzes.filter((q) => !q.is_archived);

    return [...visible].sort((a, b) => {
      const aArchived = a.is_archived ? 1 : 0;
      const bArchived = b.is_archived ? 1 : 0;
      if (aArchived !== bArchived) return aArchived - bArchived;

      if (selectedCourseId !== 'all') {
        const aFeatured = a.is_author_featured && !a.is_archived ? 1 : 0;
        const bFeatured = b.is_author_featured && !b.is_archived ? 1 : 0;
        if (bFeatured !== aFeatured) return bFeatured - aFeatured;
      }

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
    const url = appendUpdatedVersionParam(buildOriginPathUrl(`quiz/${quiz.id}`), quiz);
    navigator.clipboard.writeText(url);
    setCopiedId(quiz.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDeleteQuiz = async (quizId: string) => {
    if (!window.confirm('Bạn chắc chắn muốn xóa bộ đề này? Mọi câu hỏi và lịch sử làm bài của đề sẽ bị xóa.')) {
      return;
    }
    let ok = false;
    if (isCfPrimaryActive()) {
      try {
        await cfContent.deleteQuizzes([quizId]);
        ok = true;
      } catch {
        ok = false;
      }
    } else {
      const { error } = await supabase.from('quizzes').delete().eq('id', quizId);
      ok = !error;
      if (ok) syncRecordToD1('quizzes', quizId);
    }
    if (ok) {
      markR2CatalogJustUpdated();
      setQuizzes((prev) => prev.filter((q) => q.id !== quizId));
      invalidateCache('quizzes:');
      invalidateCache('notes:');
      invalidateCache('courses:material-counts');
      invalidateCache('collections:');
      invalidateCache('omr:');
      invalidateCache('leaderboard:');
      invalidateCache('dashboard:');
    }
  };

  const courses = useMemo(() => {
    const list = sortCoursesByMaterials(
      filterVisibleCourses(allCourses, selectedCourseId !== 'all' ? [selectedCourseId] : []).filter(
        (c) => matchesStudyTrackCourse(c, studyTrack),
      ),
      materialCounts,
    );
    if (!isEnglish) return list;
    return [...list].sort((a, b) => {
      const aNative = isEnglishCourseContext({ courseCode: a.code, courseSchool: a.school }) ? 0 : 1;
      const bNative = isEnglishCourseContext({ courseCode: b.code, courseSchool: b.school }) ? 0 : 1;
      return aNative - bNative;
    });
  }, [allCourses, selectedCourseId, materialCounts, studyTrack, isEnglish]);

  const { filteredCourseCards, emptyCourseCardsCount } = useMemo(() => {
    const qNorm = normalizeVietnamese(query);
    const matching = courses.filter((c) => {
      if (!isThpt && !isEnglish && !matchesCourseSchoolScope(c.school, schoolScope, profile?.school)) return false;
      if (selectedCategory !== 'Tất cả' && c.category !== selectedCategory) return false;
      if (!qNorm) return true;
      return normalizeVietnamese(
        `${c.code} ${c.name} ${c.description} ${c.category} ${c.school || ''}`,
      ).includes(qNorm);
    });
    let emptyCount = 0;
    for (const c of matching) {
      const cnt = getCourseMaterialCount(materialCounts, c.id);
      if (cnt.quizzesCount + cnt.notesCount === 0) emptyCount += 1;
    }
    const visible =
      isThpt || isEnglish || showEmptyCourses || Boolean(qNorm)
        ? matching
        : matching.filter((c) => {
            const cnt = getCourseMaterialCount(materialCounts, c.id);
            return cnt.quizzesCount + cnt.notesCount > 0;
          });
    return { filteredCourseCards: visible, emptyCourseCardsCount: emptyCount };
  }, [courses, selectedCategory, query, isThpt, isEnglish, schoolScope, profile?.school, materialCounts, showEmptyCourses]);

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
    if (isCfPrimaryActive()) {
      try {
        const created = await cfContent.saveCourse({
          code: codeClean,
          name: nameClean,
          category: newCourseCat,
          description: newCourseDesc.trim(),
          school: newCourseSchool.trim() || SHARED_OTHER_SCHOOL_NAME,
        });
        setAllCourses((prev) => [...prev, created]);
        setSelectedCategory('Tất cả');
        setSelectedCourseId(created.id);
        setShowAddCourse(false);
        setNewCourseCode('');
        setNewCourseName('');
        setNewCourseDesc('');
        invalidateCache(COURSES_CACHE_KEY);
        invalidateCache('courses:');
      } catch (err) {
        setCourseError(err instanceof Error ? err.message : 'Không thể tạo học phần.');
      } finally {
        setCreatingCourse(false);
      }
      return;
    }

    const { data, error } = await supabase
      .from('courses')
      .insert({
        code: codeClean,
        name: nameClean,
        category: newCourseCat,
        description: newCourseDesc.trim(),
        school: newCourseSchool.trim() || SHARED_OTHER_SCHOOL_NAME,
        created_by: user.id,
        is_official: false,
      })
      .select('*')
      .single();
    setCreatingCourse(false);
    if (!error && data) {
      const created = data as Course;
      setAllCourses((prev) => [...prev, created]);
      setSelectedCategory('Tất cả');
      setSelectedCourseId(created.id);
      setShowAddCourse(false);
      setNewCourseCode('');
      setNewCourseName('');
      setNewCourseDesc('');
      invalidateCache(COURSES_CACHE_KEY);
      invalidateCache('courses:');
      syncRecordToD1('courses', created.id);
      try {
        const freshCourses = await fetchAllCourses({ bypassCache: true });
        setAllCourses(freshCourses);
        setCached(COURSES_CACHE_KEY, freshCourses, { persist: true });
      } catch {
        // Ignore direct refresh failure; state already updated optimistically
      }
    } else if (error) {
      if (error.code === '23505') {
        invalidateCache(COURSES_CACHE_KEY);
        invalidateCache('courses:');
        try {
          const freshCourses = await fetchAllCourses({ bypassCache: true });
          setAllCourses(freshCourses);
          setCached(COURSES_CACHE_KEY, freshCourses, { persist: true });
        } catch {
          // Ignore direct refresh failure
        }
      }
      setCourseError(
        error.code === '23505'
          ? `Mã học phần "${codeClean}" đã tồn tại trong hệ thống.`
          : error.message,
      );
    }
  };

  const handleStartEditCourse = (course: Course) => {
    setEditingCourse(course);
    setEditCourseCode(course.code);
    setEditCourseName(course.name);
    setEditCourseCat(course.category || CUSTOM_COURSE_DEFAULT_CATEGORY);
    setEditCourseDesc(course.description || '');
    setEditCourseSchool(course.school || SHARED_OTHER_SCHOOL_NAME);
    setEditCourseError('');
    setAdminCourseEditNote('');
  };

  const handleSaveEditCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !editingCourse) return;
    setEditCourseError('');

    const codeClean = editCourseCode.trim().toUpperCase();
    const nameClean = editCourseName.trim();
    const validationError = validateNewCourse(
      { code: codeClean, name: nameClean },
      allCourses,
      customCoursesCount,
      { excludeCourseId: editingCourse.id },
    );
    if (validationError) {
      setEditCourseError(validationError);
      return;
    }

    setSavingEditCourse(true);
    if (isCfPrimaryActive()) {
      try {
        const updated = await cfContent.saveCourse({
          id: editingCourse.id,
          code: codeClean,
          name: nameClean,
          category: editCourseCat,
          description: editCourseDesc.trim(),
          school: editCourseSchool.trim() || SHARED_OTHER_SCHOOL_NAME,
        });
        if (isAdmin && editingCourse.created_by && editingCourse.created_by !== user.id) {
          await sendAdminEditNotification({
            ownerId: editingCourse.created_by,
            adminUserId: user.id,
            targetType: 'course',
            targetId: updated.id,
            targetTitle: `${updated.code} — ${updated.name}`,
            editNote: adminCourseEditNote,
          });
        }
        setAllCourses((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        setQuizzes((prev) =>
          prev.map((q) => (q.course_id === updated.id ? { ...q, course: updated } : q)),
        );
        invalidateCache(COURSES_CACHE_KEY);
        invalidateCache('courses:');
        invalidateCache('quizzes:');
        setEditingCourse(null);
      } catch (err) {
        setEditCourseError(err instanceof Error ? err.message : 'Không thể cập nhật học phần.');
      } finally {
        setSavingEditCourse(false);
      }
      return;
    }

    const { data, error } = await supabase
      .from('courses')
      .update({
        code: codeClean,
        name: nameClean,
        category: editCourseCat,
        description: editCourseDesc.trim(),
        school: editCourseSchool.trim() || SHARED_OTHER_SCHOOL_NAME,
      })
      .eq('id', editingCourse.id)
      .select('*')
      .single();
    setSavingEditCourse(false);

    if (!error && data) {
      const updated = data as Course;
      if (isAdmin && editingCourse.created_by && editingCourse.created_by !== user.id) {
        await sendAdminEditNotification({
          ownerId: editingCourse.created_by,
          adminUserId: user.id,
          targetType: 'course',
          targetId: updated.id,
          targetTitle: `${updated.code} — ${updated.name}`,
          editNote: adminCourseEditNote,
        });
      }
      setAllCourses((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setQuizzes((prev) =>
        prev.map((q) => (q.course_id === updated.id ? { ...q, course: updated } : q)),
      );
      invalidateCache(COURSES_CACHE_KEY);
      invalidateCache('courses:');
      invalidateCache('quizzes:');
      syncRecordToD1('courses', updated.id);
      setEditingCourse(null);
      try {
        const freshCourses = await fetchAllCourses({ bypassCache: true });
        setAllCourses(freshCourses);
        setCached(COURSES_CACHE_KEY, freshCourses, { persist: true });
      } catch {
        // Ignore direct refresh failure
      }
    } else if (error) {
      if (error.code === '23505') {
        invalidateCache(COURSES_CACHE_KEY);
        invalidateCache('courses:');
        try {
          const freshCourses = await fetchAllCourses({ bypassCache: true });
          setAllCourses(freshCourses);
          setCached(COURSES_CACHE_KEY, freshCourses, { persist: true });
        } catch {
          // Ignore direct refresh failure
        }
      }
      setEditCourseError(
        error.code === '23505'
          ? `Mã học phần "${codeClean}" đã tồn tại trong hệ thống.`
          : error.message,
      );
    }
  };

  const handleConfirmDeleteCourse = async () => {
    if (!user || !deletingCourse || deletingCourseBusy) return;
    setDeletingCourseBusy(true);
    setDeleteCourseError('');
    const targetId = deletingCourse.id;

    try {
      if (isCfPrimaryActive()) {
        await cfContent.deleteCourse(targetId);
      } else {
        // Detach any quizzes/study_notes owned by current user (or linked where permitted) before deleting course
        await supabase
          .from('quizzes')
          .update({ course_id: null })
          .eq('course_id', targetId)
          .eq('author_id', user.id);
        await supabase
          .from('study_notes')
          .update({ course_id: null })
          .eq('course_id', targetId)
          .eq('author_id', user.id);

        const { error } = await supabase.from('courses').delete().eq('id', targetId);
        if (error) throw error;
        syncRecordToD1('courses', targetId);
      }

      setAllCourses((prev) => prev.filter((c) => c.id !== targetId));
      setQuizzes((prev) =>
        prev.map((q) => (q.course_id === targetId ? { ...q, course_id: null, course: null } : q)),
      );
      if (selectedCourseId === targetId) {
        setSelectedCourseId('all');
      }
      invalidateCache(COURSES_CACHE_KEY);
      invalidateCache('courses:');
      invalidateCache('quizzes:');
      invalidateCache('notes:');
      setDeletingCourse(null);
      try {
        const freshCourses = await fetchAllCourses({ bypassCache: true });
        setAllCourses(freshCourses);
        setCached(COURSES_CACHE_KEY, freshCourses, { persist: true });
      } catch {
        // Ignore direct refresh failure
      }
    } catch (err) {
      setDeleteCourseError(
        err instanceof Error
          ? err.message
          : 'Không thể xóa học phần này (có thể còn tài liệu của thành viên khác liên kết tới).',
      );
    } finally {
      setDeletingCourseBusy(false);
    }
  };

  const selectedCourse = courses.find((c) => c.id === selectedCourseId);
  const selectedCourseCounts = selectedCourse
    ? getCourseMaterialCount(materialCounts, selectedCourse.id)
    : null;
  const pinnedCourses = useMemo(
    () =>
      pinnedIds
        .map((id) => allCourses.find((c) => c.id === id))
        .filter((c): c is Course => Boolean(c)),
    [pinnedIds, allCourses],
  );
  const scopedCourseIds = useMemo(
    () =>
      courses
        .filter((c) => {
          if (!isThpt && !isEnglish && !matchesCourseSchoolScope(c.school, schoolScope, profile?.school)) {
            return false;
          }
          if (selectedCategory !== 'Tất cả' && c.category !== selectedCategory) return false;
          return true;
        })
        .map((c) => c.id),
    [courses, isThpt, isEnglish, schoolScope, profile?.school, selectedCategory],
  );

  const scopedStudyNotes = useMemo(() => {
    const scopedSet = new Set(scopedCourseIds);
    return studyNotes.filter((note) => {
      if (selectedCourseId !== 'all') {
        if (note.course_id !== selectedCourseId) return false;
      } else if (!scopedSet.has(note.course_id)) {
        return false;
      }
      if (isThpt && gradeFilter !== 'all' && normalizeGradeLevel(note.grade_level) !== gradeFilter) {
        return false;
      }
      return true;
    });
  }, [studyNotes, selectedCourseId, scopedCourseIds, isThpt, gradeFilter]);

  const tabNotesCount = useMemo(() => {
    if (studyNotes.length > 0) {
      return scopedStudyNotes.filter((n) => !parseVideoStudyNote(n).isVideo).length;
    }
    if (selectedCourseId !== 'all') {
      return getCourseMaterialCount(materialCounts, selectedCourseId).notesCount;
    }
    return scopedCourseIds.reduce(
      (sum, id) => sum + getCourseMaterialCount(materialCounts, id).notesCount,
      0,
    );
  }, [studyNotes.length, scopedStudyNotes, materialCounts, selectedCourseId, scopedCourseIds]);

  const tabVideosCount = useMemo(
    () => scopedStudyNotes.filter((n) => parseVideoStudyNote(n).isVideo).length,
    [scopedStudyNotes],
  );

  const tabCollectionsCount = useMemo(() => {
    const courseById = new Map(allCourses.map((c) => [c.id, c]));
    const pub = publicCollections.filter((col) => {
      if (col.visibility !== 'public') return false;
      const resolvedCourse =
        col.course ??
        (col.course_id ? courseById.get(col.course_id) : undefined) ??
        col.items?.find((it) => it.quiz?.course)?.quiz?.course;
      return matchesStudyTrackCourse(resolvedCourse, studyTrack);
    });
    if (selectedCourseId !== 'all') {
      return pub.filter((c) => c.course_id === selectedCourseId).length;
    }
    return pub.length;
  }, [publicCollections, allCourses, studyTrack, selectedCourseId]);

  const courseTerm = isEnglish ? 'chứng chỉ' : isThpt ? 'môn học' : 'học phần';
  const courseTermCap = isEnglish ? 'Chứng chỉ' : isThpt ? 'Môn học' : 'Học phần';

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
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            {selectedCourse && <CourseIcon course={selectedCourse} size="md" />}
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
              {selectedCourse
                ? `${selectedCourse.code} — ${selectedCourse.name}`
                : isEnglish
                  ? 'Chứng Chỉ & Kho Đề Tiếng Anh'
                  : isThpt
                    ? 'Môn Học & Kho Tài Liệu THPT'
                    : 'Học Phần & Kho Tài Liệu'}
            </h1>
            {selectedCourseCounts ? (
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
            ) : !loading && quizzes.length > 0 ? (
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                {filteredQuizzes.length !== quizzes.length
                  ? `${filteredQuizzes.length}/${quizzes.length} bộ đề`
                  : `${quizzes.length} bộ đề`}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {selectedCourse
              ? selectedCourse.description
              : isEnglish
                ? 'Luyện tập Reading & Use of English cho Cambridge PET, TOEIC, VSTEP, IELTS và Destination Grammar (kèm đề liên thông ENGL101E–105E)'
                : isThpt
                  ? 'Tìm kiếm và luyện tập theo từng môn học chuẩn GDPT 2018 (Lớp 10–12 & Ôn thi THPTQG)'
                  : 'Tìm kiếm và luyện tập theo từng học phần HNUE hoặc môn tự chọn từ ngành & trường khác'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isEnglish && selectedCourse && isBridgedEnglishCourseCode(selectedCourse.code) && (
            <a
              href={`${ENGLISH_ORIGIN}/courses`}
              onClick={(e) => {
                if (!isProductionIamJuliesDomain()) {
                  e.preventDefault();
                  setStudyTrack('english');
                  navigate('/courses');
                }
              }}
              className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3.5 py-2 text-xs font-extrabold text-teal-700 transition hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300"
            >
              🌐 Luyện thêm đề PET tại Eng Quiz →
            </a>
          )}
          {selectedCourse && (
            <button
              type="button"
              onClick={() => togglePin(selectedCourse.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                isPinned(selectedCourse.id)
                  ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <Pin className={`h-4 w-4 ${isPinned(selectedCourse.id) ? 'fill-current' : ''}`} />
              {isPinned(selectedCourse.id) ? `Đã ghim ${courseTerm}` : `Ghim ${courseTerm}`}
            </button>
          )}
          {user && (
            <button
              type="button"
              onClick={() => setShowAddCourse((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" /> Thêm {courseTerm}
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
            className="hnue-spring-btn hnue-cta-gloss inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" /> Tạo bộ đề mới
          </Link>
        </div>
      </div>

      {!user && <GuestNoticeBanner />}

      {/* 4-Tab Switcher: Học phần -> Đề thi -> Lý thuyết -> Tuyển tập */}
      <div className="flex justify-center border-b border-slate-200/80 pb-3 dark:border-slate-800/80">
        <LiquidSegmentedTabs
          value={activeContentTab}
          onChange={setActiveContentTab}
          scrollable
          ariaLabel="Danh mục kho học liệu"
          items={[
            {
              id: 'courses',
              label: `${courseTermCap} (${filteredCourseCards.length})`,
              icon: <Layers className="h-4 w-4" />,
              capsuleClassName: 'bg-gradient-to-b from-amber-500 to-amber-600',
            },
            {
              id: 'quizzes',
              label: `Đề thi (${filteredQuizzes.length})`,
              icon: <BookOpen className="h-4 w-4" />,
            },
            {
              id: 'notes',
              label: `Lý thuyết (${tabNotesCount})`,
              icon: <FileText className="h-4 w-4" />,
              capsuleClassName: 'bg-gradient-to-b from-emerald-500 to-emerald-600',
            },
            {
              id: 'collections',
              label: `Tuyển tập (${tabCollectionsCount})`,
              icon: <FolderKanban className="h-4 w-4" />,
              capsuleClassName: 'bg-gradient-to-b from-violet-500 to-violet-600',
            },
            {
              id: 'videos',
              label: `Video (${tabVideosCount})`,
              icon: <PlayCircle className="h-4 w-4" />,
              capsuleClassName: 'bg-gradient-to-b from-rose-500 to-rose-600',
            },
          ]}
        />
      </div>

      {/* Pinned courses strip (in Học phần tab, or compact bar when browsing quizzes) */}
      {activeContentTab === 'courses' && pinnedCourses.length > 0 && (
        <section className="rounded-2xl border border-amber-200/80 bg-amber-50/50 p-3.5 dark:border-amber-900/50 dark:bg-amber-950/20">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-amber-800 uppercase dark:text-amber-300">
              <Pin className="h-3.5 w-3.5 fill-current" />
              {courseTermCap} đã ghim của tôi ({pinnedCourses.length})
            </span>
            {selectedCourseId !== 'all' && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCourseId('all');
                  navigate('/courses');
                }}
                className="text-[11px] font-bold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Xem tất cả môn
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {pinnedCourses.map((c) => {
              const cCounts = getCourseMaterialCount(materialCounts, c.id);
              const isSelected = selectedCourseId === c.id;
              return (
                <div
                  key={c.id}
                  className={`hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs'
                      : 'border-amber-200 bg-white text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
                  }`}
                >
                  <Link
                    to={`/courses/${c.id}`}
                    className="inline-flex items-center gap-1.5 font-bold"
                  >
                    <span className="font-extrabold">{c.code}</span>
                    <span className="max-w-[180px] truncate font-semibold">{c.name}</span>
                    <span
                      className={`text-[10px] ${
                        isSelected ? 'text-indigo-100' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      ({cCounts.quizzesCount}đ • {cCounts.notesCount}lt)
                    </span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => togglePin(c.id)}
                    title="Bỏ ghim"
                    aria-label={`Bỏ ghim ${c.name}`}
                    className={`ml-0.5 rounded-md p-0.5 transition ${
                      isSelected
                        ? 'text-indigo-100 hover:bg-indigo-500 hover:text-white'
                        : 'text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60'
                    }`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {showAddCourse && user && (
        <form
          onSubmit={handleCreateCourse}
          className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/20"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-indigo-800 dark:text-indigo-200">
              Thêm {courseTerm} mới (Mã 3–15 ký tự, Tên 3–80 ký tự)
            </span>
            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              Đã tạo {customCoursesCount} {courseTerm}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input
              required
              minLength={3}
              maxLength={15}
              value={newCourseCode}
              onChange={(e) => setNewCourseCode(e.target.value)}
              placeholder={
                isEnglish
                  ? 'Mã môn (VD: ENG-PET)'
                  : isThpt
                    ? 'Mã môn (VD: THPT-TOAN)'
                    : 'Mã môn (VD: CHEM405)'
              }
              className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 uppercase dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <input
              required
              minLength={3}
              maxLength={80}
              value={newCourseName}
              onChange={(e) => setNewCourseName(e.target.value)}
              placeholder={`Tên ${courseTerm}`}
              className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <input
              value={newCourseDesc}
              onChange={(e) => setNewCourseDesc(e.target.value)}
              placeholder="Mô tả ngắn"
              className="w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <CustomSelect
              value={newCourseCat}
              onChange={setNewCourseCat}
              options={COURSE_CATEGORIES.map((cat) => ({ value: cat, label: cat }))}
              size="sm"
              ariaLabel={`Nhóm ${courseTerm}`}
              triggerClassName="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 love:border-pink-200 love:bg-white love:text-rose-950"
            />
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <SchoolSelect
                value={newCourseSchool}
                onChange={setNewCourseSchool}
                showLeadingIcon
                placeholder={
                  isEnglish
                    ? 'Chọn đơn vị / Ôn thi Tiếng Anh Quốc tế'
                    : isThpt
                      ? 'Chọn phạm vi trường / Ôn thi THPT Quốc gia'
                      : 'Chọn trường đại học (hoặc để trống cho Dùng chung / Trường khác)'
                }
                triggerClassName="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="button"
              onClick={() => setNewCourseSchool(SHARED_OTHER_SCHOOL_NAME)}
              className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                newCourseSchool === SHARED_OTHER_SCHOOL_NAME
                  ? 'border-indigo-500 bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                  : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              Dùng chung / Trường khác
            </button>
            <button
              type="submit"
              disabled={creatingCourse}
              className="shrink-0 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              Lưu {courseTerm}
            </button>
          </div>

          {courseError && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {courseError}
            </p>
          )}
        </form>
      )}

      {/* School Scope & Category Pills (for Đề thi & Học phần tabs) */}
      {(activeContentTab === 'quizzes' || activeContentTab === 'courses') && (
        <>
      {/* School Scope (University) OR Grade Level Filter (THPT Quiz) */}
      {isEnglish ? (
        <div className="flex flex-col items-center gap-2 text-xs font-medium">
          <div className="flex flex-wrap items-center justify-center gap-2">
            {(() => {
              const CERT_CHIP_LABELS: Record<string, string> = {
                'ENG-PET': 'Cambridge PET',
                'ENG-TOEIC': 'TOEIC',
                'ENG-VSTEP': 'VSTEP B1–C1',
                'ENG-IELTS': 'IELTS',
                'ENG-GRAM': 'Grammar & Vocab',
                'ENG-GRAMMAR': 'Grammar & Vocab',
              };
              const certOrder = ['ENG-PET', 'ENG-TOEIC', 'ENG-VSTEP', 'ENG-IELTS', 'ENG-GRAM'];
              const certCourses = certOrder
                .map((code) =>
                  courses.find((c) => {
                    const upper = String(c.code || '').trim().toUpperCase();
                    return upper === code || (code === 'ENG-GRAM' && upper === 'ENG-GRAMMAR');
                  }),
                )
                .filter((c): c is Course => Boolean(c));
              if (certCourses.length === 0) return null;
              return (
                <>
                  {selectedCourseId !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setSelectedCourseId('all')}
                      className="hnue-spring-btn hnue-glass-surface rounded-full border border-white/75 bg-white/80 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-white dark:border-white/12 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Tất cả chứng chỉ
                    </button>
                  )}
                  {certCourses.map((cert) => {
                    const normalizedCode = String(cert.code || '').trim().toUpperCase();
                    const active = selectedCourseId === cert.id;
                    return (
                      <button
                        key={cert.id}
                        type="button"
                        onClick={() => {
                          if (active) {
                            setSelectedCourseId('all');
                          } else {
                            setSelectedCourseId(cert.id);
                            if (activeContentTab === 'courses') {
                              setActiveContentTab('quizzes');
                            }
                          }
                        }}
                        className={`hnue-spring-btn inline-flex items-center gap-1.5 rounded-full py-1 pr-3 pl-1.5 text-xs font-bold transition ${
                          active
                            ? 'hnue-tab-active bg-gradient-to-b from-emerald-600 to-teal-700 text-white'
                            : 'hnue-glass-surface border border-white/75 bg-white/85 text-slate-700 hover:bg-white dark:border-white/12 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <CourseIcon course={cert} size="xs" />
                        <span>{CERT_CHIP_LABELS[normalizedCode] || cert.name}</span>
                      </button>
                    );
                  })}
                </>
              );
            })()}
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200/80 bg-teal-50/80 px-3.5 py-1 text-[11px] font-bold text-teal-700 dark:border-teal-800/60 dark:bg-teal-950/50 dark:text-teal-300">
            🌐 Bao gồm 5 chứng chỉ Quốc tế &amp; bộ đề PET liên thông (ENGL101E–105E)
          </span>
        </div>
      ) : isThpt ? (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
            <Layers className="h-3.5 w-3.5" /> Khối lớp:
          </span>
          {(
            [
              { id: 'all' as const, label: 'Tất cả' },
              ...GRADE_LEVEL_OPTIONS.map((g) => ({ id: g.value, label: g.label })),
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setGradeFilter(item.id)}
              className={`hnue-spring-btn rounded-full px-3.5 py-1.5 text-xs font-bold ${
                gradeFilter === item.id
                  ? 'hnue-tab-active bg-gradient-to-b from-emerald-500 to-teal-600 text-white'
                  : 'hnue-glass-surface border border-white/75 bg-white/80 text-slate-600 hover:bg-white dark:border-white/12 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 dark:text-slate-400">
            <Building2 className="h-3.5 w-3.5" /> Phạm vi trường:
          </span>
          {(
            [
              ...(profile?.school && profile.school !== THPT_SCHOOL_NAME
                ? [{ id: 'my_school' as const, label: 'Trường của tôi' }]
                : []),
              { id: 'hnue' as const, label: 'ĐHSP Hà Nội' },
              { id: 'all' as const, label: 'Tất cả trường ĐH' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSchoolScope(item.id);
                setSearchParams((prev) => {
                  const next = new URLSearchParams(prev);
                  if (item.id === 'hnue') next.delete('scope');
                  else next.set('scope', item.id);
                  return next;
                });
                const nextScoped = courses.filter((c) =>
                  matchesCourseSchoolScope(c.school, item.id, profile?.school),
                );
                if (
                  selectedCategory !== 'Tất cả' &&
                  !nextScoped.some((c) => c.category === selectedCategory)
                ) {
                  setSelectedCategory('Tất cả');
                }
              }}
              className={`hnue-spring-btn rounded-full px-3.5 py-1.5 text-xs font-bold ${
                schoolScope === item.id
                  ? 'hnue-tab-active bg-gradient-to-b from-sky-500 to-sky-600 text-white'
                  : 'hnue-glass-surface border border-white/75 bg-white/80 text-slate-600 hover:bg-white dark:border-white/12 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {/* Category Pills (auto-hide empty categories inside the selected schoolScope) */}
      <div className="flex flex-wrap justify-center gap-2">
        {(() => {
          const scopedCourses =
            isThpt || isEnglish
              ? courses
              : courses.filter((c) =>
                  matchesCourseSchoolScope(c.school, schoolScope, profile?.school),
                );
          const visibleTabs = COURSE_FILTER_TABS.filter((cat) => {
            if (cat === 'Tất cả') return true;
            return scopedCourses.some((c) => c.category === cat);
          });
          return visibleTabs.map((cat) => {
            const active = selectedCategory === cat;
            const count =
              cat === 'Tất cả'
                ? scopedCourses.length
                : scopedCourses.filter((c) => c.category === cat).length;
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
                className={`hnue-spring-btn rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                  active
                    ? 'hnue-dock-active-pill text-white'
                    : 'hnue-glass-surface border border-white/75 bg-white/80 text-slate-600 hover:bg-white dark:border-white/12 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {cat} ({count})
              </button>
            );
          });
        })()}
      </div>

      {/* Compact Search, Sort & Collapsible Filter Bar */}
      <div className="relative z-20 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                const val = e.target.value;
                setQuery(val);
                setSearchParams((prev) => {
                  const next = new URLSearchParams(prev);
                  if (val) next.set('q', val);
                  else next.delete('q');
                  return next;
                });
              }}
              placeholder={
                activeContentTab === 'courses'
                  ? `Tìm theo mã môn (${isEnglish ? 'ENG-PET' : isThpt ? 'THPT-TOAN' : 'PHIS105'}), tên ${courseTerm}, mô tả...`
                  : aiSearchMode
                    ? 'Nhập ý tưởng hoặc nội dung câu hỏi để tìm bằng AI...'
                    : `Tìm theo tên đề, mã đề (${isEnglish ? 'ENG01' : isThpt ? 'THPT01' : 'CHEM01'}), ${courseTerm}...`
              }
              className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
            />
          </div>
          <button
            type="button"
            onClick={() => setAiSearchMode((v) => !v)}
            aria-pressed={aiSearchMode}
            className={`hnue-spring-btn inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
              aiSearchMode
                ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm love:border-pink-500 love:bg-pink-500'
                : 'border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/50'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            ✨ Tìm theo ý AI
          </button>
          {activeContentTab === 'quizzes' && (
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1 sm:w-56 sm:flex-initial">
                <CustomSelect<'newest' | 'highest_rated' | 'most_attempted' | 'heaviest' | 'lightest'>
                  value={sortBy}
                  onChange={setSortBy}
                  align="right"
                  ariaLabel="Sắp xếp bộ đề"
                  options={[
                    { value: 'newest', label: 'Mới nhất' },
                    { value: 'highest_rated', label: 'Đánh giá cao nhất' },
                    { value: 'most_attempted', label: 'Phổ biến nhất' },
                    { value: 'heaviest', label: 'Nặng nhất (nhiều trọng số)' },
                    { value: 'lightest', label: 'Nhẹ nhất (làm nhanh)' },
                  ]}
                  triggerClassName="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 love:border-pink-200 love:bg-white love:text-rose-950"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                aria-expanded={showFilters}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                  showFilters || activeFilterCount > 0
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Filter className="h-3.5 w-3.5 shrink-0" />
                <span>Bộ lọc</span>
                {activeFilterCount > 0 && (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 text-[10px] font-extrabold text-white">
                    {activeFilterCount}
                  </span>
                )}
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${showFilters ? 'rotate-180' : ''}`}
                />
              </button>
            </div>
          )}
        </div>

        {activeContentTab === 'quizzes' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Ngôn ngữ đề:
            </span>
            {(
              [
                { value: 'all' as const, label: 'Tất cả' },
                { value: 'vi' as const, label: 'Tiếng Việt' },
                { value: 'en' as const, label: '🌐 Tiếng Anh' },
              ] as const
            ).map((opt) => {
              const active = languageFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setLanguageFilter(opt.value)}
                  className={`rounded-xl border px-2.5 py-1 text-xs font-bold transition ${
                    active
                      ? opt.value === 'en'
                        ? 'border-sky-500 bg-sky-600 text-white shadow-xs'
                        : 'border-indigo-500 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Mục đích:
            </span>
            {(
              [
                { value: 'all' as const, label: 'Tất cả' },
                { value: 'learn_new' as const, label: '🌱 Học bài mới' },
                { value: 'exam' as const, label: '📝 Kiểm tra' },
              ] as const
            ).map((opt) => {
              const active = purposeFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setPurposeFilter(opt.value)}
                  className={`rounded-xl border px-2.5 py-1 text-xs font-bold transition ${
                    active
                      ? opt.value === 'learn_new'
                        ? 'border-emerald-500 bg-emerald-600 text-white shadow-xs'
                        : 'border-indigo-500 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {showFilters && (
          <div className="space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {(() => {
                const scopedCourses = groupCoursesByCategory(
                  selectedCategory === 'Tất cả'
                    ? courses
                    : courses.filter((c) => c.category === selectedCategory),
                ).flatMap((g) => g.items);
                const allLabel =
                  selectedCategory === 'Tất cả'
                    ? `Tất cả ${courseTerm}`
                    : `Tất cả môn (${selectedCategory})`;
                const selectedCourseObj =
                  selectedCourseId === 'all'
                    ? null
                    : scopedCourses.find((c) => c.id === selectedCourseId) ??
                      courses.find((c) => c.id === selectedCourseId) ??
                      null;
                return (
                  <SearchableCombobox
                    value={
                      selectedCourseObj
                        ? `${selectedCourseObj.code} — ${selectedCourseObj.name}`
                        : ''
                    }
                    onChange={(label) => {
                      if (!label) {
                        setSelectedCourseId('all');
                        return;
                      }
                      const found =
                        scopedCourses.find((c) => `${c.code} — ${c.name}` === label) ??
                        courses.find((c) => `${c.code} — ${c.name}` === label);
                      if (found) setSelectedCourseId(found.id);
                    }}
                    options={scopedCourses.map((c) => ({
                      name: `${c.code} — ${c.name}`,
                      abbr: c.code,
                    }))}
                    placeholder={allLabel}
                    searchPlaceholder={`Tìm mã hoặc tên ${courseTerm}...`}
                    hideAnonymous
                    allOptionLabel={allLabel}
                    triggerClassName="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 py-2 pl-3 pr-8 text-left text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:bg-white love:text-rose-950"
                  />
                );
              })()}
              <CustomSelect<'all' | Difficulty>
                value={selectedDifficulty}
                onChange={setSelectedDifficulty}
                ariaLabel="Lọc theo độ khó"
                options={[
                  { value: 'all', label: 'Tất cả mức độ' },
                  ...QUIZ_DIFFICULTY_OPTIONS.map((opt) => ({
                    value: opt.value as 'all' | Difficulty,
                    label: opt.label,
                  })),
                ]}
                triggerClassName="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 love:border-pink-200 love:bg-white love:text-rose-950"
              />
              <CustomSelect<'all' | 'todo' | 'done' | 'improve'>
                value={completionFilter}
                onChange={setCompletionFilter}
                ariaLabel="Lọc theo trạng thái đã làm"
                options={[
                  { value: 'all', label: 'Tất cả trạng thái' },
                  { value: 'todo', label: 'Chưa làm' },
                  { value: 'done', label: 'Đã làm' },
                  { value: 'improve', label: 'Cần cải thiện (< 8đ)' },
                ]}
                triggerClassName="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 love:border-pink-200 love:bg-white love:text-rose-950"
              />
              <CustomSelect<'all' | 'tf' | 'short' | 'full_3'>
                value={formatFilter}
                onChange={setFormatFilter}
                ariaLabel="Lọc theo dạng đề"
                options={[
                  { value: 'all', label: 'Tất cả dạng đề' },
                  { value: 'tf', label: 'Có Đúng/Sai' },
                  { value: 'short', label: 'Có Trả lời ngắn' },
                  { value: 'full_3', label: 'Form đủ 3 phần' },
                ]}
                triggerClassName="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 love:border-pink-200 love:bg-white love:text-rose-950"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setOnlyBookmarked((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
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
                className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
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
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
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
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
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
        )}

        {activeFilterCount > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
            <span className="font-semibold text-slate-400">Đang lọc:</span>
            {selectedCourseId !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedCourseId('all')}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:text-indigo-300"
              >
                {courses.find((c) => c.id === selectedCourseId)?.code || 'Học phần'}
                <X className="h-3 w-3" />
              </button>
            )}
            {selectedDifficulty !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedDifficulty('all')}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:text-indigo-300"
              >
                {QUIZ_DIFFICULTY_OPTIONS.find((d) => d.value === selectedDifficulty)?.label}
                <X className="h-3 w-3" />
              </button>
            )}
            {languageFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setLanguageFilter('all')}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2 py-0.5 font-semibold text-sky-700 hover:bg-sky-100 dark:bg-sky-950/50 dark:text-sky-300"
              >
                {languageFilter === 'en' ? '🌐 Tiếng Anh' : 'Tiếng Việt'}
                <X className="h-3 w-3" />
              </button>
            )}
            {purposeFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setPurposeFilter('all')}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                {purposeFilter === 'learn_new' ? '🌱 Học bài mới' : '📝 Kiểm tra'}
                <X className="h-3 w-3" />
              </button>
            )}
            {completionFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setCompletionFilter('all')}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                {completionFilter === 'todo'
                  ? 'Chưa làm'
                  : completionFilter === 'done'
                    ? 'Đã làm'
                    : 'Cần cải thiện (< 8đ)'}
                <X className="h-3 w-3" />
              </button>
            )}
            {formatFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setFormatFilter('all')}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2 py-0.5 font-semibold text-sky-700 hover:bg-sky-100 dark:bg-sky-950/50 dark:text-sky-300"
              >
                {formatFilter === 'tf'
                  ? 'Có Đúng/Sai'
                  : formatFilter === 'short'
                    ? 'Có Trả lời ngắn'
                    : 'Form đủ 3 phần'}
                <X className="h-3 w-3" />
              </button>
            )}
            {onlyBookmarked && (
              <button
                type="button"
                onClick={() => setOnlyBookmarked(false)}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-0.5 font-semibold text-amber-700 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-300"
              >
                Đề đã lưu
                <X className="h-3 w-3" />
              </button>
            )}
            {showArchived && (
              <button
                type="button"
                onClick={() => setShowArchived(false)}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-0.5 font-semibold text-amber-700 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-300"
              >
                Gồm form cũ
                <X className="h-3 w-3" />
              </button>
            )}
            {onlyMine && (
              <button
                type="button"
                onClick={() => setOnlyMine(false)}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:text-indigo-300"
              >
                Đề của tôi
                <X className="h-3 w-3" />
              </button>
            )}
            {onlyFollowing && (
              <button
                type="button"
                onClick={() => setOnlyFollowing(false)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                Đang theo dõi
                <X className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={clearAllFilters}
              className="ml-auto inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-0.5 font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <X className="h-3 w-3" /> Xóa bộ lọc
            </button>
          </div>
        )}
          </>
        )}
      </div>
        </>
      )}

      {activeContentTab !== 'notes' && activeContentTab !== 'videos' && aiSearchMode && (
        <SemanticSearchPanel
          query={query}
          loading={semanticSearch.loading}
          error={semanticSearch.error}
          results={semanticSearch.results}
          unavailable={semanticSearch.unavailable}
          onDisableAiSearch={() => setAiSearchMode(false)}
        />
      )}

      {activeContentTab === 'notes' || activeContentTab === 'videos' ? (
        <Suspense
          fallback={
            <div className="flex min-h-[240px] items-center justify-center rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
            </div>
          }
        >
          <EmbeddedNotesPage
            key={activeContentTab}
            embedded
            contentKind={activeContentTab === 'videos' ? 'video' : 'note'}
            externalCourseId={selectedCourseId}
            externalGradeFilter={gradeFilter}
            externalSearchQuery={query}
          />
        </Suspense>
      ) : activeContentTab === 'collections' ? (
        <QuizCollectionsSection
          courses={courses}
          selectedCourseId={selectedCourseId !== 'all' ? selectedCourseId : null}
          initialCollectionId={collectionId ?? null}
          bestScoreByQuiz={Object.fromEntries(
            Object.entries(progressByQuiz).map(([k, v]) => [k, v.bestScore]),
          )}
          quizzesById={Object.fromEntries(mergedQuizzes.map((q) => [q.id, q]))}
          progressByQuiz={progressByQuiz}
          bookmarkedIds={bookmarkedIds}
          onToggleBookmark={handleToggleBookmark}
          copiedId={copiedId}
          onCopyShareLink={handleCopyShareLink}
          onOpenQr={setQrQuiz}
          onDeleteQuiz={handleDeleteQuiz}
          onToggleHype={handleToggleHype}
          togglingHypeQuizId={togglingHypeQuizId}
        />
      ) : activeContentTab === 'courses' ? (
        <section className="space-y-4">
          {!isThpt && !isEnglish && emptyCourseCardsCount > 0 && !query.trim() && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white/80 px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/70">
              <span className="text-slate-600 dark:text-slate-300">
                Đang hiển thị{' '}
                <strong className="text-slate-900 dark:text-white">
                  {filteredCourseCards.length}
                </strong>{' '}
                {courseTerm}
                {!showEmptyCourses ? ` (đã ẩn ${emptyCourseCardsCount} môn chưa có đề)` : ''}
              </span>
              <button
                type="button"
                onClick={() => setShowEmptyCourses((v) => !v)}
                className="hnue-spring-btn rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {showEmptyCourses
                  ? 'Ẩn môn chưa có đề'
                  : `Hiện cả môn chưa có đề (${emptyCourseCardsCount})`}
              </button>
            </div>
          )}
          {loading && filteredCourseCards.length === 0 ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <GlassCardSkeleton key={n} variant="course" />
              ))}
            </div>
          ) : filteredCourseCards.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-700 dark:bg-slate-900">
              <img
                src={`${import.meta.env.BASE_URL}cute/mascot-search.webp`}
                alt="Mèo tìm kiếm"
                loading="lazy"
                decoding="async"
                className="mx-auto mb-3 h-24 w-24 object-contain drop-shadow-[0_8px_16px_rgba(15,23,42,0.16)]"
              />
              <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
                Không tìm thấy {courseTerm} phù hợp
              </h3>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Thử đổi nhóm môn, từ khóa hoặc bật hiển thị cả các môn chưa có đề nhé.
              </p>
              {!isThpt && !isEnglish && emptyCourseCardsCount > 0 && !showEmptyCourses && (
                <button
                  type="button"
                  onClick={() => setShowEmptyCourses(true)}
                  className="hnue-spring-btn mt-4 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                >
                  Hiện cả môn chưa có đề ({emptyCourseCardsCount})
                </button>
              )}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredCourseCards.map((course, idx) => (
                <CourseCard
                  key={course.id}
                  course={course}
                  counts={getCourseMaterialCount(materialCounts, course.id)}
                  actionLabel="Xem kho đề"
                  isPinned={isPinned(course.id)}
                  onTogglePin={(c) => togglePin(c.id)}
                  staggerIndex={idx < 12 ? idx : undefined}
                  canManage={
                    isAdmin ||
                    (!course.is_official && Boolean(user?.id) && course.created_by === user?.id)
                  }
                  onEdit={handleStartEditCourse}
                  onDelete={(c) => {
                    setDeleteCourseError('');
                    setDeletingCourse(c);
                  }}
                />
              ))}
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Slim count + Random Quiz Picker bar */}
          {!loading && filteredQuizzes.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white/80 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900/70">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>
                  Đang hiện{' '}
                  <strong className="text-slate-900 dark:text-white">{filteredQuizzes.length}</strong>{' '}
                  bộ đề
                </span>
              </div>
              <button
                type="button"
                disabled={rouletteState.open}
                onClick={() => {
                  if (filteredQuizzes.length === 0 || rouletteState.open) return;
                  const playable = filteredQuizzes.filter((q) => {
                    const paidInfo = paidCollectionInfoByQuiz.get(q.id);
                    return (
                      !paidInfo ||
                      paidInfo.isUnlocked ||
                      paidInfo.isPreview ||
                      isAdmin ||
                      q.author_id === user?.id
                    );
                  });
                  const basePool = playable.length > 0 ? playable : filteredQuizzes;
                  const unattempted = user
                    ? basePool.filter((q) => !progressByQuiz[q.id])
                    : [];
                  const pool = unattempted.length > 0 ? unattempted : basePool;
                  const picked = pool[Math.floor(Math.random() * pool.length)];
                  if (!picked) return;
                  setRouletteState((prev) => ({
                    open: true,
                    picked,
                    pool: basePool,
                    spinNonce: prev.spinNonce + 1,
                  }));
                }}
                className="hnue-spring-btn hnue-cta-gloss inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-1.5 text-xs font-bold text-white hover:from-indigo-500 hover:to-violet-500 disabled:opacity-70"
              >
                <Dices className="h-4 w-4" />
                Chọn đề ngẫu nhiên
              </button>
            </div>
          )}

          {/* Quiz Grid */}
          {loading ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {[1, 2, 3, 4].map((n) => (
                <QuizCardSkeleton key={n} />
              ))}
            </div>
          ) : filteredQuizzes.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-700 dark:bg-slate-900">
              <img
                src={`${import.meta.env.BASE_URL}cute/mascot-search.webp`}
                alt="Mèo tìm kiếm"
                loading="lazy"
                decoding="async"
                className="mx-auto mb-3 h-24 w-24 object-contain drop-shadow-[0_8px_16px_rgba(15,23,42,0.16)]"
              />
              <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
                Chưa có bộ đề phù hợp
              </h3>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Hãy thử bộ lọc khác hoặc dùng AI tạo bộ đề đầu tiên cho {courseTerm} này!
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {!aiSearchMode && query.trim().length >= 3 && (
                  <button
                    type="button"
                    onClick={() => setAiSearchMode(true)}
                    className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-sm font-bold text-white shadow-sm hover:brightness-105"
                  >
                    <Sparkles className="h-4 w-4" /> Không thấy từ khóa khớp? Tìm theo ý nghĩa bằng AI ✨
                  </button>
                )}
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
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredQuizzes.map((quiz, idx) => (
                <QuizCard
                  key={quiz.id}
                  quiz={quiz}
                  progress={progressByQuiz[quiz.id]}
                  isBookmarked={bookmarkedIds.has(quiz.id)}
                  onToggleBookmark={handleToggleBookmark}
                  isAuthor={Boolean(user?.id && quiz.author_id === user.id)}
                  isCopied={copiedId === quiz.id}
                  onCopyShareLink={handleCopyShareLink}
                  onOpenQr={setQrQuiz}
                  onDelete={handleDeleteQuiz}
                  onToggleHype={handleToggleHype}
                  togglingHype={togglingHypeQuizId === quiz.id}
                  paidCollectionInfo={paidCollectionInfoByQuiz.get(quiz.id)}
                  onOpenUnlockCollection={handleOpenUnlockCollection}
                  liveLearnerCount={liveQuizCounts[quiz.id]}
                  staggerIndex={idx < 12 ? idx : undefined}
                />
              ))}
            </div>
          )}
        </>
      )}
      <QuizQrModal open={Boolean(qrQuiz)} onClose={() => setQrQuiz(null)} quiz={qrQuiz} />
      <RandomQuizRouletteModal
        open={rouletteState.open}
        picked={rouletteState.picked}
        pool={rouletteState.pool}
        spinKey={rouletteState.spinNonce}
        onClose={() => setRouletteState((prev) => ({ ...prev, open: false }))}
        onReroll={() => {
          setRouletteState((prev) => {
            if (prev.pool.length === 0) return prev;
            const candidates =
              prev.pool.length > 1 && prev.picked
                ? prev.pool.filter((q) => q.id !== prev.picked!.id)
                : prev.pool;
            const nextPicked =
              candidates[Math.floor(Math.random() * candidates.length)] ?? prev.picked;
            return {
              ...prev,
              picked: nextPicked,
              spinNonce: prev.spinNonce + 1,
            };
          });
        }}
        onConfirmNavigate={(id) => {
          setRouletteState((prev) => ({ ...prev, open: false, picked: null, pool: [] }));
          navigate(`/quiz/${id}`);
        }}
      />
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

      {/* Edit Custom Course Modal */}
      {editingCourse && (
        <div className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSaveEditCourse}
            className="hnue-liquid-modal w-full max-w-lg space-y-3.5 rounded-2xl border p-5"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Chỉnh sửa {courseTerm} tự thêm
              </h3>
              <button
                type="button"
                onClick={() => setEditingCourse(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Mã môn *
                </label>
                <input
                  required
                  minLength={3}
                  maxLength={15}
                  value={editCourseCode}
                  onChange={(e) => setEditCourseCode(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 uppercase dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Nhóm {courseTerm}
                </label>
                <CustomSelect
                  value={editCourseCat}
                  onChange={setEditCourseCat}
                  options={COURSE_CATEGORIES.map((cat) => ({ value: cat, label: cat }))}
                  size="sm"
                  ariaLabel={`Nhóm ${courseTerm}`}
                  triggerClassName="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 love:border-pink-200 love:bg-white love:text-rose-950"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Tên {courseTerm} *
              </label>
              <input
                required
                minLength={3}
                maxLength={80}
                value={editCourseName}
                onChange={(e) => setEditCourseName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Mô tả ngắn
              </label>
              <input
                value={editCourseDesc}
                onChange={(e) => setEditCourseDesc(e.target.value)}
                placeholder={`Mô tả ngắn về ${courseTerm}`}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Trường học
              </label>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <SchoolSelect
                    value={editCourseSchool}
                    onChange={setEditCourseSchool}
                    showLeadingIcon
                    placeholder="Chọn trường đại học"
                    triggerClassName="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setEditCourseSchool(SHARED_OTHER_SCHOOL_NAME)}
                  className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    editCourseSchool === SHARED_OTHER_SCHOOL_NAME
                      ? 'border-indigo-500 bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  Dùng chung / Trường khác
                </button>
              </div>
            </div>

            {isAdmin && editingCourse.created_by !== user?.id && (
              <div className="space-y-1.5 rounded-xl border border-amber-300 bg-amber-50/90 p-3 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-100">
                <div className="flex items-center gap-1.5 font-extrabold">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>Đang chỉnh sửa {courseTerm} với quyền Admin</span>
                </div>
                {editingCourse.created_by && (
                  <input
                    type="text"
                    value={adminCourseEditNote}
                    onChange={(e) => setAdminCourseEditNote(e.target.value)}
                    placeholder={`Ghi chú gửi người tạo (${DEFAULT_ADMIN_EDIT_NOTE})`}
                    maxLength={240}
                    className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-amber-500 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100"
                  />
                )}
              </div>
            )}

            {editCourseError && (
              <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                {editCourseError}
              </p>
            )}

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingCourse(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingEditCourse}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60 love:bg-pink-500 love:hover:bg-pink-600"
              >
                {savingEditCourse && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Lưu thay đổi
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Custom Course Confirm Modal */}
      {deletingCourse && (
        <div className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="hnue-liquid-modal w-full max-w-md space-y-4 rounded-2xl border p-5">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-rose-100 p-2 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Xóa {courseTerm} "{deletingCourse.code} — {deletingCourse.name}"?
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Thao tác này sẽ xóa {courseTerm} khỏi danh sách và trả lại 1 lượt trong giới hạn 5 {courseTerm} tự thêm.
                </p>
              </div>
            </div>

            {(() => {
              const counts = getCourseMaterialCount(materialCounts, deletingCourse.id);
              if (counts.quizzesCount === 0 && counts.notesCount === 0) return null;
              return (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                  Đang có <strong>{counts.quizzesCount} bộ đề</strong> và{' '}
                  <strong>{counts.notesCount} bài lý thuyết</strong> thuộc {courseTerm} này — khi xóa,
                  chúng sẽ chuyển về <strong>{courseTermCap} chung</strong>.
                </div>
              );
            })()}

            {deleteCourseError && (
              <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                {deleteCourseError}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingCourseBusy}
                onClick={() => setDeletingCourse(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deletingCourseBusy}
                onClick={() => void handleConfirmDeleteCourse()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {deletingCourseBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Xác nhận xóa
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
