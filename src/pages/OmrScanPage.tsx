import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Loader2,
  Printer,
  QrCode,
  ScanLine,
  Search,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { loadSWR } from '../lib/cache';
import { launchCelebrationFireworks } from '../lib/celebration';
import { isEnglishQuizContext } from '../lib/ai';
import { buildDropdownPrintBank } from '../lib/print';
import { getOmrShortAnswerWarnings, type OmrMarkerQuad } from '../lib/omrSpec';
import { loadImageFile, scanQrFromSource, type OmrScanResult } from '../lib/omrScanner';
import {
  createEmptyTrueFalseSelection,
  getNormalizedMatchItems,
  isEducationPsychCourseContext,
  isMatrixTheoryCourseContext,
  normalizeTrueFalseSelection,
} from '../lib/scoring';
import type { Question, Quiz, TrueFalseSelectionTuple } from '../types/database';
import { OmrAnswerSheet } from '../components/OmrAnswerSheet';
import { OmrCapturePanel, OmrQuizPickerDrawer } from '../components/omr/OmrCapturePanel';
import { OmrResultPanel } from '../components/omr/OmrResultPanel';
import {
  buildOmrAnswerFingerprint,
  buildOmrSessionEntry,
  computeOmrGradingSummary,
  downloadOmrScannedJpg,
  exportOmrSessionCsv,
  extractAnswersFromOmrScan,
  fetchOmrDirectoryQuizzes,
  fetchOmrQuizBundle,
  filterOmrDirectoryQuizzes,
  mergeGuestOmrAttempt,
  mergeOmrAttemptInUserCloud,
  persistGuestOmrAttempt,
  persistOmrAttemptToUserCloud,
  printOmrSampleSheet,
  regradeOmrWithCorners,
  regradeOmrWithManualQuiz,
  scanCapturedOmrSource,
  splitQuestionsForOmr,
  submitOmrQuestionReport,
  type OmrSessionResultRow,
} from '../components/omr/omrImageHelpers';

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
  const [answersByQuestionNumber, setAnswersByQuestionNumber] = useState<
    Record<number, number | null>
  >({});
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
  const [sessionResults, setSessionResults] = useState<OmrSessionResultRow[]>([]);
  const [studentNameInput, setStudentNameInput] = useState('');
  const [addedCurrentToSession, setAddedCurrentToSession] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const liveQrTimerRef = useRef<number | null>(null);
  const savingAttemptRef = useRef(false);
  const savedAttemptIdRef = useRef<string | null>(null);
  const savedGuestAttemptIdRef = useRef<string | null>(null);
  const savedFingerprintRef = useRef<string | null>(null);
  const uploadedImagePathRef = useRef<string | null>(null);
  const celebratedGradeRef = useRef(false);
  const celebrationCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let active = true;
    void loadSWR<Quiz[]>(
      'omr:directory:v1',
      fetchOmrDirectoryQuizzes,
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
        const bundle = await fetchOmrQuizBundle({ targetQuizId, user });
        if (!bundle) {
          setQuizLoadError('Không tìm thấy bộ đề tương ứng với mã QR hoặc lựa chọn này.');
          return null;
        }
        setSelectedQuiz(bundle.quiz);
        setQuestions(bundle.questions);
        setPrintQrUrl('');
        return bundle;
      } catch {
        setQuizLoadError('Không thể tải dữ liệu bộ đề. Vui lòng thử lại.');
        return null;
      } finally {
        setLoadingQuiz(false);
      }
    },
    [user],
  );

  useEffect(() => {
    if (!preloadQuizId) return;
    void fetchQuizAndQuestions(preloadQuizId);
  }, [preloadQuizId, fetchQuizAndQuestions]);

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

  useEffect(() => () => stopCamera(), [stopCamera]);

  const startCamera = async () => {
    setCameraError('');
    setLiveQrDetected(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Trình duyệt không hỗ trợ truy cập Camera. Vui lòng dùng tính năng Tải ảnh lên.',
      );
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

  const applyExtractedAnswers = useCallback((result: OmrScanResult) => {
    const ext = extractAnswersFromOmrScan(result);
    setAnswersByQuestionNumber(ext.answersByQuestionNumber);
    setTfAnswersByQuestionNumber(ext.tfAnswersByQuestionNumber);
    setShortAnswersByQuestionNumber(ext.shortAnswersByQuestionNumber);
    setMultiAnswersByQuestionNumber(ext.multiAnswersByQuestionNumber);
    setDropdownChoiceIdxByQuestionNumber(ext.dropdownChoiceIdxByQuestionNumber);
    setResolvedAmbiguous({});
    setResolvedMulti({});
    setResolvedTfSub({});
    setResolvedShort({});
    setResolvedDropdownSub({});
  }, []);

  const applyScanResultState = useCallback(
    (result: OmrScanResult) => {
      setScanResult(result);
      applyExtractedAnswers(result);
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
    },
    [applyExtractedAnswers],
  );

  const processCapturedSource = async (
    source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
  ) => {
    setScanningImage(true);
    setScanError('');
    try {
      const { finalScan, shouldPromptQuizPicker } = await scanCapturedOmrSource({
        source,
        selectedQuiz,
        questions,
        enableLocalRefinement,
        onAutoLoadQuizById: fetchQuizAndQuestions,
      });
      if (shouldPromptQuizPicker) {
        setShowQuizPicker(true);
      }
      applyScanResultState(finalScan);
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

  const regradeWithManualQuiz = async (quiz: Quiz) => {
    setShowQuizPicker(false);
    const loaded = await fetchQuizAndQuestions(quiz.id);
    if (!loaded || !scanResult) return;

    const updated = regradeOmrWithManualQuiz({
      scanResult,
      quiz: loaded.quiz,
      questions: loaded.questions,
      enableLocalRefinement,
    });
    applyScanResultState(updated);
  };

  const regradeCorners = useCallback(
    (nextCorners: OmrMarkerQuad, overrideLocalRefinement?: boolean) => {
      if (!scanResult) return;
      try {
        const updated = regradeOmrWithCorners({
          scanResult,
          nextCorners,
          questions,
          selectedQuiz,
          enableLocalRefinement,
          overrideLocalRefinement,
        });
        setScanResult(updated);
        applyExtractedAnswers(updated);
      } catch {
        // Ignore degenerate corner placement while dragging
      }
    },
    [scanResult, questions, selectedQuiz, enableLocalRefinement, applyExtractedAnswers],
  );

  const omrSplit = useMemo(
    () => splitQuestionsForOmr(questions, selectedQuiz),
    [questions, selectedQuiz],
  );
  const gradedQuestions = omrSplit.orderedQuestions;
  const omrShortWarnings = useMemo(() => getOmrShortAnswerWarnings(gradedQuestions), [gradedQuestions]);

  const handleManualSelectAnswer = (qNum: number, optIdx: number | null) => {
    setAnswersByQuestionNumber((prev) => ({
      ...prev,
      [qNum]: prev[qNum] === optIdx ? null : optIdx,
    }));
    setResolvedAmbiguous((prev) => ({ ...prev, [qNum]: true }));
  };

  const handleManualSelectTfAnswer = (qNum: number, subIdx: number, nextVal: boolean | null) => {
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
  }, [
    scanResult,
    resolvedAmbiguous,
    resolvedMulti,
    resolvedTfSub,
    resolvedShort,
    resolvedDropdownSub,
  ]);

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

  const gradingSummary = useMemo(
    () =>
      computeOmrGradingSummary({
        gradedQuestions,
        answersByQuestionNumber,
        tfAnswersByQuestionNumber,
        shortAnswersByQuestionNumber,
        multiAnswersByQuestionNumber,
        resolveDropdownAnswersMap,
        isEducationPsychQuiz,
        isMatrixTheoryQuiz,
      }),
    [
      gradedQuestions,
      answersByQuestionNumber,
      tfAnswersByQuestionNumber,
      shortAnswersByQuestionNumber,
      multiAnswersByQuestionNumber,
      resolveDropdownAnswersMap,
      isEducationPsychQuiz,
      isMatrixTheoryQuiz,
    ],
  );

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
        const hasCompletedSaveOnScan = Boolean(
          savedAttemptIdRef.current && savedFingerprintRef.current !== null,
        );
        const res = await persistOmrAttemptToUserCloud({
          userId: user.id,
          selectedQuiz,
          gradedQuestions,
          answersByQuestionNumber,
          tfAnswersByQuestionNumber,
          shortAnswersByQuestionNumber,
          multiAnswersByQuestionNumber,
          resolveDropdownAnswersMap,
          isEducationPsychQuiz,
          scoreOutOf10: gradingSummary.scoreOutOf10,
          correctCount: gradingSummary.correct,
          estimatedSeconds,
          currentFingerprint,
          forceNew,
          orientedCanvas: scanResult?.orientedCanvas,
          existingAttemptId: savedAttemptIdRef.current,
          hasCompletedSaveOnScan,
          uploadedImagePath: uploadedImagePathRef.current,
        });

        if (res.status === 'duplicate') {
          setDuplicateSkipped(true);
          setAttemptSaved(false);
          setMergeTargetAttemptId(null);
          return;
        }
        if (res.status === 'error') {
          if (res.attemptId) savedAttemptIdRef.current = res.attemptId;
          setSaveError(res.errorMessage || 'Không thể lưu lượt làm bài lúc này.');
          return;
        }
        if (res.attemptId) savedAttemptIdRef.current = res.attemptId;
        uploadedImagePathRef.current = res.uploadedImagePath;
        if (!hasCompletedSaveOnScan && !forceNew) {
          setMergeTargetAttemptId(res.mergeTargetAttemptId);
        }
        savedFingerprintRef.current = currentFingerprint;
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
        const res = persistGuestOmrAttempt({
          selectedQuiz,
          gradedQuestions,
          answersByQuestionNumber,
          tfAnswersByQuestionNumber,
          shortAnswersByQuestionNumber,
          isEducationPsychQuiz,
          scoreOutOf10: gradingSummary.scoreOutOf10,
          correctCount: gradingSummary.correct,
          estimatedSeconds,
          currentFingerprint,
          forceNew,
          existingGuestAttemptId: savedGuestAttemptIdRef.current,
        });
        if (res.status === 'duplicate') {
          setDuplicateSkipped(true);
          setAttemptSaved(false);
          setMergeTargetAttemptId(null);
          return;
        }
        if (!res.isUpdatingExisting && !forceNew) {
          setMergeTargetAttemptId(res.mergeTargetAttemptId);
        }
        if (res.guestAttemptId) savedGuestAttemptIdRef.current = res.guestAttemptId;
        savedFingerprintRef.current = currentFingerprint;
        setAttemptUpdated(res.isUpdatingExisting);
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
    const estimatedSeconds = Math.max(60, (selectedQuiz.time_limit_minutes || 20) * 60);
    setSaveError('');

    if (user) {
      savingAttemptRef.current = true;
      setSavingAttempt(true);
      try {
        const res = await mergeOmrAttemptInUserCloud({
          userId: user.id,
          targetId,
          duplicateNewId: savedAttemptIdRef.current,
          selectedQuiz,
          gradedQuestions,
          answersByQuestionNumber,
          tfAnswersByQuestionNumber,
          shortAnswersByQuestionNumber,
          multiAnswersByQuestionNumber,
          resolveDropdownAnswersMap,
          isEducationPsychQuiz,
          scoreOutOf10: gradingSummary.scoreOutOf10,
          correctCount: gradingSummary.correct,
          currentFingerprint,
          orientedCanvas: scanResult?.orientedCanvas,
          uploadedImagePath: uploadedImagePathRef.current,
        });
        if (!res.ok) {
          setSaveError(res.errorMessage || 'Không thể ghi đè lên lượt chấm trước đó.');
          return;
        }
        uploadedImagePathRef.current = res.uploadedImagePath;
        savedAttemptIdRef.current = targetId;
        savedFingerprintRef.current = currentFingerprint;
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
      savingAttemptRef.current = true;
      try {
        mergeGuestOmrAttempt({
          targetId,
          duplicateNewId: savedGuestAttemptIdRef.current,
          selectedQuiz,
          gradedQuestions,
          answersByQuestionNumber,
          tfAnswersByQuestionNumber,
          shortAnswersByQuestionNumber,
          isEducationPsychQuiz,
          scoreOutOf10: gradingSummary.scoreOutOf10,
          correctCount: gradingSummary.correct,
          estimatedSeconds,
          currentFingerprint,
        });
        savedGuestAttemptIdRef.current = targetId;
        savedFingerprintRef.current = currentFingerprint;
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
    const ok = await submitOmrQuestionReport({
      userId: user.id,
      questionId,
      reason: reportReason,
    });
    if (ok) {
      setReportSent((prev) => ({ ...prev, [questionId]: true }));
      setReportingId(null);
      setReportReason('');
    }
  };

  const handlePrintSampleOmrSheet = async () => {
    if (!selectedQuiz || gradedQuestions.length === 0 || preparingPrint) return;
    await printOmrSampleSheet({
      selectedQuiz,
      gradedQuestionsCount: gradedQuestions.length,
      omrSplit,
      printQrUrl,
      onQrGenerated: setPrintQrUrl,
      onBefore: () => setPreparingPrint(true),
      onAfter: () => setPreparingPrint(false),
    });
  };

  const targetDetectedClusters = !scanResult?.qrPayload
    ? (scanResult?.detectedClusterCount ?? null)
    : null;

  const filteredDirectoryQuizzes = useMemo(
    () => filterOmrDirectoryQuizzes(quizList, quizSearch, targetDetectedClusters),
    [quizList, quizSearch, targetDetectedClusters],
  );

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
    const entry = buildOmrSessionEntry({
      studentNameInput,
      sessionCount: sessionResults.length,
      selectedQuiz,
      gradingSummary,
    });
    setSessionResults((prev) => [...prev, entry]);
    setStudentNameInput('');
    setAddedCurrentToSession(true);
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
      await downloadOmrScannedJpg(scanResult.orientedCanvas, selectedQuiz?.share_code);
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
              Tự động đọc QR đề thi, nắn phẳng phối cảnh theo từng cụm 10 câu và chấm điểm tức thì
              ngay trên trình duyệt.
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
        <OmrQuizPickerDrawer
          open={showQuizPicker}
          quizSearch={quizSearch}
          onChangeQuizSearch={setQuizSearch}
          filteredDirectoryQuizzes={filteredDirectoryQuizzes}
          selectedQuiz={selectedQuiz}
          targetDetectedClusters={targetDetectedClusters}
          onClose={() => setShowQuizPicker(false)}
          onSelectQuiz={(q) => void regradeWithManualQuiz(q)}
        />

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
                  {selectedQuiz.course
                    ? `${selectedQuiz.course.code} — ${selectedQuiz.course.name} • `
                    : ''}
                  {questions.length} câu hỏi
                  {omrSplit.orderedQuestions.length < questions.length
                    ? ` (phiếu OMR chấm ${omrSplit.mcqCount} MCQ + ${omrSplit.tfCount} Đ/S + ${omrSplit.shortCount} TLN)`
                    : ''}
                  {omrShortWarnings.length > 0 && (
                    <span className="ml-1.5 font-semibold text-amber-600 dark:text-amber-400">
                      • Cảnh báo OMR Phần III:{' '}
                      {omrShortWarnings
                        .map((w) => `Câu ${w.questionNumber} (${w.canonicalAnswer})`)
                        .join(', ')}{' '}
                      vượt quá 4 ký tự hoặc chứa ký tự ngoài {'{0..9, -, ,}'}.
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

        {/* ==================== STAGE 1 & 2: CAPTURE / CALIBRATE ==================== */}
        {(stage === 'capture' || stage === 'verify') && (
          <OmrCapturePanel
            stage={stage}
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
            scanResult={scanResult}
            selectedQuiz={selectedQuiz}
            gradedQuestionsCount={gradedQuestions.length}
            enableLocalRefinement={enableLocalRefinement}
            onToggleLocalRefinement={(nextVal) => {
              setEnableLocalRefinement(nextVal);
              if (scanResult) regradeCorners(scanResult.corners, nextVal);
            }}
            unresolvedAmbiguousCount={unresolvedAmbiguousCount}
            onResetToCapture={resetToCapture}
            onProceedToGrade={handleProceedToGrade}
            onOpenQuizPicker={() => setShowQuizPicker(true)}
            showOverlayBubbles={showOverlayBubbles}
            onToggleOverlayBubbles={() => setShowOverlayBubbles((v) => !v)}
            answersByQuestionNumber={answersByQuestionNumber}
            multiAnswersByQuestionNumber={multiAnswersByQuestionNumber}
            tfAnswersByQuestionNumber={tfAnswersByQuestionNumber}
            shortAnswersByQuestionNumber={shortAnswersByQuestionNumber}
            dropdownChoiceIdxByQuestionNumber={dropdownChoiceIdxByQuestionNumber}
            onlyAmbiguousFilter={onlyAmbiguousFilter}
            onToggleOnlyAmbiguousFilter={() => setOnlyAmbiguousFilter((v) => !v)}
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
            onDragCorners={(nextCorners) =>
              setScanResult((prev) =>
                prev ? { ...prev, corners: nextCorners, autoDetectedCorners: false } : null,
              )
            }
            onCommitCorners={(finalCorners) => regradeCorners(finalCorners)}
          />
        )}

        {/* ==================== STAGE 3: GRADED RESULTS & EXPLANATIONS ==================== */}
        {stage === 'graded' && selectedQuiz && (
          <OmrResultPanel
            selectedQuiz={selectedQuiz}
            userId={user?.id}
            scanResult={scanResult}
            gradedQuestions={gradedQuestions}
            gradingSummary={gradingSummary}
            isCambridgeExam={isCambridgeExam}
            isEducationPsychQuiz={isEducationPsychQuiz}
            savingAttempt={savingAttempt}
            attemptSaved={attemptSaved}
            attemptUpdated={attemptUpdated}
            attemptMerged={attemptMerged}
            duplicateSkipped={duplicateSkipped}
            mergeTargetAttemptId={mergeTargetAttemptId}
            saveError={saveError}
            onRetrySaveAttempt={() => void handleSaveAttemptToCloud()}
            onForceSaveNewAttempt={() => void handleSaveAttemptToCloud({ forceNew: true })}
            onMergeIntoPreviousAttempt={() => void handleMergeIntoPreviousAttempt()}
            onEditBubbles={() => setStage('verify')}
            onDownloadScannedJpg={() => void handleDownloadScannedJpg()}
            onScanNextSheetSameQuiz={handleScanNextSheetSameQuiz}
            onSwitchQuiz={() => {
              stopCamera();
              setInputMode('upload');
              resetToCapture();
              setShowQuizPicker(true);
            }}
            studentNameInput={studentNameInput}
            onChangeStudentNameInput={setStudentNameInput}
            addedCurrentToSession={addedCurrentToSession}
            onAddCurrentToSession={handleAddCurrentToSession}
            sessionResults={sessionResults}
            onExportSessionCsv={() => exportOmrSessionCsv(sessionResults, selectedQuiz?.share_code)}
            onClearSessionResults={() => setSessionResults([])}
            onRemoveSessionRow={(id) =>
              setSessionResults((prev) => prev.filter((item) => item.id !== id))
            }
            gradeFilter={gradeFilter}
            onChangeGradeFilter={setGradeFilter}
            answersByQuestionNumber={answersByQuestionNumber}
            tfAnswersByQuestionNumber={tfAnswersByQuestionNumber}
            shortAnswersByQuestionNumber={shortAnswersByQuestionNumber}
            multiAnswersByQuestionNumber={multiAnswersByQuestionNumber}
            resolveDropdownAnswersMap={resolveDropdownAnswersMap}
            reportingId={reportingId}
            onToggleReport={(qId) => setReportingId((prev) => (prev === qId ? null : qId))}
            reportReason={reportReason}
            onChangeReportReason={setReportReason}
            reportSent={reportSent}
            onSubmitReport={(qId) => void handleSubmitReport(qId)}
          />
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
