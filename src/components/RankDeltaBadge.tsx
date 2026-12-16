import React from 'react';
import type { RankDeltaValue } from '../lib/leaderboardRewards';

interface RankDeltaBadgeProps {
  delta: RankDeltaValue | null | undefined;
  compact?: boolean;
  suffix?: string;
  className?: string;
}

export const RankDeltaBadge: React.FC<RankDeltaBadgeProps> = ({
  delta,
  compact = false,
  suffix,
  className = '',
}) => {
  if (delta === null || delta === undefined) return null;

  let text = '—';
  let toneClass =
    'border-slate-200/80 bg-slate-100 text-slate-400 dark:border-slate-700/70 dark:bg-slate-800/80 dark:text-slate-500';
  let titleText = 'Giữ nguyên thứ hạng so với hôm qua (00:00)';

  if (delta === 'NEW') {
    text = 'NEW';
    toneClass =
      'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/60 dark:text-sky-300 love:border-pink-200 love:bg-pink-50 love:text-pink-700';
    titleText = 'Mới góp mặt trên bảng xếp hạng so với hôm qua (00:00)';
  } else if (delta > 0) {
    text = `▲ +${delta}`;
    toneClass =
      'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300';
    titleText = `Tăng ${delta} hạng so với hôm qua (00:00)`;
  } else if (delta < 0) {
    text = `▼ ${delta}`;
    toneClass =
      'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/60 dark:text-rose-300';
    titleText = `Hạ ${Math.abs(delta)} hạng so với hôm qua (00:00)`;
  }

  return (
    <span
      title={titleText}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border font-extrabold whitespace-nowrap tabular-nums ${
        compact ? 'px-2 py-0.5 text-[10px] leading-tight' : 'px-2 py-0.5 text-[11px] leading-tight'
      } ${toneClass} ${className}`}
    >
      <span>{text}</span>
      {suffix && <span className="font-semibold opacity-90">{suffix}</span>}
    </span>
  );
};
