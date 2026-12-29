import React from 'react';
import { AlertTriangle, LogIn, Play, Trophy, X } from 'lucide-react';
import { formatDuration, type QuizDraft } from './quizUtils';

export const QuizDraftConflictModal: React.FC<{
  pendingDraftConflictMode: 'exam' | 'study' | null;
  pendingDraft: QuizDraft | null;
  onClose: () => void;
  onStartFresh: (targetMode: 'exam' | 'study') => void;
  onRestoreDraft: () => void;
}> = ({
  pendingDraftConflictMode,
  pendingDraft,
  onClose,
  onStartFresh,
  onRestoreDraft,
}) => {
  if (!pendingDraftConflictMode || !pendingDraft) return null;

  const draftAnsweredCount = new Set([
    ...Object.keys(pendingDraft.answers || {}),
    ...Object.entries(pendingDraft.tfAnswers || {})
      .filter(([, vals]) => Array.isArray(vals) && vals.some((v) => v !== null))
      .map(([id]) => id),
    ...Object.entries(pendingDraft.shortAnswers || {})
      .filter(([, val]) => Boolean(String(val ?? '').trim()))
      .map(([id]) => id),
    ...Object.entries(pendingDraft.multiSelectAnswers || {})
      .filter(([, vals]) => Array.isArray(vals) && vals.length > 0)
      .map(([id]) => id),
    ...Object.entries(pendingDraft.dropdownMatchAnswers || {})
      .filter(([, vals]) =>
        Array.isArray(vals) && vals.some((v) => Boolean(String(v ?? '').trim())),
      )
      .map(([id]) => id),
  ]).size;

  const draftModeLabel =
    pendingDraft.mode === 'exam'
      ? 'Thi thử'
      : pendingDraft.mode === 'study'
        ? 'Ôn luyện'
        : 'Ôn câu sai';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs print:hidden"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Xác nhận bài làm dở chưa nộp"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                Bạn đang có bài làm dở chưa nộp
              </h3>
              <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                Bản nháp: {draftModeLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng thông báo"
            className="shrink-0 rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3.5 space-y-2 rounded-2xl border border-amber-200/80 bg-amber-50/70 p-3.5 text-xs text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200">
          <div className="flex items-center justify-between gap-2">
            <span className="text-amber-800/90 dark:text-amber-300">Tiến độ đã làm:</span>
            <strong>
              {draftAnsweredCount}/{pendingDraft.questionOrders.length} câu
            </strong>
          </div>
          {pendingDraft.mode === 'exam' && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-amber-800/90 dark:text-amber-300">Thời gian còn lại:</span>
              <strong>{formatDuration(pendingDraft.secondsLeft)}</strong>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-amber-800/90 dark:text-amber-300">Lưu gần nhất:</span>
            <strong>{new Date(pendingDraft.savedAt).toLocaleTimeString('vi-VN')}</strong>
          </div>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          Nếu bạn bắt đầu lượt{' '}
          <strong className="text-slate-900 dark:text-white">
            {pendingDraftConflictMode === 'exam' ? 'Thi thử' : 'Ôn luyện'}
          </strong>{' '}
          mới, bản nháp đang lưu ở trên sẽ bị xóa.
        </p>

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => {
              const targetMode = pendingDraftConflictMode;
              onClose();
              onStartFresh(targetMode);
            }}
            className="min-w-0 rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-2.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/60"
          >
            Xóa nháp &amp; Làm bài mới
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onRestoreDraft();
            }}
            className="inline-flex min-w-0 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-amber-600"
          >
            <Play className="h-3.5 w-3.5 shrink-0" />
            Khôi phục làm tiếp
          </button>
        </div>
      </div>
    </div>
  );
};

export const QuizGuestPromptModal: React.FC<{
  pendingGuestMode: 'exam' | 'study' | null;
  skipGuestPromptSession: boolean;
  onChangeSkip: (val: boolean) => void;
  onClose: () => void;
  onContinueAsGuest: (targetMode: 'exam' | 'study', skipNextTime: boolean) => void;
  onGoToLogin: () => void;
}> = ({
  pendingGuestMode,
  skipGuestPromptSession,
  onChangeSkip,
  onClose,
  onContinueAsGuest,
  onGoToLogin,
}) => {
  if (!pendingGuestMode) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs print:hidden"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Nhắc đăng nhập trước khi làm bài"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Trophy className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                Đăng nhập để lưu Bảng vàng?
              </h3>
              <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                Chế độ: {pendingGuestMode === 'exam' ? 'Thi thử' : 'Ôn luyện'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng thông báo"
            className="shrink-0 rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3.5 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          <p>
            Để <strong className="text-slate-900 dark:text-white">ghi danh lên Bảng vàng (Bảng xếp hạng)</strong> và đồng bộ lịch sử làm bài / Ngân hàng câu sai giữa các thiết bị, bạn cần <strong className="text-slate-900 dark:text-white">đăng nhập trước khi làm và nộp bài</strong>.
          </p>
          <p className="text-slate-500 dark:text-slate-400">
            Nếu làm ở chế độ Khách, kết quả vẫn được chấm bình thường nhưng chỉ lưu tạm trên trình duyệt này.
          </p>
        </div>

        <label className="mt-4 flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-700 select-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
          <input
            type="checkbox"
            checked={skipGuestPromptSession}
            onChange={(e) => onChangeSkip(e.target.checked)}
            className="h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:border-slate-700"
          />
          <span>Không nhắc lại trong phiên này</span>
        </label>

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => onContinueAsGuest(pendingGuestMode, skipGuestPromptSession)}
            className="min-w-0 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            Tiếp tục làm với tư cách Khách
          </button>
          <button
            type="button"
            onClick={onGoToLogin}
            className="inline-flex min-w-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700"
          >
            <LogIn className="h-3.5 w-3.5 shrink-0" />
            Đăng nhập ngay
          </button>
        </div>
      </div>
    </div>
  );
};
