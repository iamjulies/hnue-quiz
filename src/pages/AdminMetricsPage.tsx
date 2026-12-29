import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Flame,
  Globe,
  Info,
  Layers,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { isAdminEmail } from '../lib/admin';
import {
  cfAdmin,
  cfReports,
  cfSemantic,
  isCfPrimaryActive,
  type AdminMetricsSummaryResponse,
  type AdminRealtimePulseResponse,
} from '../lib/cfDataApi';
import {
  DEFAULT_MAINTENANCE_MESSAGE,
  SITE_STATUS_CHANGED_EVENT,
  fetchSiteStatus,
  updateSiteStatus,
  type SiteStatusPayload,
} from '../lib/siteStatus';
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
import type { Course, Quiz } from '../types/database';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;

function niceMax(rawMax: number): number {
  if (rawMax <= 3) return 3;
  const exp = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const frac = rawMax / exp;
  let niceFrac: number;
  if (frac <= 1.2) niceFrac = 1.2;
  else if (frac <= 1.5) niceFrac = 1.5;
  else if (frac <= 2.4) niceFrac = 2.4;
  else if (frac <= 3) niceFrac = 3;
  else if (frac <= 4.5) niceFrac = 4.5;
  else if (frac <= 6) niceFrac = 6;
  else if (frac <= 9) niceFrac = 9;
  else niceFrac = 12;
  return Math.max(3, Math.ceil(niceFrac * exp));
}

function formatDurationLabel(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  return remS > 0 ? `${m}p ${remS}s` : `${m}p`;
}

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
  reason?: string | null;
  created_at?: string | null;
  question?: {
    id: string;
    content: string;
    order_index: number;
    quiz_id: string;
    quiz?: {
      id: string;
      title: string;
      share_code?: string | null;
    } | null;
  } | null;
  reporter?: {
    id: string;
    full_name?: string | null;
  } | null;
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
  const [realtimePulse, setRealtimePulse] = useState<AdminRealtimePulseResponse | null>(null);
  const [pulseUpdatedAt, setPulseUpdatedAt] = useState<string>('');

  const [attempts, setAttempts] = useState<RewardAttemptRow[]>([]);
  const [quizzesMap, setQuizzesMap] = useState<Map<string, Quiz>>(() => new Map());
  const [totalCoursesCount, setTotalCoursesCount] = useState<number>(0);
  const [profiles, setProfiles] = useState<AdminProfileRow[]>([]);
  const [activeDrafts, setActiveDrafts] = useState<AdminDraftRow[]>([]);
  const [rpcActiveDraftsCount, setRpcActiveDraftsCount] = useState<number | null>(null);
  const [donations, setDonations] = useState<AdminDonationRow[]>([]);
  const [siteStatus, setSiteStatus] = useState<SiteStatusPayload | null>(null);
  const [maintModalOpen, setMaintModalOpen] = useState(false);
  const [maintDraftMsg, setMaintDraftMsg] = useState(DEFAULT_MAINTENANCE_MESSAGE);
  const [maintEstMinutes, setMaintEstMinutes] = useState('10');
  const [maintSaving, setMaintSaving] = useState(false);
  const [maintError, setMaintError] = useState('');

  const VECTORIZE_CHECKPOINT_KEY = 'hnue:vectorize_sync_checkpoint';
  type VectorizeScope = 'quizzes' | 'notes' | 'questions';
  type VectorizeCheckpoint = {
    scope: VectorizeScope;
    offset: number;
    totalProcessed: number;
  };

  const readVectorCheckpoint = (): VectorizeCheckpoint | null => {
    try {
      const raw = localStorage.getItem(VECTORIZE_CHECKPOINT_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<VectorizeCheckpoint>;
      if (
        (parsed.scope === 'quizzes' || parsed.scope === 'notes' || parsed.scope === 'questions') &&
        typeof parsed.offset === 'number' &&
        Number.isFinite(parsed.offset) &&
        parsed.offset >= 0
      ) {
        return {
          scope: parsed.scope,
          offset: Math.floor(parsed.offset),
          totalProcessed: Math.max(0, Math.floor(Number(parsed.totalProcessed ?? 0) || 0)),
        };
      }
    } catch {
      // ignore storage errors
    }
    return null;
  };

  const stopVectorSyncRef = useRef(false);
  const [vectorCheckpoint, setVectorCheckpoint] = useState<VectorizeCheckpoint | null>(() =>
    readVectorCheckpoint(),
  );
  const [resumeQuestionOffsetInput, setResumeQuestionOffsetInput] = useState<string>(() => {
    const cp = readVectorCheckpoint();
    return cp?.scope === 'questions' ? String(cp.offset) : '3990';
  });
  const [vectorSyncState, setVectorSyncState] = useState<{
    open: boolean;
    running: boolean;
    scopeLabel: string;
    scopeDone: number;
    scopeTotal: number;
    totalProcessed: number;
    summary: string;
    error: string;
  }>({
    open: false,
    running: false,
    scopeLabel: '',
    scopeDone: 0,
    scopeTotal: 0,
    totalProcessed: 0,
    summary: '',
    error: '',
  });

  const saveVectorCheckpoint = (cp: VectorizeCheckpoint | null) => {
    setVectorCheckpoint(cp);
    if (cp?.scope === 'questions') {
      setResumeQuestionOffsetInput(String(cp.offset));
    }
    try {
      if (cp) {
        localStorage.setItem(VECTORIZE_CHECKPOINT_KEY, JSON.stringify(cp));
      } else {
        localStorage.removeItem(VECTORIZE_CHECKPOINT_KEY);
      }
    } catch {
      // ignore storage errors
    }
  };

  const handleRunVectorizeSync = async (
    mode: 'restart' | 'resume' | 'from_question_offset' = 'restart',
  ) => {
    if (vectorSyncState.running) return;
    stopVectorSyncRef.current = false;

    const steps: Array<{ scope: VectorizeScope; label: string; limit: number }> = [
      { scope: 'quizzes', label: '1/3 Bộ đề công khai', limit: 25 },
      { scope: 'notes', label: '2/3 Tóm tắt lý thuyết', limit: 25 },
      { scope: 'questions', label: '3/3 Câu hỏi trắc nghiệm', limit: 50 },
    ];

    const parsedManualOffset = Math.max(
      0,
      Math.floor(Number(resumeQuestionOffsetInput) || 0),
    );
    const activeCp =
      mode === 'resume'
        ? vectorCheckpoint ?? { scope: 'questions' as VectorizeScope, offset: parsedManualOffset, totalProcessed: 0 }
        : mode === 'from_question_offset'
          ? { scope: 'questions' as VectorizeScope, offset: parsedManualOffset, totalProcessed: vectorCheckpoint?.totalProcessed ?? 0 }
          : null;

    if (mode === 'restart') {
      saveVectorCheckpoint(null);
    }

    const startStepIdx = activeCp
      ? Math.max(0, steps.findIndex((s) => s.scope === activeCp.scope))
      : 0;
    let totalIndexed = activeCp?.totalProcessed ?? 0;
    let currentScope: VectorizeScope = steps[startStepIdx].scope;
    let currentOffset = activeCp ? activeCp.offset : 0;

    setVectorSyncState({
      open: true,
      running: true,
      scopeLabel: steps[startStepIdx].label,
      scopeDone: currentOffset,
      scopeTotal: 0,
      totalProcessed: totalIndexed,
      summary: activeCp
        ? `Đang tiếp tục ${steps[startStepIdx].label} từ offset ${currentOffset}...`
        : 'Đang khởi tạo đồng bộ Vectorize từ đầu...',
      error: '',
    });

    try {
      for (let sIdx = startStepIdx; sIdx < steps.length; sIdx++) {
        const step = steps[sIdx];
        if (stopVectorSyncRef.current) break;
        currentScope = step.scope;
        let offset = sIdx === startStepIdx && activeCp ? activeCp.offset : 0;
        let hasMore = true;

        while (hasMore && !stopVectorSyncRef.current) {
          currentOffset = offset;
          const res = await cfSemantic.adminVectorizeSync(step.scope, offset, step.limit);
          totalIndexed += Number(res.processed ?? 0);
          const scopeDone = res.nextOffset !== null ? res.nextOffset : res.total;
          hasMore = Boolean(res.hasMore && res.nextOffset !== null);
          const nextOffset = res.nextOffset ?? scopeDone;

          if (hasMore) {
            saveVectorCheckpoint({
              scope: step.scope,
              offset: nextOffset,
              totalProcessed: totalIndexed,
            });
          } else if (sIdx + 1 < steps.length) {
            saveVectorCheckpoint({
              scope: steps[sIdx + 1].scope,
              offset: 0,
              totalProcessed: totalIndexed,
            });
          }

          setVectorSyncState({
            open: true,
            running: true,
            scopeLabel: step.label,
            scopeDone,
            scopeTotal: res.total,
            totalProcessed: totalIndexed,
            summary: `${step.label}: đã xử lý ${scopeDone}/${res.total} • Tổng vector đã nạp: ${totalIndexed}`,
            error: '',
          });
          offset = res.nextOffset ?? 0;
        }
      }

      if (!stopVectorSyncRef.current) {
        saveVectorCheckpoint(null);
      }

      setVectorSyncState((prev) => ({
        ...prev,
        running: false,
        summary: stopVectorSyncRef.current
          ? `Đã tạm dừng an toàn tại ${currentScope} (offset ${currentOffset}). Đã nạp ${totalIndexed} vector.`
          : `Hoàn tất đồng bộ AI Search! Đã nạp ${totalIndexed} vector vào hnue-quiz-vec.`,
      }));
    } catch (err) {
      saveVectorCheckpoint({
        scope: currentScope,
        offset: currentOffset,
        totalProcessed: totalIndexed,
      });
      setVectorSyncState((prev) => ({
        ...prev,
        running: false,
        summary: `Đã lưu checkpoint tại ${currentScope} (offset ${currentOffset}). Bạn có thể bấm "Tiếp tục từ chỗ dừng".`,
        error: err instanceof Error ? err.message : 'Đồng bộ Vectorize thất bại.',
      }));
    }
  };

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    void fetchSiteStatus({ bypassCache: true }).then(({ ok, status }) => {
      if (!active || !ok) return;
      setSiteStatus(status);
      if (status.maintenanceMessage?.trim()) {
        setMaintDraftMsg(status.maintenanceMessage);
      }
      if (status.estimatedMinutes) {
        setMaintEstMinutes(String(status.estimatedMinutes));
      }
    });

    const onChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<SiteStatusPayload>).detail;
      if (detail) setSiteStatus(detail);
    };
    window.addEventListener(SITE_STATUS_CHANGED_EVENT, onChanged);
    return () => {
      active = false;
      window.removeEventListener(SITE_STATUS_CHANGED_EVENT, onChanged);
    };
  }, [isAdmin]);

  const handleOpenMaintModal = () => {
    setMaintError('');
    setMaintDraftMsg(siteStatus?.maintenanceMessage?.trim() || DEFAULT_MAINTENANCE_MESSAGE);
    setMaintEstMinutes(
      siteStatus?.estimatedMinutes ? String(siteStatus.estimatedMinutes) : '10',
    );
    setMaintModalOpen(true);
  };

  const handleSubmitMaintenanceToggle = async (targetMaintenance: boolean) => {
    if (maintSaving) return;
    setMaintSaving(true);
    setMaintError('');
    try {
      const parsedMinutes = Number(maintEstMinutes);
      const estimatedMinutes =
        targetMaintenance && Number.isFinite(parsedMinutes) && parsedMinutes > 0
          ? Math.round(parsedMinutes)
          : targetMaintenance
            ? null
            : siteStatus?.estimatedMinutes ?? null;

      const updated = await updateSiteStatus(
        targetMaintenance
          ? {
              maintenance: true,
              maintenanceMessage: maintDraftMsg.trim() || DEFAULT_MAINTENANCE_MESSAGE,
              estimatedMinutes,
            }
          : { maintenance: false },
      );
      setSiteStatus(updated);
      setMaintModalOpen(false);
    } catch (err) {
      setMaintError(
        err instanceof Error
          ? err.message
          : 'Không thể cập nhật trạng thái bảo trì. Kiểm tra lại Worker / quyền Admin.',
      );
    } finally {
      setMaintSaving(false);
    }
  };
  const [reports, setReports] = useState<AdminReportRow[]>([]);
  const [reportsRefreshing, setReportsRefreshing] = useState(false);
  const [showReportsModal, setShowReportsModal] = useState(false);

  const [hourlyScope, setHourlyScope] = useState<'24h' | 'week' | 'all'>('24h');
  const [hourlyMetric, setHourlyMetric] = useState<'xp' | 'attempts' | 'users'>('attempts');
  const [hoveredHourIdx, setHoveredHourIdx] = useState<number | null>(null);

  const [growthDays, setGrowthDays] = useState<7 | 14 | 30>(14);
  const [growthMetric, setGrowthMetric] = useState<'users' | 'attempts' | 'xp'>('attempts');
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);

  const [showAllCourses, setShowAllCourses] = useState(false);
  const [showAllQuizzes, setShowAllQuizzes] = useState(false);

  const [snapshotBusy, setSnapshotBusy] = useState(false);
  const [snapshotNotice, setSnapshotNotice] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);

  const handleCaptureWeeklySnapshot = async () => {
    if (snapshotBusy) return;
    setSnapshotBusy(true);
    setSnapshotNotice(null);
    try {
      const res = await cfAdmin.captureWeeklySnapshot({
        targetWeekOffset: -1,
        sendNotifications: false,
      });
      setSnapshotNotice({
        text: `Đã chốt snapshot ${res.week_key} (${res.week_label}): ${res.learners_count} học viên, ${res.creators_count} tác giả (${res.total_attempts.toLocaleString('vi-VN')} lượt thi).`,
      });
    } catch (err) {
      setSnapshotNotice({
        text: err instanceof Error ? err.message : 'Không thể chốt snapshot BXH tuần.',
        isError: true,
      });
    } finally {
      setSnapshotBusy(false);
    }
  };

  const loadMetrics = useCallback(async (isManual = false) => {
    if (!isAdmin) return;
    if (isManual) setRefreshing(true);
    else setLoading(true);

    try {
      const useCfPrimary = isCfPrimaryActive();
      const thirtyMinAgoIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();

      const loadD1Metrics = async (): Promise<AdminMetricsSummaryResponse | null> => {
        if (!useCfPrimary) return null;
        if (!isManual) {
          const r2Summary = await fetchFromR2Cdn<AdminMetricsSummaryResponse>(
            'catalog/admin-metrics-summary.json',
          ).catch(() => null);
          if (r2Summary && Array.isArray(r2Summary.profiles)) {
            return r2Summary;
          }
        }
        return await cfAdmin.getMetricsSummary({ fresh: isManual }).catch(() => null);
      };

      const [r2Lb, r2Quizzes, r2Courses, d1MetricsRes, pulseRes, profRes, rpcDraftRes, draftRes, donRes, repRes] =
        await Promise.all([
          fetchLeaderboardAttemptsFromR2(),
          fetchFromR2Cdn<Quiz[]>('catalog/quizzes.json'),
          fetchFromR2Cdn<Course[]>('catalog/courses.json'),
          loadD1Metrics(),
          useCfPrimary ? cfAdmin.getRealtimePulse().catch(() => null) : Promise.resolve(null),
          useCfPrimary
            ? Promise.resolve({ data: null, error: null })
            : supabase.from('profiles').select('id, created_at, last_seen_at').limit(5000),
          useCfPrimary
            ? Promise.resolve({ data: null, error: null })
            : supabase.rpc('count_active_quiz_drafts'),
          useCfPrimary
            ? Promise.resolve({ data: null, error: null })
            : supabase
                .from('quiz_drafts')
                .select('user_id, updated_at')
                .gte('updated_at', thirtyMinAgoIso)
                .limit(500),
          useCfPrimary
            ? Promise.resolve({ data: null, error: null })
            : supabase.from('donations').select('amount, status, created_at').limit(1000),
          useCfPrimary
            ? Promise.resolve({ data: null, error: null })
            : supabase
                .from('question_reports')
                .select(
                  'id, status, reason, created_at, question:questions(id, content, order_index, quiz_id, quiz:quizzes(id, title, share_code)), reporter:profiles(id, full_name)',
                )
                .order('created_at', { ascending: false })
                .limit(1000),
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

      let resolvedReports = useCfPrimary
        ? ((await cfReports.getAdminList().catch(() => [])) as AdminReportRow[])
        : ((repRes.data as AdminReportRow[] | null) ?? []);
      if (!useCfPrimary && repRes.error) {
        const fallbackRep = await supabase.from('question_reports').select('id, status').limit(1000);
        resolvedReports = (fallbackRep.data as AdminReportRow[] | null) ?? [];
      }

      setAttempts(nextAttempts);
      setQuizzesMap(qMap);
      setTotalCoursesCount(Array.isArray(r2Courses) ? r2Courses.length : 0);
      setProfiles(
        d1MetricsRes
          ? (d1MetricsRes.profiles as AdminProfileRow[])
          : ((profRes.data as AdminProfileRow[] | null) ?? []),
      );
      setRpcActiveDraftsCount(
        d1MetricsRes
          ? d1MetricsRes.activeDraftsCount
          : !rpcDraftRes.error && typeof rpcDraftRes.data === 'number'
            ? rpcDraftRes.data
            : null,
      );
      setActiveDrafts(
        d1MetricsRes
          ? d1MetricsRes.activeDrafts
          : ((draftRes.data as AdminDraftRow[] | null) ?? []),
      );
      setDonations(
        d1MetricsRes
          ? (d1MetricsRes.donations as AdminDonationRow[])
          : ((donRes.data as AdminDonationRow[] | null) ?? []),
      );
      setReports(resolvedReports);
      if (pulseRes) {
        setRealtimePulse(pulseRes);
        setPulseUpdatedAt(new Date().toLocaleTimeString('vi-VN'));
      }
      setLastUpdatedAt(new Date().toLocaleTimeString('vi-VN'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAdmin]);

  const refreshReportsOnly = useCallback(async () => {
    if (!isAdmin) return;
    setReportsRefreshing(true);
    try {
      const useCfPrimary = isCfPrimaryActive();
      if (useCfPrimary) {
        const list = (await cfReports.getAdminList().catch(() => null)) as AdminReportRow[] | null;
        if (Array.isArray(list)) {
          setReports(list);
        }
      } else {
        const repRes = await supabase
          .from('question_reports')
          .select(
            'id, status, reason, created_at, question:questions(id, content, order_index, quiz_id, quiz:quizzes(id, title, share_code)), reporter:profiles(id, full_name)',
          )
          .order('created_at', { ascending: false })
          .limit(1000);
        if (!repRes.error && Array.isArray(repRes.data)) {
          setReports(repRes.data as unknown as AdminReportRow[]);
        }
      }
    } finally {
      setReportsRefreshing(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!authLoading && isAdmin) {
      void loadMetrics(false);
    }
  }, [authLoading, isAdmin, loadMetrics]);

  useEffect(() => {
    if (authLoading || !isAdmin) return;
    const handleReportsUpdated = () => {
      void refreshReportsOnly();
    };
    window.addEventListener('hnue:reports-updated', handleReportsUpdated);
    return () => window.removeEventListener('hnue:reports-updated', handleReportsUpdated);
  }, [authLoading, isAdmin, refreshReportsOnly]);

  useEffect(() => {
    if (authLoading || !isAdmin || !isCfPrimaryActive()) return;
    let active = true;
    const pollPulse = async () => {
      if (!active || document.visibilityState !== 'visible') return;
      try {
        const pulse = await cfAdmin.getRealtimePulse();
        if (!active) return;
        setRealtimePulse(pulse);
        setPulseUpdatedAt(new Date().toLocaleTimeString('vi-VN'));
      } catch {
        // Keep last pulse on transient error
      }
    };
    const timer = window.setInterval(() => {
      void pollPulse();
    }, 5_000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void pollPulse();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [authLoading, isAdmin]);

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

    const liveOnlineNow = realtimePulse ? realtimePulse.liveOnlineNow : null;
    const liveInExamNow = realtimePulse ? realtimePulse.liveInExamNow : null;

    if (realtimePulse) {
      online5m = realtimePulse.online5m;
      online15m = realtimePulse.online15m;
      online1h = realtimePulse.online1h;
      online24h = realtimePulse.online24h;
    }

    let activeInExamCount = realtimePulse
      ? realtimePulse.activeDrafts30m
      : rpcActiveDraftsCount !== null
        ? rpcActiveDraftsCount
        : new Set(activeDrafts.map((d) => d.user_id).filter(Boolean)).size;

    const profileCreatedMap = new Map<string, number>();
    for (const p of profiles) {
      if (p.id && p.created_at) {
        const ms = new Date(p.created_at).getTime();
        if (Number.isFinite(ms)) profileCreatedMap.set(p.id, ms);
      }
    }

    const openReportsList = reports.filter((r) => r.status === 'open');
    const openReportsByQuizMap = new Map<string, number>();
    const openReportsByCourseMap = new Map<string, number>();
    for (const r of openReportsList) {
      const qId = r.question?.quiz_id || r.question?.quiz?.id;
      if (qId) {
        openReportsByQuizMap.set(qId, (openReportsByQuizMap.get(qId) ?? 0) + 1);
        const cId = quizzesMap.get(qId)?.course_id;
        if (cId) {
          openReportsByCourseMap.set(cId, (openReportsByCourseMap.get(cId) ?? 0) + 1);
        }
      }
    }

    // Attempts aggregates
    let todayAttempts = 0;
    let todayXp = 0;
    let weekAttempts = 0;
    let weekXp = 0;
    let totalXpAll = 0;
    let examCount = 0;
    let studyCount = 0;
    let scoreSum = 0;
    let examScoreSum = 0;
    let studyScoreSum = 0;
    let durationSum = 0;
    let durationCount = 0;
    const activatedUserIds = new Set<string>();
    const users24hIds = new Set<string>();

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
      {
        courseId: string;
        code: string;
        name: string;
        attempts: number;
        xp: number;
        scoreSum: number;
        users: Set<string>;
      }
    >();
    const quizWeeklyMap = new Map<
      string,
      {
        quizId: string;
        title: string;
        courseName: string;
        attempts: number;
        xp: number;
        scoreSum: number;
        users: Set<string>;
      }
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
      if (a.user_id) activatedUserIds.add(a.user_id);
      if (a.mode === 'study') {
        studyCount += 1;
        studyScoreSum += aScore;
      } else {
        examCount += 1;
        examScoreSum += aScore;
      }
      const dur = Number(a.duration_seconds);
      if (Number.isFinite(dur) && dur > 0) {
        durationSum += dur;
        durationCount += 1;
      }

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

      if (ts >= nowMs - ONE_DAY_MS && a.user_id) {
        users24hIds.add(a.user_id);
      }

      if (ts >= rolling24hStartMs && ts <= nowMs) {
        const slotIdx = Math.min(23, Math.max(0, Math.floor((ts - rolling24hStartMs) / ONE_HOUR_MS)));
        rolling24hExportBuckets[slotIdx].attempts += 1;
        rolling24hExportBuckets[slotIdx].xp += xp;
        rolling24hExportBuckets[slotIdx].scoreSum += aScore;
        if (a.user_id) rolling24hExportBuckets[slotIdx].users.add(a.user_id);
      }

      if (hourlyScope === '24h') {
        if (ts >= nowMs - ONE_DAY_MS && a.user_id) {
        users24hIds.add(a.user_id);
      }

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
          scoreSum: 0,
          users: new Set<string>(),
        };
        cEntry.attempts += 1;
        cEntry.xp += xp;
        cEntry.scoreSum += aScore;
        if (a.user_id) cEntry.users.add(a.user_id);
        courseWeeklyMap.set(courseId, cEntry);

        const qEntry = quizWeeklyMap.get(a.quiz_id) ?? {
          quizId: a.quiz_id,
          title: qMeta?.title || 'Bộ đề ôn tập',
          courseName,
          attempts: 0,
          xp: 0,
          scoreSum: 0,
          users: new Set<string>(),
        };
        qEntry.attempts += 1;
        qEntry.xp += xp;
        qEntry.scoreSum += aScore;
        if (a.user_id) qEntry.users.add(a.user_id);
        quizWeeklyMap.set(a.quiz_id, qEntry);
      }
    }

    const hourly = hourlyBuckets.map((b) => {
      if (
        hourlyScope === '24h' &&
        realtimePulse &&
        Array.isArray(realtimePulse.hourlyAttempts24h) &&
        realtimePulse.hourlyAttempts24h.length === 24
      ) {
        const p = realtimePulse.hourlyAttempts24h[b.idx];
        if (p && p.hour === b.hour) {
          return {
            idx: b.idx,
            hour: b.hour,
            nextHour: b.nextHour,
            dateLabel: b.dateLabel || p.dateLabel,
            xp: Math.max(b.xp, p.xp),
            attempts: Math.max(b.attempts, p.attempts),
            users: Math.max(b.users.size, p.users),
          };
        }
      }
      return {
        idx: b.idx,
        hour: b.hour,
        nextHour: b.nextHour,
        dateLabel: b.dateLabel,
        xp: b.xp,
        attempts: b.attempts,
        users: b.users.size,
      };
    });

    const deltaTodayAttempts = realtimePulse
      ? Math.max(0, realtimePulse.todayAttemptsCount - todayAttempts)
      : 0;
    const deltaTodayXp = realtimePulse ? Math.max(0, realtimePulse.todayXp - todayXp) : 0;
    const deltaNewUsersToday = realtimePulse
      ? Math.max(0, realtimePulse.todayNewUsers - newToday)
      : 0;

    if (realtimePulse) {
      todayAttempts = Math.max(todayAttempts, realtimePulse.todayAttemptsCount);
      todayXp = Math.max(todayXp, realtimePulse.todayXp);
      newToday = Math.max(newToday, realtimePulse.todayNewUsers);
      new7d += deltaNewUsersToday;
      weekAttempts += deltaTodayAttempts;
      weekXp += deltaTodayXp;
      totalXpAll += deltaTodayXp;
      if (hourlyScope !== '24h') {
        const curVnHour = getVnHour(nowMs);
        if (hourly[curVnHour]) {
          hourly[curVnHour] = {
            ...hourly[curVnHour],
            attempts: hourly[curVnHour].attempts + deltaTodayAttempts,
            xp: hourly[curVnHour].xp + deltaTodayXp,
          };
        }
      }
      const todayBucket = dailyMap.get(todayKey);
      if (todayBucket) {
        todayBucket.attempts = Math.max(todayBucket.attempts, todayAttempts);
        todayBucket.xp = Math.max(todayBucket.xp, todayXp);
        todayBucket.newUsers = Math.max(todayBucket.newUsers, newToday);
      }
    }

    let goldenHour = hourly[0];
    for (const h of hourly) {
      if (h[hourlyMetric] > goldenHour[hourlyMetric]) goldenHour = h;
    }

    const dailyAll = Array.from(dailyMap.values()).map((d) => ({
      ...d,
      isToday: d.dateKey === todayKey,
    }));
    const rawDailySeries = dailyAll.slice(dailyAll.length - growthDays);
    const firstActiveIdx = rawDailySeries.findIndex(
      (d) => d.newUsers > 0 || d.attempts > 0 || d.xp > 0,
    );
    const dailySeries =
      firstActiveIdx > 0 && rawDailySeries.length - firstActiveIdx >= 2
        ? rawDailySeries.slice(firstActiveIdx)
        : rawDailySeries;
    const growthTotals = dailySeries.reduce(
      (acc, d) => {
        acc.newUsers += d.newUsers;
        acc.attempts += d.attempts;
        acc.xp += d.xp;
        return acc;
      },
      { newUsers: 0, attempts: 0, xp: 0 },
    );

    const allCoursesWeek = Array.from(courseWeeklyMap.values())
      .map((c) => ({
        ...c,
        avgScore: c.attempts > 0 ? c.scoreSum / c.attempts : 0,
        openReports: openReportsByCourseMap.get(c.courseId) ?? 0,
      }))
      .sort((a, b) => b.attempts - a.attempts || b.xp - a.xp);

    const allQuizzesWeek = Array.from(quizWeeklyMap.values())
      .map((q) => ({
        ...q,
        avgScore: q.attempts > 0 ? q.scoreSum / q.attempts : 0,
        openReports: openReportsByQuizMap.get(q.quizId) ?? 0,
      }))
      .sort((a, b) => b.attempts - a.attempts || b.xp - a.xp);

    const monthPrefix = todayKey.slice(0, 7);
    let paidDonationsVnd = 0;
    let paidDonationsMonthVnd = 0;
    let paidDonationsCount = 0;
    let pendingDonationsCount = 0;
    for (const d of donations) {
      if (d.status === 'paid') {
        const amt = Number(d.amount) || 0;
        paidDonationsVnd += amt;
        paidDonationsCount += 1;
        if (d.created_at) {
          const dMs = new Date(d.created_at).getTime();
          if (Number.isFinite(dMs) && getVnDateKey(dMs).startsWith(monthPrefix)) {
            paidDonationsMonthVnd += amt;
          }
        }
      } else if (d.status === 'pending') {
        pendingDonationsCount += 1;
      }
    }

    let returning24hOld = 0;
    let returning24hNew = 0;
    for (const uid of users24hIds) {
      const createdMs = profileCreatedMap.get(uid);
      if (createdMs !== undefined && createdMs >= nowMs - ONE_DAY_MS) {
        returning24hNew += 1;
      } else {
        returning24hOld += 1;
      }
    }

    const activatedUsers = activatedUserIds.size;
    const activationPct =
      profiles.length > 0 ? Math.round((activatedUsers / profiles.length) * 100) : 0;

    const openReportsCount = openReportsList.length;
    const totalAttemptsCount = attempts.length + deltaTodayAttempts;
    const avgScoreAll = totalAttemptsCount > 0 ? scoreSum / totalAttemptsCount : 0;
    const avgScoreExam = examCount > 0 ? examScoreSum / examCount : 0;
    const avgScoreStudy = studyCount > 0 ? studyScoreSum / studyCount : 0;
    const avgDurationSeconds = durationCount > 0 ? durationSum / durationCount : 0;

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
        activatedUsers,
        newToday,
        new7d,
        totalCourses: totalCoursesCount,
        totalQuizzes: quizzesMap.size,
        totalQuestions: totalQuestionsCount,
        todayAttempts,
        todayXp,
        weekAttempts,
        weekXp,
        totalAttempts: totalAttemptsCount,
        totalXp: totalXpAll,
        avgScoreAll,
        avgScoreExam,
        avgScoreStudy,
        avgDurationSeconds,
        paidDonationsVnd,
        paidDonationsMonthVnd,
        paidDonationsCount,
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
      activatedUsers,
      activationPct,
      returning24hOld,
      returning24hNew,
      liveOnlineNow,
      liveInExamNow,
      online5m,
      online15m,
      online1h,
      online24h,
      newToday,
      new7d,
      activeInExamCount,
      todayAttempts,
      todayXp,
      weekAttempts,
      totalCoursesCount,
      totalQuizzesCount: quizzesMap.size,
      totalQuestionsCount,
      hourly,
      goldenHour,
      dailySeries,
      growthTotals,
      allCoursesWeek,
      allQuizzesWeek,
      examCount,
      studyCount,
      totalAttemptsCount,
      avgScoreAll,
      avgScoreExam,
      avgScoreStudy,
      avgDurationSeconds,
      paidDonationsVnd,
      paidDonationsMonthVnd,
      paidDonationsCount,
      pendingDonationsCount,
      openReportsCount,
      openReportsList,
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
    realtimePulse,
    reports,
    rpcActiveDraftsCount,
    totalCoursesCount,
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

  const maxHourlyVal = niceMax(Math.max(1, ...metrics.hourly.map((h) => h[hourlyMetric])));
  const maxGrowthVal = niceMax(
    Math.max(
      1,
      ...metrics.dailySeries.map((d) =>
        growthMetric === 'users' ? d.newUsers : growthMetric === 'attempts' ? d.attempts : d.xp,
      ),
    ),
  );
  const displayedCourses = showAllCourses
    ? metrics.allCoursesWeek
    : metrics.allCoursesWeek.slice(0, 5);
  const displayedQuizzes = showAllQuizzes
    ? metrics.allQuizzesWeek
    : metrics.allQuizzesWeek.slice(0, 5);
  const displayedCoursesAttemptSum = displayedCourses.reduce((s, c) => s + c.attempts, 0);
  const remainingCourseAttempts = Math.max(0, metrics.weekAttempts - displayedCoursesAttemptSum);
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
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            {isCfPrimaryActive() && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                Realtime (cập nhật mỗi 5s)
              </span>
            )}
            <span>
              {pulseUpdatedAt || lastUpdatedAt
                ? `Cập nhật lúc ${pulseUpdatedAt || lastUpdatedAt}`
                : 'Đang đồng bộ số liệu...'}
            </span>
            <span
              title="Kết hợp số liệu trực tiếp từ RealtimeHub DO + D1 và dữ liệu lịch sử R2 CDN (0 Egress)"
              className="inline-flex cursor-help items-center text-slate-400 hover:text-indigo-500"
            >
              <Info className="h-3.5 w-3.5" />
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleOpenMaintModal}
            className={`hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-xs transition ${
              siteStatus?.maintenance
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : 'bg-gradient-to-r from-amber-500 to-rose-600 hover:from-amber-600 hover:to-rose-700'
            }`}
          >
            {siteStatus?.maintenance ? (
              <>
                <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                <Globe className="h-3.5 w-3.5" />
                Mở lại web ngay
              </>
            ) : (
              <>
                <Wrench className="h-3.5 w-3.5" />
                Đóng web bảo trì
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              setVectorSyncState((prev) => ({
                ...prev,
                open: prev.running ? true : !prev.open,
                summary:
                  prev.summary ||
                  (vectorCheckpoint
                    ? `Sẵn sàng tiếp tục từ ${vectorCheckpoint.scope} (offset ${vectorCheckpoint.offset}).`
                    : 'Chọn Tiếp tục từ offset câu hỏi hoặc Chạy lại từ đầu.'),
              }))
            }
            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-violet-300 bg-violet-50 px-4 py-2 text-xs font-bold text-violet-700 shadow-xs transition hover:bg-violet-100 dark:border-violet-800/70 dark:bg-violet-950/50 dark:text-violet-300 dark:hover:bg-violet-900/50"
          >
            {vectorSyncState.running ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {vectorSyncState.running ? 'Đang đồng bộ Vectorize...' : 'Đồng bộ AI Search (Vectorize)'}
          </button>

          <button
            type="button"
            disabled={snapshotBusy}
            onClick={() => void handleCaptureWeeklySnapshot()}
            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-800 shadow-xs transition hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/50"
          >
            {snapshotBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {snapshotBusy ? 'Đang chốt tuần...' : 'Chốt Snapshot BXH Tuần trước'}
          </button>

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

      {snapshotNotice && (
        <div
          className={`flex items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 text-xs font-bold ${
            snapshotNotice.isError
              ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300'
              : 'border-amber-200 bg-amber-50/80 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200'
          }`}
        >
          <span>🏅 {snapshotNotice.text}</span>
          <button
            type="button"
            onClick={() => setSnapshotNotice(null)}
            className="rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {vectorSyncState.open && (
        <div className="rounded-2xl border border-violet-200 bg-violet-50/70 p-4 shadow-2xs dark:border-violet-900/60 dark:bg-violet-950/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-violet-900 dark:text-violet-200">
              {vectorSyncState.running ? (
                <Loader2 className="h-4 w-4 animate-spin text-violet-600 dark:text-violet-400" />
              ) : (
                <Sparkles className="h-4 w-4 text-violet-600 dark:text-violet-400" />
              )}
              <span>Đồng bộ Vectorize (hnue-quiz-vec • @cf/baai/bge-m3)</span>
              {vectorSyncState.scopeLabel && (
                <span className="rounded-full bg-violet-200/80 px-2 py-0.5 text-[10px] font-bold text-violet-800 dark:bg-violet-900 dark:text-violet-200">
                  {vectorSyncState.scopeLabel}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {vectorSyncState.running ? (
                <button
                  type="button"
                  onClick={() => {
                    stopVectorSyncRef.current = true;
                  }}
                  className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                >
                  Dừng an toàn
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setVectorSyncState((prev) => ({ ...prev, open: false }))}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-600 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {vectorSyncState.summary && (
            <p className="mt-1.5 text-xs font-medium text-violet-800/90 dark:text-violet-300">
              {vectorSyncState.summary}
            </p>
          )}

          {!vectorSyncState.running && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleRunVectorizeSync('resume')}
                className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-violet-700"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {vectorCheckpoint
                  ? `Tiếp tục từ chỗ dừng (${vectorCheckpoint.scope} • ${vectorCheckpoint.offset})`
                  : `Tiếp tục từ chỗ dừng (questions • ${resumeQuestionOffsetInput || '3990'})`}
              </button>

              <button
                type="button"
                onClick={() => void handleRunVectorizeSync('restart')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Chạy lại từ đầu
              </button>

              <label className="inline-flex items-center gap-1.5 rounded-xl border border-violet-200 bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:border-violet-800/60 dark:bg-slate-900/90 dark:text-slate-200">
                <span>Resume từ offset câu hỏi:</span>
                <input
                  type="number"
                  min={0}
                  step={10}
                  value={resumeQuestionOffsetInput}
                  onChange={(e) => setResumeQuestionOffsetInput(e.target.value)}
                  className="w-20 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-bold text-slate-900 outline-none focus:border-violet-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => void handleRunVectorizeSync('from_question_offset')}
                  className="rounded-lg bg-violet-100 px-2 py-0.5 text-[11px] font-bold text-violet-800 hover:bg-violet-200 dark:bg-violet-900/70 dark:text-violet-200"
                >
                  Chạy từ đây
                </button>
              </label>
            </div>
          )}

          {vectorSyncState.scopeTotal > 0 && (
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-violet-200/70 dark:bg-violet-900/50">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-600 transition-all duration-300"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((vectorSyncState.scopeDone / Math.max(1, vectorSyncState.scopeTotal)) * 100),
                  )}%`,
                }}
              />
            </div>
          )}

          {vectorSyncState.error && (
            <p className="mt-2 text-xs font-bold text-rose-600 dark:text-rose-400">
              Lỗi: {vectorSyncState.error}
            </p>
          )}
        </div>
      )}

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
            <div
              style={{ '--stagger-i': 0 } as React.CSSProperties}
              className="hnue-glass-card hnue-spotlight-card hnue-stagger-in min-w-0 rounded-2xl border border-emerald-200/80 bg-white/95 p-4 shadow-2xs dark:border-emerald-900/60 dark:bg-slate-900/95"
            >
              <div className="flex items-center justify-between text-xs font-bold text-emerald-700 dark:text-emerald-400">
                <span>Đang Online</span>
                <Activity className="h-4 w-4" />
              </div>
              <div className="mt-2 text-lg font-black text-slate-900 sm:text-xl dark:text-white">
                {metrics.liveOnlineNow !== null ? (
                  <>
                    {metrics.liveOnlineNow.toLocaleString('vi-VN')}{' '}
                    <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      đang kết nối
                    </span>
                  </>
                ) : (
                  <>
                    {metrics.online5m.toLocaleString('vi-VN')} (5p){' '}
                    <span className="text-sm font-bold text-slate-400">
                      • {metrics.online15m.toLocaleString('vi-VN')} (15p)
                    </span>
                  </>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                5p: <strong>{metrics.online5m.toLocaleString('vi-VN')}</strong> • 15p:{' '}
                <strong>{metrics.online15m.toLocaleString('vi-VN')}</strong> • 1h:{' '}
                <strong>{metrics.online1h.toLocaleString('vi-VN')}</strong> • 24h:{' '}
                <strong>{metrics.online24h.toLocaleString('vi-VN')}</strong>
              </p>
            </div>

            <div
              style={{ '--stagger-i': 1 } as React.CSSProperties}
              className="hnue-glass-card hnue-spotlight-card hnue-stagger-in min-w-0 rounded-2xl border border-indigo-200/80 bg-white/95 p-4 shadow-2xs dark:border-indigo-900/60 dark:bg-slate-900/95"
            >
              <div className="flex items-center justify-between text-xs font-bold text-indigo-700 dark:text-indigo-400">
                <span>Đang trong phòng thi</span>
                <Clock className="h-4 w-4" />
              </div>
              <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
                {(metrics.liveInExamNow !== null
                  ? metrics.liveInExamNow
                  : metrics.activeInExamCount
                ).toLocaleString('vi-VN')}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {metrics.liveInExamNow !== null
                  ? `Phiên RealtimeHub • ${metrics.activeInExamCount.toLocaleString('vi-VN')} nháp (30p)`
                  : 'Có nháp đang lưu trong 30 phút gần nhất'}
              </p>
            </div>

            <div
              style={{ '--stagger-i': 2 } as React.CSSProperties}
              className="hnue-glass-card hnue-spotlight-card hnue-stagger-in min-w-0 rounded-2xl border border-amber-200/80 bg-white/95 p-4 shadow-2xs dark:border-amber-900/60 dark:bg-slate-900/95"
            >
              <div className="flex items-center justify-between text-xs font-bold text-amber-700 dark:text-amber-400">
                <span>Lượt làm &amp; XP hôm nay</span>
                <Zap className="h-4 w-4" />
              </div>
              <div className="mt-2 space-y-0.5">
                <div className="text-xl font-black text-slate-900 dark:text-white">
                  {metrics.todayAttempts.toLocaleString('vi-VN')}{' '}
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400">lượt làm</span>
                </div>
                <div className="text-sm font-extrabold text-amber-600 dark:text-amber-400">
                  +{metrics.todayXp.toLocaleString('vi-VN')} XP
                </div>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Tổng tích lũy: {metrics.totalAttemptsCount.toLocaleString('vi-VN')} lượt làm
              </p>
            </div>

            <div
              style={{ '--stagger-i': 3 } as React.CSSProperties}
              className="hnue-glass-card hnue-spotlight-card hnue-stagger-in min-w-0 rounded-2xl border border-sky-200/80 bg-white/95 p-4 shadow-2xs dark:border-sky-900/60 dark:bg-slate-900/95"
            >
              <div className="flex items-center justify-between text-xs font-bold text-sky-700 dark:text-sky-400">
                <span>Thành viên &amp; Kích hoạt</span>
                <Users className="h-4 w-4" />
              </div>
              <div className="mt-2 text-xl font-black text-slate-900 dark:text-white">
                +{metrics.newToday.toLocaleString('vi-VN')} hôm nay{' '}
                <span className="text-xs font-bold text-slate-400">
                  (+{metrics.new7d.toLocaleString('vi-VN')} / 7d)
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Kích hoạt:{' '}
                <strong>
                  {metrics.activatedUsers.toLocaleString('vi-VN')} /{' '}
                  {metrics.totalUsers.toLocaleString('vi-VN')}
                </strong>{' '}
                ({metrics.activationPct}%)
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                24h qua: <strong>{metrics.returning24hOld.toLocaleString('vi-VN')}</strong> cũ •{' '}
                <strong>{metrics.returning24hNew.toLocaleString('vi-VN')}</strong> mới
              </p>
            </div>
          </div>

          {/* Content Scale Summary */}
          <div className="hnue-glass-surface hnue-spotlight-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white/95 px-4 py-3 text-xs shadow-2xs dark:border-slate-800 dark:bg-slate-900/95">
            <div className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200">
              <Layers className="h-4 w-4 text-indigo-500" />
              <span>Quy mô nội dung công khai:</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-slate-600 dark:text-slate-300">
              <span>
                <strong className="text-slate-900 dark:text-white">
                  {metrics.totalCoursesCount.toLocaleString('vi-VN')}
                </strong>{' '}
                học phần
              </span>
              <span>
                <strong className="text-slate-900 dark:text-white">
                  {metrics.totalQuizzesCount.toLocaleString('vi-VN')}
                </strong>{' '}
                bộ đề công khai
              </span>
              <span>
                <strong className="text-slate-900 dark:text-white">
                  {metrics.totalQuestionsCount.toLocaleString('vi-VN')}
                </strong>{' '}
                câu hỏi
              </span>
            </div>
          </div>

          {/* Chart 1: Hourly Learning Rhythm (Rolling 24h Histogram) */}
          <section className="hnue-glass-surface hnue-spotlight-card min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-2xs sm:p-6 dark:border-slate-800 dark:bg-slate-900/95">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                  <BarChart3 className="h-5 w-5 text-indigo-500" />
                  {hourlyScope === '24h'
                    ? 'Nhịp học tập 24 giờ gần nhất'
                    : 'Nhịp học tập theo khung giờ (0h–23h)'}
                </h2>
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
                      { id: 'attempts', label: 'Lượt làm' },
                      { id: 'xp', label: 'Tổng XP' },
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
                    <span>{activeSlot.attempts.toLocaleString('vi-VN')} lượt làm</span>
                    <span>• {activeSlot.users.toLocaleString('vi-VN')} người học</span>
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

          {/* Chart 2: 7 / 14 / 30 Days Growth (Area Line Chart) */}
          <section className="hnue-glass-surface hnue-spotlight-card min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-2xs sm:p-6 dark:border-slate-800 dark:bg-slate-900/95">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                  <TrendingUp className="h-5 w-5 text-emerald-500" />
                  Tăng trưởng {growthDays} ngày gần nhất
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold dark:border-slate-700 dark:bg-slate-950">
                  {([7, 14, 30] as const).map((days) => (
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
                      { id: 'attempts', label: 'Lượt làm/ngày' },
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
                  <strong>
                    Ngày {metrics.dailySeries[hoveredDayIdx].label}
                    {metrics.dailySeries[hoveredDayIdx].isToday ? ' (chưa hết ngày)' : ''}:
                  </strong>
                  <span>+{metrics.dailySeries[hoveredDayIdx].newUsers.toLocaleString('vi-VN')} user mới</span>
                  <span>• {metrics.dailySeries[hoveredDayIdx].attempts.toLocaleString('vi-VN')} lượt làm</span>
                  <span>• {metrics.dailySeries[hoveredDayIdx].xp.toLocaleString('vi-VN')} XP</span>
                </div>
              ) : (
                <div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
                  <strong>Tổng {metrics.dailySeries.length} ngày hiển thị:</strong>
                  <span>+{metrics.growthTotals.newUsers.toLocaleString('vi-VN')} user mới</span>
                  <span>• {metrics.growthTotals.attempts.toLocaleString('vi-VN')} lượt làm</span>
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

              const lastIsToday = points.length >= 2 && Boolean(points[points.length - 1].d.isToday);
              const solidPoints = lastIsToday ? points.slice(0, points.length - 1) : points;
              const solidLinePath =
                solidPoints.length > 0
                  ? solidPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
                  : '';
              const fullLinePath =
                points.length > 0
                  ? points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
                  : '';
              const areaPath =
                points.length > 0
                  ? `${fullLinePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
                  : '';

              const yTicks = [0, 1 / 3, 2 / 3, 1].map((ratio) => ({
                y: padT + plotH - ratio * plotH,
                label: formatCompactAxis(Math.round(ratio * maxGrowthVal)),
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

                    {/* Area fill & Line (dashed for incomplete today segment) */}
                    {areaPath && <path d={areaPath} fill="url(#adminGrowthAreaGrad)" />}
                    {solidLinePath && (
                      <path
                        d={solidLinePath}
                        fill="none"
                        stroke="#10b981"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    {lastIsToday && points.length >= 2 && (
                      <line
                        x1={points[points.length - 2].x}
                        y1={points[points.length - 2].y}
                        x2={points[points.length - 1].x}
                        y2={points[points.length - 1].y}
                        stroke="#10b981"
                        strokeWidth="2.5"
                        strokeDasharray="4 4"
                        strokeLinecap="round"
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
            <section className="hnue-glass-surface hnue-spotlight-card min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900/95">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex min-w-0 items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                  <BookOpen className="h-4 w-4 shrink-0 text-indigo-500" />
                  <span className="truncate">Top Học phần Hot nhất tuần</span>
                </h2>
                {metrics.allCoursesWeek.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAllCourses((v) => !v)}
                    className="shrink-0 whitespace-nowrap text-xs font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    {showAllCourses
                      ? 'Thu gọn Top 5'
                      : `Xem tất cả (${metrics.allCoursesWeek.length})`}
                  </button>
                )}
              </div>
              {displayedCourses.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">Chưa có lượt làm trong tuần này.</p>
              ) : (
                <div className="space-y-2">
                  {displayedCourses.map((c, idx) => {
                    const isScoreWarning = c.avgScore < 5 || c.avgScore > 9.5;
                    return (
                      <Link
                        key={c.courseId}
                        to={`/courses/${c.courseId}`}
                        className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 transition hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-indigo-700"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-xs font-black text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p
                              title={`${c.code} — ${c.name}`}
                              className="truncate text-xs font-bold text-slate-900 dark:text-white"
                            >
                              {c.code} — {c.name}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>{c.users.size.toLocaleString('vi-VN')} người</span>
                              <span>• {c.xp.toLocaleString('vi-VN')} XP</span>
                              <span
                                className={
                                  isScoreWarning
                                    ? 'font-bold text-amber-600 dark:text-amber-400'
                                    : ''
                                }
                              >
                                • ĐTB: {c.avgScore.toFixed(1)}
                                {isScoreWarning ? ' ⚠' : ''}
                              </span>
                              {c.openReports > 0 && (
                                <span className="font-bold text-rose-600 dark:text-rose-400">
                                  • {c.openReports} báo lỗi
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <span className="shrink-0 whitespace-nowrap text-xs font-black text-indigo-600 dark:text-indigo-400">
                          {c.attempts.toLocaleString('vi-VN')} lượt làm
                        </span>
                      </Link>
                    );
                  })}
                  {remainingCourseAttempts > 0 && (
                    <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-dashed border-slate-200 px-3.5 py-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <span className="min-w-0 truncate">Khác / Đã ẩn (ngoài danh sách hiển thị)</span>
                      <strong className="shrink-0 whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {remainingCourseAttempts.toLocaleString('vi-VN')} lượt làm
                      </strong>
                    </div>
                  )}
                </div>
              )}
            </section>

            <section className="hnue-glass-surface hnue-spotlight-card min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900/95">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex min-w-0 items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                  <Flame className="h-4 w-4 shrink-0 text-orange-500" />
                  <span className="truncate">Top Bộ đề Hot nhất tuần</span>
                </h2>
                {metrics.allQuizzesWeek.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAllQuizzes((v) => !v)}
                    className="shrink-0 whitespace-nowrap text-xs font-bold text-orange-600 hover:underline dark:text-orange-400"
                  >
                    {showAllQuizzes
                      ? 'Thu gọn Top 5'
                      : `Xem tất cả (${metrics.allQuizzesWeek.length})`}
                  </button>
                )}
              </div>
              {displayedQuizzes.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">Chưa có lượt làm trong tuần này.</p>
              ) : (
                <div className="space-y-2">
                  {displayedQuizzes.map((q, idx) => {
                    const isScoreWarning = q.avgScore < 5 || q.avgScore > 9.5;
                    return (
                      <Link
                        key={q.quizId}
                        to={`/quiz/${q.quizId}`}
                        className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 transition hover:border-orange-300 hover:bg-orange-50/40 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-orange-700"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-orange-100 text-xs font-black text-orange-700 dark:bg-orange-950 dark:text-orange-300">
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p
                              title={q.title}
                              className="truncate text-xs font-bold text-slate-900 dark:text-white"
                            >
                              {q.title}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="max-w-[140px] truncate" title={q.courseName}>
                                {q.courseName}
                              </span>
                              <span>• {q.users.size.toLocaleString('vi-VN')} người</span>
                              <span
                                className={
                                  isScoreWarning
                                    ? 'font-bold text-amber-600 dark:text-amber-400'
                                    : ''
                                }
                              >
                                • ĐTB: {q.avgScore.toFixed(1)}
                                {isScoreWarning ? ' ⚠' : ''}
                              </span>
                              {q.openReports > 0 && (
                                <span className="font-bold text-rose-600 dark:text-rose-400">
                                  • {q.openReports} báo lỗi
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <span className="shrink-0 whitespace-nowrap text-xs font-black text-orange-600 dark:text-orange-400">
                          {q.attempts.toLocaleString('vi-VN')} lượt làm
                        </span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Study Mode Distribution & Moderation / Support */}
          <div className="grid gap-6 md:grid-cols-2">
            <section className="hnue-glass-surface hnue-spotlight-card min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900/95">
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

                <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
                  <div className="rounded-2xl bg-slate-50 px-3 py-2.5 dark:bg-slate-950">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      ĐTB Toàn server
                    </div>
                    <div className="mt-0.5 text-sm font-black text-slate-900 dark:text-white">
                      {metrics.avgScoreAll.toFixed(2)} / 10
                    </div>
                  </div>
                  <div className="rounded-2xl bg-indigo-50/70 px-3 py-2.5 dark:bg-indigo-950/30">
                    <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                      ĐTB Thi thử
                    </div>
                    <div className="mt-0.5 text-sm font-black text-indigo-600 dark:text-indigo-400">
                      {metrics.avgScoreExam.toFixed(2)} / 10
                    </div>
                  </div>
                  <div className="rounded-2xl bg-emerald-50/70 px-3 py-2.5 dark:bg-emerald-950/30">
                    <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      ĐTB Ôn luyện
                    </div>
                    <div className="mt-0.5 text-sm font-black text-emerald-600 dark:text-emerald-400">
                      {metrics.avgScoreStudy.toFixed(2)} / 10
                    </div>
                  </div>
                  <div className="rounded-2xl bg-slate-50 px-3 py-2.5 dark:bg-slate-950">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Thời lượng TB
                    </div>
                    <div className="mt-0.5 text-sm font-black text-slate-900 dark:text-white">
                      {formatDurationLabel(metrics.avgDurationSeconds)}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section className="hnue-glass-surface hnue-spotlight-card min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900/95">
              <h2 className="mb-3 flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-500" />
                Kiểm duyệt &amp; Tiếp sức
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <Link
                  to="/leaderboard?tab=donations"
                  className="rounded-2xl border border-amber-200/80 bg-amber-50/60 p-3.5 transition hover:bg-amber-100/70 dark:border-amber-800/50 dark:bg-amber-950/30"
                >
                  <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                    Ủng hộ tiếp sức (Toàn thời gian)
                  </div>
                  <div className="mt-1 text-lg font-black text-slate-900 dark:text-white">
                    {formatVnd(metrics.paidDonationsVnd)}
                  </div>
                  <div className="text-[11px] text-amber-700 dark:text-amber-400">
                    Tháng này: <strong>{formatVnd(metrics.paidDonationsMonthVnd)}</strong> •{' '}
                    {metrics.paidDonationsCount.toLocaleString('vi-VN')} lượt
                  </div>
                  <div className="text-[11px] text-amber-700/80 dark:text-amber-400/80">
                    {metrics.pendingDonationsCount.toLocaleString('vi-VN')} giao dịch chờ duyệt
                  </div>
                </Link>

                <button
                  type="button"
                  onClick={() => {
                    setShowReportsModal(true);
                    void refreshReportsOnly();
                  }}
                  className="rounded-2xl border border-rose-200/80 bg-rose-50/60 p-3.5 text-left transition hover:border-rose-300 hover:bg-rose-100/70 dark:border-rose-800/50 dark:bg-rose-950/30 dark:hover:bg-rose-950/50"
                >
                  <div className="flex items-center justify-between text-[11px] font-bold text-rose-800 dark:text-rose-300">
                    <span>Báo lỗi câu hỏi chưa xử lý</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </div>
                  <div className="mt-1 text-lg font-black text-slate-900 dark:text-white">
                    {metrics.openReportsCount.toLocaleString('vi-VN')}{' '}
                    <span className="text-xs font-semibold text-slate-500">
                      / {metrics.totalReportsCount.toLocaleString('vi-VN')} tổng báo cáo
                    </span>
                  </div>
                  <div className="text-[11px] font-semibold text-rose-700 underline-offset-2 hover:underline dark:text-rose-400">
                    Bấm để xem danh sách &amp; xử lý ngay →
                  </div>
                </button>
              </div>
            </section>
          </div>
        </>
      )}

      {/* Open Question Reports Modal */}
      {showReportsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setShowReportsModal(false)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div>
                <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                  <AlertTriangle className="h-4 w-4 text-rose-500" />
                  Danh sách báo lỗi câu hỏi chưa xử lý ({metrics.openReportsCount.toLocaleString('vi-VN')})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Bao gồm toàn bộ báo cáo từ các bộ đề trên hệ thống
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void refreshReportsOnly()}
                  disabled={reportsRefreshing}
                  title="Làm mới danh sách báo lỗi trực tiếp từ D1"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${reportsRefreshing ? 'animate-spin' : ''}`} />
                  Làm mới
                </button>
                <button
                  type="button"
                  onClick={() => setShowReportsModal(false)}
                  className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {metrics.openReportsList.length === 0 ? (
                <div className="py-10 text-center text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                  Tuyệt vời! Không có báo lỗi câu hỏi nào đang tồn đọng.
                </div>
              ) : (
                metrics.openReportsList.map((rep) => {
                  const quizId = rep.question?.quiz?.id || rep.question?.quiz_id;
                  const quizTitle = rep.question?.quiz?.title || 'Bộ đề ôn tập';
                  const shareCode = rep.question?.quiz?.share_code;
                  const qOrder =
                    typeof rep.question?.order_index === 'number'
                      ? `Câu ${rep.question.order_index + 1}`
                      : 'Câu hỏi';
                  return (
                    <div
                      key={rep.id}
                      className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                            {shareCode && (
                              <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 font-mono text-[10px] text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                                {shareCode}
                              </span>
                            )}
                            <span className="truncate">{quizTitle}</span>
                            <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                              {qOrder}
                            </span>
                          </div>
                          {rep.question?.content && (
                            <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">
                              {rep.question.content}
                            </p>
                          )}
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>
                              Người báo:{' '}
                              <strong className="text-slate-700 dark:text-slate-200">
                                {rep.reporter?.full_name || 'Thành viên'}
                              </strong>
                            </span>
                            {rep.created_at && (
                              <span>
                                • {new Date(rep.created_at).toLocaleString('vi-VN')}
                              </span>
                            )}
                          </div>
                          {rep.reason && (
                            <p className="mt-1.5 rounded-xl bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
                              Lý do: {rep.reason}
                            </p>
                          )}
                        </div>

                        {quizId && (
                          <div className="flex shrink-0 items-center gap-1.5">
                            <Link
                              to={`/quiz/${quizId}`}
                              onClick={() => setShowReportsModal(false)}
                              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              Mở đề
                            </Link>
                            <Link
                              to={`/edit/${quizId}#author-reports`}
                              onClick={() => setShowReportsModal(false)}
                              className="rounded-xl bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-indigo-700"
                            >
                              Sửa đề
                            </Link>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {maintModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="hnue-pop-in w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-2xl ${
                    siteStatus?.maintenance
                      ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400'
                      : 'bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400'
                  }`}
                >
                  {siteStatus?.maintenance ? (
                    <CheckCircle2 className="h-5 w-5" />
                  ) : (
                    <Wrench className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900 dark:text-white">
                    {siteStatus?.maintenance
                      ? 'Mở lại HNUE Quiz cho cộng đồng?'
                      : 'Bật chế độ Đóng web bảo trì?'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {siteStatus?.maintenance
                      ? 'Trang web sẽ hoạt động bình thường trở lại chỉ sau vài giây.'
                      : 'Hiệu lực toàn site trên Cloudflare Worker + R2 (0 Egress Supabase).'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={maintSaving}
                onClick={() => setMaintModalOpen(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {siteStatus?.maintenance ? (
              <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-xs leading-relaxed text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                Hiện tại mọi sinh viên & khách đang thấy màn hình bảo trì. Bấm{' '}
                <strong>Xác nhận mở lại web ngay</strong> để tắt màn hình bảo trì và xóa Edge Cache
                ngay lập tức.
              </div>
            ) : (
              <div className="mt-4 space-y-3.5">
                <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-3 text-xs leading-relaxed text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                  Sinh viên & khách truy cập sẽ thấy màn hình Bảo trì. Tài khoản{' '}
                  <strong>Admin</strong> và trang <code>/login</code> vẫn vào bình thường để kiểm
                  tra trước khi mở lại.
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                    Thời gian dự kiến (phút)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      value={maintEstMinutes}
                      onChange={(e) => setMaintEstMinutes(e.target.value)}
                      className="w-28 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {[5, 10, 15, 30].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setMaintEstMinutes(String(m))}
                          className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                            maintEstMinutes === String(m)
                              ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          {m}p
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      Lời nhắn hiển thị trên màn hình bảo trì
                    </label>
                    <button
                      type="button"
                      onClick={() => setMaintDraftMsg(DEFAULT_MAINTENANCE_MESSAGE)}
                      className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      Dùng mẫu mặc định
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={maintDraftMsg}
                    onChange={(e) => setMaintDraftMsg(e.target.value)}
                    placeholder={DEFAULT_MAINTENANCE_MESSAGE}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </div>
            )}

            {maintError && (
              <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                {maintError}
              </p>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={maintSaving}
                onClick={() => setMaintModalOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={maintSaving}
                onClick={() => void handleSubmitMaintenanceToggle(!siteStatus?.maintenance)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold text-white shadow-sm transition disabled:opacity-60 ${
                  siteStatus?.maintenance
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-gradient-to-r from-amber-500 to-rose-600 hover:from-amber-600 hover:to-rose-700'
                }`}
              >
                {maintSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {siteStatus?.maintenance
                  ? 'Xác nhận mở lại web ngay'
                  : 'Xác nhận đóng bảo trì'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
