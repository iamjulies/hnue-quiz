import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Pencil, Pin, Trash2 } from 'lucide-react';
import { getCourseColor } from '../lib/courseColors';
import { formatShortSchoolName, type CourseMaterialCount } from '../lib/courses';
import type { Course } from '../types/database';
import { CourseArtwork } from './CourseArtwork';

interface CourseCardProps {
  course: Course;
  counts: CourseMaterialCount;
  actionLabel?: string;
  canManage?: boolean;
  isPinned?: boolean;
  onTogglePin?: (course: Course) => void;
  onEdit?: (course: Course) => void;
  onDelete?: (course: Course) => void;
  staggerIndex?: number;
}

export const CourseCard: React.FC<CourseCardProps> = ({
  course,
  counts,
  actionLabel = 'Vào ôn tập',
  canManage = false,
  isPinned = false,
  onTogglePin,
  onEdit,
  onDelete,
  staggerIndex,
}) => {
  const color = getCourseColor(course.code, course.category);
  const totalMaterials = counts.quizzesCount + counts.notesCount;
  const shortSchool = formatShortSchoolName(course.school);
  const staggerStyle =
    staggerIndex !== undefined
      ? ({ '--stagger-i': staggerIndex } as React.CSSProperties)
      : undefined;

  return (
    <Link
      to={`/courses/${course.id}`}
      style={staggerStyle}
      className={`hnue-glass-card hnue-spotlight-card ${staggerIndex !== undefined ? 'hnue-stagger-in' : ''} group flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200/80 bg-white/85 p-5 dark:border-white/10 dark:bg-slate-900/80 ${color.cardAccent}`}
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
            {onTogglePin && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onTogglePin(course);
                }}
                title={isPinned ? 'Bỏ ghim học phần' : 'Ghim học phần'}
                aria-label={isPinned ? 'Bỏ ghim học phần' : 'Ghim học phần'}
                className={`rounded-lg border p-1 transition ${
                  isPinned
                    ? 'border-amber-300 bg-amber-50 text-amber-600 hover:bg-amber-100 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-400'
                    : 'border-slate-200 text-slate-400 hover:bg-slate-100 hover:text-amber-600 dark:border-slate-700 dark:text-slate-500 dark:hover:bg-slate-800'
                }`}
              >
                <Pin className={`h-3.5 w-3.5 ${isPinned ? 'fill-current' : ''}`} />
              </button>
            )}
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
          <CourseArtwork
            code={course.code}
            category={course.category}
            name={course.name}
            size="md"
          />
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
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs tabular-nums dark:border-slate-800">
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
