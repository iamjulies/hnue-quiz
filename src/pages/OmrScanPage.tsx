import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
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
  Trash2,
  Trophy,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { queryPublicWithFallback, supabase } from '../lib/supabase';
import { cfAttempts, cfMedia, cfReports, isCfPrimaryActive } from '../lib/cfDataApi';
import { isAdminEmail } from '../lib/admin';
import { useAuth } from '../lib/auth';
import { getCached, invalidateCache, loadSWR, setCached } from '../lib/cache';
import { launchCelebrationFireworks } from '../lib/celebration';
import { getCourseColor } from '../lib/courseColors';
import { isEnglishQuizContext } from '../lib/ai';
import { deleteGuestAttempt, getGuestAttempts, saveGuestAttempt } from '../lib/guestStorage';
import { syncUserWrongBankBatch } from '../lib/wrongBank';
import { printWithKatexReady, sanitizeFileTitle } from '../lib/print';
import { normalizeVietnamese } from '../lib/vietnamese';
import {
  getOmrShortAnswerWarnings,
  OMR_MAX_DROPDOWN_QUESTIONS,
  OMR_MAX_QUESTIONS,
  OMR_MAX_SHORT_QUESTIONS,
  OMR_MAX_TF_QUESTIONS,
  type OmrDropdownShapeSpec,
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
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
  getTrueFalseSubLabel,
  isDropdownMatchQuestion,
  isEducationPsychCourseContext,
  isMatrixTheoryCourseContext,
  isMcqQuestion,
  isMultiSelectQuestion,
  isShortAnswerQuestion,
  isTrueFalseQuestion,
  normalizeTrueFalseSelection,
  orderQuestionsByPartAndShuffle,
  summarizeSessionResults,
} from '../lib/scoring';
import { buildDropdownPrintBank } from '../lib/print';
import type { Question, Quiz, TrueFalseSelectionTuple } from '../types/database';
import { MathChemRenderer } from '../components/MathChemRenderer';
import { GuestNoticeBanner } from '../components/GuestNoticeBanner';
import { OmrAnswerSheet, generateOmrQrDataUrl } from '../components/OmrAnswerSheet';
import { OmrSourcePanel } from '../components/omr/OmrSourcePanel';
import { OmrManualReviewPanel } from '../components/omr/OmrManualReviewPanel';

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
    if (isCfPrimaryActive()) {
      const r2Uploaded = await cfMedia.upload({
        bucket: 'omr-scans',
        blob,
        ext,
        attemptId,
      });
      const r2StoragePath = r2Uploaded.storagePath || `r2:${r2Uploaded.key}`;
      await cfAttempts.update(attemptId, { omr_image_path: r2StoragePath });
      const rowsWithImages = await cfAttempts.list({ hasOmrImage: true, limit: 50 });
      if (rowsWithImages.length > MAX_STORED_OMR_IMAGES_PER_USER) {
        const staleRows = rowsWithImages.slice(MAX_STORED_OMR_IMAGES_PER_USER);
        const stalePaths = staleRows
          .map((r) => r.omr_image_path)
          .filter((p): p is string => typeof p === 'string' && p.length > 0 && p !== r2StoragePath);
        const staleIds = staleRows.map((r) => r.id).filter((id) => id !== attemptId);
        const staleR2Paths = stalePaths.filter((p) => p.startsWith('r2:'));
        const staleSupaPaths = stalePaths.filter((p) => !p.startsWith('r2:'));
        if (staleR2Paths.length > 0) {
          await cfMedia.removeKeys(staleR2Paths).catch(() => {});
        }
        if (staleSupaPaths.length > 0) {
          await supabase.storage.from(OMR_SCAN_BUCKET).remove(staleSupaPaths);
        }
        if (staleIds.length > 0) {
          await cfAttempts.clearOmrImagePaths(staleIds);
        }
      }
      return r2StoragePath;
    }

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
  multiCount: number;
  tfCount: number;
  shortCount: number;
  dropdownCount: number;
  multiOptionCounts: number[];
  tfStatementCounts: number[];
  dropdownSpecs: OmrDropdownShapeSpec[];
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
  const multi = ordered
    .filter((q) => isMultiSelectQuestion(q))
    .slice(0, Math.max(0, OMR_MAX_QUESTIONS - mcq.length));
  const tf = ordered
    .filter((q) => isTrueFalseQuestion(q))
    .slice(0, OMR_MAX_TF_QUESTIONS);
  const short = ordered
    .filter((q) => isShortAnswerQuestion(q))
    .slice(0, OMR_MAX_SHORT_QUESTIONS);
  const dropdown = ordered
    .filter((q) => isDropdownMatchQuestion(q))
    .slice(0, OMR_MAX_DROPDOWN_QUESTIONS);
  const multiOptionCounts = multi.map((q) => Math.max(4, Math.min(6, q.options?.length || 4)));
  const tfStatementCounts = tf.map((q) => Math.max(2, Math.min(10, q.options.length)));
  const dropdownSpecs: OmrDropdownShapeSpec[] = dropdown.map((q) => {
    const items = getNormalizedMatchItems(q);
    const { bank } = buildDropdownPrintBank(items);
    return {
      subCount: Math.max(2, Math.min(6, items.length || 2)),
      choiceCount: Math.max(2, Math.min(9, bank.length || 2)),
    };
  });
  return {
    orderedQuestions: [...mcq, ...multi, ...tf, ...short, ...dropdown],
    mcqCount: mcq.length,
    multiCount: multi.length,
    tfCount: tf.length,
    shortCount: short.length,
    dropdownCount: dropdown.length,
    multiOptionCounts,
    tfStatementCounts,
    dropdownSpecs,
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
  const [searchParams] = useSearchParams();
  const preloadQuizId = paramQuizId || searchParams.get('quizId');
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
  const [multiAnswersByQuestionNumber, setMultiAnswersByQuestionNumber] = useState<
    Record<number, number[]>
  >({});
  const [dropdownChoiceIdxByQuestionNumber, setDropdownChoiceIdxByQuestionNumber] = useState<
    Record<number, (number | null)[]>
  >({});
  const [resolvedAmbiguous, setResolvedAmbiguous] = useState<Record<number, boolean>>({});
  const [resolvedMulti, setResolvedMulti] = useState<Record<number, boolean>>({});
  const [resolvedTfSub, setResolvedTfSub] = useState<Record<string, boolean>>({});
  const [resolvedShort, setResolvedShort] = useState<Record<number, boolean>>({});
  const [resolvedDropdownSub, setResolvedDropdownSub] = useState<Record<string, boolean>>({});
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

  // Multi-sheet session batch table & CSV export
  const [sessionResults, setSessionResults] = useState<
    {
      id: string;
      studentName: string;
      quizTitle: string;
      quizCode: string;
      score10: number;
      correct: number;
      wrong: number;
      blank: number;
      total: number;
      timestamp: string;
    }[]
  >([]);
  const [studentNameInput, setStudentNameInput] = useState('');
  const [addedCurrentToSession, setAddedCurrentToSession] = useState(false);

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
  const celebratedGradeRef = useRef(false);
  const celebrationCleanupRef = useRef<(() => void) | null>(null);

  // Load quiz directory for manual picker fallback
  useEffect(() => {
    let active = true;
    void loadSWR<Quiz[]>(
      'omr:directory:v1',
      async () => {
        const { data, error } = await queryPublicWithFallback((client) =>
          client
            .from('quizzes')
            .select(
              'id, title, share_code, course_id, visibility, is_official, created_at, updated_at, course:courses(id, code, name, category), questions(count)',
            )
            .eq('visibility', 'public')
            .order('is_official', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(120),
        );
        if (error) throw error;
        return (
          (data as unknown as Array<Quiz & { questions?: Array<{ count: number }> }>) ?? []
        ).map((q) => ({
            ...q,
            question_count: q.questions?.[0]?.count ?? 0,
          }),
        );
      },
      (list) => {
        if (active) setQuizList(list);
      },
      { ttlMs: 5 * 60 * 1000, persist: true, isActive: () => active },
    );
    return () => {
      active = false;
    };
  }, []);

  const fetchQuizAndQuestions = useCallback(
    async (targetQuizId: string): Promise<{ quiz: Quiz; questions: Question[] } | null> => {
      setLoadingQuiz(true);
      setQuizLoadError('');
      try {
        const qRes = await supabase
          .from('quizzes')
          .select(
            'id, course_id, title, description, author_id, visibility, share_code, time_limit_minutes, shuffle_questions, shuffle_options, source_type, difficulty, language, purpose, is_official, is_archived, is_author_featured, created_at, updated_at, course:courses(id, code, name, category, school), author:profiles!quizzes_author_id_fkey(id, full_name, student_class, faculty, school)',
          )
          .eq('id', targetQuizId)
          .maybeSingle();

        if (qRes.error || !qRes.data) {
          setQuizLoadError('Không tìm thấy bộ đề tương ứng với mã QR hoặc lựa chọn này.');
          return null;
        }
        const loadedQuiz = qRes.data as unknown as Quiz;
        const isRecentlyUpdated =
          Boolean(loadedQuiz.updated_at) &&
          Date.now() - new Date(loadedQuiz.updated_at).getTime() < 5 * 60 * 1000;
        const canUsePublicCache =
          loadedQuiz.visibility === 'public' &&
          (!user || (user.id !== loadedQuiz.author_id && !isAdminEmail(user.email))) &&
          !isRecentlyUpdated;

        const omrQuestionsCacheKey = `omr:questions:${targetQuizId}:${loadedQuiz.updated_at || ''}`;
        let loadedQuestions: Question[] | null = null;
        if (canUsePublicCache) {
          const cached = getCached<Question[]>(omrQuestionsCacheKey, 10 * 60 * 1000, {
            persist: true,
          });
          if (cached && !cached.isStale) {
            loadedQuestions = cached.data;
          }
        }

        if (!loadedQuestions) {
          const questionCols =
            'id, quiz_id, question_type, passage, content, options, correct_index, correct_indices, tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index';
          const runQuestions = (client: typeof supabase) =>
            client
              .from('questions')
              .select(questionCols)
              .eq('quiz_id', targetQuizId)
              .order('order_index');
          const qsRes = canUsePublicCache
            ? await queryPublicWithFallback(runQuestions)
            : await runQuestions(supabase);
          loadedQuestions = (qsRes.data as Question[]) ?? [];
          if (canUsePublicCache && loadedQuestions.length > 0) {
            setCached(omrQuestionsCacheKey, loadedQuestions, { persist: true });
          }
        }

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
    [user],
  );

  // Preload quiz if navigated from QuizPage (`/omr/:quizId`) or QuizCard (`/omr?quizId=...`)
  useEffect(() => {
    if (!preloadQuizId) return;
    void fetchQuizAndQuestions(preloadQuizId);
  }, [preloadQuizId, fetchQuizAndQuestions]);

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
    const initialMultiAnswers: Record<number, number[]> = {};
    for (const q of result.questions) {
      if (q.isMultiSelect) {
        initialMultiAnswers[q.questionNumber] = q.selectedIndices ?? [];
      }
    }
    for (const mQ of result.multiQuestions || []) {
      initialMultiAnswers[mQ.questionNumber] = mQ.selectedIndices ?? [];
    }
    const initialDropdownChoices: Record<number, (number | null)[]> = {};
    for (const ddQ of result.dropdownQuestions || []) {
      initialDropdownChoices[ddQ.questionNumber] = ddQ.subItems.map((s) => s.selectedChoiceIndex);
    }
    setAnswersByQuestionNumber(initialAnswers);
    setTfAnswersByQuestionNumber(initialTfAnswers);
    setShortAnswersByQuestionNumber(initialShortAnswers);
    setMultiAnswersByQuestionNumber(initialMultiAnswers);
    setDropdownChoiceIdxByQuestionNumber(initialDropdownChoices);
    setResolvedAmbiguous({});
    setResolvedMulti({});
    setResolvedTfSub({});
    setResolvedShort({});
    setResolvedDropdownSub({});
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
        knownMultiCount: currentSplit ? currentSplit.multiCount : undefined,
        knownTfCount: currentSplit ? currentSplit.tfCount : undefined,
        knownShortCount: currentSplit ? currentSplit.shortCount : undefined,
        knownDropdownCount: currentSplit ? currentSplit.dropdownCount : undefined,
        knownMultiOptionCounts: currentSplit ? currentSplit.multiOptionCounts : undefined,
        knownTfStatementCounts: currentSplit ? currentSplit.tfStatementCounts : undefined,
        knownDropdownSpecs: currentSplit ? currentSplit.dropdownSpecs : undefined,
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
        const exactMulti = exactSplit
          ? exactSplit.multiCount
          : initialScan.qrPayload.multiCount ?? initialScan.detectedMultiCount;
        const exactTf = exactSplit
          ? exactSplit.tfCount
          : initialScan.qrPayload.tfCount ?? initialScan.detectedTfCount;
        const exactShort = exactSplit
          ? exactSplit.shortCount
          : initialScan.qrPayload.shortCount ?? initialScan.detectedShortCount;
        const exactDropdown = exactSplit
          ? exactSplit.dropdownCount
          : initialScan.qrPayload.dropdownCount ?? initialScan.detectedDropdownCount;
        const exactTfCounts = exactSplit
          ? exactSplit.tfStatementCounts
          : initialScan.qrPayload.tfStatementCounts ?? initialScan.detectedTfStatementCounts;
        const exactTotal = exactMcq + exactMulti + exactTf + exactShort + exactDropdown;

        const sameTfCounts =
          exactTfCounts.length === initialScan.detectedTfStatementCounts.length &&
          exactTfCounts.every((v, idx) => v === initialScan.detectedTfStatementCounts[idx]);

        if (
          exactMcq !== initialScan.detectedMcqCount ||
          exactMulti !== initialScan.detectedMultiCount ||
          exactTf !== initialScan.detectedTfCount ||
          exactShort !== initialScan.detectedShortCount ||
          exactDropdown !== initialScan.detectedDropdownCount ||
          !sameTfCounts
        ) {
          const regraded = gradeOrientedOmrCanvas({
            orientedCanvas: initialScan.orientedCanvas,
            corners: initialScan.corners,
            totalQuestions: exactTotal,
            mcqCount: exactMcq,
            multiCount: exactMulti,
            tfCount: exactTf,
            shortCount: exactShort,
            dropdownCount: exactDropdown,
            multiOptionCounts: exactSplit?.multiOptionCounts,
            tfStatementCounts: exactTfCounts,
            dropdownSpecs: exactSplit?.dropdownSpecs,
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
      multiCount: split.orderedQuestions.length > 0 ? split.multiCount : 0,
      tfCount: split.orderedQuestions.length > 0 ? split.tfCount : 0,
      shortCount: split.orderedQuestions.length > 0 ? split.shortCount : 0,
      dropdownCount: split.orderedQuestions.length > 0 ? split.dropdownCount : 0,
      multiOptionCounts:
        split.orderedQuestions.length > 0 ? split.multiOptionCounts : undefined,
      tfStatementCounts:
        split.orderedQuestions.length > 0 ? split.tfStatementCounts : undefined,
      dropdownSpecs: split.orderedQuestions.length > 0 ? split.dropdownSpecs : undefined,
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
      const targetMulti = split
        ? split.multiCount
        : scanResult.qrPayload?.multiCount ?? scanResult.detectedMultiCount;
      const targetTf = split
        ? split.tfCount
        : scanResult.qrPayload?.tfCount ?? scanResult.detectedTfCount;
      const targetShort = split
        ? split.shortCount
        : scanResult.qrPayload?.shortCount ?? scanResult.detectedShortCount;
      const targetDropdown = split
        ? split.dropdownCount
        : scanResult.qrPayload?.dropdownCount ?? scanResult.detectedDropdownCount;
      const targetTfCounts = split
        ? split.tfStatementCounts
        : scanResult.qrPayload?.tfStatementCounts ?? scanResult.detectedTfStatementCounts;
      const hasKnownTotals =
        targetMcq + targetMulti + targetTf + targetShort + targetDropdown > 0;
      const totalCount = hasKnownTotals
        ? targetMcq + targetMulti + targetTf + targetShort + targetDropdown
        : scanResult.qrPayload?.totalQuestions || scanResult.detectedLayoutQuestions || 40;
      const useLocal =
        overrideLocalRefinement !== undefined ? overrideLocalRefinement : enableLocalRefinement;
      try {
        const updated = gradeOrientedOmrCanvas({
          orientedCanvas: scanResult.orientedCanvas,
          corners: nextCorners,
          totalQuestions: totalCount,
          mcqCount: hasKnownTotals ? targetMcq : undefined,
          multiCount: hasKnownTotals ? targetMulti : undefined,
          tfCount: hasKnownTotals ? targetTf : undefined,
          shortCount: hasKnownTotals ? targetShort : undefined,
          dropdownCount: hasKnownTotals ? targetDropdown : undefined,
          multiOptionCounts: split?.multiOptionCounts,
          tfStatementCounts: targetTf > 0 ? targetTfCounts : undefined,
          dropdownSpecs: split?.dropdownSpecs,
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
        const nextMultiAns: Record<number, number[]> = {};
        for (const q of updated.questions) {
          if (q.isMultiSelect) nextMultiAns[q.questionNumber] = q.selectedIndices ?? [];
        }
        for (const mQ of updated.multiQuestions || []) {
          nextMultiAns[mQ.questionNumber] = mQ.selectedIndices ?? [];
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
        const nextDropdownChoices: Record<number, (number | null)[]> = {};
        for (const ddQ of updated.dropdownQuestions || []) {
          nextDropdownChoices[ddQ.questionNumber] = ddQ.subItems.map((s) => s.selectedChoiceIndex);
        }
        setAnswersByQuestionNumber(nextAns);
        setMultiAnswersByQuestionNumber(nextMultiAns);
        setTfAnswersByQuestionNumber(nextTfAns);
        setShortAnswersByQuestionNumber(nextShortAns);
        setDropdownChoiceIdxByQuestionNumber(nextDropdownChoices);
        setResolvedAmbiguous({});
        setResolvedMulti({});
        setResolvedTfSub({});
        setResolvedShort({});
        setResolvedDropdownSub({});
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
        const effectiveMulti = multiAnswersByQuestionNumber[q.questionNumber] ?? q.selectedIndices ?? [];
        const isAmbiguous = q.status === 'ambiguous' && !resolvedAmbiguous[q.questionNumber];

        q.bubbleCenters.forEach((pt, optIdx) => {
          const isChosen = q.isMultiSelect
            ? effectiveMulti.includes(optIdx)
            : effectiveSelected === optIdx;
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
      for (const mQ of scanResult.multiQuestions || []) {
        const effectiveMulti =
          multiAnswersByQuestionNumber[mQ.questionNumber] ?? mQ.selectedIndices ?? [];
        const isAmbiguous = mQ.status === 'ambiguous' && !resolvedMulti[mQ.questionNumber];

        mQ.bubbleCenters.forEach((pt, optIdx) => {
          const isChosen = effectiveMulti.includes(optIdx);
          const r = Math.max(6, mQ.bubblePixelRadius * 1.05);

          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);

          if (isChosen) {
            ctx.fillStyle = isAmbiguous ? 'rgba(245, 158, 11, 0.35)' : 'rgba(99, 102, 241, 0.36)';
            ctx.fill();
            ctx.strokeStyle = isAmbiguous ? '#d97706' : '#4f46e5';
            ctx.lineWidth = Math.max(2.4, scanResult.imageWidth * 0.0026);
            ctx.stroke();
          } else if (isAmbiguous && (mQ.scores[optIdx] ?? 0) >= 0.16) {
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = Math.max(1.8, scanResult.imageWidth * 0.0018);
            ctx.setLineDash([4, 3]);
            ctx.stroke();
            ctx.setLineDash([]);
          } else {
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
            ctx.lineWidth = Math.max(1, scanResult.imageWidth * 0.001);
            ctx.stroke();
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
        const manualText = shortAnswersByQuestionNumber[saQ.questionNumber];
        const isManuallyEdited =
          manualText !== undefined &&
          (Boolean(resolvedShort[saQ.questionNumber]) || manualText !== saQ.value);
        const isQAmbiguous = saQ.hasAmbiguous && !resolvedShort[saQ.questionNumber];
        saQ.columns.forEach((col) => {
          const colAmbig =
            !isManuallyEdited &&
            isQAmbiguous &&
            (col.status === 'ambiguous' || saQ.skippedMiddleCols.includes(col.colIndex));
          const r = Math.max(4, col.bubblePixelRadius * 1.05);
          const targetChar = isManuallyEdited ? manualText[col.colIndex] ?? null : null;
          col.bubbleCenters.forEach((bInfo, idx) => {
            const pt = bInfo.point;
            const isChosen = isManuallyEdited
              ? targetChar !== null && bInfo.char === targetChar
              : col.selectedRowIndex === bInfo.rowIndex && col.status !== 'blank';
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
      for (const ddQ of scanResult.dropdownQuestions || []) {
        const chosenIndices = dropdownChoiceIdxByQuestionNumber[ddQ.questionNumber];
        ddQ.subItems.forEach((sub) => {
          const pickedIdx = chosenIndices ? chosenIndices[sub.subIndex] : sub.selectedChoiceIndex;
          const isAmbig =
            sub.status === 'ambiguous' &&
            !resolvedDropdownSub[`${ddQ.questionNumber}-${sub.subIndex}`];
          sub.bubbleCenters.forEach((pt, cIdx) => {
            const isChosen = pickedIdx === cIdx;
            const r = Math.max(5, sub.bubblePixelRadius * 1.05);
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
            if (isChosen) {
              ctx.fillStyle = isAmbig ? 'rgba(245, 158, 11, 0.35)' : 'rgba(20, 184, 166, 0.34)';
              ctx.fill();
              ctx.strokeStyle = isAmbig ? '#d97706' : '#0d9488';
              ctx.lineWidth = Math.max(2.2, scanResult.imageWidth * 0.0024);
              ctx.stroke();
            } else if (isAmbig && (sub.scores[cIdx] ?? 0) >= 0.15) {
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
    multiAnswersByQuestionNumber,
    tfAnswersByQuestionNumber,
    shortAnswersByQuestionNumber,
    dropdownChoiceIdxByQuestionNumber,
    resolvedAmbiguous,
    resolvedMulti,
    resolvedTfSub,
    resolvedShort,
    resolvedDropdownSub,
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

  const handleManualToggleMultiAnswer = (qNum: number, optIdx: number) => {
    setMultiAnswersByQuestionNumber((prev) => {
      const current = prev[qNum] ?? [];
      const next = current.includes(optIdx)
        ? current.filter((i) => i !== optIdx)
        : [...current, optIdx].sort((a, b) => a - b);
      return { ...prev, [qNum]: next };
    });
    setResolvedMulti((prev) => ({ ...prev, [qNum]: true }));
  };

  const handleManualSelectDropdownChoice = (
    qNum: number,
    subIdx: number,
    choiceIdx: number | null,
  ) => {
    setDropdownChoiceIdxByQuestionNumber((prev) => {
      const current = [...(prev[qNum] ?? [])];
      current[subIdx] = choiceIdx;
      return { ...prev, [qNum]: current };
    });
    setResolvedDropdownSub((prev) => ({ ...prev, [`${qNum}-${subIdx}`]: true }));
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
    const multiAmbig = (scanResult.multiQuestions || []).filter(
      (mQ) => mQ.status === 'ambiguous' && !resolvedMulti[mQ.questionNumber],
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
    const dropdownAmbig = (scanResult.dropdownQuestions || []).reduce(
      (sum, ddQ) =>
        sum +
        ddQ.subItems.filter(
          (sub) =>
            sub.status === 'ambiguous' &&
            !resolvedDropdownSub[`${ddQ.questionNumber}-${sub.subIndex}`],
        ).length,
      0,
    );
    return mcqAmbig + multiAmbig + tfAmbig + shortAmbig + dropdownAmbig;
  }, [scanResult, resolvedAmbiguous, resolvedMulti, resolvedTfSub, resolvedShort, resolvedDropdownSub]);

  const isEducationPsychQuiz = useMemo(
    () =>
      isEducationPsychCourseContext({
        courseCode: selectedQuiz?.course?.code,
        courseName: selectedQuiz?.course?.name,
        title: selectedQuiz?.title,
      }),
    [selectedQuiz],
  );
  const isMatrixTheoryQuiz = useMemo(
    () =>
      isMatrixTheoryCourseContext({
        courseCode: selectedQuiz?.course?.code,
        courseName: selectedQuiz?.course?.name,
        title: selectedQuiz?.title,
      }),
    [selectedQuiz],
  );

  const resolveDropdownAnswersMap = useCallback(
    (q: Question, qNum: number): Record<string, string> => {
      const items = getNormalizedMatchItems(q);
      const { bank } = buildDropdownPrintBank(items);
      const pickedIndices = dropdownChoiceIdxByQuestionNumber[qNum] ?? [];
      const map: Record<string, string> = {};
      items.forEach((_, idx) => {
        const choiceIdx = pickedIndices[idx];
        if (typeof choiceIdx === 'number' && choiceIdx >= 0 && choiceIdx < bank.length) {
          map[String(idx)] = bank[choiceIdx];
        }
      });
      return map;
    },
    [dropdownChoiceIdxByQuestionNumber],
  );

  const gradingSummary = useMemo(() => {
    const mcqById: Record<string, number | undefined> = {};
    const tfById: Record<string, TrueFalseSelectionTuple | undefined> = {};
    const shortById: Record<string, string | undefined> = {};
    const multiById: Record<string, number[] | undefined> = {};
    const dropdownById: Record<string, Record<string, string> | undefined> = {};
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
          { isEducationPsych: isEducationPsychQuiz, isMatrixTheory: isMatrixTheoryQuiz },
        );
        if (!ev.isAnsweredAny) blank++;
        else if (!ev.isFullyCorrect) wrong++;
      } else if (isMultiSelectQuestion(q)) {
        const pickedIndices = multiAnswersByQuestionNumber[qNum] ?? [];
        if (pickedIndices.length > 0) multiById[q.id] = pickedIndices;
        const ev = evaluateQuestionResult(q, { selectedIndices: pickedIndices });
        if (!ev.isAnsweredAny) blank++;
        else if (!ev.isFullyCorrect) wrong++;
      } else if (isDropdownMatchQuestion(q)) {
        const matchMap = resolveDropdownAnswersMap(q, qNum);
        if (Object.keys(matchMap).length > 0) dropdownById[q.id] = matchMap;
        const ev = evaluateQuestionResult(q, { matchAnswers: matchMap });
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
      isMatrixTheory: isMatrixTheoryQuiz,
      shortAnswers: shortById,
      multiSelectAnswers: multiById,
      dropdownMatchAnswers: dropdownById,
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
    multiAnswersByQuestionNumber,
    resolveDropdownAnswersMap,
    isEducationPsychQuiz,
  ]);

  useEffect(() => {
    if (stage !== 'graded') {
      celebratedGradeRef.current = false;
      celebrationCleanupRef.current?.();
      celebrationCleanupRef.current = null;
      return;
    }
    if (gradingSummary.scoreOutOf10 < 8.5 || celebratedGradeRef.current) return;
    celebratedGradeRef.current = true;
    celebrationCleanupRef.current = launchCelebrationFireworks();
  }, [stage, gradingSummary.scoreOutOf10]);

  useEffect(() => {
    return () => {
      celebrationCleanupRef.current?.();
      celebrationCleanupRef.current = null;
    };
  }, []);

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
            if (isCfPrimaryActive()) {
              const recentAttempts = await cfAttempts
                .list({ quizId: selectedQuiz.id, limit: 3, includeAnswers: true })
                .catch(() => []);
              for (const row of recentAttempts) {
                const rowAnswers = Array.isArray(row.answers) ? row.answers : [];
                if (
                  buildFingerprintFromAnswerPairs(selectedQuiz.id, gradedQuestions, rowAnswers) ===
                  currentFingerprint
                ) {
                  isDuplicate = true;
                  rememberLocalOmrFingerprint(user.id, currentFingerprint);
                  break;
                }
              }
            } else {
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

        const answerPayloads = gradedQuestions.map((q, idx) => {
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
              selected_indices: null,
              tf_selected: tfSelected,
              short_answer_text: null,
              match_answers: null,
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
              selected_indices: null,
              tf_selected: null,
              short_answer_text: rawText || null,
              match_answers: null,
              earned_ratio: evalRes.earnedRatio,
              is_correct: evalRes.isFullyCorrect,
            };
          }
          if (isMultiSelectQuestion(q)) {
            const pickedIndices = multiAnswersByQuestionNumber[qNum] ?? [];
            const evalRes = evaluateQuestionResult(q, { selectedIndices: pickedIndices });
            return {
              question_id: q.id,
              selected_index: null,
              selected_indices: pickedIndices,
              tf_selected: null,
              short_answer_text: null,
              match_answers: null,
              earned_ratio: evalRes.earnedRatio,
              is_correct: evalRes.isFullyCorrect,
            };
          }
          if (isDropdownMatchQuestion(q)) {
            const matchMap = resolveDropdownAnswersMap(q, qNum);
            const evalRes = evaluateQuestionResult(q, { matchAnswers: matchMap });
            return {
              question_id: q.id,
              selected_index: null,
              selected_indices: null,
              tf_selected: null,
              short_answer_text: null,
              match_answers: matchMap,
              earned_ratio: evalRes.earnedRatio,
              is_correct: evalRes.isFullyCorrect,
            };
          }
          const selected = answersByQuestionNumber[qNum] ?? null;
          const evalRes = evaluateQuestionResult(q, { selectedIndex: selected });
          return {
            question_id: q.id,
            selected_index: selected,
            selected_indices: null,
            tf_selected: null,
            short_answer_text: null,
            match_answers: null,
            earned_ratio: evalRes.earnedRatio,
            is_correct: evalRes.isFullyCorrect,
          };
        });

        if (isCfPrimaryActive()) {
          if (attemptId) {
            await cfAttempts.update(attemptId, {
              score: gradingSummary.scoreOutOf10,
              correct_count: gradingSummary.correct,
              total_questions: gradedQuestions.length,
              completed_at: nowIso,
              answers: answerPayloads,
            });
          } else {
            const saved = await cfAttempts.saveWithAnswers({
              quiz_id: selectedQuiz.id,
              mode: 'study',
              score: gradingSummary.scoreOutOf10,
              correct_count: gradingSummary.correct,
              total_questions: gradedQuestions.length,
              duration_seconds: estimatedSeconds,
              tab_switch_count: 0,
              completed_at: nowIso,
              answers: answerPayloads,
            });
            attemptId = saved.id;
            savedAttemptIdRef.current = attemptId;
          }
        } else {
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

          const answerRows = answerPayloads.map((row) => ({
            attempt_id: attemptId!,
            ...row,
          }));
          const { error: ansErr } = await supabase.from('attempt_answers').insert(answerRows);
          if (ansErr) {
            setSaveError(
              `Không thể ghi chi tiết câu trả lời vào Ngân hàng câu sai: ${ansErr.message}`,
            );
            return;
          }
        }

        try {
          await syncUserWrongBankBatch({
            userId: user.id,
            mode: 'omr',
            entries: answerPayloads.map((row) => ({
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
            const existingTarget = isCfPrimaryActive()
              ? await cfAttempts
                  .getWithAnswers(mergeCandidate.id)
                  .then((r) => ({ id: r.attempt.id }))
                  .catch(() => null)
              : (
                  await supabase
                    .from('attempts')
                    .select('id')
                    .eq('id', mergeCandidate.id)
                    .eq('user_id', user.id)
                    .maybeSingle()
                ).data;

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
        invalidateCache('user-progress:');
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
        const mergeAnswerPayloads = gradedQuestions.map((q, idx) => {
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
              selected_indices: null,
              tf_selected: tfSelected,
              short_answer_text: null,
              match_answers: null,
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
              selected_indices: null,
              tf_selected: null,
              short_answer_text: rawText || null,
              match_answers: null,
              earned_ratio: evalRes.earnedRatio,
              is_correct: evalRes.isFullyCorrect,
            };
          }
          if (isMultiSelectQuestion(q)) {
            const pickedIndices = multiAnswersByQuestionNumber[qNum] ?? [];
            const evalRes = evaluateQuestionResult(q, { selectedIndices: pickedIndices });
            return {
              question_id: q.id,
              selected_index: null,
              selected_indices: pickedIndices,
              tf_selected: null,
              short_answer_text: null,
              match_answers: null,
              earned_ratio: evalRes.earnedRatio,
              is_correct: evalRes.isFullyCorrect,
            };
          }
          if (isDropdownMatchQuestion(q)) {
            const matchMap = resolveDropdownAnswersMap(q, qNum);
            const evalRes = evaluateQuestionResult(q, { matchAnswers: matchMap });
            return {
              question_id: q.id,
              selected_index: null,
              selected_indices: null,
              tf_selected: null,
              short_answer_text: null,
              match_answers: matchMap,
              earned_ratio: evalRes.earnedRatio,
              is_correct: evalRes.isFullyCorrect,
            };
          }
          const selected = answersByQuestionNumber[qNum] ?? null;
          const evalRes = evaluateQuestionResult(q, { selectedIndex: selected });
          return {
            question_id: q.id,
            selected_index: selected,
            selected_indices: null,
            tf_selected: null,
            short_answer_text: null,
            match_answers: null,
            earned_ratio: evalRes.earnedRatio,
            is_correct: evalRes.isFullyCorrect,
          };
        });

        if (isCfPrimaryActive()) {
          await cfAttempts.update(targetId, {
            score: gradingSummary.scoreOutOf10,
            correct_count: gradingSummary.correct,
            total_questions: gradedQuestions.length,
            completed_at: nowIso,
            answers: mergeAnswerPayloads,
          });
        } else {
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

          const answerRows = mergeAnswerPayloads.map((row) => ({
            attempt_id: targetId,
            ...row,
          }));
          const { error: insAnsErr } = await supabase.from('attempt_answers').insert(answerRows);
          if (insAnsErr) {
            setSaveError(`Không thể ghi chi tiết câu trả lời mới: ${insAnsErr.message}`);
            return;
          }
        }

        try {
          await syncUserWrongBankBatch({
            userId: user.id,
            mode: 'omr',
            entries: mergeAnswerPayloads.map((row) => ({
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
          if (isCfPrimaryActive()) {
            await cfAttempts.remove(duplicateNewId);
          } else {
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
        invalidateCache('user-progress:');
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
    let ok = false;
    if (isCfPrimaryActive()) {
      try {
        await cfReports.submit(questionId, reportReason.trim());
        ok = true;
      } catch {
        ok = false;
      }
    } else {
      const { error } = await supabase.from('question_reports').insert({
        question_id: questionId,
        reporter_id: user.id,
        reason: reportReason.trim(),
      });
      ok = !error;
    }
    if (ok) {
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
    setShortAnswersByQuestionNumber({});
    setMultiAnswersByQuestionNumber({});
    setDropdownChoiceIdxByQuestionNumber({});
    setResolvedAmbiguous({});
    setResolvedMulti({});
    setResolvedTfSub({});
    setResolvedShort({});
    setResolvedDropdownSub({});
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
    setStudentNameInput('');
    setAddedCurrentToSession(false);
    setStage('capture');
  };

  const handleAddCurrentToSession = () => {
    if (!selectedQuiz) return;
    const label =
      studentNameInput.trim() || `Thí sinh #${sessionResults.length + 1}`;
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      studentName: label,
      quizTitle: selectedQuiz.title,
      quizCode: selectedQuiz.share_code || '',
      score10: gradingSummary.scoreOutOf10,
      correct: gradingSummary.correct,
      wrong: gradingSummary.wrong,
      blank: gradingSummary.blank,
      total: gradingSummary.total,
      timestamp: new Date().toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    };
    setSessionResults((prev) => [...prev, entry]);
    setStudentNameInput('');
    setAddedCurrentToSession(true);
  };

  const handleExportSessionCsv = () => {
    if (sessionResults.length === 0) return;
    const escapeCsv = (val: string | number) => {
      const str = String(val ?? '');
      return `"${str.replace(/"/g, '""')}"`;
    };
    const headers = [
      'STT',
      'Thí sinh / Mã SV',
      'Bộ đề',
      'Mã đề',
      'Điểm (Hệ 10)',
      'Số câu đúng',
      'Số câu sai',
      'Bỏ trống',
      'Tổng số câu',
      'Thời gian chấm',
    ];
    const rows = sessionResults.map((row, idx) =>
      [
        idx + 1,
        row.studentName,
        row.quizTitle,
        row.quizCode,
        row.score10,
        row.correct,
        row.wrong,
        row.blank,
        row.total,
        row.timestamp,
      ]
        .map(escapeCsv)
        .join(','),
    );
    const csvContent = `\uFEFF${[headers.map(escapeCsv).join(','), ...rows].join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const baseCode = selectedQuiz?.share_code || 'omr';
    link.download = `bang-diem-${sanitizeFileTitle(baseCode)}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleScanNextSheetSameQuiz = () => {
    const shouldReopenCamera = inputMode === 'camera';
    resetToCapture();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (shouldReopenCamera) {
      void startCamera();
    }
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
          <div className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-indigo-200 bg-white/95 p-5 shadow-sm dark:border-indigo-900/60 dark:bg-slate-900/95">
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
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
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
          <OmrSourcePanel
            inputMode={inputMode}
            onSelectUploadMode={() => {
              stopCamera();
              setInputMode('upload');
            }}
            onStartCamera={() => void startCamera()}
            onStopCamera={stopCamera}
            isDraggingFile={isDraggingFile}
            onChangeDraggingFile={setIsDraggingFile}
            onHandleImageFiles={(files) => void handleImageFiles(files)}
            fileInputRef={fileInputRef}
            scanningImage={scanningImage}
            cameraError={cameraError}
            videoRef={videoRef}
            liveQrDetected={liveQrDetected}
            cameraActive={cameraActive}
            onCaptureCameraFrame={() => void handleCaptureCameraFrame()}
          />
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
                  className="hnue-cta-gloss hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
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
                <div className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-3 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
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
                <OmrManualReviewPanel
                  scanResult={scanResult}
                  answersByQuestionNumber={answersByQuestionNumber}
                  multiAnswersByQuestionNumber={multiAnswersByQuestionNumber}
                  tfAnswersByQuestionNumber={tfAnswersByQuestionNumber}
                  shortAnswersByQuestionNumber={shortAnswersByQuestionNumber}
                  dropdownChoiceIdxByQuestionNumber={dropdownChoiceIdxByQuestionNumber}
                  onlyAmbiguousFilter={onlyAmbiguousFilter}
                  onToggleOnlyAmbiguousFilter={() => setOnlyAmbiguousFilter((v) => !v)}
                  unresolvedAmbiguousCount={unresolvedAmbiguousCount}
                  resolvedAmbiguous={resolvedAmbiguous}
                  resolvedMulti={resolvedMulti}
                  resolvedTfSub={resolvedTfSub}
                  resolvedShort={resolvedShort}
                  resolvedDropdownSub={resolvedDropdownSub}
                  isCambridgeExam={isCambridgeExam}
                  onManualSelectAnswer={handleManualSelectAnswer}
                  onManualToggleMultiAnswer={handleManualToggleMultiAnswer}
                  onManualSelectTfAnswer={handleManualSelectTfAnswer}
                  onManualChangeShortAnswer={handleManualChangeShortAnswer}
                  onManualSelectDropdownChoice={handleManualSelectDropdownChoice}
                />
              </div>
            </div>
          </div>
        )}

        {/* ==================== STAGE 3: GRADED RESULTS & EXPLANATIONS ==================== */}
        {stage === 'graded' && selectedQuiz && (
          <div className={`space-y-6 ${isCambridgeExam ? 'cambridge-exam' : ''}`}>
            <div className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 text-center shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900/95">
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
                  onClick={handleScanNextSheetSameQuiz}
                  className="hnue-cta-gloss hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-emerald-700"
                >
                  <ScanLine className="h-4 w-4" /> Quét tờ tiếp theo (giữ nguyên mã đề)
                </button>

                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setInputMode('upload');
                    resetToCapture();
                    setShowQuizPicker(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-4 w-4" /> Đổi bộ đề khác
                </button>
              </div>

              {/* Lưu vào bảng tổng hợp phiên chấm nhiều tờ */}
              <div className="mx-auto mt-5 flex max-w-2xl flex-col gap-2 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-950/60">
                <input
                  type="text"
                  value={studentNameInput}
                  onChange={(e) => setStudentNameInput(e.target.value)}
                  placeholder="Tên / Mã thí sinh (tùy chọn, VD: Nguyễn Văn A - 725101)"
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  disabled={addedCurrentToSession}
                  onClick={handleAddCurrentToSession}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700 disabled:bg-emerald-600 disabled:opacity-90"
                >
                  {addedCurrentToSession ? (
                    <>
                      <Check className="h-3.5 w-3.5" /> Đã lưu vào bảng phiên
                    </>
                  ) : (
                    <>
                      <UserPlus className="h-3.5 w-3.5" /> Lưu vào bảng phiên
                    </>
                  )}
                </button>
              </div>
            </div>

            {sessionResults.length > 0 && (
              <div className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
                      <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                      Bảng điểm phiên chấm ({sessionResults.length} tờ)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Gom nhiều tờ liên tiếp để xuất file Excel (.csv UTF-8).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportSessionCsv}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
                    >
                      <Download className="h-3.5 w-3.5" /> Xuất bảng điểm (.csv)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSessionResults([])}
                      className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-400"
                    >
                      Xóa bảng
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                        <th className="px-3 py-2 font-bold">#</th>
                        <th className="px-3 py-2 font-bold">Thí sinh / Mã SV</th>
                        <th className="px-3 py-2 font-bold">Bộ đề</th>
                        <th className="px-3 py-2 font-bold">Điểm (10)</th>
                        <th className="px-3 py-2 font-bold">Đúng / Sai / Trống</th>
                        <th className="px-3 py-2 font-bold">Giờ chấm</th>
                        <th className="px-3 py-2 text-right font-bold">Xóa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {sessionResults.map((row, idx) => (
                        <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-3 py-2 font-mono text-slate-400">{idx + 1}</td>
                          <td className="px-3 py-2 font-bold text-slate-900 dark:text-white">
                            {row.studentName}
                          </td>
                          <td className="max-w-[200px] truncate px-3 py-2 text-slate-600 dark:text-slate-300">
                            {row.quizTitle}
                          </td>
                          <td className="px-3 py-2 font-mono font-extrabold text-indigo-600 dark:text-indigo-400">
                            {row.score10}
                          </td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                            <span className="font-semibold text-emerald-600">{row.correct}</span> /{' '}
                            <span className="font-semibold text-rose-600">{row.wrong}</span> /{' '}
                            <span className="text-slate-400">{row.blank}</span>
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-400">{row.timestamp}</td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setSessionResults((prev) => prev.filter((item) => item.id !== row.id))
                              }
                              className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                              title="Xóa dòng này"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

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
                const isMulti = isMultiSelectQuestion(q);
                const isDropdown = isDropdownMatchQuestion(q);
                const picked = answersByQuestionNumber[qNum] ?? null;
                const tfPicked = normalizeTrueFalseSelection(
                  tfAnswersByQuestionNumber[qNum],
                  q.options.length,
                );
                const saPicked = (shortAnswersByQuestionNumber[qNum] ?? '').trim();
                const multiPicked = multiAnswersByQuestionNumber[qNum] ?? [];
                const multiExpected = isMulti ? getNormalizedCorrectIndices(q) : [];
                const dropdownPickedMap = isDropdown ? resolveDropdownAnswersMap(q, qNum) : {};
                const dropdownItems = isDropdown ? getNormalizedMatchItems(q) : [];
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
                    : isMulti
                      ? evaluateQuestionResult(q, { selectedIndices: multiPicked })
                      : isDropdown
                        ? evaluateQuestionResult(q, { matchAnswers: dropdownPickedMap })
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

                      {isDropdown ? (
                        <div className="space-y-2">
                          {dropdownItems.map((mItem, mIdx) => {
                            const userChoice = (dropdownPickedMap[String(mIdx)] ?? '').trim();
                            const itemRight = userChoice === mItem.answer;
                            return (
                              <div
                                key={mIdx}
                                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm ${
                                  itemRight
                                    ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800/70 dark:bg-emerald-950/30'
                                    : 'border-rose-300 bg-rose-50/70 dark:border-rose-800/70 dark:bg-rose-950/30'
                                }`}
                              >
                                <div className="min-w-0 flex-1 font-medium text-slate-800 dark:text-slate-200">
                                  <MathChemRenderer content={mItem.label} inline />
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5 text-xs font-bold">
                                  <span
                                    className={`rounded-md px-2 py-0.5 ${
                                      itemRight
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-rose-600 text-white'
                                    }`}
                                  >
                                    {userChoice ? `Tô: ${userChoice}` : 'Bỏ trống'}
                                  </span>
                                  {!itemRight && (
                                    <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-200">
                                      Đáp án: {mItem.answer}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : isMulti ? (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {q.options.map((opt, optIdx) => {
                            const isRightOpt = multiExpected.includes(optIdx);
                            const isPicked = multiPicked.includes(optIdx);
                            let optCls =
                              'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400';
                            if (isRightOpt && isPicked) {
                              optCls =
                                'border-emerald-500 bg-emerald-50 font-semibold text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100';
                            } else if (isRightOpt && !isPicked) {
                              optCls =
                                'border-emerald-400 border-dashed bg-emerald-50/40 font-semibold text-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-200';
                            } else if (isPicked) {
                              optCls =
                                'border-rose-500 bg-rose-50 font-semibold text-rose-950 dark:bg-rose-950/40 dark:text-rose-100';
                            }
                            return (
                              <div key={optIdx} className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${optCls}`}>
                                <span className="mt-0.5 font-mono text-xs font-extrabold">
                                  {isPicked ? '☑' : '☐'}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <strong className="mr-1.5">{String.fromCharCode(65 + optIdx)}.</strong>
                                  <MathChemRenderer content={opt} inline />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : isTf && tfExpected ? (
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
            multiCount={omrSplit.multiCount}
            tfCount={omrSplit.tfCount}
            shortCount={omrSplit.shortCount}
            dropdownCount={omrSplit.dropdownCount}
            multiOptionCounts={omrSplit.multiOptionCounts}
            tfStatementCounts={omrSplit.tfStatementCounts}
            dropdownSpecs={omrSplit.dropdownSpecs}
            qrDataUrl={printQrUrl}
          />
        </div>
      )}
    </>
  );
};
