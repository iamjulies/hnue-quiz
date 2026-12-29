import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  FolderKanban,
  Globe,
  Loader2,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  Search,
  Share2,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { getBrandConfig, matchesStudyTrackCourse, useStudyTrack } from '../lib/studyTrack';
import { setPageMeta } from '../lib/pageMeta';
import {
  fetchFromR2Cdn,
  queryPublicWithFallback,
} from '../lib/supabase';
import { aggregateRatingsByQuiz } from '../lib/ratings';
import { parseQuizDescription } from '../lib/quizReferenceNote';
import { appendUpdatedVersionParam, buildOriginPathUrl } from '../lib/shareUrl';
import { normalizeVietnamese } from '../lib/vietnamese';
import { formatVnd } from '../lib/donations';
import {
  fetchMyUnlockedCollectionIds,
  fetchPaidCollectionUnlockCounts,
  PAID_COLLECTION_COUNTS_CACHE_KEY,
  PAID_COLLECTION_COUNTS_CACHE_TTL_MS,
} from '../lib/collectionOrders';
import { CustomSelect } from './CustomSelect';
import { CollectionPurchaseModal } from './CollectionPurchaseModal';
import { CourseArtwork } from './CourseArtwork';
import { QuizCard, type QuizCardItem } from './QuizCard';
import { UserAvatar } from './UserAvatar';
import { getCourseColor } from '../lib/courseColors';
import type { UserQuizProgress } from '../lib/userQuizProgress';
import { isAdminEmail } from '../lib/admin';
import { getCached, invalidateCache, loadSWR } from '../lib/cache';
import {
  deleteQuizCollection,
  enrichCollectionQuiz,
  fetchMyQuizzesForCollection,
  fetchPublicCollections,
  fetchUserCollections,
  getUserCollectionsCacheKey,
  isCollectionQuizLocked,
  PUBLIC_COLLECTIONS_CACHE_KEY,
  PUBLIC_COLLECTIONS_CACHE_TTL_MS,
  saveQuizCollection,
  searchPublicQuizzesForCollection,
} from '../lib/quizCollections';
import type {
  CollectionVisibility,
  Course,
  QuestionType,
  Quiz,
  QuizCollection,
} from '../types/database';

interface QuizCollectionsSectionProps {
  courses?: Course[];
  selectedCourseId?: string | null;
  initialCollectionId?: string | null;
  bestScoreByQuiz?: Record<string, number>;
  quizzesById?: Record<string, QuizCardItem>;
  progressByQuiz?: Record<string, UserQuizProgress>;
  bookmarkedIds?: Set<string>;
  onToggleBookmark?: (quizId: string) => void;
  copiedId?: string | null;
  onCopyShareLink?: (quiz: Quiz) => void;
  onOpenQr?: (quiz: Quiz) => void;
  onDeleteQuiz?: (quizId: string) => void;
  onToggleHype?: (quiz: Quiz) => void;
  togglingHypeQuizId?: string | null;
  /** When set, shows only public collections authored by this user (e.g. PublicProfilePage). */
  profileAuthorId?: string;
  /** Optional custom collections passed directly (skips internal fetch if provided). */
  preloadedCollections?: QuizCollection[];
  /** Compact mode for Dashboard / Profile embeds. */
  compact?: boolean;
  /** Allow creating/editing collections from this section. */
  allowManage?: boolean;
  title?: string;
}

export function QuizCollectionsSection({
  courses = [],
  selectedCourseId = null,
  initialCollectionId = null,
  bestScoreByQuiz = {},
  quizzesById,
  progressByQuiz,
  bookmarkedIds,
  onToggleBookmark,
  copiedId,
  onCopyShareLink,
  onOpenQr,
  onDeleteQuiz,
  onToggleHype,
  togglingHypeQuizId,
  profileAuthorId,
  preloadedCollections,
  compact = false,
  allowManage = true,
  title = 'Tuyển tập bộ đề',
}: QuizCollectionsSectionProps) {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = isAdminEmail(user?.email);

  const [publicCollections, setPublicCollections] = useState<QuizCollection[]>(
    preloadedCollections ?? [],
  );
  const [myCollections, setMyCollections] = useState<QuizCollection[]>([]);
  const [unlockedIds, setUnlockedIds] = useState<Set<string>>(new Set());
  const [ownerCounts, setOwnerCounts] = useState<Record<string, number>>(
    () =>
      getCached<Record<string, number>>(
        PAID_COLLECTION_COUNTS_CACHE_KEY,
        PAID_COLLECTION_COUNTS_CACHE_TTL_MS,
        {
          persist: true,
        },
      )?.data ?? {},
  );
  const [loading, setLoading] = useState(!preloadedCollections);
  const [collapsed, setCollapsed] = useState(false);
  const [activeCollection, setActiveCollection] = useState<QuizCollection | null>(null);
  const [hydratedQuizMeta, setHydratedQuizMeta] = useState<Record<string, Partial<QuizCardItem>>>({});
  const attemptedHydrateIdsRef = useRef<Set<string>>(new Set());
  const [purchaseTarget, setPurchaseTarget] = useState<QuizCollection | null>(null);
  const [copiedCollectionId, setCopiedCollectionId] = useState<string | null>(null);
  const handledUrlColRef = useRef<string | null>(null);
  const didSetCollectionMetaRef = useRef(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCourseId, setFilterCourseId] = useState<string>('all');
  const [officialFilter, setOfficialFilter] = useState<'all' | 'official' | 'community'>('all');

  // Editor modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingCollection, setEditingCollection] = useState<QuizCollection | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formCourseId, setFormCourseId] = useState<string>('');
  const [formVisibility, setFormVisibility] = useState<CollectionVisibility>('public');
  const [formIsOfficial, setFormIsOfficial] = useState(false);
  const [formPriceVnd, setFormPriceVnd] = useState<string>('0');
  const [formPreviewCount, setFormPreviewCount] = useState<string>('1');
  const [selectedQuizzes, setSelectedQuizzes] = useState<Quiz[]>([]);
  const [myQuizPool, setMyQuizPool] = useState<Quiz[]>([]);
  const [adminPublicPool, setAdminPublicPool] = useState<Quiz[]>([]);
  const [quizSearch, setQuizSearch] = useState('');
  const [loadingQuizzes, setLoadingQuizzes] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (preloadedCollections) {
      setPublicCollections(preloadedCollections);
      setLoading(false);
      return;
    }

    let active = true;
    if (profileAuthorId) {
      loadSWR(
        `collections:author:${profileAuthorId}`,
        () => fetchPublicCollections().then((all) => all.filter((c) => c.author_id === profileAuthorId)),
        (data) => {
          if (active) setPublicCollections(data);
        },
        {
          ttlMs: PUBLIC_COLLECTIONS_CACHE_TTL_MS,
          persist: true,
          isActive: () => active,
          onLoading: (v) => {
            if (active) setLoading(v);
          },
        },
      );
    } else {
      loadSWR(
        PUBLIC_COLLECTIONS_CACHE_KEY,
        () => fetchPublicCollections(),
        (data) => {
          if (active) setPublicCollections(data);
        },
        {
          ttlMs: PUBLIC_COLLECTIONS_CACHE_TTL_MS,
          persist: true,
          isActive: () => active,
          onLoading: (v) => {
            if (active) setLoading(v);
          },
        },
      );

      if (user?.id) {
        loadSWR(
          getUserCollectionsCacheKey(user.id),
          () => fetchUserCollections(user.id),
          (data) => {
            if (active) setMyCollections(data);
          },
          {
            ttlMs: 2 * 60 * 1000,
            persist: true,
            isActive: () => active,
          },
        );
      } else {
        setMyCollections([]);
      }
    }

    void loadSWR<Record<string, number>>(
      PAID_COLLECTION_COUNTS_CACHE_KEY,
      fetchPaidCollectionUnlockCounts,
      (map) => {
        if (active) setOwnerCounts(map);
      },
      { ttlMs: PAID_COLLECTION_COUNTS_CACHE_TTL_MS, persist: true, isActive: () => active },
    );

    return () => {
      active = false;
    };
  }, [preloadedCollections, profileAuthorId, user?.id]);

  // Backfill question_count, attempt_count, rating_avg, rating_count from catalog/quizzes.json -> D1/DB
  useEffect(() => {
    if (!activeCollection?.items?.length) return;
    const itemsToCheck = activeCollection.items.filter((it) => {
      if (attemptedHydrateIdsRef.current.has(it.quiz_id)) return false;
      const cachedFull = quizzesById?.[it.quiz_id];
      const hydrated = hydratedQuizMeta[it.quiz_id];
      const hasRichExternalMeta =
        Boolean(cachedFull) &&
        Number(cachedFull?.question_count ?? 0) > 0 &&
        (Number(cachedFull?.attempt_count ?? 0) > 0 ||
          Number(cachedFull?.rating_count ?? 0) > 0 ||
          cachedFull?.attempt_count !== undefined);
      const hasHydratedMeta =
        Boolean(hydrated) &&
        Number(hydrated?.question_count ?? 0) > 0;
      return !hasRichExternalMeta && !hasHydratedMeta;
    });

    if (itemsToCheck.length === 0) return;
    const targetIds = itemsToCheck.map((it) => it.quiz_id);
    for (const id of targetIds) attemptedHydrateIdsRef.current.add(id);

    let active = true;
    void (async () => {
      const patch: Record<string, Partial<QuizCardItem>> = {};
      const cdnQuizzes = await fetchFromR2Cdn<Quiz[]>('catalog/quizzes.json').catch(() => null);
      const cdnById = new Map<string, Quiz>();
      if (Array.isArray(cdnQuizzes)) {
        for (const q of cdnQuizzes) {
          if (q?.id) cdnById.set(q.id, q);
        }
      }

      const missingFromCatalog: string[] = [];
      for (const id of targetIds) {
        const cdnQuiz = cdnById.get(id);
        if (cdnQuiz) {
          const enriched = enrichCollectionQuiz(cdnQuiz, courses);
          patch[id] = {
            question_count: enriched.question_count,
            total_weight: enriched.total_weight,
            attempt_count: enriched.attempt_count,
            rating_avg: Number(cdnQuiz.rating_avg ?? enriched.rating_avg ?? 0),
            rating_count: Number(cdnQuiz.rating_count ?? enriched.rating_count ?? 0),
          };
        } else {
          missingFromCatalog.push(id);
        }
      }

      if (missingFromCatalog.length > 0) {
        const [quizMetaRes, ratingRes] = await Promise.all([
          queryPublicWithFallback((client) =>
            client
              .from('quizzes')
              .select('id, questions(question_type), attempts(count)')
              .in('id', missingFromCatalog),
          ),
          queryPublicWithFallback((client) =>
            client
              .from('quiz_ratings')
              .select('quiz_id, rating')
              .in('quiz_id', missingFromCatalog),
          ),
        ]);

        const ratingMap = Array.isArray(ratingRes.data)
          ? aggregateRatingsByQuiz(ratingRes.data as Array<{ quiz_id: string; rating: number }>)
          : new Map();

        for (const row of (quizMetaRes.data as Array<
          Quiz & { questions?: Array<{ question_type?: QuestionType | null }>; attempts?: Array<{ count: number }> }
        > | null) ?? []) {
          const enriched = enrichCollectionQuiz(row, courses);
          const r = ratingMap.get(row.id);
          patch[row.id] = {
            question_count: enriched.question_count,
            total_weight: enriched.total_weight,
            attempt_count: enriched.attempt_count,
            rating_avg: r ? r.avg : Number(row.rating_avg ?? 0),
            rating_count: r ? r.count : Number(row.rating_count ?? 0),
          };
        }
      }

      if (active && Object.keys(patch).length > 0) {
        setHydratedQuizMeta((prev) => ({ ...prev, ...patch }));
      }
    })();

    return () => {
      active = false;
    };
  }, [activeCollection, quizzesById, hydratedQuizMeta, courses]);

  // Merge public + user's private collections without duplicates
  const { studyTrack, isThpt, isEnglish } = useStudyTrack();
  const brand = getBrandConfig(studyTrack);
  const mergedCollections = useMemo(() => {
    const courseById = new Map(courses.map((c) => [c.id, c]));
    const map = new Map<string, QuizCollection>();
    for (const c of publicCollections) map.set(c.id, c);
    if (!profileAuthorId) {
      for (const c of myCollections) map.set(c.id, c);
    }
    const list = Array.from(map.values())
      .filter((col) => {
        if (profileAuthorId) return true;
        const resolvedCourse =
          col.course ??
          (col.course_id ? courseById.get(col.course_id) : undefined) ??
          col.items?.find((it) => it.quiz?.course)?.quiz?.course;
        return matchesStudyTrackCourse(resolvedCourse, studyTrack);
      })
      .sort((a, b) => {
        if (a.is_official !== b.is_official) return a.is_official ? -1 : 1;
        return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
      });

    if (selectedCourseId) {
      return list.filter((c) => c.course_id === selectedCourseId);
    }
    return list;
  }, [publicCollections, myCollections, profileAuthorId, selectedCourseId, courses, studyTrack]);

  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setUnlockedIds(new Set());
      return;
    }
    void fetchMyUnlockedCollectionIds(user.id).then((ids) => {
      if (active) setUnlockedIds(ids);
    });
    return () => {
      active = false;
    };
  }, [user?.id]);

  const urlCollectionId = initialCollectionId || searchParams.get('collection');
  useEffect(() => {
    if (!urlCollectionId) {
      handledUrlColRef.current = null;
      return;
    }
    if (handledUrlColRef.current === urlCollectionId) return;
    const matched = mergedCollections.find((c) => c.id === urlCollectionId);
    if (matched) {
      handledUrlColRef.current = urlCollectionId;
      setActiveCollection(matched);
    }
  }, [urlCollectionId, mergedCollections]);

  useEffect(() => {
    if (activeCollection) {
      didSetCollectionMetaRef.current = true;
      const count = activeCollection.items?.length ?? 0;
      const priceVnd = Math.max(0, Number(activeCollection.price_vnd ?? 0));
      const priceText = priceVnd > 0 ? formatVnd(priceVnd) : 'Miễn phí';
      const courseText = activeCollection.course?.name
        ? `${activeCollection.course.code} — ${activeCollection.course.name}`
        : isEnglish
          ? 'Tổng hợp Tiếng Anh Quốc tế'
          : isThpt
            ? 'Tổng hợp THPT'
            : 'Tổng hợp HNUE';
      const authorText =
        activeCollection.author?.full_name ||
        (isEnglish
          ? 'Thành viên Eng Quiz'
          : isThpt
            ? 'Thành viên THPT Quiz'
            : 'Thành viên HNUE');
      setPageMeta(
        `${activeCollection.title} — Tuyển tập ${brand.name}`,
        activeCollection.description?.trim() ||
          `Tuyển tập ${count} đề thi (${priceText}) • ${courseText} • Biên soạn bởi ${authorText} trên ${brand.name}.`,
        { pathname: `/collection/${activeCollection.id}` },
      );
      return;
    }
    if (didSetCollectionMetaRef.current) {
      didSetCollectionMetaRef.current = false;
      setPageMeta(
        isEnglish
          ? 'Kho Chứng Chỉ & Đề Thi Tiếng Anh Quốc tế | Eng Quiz'
          : isThpt
            ? 'Kho Học Liệu & Đề Thi THPTQG 2025+ | THPT Quiz'
            : 'Kho Học Phần & Đề Thi | HNUE Quiz',
        isEnglish
          ? 'Luyện Reading & Use of English chuẩn PET, TOEIC, VSTEP, IELTS và tuyển tập đề luyện thi chọn lọc.'
          : isThpt
            ? 'Khám phá 11 môn THPT GDPT 2018 (Lớp 10, 11, 12 & tổng ôn THPTQG), bộ đề 3 phần chuẩn Bộ GD&ĐT và tuyển tập luyện thi.'
            : 'Khám phá học phần chuẩn ĐHSP Hà Nội, đề thi thử KTHP, tóm tắt lý thuyết và tuyển tập đề cương.',
      );
    }
  }, [activeCollection, brand.name, isEnglish, isThpt]);

  const closeActiveCollection = () => {
    setActiveCollection(null);
    if (initialCollectionId) {
      navigate('/courses?tab=collections', { replace: true });
      return;
    }
    if (searchParams.has('collection')) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('collection');
          return next;
        },
        { replace: true },
      );
    }
  };

  const resolveCollectionAuthor = (
    col: QuizCollection,
  ): { full_name: string; avatar_url?: string | null } => {
    const colAuthorName = col.author?.full_name?.trim();
    const isSelfAuthor = Boolean(user?.id && col.author_id === user.id);
    if (colAuthorName) {
      return {
        full_name: colAuthorName,
        avatar_url: col.author?.avatar_url ?? (isSelfAuthor ? profile?.avatar_url ?? null : null),
      };
    }
    if (isSelfAuthor && profile?.full_name?.trim()) {
      return {
        full_name: profile.full_name.trim(),
        avatar_url: profile.avatar_url ?? col.author?.avatar_url ?? null,
      };
    }
    const fallbackQuizAuthor = (col.items ?? []).find((it) => it.quiz?.author?.full_name?.trim())
      ?.quiz?.author;
    if (fallbackQuizAuthor?.full_name?.trim()) {
      return {
        full_name: fallbackQuizAuthor.full_name.trim(),
        avatar_url:
          fallbackQuizAuthor.avatar_url ??
          col.author?.avatar_url ??
          (isSelfAuthor ? profile?.avatar_url ?? null : null),
      };
    }
    return {
      full_name: isEnglish
        ? 'Thành viên Eng Quiz'
        : isThpt
          ? 'Thành viên THPT Quiz'
          : 'Thành viên HNUE',
      avatar_url:
        col.author?.avatar_url ?? (isSelfAuthor ? profile?.avatar_url ?? null : null),
    };
  };

  const handleCopyCollectionLink = (col: QuizCollection, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const url = appendUpdatedVersionParam(buildOriginPathUrl(`collection/${col.id}`), col);
    navigator.clipboard.writeText(url);
    setCopiedCollectionId(col.id);
    window.setTimeout(() => {
      setCopiedCollectionId((prev) => (prev === col.id ? null : prev));
    }, 2000);
  };

  const handleRequestUnlock = (col: QuizCollection) => {
    if (!user) {
      navigate('/login', {
        state: { from: `${location.pathname}${location.search}` },
      });
      return;
    }
    setPurchaseTarget(col);
  };

  const filteredCollections = useMemo(() => {
    const qNorm = normalizeVietnamese(searchQuery);
    return mergedCollections.filter((col) => {
      if (!selectedCourseId && filterCourseId !== 'all' && col.course_id !== filterCourseId) {
        return false;
      }
      if (officialFilter === 'official' && !col.is_official) return false;
      if (officialFilter === 'community' && col.is_official) return false;
      if (qNorm) {
        const hay = normalizeVietnamese(
          `${col.title} ${col.description || ''} ${col.course?.code || ''} ${col.course?.name || ''} ${col.author?.full_name || ''}`,
        );
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });
  }, [mergedCollections, searchQuery, selectedCourseId, filterCourseId, officialFilter]);

  const reloadCollections = async () => {
    try {
      const freshPub = await fetchPublicCollections({ bypassCache: true });
      setPublicCollections(
        profileAuthorId ? freshPub.filter((c) => c.author_id === profileAuthorId) : freshPub,
      );
      if (user?.id && !profileAuthorId) {
        const freshMine = await fetchUserCollections(user.id);
        setMyCollections(freshMine);
      }
    } catch {
      // ignore
    }
  };

  const openEditor = async (col?: QuizCollection | null) => {
    if (!user) return;
    setEditingCollection(col ?? null);
    setFormTitle(col?.title ?? '');
    setFormDesc(col?.description ?? '');
    setFormCourseId(col?.course_id ?? selectedCourseId ?? '');
    setFormVisibility(col?.visibility ?? 'public');
    setFormIsOfficial(col?.is_official ?? false);
    setFormPriceVnd(String(Math.max(0, Number(col?.price_vnd ?? 0))));
    setFormPreviewCount(String(Math.max(0, Number(col?.preview_quiz_count ?? 1))));
    setSelectedQuizzes(
      (col?.items ?? [])
        .map((it) => it.quiz)
        .filter((q): q is Quiz => Boolean(q)),
    );
    setQuizSearch('');
    setFormError(null);
    setEditorOpen(true);

    setLoadingQuizzes(true);
    try {
      const [mine, pub] = await Promise.all([
        fetchMyQuizzesForCollection(user.id),
        isAdmin ? searchPublicQuizzesForCollection('', col?.course_id || null) : Promise.resolve([]),
      ]);
      setMyQuizPool(mine);
      setAdminPublicPool(pub);
    } catch {
      setFormError('Không tải được danh sách bộ đề.');
    } finally {
      setLoadingQuizzes(false);
    }
  };

  const handleAdminSearch = async (query: string) => {
    setQuizSearch(query);
    if (!isAdmin) return;
    try {
      const results = await searchPublicQuizzesForCollection(query, formCourseId || null);
      setAdminPublicPool(results);
    } catch {
      // ignore
    }
  };

  const handleCourseChange = async (nextCourseId: string) => {
    setFormCourseId(nextCourseId);
    if (!isAdmin) return;
    try {
      const results = await searchPublicQuizzesForCollection(quizSearch, nextCourseId || null);
      setAdminPublicPool(results);
    } catch {
      // ignore
    }
  };

  const courseSelectOptions = useMemo(
    () => [
      { value: '', label: '-- Tổng hợp nhiều môn --' },
      ...courses.map((c) => ({
        value: c.id,
        label: `${c.code} — ${c.name}`,
      })),
    ],
    [courses],
  );

  const availablePickerQuizzes = useMemo(() => {
    const selectedIds = new Set(selectedQuizzes.map((q) => q.id));
    const qLower = quizSearch.trim().toLowerCase();
    const combined = new Map<string, Quiz>();
    for (const q of myQuizPool) combined.set(q.id, q);
    if (isAdmin) {
      for (const q of adminPublicPool) combined.set(q.id, q);
    }
    return Array.from(combined.values()).filter((q) => {
      if (selectedIds.has(q.id)) return false;
      if (formCourseId && q.course_id !== formCourseId) return false;
      if (!qLower) return true;
      const inTitle = q.title.toLowerCase().includes(qLower);
      const inCourse =
        q.course?.code?.toLowerCase().includes(qLower) ||
        q.course?.name?.toLowerCase().includes(qLower);
      const inAuthor = q.author?.full_name?.toLowerCase().includes(qLower);
      return Boolean(inTitle || inCourse || inAuthor);
    });
  }, [myQuizPool, adminPublicPool, isAdmin, selectedQuizzes, quizSearch, formCourseId]);

  const moveQuiz = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= selectedQuizzes.length) return;
    setSelectedQuizzes((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (formTitle.trim().length < 2) {
      setFormError('Tên tuyển tập cần ít nhất 2 ký tự.');
      return;
    }
    if (selectedQuizzes.length === 0) {
      setFormError('Hãy chọn ít nhất 1 bộ đề vào tuyển tập.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const parsedPrice = Math.max(0, Math.round(Number(formPriceVnd) || 0));
      const parsedPreview = Math.max(0, Math.round(Number(formPreviewCount) || 0));
      const saved = await saveQuizCollection({
        id: editingCollection?.id,
        title: formTitle,
        description: formDesc,
        course_id: formCourseId || null,
        author_id: editingCollection?.author_id ?? user.id,
        visibility: formVisibility,
        is_official: formIsOfficial,
        price_vnd: parsedPrice,
        preview_quiz_count: parsedPreview,
        quizIds: selectedQuizzes.map((q) => q.id),
        canSetOfficial: isAdmin,
      });
      await reloadCollections();
      if (activeCollection?.id === saved.id) {
        setActiveCollection(saved);
      }
      setEditorOpen(false);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Không thể lưu tuyển tập.';
      setFormError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (col: QuizCollection) => {
    if (!window.confirm(`Xóa tuyển tập "${col.title}"? (Các bộ đề bên trong vẫn giữ nguyên)`)) {
      return;
    }
    setDeletingId(col.id);
    try {
      await deleteQuizCollection(col.id, user?.id);
      if (activeCollection?.id === col.id) setActiveCollection(null);
      await reloadCollections();
    } finally {
      setDeletingId(null);
    }
  };

  if (loading && mergedCollections.length === 0) {
    return (
      <div className="mb-8 rounded-2xl border border-slate-200/80 bg-white/70 p-4 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          Đang tải tuyển tập bộ đề...
        </div>
      </div>
    );
  }

  if (!allowManage && mergedCollections.length === 0) {
    return null;
  }

  return (
    <section className={compact ? 'mt-6' : 'mb-8'}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300">
            <FolderKanban className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 sm:text-lg">
              {title} ({filteredCollections.length})
            </h2>
            {!compact && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Gom các bộ đề liên quan thành lộ trình có thứ tự để ôn liền mạch.
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {allowManage && user && (
            <button
              type="button"
              onClick={() => openEditor(null)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-900/60"
            >
              <Plus className="h-3.5 w-3.5" />
              Tạo tuyển tập
            </button>
          )}
          {mergedCollections.length > 0 && (
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              aria-expanded={!collapsed}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {collapsed ? 'Mở rộng' : 'Thu gọn'}
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${collapsed ? '' : 'rotate-180'}`}
              />
            </button>
          )}
        </div>
      </div>

      {!collapsed && !compact && !profileAuthorId && mergedCollections.length > 0 && (
        <div className="mb-4 flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên tuyển tập, môn học, tác giả..."
              className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 py-2 pr-8 pl-9 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white sm:text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Xóa từ khóa"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-0.5 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {!selectedCourseId && courses.length > 0 && (
            <div className="min-w-0 sm:w-56">
              <CustomSelect
                value={filterCourseId}
                onChange={setFilterCourseId}
                searchable
                searchPlaceholder="Lọc theo học phần..."
                ariaLabel="Lọc tuyển tập theo học phần"
                options={[
                  { value: 'all', label: 'Tất cả học phần' },
                  ...courses.map((c) => ({ value: c.id, label: `${c.code} — ${c.name}` })),
                ]}
                triggerClassName="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          )}

          <div className="inline-flex shrink-0 rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold dark:border-slate-800 dark:bg-slate-950">
            {(
              [
                { id: 'all', label: 'Tất cả' },
                { id: 'official', label: 'Chính thức' },
                { id: 'community', label: 'Cộng đồng' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setOfficialFilter(opt.id)}
                className={`rounded-lg px-2.5 py-1.5 transition ${
                  officialFilter === opt.id
                    ? 'bg-violet-600 text-white shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {collapsed ? null : filteredCollections.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400">
          Chưa có tuyển tập nào cho bộ lọc hiện tại.
          {user && allowManage && ' Bạn có thể bấm "+ Tạo tuyển tập" để gom các đề của mình thành series!'}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredCollections.map((col, colIdx) => {
            const items = col.items ?? [];
            const totalCount = items.length;
            const totalQuestions = items.reduce((sum, it) => {
              const qCount =
                quizzesById?.[it.quiz_id]?.question_count ?? it.quiz?.question_count ?? 0;
              return sum + Math.max(0, Number(qCount) || 0);
            }, 0);
            const completedCount = user
              ? items.filter((it) => bestScoreByQuiz[it.quiz_id] !== undefined).length
              : 0;
            const progressPct =
              totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

            const priceVnd = Math.max(0, Number(col.price_vnd ?? 0));
            const isPaidCol = priceVnd > 0;
            const hasColUnlocked = unlockedIds.has(col.id);
            const hasFullColAccess =
              !isPaidCol ||
              hasColUnlocked ||
              isAdmin ||
              Boolean(user?.id && col.author_id === user.id);
            const colOwnerCount = isPaidCol ? (ownerCounts[col.id] ?? 0) : 0;

            const resolvedCourse =
              col.course ?? items.find((it) => it.quiz?.course)?.quiz?.course ?? null;
            const courseColor = getCourseColor(resolvedCourse?.code, resolvedCourse?.category);
            const resolvedAuthor = resolveCollectionAuthor(col);
            const authorName = resolvedAuthor.full_name;

            return (
              <div key={col.id} className="group relative flex h-full flex-col pb-1.5">
                {/* Subtle stacked-card sheet peeking at the bottom to distinguish Series from single quizzes */}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-3 bottom-0 z-0 h-5 rounded-b-2xl border transition-transform duration-300 group-hover:translate-y-0.5 ${
                    isPaidCol
                      ? 'border-amber-200/80 bg-amber-50/70 dark:border-amber-800/50 dark:bg-amber-950/30'
                      : 'border-slate-200/80 bg-slate-100/75 dark:border-slate-800/80 dark:bg-slate-900/55'
                  }`}
                />
                <div
                  role="button"
                  tabIndex={0}
                  style={{ '--stagger-i': colIdx } as React.CSSProperties}
                  onClick={() => setActiveCollection(col)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveCollection(col);
                    }
                  }}
                  className={`hnue-glass-card hnue-spotlight-card hnue-stagger-in relative z-10 flex h-full cursor-pointer flex-col justify-between rounded-2xl border bg-white/90 p-4 text-left transition duration-300 hover:-translate-y-0.5 hover:shadow-lg dark:bg-slate-900/85 ${
                    isPaidCol
                      ? 'border-amber-300/90 border-t-2 border-t-amber-500 ring-1 ring-amber-200/60 hover:border-amber-400 dark:border-amber-700/70 dark:border-t-amber-400 dark:ring-amber-900/35 dark:hover:border-amber-500'
                      : `border-slate-200/90 dark:border-slate-800 ${courseColor.cardAccent}`
                  }`}
                >
                  <div>
                    {/* Top row: Status badge + course chip + series count */}
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        {isPaidCol ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-500 to-rose-500 px-2.5 py-0.5 text-[11px] font-black text-white shadow-xs">
                            <Tag className="h-3 w-3 shrink-0" />
                            VIP {formatVnd(priceVnd)}
                          </span>
                        ) : col.is_official ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                            <Sparkles className="h-3 w-3 shrink-0" />
                            Tuyển tập chính thức
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200/80 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300">
                            Miễn phí
                          </span>
                        )}

                        {col.visibility === 'private' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            <Lock className="h-3 w-3 shrink-0" />
                            Riêng tư
                          </span>
                        )}

                        {isPaidCol && hasFullColAccess && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                            {hasColUnlocked ? 'Đã sở hữu ✓' : 'Đã mở khóa ✓'}
                          </span>
                        )}

                        {resolvedCourse && (
                          <span
                            className={`max-w-[140px] truncate rounded-full px-2 py-0.5 text-[11px] font-bold ${courseColor.badge}`}
                            title={resolvedCourse.name}
                          >
                            {resolvedCourse.code || resolvedCourse.name}
                          </span>
                        )}
                      </div>

                      <span className="shrink-0 rounded-full border border-slate-200/80 bg-slate-50/90 px-2 py-0.5 text-[11px] font-bold text-slate-600 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300">
                        📚 {totalCount} đề{totalQuestions > 0 ? ` • ${totalQuestions} câu` : ''}
                      </span>
                    </div>

                    {/* Artwork + Title + Description */}
                    <div className="flex items-start gap-3">
                      {resolvedCourse ? (
                        <CourseArtwork
                          code={resolvedCourse.code}
                          category={resolvedCourse.category}
                          name={resolvedCourse.name}
                          size="sm"
                          className="mt-0.5"
                        />
                      ) : (
                        <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet-200/80 bg-gradient-to-br from-violet-50 to-indigo-50 text-violet-600 shadow-xs dark:border-violet-800/60 dark:from-violet-950/70 dark:to-indigo-950/70 dark:text-violet-300">
                          <FolderKanban className="h-5 w-5" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <h3 className="line-clamp-2 text-base font-extrabold leading-snug text-slate-900 transition-colors group-hover:text-indigo-600 dark:text-slate-100 dark:group-hover:text-indigo-300">
                          {col.title}
                        </h3>
                        {col.description && (
                          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                            {col.description}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Progress & Footer */}
                  <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800/80">
                    {isPaidCol && (
                      <div className="mb-2 flex items-center justify-between gap-1.5 text-[11px]">
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                          👥 Đã sở hữu: {colOwnerCount.toLocaleString('vi-VN')}
                        </span>
                      </div>
                    )}

                    {user && totalCount > 0 && (
                      <div className="mb-2.5">
                        <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-slate-600 dark:text-slate-300">
                            Đã hoàn thành {completedCount}/{totalCount} đề ({progressPct}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-emerald-500 transition-all duration-300"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <UserAvatar
                          src={resolvedAuthor.avatar_url}
                          name={authorName}
                          size="xs"
                        />
                        <span className="truncate font-semibold text-slate-600 dark:text-slate-300">
                          {authorName}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {col.visibility === 'public' && (
                          <button
                            type="button"
                            onClick={(e) => handleCopyCollectionLink(col, e)}
                            title="Sao chép link chia sẻ tuyển tập"
                            className={`hnue-spring-btn inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                              copiedCollectionId === col.id
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'border-slate-200 bg-white/85 text-slate-600 hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800/85 dark:text-slate-300 dark:hover:border-indigo-600 dark:hover:text-indigo-300'
                            }`}
                          >
                            {copiedCollectionId === col.id ? (
                              <>
                                <Check className="h-3 w-3" />
                                Đã copy link
                              </>
                            ) : (
                              <>
                                <Share2 className="h-3 w-3" />
                                Chia sẻ
                              </>
                            )}
                          </button>
                        )}
                        <span
                          className={`hnue-spring-btn inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-extrabold text-white shadow-xs transition group-hover:brightness-105 ${
                            isPaidCol && !hasFullColAccess
                              ? 'bg-gradient-to-r from-amber-500 to-rose-500'
                              : 'hnue-cta-gloss bg-gradient-to-r from-indigo-600 to-violet-600'
                          }`}
                        >
                          {isPaidCol && !hasFullColAccess ? (
                            <>
                              <LockOpen className="h-3 w-3" />
                              Mở khóa
                            </>
                          ) : (
                            'Mở tuyển tập →'
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal chi tiết Tuyển tập */}
      {activeCollection && (() => {
        const activePrice = Math.max(0, Number(activeCollection.price_vnd ?? 0));
        const activePreviewCount = Math.max(0, Number(activeCollection.preview_quiz_count ?? 1));
        const isUnlocked = unlockedIds.has(activeCollection.id);
        const hasFullAccess =
          activePrice <= 0 ||
          isUnlocked ||
          isAdmin ||
          Boolean(user?.id && activeCollection.author_id === user.id);
        const activeItems = activeCollection.items ?? [];
        const modalAuthor = resolveCollectionAuthor(activeCollection);

        return (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xl"
          onClick={closeActiveCollection}
        >
          <div
            className="hnue-modal-pop flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white/95 shadow-2xl dark:border-white/12 dark:bg-slate-900/95"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <div className="min-w-0">
                <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                  {activeCollection.is_official && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                      <Sparkles className="h-3 w-3" />
                      Tuyển tập chính thức
                    </span>
                  )}
                  {activeCollection.course && (
                    <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                      {activeCollection.course.code} — {activeCollection.course.name}
                    </span>
                  )}
                  {activePrice > 0 && (
                    <>
                      <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-500 to-rose-500 px-2.5 py-0.5 text-xs font-black text-white shadow-sm">
                        <Tag className="h-3 w-3 shrink-0" />
                        {formatVnd(activePrice)}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        👥 Đã sở hữu: {(ownerCounts[activeCollection.id] ?? 0).toLocaleString('vi-VN')}
                      </span>
                      {hasFullAccess && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          {isUnlocked ? 'Bạn đã sở hữu ✓' : 'Đã mở khóa ✓'}
                        </span>
                      )}
                    </>
                  )}
                  {activeCollection.visibility === 'private' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <Lock className="h-3 w-3" />
                      Riêng tư
                    </span>
                  )}
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {activeCollection.title}
                </h3>
                <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <UserAvatar
                    src={modalAuthor.avatar_url}
                    name={modalAuthor.full_name}
                    size="xs"
                  />
                  <span>
                    Biên soạn:{' '}
                    <strong className="font-semibold text-slate-800 dark:text-slate-100">
                      {modalAuthor.full_name}
                    </strong>
                  </span>
                </div>
                {activeCollection.description && (
                  <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                    {activeCollection.description}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={closeActiveCollection}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {activePrice > 0 && !hasFullAccess && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/80 bg-gradient-to-r from-amber-50/90 via-rose-50/60 to-indigo-50/70 px-5 py-3 dark:border-amber-900/50 dark:from-amber-950/35 dark:via-slate-900 dark:to-indigo-950/30">
                <div className="text-xs text-slate-700 dark:text-slate-200">
                  <span className="font-bold text-amber-800 dark:text-amber-300">
                    {activePreviewCount > 0
                      ? `Học thử miễn phí ${activePreviewCount} đề đầu tiên.`
                      : 'Tuyển tập trả phí.'}
                  </span>{' '}
                  Mở khóa trọn bộ <strong>{activeItems.length} đề</strong> chỉ với{' '}
                  <strong className="text-rose-600 dark:text-rose-400">
                    {formatVnd(activePrice)}
                  </strong>
                  .
                </div>
                <button
                  type="button"
                  onClick={() => handleRequestUnlock(activeCollection)}
                  className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm hover:from-indigo-500 hover:to-violet-500"
                >
                  <LockOpen className="h-3.5 w-3.5" />
                  Mở khóa trọn bộ ({formatVnd(activePrice)})
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {activeItems.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Tuyển tập chưa có bộ đề nào.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {activeItems.map((item, idx) => {
                    const baseQuiz = item.quiz;
                    if (!baseQuiz) return null;
                    const normalizedBase = enrichCollectionQuiz(baseQuiz, courses);
                    const cachedFull = quizzesById?.[item.quiz_id];
                    const hydrated = hydratedQuizMeta[item.quiz_id];
                    const bestRatingSource = [cachedFull, hydrated, normalizedBase].reduce<
                      Partial<QuizCardItem> | undefined
                    >((best, cur) => {
                      if (!cur) return best;
                      const curCount = Number(cur.rating_count ?? 0);
                      const bestCount = Number(best?.rating_count ?? 0);
                      if (curCount > bestCount) return cur;
                      if (
                        curCount === bestCount &&
                        Number(cur.rating_avg ?? 0) > Number(best?.rating_avg ?? 0)
                      ) {
                        return cur;
                      }
                      return best;
                    }, undefined);
                    const fullQuiz: QuizCardItem = {
                      ...normalizedBase,
                      ...(cachedFull ?? {}),
                      ...(hydrated ?? {}),
                      question_count: Math.max(
                        Number(normalizedBase.question_count ?? 0),
                        Number(cachedFull?.question_count ?? 0),
                        Number(hydrated?.question_count ?? 0),
                      ),
                      total_weight: Math.max(
                        Number(normalizedBase.total_weight ?? 0),
                        Number(cachedFull?.total_weight ?? 0),
                        Number(hydrated?.total_weight ?? 0),
                      ),
                      attempt_count: Math.max(
                        Number(normalizedBase.attempt_count ?? 0),
                        Number(cachedFull?.attempt_count ?? 0),
                        Number(hydrated?.attempt_count ?? 0),
                      ),
                      rating_avg: Number(bestRatingSource?.rating_avg ?? 0),
                      rating_count: Number(bestRatingSource?.rating_count ?? 0),
                    };
                    const fallbackScore = bestScoreByQuiz[fullQuiz.id];
                    const itemProgress: UserQuizProgress | undefined =
                      progressByQuiz?.[fullQuiz.id] ??
                      (fallbackScore !== undefined
                        ? {
                            bestScore: fallbackScore,
                            latestScore: fallbackScore,
                            userAttempts: 1,
                            latestAt: '',
                          }
                        : undefined);

                    const locked = isCollectionQuizLocked({
                      collection: activeCollection,
                      index: idx,
                      isUnlocked,
                      isAdmin,
                      currentUserId: user?.id,
                    });

                    return (
                      <div key={item.quiz_id} className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between px-1">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              locked
                                ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                : itemProgress
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                                  : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                            }`}
                          >
                            {locked && <Lock className="h-3 w-3" />}
                            #{idx + 1} • Đề {idx + 1}
                            {activePrice > 0 && !isUnlocked && !locked && idx < activePreviewCount
                              ? ' • Học thử miễn phí'
                              : ''}
                          </span>
                        </div>

                        {locked ? (
                          <div className="relative flex min-w-0 flex-1 flex-col justify-between rounded-2xl border border-slate-200/90 bg-slate-50/80 p-5 dark:border-slate-800 dark:bg-slate-900/60">
                            <div>
                              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                {fullQuiz.course?.name && (
                                  <span className="rounded-lg bg-slate-200/70 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                    {fullQuiz.course.name}
                                  </span>
                                )}
                                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100/90 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                  <Lock className="h-3 w-3" /> Đề trả phí
                                </span>
                              </div>
                              <h4 className="text-base font-bold leading-snug text-slate-800 dark:text-slate-100">
                                {fullQuiz.title}
                              </h4>
                              {(() => {
                                const cleanLockedDesc = parseQuizDescription(
                                  fullQuiz.description,
                                ).cleanDescription;
                                return cleanLockedDesc ? (
                                  <p className="mt-1.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                                    {cleanLockedDesc}
                                  </p>
                                ) : null;
                              })()}
                            </div>

                            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-3 dark:border-slate-800">
                              <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                                {Number(fullQuiz.question_count ?? 0) > 0 && (
                                  <span>{fullQuiz.question_count} câu</span>
                                )}
                                <span>{fullQuiz.time_limit_minutes}p</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRequestUnlock(activeCollection)}
                                className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-indigo-700"
                              >
                                <LockOpen className="h-3.5 w-3.5" />
                                Mở khóa trọn bộ ({formatVnd(activePrice)})
                              </button>
                            </div>
                          </div>
                        ) : (
                          <QuizCard
                            quiz={fullQuiz}
                            progress={itemProgress}
                            isBookmarked={Boolean(bookmarkedIds?.has(fullQuiz.id))}
                            onToggleBookmark={onToggleBookmark ?? (() => {})}
                            isAuthor={Boolean(user?.id && fullQuiz.author_id === user.id)}
                            isCopied={copiedId === fullQuiz.id}
                            onCopyShareLink={onCopyShareLink}
                            onOpenQr={onOpenQr}
                            onDelete={onDeleteQuiz}
                            onToggleHype={onToggleHype}
                            togglingHype={togglingHypeQuizId === fullQuiz.id}
                            paidCollectionInfo={
                              activePrice > 0
                                ? {
                                    id: activeCollection.id,
                                    title: activeCollection.title,
                                    price_vnd: activePrice,
                                    isPreview: idx < activePreviewCount,
                                    isUnlocked,
                                    ownerCount: ownerCounts[activeCollection.id] ?? 0,
                                  }
                                : undefined
                            }
                            onOpenUnlockCollection={() => handleRequestUnlock(activeCollection)}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/90">
              <div className="flex items-center gap-2">
                {activeCollection.visibility === 'public' && (
                  <button
                    type="button"
                    onClick={() => handleCopyCollectionLink(activeCollection)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      copiedCollectionId === activeCollection.id
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/60 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-600 dark:hover:text-indigo-300'
                    }`}
                  >
                    {copiedCollectionId === activeCollection.id ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        Đã copy link
                      </>
                    ) : (
                      <>
                        <Share2 className="h-3.5 w-3.5" />
                        Chia sẻ link
                      </>
                    )}
                  </button>
                )}
                {user &&
                  allowManage &&
                  (activeCollection.author_id === user.id || isAdmin) && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const col = activeCollection;
                          closeActiveCollection();
                          openEditor(col);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Sửa
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === activeCollection.id}
                        onClick={() => handleDelete(activeCollection)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Xóa
                      </button>
                    </>
                  )}
              </div>

              {(() => {
                if (activeItems.length === 0) return null;
                const accessibleItems = activeItems.filter(
                  (_it, idx) =>
                    !isCollectionQuizLocked({
                      collection: activeCollection,
                      index: idx,
                      isUnlocked,
                      isAdmin,
                      currentUserId: user?.id,
                    }),
                );
                const nextAccessible =
                  accessibleItems.find((it) => bestScoreByQuiz[it.quiz_id] === undefined) ??
                  accessibleItems[0];
                const nextIdx = nextAccessible
                  ? activeItems.findIndex((it) => it.quiz_id === nextAccessible.quiz_id)
                  : -1;
                const allAccessibleDone =
                  accessibleItems.length > 0 &&
                  accessibleItems.every((it) => bestScoreByQuiz[it.quiz_id] !== undefined);

                return (
                  <div className="flex flex-wrap items-center gap-2">
                    {nextAccessible && (
                      <button
                        type="button"
                        onClick={() => {
                          closeActiveCollection();
                          navigate(`/quiz/${nextAccessible.quiz_id}`);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-500"
                      >
                        <Award className="h-4 w-4" />
                        {activePrice > 0 && !hasFullAccess
                          ? `Làm đề học thử (Đề ${nextIdx + 1})`
                          : allAccessibleDone
                            ? 'Ôn lại từ Đề 1'
                            : `Làm đề tiếp theo (Đề ${nextIdx + 1})`}
                      </button>
                    )}
                    {activePrice > 0 && !hasFullAccess && (
                      <button
                        type="button"
                        onClick={() => handleRequestUnlock(activeCollection)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700"
                      >
                        <LockOpen className="h-4 w-4" />
                        Mở khóa trọn bộ ({formatVnd(activePrice)})
                      </button>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
        );
      })()}

      {/* Modal Tạo / Chỉnh sửa Tuyển tập */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
          onClick={() => !saving && setEditorOpen(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {editingCollection ? 'Chỉnh sửa Tuyển tập bộ đề' : 'Tạo Tuyển tập bộ đề mới'}
              </h3>
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditorOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {formError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                  {formError}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Tên tuyển tập *
                  </label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="VD: Chuỗi đề KTHP Hóa hữu cơ 1 (Đề 1 → 5)"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Học phần (tùy chọn)
                  </label>
                  <CustomSelect
                    value={formCourseId}
                    onChange={(val) => void handleCourseChange(val)}
                    options={courseSelectOptions}
                    placeholder="-- Tổng hợp nhiều môn --"
                    ariaLabel="Chọn học phần cho tuyển tập"
                    searchable
                    searchPlaceholder="Tìm mã hoặc tên học phần..."
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Hiển thị
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setFormVisibility('public')}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                        formVisibility === 'public'
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200'
                          : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Globe className="h-3.5 w-3.5" /> Công khai
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormVisibility('private')}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                        formVisibility === 'private'
                          ? 'border-slate-500 bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                          : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Lock className="h-3.5 w-3.5" /> Riêng tư
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Mô tả ngắn
                  </label>
                  <textarea
                    rows={2}
                    value={formDesc}
                    onChange={(e) => setFormDesc(e.target.value)}
                    placeholder="Ghi chú lộ trình ôn tập, đối tượng hoặc mẹo làm series..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                {isAdmin && (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Giá bán (VNĐ) <span className="font-normal text-slate-400">(0 = Miễn phí)</span>
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={formPriceVnd}
                        onChange={(e) => setFormPriceVnd(e.target.value)}
                        placeholder="0"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Số đề xem thử miễn phí <span className="font-normal text-slate-400">(mặc định 1)</span>
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={20}
                        value={formPreviewCount}
                        onChange={(e) => setFormPreviewCount(e.target.value)}
                        placeholder="1"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>
                    <label className="sm:col-span-2 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs font-semibold text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                      <input
                        type="checkbox"
                        checked={formIsOfficial}
                        onChange={(e) => setFormIsOfficial(e.target.checked)}
                        className="rounded border-amber-400"
                      />
                      Đánh dấu là Tuyển tập chính thức (Admin)
                    </label>
                  </>
                )}
              </div>

              {/* Quiz selector & ordering */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="flex flex-col rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <div className="mb-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                    Thứ tự trong tuyển tập ({selectedQuizzes.length} đề)
                  </div>
                  <div className="max-h-[420px] min-h-[240px] flex-1 space-y-1.5 overflow-y-auto pr-1">
                    {selectedQuizzes.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-400">
                        Chọn bộ đề ở cột bên phải để thêm vào đây.
                      </p>
                    ) : (
                      selectedQuizzes.map((q, idx) => (
                        <div
                          key={q.id}
                          className="flex items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800/60"
                        >
                          <span className="shrink-0 font-bold text-indigo-600 dark:text-indigo-300">
                            #{idx + 1}
                          </span>
                          <span className="min-w-0 flex-1 line-clamp-2 font-medium text-slate-800 dark:text-slate-200">
                            {q.title}
                          </span>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveQuiz(idx, -1)}
                            className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-700"
                            title="Lên"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === selectedQuizzes.length - 1}
                            onClick={() => moveQuiz(idx, 1)}
                            className="rounded p-1 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-slate-700"
                            title="Xuống"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedQuizzes((prev) => prev.filter((item) => item.id !== q.id))
                            }
                            className="rounded p-1 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/60"
                            title="Bỏ khỏi tuyển tập"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="flex flex-col rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <div className="mb-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                    {isAdmin
                      ? 'Nhặt đề (của bạn + công khai toàn hệ thống)'
                      : 'Chọn từ các bộ đề của bạn'}
                  </div>
                  <div className="relative mb-2">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={quizSearch}
                      onChange={(e) => handleAdminSearch(e.target.value)}
                      placeholder={
                        isAdmin ? 'Tìm tên đề, môn học hoặc tác giả...' : 'Lọc bộ đề của bạn...'
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                  <div className="max-h-[420px] min-h-[240px] flex-1 space-y-1.5 overflow-y-auto pr-1">
                    {loadingQuizzes ? (
                      <div className="flex items-center justify-center py-6 text-xs text-slate-400">
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        Đang tải...
                      </div>
                    ) : availablePickerQuizzes.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-400">
                        Không còn bộ đề phù hợp.
                      </p>
                    ) : (
                      availablePickerQuizzes.map((q) => (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => setSelectedQuizzes((prev) => [...prev, q])}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200/70 bg-white px-3 py-2 text-left text-xs transition hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-700/70 dark:bg-slate-800/40 dark:hover:border-indigo-700"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="line-clamp-2 font-medium text-slate-800 dark:text-slate-200">
                              {q.title}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {q.course?.code ? `${q.course.code} • ` : ''}
                              {q.author?.full_name || 'Của bạn'}
                            </div>
                          </div>
                          <Plus className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-300" />
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3 dark:border-slate-800">
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditorOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-60"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {editingCollection ? 'Lưu thay đổi' : 'Tạo tuyển tập'}
              </button>
            </div>
          </form>
        </div>
      )}

      {user?.id && (
        <CollectionPurchaseModal
          open={Boolean(purchaseTarget)}
          onClose={() => setPurchaseTarget(null)}
          collection={purchaseTarget}
          userId={user.id}
          onUnlocked={(colId) => {
            setUnlockedIds((prev) => {
              const next = new Set(prev);
              next.add(colId);
              return next;
            });
            setOwnerCounts((prev) => ({
              ...prev,
              [colId]: (prev[colId] ?? 0) + 1,
            }));
            invalidateCache('collections:');
          }}
        />
      )}
    </section>
  );
}
