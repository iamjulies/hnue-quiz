import React from 'react';
import {
  Camera,
  Crosshair,
  FileUp,
  Loader2,
  Upload,
  VideoOff,
} from 'lucide-react';
import type { OmrQrPayload } from '../../lib/omrSpec';

interface OmrSourcePanelProps {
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
  liveQrDetected: Pick<OmrQrPayload, 'quizId' | 'shareCode' | 'totalQuestions'> | null;
  cameraActive: boolean;
  onCaptureCameraFrame: () => void;
}

export const OmrSourcePanel: React.FC<OmrSourcePanelProps> = ({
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
}) => {
  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="min-w-0 space-y-4 lg:col-span-8">
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 dark:border-slate-800 dark:bg-slate-900">
          {/* Input Mode Switcher */}
          <div className="mb-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onSelectUploadMode}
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
              onClick={onStartCamera}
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
                onChangeDraggingFile(true);
              }}
              onDragLeave={() => onChangeDraggingFile(false)}
              onDrop={(e) => {
                e.preventDefault();
                onChangeDraggingFile(false);
                onHandleImageFiles(e.dataTransfer.files);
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
                onChange={(e) => onHandleImageFiles(e.target.files)}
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
                {scanningImage
                  ? 'Đang nắn phẳng & nhận diện phiếu tô...'
                  : 'Kéo thả hoặc chọn ảnh phiếu OMR'}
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
                    onClick={onStartCamera}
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
                    <div className="absolute top-0 left-0 h-7 w-7 rounded-tl-lg border-t-4 border-l-4 border-emerald-400" />
                    <div className="absolute top-0 right-0 h-7 w-7 rounded-tr-lg border-t-4 border-r-4 border-emerald-400" />
                    <div className="absolute bottom-0 left-0 h-7 w-7 rounded-bl-lg border-b-4 border-l-4 border-emerald-400" />
                    <div className="absolute right-0 bottom-0 h-7 w-7 rounded-br-lg border-r-4 border-b-4 border-emerald-400" />

                    <div className="absolute inset-x-3 bottom-2 flex justify-center">
                      <span className="rounded-full bg-slate-950/75 px-3 py-1 text-center text-[11px] font-semibold text-white/95 backdrop-blur-xs">
                        Căn 4 ô vuông góc vào khung, giữ điện thoại song song mặt giấy
                      </span>
                    </div>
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
                  onClick={onStopCamera}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Tắt Camera
                </button>
                <button
                  type="button"
                  disabled={!cameraActive || scanningImage}
                  onClick={onCaptureCameraFrame}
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
              <span>
                Đưa trọn <strong>QR Code ở góc trên</strong> và{' '}
                <strong>4 ô vuông đen lớn ở 4 góc</strong> vào trong khung hình.
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-0.5 font-bold text-indigo-600">2.</span>
              <span>
                Đặt phiếu phẳng dưới ánh sáng đều, tránh bóng tay hoặc lóa đèn che mất cụm câu hỏi.
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-0.5 font-bold text-indigo-600">3.</span>
              <span>
                Nếu giấy hơi cong, các <strong>ô vuông nhỏ ở đầu/cuối mỗi cụm 10 câu</strong> sẽ tự nắn lại tọa độ cục bộ.
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-0.5 font-bold text-indigo-600">4.</span>
              <span>
                Các câu tô mờ hoặc có 2 vết tô gần nhau sẽ được <strong>gắn cờ vàng</strong> để bạn xác nhận tay trước khi chấm.
              </span>
            </li>
          </ul>
        </div>
      </aside>
    </div>
  );
};
