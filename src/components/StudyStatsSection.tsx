import React, { useState } from 'react';
import { Award, BarChart3, BookOpen, History, Target, TrendingUp } from 'lucide-react';

export interface StudyOverviewData {
  totalAttempts: number;
  examCount: number;
  studyCount: number;
  mistakesCount: number;
  avgScore: string;
  bestScore: string;
  totalCorrect: number;
  totalQuestions: number;
  accuracyPct: number;
  totalDurationSec: number;
}

export interface StudyTrendPoint {
  id: string;
  score: number;
  completedAt: string;
  title: string;
}

export interface CourseStatItem {
  key: string;
  code: string;
  name: string;
  count: number;
  avg: number;
  best: number;
  accuracy: number;
}

export function formatTotalStudyTime(totalSec: number): string {
  if (totalSec <= 0) return '0 phút';
  const mins = Math.round(totalSec / 60);
  if (mins < 60) return `${Math.max(1, mins)} phút`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours} giờ ${remMins} phút` : `${hours} giờ`;
}

interface StudyOverviewCardsProps {
  stats: StudyOverviewData;
  extraCard?: React.ReactNode;
  className?: string;
  onAttemptsClick?: () => void;
}

export const StudyOverviewCards: React.FC<StudyOverviewCardsProps> = ({
  stats,
  extraCard,
  className = '',
  onAttemptsClick,
}) => {
  const gridCols = extraCard ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3';

  return (
    <div className={`grid gap-4 ${gridCols} ${className}`.trim()}>
      <div
        role={onAttemptsClick ? 'button' : undefined}
        tabIndex={onAttemptsClick ? 0 : undefined}
        onClick={onAttemptsClick}
        onKeyDown={(e) => {
          if (onAttemptsClick && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onAttemptsClick();
          }
        }}
        className={`min-w-0 rounded-2xl bg-indigo-50/70 p-4 dark:bg-indigo-950/30 ${
          onAttemptsClick
            ? 'cursor-pointer transition hover:ring-2 hover:ring-indigo-400/60 dark:hover:ring-indigo-500/50'
            : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
          <span className="inline-flex items-center gap-2">
            <History className="h-4 w-4 shrink-0" /> Tổng lượt làm bài
          </span>
          {onAttemptsClick && (
            <span className="text-[10px] font-bold opacity-80">Xem lịch sử →</span>
          )}
        </div>
        <div className="mt-1.5 text-2xl font-black text-slate-900 dark:text-white">
          {stats.totalAttempts}
        </div>
        <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
          Thi thử: {stats.examCount} • Ôn tập: {stats.studyCount} •{' '}
          {formatTotalStudyTime(stats.totalDurationSec)}
        </div>
      </div>

      <div className="min-w-0 rounded-2xl bg-emerald-50/70 p-4 dark:bg-emerald-950/30">
        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
          <Award className="h-4 w-4 shrink-0" /> Điểm trung bình
        </div>
        <div className="mt-1.5 text-2xl font-black text-slate-900 dark:text-white">
          {stats.avgScore}{' '}
          <span className="text-xs font-normal text-slate-500">/ 10</span>
        </div>
        <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
          Điểm cao nhất từng đạt:{' '}
          <strong className="text-emerald-700 dark:text-emerald-300">{stats.bestScore}</strong>
        </div>
      </div>

      <div className="min-w-0 rounded-2xl bg-sky-50/70 p-4 dark:bg-sky-950/30">
        <div className="flex items-center gap-2 text-xs font-semibold text-sky-600 dark:text-sky-400">
          <Target className="h-4 w-4 shrink-0" /> Tỷ lệ trả lời đúng
        </div>
        <div className="mt-1.5 text-2xl font-black text-slate-900 dark:text-white">
          {stats.accuracyPct}%
          <span className="ml-1.5 text-xs font-normal text-slate-500">
            ({stats.totalCorrect}/{stats.totalQuestions} câu)
          </span>
        </div>
        <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
          {stats.totalCorrect}/{stats.totalQuestions} câu trả lời đúng
        </div>
      </div>

      {extraCard}
    </div>
  );
};

interface StudyTrendAndCoursesProps {
  recent10: StudyTrendPoint[];
  courseStats: CourseStatItem[];
  emptyChartText?: string;
  emptyChartAction?: React.ReactNode;
  emptyCoursesText?: string;
  gradientId?: string;
}

export const StudyTrendAndCourses: React.FC<StudyTrendAndCoursesProps> = ({
  recent10,
  courseStats,
  emptyChartText = 'Chưa có dữ liệu điểm để vẽ biểu đồ.',
  emptyChartAction,
  emptyCoursesText = 'Chưa có học phần nào được thống kê.',
  gradientId = 'scoreAreaGrad',
}) => {
  const [hoveredPoint, setHoveredPoint] = useState<number | null>(null);

  const chartW = 640;
  const chartH = 210;
  const padL = 34;
  const padR = 20;
  const padT = 20;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const chartPoints = recent10.map((a, idx) => {
    const n = recent10.length;
    const x = n === 1 ? padL + plotW / 2 : padL + (idx / (n - 1)) * plotW;
    const score = Math.min(10, Math.max(0, Number(a.score)));
    const y = padT + (1 - score / 10) * plotH;
    return { x, y, score, item: a, idx };
  });

  const linePath =
    chartPoints.length > 0
      ? chartPoints
          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(' ')
      : '';
  const areaPath =
    chartPoints.length > 1
      ? `${linePath} L ${chartPoints[chartPoints.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${chartPoints[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Score Trend SVG Chart */}
      <div className="min-w-0 rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex min-h-[44px] items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
              <TrendingUp className="h-4 w-4 shrink-0 text-indigo-500" />
              Xu hướng điểm 10 lượt gần nhất
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Di chuột vào từng điểm để xem tên bộ đề và thời gian làm bài
            </p>
          </div>
          {hoveredPoint !== null && chartPoints[hoveredPoint] && (
            <div className="shrink-0 rounded-xl bg-indigo-50 px-3 py-1.5 text-right text-xs dark:bg-indigo-950/60">
              <div className="font-bold text-indigo-700 dark:text-indigo-300">
                {chartPoints[hoveredPoint].score.toFixed(2)} / 10
              </div>
              <div className="max-w-[140px] truncate text-[11px] text-slate-500 sm:max-w-[180px] dark:text-slate-400">
                {chartPoints[hoveredPoint].item.title || 'Bộ đề'}
              </div>
            </div>
          )}
        </div>

        {chartPoints.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 px-4 text-center text-sm text-slate-400 dark:border-slate-800">
            <BarChart3 className="mb-2 h-8 w-8" />
            {emptyChartText}
            {emptyChartAction}
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="h-56 w-full min-w-[420px]"
              role="img"
              aria-label="Biểu đồ xu hướng điểm gần nhất"
            >
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#4f46e5" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {[0, 2.5, 5, 7.5, 10].map((tick) => {
                const y = padT + (1 - tick / 10) * plotH;
                return (
                  <g key={tick}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={chartW - padR}
                      y2={y}
                      stroke="currentColor"
                      className="text-slate-200 dark:text-slate-800"
                      strokeDasharray="4 4"
                    />
                    <text
                      x={padL - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-slate-400 text-[10px] font-medium"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}
              {linePath && (
                <path
                  d={linePath}
                  fill="none"
                  stroke="#4f46e5"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {chartPoints.map((pt) => {
                const isHovered = hoveredPoint === pt.idx;
                const d = new Date(pt.item.completedAt);
                const shortDate = `${d.getDate()}/${d.getMonth() + 1}`;
                return (
                  <g
                    key={pt.item.id}
                    onMouseEnter={() => setHoveredPoint(pt.idx)}
                    onMouseLeave={() => setHoveredPoint(null)}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isHovered ? 6.5 : 4.5}
                      className="fill-white stroke-indigo-600 dark:fill-slate-900 dark:stroke-indigo-400"
                      strokeWidth="2.5"
                    />
                    <text
                      x={pt.x}
                      y={pt.y - 10}
                      textAnchor="middle"
                      className="fill-slate-700 text-[10px] font-bold dark:fill-slate-200"
                    >
                      {pt.score.toFixed(1)}
                    </text>
                    <text
                      x={pt.x}
                      y={chartH - 10}
                      textAnchor="middle"
                      className="fill-slate-400 text-[10px]"
                    >
                      {shortDate}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </div>

      {/* Per-Course Breakdown */}
      <div className="min-w-0 rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-1 flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
          <BookOpen className="h-4 w-4 shrink-0 text-emerald-500" />
          Thống kê theo học phần
        </h2>
        <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
          Tổng hợp điểm trung bình và mức độ thành thạo từng môn
        </p>

        {courseStats.length === 0 ? (
          <div className="flex h-48 items-center justify-center rounded-2xl border border-dashed border-slate-200 px-4 text-center text-xs text-slate-400 dark:border-slate-800">
            {emptyCoursesText}
          </div>
        ) : (
          <div className="space-y-3.5">
            {courseStats.map((c) => {
              const pct = Math.min(100, Math.round((c.avg / 10) * 100));
              return (
                <div
                  key={c.key}
                  className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <span className="shrink-0 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                        {c.code}
                      </span>
                      <span className="min-w-0 truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                        {c.name}
                      </span>
                    </div>
                    <span className="shrink-0 text-xs font-black text-indigo-600 dark:text-indigo-400">
                      {c.avg.toFixed(2)}/10
                    </span>
                  </div>

                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{c.count} lượt làm</span>
                    <span>
                      Đúng {c.accuracy}% • Cao nhất {c.best.toFixed(2)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
