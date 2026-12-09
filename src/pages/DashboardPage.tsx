import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  Atom,
  BarChart3,
  Bookmark,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  CloudUpload,
  Edit3,
  EyeOff,
  FileSearch,
  Flame,
  FlaskConical,
  GraduationCap,
  History,
  Image as ImageIcon,
  LayoutDashboard,
  Loader2,
  LogIn,
  Mail,
  Play,
  Plus,
  Printer,
  RotateCcw,
  Star,
  Trash2,
  UserCog,
  Users,
  X,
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
  clearGuestAttempts,
  deleteGuestAttempt,
  GUEST_SYNCED_EVENT,
  getGuestAttempts,
  guestRecordsToAttempts,
  loadGuestWrongItems,
  markGuestQuestionMastered,
} from '../lib/guestStorage';
import { formatProfileAffiliation } from '../lib/profile';
import { isEnglishQuizContext } from '../lib/ai';
import { printWithKatexReady, sanitizeFileTitle } from '../lib/print';
import {
  formatShortAnswerKey,
  formatTrueFalseKeySummary,
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
  getTrueFalseSubLabel,
  isShortAnswerQuestion,
  isTrueFalseQuestion,
} from '../lib/scoring';
import type { Attempt, Question, Quiz } from '../types/database';
import { MathChemRenderer } from '../components/MathChemRenderer';
import { QuizDifficultyBadge } from '../components/QuizDifficultyBadge';
import { QuizArchivedBadge } from '../components/QuizArchivedBadge';
import { AttemptReviewModal } from '../components/AttemptReviewModal';
import { FollowListModal } from '../components/FollowListModal';
import { SettingsModal } from '../components/SettingsModal';
import { StudyOverviewCards, StudyTrendAndCourses } from '../components/StudyStatsSection';
import { UserAvatar } from '../components/UserAvatar';
import { WrongBankPractice } from '../components/WrongBankPractice';

interface WrongQuestionItem {
  question: Question;
  quizTitle: string;
  quizId: string;
  courseId?: string | null;
  courseCode?: string;
  courseName?: string;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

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

interface RawAttemptAnswerRow {
  question_id: string;
  is_correct: boolean;
  question:
    | (Question & {
        quiz?: {
          id: string;
          title: string;
          course?: { id: string; code: string; name: string } | null;
        };
      })
    | null;
}

function buildWrongItemsFromAnswerRows(rows: RawAttemptAnswerRow[] | null | undefined): WrongQuestionItem[] {
  const nextWrongItems: WrongQuestionItem[] = [];
  if (!rows || rows.length === 0) return nextWrongItems;

  const latestByQuestion = new Map<
    string,
    {
      isCorrect: boolean;
      question: Question;
      quizTitle: string;
      quizId: string;
      courseId?: string | null;
      courseCode?: string;
      courseName?: string;
    }
  >();

  for (const row of rows) {
    if (!latestByQuestion.has(row.question_id) && row.question) {
      latestByQuestion.set(row.question_id, {
        isCorrect: row.is_correct,
        question: row.question,
        quizTitle: row.question.quiz?.title || 'Bộ đề trắc nghiệm',
        quizId: row.question.quiz?.id || row.question.quiz_id,
        courseId: row.question.quiz?.course?.id ?? null,
        courseCode: row.question.quiz?.course?.code,
        courseName: row.question.quiz?.course?.name,
      });
    }
  }

  latestByQuestion.forEach((val) => {
    if (!val.isCorrect) {
      nextWrongItems.push({
        question: val.question,
        quizTitle: val.quizTitle,
        quizId: val.quizId,
        courseId: val.courseId,
        courseCode: val.courseCode,
        courseName: val.courseName,
      });
    }
  });

  return nextWrongItems;
}

async function fetchUserWrongItems(): Promise<WrongQuestionItem[]> {
  const { data } = await supabase
    .from('attempt_answers')
    .select(
      'question_id, is_correct, created_at, question:questions(*, quiz:quizzes(id, title, course:courses(id, code, name)))',
    )
    .order('created_at', { ascending: false })
    .limit(200);

  return buildWrongItemsFromAnswerRows(data as unknown as RawAttemptAnswerRow[] | null);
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
  const [omrPreviewError, setOmrPreviewError] = useState('');
  const [reviewAttempt, setReviewAttempt] = useState<Attempt | null>(null);
  const [confirmDeleteAttemptId, setConfirmDeleteAttemptId] = useState<string | null>(null);
  const [deletingAttemptId, setDeletingAttemptId] = useState<string | null>(null);
  const [confirmClearAllHistory, setConfirmClearAllHistory] = useState(false);
  const [clearingAllHistory, setClearingAllHistory] = useState(false);
  const [togglingArchiveQuizId, setTogglingArchiveQuizId] = useState<string | null>(null);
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
      const [attRes, myQRes, nextWrongItems, followersRes, followingRes, savedQuizzes] =
        await Promise.all([
          supabase
            .from('attempts')
            .select('*, quiz:quizzes(id, title, share_code, course:courses(id, code, name, category))')
            .eq('user_id', userId)
            .order('completed_at', { ascending: false })
            .limit(100),
          supabase
            .from('quizzes')
            .select('*, course:courses(*), questions(count), attempts(count)')
            .eq('author_id', userId)
            .order('created_at', { ascending: false }),
          fetchUserWrongItems().catch(() => [] as WrongQuestionItem[]),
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
        const rawMine = myQRes.data as Array<
          Quiz & { questions?: Array<{ count: number }>; attempts?: Array<{ count: number }> }
        >;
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
          attempt_count: q.attempts?.[0]?.count ?? 0,
          open_reports_count: reportCounts.get(q.id) ?? 0,
        }));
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

  const handleToggleArchiveQuiz = async (quiz: Quiz) => {
    if (togglingArchiveQuizId) return;
    const nextArchived = !Boolean(quiz.is_archived);
    setTogglingArchiveQuizId(quiz.id);
    setMyQuizzes((prev) =>
      prev.map((item) => (item.id === quiz.id ? { ...item, is_archived: nextArchived } : item)),
    );
    try {
      const { error } = await supabase
        .from('quizzes')
        .update({ is_archived: nextArchived, updated_at: new Date().toISOString() })
        .eq('id', quiz.id);
      if (error) throw error;
      invalidateCache('dashboard:');
      invalidateCache('quizzes:');
    } catch {
      setMyQuizzes((prev) =>
        prev.map((item) => (item.id === quiz.id ? { ...item, is_archived: quiz.is_archived } : item)),
      );
    } finally {
      setTogglingArchiveQuizId(null);
    }
  };

  const handleMasteredWrongQuestion = async (questionId: string) => {
    setWrongItems((prev) => prev.filter((item) => item.question.id !== questionId));
    if (user) {
      await supabase
        .from('attempt_answers')
        .delete()
        .eq('question_id', questionId)
        .eq('is_correct', false);
      invalidateCache('dashboard:');
    } else {
      markGuestQuestionMastered(questionId);
    }
  };

  const wrongCourseOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string; count: number }>();
    for (const item of wrongItems) {
      if (!item.courseId && !item.courseName) continue;
      const id = item.courseId || item.courseName || 'other';
      const label = item.courseCode
        ? `${item.courseCode} — ${item.courseName || ''}`
        : item.courseName || 'Học phần';
      const existing = map.get(id);
      if (existing) existing.count += 1;
      else map.set(id, { id, label, count: 1 });
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [wrongItems]);

  const filteredWrongItems = useMemo(() => {
    if (wrongCourseFilter === 'all') return wrongItems;
    return wrongItems.filter((item) => (item.courseId || item.courseName || 'other') === wrongCourseFilter);
  }, [wrongItems, wrongCourseFilter]);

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
      fileTitle: `HNUE Quiz - Ngan hang cau sai - ${coursePart}`,
      onBefore: () => setPreparingWrongPrint(true),
      onAfter: () => setPreparingWrongPrint(false),
    });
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
    const recent10 = [...attempts]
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

  useEffect(() => {
    if (!omrPreviewAttempt) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOmrPreviewAttempt(null);
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [omrPreviewAttempt]);

  const handleOpenOmrPreview = async (attempt: Attempt) => {
    if (!attempt.omr_image_path) return;
    setOmrPreviewAttempt(attempt);
    setOmrPreviewUrl('');
    setOmrPreviewError('');
    setLoadingOmrPreview(true);
    try {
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
          await supabase.storage.from('omr-scans').remove([attempt.omr_image_path]);
        }

        const { error: delErr } = await supabase
          .from('attempts')
          .delete()
          .eq('id', attempt.id)
          .eq('user_id', user.id);

        if (delErr) {
          setHistoryActionError(`Không thể xóa lượt làm bài: ${delErr.message}`);
          return;
        }

        setAttempts((prev) => prev.filter((item) => item.id !== attempt.id));
        if (omrPreviewAttempt?.id === attempt.id) {
          setOmrPreviewAttempt(null);
        }
        setConfirmDeleteAttemptId(null);
        invalidateCache('dashboard:');
        invalidateCache('leaderboard:');

        const refreshedWrong = await fetchUserWrongItems().catch(() => null);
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
        const { data: extraImgRows } = await supabase
          .from('attempts')
          .select('omr_image_path')
          .eq('user_id', user.id)
          .not('omr_image_path', 'is', null);
        if (Array.isArray(extraImgRows)) {
          extraImgRows.forEach((row) => {
            if (typeof row.omr_image_path === 'string' && row.omr_image_path) {
              pathSet.add(row.omr_image_path);
            }
          });
        }

        const paths = Array.from(pathSet);
        if (paths.length > 0) {
          await supabase.storage.from('omr-scans').remove(paths);
        }

        const { error: delErr } = await supabase
          .from('attempts')
          .delete()
          .eq('user_id', user.id);

        if (delErr) {
          setHistoryActionError(`Không thể xóa toàn bộ lịch sử: ${delErr.message}`);
          return;
        }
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
          <StudyOverviewCards
            className="mt-6"
            stats={stats}
            extraCard={
              <div className="min-w-0 rounded-2xl bg-amber-50/70 p-4 dark:bg-amber-950/30">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-600 dark:text-amber-400">
                  <Flame className="h-4 w-4 shrink-0" /> Ngân hàng câu sai
                </div>
                <div className="mt-1.5 text-2xl font-black text-slate-900 dark:text-white">
                  {wrongItems.length}{' '}
                  <span className="text-xs font-normal text-slate-500">câu cần ôn</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Tự động cập nhật sau mỗi lượt làm bài
                </div>
              </div>
            }
          />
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
          <StudyTrendAndCourses
            recent10={stats.recent10}
            courseStats={stats.courseStats}
            emptyChartAction={
              <Link to="/courses" className="mt-2 text-xs font-bold text-indigo-600 underline">
                Làm thử một bộ đề ngay
              </Link>
            }
          />
        ) : tab === 'history' ? (
          <div className="space-y-3">
            {historyActionError && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                <span>{historyActionError}</span>
                <button
                  type="button"
                  onClick={() => setHistoryActionError('')}
                  className="shrink-0 rounded-lg p-1 hover:bg-rose-100 dark:hover:bg-rose-900/50"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {attempts.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Hiển thị {attempts.length} lượt làm bài gần nhất
                </span>

                {confirmClearAllHistory ? (
                  <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 dark:border-rose-900/60 dark:bg-rose-950/40">
                    <span className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                      Xóa vĩnh viễn tất cả lịch sử?
                    </span>
                    <button
                      type="button"
                      disabled={clearingAllHistory}
                      onClick={() => void handleClearAllHistory()}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-bold text-white transition hover:bg-rose-700 disabled:opacity-60"
                    >
                      {clearingAllHistory ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Trash2 className="h-3 w-3" />
                      )}
                      Xác nhận
                    </button>
                    <button
                      type="button"
                      disabled={clearingAllHistory}
                      onClick={() => setConfirmClearAllHistory(false)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Hủy
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(deletingAttemptId)}
                    onClick={() => {
                      setConfirmDeleteAttemptId(null);
                      setConfirmClearAllHistory(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Xóa tất cả lịch sử
                  </button>
                )}
              </div>
            )}

            {attempts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                Bạn chưa làm bài kiểm tra nào.{' '}
                <Link to="/courses" className="font-bold text-indigo-600 underline">
                  Vào kho đề thử ngay!
                </Link>
              </div>
            ) : (
              attempts.map((a) => {
                const isConfirming = confirmDeleteAttemptId === a.id;
                const isDeleting = deletingAttemptId === a.id;

                return (
                  <div
                    key={a.id}
                    className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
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

                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 sm:justify-end sm:gap-3">
                      <div className="text-left sm:text-right">
                        <div className="text-base font-black text-indigo-600 dark:text-indigo-400">
                          {Number(a.score).toFixed(2)}/10
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 sm:justify-end">
                          <span>
                            {a.correct_count}/{a.total_questions} câu
                          </span>
                          <span>•</span>
                          <span className="inline-flex items-center gap-0.5">
                            <Clock className="h-3 w-3" /> {formatDuration(a.duration_seconds)}
                          </span>
                        </div>
                      </div>
                      {a.omr_image_path && (
                        <button
                          type="button"
                          onClick={() => void handleOpenOmrPreview(a)}
                          className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/50"
                        >
                          <ImageIcon className="h-3.5 w-3.5" />
                          Xem ảnh phiếu
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setReviewAttempt(a)}
                        className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                      >
                        <FileSearch className="h-3.5 w-3.5" />
                        Xem lại bài
                      </button>
                      <Link
                        to={`/quiz/${a.quiz_id}`}
                        className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        Làm lại
                      </Link>
                      {isConfirming ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDeleteAttempt(a)}
                            className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-2.5 py-1.5 text-xs font-bold text-white transition hover:bg-rose-700 disabled:opacity-60"
                          >
                            {isDeleting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                            Xóa
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteAttemptId(null)}
                            className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            Hủy
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(deletingAttemptId) || clearingAllHistory}
                          onClick={() => {
                            setConfirmClearAllHistory(false);
                            setConfirmDeleteAttemptId(a.id);
                          }}
                          title="Xóa lượt làm bài này"
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Xóa
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : tab === 'mistakes' ? (
          <div className="space-y-4">
            {practicingWrongItems ? (
              <WrongBankPractice
                items={practicingWrongItems}
                onMastered={handleMasteredWrongQuestion}
                onClose={() => setPracticingWrongItems(null)}
              />
            ) : wrongItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
                <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-emerald-500" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  Tuyệt vời! Bạn không còn câu sai nào tồn đọng.
                </p>
              </div>
            ) : (
              <>
                {/* Practice launcher & filter bar */}
                <div className="flex flex-col justify-between gap-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/50 p-4 sm:flex-row sm:items-center dark:border-indigo-900/60 dark:bg-indigo-950/25">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    {wrongCourseOptions.length > 0 && (
                      <select
                        value={wrongCourseFilter}
                        onChange={(e) => setWrongCourseFilter(e.target.value)}
                        aria-label="Lọc câu sai theo học phần"
                        className="w-full min-w-0 max-w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 sm:w-auto sm:max-w-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        <option value="all">Tất cả học phần ({wrongItems.length} câu)</option>
                        {wrongCourseOptions.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label} ({opt.count})
                          </option>
                        ))}
                      </select>
                    )}

                    {filteredWrongItems.length > 20 && (
                      <select
                        value={wrongPracticeLimit}
                        onChange={(e) => setWrongPracticeLimit(e.target.value as '20' | '30' | 'all')}
                        aria-label="Số câu ôn lại"
                        className="min-w-0 max-w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        <option value="20">Tối đa 20 câu</option>
                        <option value="30">Tối đa 30 câu</option>
                        <option value="all">Tất cả ({filteredWrongItems.length} câu)</option>
                      </select>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative" ref={wrongPrintMenuRef}>
                      <button
                        type="button"
                        disabled={wrongPracticePool.length === 0 || preparingWrongPrint}
                        onClick={() => setShowWrongPrintMenu((v) => !v)}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 shadow-xs transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        {preparingWrongPrint ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Printer className="h-3.5 w-3.5" />
                        )}
                        {preparingWrongPrint ? 'Đang tải font in...' : 'In / Xuất PDF'}
                        {!preparingWrongPrint && <ChevronDown className="h-3.5 w-3.5 opacity-70" />}
                      </button>

                      {showWrongPrintMenu && (
                        <div className="absolute right-0 z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                          <button
                            type="button"
                            onClick={() => void handlePrintWrongBank(false)}
                            className="flex w-full flex-col rounded-xl px-3 py-2 text-left transition hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                          >
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              Chỉ đề câu hỏi ({wrongPracticePool.length} câu)
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              Xuất phiếu ôn tập sạch để tự làm trên giấy / PDF
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handlePrintWrongBank(true)}
                            className="mt-1 flex w-full flex-col rounded-xl px-3 py-2 text-left transition hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                          >
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              Kèm đáp án &amp; hướng dẫn giải
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              Ngắt trang riêng bảng đáp án và lời giải ở cuối
                            </span>
                          </button>
                          <div className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-[10px] leading-relaxed text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                            Mẹo: Bỏ chọn <strong>Headers and footers</strong> trong hộp thoại in trình duyệt để PDF không dính link URL.
                          </div>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={wrongPracticePool.length === 0}
                      onClick={() => setPracticingWrongItems(wrongPracticePool)}
                      className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Luyện lại {wrongPracticePool.length} câu hay sai
                    </button>
                  </div>
                </div>

                {filteredWrongItems.map(({ question, quizTitle, quizId, courseCode }) => {
                  const picked = revealedIds[question.id];
                  const isTf = isTrueFalseQuestion(question);
                  const isShort = isShortAnswerQuestion(question);
                  const isTfRevealed = Boolean(revealedTfIds[question.id]);
                  const isShortRevealed = Boolean(revealedShortIds[question.id]);
                  const tfExpected = getNormalizedTrueFalseAnswers(question);
                  return (
                    <div
                      key={question.id}
                      className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          {courseCode && (
                            <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                              {courseCode}
                            </span>
                          )}
                          {isTf && (
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                              Đúng/Sai {question.options.length} ý
                            </span>
                          )}
                          {isShort && (
                            <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                              Trả lời ngắn
                            </span>
                          )}
                          <span className="font-bold text-amber-600 dark:text-amber-400">
                            Từ đề: {quizTitle}
                          </span>
                        </div>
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

                      {isShort ? (
                        <div className="space-y-2">
                          {isShortRevealed ? (
                            <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 px-3.5 py-2.5 text-sm font-bold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/35 dark:text-emerald-200">
                              Đáp án chuẩn:{' '}
                              <span className="font-mono text-base font-extrabold">
                                {formatShortAnswerKey(question, true)}
                              </span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedShortIds((prev) => ({ ...prev, [question.id]: true }))
                              }
                              className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                            >
                              Xem đáp án Trả lời ngắn &amp; giải thích
                            </button>
                          )}
                        </div>
                      ) : isTf ? (
                        <div className="space-y-2">
                          {question.options.map((opt, idx) => (
                            <div
                              key={idx}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm dark:border-slate-800 dark:bg-slate-950"
                            >
                              <div className="min-w-0 flex-1 leading-relaxed">
                                <strong className="mr-1.5">{getTrueFalseSubLabel(idx)})</strong>
                                <MathChemRenderer content={opt} inline />
                              </div>
                              {isTfRevealed && (
                                <span
                                  className={`shrink-0 rounded-lg px-2.5 py-0.5 text-xs font-extrabold ${
                                    tfExpected[idx]
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                  }`}
                                >
                                  {tfExpected[idx] ? 'Đúng' : 'Sai'}
                                </span>
                              )}
                            </div>
                          ))}
                          {!isTfRevealed && (
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedTfIds((prev) => ({ ...prev, [question.id]: true }))
                              }
                              className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                            >
                              Xem đáp án Đúng/Sai &amp; giải thích
                            </button>
                          )}
                        </div>
                      ) : (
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
                                className={`min-w-0 rounded-xl border p-3.5 text-left text-sm leading-relaxed transition ${cls}`}
                              >
                                <strong className="mr-1.5">{String.fromCharCode(65 + idx)}.</strong>
                                <MathChemRenderer content={opt} inline />
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {(isTf ? isTfRevealed : isShort ? isShortRevealed : picked !== undefined) &&
                        question.explanation && (
                        <div className="mt-3 rounded-xl bg-indigo-50/60 p-3.5 text-sm leading-relaxed text-slate-700 dark:bg-indigo-950/30 dark:text-slate-300">
                          <strong>Giải thích: </strong>
                          <MathChemRenderer content={question.explanation} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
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
                        <QuizDifficultyBadge difficulty={q.difficulty} compact />
                        <QuizArchivedBadge isArchived={q.is_archived} compact />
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

                  <div className="space-y-2.5 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-500 dark:text-slate-400">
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
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleRemoveBookmark(q.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-amber-700 transition hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300"
                      >
                        <Bookmark className="h-3 w-3 shrink-0 fill-amber-500 dark:fill-amber-400" />
                        Bỏ lưu
                      </button>
                      <Link
                        to={`/quiz/${q.id}`}
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-white hover:bg-indigo-700"
                      >
                        <FlaskConical className="h-3.5 w-3.5 shrink-0" /> Vào thi
                      </Link>
                    </div>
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
                      <QuizDifficultyBadge difficulty={q.difficulty} compact />
                      <QuizArchivedBadge isArchived={q.is_archived} compact />
                      <span className="text-slate-400">
                        • {q.question_count ?? 0} câu • {(q.attempt_count ?? 0).toLocaleString('vi-VN')} lượt làm
                      </span>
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
                    <button
                      type="button"
                      disabled={togglingArchiveQuizId === q.id}
                      onClick={() => void handleToggleArchiveQuiz(q)}
                      title={
                        q.is_archived
                          ? 'Bỏ mác đề form cũ / hiển thị lại mặc định'
                          : 'Gắn mác Đề form cũ / Lưu trữ'
                      }
                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-semibold transition disabled:opacity-60 ${
                        q.is_archived
                          ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/50'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {togglingArchiveQuizId === q.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Archive className="h-3.5 w-3.5" />
                      )}
                      <span className="hidden sm:inline">
                        {q.is_archived ? 'Bỏ lưu trữ' : 'Lưu trữ'}
                      </span>
                    </button>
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
                src={`${import.meta.env.BASE_URL}logo.jpg`}
                alt="HNUE Quiz"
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
                {(
                  (!isGuestMode && profile?.school?.trim()) ||
                  'HNUE QUIZ • ÔN THI CỘNG ĐỒNG'
                ).normalize('NFC')}
              </div>
              <div className="cambridge-label mt-0.5 text-[11pt]">
                Người ôn:{' '}
                <strong>
                  {(
                    (!isGuestMode && profile?.full_name?.trim()) ||
                    (!isGuestMode && user?.email?.split('@')[0]) ||
                    'Thành viên HNUE Quiz'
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
              Tổng hợp từ Ngân hàng câu sai trên HNUE Quiz • Chúc bạn ôn tập hiệu quả!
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
                        : String.fromCharCode(65 + item.question.correct_index)}
                  </div>
                ))}
              </div>

              <div className="space-y-3">
                {wrongPracticePool.map((item, idx) => {
                  const q = item.question;
                  const isTf = isTrueFalseQuestion(q);
                  const isShort = isShortAnswerQuestion(q);
                  return (
                    <div key={`exp-wrong-${q.id}`} className="print:break-inside-avoid">
                      <div>
                        <strong className="cambridge-label">
                          Câu {idx + 1} — Đáp án đúng:{' '}
                          {isTf
                            ? formatTrueFalseKeySummary(q, false)
                            : isShort
                              ? formatShortAnswerKey(q, true)
                              : `${String.fromCharCode(65 + q.correct_index)}.`}
                        </strong>{' '}
                        {!isTf && !isShort && (
                          <MathChemRenderer
                            content={q.options[q.correct_index] || ''}
                            inline
                            className="cambridge-option"
                          />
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs print:hidden"
          onClick={() => setOmrPreviewAttempt(null)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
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
    </>
  );
};
