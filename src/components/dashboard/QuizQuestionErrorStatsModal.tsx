import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart2,
  CheckCircle2,
  Edit3,
  Flag,
  Loader2,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { cfReports, isCfPrimaryActive } from '../../lib/cfDataApi';
import type { QuestionType, Quiz } from '../../types/database';
import { MathChemRenderer } from '../MathChemRenderer';

export interface QuestionErrorStatRow {
  question_id: string;
  order_index: number;
  question_type: QuestionType;
  content: string;
  total_attempts: number;
  wrong_count: number;
  error_rate: number;
  most_common_wrong_answer: string | null;
  open_reports_count: number;
}

interface QuizQuestionErrorStatsModalProps {
  quiz: Quiz | null;
  onClose: () => void;
}

function getTypeLabel(t: QuestionType): string {
  switch (t) {
    case 'multi_select':
      return 'Nhiều Đ/A';
    case 'true_false':
      return 'Đúng / Sai';
    case 'short_answer':
      return 'Trả lời ngắn';
    case 'dropdown_match':
      return 'Dropdown';
    default:
      return 'Trắc nghiệm';
  }
}

export const QuizQuestionErrorStatsModal: React.FC<QuizQuestionErrorStatsModalProps> = ({
  quiz,
  onClose,
}) => {
  const [rows, setRows] = useState<QuestionErrorStatRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!quiz) return;
    let active = true;
    setLoading(true);
    setError('');
    setRows([]);

    void (async () => {
      if (isCfPrimaryActive()) {
        try {
          const cfRows = await cfReports.getQuizQuestionErrorStats(quiz.id);
          if (!active) return;
          setLoading(false);
          setRows(cfRows);
        } catch (err) {
          if (!active) return;
          setLoading(false);
          setError(err instanceof Error ? err.message : 'Không thể tải thống kê câu hỏi.');
        }
        return;
      }

      const { data, error: rpcError } = await supabase.rpc('get_quiz_question_error_stats', {
        p_quiz_id: quiz.id,
      });
      if (!active) return;
      setLoading(false);
      if (rpcError) {
        setError(rpcError.message || 'Không thể tải thống kê câu hỏi.');
        return;
      }
      const normalized = ((data as QuestionErrorStatRow[] | null) ?? []).map((r) => ({
        ...r,
        total_attempts: Number(r.total_attempts ?? 0),
        wrong_count: Number(r.wrong_count ?? 0),
        error_rate: Number(r.error_rate ?? 0),
        open_reports_count: Number(r.open_reports_count ?? 0),
      }));
      setRows(normalized);
    })();

    return () => {
      active = false;
    };
  }, [quiz]);

  useEffect(() => {
    if (!quiz) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quiz, onClose]);

  if (!quiz) return null;

  const highErrorCount = rows.filter((r) => r.error_rate >= 60 && r.total_attempts >= 2).length;
  const totalOpenReports = rows.reduce((sum, r) => sum + r.open_reports_count, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-sm sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Thống kê câu hỏi hay sai nhất"
    >
      <div
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl dark:border-white/10 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffafb]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-white/10 love:border-pink-100">
          <div className="flex items-start gap-3 min-w-0">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300">
              <BarChart2 className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h2 className="font-editorial truncate text-lg font-bold text-slate-900 dark:text-white">
                Thống kê câu hỏi hay sai nhất
              </h2>
              <p className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                {quiz.title}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng thống kê"
            className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!loading && !error && rows.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 text-xs dark:border-white/10 dark:bg-slate-950/50 love:border-pink-100 love:bg-pink-50/40">
            <span className="rounded-lg bg-white px-2.5 py-1 font-semibold text-slate-700 shadow-2xs dark:bg-slate-900 dark:text-slate-200">
              {rows.length} câu hỏi
            </span>
            {highErrorCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-2.5 py-1 font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                {highErrorCount} câu sai ≥ 60%
              </span>
            )}
            {totalOpenReports > 0 && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                <Flag className="h-3.5 w-3.5" />
                {totalOpenReports} báo lỗi đang mở
              </span>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-14 text-sm text-slate-500">
              <Loader2 className="mb-2 h-6 w-6 animate-spin text-indigo-500" />
              Đang tổng hợp dữ liệu làm bài...
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              {error}
            </div>
          ) : rows.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              Chưa có câu hỏi nào trong bộ đề này.
            </div>
          ) : (
            <div className="space-y-3">
              {rows.map((row) => {
                const isAbnormal = row.error_rate >= 60 && row.total_attempts >= 2;
                const isModerate = !isAbnormal && row.error_rate >= 35 && row.total_attempts >= 2;
                const rateBadgeCls = isAbnormal
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                  : isModerate
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300';

                return (
                  <div
                    key={row.question_id}
                    className={`rounded-2xl border p-4 transition ${
                      isAbnormal || row.open_reports_count > 0
                        ? 'border-rose-200 bg-rose-50/30 dark:border-rose-900/60 dark:bg-rose-950/15'
                        : 'border-slate-200/80 bg-white dark:border-white/10 dark:bg-slate-950/40'
                    }`}
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="rounded-lg bg-slate-900 px-2 py-0.5 font-bold text-white dark:bg-slate-700">
                          Câu {row.order_index + 1}
                        </span>
                        <span className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                          {getTypeLabel(row.question_type)}
                        </span>
                        <span className={`rounded-lg px-2 py-0.5 font-bold ${rateBadgeCls}`}>
                          {row.total_attempts > 0
                            ? `Sai ${row.error_rate}% (${row.wrong_count}/${row.total_attempts})`
                            : 'Chưa có lượt làm'}
                        </span>
                        {isAbnormal && (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white">
                            <AlertTriangle className="h-3 w-3" /> Sai bất thường
                          </span>
                        )}
                        {row.open_reports_count > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white">
                            <Flag className="h-3 w-3" /> {row.open_reports_count} báo lỗi
                          </span>
                        )}
                      </div>

                      <Link
                        to={`/edit/${quiz.id}?questionId=${row.question_id}`}
                        onClick={onClose}
                        className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-200"
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Sửa câu này
                      </Link>
                    </div>

                    <div className="line-clamp-3 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                      <MathChemRenderer content={row.content} />
                    </div>

                    {row.most_common_wrong_answer ? (
                      <div className="mt-2.5 rounded-xl border border-rose-200/70 bg-white/90 px-3 py-2 text-xs text-slate-700 dark:border-rose-900/40 dark:bg-slate-900/70 dark:text-slate-300">
                        <span className="font-bold text-rose-600 dark:text-rose-400">
                          Đáp án sai hay bị chọn nhất:{' '}
                        </span>
                        <MathChemRenderer content={row.most_common_wrong_answer} inline />
                      </div>
                    ) : row.total_attempts > 0 && row.wrong_count === 0 ? (
                      <div className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" /> 100% người làm đều trả lời đúng
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
