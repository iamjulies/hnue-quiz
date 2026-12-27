import React from 'react';
import { Link } from 'react-router-dom';
import {
  Clock,
  EyeOff,
  FileSearch,
  Image as ImageIcon,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { getCourseColor } from '../../lib/courseColors';
import type { Attempt } from '../../types/database';

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface DashboardHistoryTabProps {
  attempts: Attempt[];
  hasMoreAttempts?: boolean;
  loadingMoreAttempts?: boolean;
  onLoadMoreAttempts?: () => void;
  historyActionError: string;
  onDismissError: () => void;
  confirmClearAllHistory: boolean;
  onToggleConfirmClearAll: (confirm: boolean) => void;
  clearingAllHistory: boolean;
  onClearAllHistory: () => void;
  confirmDeleteAttemptId: string | null;
  onSelectConfirmDelete: (id: string | null) => void;
  deletingAttemptId: string | null;
  onDeleteAttempt: (attempt: Attempt) => void;
  onOpenOmrPreview: (attempt: Attempt) => void;
  onOpenReview: (attempt: Attempt) => void;
}

export const DashboardHistoryTab: React.FC<DashboardHistoryTabProps> = ({
  attempts,
  hasMoreAttempts = false,
  loadingMoreAttempts = false,
  onLoadMoreAttempts,
  historyActionError,
  onDismissError,
  confirmClearAllHistory,
  onToggleConfirmClearAll,
  clearingAllHistory,
  onClearAllHistory,
  confirmDeleteAttemptId,
  onSelectConfirmDelete,
  deletingAttemptId,
  onDeleteAttempt,
  onOpenOmrPreview,
  onOpenReview,
}) => {
  return (
    <div className="space-y-3">
      {historyActionError && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          <span>{historyActionError}</span>
          <button
            type="button"
            onClick={onDismissError}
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
                onClick={onClearAllHistory}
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
                onClick={() => onToggleConfirmClearAll(false)}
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
                onSelectConfirmDelete(null);
                onToggleConfirmClearAll(true);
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
        attempts.map((a, idx) => {
          const isConfirming = confirmDeleteAttemptId === a.id;
          const isDeleting = deletingAttemptId === a.id;

          return (
            <div
              key={a.id}
              style={{ '--stagger-i': idx } as React.CSSProperties}
              className="hnue-glass-card hnue-spotlight-card hnue-stagger-in flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white/95 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900/95"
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
                    onClick={() => onOpenOmrPreview(a)}
                    className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/50"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    Xem ảnh phiếu
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenReview(a)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 dark:bg-emerald-500 dark:hover:bg-emerald-600"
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
                      onClick={() => onDeleteAttempt(a)}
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
                      onClick={() => onSelectConfirmDelete(null)}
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
                      onToggleConfirmClearAll(false);
                      onSelectConfirmDelete(a.id);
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

      {hasMoreAttempts && onLoadMoreAttempts && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            disabled={loadingMoreAttempts}
            onClick={onLoadMoreAttempts}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {loadingMoreAttempts && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {loadingMoreAttempts ? 'Đang tải thêm...' : 'Xem thêm lịch sử'}
          </button>
        </div>
      )}
    </div>
  );
};
