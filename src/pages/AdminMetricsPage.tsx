import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  BookOpen,
  Clock,
  Download,
  Flame,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { isAdminEmail } from '../lib/admin';
import { formatVnd } from '../lib/donations';
import {
  fetchAllPublicAttemptsPaged,
  fetchLeaderboardAttemptsFromR2,
  type RewardAttemptRow,
} from '../lib/leaderboardRewards';
import { fetchFromR2Cdn, supabase } from '../lib/supabase';
import {
  exportAdminMetricsToExcel,
  type AdminExcelExportPayload,
} from '../lib/adminMetricsExport';
import type { Quiz } from '../types/database';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;

function formatCompactAxis(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(n));
}

interface AdminProfileRow {
  id: string;
  created_at: string;
  last_seen_at: string | null;
}

interface AdminDraftRow {
  user_id: string;
  updated_at: string;
}

interface AdminDonationRow {
  amount: number;
  status: string;
  created_at?: string | null;
}

interface AdminReportRow {
  id: string;
  status: string;
}

function getVnDateKey(ms: number): string {
  const vn = new Date(ms + VN_OFFSET_MS);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vn.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getVnShortLabel(ms: number): string {
  const vn = new Date(ms + VN_OFFSET_MS);
  return `${String(vn.getUTCDate()).padStart(2, '0')}/${String(vn.getUTCMonth() + 1).padStart(2, '0')}`;
}

function getVnHour(ms: number): number {
  return new Date(ms + VN_OFFSET_MS).getUTCHours();
}

function computeAttemptXp(a: RewardAttemptRow): number {
  const score = Number(a.score) || 0;
  const correct = Number(a.correct_count) || 0;
  return Math.round(score * correct * 10);
}

export const AdminMetricsPage: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const isAdmin = isAdminEmail(user?.email);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string>('');

  const [attempts, setAttempts] = useState<RewardAttemptRow[]>([]);
  const [quizzesMap, setQuizzesMap] = useState<Map<string, Quiz>>(() => new Map());
  const [profiles, setProfiles] = useState<AdminProfileRow[]>([]);
  const [activeDrafts, setActiveDrafts] = useState<AdminDraftRow[]>([]);
  const [donations, setDonations] = useState<AdminDonationRow[]>([]);
  const [reports, setReports] = useState<AdminReportRow[]>([]);

  const [hourlyScope, setHourlyScope] = useState<'24h' | 'week' | 'all'>('24h');
  const [hourlyMetric, setHourlyMetric] = useState<'xp' | 'attempts' | 'users'>('xp');
  const [hoveredHourIdx, setHoveredHourIdx] = useState<number | null>(null);

  const [growthDays, setGrowthDays] = useState<14 | 30>(14);
  const [growthMetric, setGrowthMetric] = useState<'users' | 'attempts' | 'xp'>('attempts');
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);

  const loadMetrics = useCallback(async (isManual = false) => {
    if (!isAdmin) return;
    if (isManual) setRefreshing(true);
    else setLoading(true);

    try {
      const thirtyMinAgoIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();

      const [r2Lb, r2Quizzes, profRes, draftRes, donRes, repRes] = await Promise.all([
        fetchLeaderboardAttemptsFromR2(),
        fetchFromR2Cdn<Quiz[]>('catalog/quizzes.json'),
        supabase.from('profiles').select('id, created_at, last_seen_at').limit(5000),
        supabase
          .from('quiz_drafts')
          .select('user_id, updated_at')
          .gte('updated_at', thirtyMinAgoIso)
          .limit(500),
        supabase.from('donations').select('amount, status, created_at').limit(1000),
        supabase.from('question_reports').select('id, status').limit(1000),
      ]);

      const nextAttempts = r2Lb
        ? r2Lb.attempts
        : await fetchAllPublicAttemptsPaged<RewardAttemptRow>({
            select:
              'id, quiz_id, user_id, mode, score, correct_count, total_questions, duration_seconds, completed_at, quiz:quizzes!inner(id, course_id, visibility)',
          });

      const qMap = new Map<string, Quiz>();
      if (Array.isArray(r2Quizzes)) {
        for (const q of r2Quizzes) {
          qMap.set(q.id, q);
        }
      }

      setAttempts(nextAttempts);
      setQuizzesMap(qMap);
      setProfiles((profRes.data as AdminProfileRow[] | null) ?? []);
      setActiveDrafts((draftRes.data as AdminDraftRow[] | null) ?? []);
      setDonations((donRes.data as AdminDonationRow[] | null) ?? []);
      setReports((repRes.data as AdminReportRow[] | null) ?? []);
      setLastUpdatedAt(new Date().toLocaleTimeString('vi-VN'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!authLoading && isAdmin) {
      void loadMetrics(false);
    }
  }, [authLoading, isAdmin, loadMetrics]);

  const metrics = useMemo(() => {
    const nowMs = Date.now();
    const todayKey = getVnDateKey(nowMs);
    const vnNow = new Date(nowMs + VN_OFFSET_MS);
    const dow = vnNow.getUTCDay();
    const diffToMonday = dow === 0 ? 6 : dow - 1;
    const weekStartMs =
      Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), vnNow.getUTCDate() - diffToMonday) -
      VN_OFFSET_MS;
    const sevenDaysAgoMs = nowMs - 7 * ONE_DAY_MS;

    // Online & New Users
    let online5m = 0;
    let online15m = 0;
    let online1h = 0;
    let online24h = 0;
    let newToday = 0;
    let new7d = 0;

    for (const p of profiles) {
      if (p.last_seen_at) {
        const seenMs = new Date(p.last_seen_at).getTime();
        if (Number.isFinite(seenMs)) {
          const diff = nowMs - seenMs;
          if (diff <= 5 * 60 * 1000) online5m += 1;
          if (diff <= 15 * 60 * 1000) online15m += 1;
          if (diff <= 60 * 60 * 1000) online1h += 1;
          if (diff <= ONE_DAY_MS) online24h += 1;
        }
      }
      if (p.created_at) {
        const createdMs = new Date(p.created_at).getTime();
        if (Number.isFinite(createdMs)) {
          if (getVnDateKey(createdMs) === todayKey) newToday += 1;
          if (createdMs >= sevenDaysAgoMs) new7d += 1;
        }
      }
    }

    const activeInExamCount = new Set(activeDrafts.map((d) => d.user_id).filter(Boolean)).size;

    // Attempts aggregates
    let todayAttempts = 0;
    let todayXp = 0;
    let weekAttempts = 0;
    let weekXp = 0;
    let totalXpAll = 0;
    let examCount = 0;
    let studyCount = 0;
    let scoreSum = 0;

    const currentHourStartVnMs =
      Math.floor((nowMs + VN_OFFSET_MS) / ONE_HOUR_MS) * ONE_HOUR_MS;
    const rolling24hStartMs = currentHourStartVnMs - 23 * ONE_HOUR_MS - VN_OFFSET_MS;

    const rolling24hExportBuckets = Array.from({ length: 24 }, (_, idx) => {
      const slotUtcMs = rolling24hStartMs + idx * ONE_HOUR_MS;
      const h = getVnHour(slotUtcMs);
      const nextH = (h + 1) % 24;
      const dateLbl = getVnShortLabel(slotUtcMs);
      return {
        slotLabel: `${h}h–${nextH}h (${dateLbl})`,
        attempts: 0,
        users: new Set<string>(),
        xp: 0,
        scoreSum: 0,
      };
    });

    const hourlyBuckets = Array.from({ length: 24 }, (_, idx) => {
      if (hourlyScope === '24h') {
        const slotUtcMs = rolling24hStartMs + idx * ONE_HOUR_MS;
        const h = getVnHour(slotUtcMs);
        return {
          idx,
          hour: h,
          nextHour: (h + 1) % 24,
          dateLabel: getVnShortLabel(slotUtcMs),
          xp: 0,
          attempts: 0,
          users: new Set<string>(),
        };
      }
      return {
        idx,
        hour: idx,
        nextHour: (idx + 1) % 24,
        dateLabel: '',
        xp: 0,
        attempts: 0,
        users: new Set<string>(),
      };
    });

    const courseWeeklyMap = new Map<
      string,
      { courseId: string; code: string; name: string; attempts: number; xp: number; users: Set<string> }
    >();
    const quizWeeklyMap = new Map<
      string,
      { quizId: string; title: string; courseName: string; attempts: number; xp: number; users: Set<string> }
    >();

    // Full-period course & quiz maps for Excel Sheets 4 & 5
    const courseQuizCountMap = new Map<string, number>();
    let totalQuestionsCount = 0;
    for (const q of quizzesMap.values()) {
      totalQuestionsCount += Number(q.question_count) || 0;
      const cId = q.course_id || 'other';
      courseQuizCountMap.set(cId, (courseQuizCountMap.get(cId) ?? 0) + 1);
    }

    const courseAllMap = new Map<
      string,
      { courseId: string; code: string; name: string; attempts: number; xp: number; scoreSum: number }
    >();
    const quizAllMap = new Map<
      string,
      {
        quizId: string;
        shareCode: string;
        title: string;
        courseName: string;
        authorName: string;
        attempts: number;
        xp: number;
        scoreSum: number;
        ratingAvg: number;
      }
    >();

    // Daily buckets for last 30 days
    const dailyMap = new Map<
      string,
      {
        dateKey: string;
        label: string;
        newUsers: number;
        attempts: number;
        users: Set<string>;
        xp: number;
        donationsVnd: number;
      }
    >();
    for (let i = 29; i >= 0; i--) {
      const ts = nowMs - i * ONE_DAY_MS;
      const key = getVnDateKey(ts);
      dailyMap.set(key, {
        dateKey: key,
        label: getVnShortLabel(ts),
        newUsers: 0,
        attempts: 0,
        users: new Set<string>(),
        xp: 0,
        donationsVnd: 0,
      });
    }
    for (const p of profiles) {
      if (!p.created_at) continue;
      const key = getVnDateKey(new Date(p.created_at).getTime());
      const bucket = dailyMap.get(key);
      if (bucket) bucket.newUsers += 1;
    }
    for (const d of donations) {
      if (d.status !== 'paid' || !d.created_at) continue;
      const dMs = new Date(d.created_at).getTime();
      if (!Number.isFinite(dMs)) continue;
      const bucket = dailyMap.get(getVnDateKey(dMs));
      if (bucket) bucket.donationsVnd += Number(d.amount) || 0;
    }

    for (const a of attempts) {
      const xp = computeAttemptXp(a);
      const aScore = Number(a.score) || 0;
      scoreSum += aScore;
      totalXpAll += xp;
      if (a.mode === 'study') studyCount += 1;
      else examCount += 1;

      const qMeta = quizzesMap.get(a.quiz_id);
      const courseId = qMeta?.course_id || a.quiz?.course_id || 'other';
      const courseCode = qMeta?.course?.code || 'KHÁC';
      const courseName = qMeta?.course?.name || 'Học phần khác';

      const cAll = courseAllMap.get(courseId) ?? {
        courseId,
        code: courseCode,
        name: courseName,
        attempts: 0,
        xp: 0,
        scoreSum: 0,
      };
      cAll.attempts += 1;
      cAll.xp += xp;
      cAll.scoreSum += aScore;
      courseAllMap.set(courseId, cAll);

      const qAll = quizAllMap.get(a.quiz_id) ?? {
        quizId: a.quiz_id,
        shareCode: qMeta?.share_code || '—',
        title: qMeta?.title || 'Bộ đề ôn tập',
        courseName,
        authorName: qMeta?.author?.full_name || 'Thành viên HNUE',
        attempts: 0,
        xp: 0,
        scoreSum: 0,
        ratingAvg: Number(qMeta?.rating_avg) || 0,
      };
      qAll.attempts += 1;
      qAll.xp += xp;
      qAll.scoreSum += aScore;
      quizAllMap.set(a.quiz_id, qAll);

      if (!a.completed_at) continue;
      const ts = new Date(a.completed_at).getTime();
      if (!Number.isFinite(ts)) continue;
      const dateKey = getVnDateKey(ts);

      if (dateKey === todayKey) {
        todayAttempts += 1;
        todayXp += xp;
      }

      if (ts >= weekStartMs) {
        weekAttempts += 1;
        weekXp += xp;
      }

      const dayBucket = dailyMap.get(dateKey);
      if (dayBucket) {
        dayBucket.attempts += 1;
        dayBucket.xp += xp;
        if (a.user_id) dayBucket.users.add(a.user_id);
      }

      if (ts >= rolling24hStartMs && ts <= nowMs) {
        const slotIdx = Math.min(23, Math.max(0, Math.floor((ts - rolling24hStartMs) / ONE_HOUR_MS)));
        rolling24hExportBuckets[slotIdx].attempts += 1;
        rolling24hExportBuckets[slotIdx].xp += xp;
        rolling24hExportBuckets[slotIdx].scoreSum += aScore;
        if (a.user_id) rolling24hExportBuckets[slotIdx].users.add(a.user_id);
      }

      if (hourlyScope === '24h') {
        if (ts >= rolling24hStartMs && ts <= nowMs) {
          const slotIdx = Math.min(23, Math.max(0, Math.floor((ts - rolling24hStartMs) / ONE_HOUR_MS)));
          hourlyBuckets[slotIdx].xp += xp;
          hourlyBuckets[slotIdx].attempts += 1;
          if (a.user_id) hourlyBuckets[slotIdx].users.add(a.user_id);
        }
      } else if (hourlyScope === 'all' || (hourlyScope === 'week' && ts >= weekStartMs)) {
        const h = getVnHour(ts);
        hourlyBuckets[h].xp += xp;
        hourlyBuckets[h].attempts += 1;
        if (a.user_id) hourlyBuckets[h].users.add(a.user_id);
      }

      if (ts >= weekStartMs) {
        const cEntry = courseWeeklyMap.get(courseId) ?? {
          courseId,
          code: courseCode,
          name: courseName,
          attempts: 0,
          xp: 0,
          users: new Set<string>(),
        };
        cEntry.attempts += 1;
        cEntry.xp += xp;
        if (a.user_id) cEntry.users.add(a.user_id);
        courseWeeklyMap.set(courseId, cEntry);

        const qEntry = quizWeeklyMap.get(a.quiz_id) ?? {
          quizId: a.quiz_id,
          title: qMeta?.title || 'Bộ đề ôn tập',
          courseName,
          attempts: 0,
          xp: 0,
          users: new Set<string>(),
        };
        qEntry.attempts += 1;
        qEntry.xp += xp;
        if (a.user_id) qEntry.users.add(a.user_id);
        quizWeeklyMap.set(a.quiz_id, qEntry);
      }
    }

    const hourly = hourlyBuckets.map((b) => ({
      idx: b.idx,
      hour: b.hour,
      nextHour: b.nextHour,
      dateLabel: b.dateLabel,
      xp: b.xp,
      attempts: b.attempts,
      users: b.users.size,
    }));

    let goldenHour = hourly[0];
    for (const h of hourly) {
      if (h[hourlyMetric] > goldenHour[hourlyMetric]) goldenHour = h;
    }

    const dailyAll = Array.from(dailyMap.values());
    const dailySeries = dailyAll.slice(dailyAll.length - growthDays);
    const growthTotals = dailySeries.reduce(
      (acc, d) => {
        acc.newUsers += d.newUsers;
        acc.attempts += d.attempts;
        acc.xp += d.xp;
        return acc;
      },
      { newUsers: 0, attempts: 0, xp: 0 },
    );

    const topCoursesWeek = Array.from(courseWeeklyMap.values())
      .sort((a, b) => b.attempts - a.attempts || b.xp - a.xp)
      .slice(0, 6);

    const topQuizzesWeek = Array.from(quizWeeklyMap.values())
      .sort((a, b) => b.attempts - a.attempts || b.xp - a.xp)
      .slice(0, 6);

    let paidDonationsVnd = 0;
    let pendingDonationsCount = 0;
    for (const d of donations) {
      if (d.status === 'paid') paidDonationsVnd += Number(d.amount) || 0;
      else if (d.status === 'pending') pendingDonationsCount += 1;
    }

    const openReportsCount = reports.filter((r) => r.status === 'open').length;
    const totalAttemptsCount = attempts.length;
    const avgScoreAll = totalAttemptsCount > 0 ? scoreSum / totalAttemptsCount : 0;

    const exportPayload: AdminExcelExportPayload = {
      kpi: {
        exportedAtVn: new Date(nowMs).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
        dateKeyVn: todayKey,
        online5m,
        online15m,
        online1h,
        online24h,
        activeInExamCount,
        totalUsers: profiles.length,
        newToday,
        new7d,
        totalQuizzes: quizzesMap.size,
        totalQuestions: totalQuestionsCount,
        todayAttempts,
        todayXp,
        weekAttempts,
        weekXp,
        totalAttempts: totalAttemptsCount,
        totalXp: totalXpAll,
        avgScoreAll,
        paidDonationsVnd,
        pendingDonationsCount,
        openReportsCount,
        totalReportsCount: reports.length,
      },
      rolling24h: rolling24hExportBuckets.map((b) => ({
        slotLabel: b.slotLabel,
        attempts: b.attempts,
        users: b.users.size,
        xp: b.xp,
        avgScore: b.attempts > 0 ? b.scoreSum / b.attempts : 0,
      })),
      daily30: dailyAll.map((d) => ({
        label: d.label,
        newUsers: d.newUsers,
        attempts: d.attempts,
        users: d.users.size,
        xp: d.xp,
        donationsVnd: d.donationsVnd,
      })),
      topCourses: Array.from(courseAllMap.values())
        .sort((a, b) => b.attempts - a.attempts || b.xp - a.xp)
        .map((c) => ({
          code: c.code,
          name: c.name,
          quizCount: courseQuizCountMap.get(c.courseId) ?? 0,
          attempts: c.attempts,
          xp: c.xp,
          avgScore: c.attempts > 0 ? c.scoreSum / c.attempts : 0,
        })),
      topQuizzes: Array.from(quizAllMap.values())
        .sort((a, b) => b.attempts - a.attempts || b.xp - a.xp)
        .map((q) => ({
          shareCode: q.shareCode,
          title: q.title,
          courseName: q.courseName,
          authorName: q.authorName,
          attempts: q.attempts,
          xp: q.xp,
          avgScore: q.attempts > 0 ? q.scoreSum / q.attempts : 0,
          ratingAvg: q.ratingAvg,
        })),
    };

    return {
      totalUsers: profiles.length,
      online5m,
      online15m,
      online1h,
      online24h,
      newToday,
      new7d,
      activeInExamCount,
      todayAttempts,
      todayXp,
      hourly,
      goldenHour,
      dailySeries,
      growthTotals,
      topCoursesWeek,
      topQuizzesWeek,
      examCount,
      studyCount,
      totalAttemptsCount,
      avgScoreAll,
      paidDonationsVnd,
      pendingDonationsCount,
      openReportsCount,
      totalReportsCount: reports.length,
      exportPayload,
    };
  }, [
    activeDrafts,
    attempts,
    donations,
    growthDays,
    hourlyMetric,
    hourlyScope,
    profiles,
    quizzesMap,
    reports,
  ]);

  if (authLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
      </div>
    );
  }

  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }

  const maxHourlyVal = Math.max(1, ...metrics.hourly.map((h) => h[hourlyMetric]));
  const maxGrowthVal = Math.max(
    1,
    ...metrics.dailySeries.map((d) =>
      growthMetric === 'users' ? d.newUsers : growthMetric === 'attempts' ? d.attempts : d.xp,
    ),
  );
  const examPct =
    metrics.totalAttemptsCount > 0
      ? Math.round((metrics.examCount / metrics.totalAttemptsCount) * 100)
      : 0;
  const studyPct = metrics.totalAttemptsCount > 0 ? 100 - examPct : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to="/dashboard"
            className="mb-1.5 inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Quay lại Hồ sơ cá nhân
          </Link>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold text-slate-900 dark:text-white">
            <ShieldCheck className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
            Cổng Metrics Admin
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Dữ liệu học tập đọc từ R2 CDN (0 Egress) kết hợp realtime nhẹ từ Supabase
            {lastUpdatedAt ? ` • Cập nhật lúc ${lastUpdatedAt}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading || exportingExcel}
            onClick={async () => {
              if (exportingExcel || loading) return;
              setExportingExcel(true);
              try {
                await exportAdminMetricsToExcel(metrics.exportPayload);
              } finally {
                setExportingExcel(false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
          >
            {exportingExcel ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            {exportingExcel ? 'Đang xuất Excel...' : 'Xuất Excel (.xlsx)'}
          </button>

          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => void loadMetrics(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Làm mới số liệu
          </button>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
      ) : (
        <>
          {/* KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-emerald-200/80 bg-white p-4 shadow-2xs dark:border-emerald-900/60 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs font-bold text-emerald-700 dark:text-emerald-400">
                <span>Đang Online (5p / 15p)</span>
                <Activity className="h-4 w-4" />
              </div>
              <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
                {metrics.online5m} <span className="text-sm font-bold text-slate-400">/ {metrics.online15m}</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                1 giờ qua: <strong>{metrics.online1h}</strong> • 24 giờ qua: <strong>{metrics.online24h}</strong>
              </p>
            </div>

            <div className="rounded-2xl border border-indigo-200/80 bg-white p-4 shadow-2xs dark:border-indigo-900/60 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs font-bold text-indigo-700 dark:text-indigo-400">
                <span>Đang trong phòng thi</span>
                <Clock className="h-4 w-4" />
              </div>
              <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
                {metrics.activeInExamCount}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Có nháp đang lưu trong 30 phút gần nhất
              </p>
            </div>

            <div className="rounded-2xl border border-amber-200/80 bg-white p-4 shadow-2xs dark:border-amber-900/60 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs font-bold text-amber-700 dark:text-amber-400">
                <span>Lượt làm &amp; XP hôm nay</span>
                <Zap className="h-4 w-4" />
              </div>
              <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
                {metrics.todayAttempts}{' '}
                <span className="text-sm font-bold text-amber-600 dark:text-amber-400">
                  • {metrics.todayXp.toLocaleString('vi-VN')} XP
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Tổng tích lũy: {metrics.totalAttemptsCount.toLocaleString('vi-VN')} lượt công khai
              </p>
            </div>

            <div className="rounded-2xl border border-sky-200/80 bg-white p-4 shadow-2xs dark:border-sky-900/60 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs font-bold text-sky-700 dark:text-sky-400">
                <span>Thành viên mới</span>
                <Users className="h-4 w-4" />
              </div>
              <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
                +{metrics.newToday}{' '}
                <span className="text-sm font-bold text-slate-400">/ +{metrics.new7d} (7 ngày)</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Tổng cộng: <strong>{metrics.totalUsers.toLocaleString('vi-VN')}</strong> tài khoản
              </p>
            </div>
          </div>

          {/* Chart 1: Hourly Learning Rhythm (Rolling 24h Histogram) */}
          <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                  <BarChart3 className="h-5 w-5 text-indigo-500" />
                  {hourlyScope === '24h'
                    ? 'Nhịp học tập 24 giờ gần nhất'
                    : 'Nhịp học tập theo khung giờ (0h–23h)'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Khung giờ vàng:{' '}
                  <strong className="text-amber-600 dark:text-amber-400">
                    {metrics.goldenHour.hour}h–{metrics.goldenHour.nextHour}h
                    {metrics.goldenHour.dateLabel ? ` (${metrics.goldenHour.dateLabel})` : ''}
                  </strong>{' '}
                  ({metrics.goldenHour.attempts} lượt • {metrics.goldenHour.users} người •{' '}
                  {metrics.goldenHour.xp.toLocaleString('vi-VN')} XP)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold dark:border-slate-700 dark:bg-slate-950">
                  {(
                    [
                      { id: '24h', label: '24h gần nhất' },
                      { id: 'week', label: 'Tuần này' },
                      { id: 'all', label: 'Toàn thời gian' },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setHourlyScope(s.id);
                        setHoveredHourIdx(null);
                      }}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        hourlyScope === s.id
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold dark:border-slate-700 dark:bg-slate-950">
                  {(
                    [
                      { id: 'xp', label: 'Tổng XP' },
                      { id: 'attempts', label: 'Lượt nộp' },
                      { id: 'users', label: 'Số người' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setHourlyMetric(m.id)}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        hourlyMetric === m.id
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Fixed-height info strip — zero layout shift on hover */}
            {(() => {
              const activeSlot =
                hoveredHourIdx !== null && metrics.hourly[hoveredHourIdx]
                  ? metrics.hourly[hoveredHourIdx]
                  : metrics.goldenHour;
              const isHovering = hoveredHourIdx !== null && Boolean(metrics.hourly[hoveredHourIdx]);
              return (
                <div className="mb-3 flex min-h-[34px] items-center">
                  <div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200">
                    <strong>
                      {isHovering ? 'Khung' : 'Giờ cao điểm'}{' '}
                      {activeSlot.hour}h–{activeSlot.nextHour}h
                      {activeSlot.dateLabel ? ` (${activeSlot.dateLabel})` : ''}:
                    </strong>
                    <span>{activeSlot.attempts} lượt nộp</span>
                    <span>• {activeSlot.users} người học</span>
                    <span>• {activeSlot.xp.toLocaleString('vi-VN')} XP</span>
                  </div>
                </div>
              );
            })()}

            <div className="w-full overflow-x-auto">
              <div className="min-w-[540px]">
                <div className="flex items-stretch gap-2">
                  {/* Y-axis ticks */}
                  <div className="flex h-40 w-10 shrink-0 flex-col justify-between pb-0.5 text-right text-[10px] font-semibold text-slate-400 tabular-nums">
                    <span>{formatCompactAxis(maxHourlyVal)}</span>
                    <span>{formatCompactAxis((maxHourlyVal * 2) / 3)}</span>
                    <span>{formatCompactAxis(maxHourlyVal / 3)}</span>
                    <span>0</span>
                  </div>

                  {/* Histogram plot area */}
                  <div className="relative flex h-40 flex-1 items-end border-b border-l border-slate-300 dark:border-slate-700">
                    {/* Horizontal gridlines */}
                    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
                      <div className="border-t border-dashed border-slate-200/80 dark:border-slate-800" />
                      <div className="border-t border-dashed border-slate-200/80 dark:border-slate-800" />
                      <div className="border-t border-dashed border-slate-200/80 dark:border-slate-800" />
                      <div />
                    </div>

                    {metrics.hourly.map((b) => {
                      const val = b[hourlyMetric];
                      const pct = val === 0 ? 0 : Math.max(3, Math.round((val / maxHourlyVal) * 100));
                      const isGolden = b.idx === metrics.goldenHour.idx && val > 0;
                      const isHovered = hoveredHourIdx === b.idx;
                      return (
                        <div
                          key={b.idx}
                          onMouseEnter={() => setHoveredHourIdx(b.idx)}
                          onMouseLeave={() => setHoveredHourIdx(null)}
                          className="relative z-10 flex h-full flex-1 cursor-pointer items-end"
                        >
                          <div
                            style={{ height: `${val === 0 ? 2 : pct}%` }}
                            className={`w-full border-r border-white/70 transition-all last:border-r-0 dark:border-slate-900/70 ${
                              val === 0
                                ? 'bg-slate-200/70 dark:bg-slate-800/80'
                                : isGolden
                                  ? 'bg-gradient-to-t from-amber-500 to-rose-500'
                                  : isHovered
                                    ? 'bg-indigo-600 dark:bg-indigo-400'
                                    : 'bg-indigo-500/85 hover:bg-indigo-600 dark:bg-indigo-500/75'
                            }`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Aligned X-axis row (all 24 slots equal height) */}
                <div className="flex items-start gap-2">
                  <div className="w-10 shrink-0" />
                  <div className="flex flex-1">
                    {metrics.hourly.map((b) => {
                      const showLabel = b.idx % 2 === 0 || b.idx === 23;
                      return (
                        <div
                          key={b.idx}
                          onMouseEnter={() => setHoveredHourIdx(b.idx)}
                          onMouseLeave={() => setHoveredHourIdx(null)}
                          className="flex h-6 flex-1 flex-col items-center"
                        >
                          <span className="h-1 w-px bg-slate-300 dark:bg-slate-700" />
                          <span
                            className={`mt-0.5 text-[10px] leading-none font-semibold tabular-nums ${
                              hoveredHourIdx === b.idx
                                ? 'font-extrabold text-indigo-600 dark:text-indigo-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {showLabel ? `${b.hour}h` : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Chart 2: 14 / 30 Days Growth (Area Line Chart) */}
          <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                  <TrendingUp className="h-5 w-5 text-emerald-500" />
                  Tăng trưởng {growthDays} ngày gần nhất
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Di chuột hoặc chạm vào từng điểm để xem chi tiết user mới, lượt thi và XP từng ngày
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold dark:border-slate-700 dark:bg-slate-950">
                  {([14, 30] as const).map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => {
                        setGrowthDays(days);
                        setHoveredDayIdx(null);
                      }}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        growthDays === days
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {days} ngày
                    </button>
                  ))}
                </div>

                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold dark:border-slate-700 dark:bg-slate-950">
                  {(
                    [
                      { id: 'attempts', label: 'Lượt thi/ngày' },
                      { id: 'users', label: 'User mới/ngày' },
                      { id: 'xp', label: 'XP/ngày' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setGrowthMetric(m.id)}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        growthMetric === m.id
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Fixed-height info strip — zero layout shift */}
            <div className="mb-3 flex min-h-[34px] items-center">
              {hoveredDayIdx !== null && metrics.dailySeries[hoveredDayIdx] ? (
                <div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
                  <strong>Ngày {metrics.dailySeries[hoveredDayIdx].label}:</strong>
                  <span>+{metrics.dailySeries[hoveredDayIdx].newUsers} user mới</span>
                  <span>• {metrics.dailySeries[hoveredDayIdx].attempts} lượt thi</span>
                  <span>• {metrics.dailySeries[hoveredDayIdx].xp.toLocaleString('vi-VN')} XP</span>
                </div>
              ) : (
                <div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
                  <strong>Tổng {growthDays} ngày qua:</strong>
                  <span>+{metrics.growthTotals.newUsers.toLocaleString('vi-VN')} user mới</span>
                  <span>• {metrics.growthTotals.attempts.toLocaleString('vi-VN')} lượt thi</span>
                  <span>• {metrics.growthTotals.xp.toLocaleString('vi-VN')} XP</span>
                </div>
              )}
            </div>

            {(() => {
              const svgW = 760;
              const svgH = 210;
              const padL = 44;
              const padR = 16;
              const padT = 14;
              const padB = 28;
              const plotW = svgW - padL - padR;
              const plotH = svgH - padT - padB;
              const count = metrics.dailySeries.length;
              const step = growthDays === 30 ? 5 : 2;

              const points = metrics.dailySeries.map((d, idx) => {
                const val =
                  growthMetric === 'users'
                    ? d.newUsers
                    : growthMetric === 'attempts'
                      ? d.attempts
                      : d.xp;
                const x = count > 1 ? padL + (idx / (count - 1)) * plotW : padL + plotW / 2;
                const y = padT + plotH - (val / maxGrowthVal) * plotH;
                return { x, y, val, d, idx };
              });

              const linePath =
                points.length > 0
                  ? points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
                  : '';
              const areaPath =
                points.length > 0
                  ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
                  : '';

              const yTicks = [0, 1 / 3, 2 / 3, 1].map((ratio) => ({
                y: padT + plotH - ratio * plotH,
                label: formatCompactAxis(ratio * maxGrowthVal),
              }));

              const activePoint =
                hoveredDayIdx !== null && points[hoveredDayIdx] ? points[hoveredDayIdx] : null;

              return (
                <div className="w-full overflow-x-auto">
                  <svg
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    className="h-auto w-full min-w-[520px] select-none"
                    onMouseLeave={() => setHoveredDayIdx(null)}
                  >
                    <defs>
                      <linearGradient id="adminGrowthAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10b981" stopOpacity="0.34" />
                        <stop offset="100%" stopColor="#10b981" stopOpacity="0.02" />
                      </linearGradient>
                    </defs>

                    {/* Horizontal dashed gridlines & Y labels */}
                    {yTicks.map((t, i) => (
                      <g key={i}>
                        <line
                          x1={padL}
                          y1={t.y}
                          x2={svgW - padR}
                          y2={t.y}
                          stroke="currentColor"
                          strokeDasharray={i === 0 ? undefined : '3 3'}
                          className={
                            i === 0
                              ? 'text-slate-300 dark:text-slate-700'
                              : 'text-slate-200 dark:text-slate-800'
                          }
                          strokeWidth="1"
                        />
                        <text
                          x={padL - 8}
                          y={t.y + 3.5}
                          textAnchor="end"
                          className="fill-slate-400 text-[10px] font-semibold"
                        >
                          {t.label}
                        </text>
                      </g>
                    ))}

                    {/* Vertical hover guide line */}
                    {activePoint && (
                      <line
                        x1={activePoint.x}
                        y1={padT}
                        x2={activePoint.x}
                        y2={padT + plotH}
                        stroke="#10b981"
                        strokeDasharray="3 3"
                        strokeWidth="1.5"
                        opacity="0.7"
                      />
                    )}

                    {/* Area fill & Line */}
                    {areaPath && <path d={areaPath} fill="url(#adminGrowthAreaGrad)" />}
                    {linePath && (
                      <path
                        d={linePath}
                        fill="none"
                        stroke="#10b981"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Data points & X-axis labels */}
                    {points.map((p) => {
                      const isActive = hoveredDayIdx === p.idx;
                      const showXLabel = p.idx % step === 0 || p.idx === count - 1;
                      return (
                        <g key={p.d.dateKey}>
                          <circle
                            cx={p.x}
                            cy={p.y}
                            r={isActive ? 5.5 : 3.2}
                            className={
                              isActive
                                ? 'fill-emerald-600 stroke-white dark:stroke-slate-900'
                                : 'fill-emerald-500 stroke-white dark:stroke-slate-900'
                            }
                            strokeWidth={isActive ? 2.5 : 1.5}
                          />
                          {showXLabel && (
                            <text
                              x={p.x}
                              y={svgH - 7}
                              textAnchor="middle"
                              className={
                                isActive
                                  ? 'fill-emerald-600 text-[10px] font-extrabold dark:fill-emerald-400'
                                  : 'fill-slate-400 text-[10px] font-semibold'
                              }
                            >
                              {p.d.label}
                            </text>
                          )}
                          {/* Wide transparent hit target for easy hover/tap */}
                          <rect
                            x={p.x - plotW / Math.max(1, count) / 2}
                            y={padT}
                            width={plotW / Math.max(1, count)}
                            height={plotH + padB}
                            fill="transparent"
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredDayIdx(p.idx)}
                            onClick={() => setHoveredDayIdx(p.idx)}
                          />
                        </g>
                      );
                    })}
                  </svg>
                </div>
              );
            })()}
          </section>

          {/* Chart 3: Top Courses & Top Quizzes this week */}
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                <BookOpen className="h-4 w-4 text-indigo-500" />
                Top Học phần Hot nhất tuần
              </h2>
              {metrics.topCoursesWeek.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">Chưa có lượt làm trong tuần này.</p>
              ) : (
                <div className="space-y-2">
                  {metrics.topCoursesWeek.map((c, idx) => (
                    <Link
                      key={c.courseId}
                      to={`/courses/${c.courseId}`}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 transition hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-indigo-700"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-xs font-black text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                            {c.code} — {c.name}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {c.users.size} sinh viên luyện • {c.xp.toLocaleString('vi-VN')} XP
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 text-xs font-black text-indigo-600 dark:text-indigo-400">
                        {c.attempts} lượt
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                <Flame className="h-4 w-4 text-orange-500" />
                Top Bộ đề Hot nhất tuần
              </h2>
              {metrics.topQuizzesWeek.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">Chưa có lượt làm trong tuần này.</p>
              ) : (
                <div className="space-y-2">
                  {metrics.topQuizzesWeek.map((q, idx) => (
                    <Link
                      key={q.quizId}
                      to={`/quiz/${q.quizId}`}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 transition hover:border-orange-300 hover:bg-orange-50/40 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-orange-700"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-orange-100 text-xs font-black text-orange-700 dark:bg-orange-950 dark:text-orange-300">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                            {q.title}
                          </p>
                          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {q.courseName} • {q.users.size} người • {q.xp.toLocaleString('vi-VN')} XP
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 text-xs font-black text-orange-600 dark:text-orange-400">
                        {q.attempts} lượt
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Study Mode Distribution & System Health */}
          <div className="grid gap-6 md:grid-cols-2">
            <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                <Sparkles className="h-4 w-4 text-emerald-500" />
                Phân bổ chế độ học &amp; Điểm trung bình
              </h2>
              <div className="space-y-3">
                <div>
                  <div className="mb-1.5 flex justify-between text-xs font-bold">
                    <span className="text-indigo-600 dark:text-indigo-400">
                      Thi thử: {metrics.examCount.toLocaleString('vi-VN')} ({examPct}%)
                    </span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      Ôn luyện: {metrics.studyCount.toLocaleString('vi-VN')} ({studyPct}%)
                    </span>
                  </div>
                  <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div style={{ width: `${examPct}%` }} className="bg-indigo-600" />
                    <div style={{ width: `${studyPct}%` }} className="bg-emerald-500" />
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-2xl bg-slate-50 px-4 py-3 text-xs dark:bg-slate-950">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    Điểm trung bình toàn server:
                  </span>
                  <strong className="text-base font-black text-indigo-600 dark:text-indigo-400">
                    {metrics.avgScoreAll.toFixed(2)} / 10
                  </strong>
                </div>
              </div>
            </section>

            <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                <AlertTriangle className="h-4 w-4 text-rose-500" />
                Sức khỏe hệ thống &amp; Tiếp sức
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <Link
                  to="/leaderboard?tab=donations"
                  className="rounded-2xl border border-amber-200/80 bg-amber-50/60 p-3.5 transition hover:bg-amber-100/70 dark:border-amber-800/50 dark:bg-amber-950/30"
                >
                  <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                    Tổng tiền ủng hộ (Đã duyệt)
                  </div>
                  <div className="mt-1 text-lg font-black text-slate-900 dark:text-white">
                    {formatVnd(metrics.paidDonationsVnd)}
                  </div>
                  <div className="text-[11px] text-amber-700 dark:text-amber-400">
                    {metrics.pendingDonationsCount} giao dịch đang chờ duyệt
                  </div>
                </Link>

                <div className="rounded-2xl border border-rose-200/80 bg-rose-50/60 p-3.5 dark:border-rose-800/50 dark:bg-rose-950/30">
                  <div className="text-[11px] font-bold text-rose-800 dark:text-rose-300">
                    Báo lỗi câu hỏi chưa xử lý
                  </div>
                  <div className="mt-1 text-lg font-black text-slate-900 dark:text-white">
                    {metrics.openReportsCount}{' '}
                    <span className="text-xs font-semibold text-slate-500">
                      / {metrics.totalReportsCount} tổng báo cáo
                    </span>
                  </div>
                  <div className="text-[11px] text-rose-700 dark:text-rose-400">
                    Xem chi tiết trong Bộ đề tôi tạo
                  </div>
                </div>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
};
