import React from 'react';

interface GlassCardSkeletonProps {
  variant?: 'quiz' | 'course';
}

export const GlassCardSkeleton: React.FC<GlassCardSkeletonProps> = ({ variant = 'quiz' }) => {
  if (variant === 'course') {
    return (
      <div className="hnue-glass-surface flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200/80 bg-white/80 p-5 dark:border-white/10 dark:bg-slate-900/75">
        <div>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="hnue-shimmer h-6 w-20 rounded-lg bg-slate-200/80 dark:bg-slate-800/80" />
            <div className="hnue-shimmer h-4 w-24 rounded bg-slate-200/70 dark:bg-slate-800/70" />
          </div>
          <div className="mt-1 flex items-start gap-3">
            <div className="hnue-shimmer h-12 w-12 shrink-0 rounded-2xl bg-slate-200/85 dark:bg-slate-800/85" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="hnue-shimmer h-5 w-4/5 rounded-md bg-slate-200/80 dark:bg-slate-800/80" />
              <div className="hnue-shimmer h-3.5 w-2/3 rounded bg-slate-100/90 dark:bg-slate-800/60" />
            </div>
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between border-t border-slate-100/80 pt-3 dark:border-white/10">
          <div className="hnue-shimmer h-3.5 w-28 rounded bg-slate-200/75 dark:bg-slate-800/75" />
          <div className="hnue-shimmer h-3.5 w-20 rounded bg-slate-200/75 dark:bg-slate-800/75" />
        </div>
      </div>
    );
  }

  return (
    <div className="hnue-glass-surface flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200/80 bg-white/80 p-5 dark:border-white/10 dark:bg-slate-900/75">
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="hnue-shimmer h-5 w-28 rounded-lg bg-slate-200/80 dark:bg-slate-800/80" />
          <div className="flex gap-1.5">
            <div className="hnue-shimmer h-5 w-14 rounded-lg bg-slate-200/80 dark:bg-slate-800/80" />
            <div className="hnue-shimmer h-5 w-16 rounded-lg bg-slate-200/80 dark:bg-slate-800/80" />
          </div>
        </div>
        <div className="flex items-start gap-3">
          <div className="hnue-shimmer h-10 w-10 shrink-0 rounded-xl bg-slate-200/85 dark:bg-slate-800/85" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="hnue-shimmer h-5 w-4/5 rounded-md bg-slate-200/80 dark:bg-slate-800/80" />
            <div className="hnue-shimmer h-3.5 w-full rounded bg-slate-100/90 dark:bg-slate-800/60" />
            <div className="hnue-shimmer h-3.5 w-2/3 rounded bg-slate-100/90 dark:bg-slate-800/60" />
          </div>
        </div>
        <div className="hnue-shimmer mt-3 h-3 w-32 rounded bg-slate-100/90 dark:bg-slate-800/60" />
      </div>
      <div className="mt-4 space-y-2.5 border-t border-slate-100/80 pt-3 dark:border-white/10">
        <div className="flex gap-3">
          <div className="hnue-shimmer h-3.5 w-14 rounded bg-slate-200/75 dark:bg-slate-800/75" />
          <div className="hnue-shimmer h-3.5 w-10 rounded bg-slate-200/75 dark:bg-slate-800/75" />
          <div className="hnue-shimmer h-3.5 w-16 rounded bg-slate-200/75 dark:bg-slate-800/75" />
        </div>
        <div className="flex items-center justify-between">
          <div className="flex gap-1.5">
            <div className="hnue-shimmer h-7 w-7 rounded-lg bg-slate-200/75 dark:bg-slate-800/75" />
            <div className="hnue-shimmer h-7 w-7 rounded-lg bg-slate-200/75 dark:bg-slate-800/75" />
          </div>
          <div className="hnue-shimmer h-7 w-24 rounded-xl bg-slate-200/80 dark:bg-slate-800/80" />
        </div>
      </div>
    </div>
  );
};
