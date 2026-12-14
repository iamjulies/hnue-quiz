import React from 'react';
import { CalendarDays, Flame, Trophy } from 'lucide-react';
import { useTheme } from '../../lib/theme';
import type { StreakHeatmapResult } from './streakAndBadges';

interface ActivityHeatmapProps {
  data: StreakHeatmapResult;
}

export const ActivityHeatmap: React.FC<ActivityHeatmapProps> = ({ data }) => {
  const { theme } = useTheme();
  const isLove = theme === 'girl_in_love';

  const getCellClass = (level: 0 | 1 | 2 | 3) => {
    if (isLove) {
      switch (level) {
        case 3:
          return 'bg-pink-500 border-pink-600/40';
        case 2:
          return 'bg-pink-400 border-pink-500/30';
        case 1:
          return 'bg-sky-300 border-sky-400/30';
        default:
          return 'bg-pink-100/70 border-pink-200/70';
      }
    }
    switch (level) {
      case 3:
        return 'bg-emerald-600 dark:bg-emerald-500 border-emerald-700/20';
      case 2:
        return 'bg-emerald-400 dark:bg-emerald-600 border-emerald-500/20';
      case 1:
        return 'bg-emerald-200 dark:bg-emerald-800/80 border-emerald-300/30';
      default:
        return 'bg-slate-100 dark:bg-slate-800/80 border-slate-200/70 dark:border-slate-700/50';
    }
  };

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
            <CalendarDays className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            Lịch hoạt động 12 tuần gần nhất
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Tổng cộng <strong className="text-slate-800 dark:text-slate-200">{data.totalActiveDays}</strong> ngày ôn thi tích cực
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300">
            <Flame className="h-3.5 w-3.5 text-amber-500" />
            Chuỗi hiện tại: <strong>{data.currentStreak} ngày</strong>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-800 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-300">
            <Trophy className="h-3.5 w-3.5 text-indigo-500" />
            Kỷ lục: <strong>{data.bestStreak} ngày</strong>
          </span>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="inline-flex min-w-full items-start justify-between gap-2 sm:gap-2.5">
          <div className="grid grid-rows-7 gap-1.5 pt-0.5 text-[10px] font-semibold text-slate-400">
            <span className="flex h-3.5 items-center sm:h-4">T2</span>
            <span className="flex h-3.5 items-center sm:h-4" />
            <span className="flex h-3.5 items-center sm:h-4">T4</span>
            <span className="flex h-3.5 items-center sm:h-4" />
            <span className="flex h-3.5 items-center sm:h-4">T6</span>
            <span className="flex h-3.5 items-center sm:h-4" />
            <span className="flex h-3.5 items-center sm:h-4">CN</span>
          </div>

          <div className="grid flex-1 grid-cols-12 gap-1.5">
            {data.weeks.map((week, wIdx) => (
              <div key={wIdx} className="grid grid-rows-7 gap-1.5">
                {week.map((cell) => (
                  <div
                    key={cell.dateKey}
                    title={`${cell.label}: ${cell.count} lượt làm bài`}
                    className={`h-3.5 w-full min-w-[14px] rounded-[4px] border transition sm:h-4 ${getCellClass(
                      cell.level,
                    )}`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-end gap-1.5 text-[11px] text-slate-400">
        <span>Ít</span>
        {([0, 1, 2, 3] as const).map((lvl) => (
          <span
            key={lvl}
            className={`inline-block h-3 w-3 rounded-[3px] border ${getCellClass(lvl)}`}
          />
        ))}
        <span>Nhiều</span>
      </div>
    </div>
  );
};
