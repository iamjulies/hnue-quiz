import React from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import type { DraftQuestion, QuestionReport } from '../../types/database';
import { MathChemRenderer } from '../MathChemRenderer';

interface AuthorReportsInboxProps {
  quizReports: QuestionReport[];
  questions: DraftQuestion[];
  showResolvedReports: boolean;
  setShowResolvedReports: React.Dispatch<React.SetStateAction<boolean>>;
  resolvingReportId: string | null;
  reportResolutionNotes: Record<string, string>;
  setReportResolutionNotes: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  onResolveReport: (reportId: string) => void;
}

export const AuthorReportsInbox: React.FC<AuthorReportsInboxProps> = ({
  quizReports,
  questions,
  showResolvedReports,
  setShowResolvedReports,
  resolvingReportId,
  reportResolutionNotes,
  setReportResolutionNotes,
  onResolveReport,
}) => {
  if (quizReports.length === 0) return null;

  const openCount = quizReports.filter((r) => r.status === 'open').length;
  const visibleReports = showResolvedReports
    ? quizReports
    : quizReports.filter((r) => r.status === 'open');
  const questionMetaById = new Map(
    questions.map((q, idx) => [q.tempId, { num: idx + 1, content: q.content }]),
  );

  return (
    <div
      id="author-reports"
      className="scroll-mt-24 space-y-3 rounded-2xl border border-amber-300/80 bg-amber-50/70 p-5 dark:border-amber-800/70 dark:bg-amber-950/25"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" />
          <h2 className="text-sm font-extrabold text-amber-950 dark:text-amber-100">
            Báo lỗi câu hỏi từ người học ({openCount} chưa xử lý / {quizReports.length} tổng)
          </h2>
        </div>
        {quizReports.length > openCount && (
          <button
            type="button"
            onClick={() => setShowResolvedReports((v) => !v)}
            className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200"
          >
            {showResolvedReports
              ? 'Chỉ xem chưa xử lý'
              : `Xem cả đã sửa (${quizReports.length - openCount})`}
          </button>
        )}
      </div>

      {visibleReports.length === 0 ? (
        <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
          Tất cả báo lỗi của bộ đề này đã được đánh dấu đã sửa!
        </p>
      ) : (
        <div className="space-y-2.5">
          {visibleReports.map((rep) => {
            const qMeta = questionMetaById.get(rep.question_id);
            const isOpen = rep.status === 'open';
            return (
              <div
                key={rep.id}
                className={`flex flex-col justify-between gap-3 rounded-xl border bg-white p-3.5 sm:flex-row sm:items-start dark:bg-slate-900 ${
                  isOpen
                    ? 'border-amber-200 dark:border-amber-800/60'
                    : 'border-slate-200 opacity-80 dark:border-slate-800'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded bg-indigo-50 px-2 py-0.5 font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                      {qMeta ? `Câu ${qMeta.num}` : 'Câu hỏi'}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                        isOpen
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                          : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      }`}
                    >
                      {isOpen ? 'Chờ xử lý' : 'Đã sửa'}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Người báo: <strong>{rep.reporter?.full_name || 'Thành viên'}</strong>
                      {rep.reporter?.student_class ? ` (${rep.reporter.student_class})` : ''} •{' '}
                      {new Date(rep.created_at).toLocaleString('vi-VN')}
                    </span>
                  </div>
                  {qMeta?.content && (
                    <div className="line-clamp-2 text-xs text-slate-600 dark:text-slate-300">
                      <MathChemRenderer content={qMeta.content} />
                    </div>
                  )}
                  <p className="rounded-lg bg-amber-50/80 px-2.5 py-1.5 text-xs font-medium text-amber-950 dark:bg-amber-950/40 dark:text-amber-200">
                    Lý do: {rep.reason}
                  </p>
                  {!isOpen && rep.resolution_note && (
                    <p className="rounded-lg bg-emerald-50/90 px-2.5 py-1.5 text-xs font-medium text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                      Phản hồi đã gửi: {rep.resolution_note}
                    </p>
                  )}
                  {isOpen && (
                    <div className="pt-1">
                      <input
                        type="text"
                        maxLength={280}
                        value={reportResolutionNotes[rep.id] ?? ''}
                        onChange={(e) =>
                          setReportResolutionNotes((prev) => ({
                            ...prev,
                            [rep.id]: e.target.value,
                          }))
                        }
                        placeholder="Lời nhắn gửi người báo lỗi (VD: Đã sửa sang C / Giải thích thêm...)"
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                      />
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {qMeta && (
                    <button
                      type="button"
                      onClick={() => {
                        document
                          .getElementById(`draft-q-${rep.question_id}`)
                          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Tới câu {qMeta.num}
                    </button>
                  )}
                  {isOpen && (
                    <button
                      type="button"
                      disabled={resolvingReportId === rep.id}
                      onClick={() => onResolveReport(rep.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {resolvingReportId === rep.id ? 'Đang lưu...' : 'Đánh dấu đã sửa'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
