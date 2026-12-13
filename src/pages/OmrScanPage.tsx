import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  Crosshair,
  Download,
  Eye,
  FileUp,
  Filter,
  Loader2,
  Move,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  ScanLine,
  Search,
  Sparkles,
  Trophy,
  Upload,
  VideoOff,
  XCircle,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { invalidateCache } from '../lib/cache';
import { launchCelebrationFireworks } from '../lib/celebration';
import { getCourseColor } from '../lib/courseColors';
import { isEnglishQuizContext } from '../lib/ai';
import { deleteGuestAttempt, getGuestAttempts, saveGuestAttempt } from '../lib/guestStorage';
import { syncUserWrongBankBatch } from '../lib/wrongBank';
import { printWithKatexReady, sanitizeFileTitle } from '../lib/print';
import { normalizeVietnamese } from '../lib/vietnamese';
import {
  getOmrShortAnswerWarnings,
  OMR_MAX_QUESTIONS,
  OMR_MAX_SHORT_QUESTIONS,
  OMR_MAX_TF_QUESTIONS,
  OMR_OPTION_LABELS,
  type OmrMarkerQuad,
  type OmrPoint,
} from '../lib/omrSpec';
import {
  compressOmrScanForUpload,
  exportOmrScanAsJpgBlob,
  gradeOrientedOmrCanvas,
  loadImageFile,
  runFullOmrScan,
  scanQrFromSource,
  type OmrScanResult,
} from '../lib/omrScanner';
import {
  createEmptyTrueFalseSelection,
  evaluateQuestionResult,
  formatShortAnswerKey,
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
  getTrueFalseSubLabel,
  isEducationPsychCourseContext,
  isMcqQuestion,
  isShortAnswerQuestion,
  isTrueFalseQuestion,
  normalizeTrueFalseSelection,
  orderQuestionsByPartAndShuffle,
  summarizeSessionResults,
} from '../lib/scoring';
import type { Question, Quiz, TrueFalseSelectionTuple } from '../types/database';
import { MathChemRenderer } from '../components/MathChemRenderer';
import { GuestNoticeBanner } from '../components/GuestNoticeBanner';
import { OmrAnswerSheet, generateOmrQrDataUrl } from '../components/OmrAnswerSheet';

type CornerKey = keyof OmrMarkerQuad;

const CORNER_LABELS: Record<CornerKey, string> = {
  tl: 'TL',
  tr: 'TR',
  br: 'BR',
  bl: 'BL',
};

const OMR_FINGERPRINT_STORAGE_PREFIX = 'hnue-omr-fingerprints:';
const OMR_RECENT_ATTEMPTS_PREFIX = 'hnue-omr-recent-attempts:';
const OMR_MERGE_WINDOW_MS = 10 * 60 * 1000;
const MAX_LOCAL_FINGERPRINTS = 40;
const MAX_RECENT_OMR_ATTEMPTS = 20;
const OMR_SCAN_BUCKET = 'omr-scans';
const MAX_STORED_OMR_IMAGES_PER_USER = 10;

async function uploadAndPruneOmrScanImage(params: {
  userId: string;
  attemptId: string;
  orientedCanvas: HTMLCanvasElement;
}): Promise<string | null> {
  const { userId, attemptId, orientedCanvas } = params;
  try {
    const { blob, ext, mimeType } = await compressOmrScanForUpload(orientedCanvas, {
      maxWidth: 1100,
      quality: 0.65,
    });
    const storagePath = `${userId}/${attemptId}.${ext}`;

    const { error: uploadErr } = await supabase.storage
      .from(OMR_SCAN_BUCKET)
      .upload(storagePath, blob, {
        contentType: mimeType,
        upsert: true,
      });

    if (uploadErr) {
      console.warn('[OMR] Không thể tải ảnh phiếu lên Storage:', uploadErr.message);
      return null;
    }

    const { error: pathUpdateErr } = await supabase
      .from('attempts')
      .update({ omr_image_path: storagePath })
      .eq('id', attemptId)
      .eq('user_id', userId);

    if (pathUpdateErr) {
      console.warn('[OMR] Không thể lưu omr_image_path vào attempts:', pathUpdateErr.message);
      return null;
    }

    const { data: rowsWithImages } = await supabase
      .from('attempts')
      .select('id, omr_image_path')
      .eq('user_id', userId)
      .not('omr_image_path', 'is', null)
      .order('completed_at', { ascending: false })
      .limit(50);

    if (Array.isArray(rowsWithImages) && rowsWithImages.length > MAX_STORED_OMR_IMAGES_PER_USER) {
      const staleRows = rowsWithImages.slice(MAX_STORED_OMR_IMAGES_PER_USER);
      const stalePaths = staleRows
        .map((r) => r.omr_image_path)
        .filter((p): p is string => typeof p === 'string' && p.length > 0 && p !== storagePath);
      const staleIds = staleRows.map((r) => r.id).filter((id) => id !== attemptId);

      if (stalePaths.length > 0) {
        await supabase.storage.from(OMR_SCAN_BUCKET).remove(stalePaths);
      }
      if (staleIds.length > 0) {
        await supabase
          .from('attempts')
          .update({ omr_image_path: null })
          .in('id', staleIds)
          .eq('user_id', userId);
      }
    }

    return storagePath;
  } catch (err) {
    console.warn('[OMR] Lỗi nén hoặc dọn dẹp ảnh phiếu:', err);
    return null;
  }
}

interface RecentOmrAttemptMeta {
  id: string;
  quizId: string;
  fingerprint: string;
  completedAt: string;
}

function formatTfSelectionBadge(
  picked: TrueFalseSelectionTuple,
  isEnglish: boolean,
  subCount = picked.length || 4,
): string {
  const tLbl = isEnglish ? 'T' : 'Đ';
  const fLbl = isEnglish ? 'F' : 'S';
  return Array.from({ length: subCount }, (_, idx) => {
    const lbl = getTrueFalseSubLabel(idx);
    const val = picked[idx];
    return `${lbl})${val === true ? tLbl : val === false ? fLbl : '—'}`;
  }).join(' ');
}

function splitQuestionsForOmr(
  rawQuestions: Question[],
  quizContext?: Quiz | null,
): {
  orderedQuestions: Question[];
  mcqCount: number;
  tfCount: number;
  shortCount: number;
  tfStatementCounts: number[];
} {
  const isEnglish = quizContext
    ? isEnglishQuizContext({
        courseName: quizContext.course?.name,
        courseCode: quizContext.course?.code,
        title: quizContext.title,
      })
    : false;
  const ordered = orderQuestionsByPartAndShuffle(rawQuestions, false, { isEnglish });
  const mcq = ordered
    .filter((q) => isMcqQuestion(q))
    .slice(0, OMR_MAX_QUESTIONS);
  const tf = ordered
    .filter((q) => isTrueFalseQuestion(q))
    .slice(0, OMR_MAX_TF_QUESTIONS);
  const short = ordered
    .filter((q) => isShortAnswerQuestion(q))
    .slice(0, OMR_MAX_SHORT_QUESTIONS);
  const tfStatementCounts = tf.map((q) => Math.max(2, Math.min(10, q.options.length)));
  return {
    orderedQuestions: [...mcq, ...tf, ...short],
    mcqCount: mcq.length,
    tfCount: tf.length,
    shortCount: short.length,
    tfStatementCounts,
  };
}

function encodeTfTupleFingerprint(
  raw?: (boolean | null)[] | null,
  subCount?: number,
): string {
  const norm = normalizeTrueFalseSelection(raw, subCount);
  return norm.map((v) => (v === true ? 'T' : v === false ? 'F' : '-')).join('');
}

function buildOmrAnswerFingerprint(
  quizId: string,
  gradedQuestions: Question[],
  answersByQuestionNumber: Record<number, number | null>,
  tfAnswersByQuestionNumber: Record<number, TrueFalseSelectionTuple>,
  shortAnswersByQuestionNumber: Record<number, string> = {},
): string {
  return `${quizId}::${gradedQuestions
    .map((q, idx) => {
      const qNum = idx + 1;
      if (isTrueFalseQuestion(q)) {
        return `TF(${encodeTfTupleFingerprint(tfAnswersByQuestionNumber[qNum], q.options.length)})`;
      }
      if (isShortAnswerQuestion(q)) {
        const txt = (shortAnswersByQuestionNumber[qNum] ?? '').trim();
        return `SA(${txt || '-'})`;
      }
      const val = answersByQuestionNumber[qNum];
      return val === null || val === undefined ? '-' : String(val);
    })
    .join('')}`;
}

function buildFingerprintFromAnswerPairs(
  quizId: string,
  gradedQuestions: Question[],
  answerEntries: Array<{
    question_id: string;
    selected_index: number | null;
    tf_selected?: (boolean | null)[] | null;
    short_answer_text?: string | null;
  }>,
): string {
  const byQid = new Map(answerEntries.map((a) => [a.question_id, a]));
  return `${quizId}::${gradedQuestions
    .map((q) => {
      const entry = byQid.get(q.id);
      if (isTrueFalseQuestion(q)) {
        return `TF(${encodeTfTupleFingerprint(entry?.tf_selected, q.options.length)})`;
      }
      if (isShortAnswerQuestion(q)) {
        const txt = (entry?.short_answer_text ?? '').trim();
        return `SA(${txt || '-'})`;
      }
      const val = entry?.selected_index;
      return val === null || val === undefined ? '-' : String(val);
    })
    .join('')}`;
}

function readLocalOmrFingerprints(userId?: string): string[] {
  try {
    const raw = localStorage.getItem(`${OMR_FINGERPRINT_STORAGE_PREFIX}${userId || 'guest'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function rememberLocalOmrFingerprint(userId: string | undefined, fingerprint: string) {
  try {
    const existing = readLocalOmrFingerprints(userId);
    const next = [fingerprint, ...existing.filter((fp) => fp !== fingerprint)].slice(
      0,
      MAX_LOCAL_FINGERPRINTS,
    );
    localStorage.setItem(`${OMR_FINGERPRINT_STORAGE_PREFIX}${userId || 'guest'}`, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

function readRecentOmrAttempts(userId?: string): RecentOmrAttemptMeta[] {
  try {
    const raw = localStorage.getItem(`${OMR_RECENT_ATTEMPTS_PREFIX}${userId || 'guest'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - OMR_MERGE_WINDOW_MS;
    return parsed.filter(
      (x): x is RecentOmrAttemptMeta =>
        Boolean(x) &&
        typeof x.id === 'string' &&
        typeof x.quizId === 'string' &&
        typeof x.fingerprint === 'string' &&
        typeof x.completedAt === 'string' &&
        Date.parse(x.completedAt) >= cutoff,
    );
  } catch {
    return [];
  }
}

function writeRecentOmrAttempts(userId: string | undefined, items: RecentOmrAttemptMeta[]) {
  try {
    localStorage.setItem(
      `${OMR_RECENT_ATTEMPTS_PREFIX}${userId || 'guest'}`,
      JSON.stringify(items.slice(0, MAX_RECENT_OMR_ATTEMPTS)),
    );
  } catch {
    // Ignore storage quota or private mode errors
  }
}

function upsertRecentOmrAttempt(userId: string | undefined, entry: RecentOmrAttemptMeta) {
  const existing = readRecentOmrAttempts(userId);
  const next = [entry, ...existing.filter((item) => item.id !== entry.id)];
  writeRecentOmrAttempts(userId, next);
}

function removeRecentOmrAttempt(userId: string | undefined, attemptId: string) {
  const existing = readRecentOmrAttempts(userId);
  writeRecentOmrAttempts(
    userId,
    existing.filter((item) => item.id !== attemptId),
  );
}

function findRecentMergeableOmrAttempt(
  userId: string | undefined,
  quizId: string,
  currentFingerprint: string,
  excludeId?: string | null,
): RecentOmrAttemptMeta | null {
  const recent = readRecentOmrAttempts(userId);
  return (
    recent.find(
      (item) =>
        item.quizId === quizId &&
        item.fingerprint !== currentFingerprint &&
        (!excludeId || item.id !== excludeId),
    ) || null
  );
}

function getPassageRangeAtIndex(
  questions: Question[],
  index: number,
  trimmedPassage: string,
): { startNum: number; endNum: number } {
  let startIdx = index;
  while (startIdx > 0 && (questions[startIdx - 1].passage?.trim() || '') === trimmedPassage) {
    startIdx--;
  }
  let endIdx = index;
  while (
    endIdx + 1 < questions.length &&
    (questions[endIdx + 1].passage?.trim() || '') === trimmedPassage
  ) {
    endIdx++;
  }
  return { startNum: startIdx + 1, endNum: endIdx + 1 };
}

function formatPassageScope(startNum: number, endNum: number, isEnglish: boolean): string {
  if (isEnglish) {
    return startNum === endNum ? `Question ${startNum}` : `Questions ${startNum}–${endNum}`;
  }
  return startNum === endNum ? `dùng cho Câu ${startNum}` : `dùng cho Câu ${startNum} – Câu ${endNum}`;
}

export const OmrScanPage: React.FC = () => {
  const { quizId: paramQuizId } = useParams();
  const { user } = useAuth();

  // Quiz directory + active target quiz
  const [quizList, setQuizList] = useState<Quiz[]>([]);
  const [quizSearch, setQuizSearch] = useState('');
  const [showQuizPicker, setShowQuizPicker] = useState(false);

  const [selectedQuiz, setSelectedQuiz] = useState<Quiz | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loadingQuiz, setLoadingQuiz] = useState(false);
  const [quizLoadError, setQuizLoadError] = useState('');

  // Input & camera state
  const [inputMode, setInputMode] = useState<'upload' | 'camera'>('upload');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [liveQrDetected, setLiveQrDetected] = useState<{
    quizId: string;
    shareCode?: string;
    totalQuestions?: number;
  } | null>(null);
  const [scanningImage, setScanningImage] = useState(false);
  const [scanError, setScanError] = useState('');
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Scan verification state
  const [stage, setStage] = useState<'capture' | 'verify' | 'graded'>('capture');
  const [scanResult, setScanResult] = useState<OmrScanResult | null>(null);
  const [answersByQuestionNumber, setAnswersByQuestionNumber] = useState<Record<number, number | null>>({});
  const [tfAnswersByQuestionNumber, setTfAnswersByQuestionNumber] = useState<
    Record<number, TrueFalseSelectionTuple>
  >({});
  const [shortAnswersByQuestionNumber, setShortAnswersByQuestionNumber] = useState<
    Record<number, string>
  >({});
  const [resolvedAmbiguous, setResolvedAmbiguous] = useState<Record<number, boolean>>({});
  const [resolvedTfSub, setResolvedTfSub] = useState<Record<string, boolean>>({});
  const [resolvedShort, setResolvedShort] = useState<Record<number, boolean>>({});
  const [onlyAmbiguousFilter, setOnlyAmbiguousFilter] = useState(false);
  const [showOverlayBubbles, setShowOverlayBubbles] = useState(true);
  const [enableLocalRefinement, setEnableLocalRefinement] = useState(false);
  const [draggingCorner, setDraggingCorner] = useState<CornerKey | null>(null);

  // Graded & save state
  const [gradeFilter, setGradeFilter] = useState<'all' | 'wrong'>('all');
  const [savingAttempt, setSavingAttempt] = useState(false);
  const [attemptSaved, setAttemptSaved] = useState(false);
  const [attemptUpdated, setAttemptUpdated] = useState(false);
  const [attemptMerged, setAttemptMerged] = useState(false);
  const [duplicateSkipped, setDuplicateSkipped] = useState(false);
  const [mergeTargetAttemptId, setMergeTargetAttemptId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState('');
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportSent, setReportSent] = useState<Record<string, boolean>>({});

  // Quick print OMR sheet from selected quiz
  const [preparingPrint, setPreparingPrint] = useState(false);
  const [printQrUrl, setPrintQrUrl] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const liveQrTimerRef = useRef<number | null>(null);
  const savingAttemptRef = useRef(false);
  const savedAttemptIdRef = useRef<string | null>(null);
  const savedGuestAttemptIdRef = useRef<string | null>(null);
  const savedFingerprintRef = useRef<string | null>(null);
  const uploadedImagePathRef = useRef<string | null>(null);

  // Load quiz directory for manual picker fallback
  useEffect(() => {
    let active = true;
    async function loadDirectory() {
      const { data } = await supabase
        .from('quizzes')
        .select('*, course:courses(*), questions(count)')
        .order('is_official', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(120);
      if (!active || !data) return;
      const mapped = (data as Array<Quiz & { questions?: Array<{ count: number }> }>).map((q) => ({
        ...q,
        question_count: q.questions?.[0]?.count ?? 0,
      }));
      setQuizList(mapped);
    }
    void loadDirectory();
    return () => {
      active = false;
    };
  }, []);

  const fetchQuizAndQuestions = useCallback(
    async (targetQuizId: string): Promise<{ quiz: Quiz; questions: Question[] } | null> => {
      setLoadingQuiz(true);
      setQuizLoadError('');
      try {
        const [qRes, qsRes] = await Promise.all([
          supabase
            .from('quizzes')
            .select('*, course:courses(*), author:profiles!quizzes_author_id_fkey(id, full_name, student_class, faculty, school)')
            .eq('id', targetQuizId)
            .maybeSingle(),
          supabase.from('questions').select('*').eq('quiz_id', targetQuizId).order('order_index'),
        ]);

        if (qRes.error || !qRes.data) {
          setQuizLoadError('Không tìm thấy bộ đề tương ứng với mã QR hoặc lựa chọn này.');
          return null;
        }
        const loadedQuiz = qRes.data as Quiz;
        const loadedQuestions = (qsRes.data as Question[]) ?? [];
        setSelectedQuiz(loadedQuiz);
        setQuestions(loadedQuestions);
        setPrintQrUrl('');
        return { quiz: loadedQuiz, questions: loadedQuestions };
      } catch {
        setQuizLoadError('Không thể tải dữ liệu bộ đề. Vui lòng thử lại.');
        return null;
      } finally {
        setLoadingQuiz(false);
      }
    },
    [],
  );

  // Preload quiz if navigated from QuizPage (`/omr/:quizId`)
  useEffect(() => {
    if (!paramQuizId) return;
    void fetchQuizAndQuestions(paramQuizId);
  }, [paramQuizId, fetchQuizAndQuestions]);

  // Stop camera cleanly on unmount or mode switch
  const stopCamera = useCallback(() => {
    if (liveQrTimerRef.current !== null) {
      window.clearInterval(liveQrTimerRef.current);
      liveQrTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const startCamera = async () => {
    setCameraError('');
    setLiveQrDetected(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Trình duyệt không hỗ trợ truy cập Camera. Vui lòng dùng tính năng Tải ảnh lên.');
      return;
    }
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setInputMode('camera');

      window.requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });

      // Live QR pre-detection every 400ms while framing camera
      liveQrTimerRef.current = window.setInterval(() => {
        const video = videoRef.current;
        if (!video || video.readyState < 2 || video.videoWidth === 0) return;
        const qrHit = scanQrFromSource(video);
        if (qrHit?.payload) {
          setLiveQrDetected({
            quizId: qrHit.payload.quizId,
            shareCode: qrHit.payload.shareCode,
            totalQuestions: qrHit.payload.totalQuestions,
          });
        }
      }, 420);
    } catch (err) {
      setCameraActive(false);
      setCameraError(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Bạn chưa cấp quyền Camera. Hãy cho phép quyền camera hoặc dùng Tải ảnh lên.'
          : 'Không thể mở Camera thiết bị. Bạn có thể chụp ảnh rồi tải lên.',
      );
    }
  };

  const applyScanResultState = useCallback((result: OmrScanResult) => {
    setScanResult(result);
    const initialAnswers: Record<number, number | null> = {};
    for (const q of result.questions) {
      initialAnswers[q.questionNumber] = q.selectedIndex;
    }
    const initialTfAnswers: Record<number, TrueFalseSelectionTuple> = {};
    for (const tfQ of result.tfQuestions || []) {
      initialTfAnswers[tfQ.questionNumber] = tfQ.subItems.map(
        (s) => s.selectedValue,
      ) as TrueFalseSelectionTuple;
    }
    const initialShortAnswers: Record<number, string> = {};
    for (const saQ of result.shortQuestions || []) {
      initialShortAnswers[saQ.questionNumber] = saQ.value;
    }
    setAnswersByQuestionNumber(initialAnswers);
    setTfAnswersByQuestionNumber(initialTfAnswers);
    setShortAnswersByQuestionNumber(initialShortAnswers);
    setResolvedAmbiguous({});
    setResolvedTfSub({});
    setResolvedShort({});
    setOnlyAmbiguousFilter(false);
    setAttemptSaved(false);
    setAttemptUpdated(false);
    setAttemptMerged(false);
    setDuplicateSkipped(false);
    setMergeTargetAttemptId(null);
    savedAttemptIdRef.current = null;
    savedGuestAttemptIdRef.current = null;
    savedFingerprintRef.current = null;
    uploadedImagePathRef.current = null;
    setSaveError('');
    setStage('verify');
  }, []);

  const processCapturedSource = async (
    source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
  ) => {
    setScanningImage(true);
    setScanError('');
    try {
      const currentSplit =
        questions.length > 0 ? splitQuestionsForOmr(questions, selectedQuiz) : null;
      const fallbackCount = questions.length > 0 ? questions.length : 40;
      const initialScan = runFullOmrScan({
        source,
        fallbackTotalQuestions: fallbackCount,
        knownTotalQuestions: currentSplit ? currentSplit.orderedQuestions.length : undefined,
        knownMcqCount: currentSplit ? currentSplit.mcqCount : undefined,
        knownTfCount: currentSplit ? currentSplit.tfCount : undefined,
        knownShortCount: currentSplit ? currentSplit.shortCount : undefined,
        knownTfStatementCounts: currentSplit ? currentSplit.tfStatementCounts : undefined,
        enableLocalRefinement,
      });

      let activeQuiz = selectedQuiz;
      let activeQuestions = questions;

      // If QR decoded a quizId, auto-load that quiz (unless already loaded)
      if (initialScan.qrPayload?.quizId) {
        if (!activeQuiz || activeQuiz.id !== initialScan.qrPayload.quizId) {
          const loaded = await fetchQuizAndQuestions(initialScan.qrPayload.quizId);
          if (loaded) {
            activeQuiz = loaded.quiz;
            activeQuestions = loaded.questions;
          }
        }
        // Re-grade quickly if true question breakdown or TF statement counts differ from detected layout
        const exactSplit =
          activeQuestions.length > 0
            ? splitQuestionsForOmr(activeQuestions, activeQuiz)
            : null;
        const exactMcq = exactSplit
          ? exactSplit.mcqCount
          : initialScan.qrPayload.mcqCount ?? initialScan.detectedMcqCount;
        const exactTf = exactSplit
          ? exactSplit.tfCount
          : initialScan.qrPayload.tfCount ?? initialScan.detectedTfCount;
        const exactShort = exactSplit
          ? exactSplit.shortCount
          : initialScan.qrPayload.shortCount ?? initialScan.detectedShortCount;
        const exactTfCounts = exactSplit
          ? exactSplit.tfStatementCounts
          : initialScan.qrPayload.tfStatementCounts ?? initialScan.detectedTfStatementCounts;
        const exactTotal = exactMcq + exactTf + exactShort;

        const sameTfCounts =
          exactTfCounts.length === initialScan.detectedTfStatementCounts.length &&
          exactTfCounts.every((v, idx) => v === initialScan.detectedTfStatementCounts[idx]);

        if (
          exactMcq !== initialScan.detectedMcqCount ||
          exactTf !== initialScan.detectedTfCount ||
          exactShort !== initialScan.detectedShortCount ||
          !sameTfCounts
        ) {
          const regraded = gradeOrientedOmrCanvas({
            orientedCanvas: initialScan.orientedCanvas,
            corners: initialScan.corners,
            totalQuestions: exactTotal,
            mcqCount: exactMcq,
            tfCount: exactTf,
            shortCount: exactShort,
            tfStatementCounts: exactTfCounts,
            qrPayload: initialScan.qrPayload,
            rotationAppliedDeg: initialScan.rotationAppliedDeg,
            autoDetectedCorners: initialScan.autoDetectedCorners,
            enableLocalRefinement,
          });
          applyScanResultState(regraded);
          return;
        }
      } else if (!activeQuiz) {
        // No QR found and no preselected quiz -> prompt user to pick quiz in verify screen
        setShowQuizPicker(true);
      }

      applyScanResultState(initialScan);
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : 'Không thể phân tích ảnh phiếu OMR. Hãy thử chụp rõ nét và đủ sáng hơn.',
      );
    } finally {
      setScanningImage(false);
    }
  };

  const handleCaptureCameraFrame = async () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;

    const snap = document.createElement('canvas');
    snap.width = video.videoWidth;
    snap.height = video.videoHeight;
    const ctx = snap.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, snap.width, snap.height);

    stopCamera();
    await processCapturedSource(snap);
  };

  const handleImageFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setScanError('Vui lòng chọn tệp ảnh (.jpg, .png, .webp...).');
      return;
    }
    try {
      const img = await loadImageFile(file);
      await processCapturedSource(img);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Không thể đọc tệp ảnh.');
    }
  };

  // Re-run grading immediately when user selects a manual quiz fallback or adjusts 4 corners
  const regradeWithManualQuiz = async (quiz: Quiz) => {
    setShowQuizPicker(false);
    const loaded = await fetchQuizAndQuestions(quiz.id);
    if (!loaded || !scanResult) return;

    const split = splitQuestionsForOmr(loaded.questions, loaded.quiz);
    const updated = gradeOrientedOmrCanvas({
      orientedCanvas: scanResult.orientedCanvas,
      corners: scanResult.corners,
      totalQuestions: split.orderedQuestions.length || 40,
      mcqCount: split.orderedQuestions.length > 0 ? split.mcqCount : 40,
      tfCount: split.orderedQuestions.length > 0 ? split.tfCount : 0,
      shortCount: split.orderedQuestions.length > 0 ? split.shortCount : 0,
      tfStatementCounts:
        split.orderedQuestions.length > 0 ? split.tfStatementCounts : undefined,
      qrPayload: scanResult.qrPayload,
      rotationAppliedDeg: scanResult.rotationAppliedDeg,
      autoDetectedCorners: scanResult.autoDetectedCorners,
      enableLocalRefinement,
    });
    applyScanResultState(updated);
  };

  const regradeCorners = useCallback(
    (nextCorners: OmrMarkerQuad, overrideLocalRefinement?: boolean) => {
      if (!scanResult) return;
      const split =
        questions.length > 0 ? splitQuestionsForOmr(questions, selectedQuiz) : null;
      const targetMcq = split
        ? split.mcqCount
        : scanResult.qrPayload?.mcqCount ?? scanResult.detectedMcqCount;
      const targetTf = split
        ? split.tfCount
        : scanResult.qrPayload?.tfCount ?? scanResult.detectedTfCount;
      const targetShort = split
        ? split.shortCount
        : scanResult.qrPayload?.shortCount ?? scanResult.detectedShortCount;
      const targetTfCounts = split
        ? split.tfStatementCounts
        : scanResult.qrPayload?.tfStatementCounts ?? scanResult.detectedTfStatementCounts;
      const hasKnownTotals = targetMcq + targetTf + targetShort > 0;
      const totalCount = hasKnownTotals
        ? targetMcq + targetTf + targetShort
        : scanResult.qrPayload?.totalQuestions || scanResult.detectedLayoutQuestions || 40;
      const useLocal =
        overrideLocalRefinement !== undefined ? overrideLocalRefinement : enableLocalRefinement;
      try {
        const updated = gradeOrientedOmrCanvas({
          orientedCanvas: scanResult.orientedCanvas,
          corners: nextCorners,
          totalQuestions: totalCount,
          mcqCount: hasKnownTotals ? targetMcq : undefined,
          tfCount: hasKnownTotals ? targetTf : undefined,
          shortCount: hasKnownTotals ? targetShort : undefined,
          tfStatementCounts: targetTf > 0 ? targetTfCounts : undefined,
          qrPayload: scanResult.qrPayload,
          rotationAppliedDeg: scanResult.rotationAppliedDeg,
          autoDetectedCorners:
            overrideLocalRefinement !== undefined ? scanResult.autoDetectedCorners : false,
          enableLocalRefinement: useLocal,
        });
        setScanResult(updated);
        const nextAns: Record<number, number | null> = {};
        for (const q of updated.questions) {
          nextAns[q.questionNumber] = q.selectedIndex;
        }
        const nextTfAns: Record<number, TrueFalseSelectionTuple> = {};
        for (const tfQ of updated.tfQuestions || []) {
          nextTfAns[tfQ.questionNumber] = tfQ.subItems.map(
            (s) => s.selectedValue,
          ) as TrueFalseSelectionTuple;
        }
        const nextShortAns: Record<number, string> = {};
        for (const saQ of updated.shortQuestions || []) {
          nextShortAns[saQ.questionNumber] = saQ.value;
        }
        setAnswersByQuestionNumber(nextAns);
        setTfAnswersByQuestionNumber(nextTfAns);
        setShortAnswersByQuestionNumber(nextShortAns);
        setResolvedAmbiguous({});
        setResolvedTfSub({});
        setResolvedShort({});
      } catch {
        // Ignore degenerate corner placement while dragging
      }
    },
    [scanResult, questions, selectedQuiz, enableLocalRefinement],
  );

  // Render interactive preview canvas (oriented paper + quad frame + detected bubbles)
  useEffect(() => {
    if (stage !== 'verify' || !scanResult || !previewCanvasRef.current) return;
    const canvas = previewCanvasRef.current;
    canvas.width = scanResult.imageWidth;
    canvas.height = scanResult.imageHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(scanResult.orientedCanvas, 0, 0);

    const { tl, tr, br, bl } = scanResult.corners;

    // Draw outer calibration quad
    ctx.save();
    ctx.strokeStyle = scanResult.autoDetectedCorners ? '#10b981' : '#f59e0b';
    ctx.lineWidth = Math.max(2.5, scanResult.imageWidth * 0.0028);
    ctx.beginPath();
    ctx.moveTo(tl.x, tl.y);
    ctx.lineTo(tr.x, tr.y);
    ctx.lineTo(br.x, br.y);
    ctx.lineTo(bl.x, bl.y);
    ctx.closePath();
    ctx.stroke();

    // Draw bubbles overlay
    if (showOverlayBubbles) {
      for (const q of scanResult.questions) {
        const effectiveSelected = answersByQuestionNumber[q.questionNumber];
        const isAmbiguous = q.status === 'ambiguous' && !resolvedAmbiguous[q.questionNumber];

        q.bubbleCenters.forEach((pt, optIdx) => {
          const isChosen = effectiveSelected === optIdx;
          const r = Math.max(6, q.bubblePixelRadius * 1.05);

          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);

          if (isChosen) {
            ctx.fillStyle = isAmbiguous ? 'rgba(245, 158, 11, 0.35)' : 'rgba(16, 185, 129, 0.32)';
            ctx.fill();
            ctx.strokeStyle = isAmbiguous ? '#d97706' : '#059669';
            ctx.lineWidth = Math.max(2.2, scanResult.imageWidth * 0.0025);
            ctx.stroke();
          } else if (isAmbiguous && q.scores[optIdx] >= 0.16) {
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = Math.max(1.8, scanResult.imageWidth * 0.0018);
            ctx.setLineDash([4, 3]);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        });
      }
      for (const tfQ of scanResult.tfQuestions || []) {
        const chosenTuple = tfAnswersByQuestionNumber[tfQ.questionNumber];
        tfQ.subItems.forEach((sub) => {
          const subVal = chosenTuple ? chosenTuple[sub.subIndex] : sub.selectedValue;
          const isAmbig =
            sub.status === 'ambiguous' && !resolvedTfSub[`${tfQ.questionNumber}-${sub.subIndex}`];

          sub.bubbleCenters.forEach((pt, optIdx) => {
            const optBool = optIdx === 0;
            const isChosen = subVal === optBool;
            const r = Math.max(6, sub.bubblePixelRadius * 1.05);

            ctx.beginPath();
            ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);

            if (isChosen) {
              ctx.fillStyle = isAmbig ? 'rgba(245, 158, 11, 0.35)' : 'rgba(16, 185, 129, 0.32)';
              ctx.fill();
              ctx.strokeStyle = isAmbig ? '#d97706' : '#059669';
              ctx.lineWidth = Math.max(2.2, scanResult.imageWidth * 0.0025);
              ctx.stroke();
            } else if (isAmbig && sub.scores[optIdx] >= 0.15) {
              ctx.strokeStyle = '#f59e0b';
              ctx.lineWidth = Math.max(1.8, scanResult.imageWidth * 0.0018);
              ctx.setLineDash([4, 3]);
              ctx.stroke();
              ctx.setLineDash([]);
            }
          });
        });
      }
      for (const saQ of scanResult.shortQuestions || []) {
        const isQAmbiguous = saQ.hasAmbiguous && !resolvedShort[saQ.questionNumber];
        saQ.columns.forEach((col) => {
          const colAmbig = isQAmbiguous && (col.status === 'ambiguous' || saQ.skippedMiddleCols.includes(col.colIndex));
          const r = Math.max(4, col.bubblePixelRadius * 1.05);
          col.bubbleCenters.forEach((bInfo, idx) => {
            const pt = bInfo.point;
            const isChosen = col.selectedRowIndex === bInfo.rowIndex && col.status !== 'blank';
            const bScore = col.scores[idx]?.score ?? 0;

            ctx.beginPath();
            ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);

            if (isChosen) {
              ctx.fillStyle = colAmbig || isQAmbiguous ? 'rgba(245, 158, 11, 0.35)' : 'rgba(16, 185, 129, 0.32)';
              ctx.fill();
              ctx.strokeStyle = colAmbig || isQAmbiguous ? '#d97706' : '#059669';
              ctx.lineWidth = Math.max(2, scanResult.imageWidth * 0.0022);
              ctx.stroke();
            } else if (colAmbig && bScore >= 0.15) {
              ctx.strokeStyle = '#f59e0b';
              ctx.lineWidth = Math.max(1.6, scanResult.imageWidth * 0.0016);
              ctx.setLineDash([4, 3]);
              ctx.stroke();
              ctx.setLineDash([]);
            }
          });
        });
      }
    }

    // Draw 4 draggable corner handles
    const handleRadius = Math.max(11, scanResult.imageWidth * 0.013);
    (Object.keys(scanResult.corners) as CornerKey[]).forEach((key) => {
      const pt = scanResult.corners[key];
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, handleRadius, 0, Math.PI * 2);
      ctx.fillStyle = draggingCorner === key ? '#4f46e5' : 'rgba(15, 23, 42, 0.78)';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.round(handleRadius * 0.85)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(CORNER_LABELS[key], pt.x, pt.y + 0.5);
    });
    ctx.restore();
  }, [
    stage,
    scanResult,
    answersByQuestionNumber,
    tfAnswersByQuestionNumber,
    shortAnswersByQuestionNumber,
    resolvedAmbiguous,
    resolvedTfSub,
    resolvedShort,
    showOverlayBubbles,
    draggingCorner,
  ]);

  // Pointer handlers for manual corner handle dragging
  const clientPointToImagePoint = (clientX: number, clientY: number): OmrPoint | null => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !scanResult) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * scanResult.imageWidth,
      y: ((clientY - rect.top) / rect.height) * scanResult.imageHeight,
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!scanResult) return;
    const pt = clientPointToImagePoint(e.clientX, e.clientY);
    if (!pt) return;

    const hitRadius = Math.max(28, scanResult.imageWidth * 0.04);
    let closestKey: CornerKey | null = null;
    let closestDist = hitRadius;
    (Object.keys(scanResult.corners) as CornerKey[]).forEach((k) => {
      const d = Math.hypot(pt.x - scanResult.corners[k].x, pt.y - scanResult.corners[k].y);
      if (d < closestDist) {
        closestDist = d;
        closestKey = k;
      }
    });

    if (closestKey) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraggingCorner(closestKey);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingCorner || !scanResult) return;
    const pt = clientPointToImagePoint(e.clientX, e.clientY);
    if (!pt) return;

    const clampedPt: OmrPoint = {
      x: Math.max(0, Math.min(scanResult.imageWidth, pt.x)),
      y: Math.max(0, Math.min(scanResult.imageHeight, pt.y)),
    };
    const nextCorners: OmrMarkerQuad = {
      ...scanResult.corners,
      [draggingCorner]: clampedPt,
    };
    setScanResult((prev) => (prev ? { ...prev, corners: nextCorners, autoDetectedCorners: false } : null));
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingCorner || !scanResult) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const finalCorners = scanResult.corners;
    setDraggingCorner(null);
    regradeCorners(finalCorners);
  };

  const handleManualSelectAnswer = (qNum: number, optIdx: number | null) => {
    setAnswersByQuestionNumber((prev) => ({
      ...prev,
      [qNum]: prev[qNum] === optIdx ? null : optIdx,
    }));
    setResolvedAmbiguous((prev) => ({ ...prev, [qNum]: true }));
  };

  const handleManualSelectTfAnswer = (
    qNum: number,
    subIdx: number,
    nextVal: boolean | null,
  ) => {
    const matchedSubCount =
      scanResult?.tfQuestions?.find((t) => t.questionNumber === qNum)?.subItems.length ??
      gradedQuestions[qNum - 1]?.options.length ??
      Math.max(4, subIdx + 1);
    setTfAnswersByQuestionNumber((prev) => {
      const current = prev[qNum]
        ? normalizeTrueFalseSelection(prev[qNum], matchedSubCount)
        : createEmptyTrueFalseSelection(matchedSubCount);
      current[subIdx] = current[subIdx] === nextVal ? null : nextVal;
      return { ...prev, [qNum]: current };
    });
    setResolvedTfSub((prev) => ({ ...prev, [`${qNum}-${subIdx}`]: true }));
  };

  const handleManualChangeShortAnswer = (qNum: number, rawValue: string) => {
    setShortAnswersByQuestionNumber((prev) => ({ ...prev, [qNum]: rawValue }));
    setResolvedShort((prev) => ({ ...prev, [qNum]: true }));
  };

  // Ordered OMR questions matching printOrderedQuestions (Part I MCQ -> Part II TF -> Part III Short Answer)
  const omrSplit = useMemo(
    () => splitQuestionsForOmr(questions, selectedQuiz),
    [questions, selectedQuiz],
  );
  const gradedQuestions = omrSplit.orderedQuestions;
  const omrShortWarnings = useMemo(
    () => getOmrShortAnswerWarnings(gradedQuestions),
    [gradedQuestions],
  );

  const unresolvedAmbiguousCount = useMemo(() => {
    if (!scanResult) return 0;
    const mcqAmbig = scanResult.questions.filter(
      (q) => q.status === 'ambiguous' && !resolvedAmbiguous[q.questionNumber],
    ).length;
    const tfAmbig = (scanResult.tfQuestions || []).reduce(
      (sum, tfQ) =>
        sum +
        tfQ.subItems.filter(
          (sub) =>
            sub.status === 'ambiguous' && !resolvedTfSub[`${tfQ.questionNumber}-${sub.subIndex}`],
        ).length,
      0,
    );
    const shortAmbig = (scanResult.shortQuestions || []).filter(
      (saQ) => saQ.hasAmbiguous && !resolvedShort[saQ.questionNumber],
    ).length;
    return mcqAmbig + tfAmbig + shortAmbig;
  }, [scanResult, resolvedAmbiguous, resolvedTfSub, resolvedShort]);

  const isEducationPsychQuiz = useMemo(
    () =>
      isEducationPsychCourseContext({
        courseCode: selectedQuiz?.course?.code,
        courseName: selectedQuiz?.course?.name,
        title: selectedQuiz?.title,
      }),
    [selectedQuiz],
  );

  const gradingSummary = useMemo(() => {
    const mcqById: Record<string, number | undefined> = {};
    const tfById: Record<string, TrueFalseSelectionTuple | undefined> = {};
    const shortById: Record<string, string | undefined> = {};
    let wrong = 0;
    let blank = 0;

    gradedQuestions.forEach((q, idx) => {
      const qNum = idx + 1;
      if (isTrueFalseQuestion(q)) {
        const tfSel = normalizeTrueFalseSelection(tfAnswersByQuestionNumber[qNum], q.options.length);
        tfById[q.id] = tfSel;
        const ev = evaluateQuestionResult(
          q,
          { tfSelected: tfSel },
          { isEducationPsych: isEducationPsychQuiz },
        );
        if (!ev.isAnsweredAny) blank++;
        else if (!ev.isFullyCorrect) wrong++;
      } else if (isShortAnswerQuestion(q)) {
        const rawText = (shortAnswersByQuestionNumber[qNum] ?? '').trim();
        if (rawText) shortById[q.id] = rawText;
        const ev = evaluateQuestionResult(
          q,
          { shortAnswerText: rawText || null },
          { isEducationPsych: isEducationPsychQuiz },
        );
        if (!ev.isAnsweredAny) blank++;
        else if (!ev.isFullyCorrect) wrong++;
      } else {
        const picked = answersByQuestionNumber[qNum] ?? null;
        if (picked !== null && picked !== undefined) mcqById[q.id] = picked;
        const ev = evaluateQuestionResult(q, { selectedIndex: picked });
        if (!ev.isAnsweredAny) blank++;
        else if (!ev.isFullyCorrect) wrong++;
      }
    });

    const session = summarizeSessionResults(gradedQuestions, mcqById, tfById, {
      isEducationPsych: isEducationPsychQuiz,
      shortAnswers: shortById,
    });
    return {
      ...session,
      total: gradedQuestions.length,
      correct: session.fullCorrectCount,
      wrong,
      blank,
      scoreOutOf10: session.scoreOutOf10,
    };
  }, [
    gradedQuestions,
    answersByQuestionNumber,
    tfAnswersByQuestionNumber,
    shortAnswersByQuestionNumber,
    isEducationPsychQuiz,
  ]);

  useEffect(() => {
    if (stage !== 'graded' || gradingSummary.scoreOutOf10 < 8.5) return;
    const stop = launchCelebrationFireworks();
    return () => stop();
  }, [stage, gradingSummary.scoreOutOf10]);

  const handleSaveAttemptToCloud = async (options?: { forceNew?: boolean }) => {
    const forceNew = Boolean(options?.forceNew);
    if (!selectedQuiz || gradedQuestions.length === 0 || savingAttemptRef.current) {
      return;
    }

    const currentFingerprint = buildOmrAnswerFingerprint(
      selectedQuiz.id,
      gradedQuestions,
      answersByQuestionNumber,
      tfAnswersByQuestionNumber,
      shortAnswersByQuestionNumber,
    );

    if (forceNew) {
      savedAttemptIdRef.current = null;
      savedGuestAttemptIdRef.current = null;
      savedFingerprintRef.current = null;
      uploadedImagePathRef.current = null;
    } else if (savedFingerprintRef.current === currentFingerprint) {
      // Exact same scan & answers already persisted cleanly
      if (user ? savedAttemptIdRef.current : savedGuestAttemptIdRef.current) {
        setDuplicateSkipped(false);
        setAttemptSaved(true);
        return;
      }
    }

    const estimatedSeconds = Math.max(60, (selectedQuiz.time_limit_minutes || 20) * 60);
    setSaveError('');
    setDuplicateSkipped(false);
    setAttemptMerged(false);

    if (user) {
      savingAttemptRef.current = true;
      setSavingAttempt(true);
      try {
        // Dedup guard only on brand-new scan saves (not when editing/updating the current scan)
        if (!savedAttemptIdRef.current && !forceNew) {
          let isDuplicate = readLocalOmrFingerprints(user.id).includes(currentFingerprint);
          if (!isDuplicate) {
            const { data: recentAttempts } = await supabase
              .from('attempts')
              .select('id, attempt_answers(question_id, selected_index, tf_selected, short_answer_text)')
              .eq('user_id', user.id)
              .eq('quiz_id', selectedQuiz.id)
              .order('completed_at', { ascending: false })
              .limit(3);

            if (Array.isArray(recentAttempts)) {
              for (const row of recentAttempts) {
                const rowAnswers = Array.isArray(row.attempt_answers) ? row.attempt_answers : [];
                if (
                  buildFingerprintFromAnswerPairs(selectedQuiz.id, gradedQuestions, rowAnswers) ===
                  currentFingerprint
                ) {
                  isDuplicate = true;
                  rememberLocalOmrFingerprint(user.id, currentFingerprint);
                  break;
                }
              }
            }
          }

          if (isDuplicate) {
            setDuplicateSkipped(true);
            setAttemptSaved(false);
            setMergeTargetAttemptId(null);
            return;
          }
        }

        const hasCompletedSaveOnScan = Boolean(
          savedAttemptIdRef.current && savedFingerprintRef.current !== null,
        );
        const nowIso = new Date().toISOString();
        let attemptId = savedAttemptIdRef.current;

        if (attemptId) {
          const { error: updateErr } = await supabase
            .from('attempts')
            .update({
              score: gradingSummary.scoreOutOf10,
              correct_count: gradingSummary.correct,
              total_questions: gradedQuestions.length,
              completed_at: nowIso,
            })
            .eq('id', attemptId)
            .eq('user_id', user.id);

          if (updateErr) {
            setSaveError(`Không thể cập nhật điểm bài làm: ${updateErr.message}`);
            return;
          }

          const { error: delErr } = await supabase
            .from('attempt_answers')
            .delete()
            .eq('attempt_id', attemptId);

          if (delErr) {
            setSaveError(`Không thể cập nhật chi tiết câu trả lời: ${delErr.message}`);
            return;
          }
        } else {
          const { data: attemptRow, error: aErr } = await supabase
            .from('attempts')
            .insert({
              quiz_id: selectedQuiz.id,
              user_id: user.id,
              mode: 'study',
              score: gradingSummary.scoreOutOf10,
              correct_count: gradingSummary.correct,
              total_questions: gradedQuestions.length,
              duration_seconds: estimatedSeconds,
              tab_switch_count: 0,
            })
            .select('*')
            .single();

          if (aErr || !attemptRow) {
            setSaveError(aErr?.message || 'Không thể lưu lượt làm bài lúc này.');
            return;
          }
          attemptId = attemptRow.id;
          savedAttemptIdRef.current = attemptId;
        }

        const answerRows = gradedQuestions.map((q, idx) => {
          const qNum = idx + 1;
          if (isTrueFalseQuestion(q)) {
            const tfSelected = normalizeTrueFalseSelection(
              tfAnswersByQuestionNumber[qNum],
              q.options.length,
            );
            const evalRes = evaluateQuestionResult(
              q,
              { tfSelected },
              { isEducationPsych: isEducationPsychQuiz },
            );
            return {
              attempt_id: attemptId!,
              question_id: q.id,
              selected_index: null,
              tf_selected: tfSelected,
              short_answer_text: null,
              earned_ratio: evalRes.earnedRatio,
              is_correct: evalRes.isFullyCorrect,
            };
          }
          if (isShortAnswerQuestion(q)) {
            const rawText = (shortAnswersByQuestionNumber[qNum] ?? '').trim();
            const evalRes = evaluateQuestionResult(
              q,
              { shortAnswerText: rawText || null },
              { isEducationPsych: isEducationPsychQuiz },
            );
            return {
              attempt_id: attemptId!,
              question_id: q.id,
              selected_index: null,
              tf_selected: null,
              short_answer_text: rawText || null,
              earned_ratio: evalRes.earnedRatio,
              is_correct: evalRes.isFullyCorrect,
            };
          }
          const selected = answersByQuestionNumber[qNum] ?? null;
          const evalRes = evaluateQuestionResult(q, { selectedIndex: selected });
          return {
            attempt_id: attemptId!,
            question_id: q.id,
            selected_index: selected,
            tf_selected: null,
            short_answer_text: null,
            earned_ratio: evalRes.earnedRatio,
            is_correct: evalRes.isFullyCorrect,
          };
        });
        const { error: ansErr } = await supabase.from('attempt_answers').insert(answerRows);
        if (ansErr) {
          setSaveError(
            `Không thể ghi chi tiết câu trả lời vào Ngân hàng câu sai: ${ansErr.message}`,
          );
          return;
        }

        try {
          await syncUserWrongBankBatch({
            userId: user.id,
            mode: 'omr',
            entries: answerRows.map((row) => ({
              questionId: row.question_id,
              quizId: selectedQuiz.id,
              isCorrect: row.is_correct,
              isAnswered: true,
            })),
          });
        } catch (wbErr) {
          console.warn('[OMR] Không thể đồng bộ wrong_bank:', wbErr);
        }

        if (!hasCompletedSaveOnScan && !forceNew) {
          const mergeCandidate = findRecentMergeableOmrAttempt(
            user.id,
            selectedQuiz.id,
            currentFingerprint,
            attemptId,
          );
          if (mergeCandidate) {
            const { data: existingTarget } = await supabase
              .from('attempts')
              .select('id')
              .eq('id', mergeCandidate.id)
              .eq('user_id', user.id)
              .maybeSingle();

            if (existingTarget?.id) {
              setMergeTargetAttemptId(existingTarget.id);
            } else {
              removeRecentOmrAttempt(user.id, mergeCandidate.id);
              setMergeTargetAttemptId(null);
            }
          } else {
            setMergeTargetAttemptId(null);
          }
        }

        upsertRecentOmrAttempt(user.id, {
          id: attemptId!,
          quizId: selectedQuiz.id,
          fingerprint: currentFingerprint,
          completedAt: nowIso,
        });
        if (scanResult?.orientedCanvas && !uploadedImagePathRef.current) {
          const uploadedPath = await uploadAndPruneOmrScanImage({
            userId: user.id,
            attemptId: attemptId!,
            orientedCanvas: scanResult.orientedCanvas,
          });
          if (uploadedPath) {
            uploadedImagePathRef.current = uploadedPath;
          }
        }
        savedFingerprintRef.current = currentFingerprint;
        rememberLocalOmrFingerprint(user.id, currentFingerprint);
        invalidateCache('leaderboard:');
        invalidateCache('dashboard:');
        setAttemptUpdated(hasCompletedSaveOnScan);
        setAttemptSaved(true);
      } catch {
        setSaveError('Lỗi kết nối khi lưu vào lịch sử & Ngân hàng câu sai.');
      } finally {
        savingAttemptRef.current = false;
        setSavingAttempt(false);
      }
    } else {
      savingAttemptRef.current = true;
      try {
        if (!savedGuestAttemptIdRef.current && !forceNew) {
          const hasLocalDup = readLocalOmrFingerprints(undefined).includes(currentFingerprint);
          const hasGuestStoreDup =
            !hasLocalDup &&
            getGuestAttempts()
              .filter((a) => a.quiz_id === selectedQuiz.id)
              .slice(0, 5)
              .some(
                (a) =>
                  buildFingerprintFromAnswerPairs(selectedQuiz.id, gradedQuestions, a.answers) ===
                  currentFingerprint,
              );

          if (hasLocalDup || hasGuestStoreDup) {
            rememberLocalOmrFingerprint(undefined, currentFingerprint);
            setDuplicateSkipped(true);
            setAttemptSaved(false);
            setMergeTargetAttemptId(null);
            return;
          }
        }

        const isUpdatingExisting = Boolean(savedGuestAttemptIdRef.current);
        const mergeCandidate =
          !isUpdatingExisting && !forceNew
            ? findRecentMergeableOmrAttempt(undefined, selectedQuiz.id, currentFingerprint)
            : null;
        const guestTargetValid =
          mergeCandidate && getGuestAttempts().some((a) => a.id === mergeCandidate.id);

        const nowIso = new Date().toISOString();
        const saved = saveGuestAttempt(
          {
            id: savedGuestAttemptIdRef.current || undefined,
            completed_at: nowIso,
            quiz_id: selectedQuiz.id,
            quiz_title: selectedQuiz.title,
            course_id: selectedQuiz.course?.id ?? selectedQuiz.course_id ?? null,
            course_code: selectedQuiz.course?.code,
            course_name: selectedQuiz.course?.name || 'Khác',
            course_category: selectedQuiz.course?.category,
            mode: 'study',
            score: gradingSummary.scoreOutOf10,
            correct_count: gradingSummary.correct,
            total_questions: gradedQuestions.length,
            duration_seconds: estimatedSeconds,
            tab_switch_count: 0,
            answers: gradedQuestions.map((q, idx) => {
              const qNum = idx + 1;
              if (isTrueFalseQuestion(q)) {
                const tfSelected = normalizeTrueFalseSelection(
                  tfAnswersByQuestionNumber[qNum],
                  q.options.length,
                );
                const evalRes = evaluateQuestionResult(
                  q,
                  { tfSelected },
                  { isEducationPsych: isEducationPsychQuiz },
                );
                return {
                  question_id: q.id,
                  selected_index: null,
                  tf_selected: tfSelected,
                  short_answer_text: null,
                  earned_ratio: evalRes.earnedRatio,
                  is_correct: evalRes.isFullyCorrect,
                };
              }
              if (isShortAnswerQuestion(q)) {
                const rawText = (shortAnswersByQuestionNumber[qNum] ?? '').trim();
                const evalRes = evaluateQuestionResult(
                  q,
                  { shortAnswerText: rawText || null },
                  { isEducationPsych: isEducationPsychQuiz },
                );
                return {
                  question_id: q.id,
                  selected_index: null,
                  tf_selected: null,
                  short_answer_text: rawText || null,
                  earned_ratio: evalRes.earnedRatio,
                  is_correct: evalRes.isFullyCorrect,
                };
              }
              const selected = answersByQuestionNumber[qNum] ?? null;
              const evalRes = evaluateQuestionResult(q, { selectedIndex: selected });
              return {
                question_id: q.id,
                selected_index: selected,
                tf_selected: null,
                short_answer_text: null,
                earned_ratio: evalRes.earnedRatio,
                is_correct: evalRes.isFullyCorrect,
              };
            }),
          },
          { syncMode: 'omr' },
        );

        if (!isUpdatingExisting && !forceNew) {
          if (guestTargetValid && mergeCandidate && mergeCandidate.id !== saved.id) {
            setMergeTargetAttemptId(mergeCandidate.id);
          } else {
            if (mergeCandidate && !guestTargetValid) {
              removeRecentOmrAttempt(undefined, mergeCandidate.id);
            }
            setMergeTargetAttemptId(null);
          }
        }

        upsertRecentOmrAttempt(undefined, {
          id: saved.id,
          quizId: selectedQuiz.id,
          fingerprint: currentFingerprint,
          completedAt: nowIso,
        });
        savedGuestAttemptIdRef.current = saved.id;
        savedFingerprintRef.current = currentFingerprint;
        rememberLocalOmrFingerprint(undefined, currentFingerprint);
        setAttemptUpdated(isUpdatingExisting);
        setAttemptSaved(true);
      } finally {
        savingAttemptRef.current = false;
      }
    }
  };

  const handleMergeIntoPreviousAttempt = async () => {
    if (
      !selectedQuiz ||
      gradedQuestions.length === 0 ||
      !mergeTargetAttemptId ||
      savingAttemptRef.current
    ) {
      return;
    }

    const targetId = mergeTargetAttemptId;
    const currentFingerprint = buildOmrAnswerFingerprint(
      selectedQuiz.id,
      gradedQuestions,
      answersByQuestionNumber,
      tfAnswersByQuestionNumber,
      shortAnswersByQuestionNumber,
    );
    const nowIso = new Date().toISOString();
    const estimatedSeconds = Math.max(60, (selectedQuiz.time_limit_minutes || 20) * 60);
    setSaveError('');

    if (user) {
      const duplicateNewId = savedAttemptIdRef.current;
      savingAttemptRef.current = true;
      setSavingAttempt(true);
      try {
        const { error: uErr } = await supabase
          .from('attempts')
          .update({
            score: gradingSummary.scoreOutOf10,
            correct_count: gradingSummary.correct,
            total_questions: gradedQuestions.length,
            completed_at: nowIso,
          })
          .eq('id', targetId)
          .eq('user_id', user.id);

        if (uErr) {
          setSaveError(`Không thể ghi đè lên lượt chấm trước đó: ${uErr.message}`);
          return;
        }

        const { error: delAnsErr } = await supabase
          .from('attempt_answers')
          .delete()
          .eq('attempt_id', targetId);

        if (delAnsErr) {
          setSaveError(`Không thể cập nhật chi tiết câu trả lời: ${delAnsErr.message}`);
          return;
        }

        const answerRows = gradedQuestions.map((q, idx) => {
          const qNum = idx + 1;
          if (isTrueFalseQuestion(q)) {
            const tfSelected = normalizeTrueFalseSelection(
              tfAnswersByQuestionNumber[qNum],
              q.options.length,
            );
            const evalRes = evaluateQuestionResult(
              q,
              { tfSelected },
              { isEducationPsych: isEducationPsychQuiz },
            );
            return {
              attempt_id: targetId,
              question_id: q.id,
              selected_index: null,
              tf_selected: tfSelected,
              short_answer_text: null,
              earned_ratio: evalRes.earnedRatio,
              is_correct: evalRes.isFullyCorrect,
            };
          }
          if (isShortAnswerQuestion(q)) {
            const rawText = (shortAnswersByQuestionNumber[qNum] ?? '').trim();
            const evalRes = evaluateQuestionResult(
              q,
              { shortAnswerText: rawText || null },
              { isEducationPsych: isEducationPsychQuiz },
            );
            return {
              attempt_id: targetId,
              question_id: q.id,
              selected_index: null,
              tf_selected: null,
              short_answer_text: rawText || null,
              earned_ratio: evalRes.earnedRatio,
              is_correct: evalRes.isFullyCorrect,
            };
          }
          const selected = answersByQuestionNumber[qNum] ?? null;
          const evalRes = evaluateQuestionResult(q, { selectedIndex: selected });
          return {
            attempt_id: targetId,
            question_id: q.id,
            selected_index: selected,
            tf_selected: null,
            short_answer_text: null,
            earned_ratio: evalRes.earnedRatio,
            is_correct: evalRes.isFullyCorrect,
          };
        });
        const { error: insAnsErr } = await supabase.from('attempt_answers').insert(answerRows);
        if (insAnsErr) {
          setSaveError(`Không thể ghi chi tiết câu trả lời mới: ${insAnsErr.message}`);
          return;
        }

        try {
          await syncUserWrongBankBatch({
            userId: user.id,
            mode: 'omr',
            entries: answerRows.map((row) => ({
              questionId: row.question_id,
              quizId: selectedQuiz.id,
              isCorrect: row.is_correct,
              isAnswered: true,
            })),
          });
        } catch (wbErr) {
          console.warn('[OMR] Không thể đồng bộ wrong_bank sau khi gộp:', wbErr);
        }

        if (duplicateNewId && duplicateNewId !== targetId) {
          const dupImgPath = uploadedImagePathRef.current;
          await supabase.from('attempt_answers').delete().eq('attempt_id', duplicateNewId);
          const { error: delDupErr } = await supabase
            .from('attempts')
            .delete()
            .eq('id', duplicateNewId)
            .eq('user_id', user.id);

          if (delDupErr) {
            setSaveError(
              `Đã ghi đè lượt trước đó nhưng chưa xóa được bản sao mới: ${delDupErr.message}`,
            );
            return;
          }
          if (dupImgPath) {
            await supabase.storage.from(OMR_SCAN_BUCKET).remove([dupImgPath]);
            uploadedImagePathRef.current = null;
          }
          removeRecentOmrAttempt(user.id, duplicateNewId);
        }

        if (scanResult?.orientedCanvas) {
          const mergedImgPath = await uploadAndPruneOmrScanImage({
            userId: user.id,
            attemptId: targetId,
            orientedCanvas: scanResult.orientedCanvas,
          });
          if (mergedImgPath) {
            uploadedImagePathRef.current = mergedImgPath;
          }
        }

        savedAttemptIdRef.current = targetId;
        savedFingerprintRef.current = currentFingerprint;
        upsertRecentOmrAttempt(user.id, {
          id: targetId,
          quizId: selectedQuiz.id,
          fingerprint: currentFingerprint,
          completedAt: nowIso,
        });
        rememberLocalOmrFingerprint(user.id, currentFingerprint);
        invalidateCache('leaderboard:');
        invalidateCache('dashboard:');
        setMergeTargetAttemptId(null);
        setAttemptUpdated(true);
        setAttemptMerged(true);
        setAttemptSaved(true);
      } catch {
        setSaveError('Lỗi kết nối khi ghi đè lên lượt chấm trước đó.');
      } finally {
        savingAttemptRef.current = false;
        setSavingAttempt(false);
      }
    } else {
      const duplicateNewId = savedGuestAttemptIdRef.current;
      savingAttemptRef.current = true;
      try {
        saveGuestAttempt({
          id: targetId,
          completed_at: nowIso,
          quiz_id: selectedQuiz.id,
          quiz_title: selectedQuiz.title,
          course_id: selectedQuiz.course?.id ?? selectedQuiz.course_id ?? null,
          course_code: selectedQuiz.course?.code,
          course_name: selectedQuiz.course?.name || 'Khác',
          course_category: selectedQuiz.course?.category,
          mode: 'study',
          score: gradingSummary.scoreOutOf10,
          correct_count: gradingSummary.correct,
          total_questions: gradedQuestions.length,
          duration_seconds: estimatedSeconds,
          tab_switch_count: 0,
          answers: gradedQuestions.map((q, idx) => {
            const qNum = idx + 1;
            if (isTrueFalseQuestion(q)) {
              const tfSelected = normalizeTrueFalseSelection(
                tfAnswersByQuestionNumber[qNum],
                q.options.length,
              );
              const evalRes = evaluateQuestionResult(
                q,
                { tfSelected },
                { isEducationPsych: isEducationPsychQuiz },
              );
              return {
                question_id: q.id,
                selected_index: null,
                tf_selected: tfSelected,
                short_answer_text: null,
                earned_ratio: evalRes.earnedRatio,
                is_correct: evalRes.isFullyCorrect,
              };
            }
            if (isShortAnswerQuestion(q)) {
              const rawText = (shortAnswersByQuestionNumber[qNum] ?? '').trim();
              const evalRes = evaluateQuestionResult(
                q,
                { shortAnswerText: rawText || null },
                { isEducationPsych: isEducationPsychQuiz },
              );
              return {
                question_id: q.id,
                selected_index: null,
                tf_selected: null,
                short_answer_text: rawText || null,
                earned_ratio: evalRes.earnedRatio,
                is_correct: evalRes.isFullyCorrect,
              };
            }
            const selected = answersByQuestionNumber[qNum] ?? null;
            const evalRes = evaluateQuestionResult(q, { selectedIndex: selected });
            return {
              question_id: q.id,
              selected_index: selected,
              tf_selected: null,
              short_answer_text: null,
              earned_ratio: evalRes.earnedRatio,
              is_correct: evalRes.isFullyCorrect,
            };
          }),
        });

        if (duplicateNewId && duplicateNewId !== targetId) {
          deleteGuestAttempt(duplicateNewId);
          removeRecentOmrAttempt(undefined, duplicateNewId);
        }

        savedGuestAttemptIdRef.current = targetId;
        savedFingerprintRef.current = currentFingerprint;
        upsertRecentOmrAttempt(undefined, {
          id: targetId,
          quizId: selectedQuiz.id,
          fingerprint: currentFingerprint,
          completedAt: nowIso,
        });
        rememberLocalOmrFingerprint(undefined, currentFingerprint);
        setMergeTargetAttemptId(null);
        setAttemptUpdated(true);
        setAttemptMerged(true);
        setAttemptSaved(true);
      } finally {
        savingAttemptRef.current = false;
      }
    }
  };

  const handleProceedToGrade = () => {
    if (!selectedQuiz || gradedQuestions.length === 0) {
      setShowQuizPicker(true);
      return;
    }
    setGradeFilter('all');
    setStage('graded');
    void handleSaveAttemptToCloud();
  };

  const handleSubmitReport = async (questionId: string) => {
    if (!user || !reportReason.trim()) return;
    const { error } = await supabase.from('question_reports').insert({
      question_id: questionId,
      reporter_id: user.id,
      reason: reportReason.trim(),
    });
    if (!error) {
      setReportSent((prev) => ({ ...prev, [questionId]: true }));
      setReportingId(null);
      setReportReason('');
    }
  };

  const handlePrintSampleOmrSheet = async () => {
    if (!selectedQuiz || gradedQuestions.length === 0 || preparingPrint) return;
    if (!printQrUrl) {
      try {
        const url = await generateOmrQrDataUrl({
          quizId: selectedQuiz.id,
          shareCode: selectedQuiz.share_code,
          totalQuestions: gradedQuestions.length,
          mcqCount: omrSplit.mcqCount,
          tfCount: omrSplit.tfCount,
          shortCount: omrSplit.shortCount,
          tfStatementCounts: omrSplit.tfStatementCounts,
        });
        setPrintQrUrl(url);
      } catch {
        // ignore and print
      }
    }
    const coursePart = sanitizeFileTitle(selectedQuiz.course?.name || 'Tong hop') || 'Tong hop';
    const codePart = sanitizeFileTitle(selectedQuiz.share_code || selectedQuiz.id) || 'DE';
    await printWithKatexReady({
      fileTitle: `HNUE Quiz - OMR - ${coursePart} - ${codePart}`,
      onBefore: () => setPreparingPrint(true),
      onAfter: () => setPreparingPrint(false),
    });
  };

  const targetDetectedClusters = !scanResult?.qrPayload ? scanResult?.detectedClusterCount ?? null : null;

  const filteredDirectoryQuizzes = useMemo(() => {
    const qNorm = normalizeVietnamese(quizSearch);
    const matches = qNorm
      ? quizList.filter((q) =>
          normalizeVietnamese(
            `${q.title} ${q.share_code} ${q.course?.code || ''} ${q.course?.name || ''}`,
          ).includes(qNorm),
        )
      : quizList;

    if (targetDetectedClusters && targetDetectedClusters > 0) {
      return [...matches]
        .sort((a, b) => {
          const aMatch =
            Math.ceil(Math.min(a.question_count ?? 0, OMR_MAX_QUESTIONS) / 10) ===
            targetDetectedClusters
              ? 1
              : 0;
          const bMatch =
            Math.ceil(Math.min(b.question_count ?? 0, OMR_MAX_QUESTIONS) / 10) ===
            targetDetectedClusters
              ? 1
              : 0;
          return bMatch - aMatch;
        })
        .slice(0, 30);
    }

    return matches.slice(0, 30);
  }, [quizList, quizSearch, targetDetectedClusters]);

  const isCambridgeExam = isEnglishQuizContext({
    courseName: selectedQuiz?.course?.name,
    courseCode: selectedQuiz?.course?.code,
    title: selectedQuiz?.title,
  });

  const resetToCapture = () => {
    setScanResult(null);
    setAnswersByQuestionNumber({});
    setTfAnswersByQuestionNumber({});
    setResolvedAmbiguous({});
    setResolvedTfSub({});
    setAttemptSaved(false);
    setAttemptUpdated(false);
    setAttemptMerged(false);
    setDuplicateSkipped(false);
    setMergeTargetAttemptId(null);
    savedAttemptIdRef.current = null;
    savedGuestAttemptIdRef.current = null;
    savedFingerprintRef.current = null;
    uploadedImagePathRef.current = null;
    setSaveError('');
    setScanError('');
    setStage('capture');
  };

  const handleDownloadScannedJpg = async () => {
    if (!scanResult?.orientedCanvas) return;
    try {
      const blob = await exportOmrScanAsJpgBlob(scanResult.orientedCanvas, 0.88);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const codePart = sanitizeFileTitle(selectedQuiz?.share_code || 'phieu-omr') || 'phieu-omr';
      const datePart = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `HNUE-OMR-${codePart}-${datePart}.jpg`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setSaveError('Không thể xuất file ảnh JPG lúc này.');
    }
  };

  return (
    <>
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 print:hidden sm:px-6">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={selectedQuiz ? `/quiz/${selectedQuiz.id}` : '/courses'}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {selectedQuiz ? 'Về sảnh đề thi' : 'Kho đề thi'}
              </Link>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                <ScanLine className="h-3 w-3" /> Client-side OMR
              </span>
            </div>
            <h1 className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">
              Quét Phiếu Tô Trắc Nghiệm (OMR)
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Tự động đọc QR đề thi, nắn phẳng phối cảnh theo từng cụm 10 câu và chấm điểm tức thì ngay trên trình duyệt.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowQuizPicker((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Search className="h-3.5 w-3.5" />
              {selectedQuiz ? `Đề: ${selectedQuiz.share_code}` : 'Chọn bộ đề thủ công'}
            </button>

            {selectedQuiz && questions.length > 0 && (
              <button
                type="button"
                disabled={preparingPrint}
                onClick={handlePrintSampleOmrSheet}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-900/70 dark:bg-indigo-950/50 dark:text-indigo-300"
              >
                {preparingPrint ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Printer className="h-3.5 w-3.5" />
                )}
                In phiếu tô mẫu ({gradedQuestions.length} câu)
              </button>
            )}
          </div>
        </div>

        {/* Manual Quiz Picker Drawer */}
        {showQuizPicker && (
          <div className="rounded-3xl border border-indigo-200 bg-white p-5 shadow-sm dark:border-indigo-900/60 dark:bg-slate-900">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Chọn bộ đề đối chiếu đáp án (khi QR bị mờ hoặc in phiếu trống)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tìm theo tên đề, mã học phần hoặc mã chia sẻ (VD: CHEM01).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowQuizPicker(false)}
                className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Đóng
              </button>
            </div>
            <div className="relative mb-3">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={quizSearch}
                onChange={(e) => setQuizSearch(e.target.value)}
                placeholder="Nhập tên đề, mã đề hoặc môn học..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div className="grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2">
              {filteredDirectoryQuizzes.map((q) => {
                const qClusters = Math.ceil(Math.min(q.question_count ?? 0, OMR_MAX_QUESTIONS) / 10);
                const matchesDetectedClusters =
                  Boolean(targetDetectedClusters) && qClusters === targetDetectedClusters;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => void regradeWithManualQuiz(q)}
                    className={`flex items-start justify-between gap-2 rounded-2xl border p-3 text-left transition ${
                      selectedQuiz?.id === q.id
                        ? 'border-indigo-500 bg-indigo-50/70 dark:border-indigo-600 dark:bg-indigo-950/40'
                        : matchesDetectedClusters
                          ? 'border-emerald-300 bg-emerald-50/40 hover:border-emerald-400 hover:bg-emerald-50/80 dark:border-emerald-800/70 dark:bg-emerald-950/20'
                          : 'border-slate-200 bg-white hover:border-indigo-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:hover:bg-slate-900'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {q.course && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              getCourseColor(q.course.code, q.course.category).badge
                            }`}
                          >
                            {q.course.code}
                          </span>
                        )}
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {q.share_code}
                        </span>
                        {matchesDetectedClusters && (
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                            Khớp {qClusters} cụm OMR
                          </span>
                        )}
                      </div>
                      <div className="mt-1 line-clamp-1 text-xs font-bold text-slate-900 dark:text-white">
                        {q.title}
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] font-semibold text-slate-500">
                      {q.question_count ?? 0} câu
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Active Quiz Banner */}
        {selectedQuiz && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex min-w-0 items-center gap-2.5">
              <QrCode className="h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    {selectedQuiz.share_code}
                  </span>
                  <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                    {selectedQuiz.title}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {selectedQuiz.course ? `${selectedQuiz.course.code} — ${selectedQuiz.course.name} • ` : ''}
                  {questions.length} câu hỏi
                  {omrSplit.orderedQuestions.length < questions.length
                    ? ` (phiếu OMR chấm ${omrSplit.mcqCount} MCQ + ${omrSplit.tfCount} Đ/S + ${omrSplit.shortCount} TLN)`
                    : ''}
                  {omrShortWarnings.length > 0 && (
                    <span className="ml-1.5 font-semibold text-amber-600 dark:text-amber-400">
                      • Cảnh báo OMR Phần III: {omrShortWarnings.map((w) => `Câu ${w.questionNumber} (${w.canonicalAnswer})`).join(', ')} vượt quá 4 ký tự hoặc chứa ký tự ngoài {'{0..9, -, ,}'}.
                    </span>
                  )}
                </p>
              </div>
            </div>
            {loadingQuiz && <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />}
          </div>
        )}

        {quizLoadError && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {quizLoadError}
          </div>
        )}

        {scanError && (
          <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{scanError}</span>
          </div>
        )}

        {/* ==================== STAGE 1: CAPTURE / UPLOAD ==================== */}
        {stage === 'capture' && (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="min-w-0 space-y-4 lg:col-span-8">
              <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 dark:border-slate-800 dark:bg-slate-900">
                {/* Input Mode Switcher */}
                <div className="mb-5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      stopCamera();
                      setInputMode('upload');
                    }}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                      inputMode === 'upload'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                    }`}
                  >
                    <Upload className="h-4 w-4" />
                    Tải ảnh chụp / Scan
                  </button>
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                      inputMode === 'camera'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                    }`}
                  >
                    <Camera className="h-4 w-4" />
                    Quét bằng Camera trực tiếp
                  </button>
                </div>

                {inputMode === 'upload' ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(true);
                    }}
                    onDragLeave={() => setIsDraggingFile(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(false);
                      void handleImageFiles(e.dataTransfer.files);
                    }}
                    className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition ${
                      isDraggingFile
                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
                        : 'border-slate-300 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-950/40'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleImageFiles(e.target.files)}
                      className="hidden"
                    />
                    <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
                      {scanningImage ? (
                        <Loader2 className="h-7 w-7 animate-spin" />
                      ) : (
                        <FileUp className="h-7 w-7" />
                      )}
                    </div>
                    <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                      {scanningImage ? 'Đang nắn phẳng & nhận diện phiếu tô...' : 'Kéo thả hoặc chọn ảnh phiếu OMR'}
                    </h2>
                    <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      Hỗ trợ ảnh chụp điện thoại (kể cả xoay ngang/dọc) hoặc ảnh scan. Mọi xử lý chạy 100% trên máy bạn, không gửi ảnh lên server.
                    </p>
                    <button
                      type="button"
                      disabled={scanningImage}
                      onClick={() => fileInputRef.current?.click()}
                      className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
                    >
                      <Upload className="h-4 w-4" />
                      Chọn ảnh từ thiết bị
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {cameraError ? (
                      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
                        <VideoOff className="mx-auto mb-2 h-8 w-8" />
                        <p>{cameraError}</p>
                        <button
                          type="button"
                          onClick={() => void startCamera()}
                          className="mt-3 rounded-xl bg-rose-600 px-4 py-2 font-bold text-white"
                        >
                          Thử mở lại Camera
                        </button>
                      </div>
                    ) : (
                      <div className="relative overflow-hidden rounded-2xl bg-slate-950">
                        <video
                          ref={videoRef}
                          playsInline
                          muted
                          className="aspect-[3/4] max-h-[540px] w-full object-cover sm:aspect-[4/3]"
                        />

                        {/* Framing guide overlay */}
                        <div className="pointer-events-none absolute inset-4 rounded-xl border-2 border-dashed border-white/60 sm:inset-6">
                          <div className="absolute top-0 left-0 h-6 w-6 rounded-tl-lg border-t-4 border-l-4 border-emerald-400" />
                          <div className="absolute top-0 right-0 h-6 w-6 rounded-tr-lg border-t-4 border-r-4 border-emerald-400" />
                          <div className="absolute bottom-0 left-0 h-6 w-6 rounded-bl-lg border-b-4 border-l-4 border-emerald-400" />
                          <div className="absolute right-0 bottom-0 h-6 w-6 rounded-br-lg border-r-4 border-b-4 border-emerald-400" />
                        </div>

                        {liveQrDetected && (
                          <div className="absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-emerald-600/95 px-3.5 py-1 text-xs font-bold text-white shadow-lg">
                            Đã bắt QR: {liveQrDetected.shareCode || 'Đề HNUE'} (
                            {liveQrDetected.totalQuestions || '?'} câu)
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        Tắt Camera
                      </button>
                      <button
                        type="button"
                        disabled={!cameraActive || scanningImage}
                        onClick={() => void handleCaptureCameraFrame()}
                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {scanningImage ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Camera className="h-4 w-4" />
                        )}
                        Chụp ảnh &amp; Quét chấm điểm
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Tips Panel */}
            <aside className="min-w-0 lg:col-span-4">
              <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
                  <Crosshair className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  Mẹo chụp đạt độ chính xác 99%+
                </h3>
                <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  <li className="flex gap-2">
                    <span className="mt-0.5 font-bold text-indigo-600">1.</span>
                    <span>Đưa trọn <strong>QR Code ở góc trên</strong> và <strong>4 ô vuông đen lớn ở 4 góc</strong> vào trong khung hình.</span>
                  </li>
                  <li className="flex gap-2">
                    <span className="mt-0.5 font-bold text-indigo-600">2.</span>
                    <span>Đặt phiếu phẳng dưới ánh sáng đều, tránh bóng tay hoặc lóa đèn che mất cụm câu hỏi.</span>
                  </li>
                  <li className="flex gap-2">
                    <span className="mt-0.5 font-bold text-indigo-600">3.</span>
                    <span>Nếu giấy hơi cong, các <strong>ô vuông nhỏ ở đầu/cuối mỗi cụm 10 câu</strong> sẽ tự nắn lại tọa độ cục bộ.</span>
                  </li>
                  <li className="flex gap-2">
                    <span className="mt-0.5 font-bold text-indigo-600">4.</span>
                    <span>Các câu tô mờ hoặc có 2 vết tô gần nhau sẽ được <strong>gắn cờ vàng</strong> để bạn xác nhận tay trước khi chấm.</span>
                  </li>
                </ul>
              </div>
            </aside>
          </div>
        )}

        {/* ==================== STAGE 2: VERIFY & CORRECT FLAGGED BUBBLES ==================== */}
        {stage === 'verify' && scanResult && (
          <div className="space-y-5">
            {/* Pipeline Diagnostics Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-bold ${
                    scanResult.qrPayload
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  <QrCode className="h-3.5 w-3.5" />
                  {scanResult.qrPayload
                    ? `QR khớp đề ${scanResult.qrPayload.shareCode || selectedQuiz?.share_code || ''}`
                    : `Không đọc được QR • Nhận diện ${scanResult.detectedClusterCount} cụm (~${scanResult.detectedLayoutQuestions} câu)`}
                </span>

                <span
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-bold ${
                    scanResult.autoDetectedCorners
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  <Move className="h-3.5 w-3.5" />
                  {scanResult.autoDetectedCorners
                    ? scanResult.localRefinementEnabled
                      ? `Khớp 4 góc • Nắn cục bộ ${scanResult.localRefinedClusters}/${scanResult.totalClusters} cụm`
                      : 'Khớp 4 góc tự động (Global Homography)'
                    : 'Kéo 4 điểm TL/TR/BR/BL trên ảnh vào đúng 4 ô vuông góc'}
                </span>

                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={enableLocalRefinement}
                    onChange={(e) => {
                      const nextVal = e.target.checked;
                      setEnableLocalRefinement(nextVal);
                      regradeCorners(scanResult.corners, nextVal);
                    }}
                    className="h-3.5 w-3.5 rounded border-slate-400 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>Nắn cục bộ từng cụm (giấy cong)</span>
                </label>

                {unresolvedAmbiguousCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {unresolvedAmbiguousCount} câu/ý tô mờ hoặc nghi 2 ô
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={resetToCapture}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Chụp / Chọn ảnh khác
                </button>
                <button
                  type="button"
                  disabled={!selectedQuiz || gradedQuestions.length === 0}
                  onClick={handleProceedToGrade}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" /> Chốt &amp; Chấm điểm ngay
                </button>
              </div>
            </div>

            {!selectedQuiz && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                <span>
                  Chưa xác định được bộ đề từ mã QR. Vui lòng chọn bộ đề tương ứng để hệ thống lấy đáp án chấm điểm.
                </span>
                <button
                  type="button"
                  onClick={() => setShowQuizPicker(true)}
                  className="rounded-xl bg-amber-600 px-3.5 py-1.5 font-bold text-white hover:bg-amber-700"
                >
                  Chọn bộ đề ngay
                </button>
              </div>
            )}

            <div className="grid items-start gap-6 lg:grid-cols-12">
              {/* Left: Interactive Canvas Preview with draggable corners */}
              <div className="min-w-0 space-y-2 lg:col-span-6">
                <div className="rounded-3xl border border-slate-200 bg-white p-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      Ảnh phiếu &amp; tọa độ nhận diện
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowOverlayBubbles((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Eye className="h-3 w-3" />
                      {showOverlayBubbles ? 'Ẩn vòng tô' : 'Hiện vòng tô'}
                    </button>
                  </div>
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-950">
                    <canvas
                      ref={previewCanvasRef}
                      onPointerDown={handleCanvasPointerDown}
                      onPointerMove={handleCanvasPointerMove}
                      onPointerUp={handleCanvasPointerUp}
                      onPointerCancel={handleCanvasPointerUp}
                      className="block h-auto w-full cursor-crosshair touch-none"
                    />
                  </div>
                  <p className="mt-2 px-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Mẹo: Kéo 4 nút <strong>TL / TR / BR / BL</strong> vào đúng tâm 4 ô vuông đen góc nếu ảnh bị lệch góc quá mạnh; bảng bên cạnh sẽ cập nhật tức thì.
                  </p>
                </div>
              </div>

              {/* Right: Answer Verification & Amber Flag Table */}
              <div className="min-w-0 lg:col-span-6">
                <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                        Đối chiếu bài tô (
                        {Object.values(answersByQuestionNumber).filter((v) => v !== null && v !== undefined).length +
                          (scanResult.tfQuestions || []).filter((tfQ) => {
                            const t = tfAnswersByQuestionNumber[tfQ.questionNumber];
                            return t ? t.some((v) => v !== null) : tfQ.answeredSubCount > 0;
                          }).length +
                          (scanResult.shortQuestions || []).filter(
                            (saQ) =>
                              (shortAnswersByQuestionNumber[saQ.questionNumber] ?? saQ.value).trim()
                                .length > 0,
                          ).length}
                        /
                        {scanResult.questions.length +
                          (scanResult.tfQuestions?.length ?? 0) +
                          (scanResult.shortQuestions?.length ?? 0)}{' '}
                        câu)
                      </h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Bấm chọn A–D, Đ/S hoặc nhập/sửa đáp án trả lời ngắn nếu muốn sửa tay trước khi chốt điểm.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOnlyAmbiguousFilter((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        onlyAmbiguousFilter
                          ? 'border-amber-400 bg-amber-100 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      <Filter className="h-3.5 w-3.5" />
                      Chỉ câu/ý nghi ngờ ({unresolvedAmbiguousCount})
                    </button>
                  </div>

                  <div className="max-h-[560px] space-y-2 overflow-y-auto pr-1">
                    {scanResult.questions.length > 0 &&
                      ((scanResult.tfQuestions?.length ?? 0) > 0 ||
                        (scanResult.shortQuestions?.length ?? 0) > 0) && (
                      <div className="px-1 pt-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Phần I — Trắc nghiệm 4 lựa chọn ({scanResult.questions.length} câu)
                      </div>
                    )}
                    {scanResult.questions
                      .filter((q) => {
                        if (!onlyAmbiguousFilter) return true;
                        return q.status === 'ambiguous' && !resolvedAmbiguous[q.questionNumber];
                      })
                      .map((q) => {
                        const chosen = answersByQuestionNumber[q.questionNumber] ?? null;
                        const isFlagged = q.status === 'ambiguous' && !resolvedAmbiguous[q.questionNumber];

                        return (
                          <div
                            key={q.questionNumber}
                            className={`rounded-2xl border p-3 transition ${
                              isFlagged
                                ? 'border-amber-400 bg-amber-50/80 dark:border-amber-700/80 dark:bg-amber-950/30'
                                : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="inline-flex h-7 min-w-9 items-center justify-center rounded-lg bg-white px-2 text-xs font-extrabold text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700">
                                  Câu {q.questionNumber}
                                </span>
                                {isFlagged && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                    {q.reason || 'Cần xác nhận'}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5">
                                {OMR_OPTION_LABELS.map((label, optIdx) => {
                                  const active = chosen === optIdx;
                                  return (
                                    <button
                                      key={label}
                                      type="button"
                                      onClick={() => handleManualSelectAnswer(q.questionNumber, optIdx)}
                                      className={`flex h-8 w-8 items-center justify-center rounded-lg border text-xs font-extrabold transition ${
                                        active
                                          ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                                          : 'border-slate-300 bg-white text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                                      }`}
                                      title={`Mức tô: ${Math.round(q.scores[optIdx] * 100)}%`}
                                    >
                                      {label}
                                    </button>
                                  );
                                })}
                                <button
                                  type="button"
                                  onClick={() => handleManualSelectAnswer(q.questionNumber, null)}
                                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                                    chosen === null
                                      ? 'border-slate-500 bg-slate-700 text-white dark:bg-slate-600'
                                      : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                                  }`}
                                >
                                  Trống
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}

                    {(scanResult.tfQuestions?.length ?? 0) > 0 && (
                      <div className="px-1 pt-2 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        {scanResult.questions.length > 0 ? 'Phần II — ' : ''}
                        Trắc nghiệm Đúng / Sai ({scanResult.tfQuestions.length} câu)
                      </div>
                    )}
                    {(scanResult.tfQuestions || [])
                      .filter((tfQ) => {
                        if (!onlyAmbiguousFilter) return true;
                        return tfQ.subItems.some(
                          (sub) =>
                            sub.status === 'ambiguous' &&
                            !resolvedTfSub[`${tfQ.questionNumber}-${sub.subIndex}`],
                        );
                      })
                      .map((tfQ) => {
                        const subTotal = tfQ.subItems.length;
                        const tuple =
                          tfAnswersByQuestionNumber[tfQ.questionNumber] ??
                          createEmptyTrueFalseSelection(subTotal);
                        const answeredInQ = tuple.slice(0, subTotal).filter((v) => v !== null).length;
                        const anyUnresolved = tfQ.subItems.some(
                          (sub) =>
                            sub.status === 'ambiguous' &&
                            !resolvedTfSub[`${tfQ.questionNumber}-${sub.subIndex}`],
                        );
                        const tfTrueLbl = isCambridgeExam ? 'T' : 'Đ';
                        const tfFalseLbl = isCambridgeExam ? 'F' : 'S';

                        return (
                          <div
                            key={`tf-${tfQ.questionNumber}`}
                            className={`space-y-2 rounded-2xl border p-3 transition ${
                              anyUnresolved
                                ? 'border-amber-400 bg-amber-50/80 dark:border-amber-700/80 dark:bg-amber-950/30'
                                : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex h-7 items-center rounded-lg bg-white px-2.5 text-xs font-extrabold text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700">
                                Câu {tfQ.questionNumber} (Đúng/Sai {subTotal} ý)
                              </span>
                              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                {answeredInQ}/{subTotal} ý
                              </span>
                            </div>

                            <div className="grid gap-1.5 sm:grid-cols-2">
                              {tfQ.subItems.map((sub) => {
                                const subVal = tuple[sub.subIndex];
                                const subFlagged =
                                  sub.status === 'ambiguous' &&
                                  !resolvedTfSub[`${tfQ.questionNumber}-${sub.subIndex}`];
                                return (
                                  <div
                                    key={`tf-${tfQ.questionNumber}-${sub.label}`}
                                    className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 ${
                                      subFlagged
                                        ? 'border-amber-400 bg-amber-100/70 dark:border-amber-700 dark:bg-amber-950/50'
                                        : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                                    }`}
                                  >
                                    <div className="flex min-w-0 items-center gap-1.5">
                                      <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                                        {sub.label})
                                      </span>
                                      {subFlagged && (
                                        <span
                                          title={sub.reason || 'Cần kiểm tra lại'}
                                          className="inline-flex items-center gap-0.5 truncate text-[10px] font-bold text-amber-700 dark:text-amber-300"
                                        >
                                          <AlertTriangle className="h-3 w-3 shrink-0" />
                                          Kiểm tra
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex shrink-0 items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleManualSelectTfAnswer(
                                            tfQ.questionNumber,
                                            sub.subIndex,
                                            true,
                                          )
                                        }
                                        title={`Mức tô ${tfTrueLbl}: ${Math.round(sub.scores[0] * 100)}%`}
                                        className={`flex h-7 w-7 items-center justify-center rounded-lg border text-xs font-extrabold transition ${
                                          subVal === true
                                            ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                                            : 'border-slate-300 bg-white text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                                        }`}
                                      >
                                        {tfTrueLbl}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleManualSelectTfAnswer(
                                            tfQ.questionNumber,
                                            sub.subIndex,
                                            false,
                                          )
                                        }
                                        title={`Mức tô ${tfFalseLbl}: ${Math.round(sub.scores[1] * 100)}%`}
                                        className={`flex h-7 w-7 items-center justify-center rounded-lg border text-xs font-extrabold transition ${
                                          subVal === false
                                            ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                                            : 'border-slate-300 bg-white text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                                        }`}
                                      >
                                        {tfFalseLbl}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleManualSelectTfAnswer(
                                            tfQ.questionNumber,
                                            sub.subIndex,
                                            null,
                                          )
                                        }
                                        className={`rounded-lg border px-1.5 py-1 text-[10px] font-semibold transition ${
                                          subVal === null
                                            ? 'border-slate-500 bg-slate-700 text-white dark:bg-slate-600'
                                            : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400'
                                        }`}
                                      >
                                        Trống
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}

                    {(scanResult.shortQuestions?.length ?? 0) > 0 && (
                      <div className="px-1 pt-2 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        {scanResult.questions.length > 0 || (scanResult.tfQuestions?.length ?? 0) > 0
                          ? (scanResult.tfQuestions?.length ?? 0) > 0
                            ? 'Phần III — '
                            : 'Phần II — '
                          : ''}
                        Trắc nghiệm trả lời ngắn ({scanResult.shortQuestions.length} câu)
                      </div>
                    )}
                    {(scanResult.shortQuestions || [])
                      .filter((saQ) => {
                        if (!onlyAmbiguousFilter) return true;
                        return saQ.hasAmbiguous && !resolvedShort[saQ.questionNumber];
                      })
                      .map((saQ) => {
                        const val =
                          shortAnswersByQuestionNumber[saQ.questionNumber] !== undefined
                            ? shortAnswersByQuestionNumber[saQ.questionNumber]
                            : saQ.value;
                        const isFlagged = saQ.hasAmbiguous && !resolvedShort[saQ.questionNumber];

                        return (
                          <div
                            key={`sa-${saQ.questionNumber}`}
                            className={`space-y-2 rounded-2xl border p-3 transition ${
                              isFlagged
                                ? 'border-amber-400 bg-amber-50/80 dark:border-amber-700/80 dark:bg-amber-950/30'
                                : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <span className="inline-flex h-7 items-center rounded-lg bg-white px-2.5 text-xs font-extrabold text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700">
                                  Câu {saQ.questionNumber} (Trả lời ngắn)
                                </span>
                                {isFlagged && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                    {saQ.reason || 'Tô lỗi cần kiểm tra'}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={val}
                                  maxLength={12}
                                  placeholder="Trống"
                                  onChange={(e) =>
                                    handleManualChangeShortAnswer(saQ.questionNumber, e.target.value)
                                  }
                                  className="h-8 w-24 rounded-lg border border-slate-300 bg-white px-2.5 text-center font-mono text-sm font-bold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleManualChangeShortAnswer(saQ.questionNumber, '')
                                  }
                                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
                                    !val.trim()
                                      ? 'border-slate-500 bg-slate-700 text-white dark:bg-slate-600'
                                      : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                                  }`}
                                >
                                  Trống
                                </button>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>Đọc 4 cột:</span>
                              {saQ.columns.map((c) => {
                                const isColGap = saQ.skippedMiddleCols.includes(c.colIndex);
                                const isColBad = c.status === 'ambiguous' || isColGap;
                                return (
                                  <span
                                    key={c.colIndex}
                                    title={c.reason || (isColGap ? 'Bỏ trống cột giữa' : '')}
                                    className={`inline-flex h-6 min-w-6 items-center justify-center rounded border px-1 font-mono font-bold ${
                                      isColBad
                                        ? 'border-amber-400 bg-amber-100 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200'
                                        : c.status === 'filled'
                                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                                          : 'border-slate-200 bg-white text-slate-400 dark:border-slate-700 dark:bg-slate-900'
                                    }`}
                                  >
                                    {c.selectedChar ?? '·'}
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== STAGE 3: GRADED RESULTS & EXPLANATIONS ==================== */}
        {stage === 'graded' && selectedQuiz && (
          <div className={`space-y-6 ${isCambridgeExam ? 'cambridge-exam' : ''}`}>
            <div className="rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
              <div
                className={`mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg ${
                  gradingSummary.scoreOutOf10 >= 8.5
                    ? 'bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 shadow-amber-500/30'
                    : 'bg-gradient-to-br from-indigo-600 to-emerald-500'
                }`}
              >
                {gradingSummary.scoreOutOf10 >= 8.5 ? (
                  <Trophy className="h-7 w-7" />
                ) : (
                  <Award className="h-7 w-7" />
                )}
              </div>

              <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white">
                Kết Quả Chấm Phiếu OMR
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{selectedQuiz.title}</p>

              {gradingSummary.scoreOutOf10 >= 8.5 && (
                <div className="mx-auto mt-3 inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-4 py-1 text-xs font-extrabold text-amber-700 dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300">
                  <Sparkles className="h-4 w-4 text-amber-500" />
                  Xuất sắc! Đạt điểm cao từ bài làm trên giấy!
                </div>
              )}

              <div className="mx-auto mt-6 grid max-w-2xl grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl bg-indigo-50 p-4 dark:bg-indigo-950/40">
                  <div className="text-2xl font-black text-indigo-600 dark:text-indigo-400">
                    {gradingSummary.scoreOutOf10}
                  </div>
                  <div className="text-xs font-medium text-slate-500">Điểm hệ 10</div>
                </div>
                <div className="rounded-2xl bg-emerald-50 p-4 dark:bg-emerald-950/40">
                  <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                    {gradingSummary.correct}/{gradingSummary.total}
                  </div>
                  <div className="text-xs font-medium text-slate-500">Câu đúng</div>
                </div>
                <div className="rounded-2xl bg-rose-50 p-4 dark:bg-rose-950/40">
                  <div className="text-2xl font-black text-rose-600 dark:text-rose-400">
                    {gradingSummary.wrong}
                  </div>
                  <div className="text-xs font-medium text-slate-500">Câu sai</div>
                </div>
                <div className="rounded-2xl bg-slate-100 p-4 dark:bg-slate-800">
                  <div className="text-2xl font-black text-slate-800 dark:text-white">
                    {gradingSummary.blank}
                  </div>
                  <div className="text-xs font-medium text-slate-500">Bỏ trống</div>
                </div>
              </div>

              {(gradingSummary.hasTrueFalse || gradingSummary.hasShortAnswer) && (
                <p className="mt-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                  {gradingSummary.usesLinearTrueFalse
                    ? 'Quy đổi tuyến tính: '
                    : 'Quy đổi GDPT 2025: '}
                  <strong>
                    {gradingSummary.totalEarnedWeight}/{gradingSummary.totalMaxWeight}
                  </strong>{' '}
                  trọng số
                  {gradingSummary.mcqCount > 0 && (
                    <>
                      {' '}
                      • Phần I đúng{' '}
                      <strong>
                        {gradingSummary.mcqCorrectCount}/{gradingSummary.mcqCount}
                      </strong>{' '}
                      câu
                    </>
                  )}
                  {gradingSummary.hasTrueFalse && (
                    <>
                      {' '}
                      • Phần II đúng{' '}
                      <strong>
                        {gradingSummary.tfMatchedSubCount}/{gradingSummary.tfTotalSubCount}
                      </strong>{' '}
                      ý Đ/S
                    </>
                  )}
                  {gradingSummary.hasShortAnswer && (
                    <>
                      {' '}
                      • Phần III đúng{' '}
                      <strong>
                        {gradingSummary.shortAnswerCorrectCount}/{gradingSummary.shortAnswerCount}
                      </strong>{' '}
                      câu trả lời ngắn
                    </>
                  )}
                </p>
              )}

              {!user && (
                <div className="mx-auto mt-4 max-w-xl">
                  <GuestNoticeBanner message="Bạn đang chấm ở chế độ khách. Đăng nhập để lưu kết quả OMR lên Cloud & đồng bộ Ngân hàng câu sai." />
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                {savingAttempt ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3.5 py-1.5 text-xs font-bold text-indigo-700 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-300">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Đang lưu vào Lịch sử &amp; Ngân hàng câu sai...
                  </span>
                ) : attemptSaved ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                      <Check className="h-3.5 w-3.5" />
                      {user
                        ? attemptMerged
                          ? 'Đã ghi đè lên lượt chấm OMR trước đó'
                          : attemptUpdated
                            ? 'Đã tự động cập nhật kết quả & Ngân hàng câu sai'
                            : 'Đã tự động lưu vào Lịch sử & Ngân hàng câu sai'
                        : attemptMerged
                          ? 'Đã ghi đè lên lượt chấm OMR trước đó (lưu tạm)'
                          : attemptUpdated
                            ? 'Đã cập nhật tạm trong Lịch sử trình duyệt'
                            : 'Đã tự động lưu tạm vào Lịch sử trình duyệt'}
                    </span>
                    {mergeTargetAttemptId && (
                      <button
                        type="button"
                        disabled={savingAttempt}
                        onClick={() => void handleMergeIntoPreviousAttempt()}
                        className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/50"
                      >
                        Ghi đè lên lượt vừa chấm trước đó
                      </button>
                    )}
                  </>
                ) : duplicateSkipped ? (
                  <div className="mx-auto flex max-w-xl flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                    <span className="font-medium">
                      Tờ phiếu này có cùng bộ đáp án vừa lưu gần đây — đã bỏ qua ghi trùng vào lịch sử.
                    </span>
                    <button
                      type="button"
                      disabled={savingAttempt}
                      onClick={() => void handleSaveAttemptToCloud({ forceNew: true })}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-bold text-amber-800 shadow-xs transition hover:bg-amber-100 disabled:opacity-60 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-900/40"
                    >
                      Vẫn lưu thành lượt mới
                    </button>
                  </div>
                ) : null}

                {saveError && (
                  <p className="w-full text-xs font-semibold text-rose-600 dark:text-rose-400">
                    {saveError}
                  </p>
                )}
              </div>

              <div className="mt-4 flex flex-wrap justify-center gap-3">
                {saveError && !attemptSaved && (
                  <button
                    type="button"
                    disabled={savingAttempt}
                    onClick={() => void handleSaveAttemptToCloud()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-60"
                  >
                    {savingAttempt ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    Thử lưu lại
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setStage('verify')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  Chỉnh sửa lại bài tô
                </button>

                {scanResult?.orientedCanvas && (
                  <button
                    type="button"
                    onClick={() => void handleDownloadScannedJpg()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <Download className="h-4 w-4" /> Tải ảnh phiếu (.jpg)
                  </button>
                )}

                <button
                  type="button"
                  onClick={resetToCapture}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-4 w-4" /> Quét phiếu khác
                </button>
              </div>
            </div>

            {/* Detailed Answer & Explanation Review */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  Chi tiết đáp án &amp; giải thích ({gradedQuestions.length} câu)
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setGradeFilter('all')}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                      gradeFilter === 'all'
                        ? 'bg-indigo-600 text-white'
                        : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    Tất cả ({gradedQuestions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGradeFilter('wrong')}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                      gradeFilter === 'wrong'
                        ? 'bg-rose-600 text-white'
                        : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    Câu sai &amp; bỏ trống ({gradingSummary.wrong + gradingSummary.blank})
                  </button>
                </div>
              </div>

              {gradedQuestions.map((q, idx) => {
                const qNum = idx + 1;
                const isTf = isTrueFalseQuestion(q);
                const isShort = isShortAnswerQuestion(q);
                const picked = answersByQuestionNumber[qNum] ?? null;
                const tfPicked = normalizeTrueFalseSelection(
                  tfAnswersByQuestionNumber[qNum],
                  q.options.length,
                );
                const saPicked = (shortAnswersByQuestionNumber[qNum] ?? '').trim();
                const evalResult = isTf
                  ? evaluateQuestionResult(
                      q,
                      { tfSelected: tfPicked },
                      { isEducationPsych: isEducationPsychQuiz },
                    )
                  : isShort
                    ? evaluateQuestionResult(
                        q,
                        { shortAnswerText: saPicked || null },
                        { isEducationPsych: isEducationPsychQuiz },
                      )
                    : evaluateQuestionResult(q, { selectedIndex: picked });
                const isCorrect = evalResult.isFullyCorrect;
                const isPartialTf =
                  isTf && !isCorrect && evalResult.matchedSubCount > 0;
                if (gradeFilter === 'wrong' && isCorrect) return null;

                const trimmedPassage = q.passage?.trim() || '';
                const prevPassage = idx > 0 ? gradedQuestions[idx - 1].passage?.trim() || '' : '';
                const showGroupPassage = Boolean(trimmedPassage) && trimmedPassage !== prevPassage;
                const passageRange = showGroupPassage
                  ? getPassageRangeAtIndex(gradedQuestions, idx, trimmedPassage)
                  : null;
                const tfExpected = isTf ? getNormalizedTrueFalseAnswers(q) : null;
                const saAccepted = isShort ? getNormalizedShortAnswers(q) : [];

                return (
                  <React.Fragment key={q.id}>
                    {showGroupPassage && passageRange && (
                      <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-5 dark:border-indigo-900/60 dark:bg-indigo-950/20">
                        <div className="cambridge-label mb-2 flex flex-wrap items-center gap-1.5 text-xs font-extrabold tracking-wide text-indigo-700 dark:text-indigo-300">
                          <BookOpen className="h-4 w-4" />
                          <span className="uppercase">Đoạn văn đọc hiểu</span>
                          <span className="font-semibold">
                            ({formatPassageScope(passageRange.startNum, passageRange.endNum, isCambridgeExam)})
                          </span>
                        </div>
                        <div className="cambridge-reading text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                          <MathChemRenderer content={trimmedPassage} />
                        </div>
                      </div>
                    )}

                    <div
                      className={`rounded-2xl border bg-white p-5 dark:bg-slate-900 ${
                        isCorrect
                          ? 'border-emerald-200 dark:border-emerald-900/60'
                          : isPartialTf
                            ? 'border-amber-200 dark:border-amber-900/60'
                            : 'border-rose-200 dark:border-rose-900/60'
                      }`}
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="cambridge-label inline-flex items-center gap-1.5 text-xs font-bold">
                            {isCorrect ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                            ) : isPartialTf ? (
                              <AlertTriangle className="h-4 w-4 text-amber-500" />
                            ) : (
                              <XCircle className="h-4 w-4 text-rose-500" />
                            )}
                            Câu {qNum}
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {isTf
                              ? `Tô: ${formatTfSelectionBadge(tfPicked, isCambridgeExam, q.options.length)}`
                              : isShort
                                ? `Tô: ${saPicked || 'Bỏ trống'}`
                                : `Tô: ${picked !== null ? String.fromCharCode(65 + picked) : 'Bỏ trống'}`}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                              isCorrect
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : isPartialTf
                                  ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                  : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            }`}
                          >
                            {isTf
                              ? `Đúng ${evalResult.matchedSubCount}/${evalResult.totalSubCount} ý (+${evalResult.earnedWeight}/${evalResult.maxWeight}đ)`
                              : isShort
                                ? isCorrect
                                  ? 'Chính xác'
                                  : !saPicked
                                    ? 'Bỏ trống'
                                    : 'Chưa đúng'
                                : isCorrect
                                  ? 'Chính xác'
                                  : picked === null
                                    ? 'Bỏ trống'
                                    : 'Chưa đúng'}
                          </span>
                          {user && (
                            <button
                              type="button"
                              onClick={() =>
                                setReportingId((prev) => (prev === q.id ? null : q.id))
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800"
                            >
                              <AlertTriangle className="h-3 w-3" /> Báo lỗi
                            </button>
                          )}
                        </div>
                      </div>

                      {reportingId === q.id && (
                        <div className="mb-4 flex gap-2 rounded-xl bg-amber-50 p-3 dark:bg-amber-950/30">
                          <input
                            type="text"
                            value={reportReason}
                            onChange={(e) => setReportReason(e.target.value)}
                            placeholder="Mô tả lỗi câu hỏi..."
                            className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSubmitReport(q.id)}
                            className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white"
                          >
                            Gửi
                          </button>
                        </div>
                      )}
                      {reportSent[q.id] && (
                        <div className="mb-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                          Đã gửi góp ý tới tác giả bộ đề!
                        </div>
                      )}

                      <div className="cambridge-question-text mb-3 text-sm font-semibold text-slate-900 dark:text-white">
                        <MathChemRenderer content={q.content} />
                      </div>

                      {isTf && tfExpected ? (
                        <div className="space-y-2">
                          {q.options.map((opt, subIdx) => {
                            const userChoice = tfPicked[subIdx] ?? null;
                            const correctVal = tfExpected[subIdx];
                            const subRight = userChoice === correctVal;
                            const trueLabel = isCambridgeExam ? 'True' : 'Đúng';
                            const falseLabel = isCambridgeExam ? 'False' : 'Sai';

                            return (
                              <div
                                key={subIdx}
                                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm ${
                                  subRight
                                    ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800/70 dark:bg-emerald-950/30'
                                    : 'border-rose-300 bg-rose-50/70 dark:border-rose-800/70 dark:bg-rose-950/30'
                                }`}
                              >
                                <div className="min-w-0 flex-1 leading-relaxed text-slate-800 dark:text-slate-200">
                                  <strong className="mr-1.5">{getTrueFalseSubLabel(subIdx)})</strong>
                                  <MathChemRenderer content={opt} inline />
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5 text-xs font-bold">
                                  <span
                                    className={`rounded-md px-2 py-0.5 ${
                                      subRight
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-rose-600 text-white'
                                    }`}
                                  >
                                    {userChoice === null
                                      ? 'Bỏ trống'
                                      : `Tô: ${userChoice ? trueLabel : falseLabel}`}
                                  </span>
                                  {!subRight && (
                                    <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-200">
                                      Đáp án: {correctVal ? trueLabel : falseLabel}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : isShort ? (
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div
                            className={`rounded-xl border p-3.5 text-sm ${
                              isCorrect
                                ? 'border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100'
                                : 'border-rose-400 bg-rose-50 text-rose-950 dark:bg-rose-950/40 dark:text-rose-100'
                            }`}
                          >
                            <div className="text-[11px] font-bold uppercase opacity-75">
                              Đáp án đọc từ phiếu
                            </div>
                            <div className="mt-1 font-mono text-base font-extrabold">
                              {saPicked || 'Bỏ trống'}
                            </div>
                          </div>
                          <div className="rounded-xl border border-emerald-400 bg-emerald-50/70 p-3.5 text-sm text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100">
                            <div className="text-[11px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                              Đáp án chuẩn
                            </div>
                            <div className="mt-1 font-mono text-base font-extrabold">
                              {formatShortAnswerKey(q, true)}
                            </div>
                            {saAccepted.length > 1 && (
                              <div className="mt-1 text-[11px] opacity-80">
                                Chấp nhận: {saAccepted.join(' | ')}
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {q.options.map((opt, optIdx) => {
                            const isRightOpt = optIdx === q.correct_index;
                            const isPicked = optIdx === picked;
                            let cls =
                              'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/50';
                            if (isRightOpt) {
                              cls =
                                'border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100';
                            } else if (isPicked) {
                              cls =
                                'border-rose-500 bg-rose-50 text-rose-950 dark:bg-rose-950/40 dark:text-rose-100';
                            }

                            return (
                              <div
                                key={optIdx}
                                className={`cambridge-option min-w-0 rounded-xl border p-3.5 text-sm leading-relaxed ${cls}`}
                              >
                                <strong className="mr-1.5">{String.fromCharCode(65 + optIdx)}.</strong>
                                <MathChemRenderer content={opt} inline />
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {q.explanation && (
                        <div className="cambridge-explanation mt-3 rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                          <strong className="cambridge-label text-indigo-600 dark:text-indigo-400">
                            Giải thích:{' '}
                          </strong>
                          <MathChemRenderer content={q.explanation} />
                        </div>
                      )}
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Hidden Printable OMR Sheet when triggered from OmrScanPage */}
      {selectedQuiz && questions.length > 0 && (
        <div
          className={`${
            preparingPrint
              ? 'fixed top-0 -left-[9999px] opacity-0 pointer-events-none print:static print:left-0 print:opacity-100 print:block'
              : 'hidden print:block'
          }`}
        >
          <OmrAnswerSheet
            quiz={selectedQuiz}
            totalQuestions={gradedQuestions.length}
            mcqCount={omrSplit.mcqCount}
            tfCount={omrSplit.tfCount}
            shortCount={omrSplit.shortCount}
            tfStatementCounts={omrSplit.tfStatementCounts}
            qrDataUrl={printQrUrl}
          />
        </div>
      )}
    </>
  );
};
