import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Pencil, Trash2 } from 'lucide-react';
import { getCourseColor } from '../lib/courseColors';
import { formatShortSchoolName, type CourseMaterialCount } from '../lib/courses';
import type { Course } from '../types/database';

type ArtworkDomain =
  | 'chemistry'
  | 'statistics'
  | 'math'
  | 'philosophy'
  | 'pedagogy'
  | 'english'
  | 'defense'
  | 'general';

function resolveArtworkDomain(code: string, category: string, name: string): ArtworkDomain {
  const hay = `${code} ${category} ${name}`.toLowerCase();
  if (/math137|thống kê|xác suất/.test(hay)) return 'statistics';
  if (/chem|hóa học|hoá học|khtn|vật lí|vật lý|phys|sinh học|bio/.test(hay)) return 'chemistry';
  if (/math|toán|đại số|giải tích|ma trận|tin học|comp|it\d/.test(hay)) return 'math';
  if (/phis|pol|triết|mác|lênin|tư tưởng|pháp luật|chính trị|lịch sử|hist/.test(hay)) {
    return 'philosophy';
  }
  if (/psyc|psy|tâm lí|tâm lý|giáo dục|sư phạm|ped/.test(hay)) return 'pedagogy';
  if (/eng|tiếng anh|ngoại ngữ|anh văn|ngôn ngữ/.test(hay)) return 'english';
  if (/gdqp|quốc phòng|an ninh|quân sự|thể chất/.test(hay)) return 'defense';
  return 'general';
}

const ARTWORK_THEME: Record<ArtworkDomain, string> = {
  chemistry:
    'from-emerald-500/15 via-teal-500/10 to-sky-500/15 text-emerald-600 ring-emerald-500/20 dark:from-emerald-400/20 dark:via-teal-400/10 dark:to-sky-400/15 dark:text-emerald-300 dark:ring-emerald-400/25',
  statistics:
    'from-cyan-500/15 via-sky-500/10 to-indigo-500/15 text-cyan-700 ring-cyan-500/20 dark:from-cyan-400/20 dark:via-sky-400/10 dark:to-indigo-400/15 dark:text-cyan-300 dark:ring-cyan-400/25',
  math:
    'from-indigo-500/15 via-violet-500/10 to-blue-500/15 text-indigo-600 ring-indigo-500/20 dark:from-indigo-400/20 dark:via-violet-400/10 dark:to-blue-400/15 dark:text-indigo-300 dark:ring-indigo-400/25',
  philosophy:
    'from-amber-500/15 via-orange-500/10 to-rose-500/15 text-amber-700 ring-amber-500/20 dark:from-amber-400/20 dark:via-orange-400/10 dark:to-rose-400/15 dark:text-amber-300 dark:ring-amber-400/25',
  pedagogy:
    'from-fuchsia-500/15 via-pink-500/10 to-rose-500/15 text-fuchsia-700 ring-fuchsia-500/20 dark:from-fuchsia-400/20 dark:via-pink-400/10 dark:to-rose-400/15 dark:text-fuchsia-300 dark:ring-fuchsia-400/25',
  english:
    'from-sky-500/15 via-blue-500/10 to-indigo-500/15 text-sky-700 ring-sky-500/20 dark:from-sky-400/20 dark:via-blue-400/10 dark:to-indigo-400/15 dark:text-sky-300 dark:ring-sky-400/25',
  defense:
    'from-lime-500/15 via-emerald-500/10 to-teal-500/15 text-emerald-700 ring-emerald-500/20 dark:from-lime-400/20 dark:via-emerald-400/10 dark:to-teal-400/15 dark:text-emerald-300 dark:ring-emerald-400/25',
  general:
    'from-slate-500/12 via-indigo-500/10 to-violet-500/12 text-slate-700 ring-slate-400/25 dark:from-slate-400/15 dark:via-indigo-400/15 dark:to-violet-400/15 dark:text-slate-200 dark:ring-white/15',
};

function CourseArtwork({ course }: { course: Course }) {
  const domain = resolveArtworkDomain(course.code, course.category, course.name);
  const themeClass = ARTWORK_THEME[domain];

  return (
    <div
      aria-hidden="true"
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ring-1 ${themeClass}`}
    >
      {domain === 'chemistry' && (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 3h6M10 3v5.5L5.4 16.8A2 2 0 0 0 7.1 20h9.8a2 2 0 0 0 1.7-3.2L14 8.5V3" />
          <path d="M7.5 15h9" />
        </svg>
      )}
      {domain === 'statistics' && (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 20h16" />
          <rect x="6" y="12" width="3" height="6" rx="0.8" />
          <rect x="10.5" y="7" width="3" height="11" rx="0.8" />
          <rect x="15" y="10" width="3" height="8" rx="0.8" />
          <path d="M5 9c3-4 6-4 8-1s4 2 6-2" opacity="0.65" />
        </svg>
      )}
      {domain === 'math' && (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 4H4v16h2M18 4h2v16h-2" />
          <circle cx="9" cy="9" r="1" fill="currentColor" />
          <circle cx="15" cy="9" r="1" fill="currentColor" />
          <circle cx="9" cy="15" r="1" fill="currentColor" />
          <circle cx="15" cy="15" r="1" fill="currentColor" />
        </svg>
      )}
      {domain === 'philosophy' && (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3v17M7 20h10M5 7h14" />
          <path d="M5 7l-2 5h4l-2-5ZM19 7l-2 5h4l-2-5Z" />
        </svg>
      )}
      {domain === 'pedagogy' && (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 4.5a4.5 4.5 0 0 0-4.5 4.5c0 1.8 1 3.2 2 4.2.5.5.8 1.1.8 1.8h3.4c0-.7.3-1.3.8-1.8 1-1 2-2.4 2-4.2A4.5 4.5 0 0 0 12 4.5Z" />
          <path d="M10 18h4M10.5 20.5h3" />
        </svg>
      )}
      {domain === 'english' && (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="8.5" />
          <path d="M3.8 12h16.4M12 3.5a12 12 0 0 1 0 17M12 3.5a12 12 0 0 0 0 17" />
        </svg>
      )}
      {domain === 'defense' && (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3l7 3v5.5c0 4.5-3 7.8-7 9.5-4-1.7-7-5-7-9.5V6l7-3Z" />
          <path d="m9.5 12 1.8 1.8 3.5-3.8" />
        </svg>
      )}
      {domain === 'general' && (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z" />
          <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5a2.5 2.5 0 0 1 2.5 2V5.5Z" />
        </svg>
      )}
    </div>
  );
}

interface CourseCardProps {
  course: Course;
  counts: CourseMaterialCount;
  actionLabel?: string;
  canManage?: boolean;
  onEdit?: (course: Course) => void;
  onDelete?: (course: Course) => void;
}

export const CourseCard: React.FC<CourseCardProps> = ({
  course,
  counts,
  actionLabel = 'Vào ôn tập',
  canManage = false,
  onEdit,
  onDelete,
}) => {
  const color = getCourseColor(course.code, course.category);
  const totalMaterials = counts.quizzesCount + counts.notesCount;
  const shortSchool = formatShortSchoolName(course.school);

  return (
    <Link
      to={`/courses/${course.id}`}
      className={`group flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 transition hover:shadow-md dark:border-white/10 dark:bg-slate-900 ${color.cardAccent}`}
    >
      <div>
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <span className={`rounded-lg px-2.5 py-1 text-xs font-bold ${color.badge}`}>
            {course.code}
          </span>
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[11px] font-medium text-slate-400">
              {course.category}
            </span>
            {canManage && (onEdit || onDelete) && (
              <div className="flex shrink-0 items-center gap-1">
                {onEdit && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onEdit(course);
                    }}
                    title="Sửa học phần"
                    aria-label="Sửa học phần"
                    className="rounded-lg border border-slate-200 p-1 text-slate-500 transition hover:bg-slate-100 hover:text-indigo-600 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
                {onDelete && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onDelete(course);
                    }}
                    title="Xóa học phần"
                    aria-label="Xóa học phần"
                    className="rounded-lg border border-slate-200 p-1 text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-rose-950/50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="mt-0.5 flex items-start gap-3">
          <CourseArtwork course={course} />
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold leading-snug text-slate-900 group-hover:text-indigo-600 dark:text-white dark:group-hover:text-indigo-400">
              {course.name}
            </h3>
            {shortSchool && (
              <span className="mt-1 inline-block max-w-full truncate rounded-md border border-sky-200/80 bg-sky-50/90 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/50 dark:text-sky-300">
                {shortSchool}
              </span>
            )}
          </div>
        </div>
        <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
          {course.description}
        </p>
      </div>
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
        <span
          className={
            totalMaterials > 0
              ? 'font-semibold text-slate-600 dark:text-slate-300'
              : 'text-slate-400 dark:text-slate-500'
          }
        >
          {totalMaterials > 0
            ? `${counts.quizzesCount} đề • ${counts.notesCount} lý thuyết`
            : 'Chưa có tài liệu'}
        </span>
        <span className={`inline-flex shrink-0 items-center gap-1 font-semibold ${color.text}`}>
          {actionLabel}
          <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-1" />
        </span>
      </div>
    </Link>
  );
};
