import React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  Edit3,
  Flame,
  Loader2,
} from 'lucide-react';
import { getCourseColor } from '../../lib/courseColors';
import type { Quiz } from '../../types/database';
import { QuizDifficultyBadge } from '../QuizDifficultyBadge';
import { QuizArchivedBadge } from '../QuizArchivedBadge';

interface DashboardMyQuizzesTabProps {
  myQuizzes: Quiz[];
  togglingArchiveQuizId: string | null;
  onToggleArchiveQuiz: (quiz: Quiz) => void;
  togglingFeaturedQuizId: string | null;
  onToggleFeaturedQuiz: (quiz: Quiz) => void;
}

export const DashboardMyQuizzesTab: React.FC<DashboardMyQuizzesTabProps> = ({
  myQuizzes,
  togglingArchiveQuizId,
  onToggleArchiveQuiz,
  togglingFeaturedQuizId,
  onToggleFeaturedQuiz,
}) => {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {myQuizzes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 md:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          Bạn chưa tạo bộ đề nào.
        </div>
      ) : (
        [...myQuizzes]
          .sort((a, b) => {
            const reportDiff = (b.open_reports_count ?? 0) - (a.open_reports_count ?? 0);
            if (reportDiff !== 0) return reportDiff;
            return (b.is_author_featured ? 1 : 0) - (a.is_author_featured ? 1 : 0);
          })
          .map((q) => {
            const canHype =
              q.visibility === 'public' && !q.is_archived && (q.question_count ?? 0) >= 10;
            const isHyped = Boolean(q.is_author_featured && !q.is_archived);
            return (
              <div
                key={q.id}
                className={`flex min-w-0 flex-col justify-between gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center ${
                  (q.open_reports_count ?? 0) > 0
                    ? 'border-rose-300 bg-rose-50/40 dark:border-rose-900/60 dark:bg-rose-950/20'
                    : isHyped
                      ? 'border-orange-300 bg-orange-50/30 ring-1 ring-orange-200/70 dark:border-orange-700/70 dark:bg-orange-950/20 dark:ring-orange-900/40 love:border-pink-400 love:bg-pink-50/40 love:ring-pink-200/70'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {q.course?.name && (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          getCourseColor(q.course.code, q.course.category).badge
                        }`}
                      >
                        {q.course.code || q.course.name}
                      </span>
                    )}
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      Mã: {q.share_code}
                    </span>
                    <QuizDifficultyBadge difficulty={q.difficulty} compact />
                    <QuizArchivedBadge isArchived={q.is_archived} compact />
                    {isHyped && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-orange-700 dark:bg-orange-950/70 dark:text-orange-300 love:bg-pink-100 love:text-pink-700">
                        🔥 Tâm đắc
                      </span>
                    )}
                    <span className="text-slate-400">
                      • {q.question_count ?? 0} câu • {(q.attempt_count ?? 0).toLocaleString('vi-VN')} lượt làm
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {q.visibility === 'public'
                        ? 'Công khai'
                        : q.visibility === 'unlisted'
                          ? 'Qua link'
                          : 'Riêng tư'}
                    </span>
                    {(q.open_reports_count ?? 0) > 0 && (
                      <Link
                        to={`/edit/${q.id}`}
                        className="inline-flex items-center gap-1 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-200 dark:bg-rose-950/60 dark:text-rose-300"
                      >
                        <AlertTriangle className="h-3 w-3" /> {q.open_reports_count} báo lỗi
                      </Link>
                    )}
                  </div>
                  <h3 className="mt-1 truncate text-sm font-bold text-slate-900 dark:text-white">
                    {q.title}
                  </h3>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {canHype && (
                    <button
                      type="button"
                      disabled={togglingFeaturedQuizId === q.id}
                      onClick={() => onToggleFeaturedQuiz(q)}
                      title={
                        isHyped
                          ? 'Bỏ chọn Đề tâm đắc cho học phần này'
                          : 'Hype đề này thành Đề tâm đắc của bạn trong học phần (tối đa 1 đề/học phần)'
                      }
                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-bold transition disabled:opacity-60 ${
                        isHyped
                          ? 'border-orange-400 bg-gradient-to-r from-amber-50 to-orange-100 text-orange-700 hover:from-amber-100 hover:to-orange-200 dark:border-orange-700 dark:from-amber-950/70 dark:to-orange-950/70 dark:text-orange-300 love:border-pink-400 love:from-pink-50 love:to-amber-50 love:text-pink-700'
                          : 'border-slate-200 text-slate-600 hover:border-orange-300 hover:bg-orange-50/70 hover:text-orange-700 dark:border-slate-700 dark:text-slate-300 dark:hover:border-orange-800 dark:hover:bg-orange-950/40 dark:hover:text-orange-300'
                      }`}
                    >
                      {togglingFeaturedQuizId === q.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Flame className={`h-3.5 w-3.5 ${isHyped ? 'fill-orange-500 text-orange-500' : ''}`} />
                      )}
                      <span>{isHyped ? 'Đang Hype ✓' : 'Hype đề này'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={togglingArchiveQuizId === q.id}
                    onClick={() => onToggleArchiveQuiz(q)}
                    title={
                      q.is_archived
                        ? 'Bỏ mác đề form cũ / hiển thị lại mặc định'
                        : 'Gắn mác Đề form cũ / Lưu trữ'
                    }
                    className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-semibold transition disabled:opacity-60 ${
                      q.is_archived
                        ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/50'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {togglingArchiveQuizId === q.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Archive className="h-3.5 w-3.5" />
                    )}
                    <span className="hidden sm:inline">
                      {q.is_archived ? 'Bỏ lưu trữ' : 'Lưu trữ'}
                    </span>
                  </button>
                  <Link
                    to={`/edit/${q.id}`}
                    className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    title="Chỉnh sửa"
                  >
                    <Edit3 className="h-4 w-4" />
                  </Link>
                  <Link
                    to={`/quiz/${q.id}`}
                    className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white"
                  >
                    <BookOpen className="h-3.5 w-3.5" /> Mở
                  </Link>
                </div>
              </div>
            );
          })
      )}
    </div>
  );
};
