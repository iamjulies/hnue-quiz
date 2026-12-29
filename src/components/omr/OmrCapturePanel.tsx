import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, Move, QrCode, RefreshCw, Search } from 'lucide-react';
import { getCourseColor } from '../../lib/courseColors';
import type { OmrScanResult } from '../../lib/omrScanner';
import { OMR_MAX_QUESTIONS, type OmrMarkerQuad, type OmrPoint } from '../../lib/omrSpec';
import type { Quiz, TrueFalseSelectionTuple } from '../../types/database';
import { OmrManualReviewPanel } from './OmrManualReviewPanel';
import { OmrSourcePanel } from './OmrSourcePanel';
import { drawOmrVerifyCanvasOverlay, type CornerKey } from './omrImageHelpers';

export const OmrQuizPickerDrawer: React.FC<{
  open: boolean;
  quizSearch: string;
  onChangeQuizSearch: (val: string) => void;
  filteredDirectoryQuizzes: Quiz[];
  selectedQuiz: Quiz | null;
  targetDetectedClusters: number | null;
  onClose: () => void;
  onSelectQuiz: (quiz: Quiz) => void;
}> = ({
  open,
  quizSearch,
  onChangeQuizSearch,
  filteredDirectoryQuizzes,
  selectedQuiz,
  targetDetectedClusters,
  onClose,
  onSelectQuiz,
}) => {
  if (!open) return null;
  return (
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
          onClick={onClose}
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
          onChange={(e) => onChangeQuizSearch(e.target.value)}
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
              onClick={() => onSelectQuiz(q)}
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
  );
};

export interface OmrCapturePanelProps {
  stage: 'capture' | 'verify';
  // Capture / source
  inputMode: 'upload' | 'camera';
  onSelectUploadMode: () => void;
  onStartCamera: () => void;
  onStopCamera: () => void;
  isDraggingFile: boolean;
  onChangeDraggingFile: (dragging: boolean) => void;
  onHandleImageFiles: (files: FileList | null) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  scanningImage: boolean;
  cameraError: string;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  liveQrDetected: {
    quizId: string;
    shareCode?: string;
    totalQuestions?: number;
  } | null;
  cameraActive: boolean;
  onCaptureCameraFrame: () => void;
  // Verify / calibration
  scanResult: OmrScanResult | null;
  selectedQuiz: Quiz | null;
  gradedQuestionsCount: number;
  enableLocalRefinement: boolean;
  onToggleLocalRefinement: (nextVal: boolean) => void;
  unresolvedAmbiguousCount: number;
  onResetToCapture: () => void;
  onProceedToGrade: () => void;
  onOpenQuizPicker: () => void;
  showOverlayBubbles: boolean;
  onToggleOverlayBubbles: () => void;
  answersByQuestionNumber: Record<number, number | null>;
  multiAnswersByQuestionNumber: Record<number, number[]>;
  tfAnswersByQuestionNumber: Record<number, TrueFalseSelectionTuple>;
  shortAnswersByQuestionNumber: Record<number, string>;
  dropdownChoiceIdxByQuestionNumber: Record<number, (number | null)[]>;
  onlyAmbiguousFilter: boolean;
  onToggleOnlyAmbiguousFilter: () => void;
  resolvedAmbiguous: Record<number, boolean>;
  resolvedMulti: Record<number, boolean>;
  resolvedTfSub: Record<string, boolean>;
  resolvedShort: Record<number, boolean>;
  resolvedDropdownSub: Record<string, boolean>;
  isCambridgeExam: boolean;
  onManualSelectAnswer: (qNum: number, optIdx: number | null) => void;
  onManualToggleMultiAnswer: (qNum: number, optIdx: number) => void;
  onManualSelectTfAnswer: (qNum: number, subIdx: number, nextVal: boolean | null) => void;
  onManualChangeShortAnswer: (qNum: number, rawValue: string) => void;
  onManualSelectDropdownChoice: (qNum: number, subIdx: number, choiceIdx: number | null) => void;
  onDragCorners: (nextCorners: OmrMarkerQuad) => void;
  onCommitCorners: (finalCorners: OmrMarkerQuad) => void;
}

export const OmrCapturePanel: React.FC<OmrCapturePanelProps> = ({
  stage,
  inputMode,
  onSelectUploadMode,
  onStartCamera,
  onStopCamera,
  isDraggingFile,
  onChangeDraggingFile,
  onHandleImageFiles,
  fileInputRef,
  scanningImage,
  cameraError,
  videoRef,
  liveQrDetected,
  cameraActive,
  onCaptureCameraFrame,
  scanResult,
  selectedQuiz,
  gradedQuestionsCount,
  enableLocalRefinement,
  onToggleLocalRefinement,
  unresolvedAmbiguousCount,
  onResetToCapture,
  onProceedToGrade,
  onOpenQuizPicker,
  showOverlayBubbles,
  onToggleOverlayBubbles,
  answersByQuestionNumber,
  multiAnswersByQuestionNumber,
  tfAnswersByQuestionNumber,
  shortAnswersByQuestionNumber,
  dropdownChoiceIdxByQuestionNumber,
  onlyAmbiguousFilter,
  onToggleOnlyAmbiguousFilter,
  resolvedAmbiguous,
  resolvedMulti,
  resolvedTfSub,
  resolvedShort,
  resolvedDropdownSub,
  isCambridgeExam,
  onManualSelectAnswer,
  onManualToggleMultiAnswer,
  onManualSelectTfAnswer,
  onManualChangeShortAnswer,
  onManualSelectDropdownChoice,
  onDragCorners,
  onCommitCorners,
}) => {
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [draggingCorner, setDraggingCorner] = useState<CornerKey | null>(null);

  useEffect(() => {
    if (stage !== 'verify' || !scanResult || !previewCanvasRef.current) return;
    drawOmrVerifyCanvasOverlay({
      canvas: previewCanvasRef.current,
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
    });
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
    onDragCorners(nextCorners);
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingCorner || !scanResult) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const finalCorners = scanResult.corners;
    setDraggingCorner(null);
    onCommitCorners(finalCorners);
  };

  if (stage === 'capture') {
    return (
      <OmrSourcePanel
        inputMode={inputMode}
        onSelectUploadMode={onSelectUploadMode}
        onStartCamera={onStartCamera}
        onStopCamera={onStopCamera}
        isDraggingFile={isDraggingFile}
        onChangeDraggingFile={onChangeDraggingFile}
        onHandleImageFiles={onHandleImageFiles}
        fileInputRef={fileInputRef}
        scanningImage={scanningImage}
        cameraError={cameraError}
        videoRef={videoRef}
        liveQrDetected={liveQrDetected}
        cameraActive={cameraActive}
        onCaptureCameraFrame={onCaptureCameraFrame}
      />
    );
  }

  if (stage === 'verify' && scanResult) {
    return (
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
                onChange={(e) => onToggleLocalRefinement(e.target.checked)}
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
              onClick={onResetToCapture}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Chụp / Chọn ảnh khác
            </button>
            <button
              type="button"
              disabled={!selectedQuiz || gradedQuestionsCount === 0}
              onClick={onProceedToGrade}
              className="hnue-cta-gloss hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" /> Chốt &amp; Chấm điểm ngay
            </button>
          </div>
        </div>

        {!selectedQuiz && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <span>
              Chưa xác định được bộ đề từ mã QR. Vui lòng chọn bộ đề tương ứng để hệ thống lấy đáp án
              chấm điểm.
            </span>
            <button
              type="button"
              onClick={onOpenQuizPicker}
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
                  onClick={onToggleOverlayBubbles}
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
                Mẹo: Kéo 4 nút <strong>TL / TR / BR / BL</strong> vào đúng tâm 4 ô vuông đen góc nếu
                ảnh bị lệch góc quá mạnh; bảng bên cạnh sẽ cập nhật tức thì.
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
              onToggleOnlyAmbiguousFilter={onToggleOnlyAmbiguousFilter}
              unresolvedAmbiguousCount={unresolvedAmbiguousCount}
              resolvedAmbiguous={resolvedAmbiguous}
              resolvedMulti={resolvedMulti}
              resolvedTfSub={resolvedTfSub}
              resolvedShort={resolvedShort}
              resolvedDropdownSub={resolvedDropdownSub}
              isCambridgeExam={isCambridgeExam}
              onManualSelectAnswer={onManualSelectAnswer}
              onManualToggleMultiAnswer={onManualToggleMultiAnswer}
              onManualSelectTfAnswer={onManualSelectTfAnswer}
              onManualChangeShortAnswer={onManualChangeShortAnswer}
              onManualSelectDropdownChoice={onManualSelectDropdownChoice}
            />
          </div>
        </div>
      </div>
    );
  }

  return null;
};
