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
    <section className="hnue-glass-surface hnue-spotlight-card relative overflow-hidden rounded-3xl border border-violet-200/80 bg-gradient-to-br from-violet-50/95 via-white/95 to-amber-50/80 p-4 shadow-sm sm:p-6 dark:border-violet-400/25 dark:from-[#1b0b4f]/90 dark:via-[#170944]/95 dark:to-[#2e1065]/75 love:border-pink-200/90 love:from-pink-50/95 love:via-white/95 love:to-sky-50/90">
      <div className="relative z-10 space-y-4">
        {/* Top Tier: Countdown Clock + Expanded Description Column */}
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:gap-5">
          <div className="inline-flex shrink-0 items-center gap-3 rounded-2xl border border-violet-200/85 bg-white/90 px-4 py-3 shadow-xs dark:border-violet-400/30 dark:bg-[#0f062e]/85 love:border-pink-200 love:bg-white/90">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#5b21b6] to-[#43149e] text-[#fcd38d] shadow-sm love:from-pink-500 love:to-rose-500 love:text-white">
              <Calendar className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[10px] font-extrabold tracking-wider text-violet-700 uppercase dark:text-[#fcd38d] love:text-pink-600">
                {isCustomDate ? 'Ngày thi mục tiêu' : `Dự kiến THPTQG ${examYear}`}
              </div>
              {isPassedOrToday ? (
                <div className="text-lg font-black text-slate-900 sm:text-xl dark:text-white">
                  Hôm nay ra trận!
                </div>
              ) : (
                <div className="flex items-baseline gap-1.5 text-slate-900 dark:text-white">
                  <span className="text-2xl font-black tracking-tight text-violet-800 tabular-nums sm:text-3xl dark:text-[#fcd38d] love:text-pink-600">
                    Còn {daysLeft} ngày
                  </span>
                  <span className="text-sm font-extrabold text-slate-500 tabular-nums dark:text-violet-200/80">
                    • {String(hoursLeft).padStart(2, '0')} giờ
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-100/85 px-2.5 py-0.5 text-[11px] font-bold text-violet-800 dark:border-amber-300/35 dark:bg-amber-400/15 dark:text-[#fcd38d] love:border-pink-200 love:bg-pink-100/80 love:text-pink-700">
                <Sparkles className="h-3 w-3 text-amber-500 dark:text-[#fcd38d]" /> Không gian Ôn thi THPT Quốc gia 2025+
              </span>
              <span className="text-xs font-semibold text-slate-600 dark:text-violet-200/80">
                Mốc: <strong className="text-slate-900 dark:text-white">{displayDate}</strong>
              </span>
              <button
                type="button"
                onClick={() => setEditingDate((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold text-violet-700 transition hover:bg-violet-100 dark:text-[#fcd38d] dark:hover:bg-violet-900/50 love:text-pink-600"
              >
                <Pencil className="h-3 w-3" /> {editingDate ? 'Xong' : 'Đổi ngày thi'}
              </button>
            </div>

            <p className="text-xs leading-relaxed text-slate-600 sm:text-[13px] dark:text-violet-100/85">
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
                  className="rounded-xl border border-violet-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-900 outline-none focus:border-violet-600 dark:border-violet-400/35 dark:bg-[#0f062e] dark:text-white"
                />
                {isCustomDate && (
                  <button
                    type="button"
                    onClick={() => {
                      setTargetDate(null);
                      setEditingDate(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100 dark:border-violet-400/30 dark:bg-[#1c0e4f] dark:text-violet-100"
                  >
                    <RotateCcw className="h-3 w-3" /> Mặc định ({defaultDateStr.split('-').reverse().join('/')})
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Tier: 3 Quick Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 border-t border-violet-200/70 pt-3 dark:border-violet-400/20 love:border-pink-200/70">
          <Link
            to="/courses?scope=thpt"
            className="hnue-cta-gloss hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-[#5b21b6] px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#4c1d95] dark:bg-[#6d28d9] dark:hover:bg-[#7c3aed] love:bg-pink-500 love:hover:bg-pink-600"
          >
            <BookOpen className="h-3.5 w-3.5 text-[#fcd38d] love:text-white" />
            📚 Kho đề &amp; Môn THPTQG
          </Link>
          <Link
            to="/gpa?mode=thpt"
            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-violet-200 bg-white/95 px-3.5 py-2 text-xs font-bold text-slate-800 shadow-xs hover:bg-violet-50/70 dark:border-violet-400/30 dark:bg-[#1c0e4f]/90 dark:text-violet-100 dark:hover:bg-[#2a1670]"
          >
            <Calculator className="h-3.5 w-3.5 text-violet-700 dark:text-[#fcd38d]" />
            🧮 Tính điểm Tốt nghiệp &amp; Tổ hợp
          </Link>
          <Link
            to="/arena"
            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-amber-300/85 bg-amber-50/95 px-3.5 py-2 text-xs font-bold text-amber-900 shadow-xs hover:bg-amber-100 dark:border-amber-300/40 dark:bg-amber-400/15 dark:text-[#fcd38d] dark:hover:bg-amber-400/25"
          >
            <Swords className="h-3.5 w-3.5 text-amber-600 dark:text-[#fcd38d]" />
            ⚔️ Đấu Trường THPT Live
          </Link>
        </div>
      </div>
    </section>
  );
};
