import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  Calculator,
  Calendar,
  Pencil,
  RotateCcw,
  Sparkles,
  Swords,
} from 'lucide-react';
import { useThptExamCountdown } from '../../lib/studyTrack';

export const ThptCountdownBanner: React.FC = () => {
  const {
    targetDateStr,
    defaultDateStr,
    isCustomDate,
    examYear,
    displayDate,
    daysLeft,
    hoursLeft,
    isPassedOrToday,
    setTargetDate,
  } = useThptExamCountdown();
  const [editingDate, setEditingDate] = useState(false);

  return (
    <section className="hnue-glass-surface hnue-spotlight-card relative overflow-hidden rounded-3xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/90 via-white/95 to-sky-50/90 p-4 shadow-sm sm:p-6 dark:border-emerald-800/40 dark:from-emerald-950/55 dark:via-slate-900/95 dark:to-sky-950/50 love:border-pink-200/90 love:from-pink-50/95 love:via-white/95 love:to-sky-50/90">
      <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        {/* Left: Countdown Clock */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
          <div className="inline-flex shrink-0 items-center gap-3 rounded-2xl border border-emerald-300/70 bg-white/85 px-4 py-3 shadow-xs dark:border-emerald-700/60 dark:bg-slate-950/75 love:border-pink-200 love:bg-white/90">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm love:from-pink-500 love:to-rose-500">
              <Calendar className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[10px] font-extrabold tracking-wider text-emerald-700 uppercase dark:text-emerald-300 love:text-pink-600">
                {isCustomDate ? 'Ngày thi mục tiêu' : `Dự kiến THPTQG ${examYear}`}
              </div>
              {isPassedOrToday ? (
                <div className="text-lg font-black text-slate-900 sm:text-xl dark:text-white">
                  Hôm nay ra trận!
                </div>
              ) : (
                <div className="flex items-baseline gap-1.5 text-slate-900 dark:text-white">
                  <span className="text-2xl font-black tracking-tight text-emerald-700 tabular-nums sm:text-3xl dark:text-emerald-300 love:text-pink-600">
                    Còn {daysLeft} ngày
                  </span>
                  <span className="text-sm font-extrabold text-slate-500 tabular-nums dark:text-slate-300">
                    • {String(hoursLeft).padStart(2, '0')} giờ
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-100/80 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/70 dark:text-emerald-300 love:border-pink-200 love:bg-pink-100/80 love:text-pink-700">
                <Sparkles className="h-3 w-3" /> Không gian Ôn thi THPT Quốc gia 2025+
              </span>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Mốc: <strong className="text-slate-800 dark:text-slate-200">{displayDate}</strong>
              </span>
              <button
                type="button"
                onClick={() => setEditingDate((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
              >
                <Pencil className="h-3 w-3" /> {editingDate ? 'Xong' : 'Đổi ngày thi'}
              </button>
            </div>

            <p className="text-xs text-slate-600 sm:text-[13px] dark:text-slate-300">
              Luyện đề chuẩn cấu trúc Bộ GD&amp;ĐT (Phần I • II • III), tính điểm Tốt nghiệp &amp; Tổ hợp ĐH và thi đấu trực tiếp.
            </p>

            {editingDate && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="date"
                  value={targetDateStr}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val) setTargetDate(val);
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                {isCustomDate && (
                  <button
                    type="button"
                    onClick={() => {
                      setTargetDate(null);
                      setEditingDate(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    <RotateCcw className="h-3 w-3" /> Mặc định ({defaultDateStr.split('-').reverse().join('/')})
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: 3 Quick Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          <Link
            to="/courses?scope=thpt"
            className="hnue-cta-gloss hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 love:bg-pink-500 love:hover:bg-pink-600"
          >
            <BookOpen className="h-3.5 w-3.5" />
            📚 Kho đề &amp; Môn THPTQG
          </Link>
          <Link
            to="/gpa?mode=thpt"
            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white/90 px-3.5 py-2 text-xs font-bold text-slate-800 shadow-xs hover:bg-white dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Calculator className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            🧮 Tính điểm Tốt nghiệp &amp; Tổ hợp
          </Link>
          <Link
            to="/arena"
            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-amber-300/80 bg-amber-50/90 px-3.5 py-2 text-xs font-bold text-amber-900 shadow-xs hover:bg-amber-100 dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-200 dark:hover:bg-amber-900/60"
          >
            <Swords className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            ⚔️ Đấu Trường THPT Live
          </Link>
        </div>
      </div>
    </section>
  );
};
