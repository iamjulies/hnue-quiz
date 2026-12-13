import React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  Edit3,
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
}

export const DashboardMyQuizzesTab: React.FC<DashboardMyQuizzesTabProps> = ({
  myQuizzes,
  togglingArchiveQuizId,
  onToggleArchiveQuiz,
}) => {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {myQuizzes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 md:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          Bạn chưa tạo bộ đề nào.
        </div>
      ) : (
        [...myQuizzes]
          .sort((a, b) => (b.open_reports_count ?? 0) - (a.open_reports_count ?? 0))
          .map((q) => (
            <div
              key={q.id}
              className={`flex items-center justify-between gap-3 rounded-2xl border p-4 ${
                (q.open_reports_count ?? 0) > 0
                  ? 'border-rose-300 bg-rose-50/40 dark:border-rose-900/60 dark:bg-rose-950/20'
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
              <div className="flex shrink-0 items-center gap-2">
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
          ))
      )}
    </div>
  );
};
