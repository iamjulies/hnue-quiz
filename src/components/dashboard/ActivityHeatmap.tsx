import React, { useMemo, useRef, useState } from 'react';
import { CalendarDays, Check, Clock, Flame, Shield, Sparkles, Trophy } from 'lucide-react';
import { isDarkTheme, useTheme } from '../../lib/theme';
import type { HeatmapCell, StreakHeatmapResult } from './streakAndBadges';

interface ActivityHeatmapProps {
  data: StreakHeatmapResult;
}

type RangeOption = '3m' | '6m' | '1y';

const RANGE_OPTIONS: Array<{ value: RangeOption; label: string; weeks: number }> = [
  { value: '3m', label: '3 tháng', weeks: 13 },
  { value: '6m', label: '6 tháng', weeks: 26 },
  { value: '1y', label: '1 năm', weeks: 52 },
];

type RgbTuple = [number, number, number];

function lerpRgb(a: RgbTuple, b: RgbTuple, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const r = Math.round(a[0] + (b[0] - a[0]) * clamped);
  const g = Math.round(a[1] + (b[1] - a[1]) * clamped);
  const bl = Math.round(a[2] + (b[2] - a[2]) * clamped);
  return `rgb(${r}, ${g}, ${bl})`;
}

interface ContinuousThemeScale {
  zeroBg: string;
  zeroBorder: string;
  minRgb: RgbTuple;
  maxRgb: RgbTuple;
  activeBorder: string;
}

const LIGHT_SCALE: ContinuousThemeScale = {
  zeroBg: '#ebedf0',
  zeroBorder: 'rgba(27, 31, 35, 0.06)',
  minRgb: [187, 247, 208],
  maxRgb: [21, 128, 61],
  activeBorder: 'rgba(21, 128, 61, 0.16)',
};

const DARK_SCALE: ContinuousThemeScale = {
  zeroBg: '#161b22',
  zeroBorder: '#30363d',
  minRgb: [14, 68, 41],
  maxRgb: [57, 211, 83],
  activeBorder: 'rgba(255, 255, 255, 0.08)',
};

const LOVE_SCALE: ContinuousThemeScale = {
  zeroBg: '#fff5f8',
  zeroBorder: '#fbcfe8',
  minRgb: [251, 207, 232],
  maxRgb: [190, 24, 93],
  activeBorder: 'rgba(190, 24, 93, 0.18)',
};

const ICE_FREEZE_LIGHT = { bg: '#38bdf8', border: '#0284c7' };
const ICE_FREEZE_DARK = { bg: '#0ea5e9', border: '#7dd3fc' };

export const ActivityHeatmap: React.FC<ActivityHeatmapProps> = ({ data }) => {
  const { theme } = useTheme();
  const isLove = theme === 'girl_in_love';
  const isDark = isDarkTheme(theme);

  const [range, setRange] = useState<RangeOption>('3m');
  const [hovered, setHovered] = useState<{
    cell: HeatmapCell;
    left: number;
    top: number;
  } | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const scale = isLove ? LOVE_SCALE : isDark ? DARK_SCALE : LIGHT_SCALE;
  const iceColors = isDark ? ICE_FREEZE_DARK : ICE_FREEZE_LIGHT;

  const visibleWeeks = useMemo(() => {
    const count = RANGE_OPTIONS.find((o) => o.value === range)?.weeks ?? 13;
    return data.weeks.slice(-count);
  }, [data.weeks, range]);

  const maxQuestions = useMemo(() => {
    let maxQ = 0;
    for (const week of visibleWeeks) {
      for (const cell of week) {
        const val = cell.questionCount > 0 ? cell.questionCount : cell.count;
        if (val > maxQ) maxQ = val;
      }
    }
    return Math.max(1, maxQ);
  }, [visibleWeeks]);

  const getCellColors = (cell: HeatmapCell) => {
    if (cell.isFrozen) return iceColors;
    const activeVal = cell.questionCount > 0 ? cell.questionCount : cell.count;
    if (activeVal <= 0) {
      return { bg: scale.zeroBg, border: scale.zeroBorder };
    }
    const ratio = Math.pow(Math.min(1, activeVal / maxQuestions), 0.65);
    return {
      bg: lerpRgb(scale.minRgb, scale.maxRgb, ratio),
      border: scale.activeBorder,
    };
  };

  const monthLabels = useMemo(() => {
    const raw = visibleWeeks.map((week, wIdx) => {
      const firstOfMonth = week.find((c) => c.dayOfMonth === 1);
      if (firstOfMonth) return `Th${firstOfMonth.monthIndex}`;
      if (wIdx === 0 && week[0]) return `Th${week[0].monthIndex}`;
      return '';
    });

    // Avoid overlapping labels (e.g. Th6Th7) when month-start falls within 2 columns of wIdx=0 or previous label
    let lastShownIdx = -10;
    return raw.map((label, idx) => {
      if (!label) return '';
      if (idx === 0) {
        const hasNearbyNext = raw.slice(1, 3).some(Boolean);
        if (hasNearbyNext) return '';
      }
      if (idx - lastShownIdx < 3) return '';
      lastShownIdx = idx;
      return label;
    });
  }, [visibleWeeks]);

  const rangeSummary = useMemo(() => {
    let activeDays = 0;
    let totalQuestions = 0;
    for (const week of visibleWeeks) {
      for (const cell of week) {
        if (cell.count > 0) activeDays += 1;
        totalQuestions += cell.questionCount;
      }
    }
    return { activeDays, totalQuestions };
  }, [visibleWeeks]);

  const handleCellEnter = (cell: HeatmapCell, target: HTMLElement) => {
    const container = cardRef.current;
    if (!container) return;
    const cRect = container.getBoundingClientRect();
    const tRect = target.getBoundingClientRect();
    const rawLeft = tRect.left - cRect.left + tRect.width / 2;
    const clampedLeft = Math.max(96, Math.min(cRect.width - 96, rawLeft));
    const top = tRect.top - cRect.top;
    setHovered({ cell, left: clampedLeft, top });
  };

  return (
    <div
      ref={cardRef}
      onMouseLeave={() => setHovered(null)}
      className="hnue-glass-surface hnue-spotlight-card relative rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/95 love:border-pink-200 love:bg-[#fffbfc]"
    >
      {/* Floating Custom Tooltip */}
      {hovered && (
        <div
          style={{
            left: hovered.left,
            top: Math.max(8, hovered.top - 10),
          }}
          className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-full rounded-xl border border-slate-700/80 bg-slate-900 px-3 py-1.5 text-center text-[11px] font-medium whitespace-nowrap text-white shadow-lg dark:border-slate-600 dark:bg-slate-950 love:border-pink-300 love:bg-[#3b1d36]"
        >
          <div className="font-bold">
            {hovered.cell.weekdayLabel}, {hovered.cell.fullDateLabel}
          </div>
          <div className="text-[10px] text-slate-300 love:text-pink-200">
            {hovered.cell.isFrozen
              ? '🛡️ Ngày được Khiên bảo vệ chuỗi'
              : hovered.cell.count > 0
                ? `${hovered.cell.count} đề • ${hovered.cell.questionCount} câu`
                : hovered.cell.isFuture
                  ? 'Ngày sắp tới'
                  : 'Chưa có hoạt động'}
          </div>
        </div>
      )}

      {/* Header + Range Switcher */}
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
            <CalendarDays className="h-4 w-4 text-emerald-600 dark:text-emerald-400 love:text-pink-500" />
            Lịch hoạt động ôn thi
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            <strong className="text-slate-800 dark:text-slate-200">{rangeSummary.activeDays}</strong>{' '}
            ngày hoạt động •{' '}
            <strong className="text-slate-800 dark:text-slate-200">
              {rangeSummary.totalQuestions.toLocaleString('vi-VN')}
            </strong>{' '}
            câu đã luyện
          </p>
        </div>

        <div className="inline-flex self-start rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-950 love:border-pink-200 love:bg-pink-50/50">
          {RANGE_OPTIONS.map((opt) => {
            const active = range === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setRange(opt.value);
                  setHovered(null);
                }}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white love:bg-pink-500 love:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Duolingo-style Streak Block */}
      <div className="mb-4 flex flex-col gap-3 rounded-2xl bg-slate-50/85 p-3.5 sm:flex-row sm:items-center sm:justify-between dark:bg-slate-950/60 love:bg-pink-50/45">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-xl bg-amber-100/75 px-3 py-1.5 text-xs font-bold text-amber-800 tabular-nums dark:bg-amber-950/50 dark:text-amber-300">
            {data.currentStreak > 0 ? (
              <img
                src={`${import.meta.env.BASE_URL}cute/streak-flame.webp`}
                alt="Chuỗi ngày học"
                loading="lazy"
                decoding="async"
                className="h-5 w-5 shrink-0 object-contain drop-shadow-[0_2px_4px_rgba(245,158,11,0.35)]"
              />
            ) : (
              <Flame className="h-4 w-4 fill-amber-500 text-amber-500" />
            )}
            <span>
              Chuỗi hiện tại: <strong>{data.currentStreak} ngày</strong>
            </span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-100/75 px-3 py-1.5 text-xs font-bold text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 love:bg-pink-100/70 love:text-pink-800">
            <Trophy className="h-3.5 w-3.5 text-indigo-500 love:text-pink-500" />
            <span>
              Kỷ lục: <strong>{data.bestStreak} ngày</strong>
            </span>
          </div>
          <div
            title="Kiếm Khiên khi lọt Top 5 Tuần trước (+1) hoặc đạt chuỗi 7 ngày học liên tiếp (+1). Tối đa 2 Khiên, tự động cứu chuỗi nếu nghỉ đúng 1 ngày."
            className="inline-flex cursor-help items-center gap-1.5 rounded-xl bg-sky-100/75 px-3 py-1.5 text-xs font-bold text-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
          >
            <Shield className="h-3.5 w-3.5 fill-sky-400/30 text-sky-500" />
            <span>
              🛡️ {data.availableShields}/{data.maxShields} Khiên bảo vệ
            </span>
          </div>

          {data.todayActive ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
              🔥 Đã giữ chuỗi hôm nay
            </span>
          ) : data.yesterdayFrozen && data.currentStreak > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300">
              🛡️ Khiên đã bảo vệ hôm qua — làm 1 đề hôm nay nhé!
            </span>
          ) : data.yesterdayActive && data.currentStreak > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
              <Clock className="h-3 w-3" /> Làm 1 đề hôm nay để giữ chuỗi {data.currentStreak} ngày!
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
              <Sparkles className="h-3 w-3 text-indigo-500 love:text-pink-500" /> Làm 1 đề hôm nay để bắt đầu chuỗi mới
            </span>
          )}
        </div>

        {/* 7 mini dots T2 -> CN */}
        <div className="flex items-center gap-1.5 self-start sm:self-auto">
          {data.currentWeekDays.map((day) => (
            <div key={day.dateKey} className="flex flex-col items-center gap-0.5">
              <div
                title={`${day.shortLabel}: ${
                  day.active
                    ? 'Đã hoàn thành'
                    : day.frozen
                      ? 'Được Khiên bảo vệ'
                      : day.isFuture
                        ? 'Sắp tới'
                        : 'Chưa làm'
                }`}
                className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold transition ${
                  day.active
                    ? 'bg-emerald-500 text-white shadow-xs love:bg-pink-500'
                    : day.frozen
                      ? 'bg-sky-400 text-white shadow-xs dark:bg-sky-500'
                      : day.isToday
                        ? 'animate-pulse border-2 border-dashed border-amber-500 bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                        : day.isFuture
                          ? 'border border-slate-200/80 bg-white/60 text-slate-300 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-600'
                          : 'border border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-500'
                }`}
              >
                {day.active ? (
                  <Check className="h-3 w-3 stroke-[3]" />
                ) : day.frozen ? (
                  <Shield className="h-3 w-3" />
                ) : (
                  day.shortLabel
                )}
              </div>
              <span className="text-[9px] font-semibold text-slate-400">{day.shortLabel}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Full-width Responsive Contributions Grid */}
      {(() => {
        const rowHeightCls =
          range === '3m'
            ? 'h-4 sm:h-5'
            : range === '6m'
              ? 'h-3.5 sm:h-4'
              : 'h-3 sm:h-3.5';
        const minGridWidth = range === '3m' ? 320 : range === '6m' ? 500 : 760;

        return (
          <div className="overflow-x-auto pb-1">
            <div
              style={{ minWidth: `${minGridWidth}px` }}
              className="flex w-full items-start gap-2 px-1.5 py-1.5"
            >
              {/* Left weekday labels */}
              <div
                className={`grid shrink-0 grid-rows-7 gap-[3px] pt-5 text-[10px] font-semibold text-slate-400`}
              >
                <span className={`flex items-center ${rowHeightCls}`}>T2</span>
                <span className={rowHeightCls} />
                <span className={`flex items-center ${rowHeightCls}`}>T4</span>
                <span className={rowHeightCls} />
                <span className={`flex items-center ${rowHeightCls}`}>T6</span>
                <span className={rowHeightCls} />
                <span className={`flex items-center ${rowHeightCls}`}>CN</span>
              </div>

              {/* Month headers + Proportional week columns */}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div
                  style={{
                    gridTemplateColumns: `repeat(${visibleWeeks.length}, minmax(0, 1fr))`,
                  }}
                  className="grid gap-[3px]"
                >
                  {visibleWeeks.map((_, wIdx) => (
                    <div
                      key={wIdx}
                      className="h-4 overflow-visible text-[10px] leading-none font-semibold text-slate-400"
                    >
                      {monthLabels[wIdx] ? (
                        <span className="whitespace-nowrap">{monthLabels[wIdx]}</span>
                      ) : null}
                    </div>
                  ))}
                </div>

                <div
                  style={{
                    gridTemplateColumns: `repeat(${visibleWeeks.length}, minmax(0, 1fr))`,
                  }}
                  className="grid gap-[3px]"
                >
                  {visibleWeeks.map((week, wIdx) => (
                    <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
                      {week.map((cell) => {
                        const colors = getCellColors(cell);
                        const isHovered = hovered?.cell.dateKey === cell.dateKey;
                        return (
                          <button
                            key={cell.dateKey}
                            type="button"
                            aria-label={`${cell.weekdayLabel}, ${cell.fullDateLabel}: ${
                              cell.isFrozen
                                ? 'Ngày được Khiên bảo vệ chuỗi'
                                : `${cell.count} đề, ${cell.questionCount} câu`
                            }`}
                            onMouseEnter={(e) => handleCellEnter(cell, e.currentTarget)}
                            onFocus={(e) => handleCellEnter(cell, e.currentTarget)}
                            onClick={(e) => handleCellEnter(cell, e.currentTarget)}
                            style={{
                              backgroundColor: colors.bg,
                              borderColor: colors.border,
                            }}
                            className={`w-full ${rowHeightCls} rounded-[3px] border transition-transform duration-150 focus:outline-none ${
                              cell.isFuture ? 'opacity-45' : ''
                            } ${
                              isHovered
                                ? 'relative z-10 scale-110 ring-2 ring-inset ring-indigo-500 dark:ring-emerald-400 love:ring-pink-500'
                                : ''
                            }`}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Continuous Gradient Legend */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <span>Chạm hoặc rê chuột vào từng ô để xem chi tiết</span>
        <div className="flex items-center gap-2.5">
          {data.freezeDateKeys.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <span
                style={{
                  backgroundColor: iceColors.bg,
                  borderColor: iceColors.border,
                }}
                className="inline-block h-3 w-3 rounded-[3px] border"
              />
              <span>Khiên</span>
            </span>
          )}
          <div className="flex items-center gap-1.5">
            <span>Ít</span>
            <span
              aria-hidden="true"
              style={{
                background: `linear-gradient(to right, ${scale.zeroBg} 0%, ${lerpRgb(scale.minRgb, scale.maxRgb, 0.2)} 25%, ${lerpRgb(scale.minRgb, scale.maxRgb, 0.6)} 62%, ${lerpRgb(scale.minRgb, scale.maxRgb, 1)} 100%)`,
                borderColor: scale.zeroBorder,
              }}
              className="inline-block h-3 w-24 rounded-full border sm:w-28"
            />
            <span>Nhiều</span>
          </div>
        </div>
      </div>
    </div>
  );
};
