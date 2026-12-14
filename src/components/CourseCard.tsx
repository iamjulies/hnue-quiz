import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { getCourseColor } from '../lib/courseColors';
import { formatShortSchoolName, type CourseMaterialCount } from '../lib/courses';
import type { Course } from '../types/database';

interface CourseCardProps {
  course: Course;
  counts: CourseMaterialCount;
  actionLabel?: string;
}

export const CourseCard: React.FC<CourseCardProps> = ({
  course,
  counts,
  actionLabel = 'Vào ôn tập',
}) => {
  const color = getCourseColor(course.code, course.category);
  const totalMaterials = counts.quizzesCount + counts.notesCount;
  const shortSchool = formatShortSchoolName(course.school);

  return (
    <Link
      to={`/courses/${course.id}`}
      className={`group flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900 ${color.cardAccent}`}
    >
      <div>
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <span className={`rounded-lg px-2.5 py-1 text-xs font-bold ${color.badge}`}>
            {course.code}
          </span>
          <span className="truncate text-[11px] font-medium text-slate-400">
            {course.category}
          </span>
        </div>
        <h3 className="text-base font-bold text-slate-900 group-hover:text-indigo-600 dark:text-white dark:group-hover:text-indigo-400">
          {course.name}
        </h3>
        {shortSchool && (
          <span className="mt-1 inline-block max-w-full truncate rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-300">
            {shortSchool}
          </span>
        )}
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
