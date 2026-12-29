import React from 'react';
import { ChevronDown, ChevronUp, FlaskConical } from 'lucide-react';
import { MathChemRenderer } from '../MathChemRenderer';

export interface QuizReferenceNoteBannerProps {
  referenceNote: string;
  expanded?: boolean;
  onToggle?: () => void;
  collapsible?: boolean;
  className?: string;
}

export const QuizReferenceNoteBanner: React.FC<QuizReferenceNoteBannerProps> = ({
  referenceNote,
  expanded = true,
  onToggle,
  collapsible = true,
  className = '',
}) => {
  if (!referenceNote.trim()) return null;

  return (
    <div
      className={`rounded-2xl border border-indigo-200/85 bg-indigo-50/75 px-3.5 py-2.5 text-xs text-slate-800 shadow-2xs dark:border-indigo-900/60 dark:bg-indigo-950/35 dark:text-slate-100 love:border-pink-200 love:bg-pink-50/75 love:text-rose-950 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 font-extrabold text-indigo-800 dark:text-indigo-200 love:text-pink-700">
          <FlaskConical className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Dữ kiện &amp; Kí hiệu chung của đề</span>
        </div>
        {collapsible && onToggle && (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-indigo-200/80 bg-white/85 px-2 py-0.5 text-[11px] font-bold text-indigo-700 transition hover:bg-white dark:border-indigo-800/70 dark:bg-slate-900/80 dark:text-indigo-300 dark:hover:bg-slate-900 love:border-pink-200 love:text-pink-700"
          >
            {expanded ? (
              <>
                <ChevronUp className="h-3 w-3" />
                Thu gọn
              </>
            ) : (
              <>
                <ChevronDown className="h-3 w-3" />
                Mở rộng
              </>
            )}
          </button>
        )}
      </div>

      {(!collapsible || expanded) && (
        <div className="mt-2 border-t border-indigo-200/60 pt-2 text-xs leading-relaxed text-slate-700 dark:border-indigo-900/50 dark:text-slate-200 love:border-pink-200/60 love:text-rose-950 [&_p]:mb-1 [&_p:last-child]:mb-0">
          <MathChemRenderer content={referenceNote} />
        </div>
      )}
    </div>
  );
};
