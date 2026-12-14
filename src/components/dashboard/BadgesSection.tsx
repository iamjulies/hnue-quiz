import React from 'react';
import { Award, Lock } from 'lucide-react';
import type { UserBadgeItem } from './streakAndBadges';

interface BadgesSectionProps {
  badges: UserBadgeItem[];
}

export const BadgesSection: React.FC<BadgesSectionProps> = ({ badges }) => {
  const unlockedCount = badges.filter((b) => b.unlocked).length;

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
            <Award className="h-4 w-4 text-amber-500" />
            Tủ Huy hiệu thành tích
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Đã mở khóa <strong className="text-indigo-600 dark:text-indigo-400">{unlockedCount}/{badges.length}</strong> huy hiệu từ lịch sử ôn thi thực tế
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {badges.map((badge) => (
          <div
            key={badge.id}
            className={`flex flex-col justify-between rounded-2xl border p-3.5 transition ${
              badge.unlocked
                ? `${badge.accentCls} shadow-xs`
                : 'border-slate-200 bg-slate-50/70 opacity-70 dark:border-slate-800 dark:bg-slate-950/60'
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xl ${
                  badge.unlocked
                    ? 'bg-white shadow-xs dark:bg-slate-900'
                    : 'bg-slate-200/70 grayscale dark:bg-slate-800'
                }`}
              >
                {badge.emoji}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                    {badge.title}
                  </span>
                  {!badge.unlocked && <Lock className="h-3 w-3 shrink-0 text-slate-400" />}
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                  {badge.description}
                </p>
              </div>
            </div>

            <div className="mt-3">
              <div className="mb-1 flex items-center justify-between text-[10px] font-bold">
                <span className={badge.unlocked ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}>
                  {badge.unlocked ? 'Đã mở khóa' : badge.progressLabel}
                </span>
                <span className="text-slate-400">{badge.progressPct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all ${
                    badge.unlocked ? 'bg-emerald-500' : 'bg-indigo-500/70'
                  }`}
                  style={{ width: `${badge.progressPct}%` }}
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
