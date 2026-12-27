import React, { useEffect, useState } from 'react';
import { Clock, Trophy } from 'lucide-react';
import { getVietnamPeriodBounds } from '../lib/leaderboardRewards';

interface RaceSummaryBannerProps {
  metricLabel: string;
  metricValue: string;
  metricSubtitle: string;
  countdownLabel?: string;
  icon?: React.ReactNode;
}

function getRemainingParts(targetMs: number, nowMs: number) {
  const diff = Math.max(0, targetMs - nowMs);
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return {
    days: String(days).padStart(2, '0'),
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
    seconds: String(seconds).padStart(2, '0'),
  };
}

export const RaceSummaryBanner: React.FC<RaceSummaryBannerProps> = ({
  metricLabel,
  metricValue,
  metricSubtitle,
  countdownLabel = 'CHỐT BXH TUẦN SAU:',
  icon,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const { currWeekStartMs } = getVietnamPeriodBounds(new Date(nowMs));
  const weekCloseMs = currWeekStartMs + 7 * 24 * 60 * 60 * 1000;
  const remaining = getRemainingParts(weekCloseMs, nowMs);

  const countdownUnits = [
    { value: remaining.days, label: 'Ngày' },
    { value: remaining.hours, label: 'Giờ' },
    { value: remaining.minutes, label: 'Phút' },
    { value: remaining.seconds, label: 'Giây' },
  ];

  return (
    <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
      {/* Left Card: Warm Amber Summary */}
      <div className="hnue-glass-surface hnue-spotlight-card flex items-center justify-between gap-4 rounded-2xl border border-amber-300/70 bg-gradient-to-r from-amber-50/95 via-white to-amber-50/50 px-5 py-4 shadow-xs dark:border-amber-500/30 dark:from-amber-950/35 dark:via-slate-900/95 dark:to-slate-900/95 love:border-pink-200 love:from-pink-50/90 love:via-[#fffbfc] love:to-amber-50/60">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-md shadow-amber-500/25">
            {icon ?? <Trophy className="h-5 w-5" />}
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-bold tracking-wide text-slate-500 dark:text-slate-400">
              {metricLabel}
            </div>
            <div className="truncate text-lg font-black tracking-tight text-amber-600 tabular-nums sm:text-xl dark:text-amber-400">
              {metricValue}
            </div>
          </div>
        </div>
        <div className="shrink-0 text-right text-[11px] font-semibold text-slate-500 tabular-nums dark:text-slate-400">
          {metricSubtitle}
        </div>
      </div>

      {/* Right Card: Emerald/Teal Live Countdown */}
      <div className="hnue-glass-surface hnue-spotlight-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-300/70 bg-gradient-to-r from-teal-50/90 via-white to-emerald-50/60 px-5 py-3.5 shadow-xs dark:border-teal-500/30 dark:from-teal-950/40 dark:via-slate-900/95 dark:to-slate-900/95 love:border-sky-200 love:from-sky-50/80 love:via-[#fffbfc] love:to-teal-50/60">
        <div className="flex items-center gap-2 text-xs font-extrabold tracking-wider text-teal-800 uppercase dark:text-teal-200">
          <Clock className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <span>{countdownLabel}</span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {countdownUnits.map((unit, idx) => (
            <React.Fragment key={unit.label}>
              <div className="flex min-w-[46px] flex-col items-center rounded-xl border border-teal-200/90 bg-white/90 px-2 py-1.5 shadow-2xs dark:border-teal-500/25 dark:bg-slate-950/75">
                <span className="font-mono text-sm leading-none font-black tabular-nums text-slate-900 sm:text-base dark:text-white">
                  {unit.value}
                </span>
                <span className="mt-1 text-[9px] font-bold tracking-wide text-slate-500 dark:text-slate-400">
                  {unit.label}
                </span>
              </div>
              {idx < countdownUnits.length - 1 && (
                <span className="pb-3 font-mono text-sm font-black text-teal-600/70 dark:text-teal-400/70">
                  :
                </span>
              )}
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
};
