import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Flame,
  Loader2,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { useTheme } from '../../lib/theme';
import type { Attempt, Quiz } from '../../types/database';
import { formatTotalStudyTime } from '../StudyStatsSection';
import { computeWrappedStats, getWrappedAvailability } from './streakAndBadges';
import { generateWrappedPosterPng } from './wrappedPoster';

interface QuizWrappedModalProps {
  open: boolean;
  onClose: () => void;
  displayName: string;
  affiliation: string;
  rankLabel: string;
  avatarUrl?: string | null;
  attempts: Attempt[];
  myQuizzes: Quiz[];
}

const TOTAL_SLIDES = 5;

export const QuizWrappedModal: React.FC<QuizWrappedModalProps> = ({
  open,
  onClose,
  displayName,
  affiliation,
  rankLabel,
  avatarUrl,
  attempts,
  myQuizzes,
}) => {
  const { theme } = useTheme();
  const isLoveTheme = theme === 'girl_in_love';

  const availability = useMemo(() => getWrappedAvailability(), []);
  const [period, setPeriod] = useState<'month' | 'year'>(() => availability.defaultPeriod);
  const [slideIdx, setSlideIdx] = useState(0);
  const [exporting, setExporting] = useState(false);
  const touchStartXRef = useRef<number | null>(null);

  const activeWindow = period === 'year' ? availability.year : availability.month;
  const stats = useMemo(
    () => computeWrappedStats({ attempts, myQuizzes, period }),
    [attempts, myQuizzes, period],
  );

  useEffect(() => {
    if (!open) return;
    setPeriod(availability.defaultPeriod);
    setSlideIdx(0);
  }, [open, availability.defaultPeriod]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') {
        setSlideIdx((prev) => Math.min(TOTAL_SLIDES - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        setSlideIdx((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handlePrev = () => setSlideIdx((prev) => Math.max(0, prev - 1));
  const handleNext = () => setSlideIdx((prev) => Math.min(TOTAL_SLIDES - 1, prev + 1));

  const handleDownloadPoster = async () => {
    setExporting(true);
    try {
      const blob = await generateWrappedPosterPng({
        displayName,
        affiliation,
        rankLabel,
        avatarUrl,
        stats,
        isLoveTheme,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hnue-quiz-wrapped-${period}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  const containerStyle = isLoveTheme
    ? 'bg-gradient-to-br from-sky-100 via-pink-100 to-rose-50 text-[#3B1D36] border-2 border-pink-300 shadow-[6px_6px_0px_rgba(244,114,182,0.35)]'
    : 'bg-gradient-to-br from-[#090D1F] via-[#17153B] to-[#1E143B] text-white border border-white/15 shadow-2xl';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm sm:p-5">
      <div
        className={`relative flex h-[min(700px,92vh)] w-full max-w-md flex-col overflow-hidden rounded-3xl ${containerStyle}`}
        onTouchStart={(e) => {
          touchStartXRef.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (touchStartXRef.current === null) return;
          const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
          const delta = endX - touchStartXRef.current;
          touchStartXRef.current = null;
          if (delta < -45) handleNext();
          else if (delta > 45) handlePrev();
        }}
      >
        {isLoveTheme && (
          <div className="pointer-events-none absolute -top-2 left-1/2 h-5 w-24 -translate-x-1/2 -rotate-2 rounded-xs bg-sky-200/75 shadow-xs" />
        )}

        {/* Top Progress Bars */}
        <div className="relative z-10 space-y-3 px-4 pt-4">
          <div className="grid grid-cols-5 gap-1.5">
            {Array.from({ length: TOTAL_SLIDES }).map((_, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Slide ${idx + 1}`}
                onClick={() => setSlideIdx(idx)}
                className={`h-1.5 overflow-hidden rounded-full transition ${
                  isLoveTheme ? 'bg-pink-200' : 'bg-white/20'
                }`}
              >
                <div
                  className={`h-full rounded-full transition-all ${
                    idx <= slideIdx
                      ? isLoveTheme
                        ? 'bg-pink-500'
                        : 'bg-emerald-400'
                      : 'w-0'
                  }`}
                  style={{ width: idx <= slideIdx ? '100%' : '0%' }}
                />
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div
              className={`inline-flex rounded-xl p-0.5 text-[11px] font-bold ${
                isLoveTheme ? 'bg-white/80 text-pink-700' : 'bg-white/10 text-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setPeriod('month');
                  setSlideIdx(0);
                }}
                className={`rounded-lg px-2.5 py-1 transition ${
                  period === 'month'
                    ? isLoveTheme
                      ? 'bg-pink-500 text-white'
                      : 'bg-emerald-500 text-slate-950'
                    : ''
                }`}
              >
                {isLoveTheme ? 'tháng' : 'Tháng'}{' '}
                {availability.month.isOpen
                  ? `(${availability.month.daysRemaining}d)`
                  : `(🔒 ${availability.month.daysUntilOpen}d)`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPeriod('year');
                  setSlideIdx(0);
                }}
                className={`rounded-lg px-2.5 py-1 transition ${
                  period === 'year'
                    ? isLoveTheme
                      ? 'bg-pink-500 text-white'
                      : 'bg-emerald-500 text-slate-950'
                    : ''
                }`}
              >
                {isLoveTheme ? 'năm' : 'Năm'}{' '}
                {availability.year.isOpen
                  ? `(${availability.year.daysRemaining}d)`
                  : `(🔒 ${availability.year.daysUntilOpen}d)`}
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className={`rounded-full p-1.5 transition ${
                isLoveTheme ? 'hover:bg-pink-200/70' : 'hover:bg-white/15'
              }`}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Slide Body */}
        <div className="relative z-10 flex flex-1 flex-col justify-center px-6 py-4">
          {!activeWindow.isOpen ? (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-white/15 text-3xl">
                ⏳
              </div>
              <h3 className="text-xl font-extrabold">
                {isLoveTheme
                  ? `wrapped ${period === 'year' ? 'năm' : 'tháng'} sắp mở`
                  : `Wrapped ${period === 'year' ? availability.year.periodLabel : 'Tháng tới'} sắp mở`}
              </h3>
              <p
                className={`text-xs leading-relaxed ${
                  isLoveTheme ? 'text-[#6D4C64]' : 'text-slate-300'
                }`}
              >
                {period === 'month' ? (
                  <>
                    Wrapped Tháng tổng kết tháng vừa qua sẽ mở trong <strong>7 ngày đầu tháng</strong>{' '}
                    (từ ngày 01 đến hết ngày 07). Đợt tiếp theo mở vào{' '}
                    <strong>{availability.month.nextOpenLabel}</strong> (còn{' '}
                    <strong>{availability.month.daysUntilOpen} ngày</strong>).
                  </>
                ) : (
                  <>
                    Wrapped Năm tổng kết từ 01/12 năm trước đến 30/11 năm nay và mở trọn{' '}
                    <strong>tháng 12</strong> (01/12 – 31/12). Đợt tiếp theo mở vào{' '}
                    <strong>{availability.year.nextOpenLabel}</strong> (còn{' '}
                    <strong>{availability.year.daysUntilOpen} ngày</strong>).
                  </>
                )}
              </p>
              {period === 'month' && availability.year.isOpen && (
                <button
                  type="button"
                  onClick={() => setPeriod('year')}
                  className={`rounded-xl px-4 py-2 text-xs font-bold ${
                    isLoveTheme
                      ? 'bg-pink-500 text-white'
                      : 'bg-emerald-500 text-slate-950'
                  }`}
                >
                  Xem Wrapped {availability.year.periodLabel} đang mở →
                </button>
              )}
              {period === 'year' && availability.month.isOpen && (
                <button
                  type="button"
                  onClick={() => setPeriod('month')}
                  className={`rounded-xl px-4 py-2 text-xs font-bold ${
                    isLoveTheme
                      ? 'bg-pink-500 text-white'
                      : 'bg-emerald-500 text-slate-950'
                  }`}
                >
                  Xem Wrapped {availability.month.periodLabel} đang mở →
                </button>
              )}
            </div>
          ) : stats.attemptCount === 0 ? (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-white/15 text-3xl">
                ✨
              </div>
              <h3 className="text-xl font-extrabold">
                {isLoveTheme
                  ? `chưa có lượt ôn nào trong ${stats.periodLabel.toLowerCase()}`
                  : `Chưa có dữ liệu trong ${stats.periodLabel}`}
              </h3>
              <p
                className={`text-xs leading-relaxed ${
                  isLoveTheme ? 'text-[#6D4C64]' : 'text-slate-300'
                }`}
              >
                Hãy hoàn thành ít nhất 1 bộ đề trong {stats.periodLabel.toLowerCase()} hoặc chuyển sang tab{' '}
                <strong>{period === 'month' ? 'Năm nay' : 'Tháng này'}</strong> để xem tổng kết của bạn!
              </p>
              {period === 'month' && (
                <button
                  type="button"
                  onClick={() => setPeriod('year')}
                  className={`rounded-xl px-4 py-2 text-xs font-bold ${
                    isLoveTheme
                      ? 'bg-pink-500 text-white'
                      : 'bg-emerald-500 text-slate-950'
                  }`}
                >
                  Xem tổng kết Năm nay
                </button>
              )}
            </div>
          ) : slideIdx === 0 ? (
            <div className="space-y-5 text-center">
              <span
                className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${
                  isLoveTheme ? 'bg-white/80 text-pink-600' : 'bg-white/10 text-emerald-300'
                }`}
              >
                {stats.periodLabel} • {isLoveTheme ? 'nhìn lại hành trình' : 'Tổng quan chặng đường'}
              </span>
              <div>
                <div
                  className={`text-6xl font-black tracking-tight ${
                    isLoveTheme
                      ? 'bg-gradient-to-r from-pink-600 to-sky-600 bg-clip-text text-transparent'
                      : 'bg-gradient-to-r from-emerald-300 via-sky-300 to-violet-300 bg-clip-text text-transparent'
                  }`}
                >
                  {stats.totalQuestionsConquered}
                </div>
                <p className="mt-1 text-sm font-bold">
                  {isLoveTheme ? 'câu hỏi bạn đã chinh phục' : 'câu hỏi đã chinh phục'}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-2">
                <div
                  className={`rounded-2xl p-3.5 ${
                    isLoveTheme ? 'bg-white/80' : 'bg-white/10'
                  }`}
                >
                  <div className="text-2xl font-black">{stats.attemptCount}</div>
                  <div className="text-xs opacity-75">Lượt làm đề</div>
                </div>
                <div
                  className={`rounded-2xl p-3.5 ${
                    isLoveTheme ? 'bg-white/80' : 'bg-white/10'
                  }`}
                >
                  <div className="text-lg font-black">
                    {formatTotalStudyTime(stats.totalDurationSec)}
                  </div>
                  <div className="text-xs opacity-75">Tổng thời gian ôn</div>
                </div>
              </div>
            </div>
          ) : slideIdx === 1 ? (
            <div className="space-y-4">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase opacity-80">
                <BookOpen className="h-4 w-4" />
                {isLoveTheme ? 'học phần chân ái' : 'Học phần chân ái'}
              </div>
              {stats.favoriteCourse ? (
                <div
                  className={`space-y-4 rounded-3xl p-5 ${
                    isLoveTheme ? 'bg-white/85' : 'bg-white/10'
                  }`}
                >
                  <span
                    className={`inline-block rounded-lg px-2.5 py-1 text-xs font-extrabold ${
                      isLoveTheme
                        ? 'bg-pink-100 text-pink-700'
                        : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                  >
                    {stats.favoriteCourse.code}
                  </span>
                  <h3 className="text-xl font-extrabold leading-snug">
                    {stats.favoriteCourse.name}
                  </h3>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs font-bold">
                      <span>Chiếm {stats.favoriteCourse.sharePct}% tổng lượt ôn</span>
                      <span>TB {stats.favoriteCourse.avgScore.toFixed(2)}đ</span>
                    </div>
                    <div
                      className={`h-2.5 w-full overflow-hidden rounded-full ${
                        isLoveTheme ? 'bg-pink-100' : 'bg-white/15'
                      }`}
                    >
                      <div
                        className={`h-full rounded-full ${
                          isLoveTheme ? 'bg-pink-500' : 'bg-emerald-400'
                        }`}
                        style={{ width: `${stats.favoriteCourse.sharePct}%` }}
                      />
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          ) : slideIdx === 2 ? (
            <div className="space-y-4 text-center">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase opacity-80">
                <Sparkles className="h-4 w-4" />
                {isLoveTheme ? 'hệ ôn thi của bạn' : 'Danh hiệu Hệ ôn thi'}
              </div>
              <div
                className={`rounded-3xl p-6 ${
                  isLoveTheme ? 'bg-white/85' : 'bg-white/10'
                }`}
              >
                <div className="text-3xl font-black">
                  {isLoveTheme ? stats.personaTitle.toLowerCase() : stats.personaTitle}
                </div>
                <p className="mt-2 text-xs leading-relaxed opacity-80">
                  {stats.personaSubtitle}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className={`rounded-2xl p-3.5 ${isLoveTheme ? 'bg-white/80' : 'bg-white/10'}`}>
                  <Clock className="mx-auto mb-1 h-4 w-4 opacity-80" />
                  <div className="text-sm font-extrabold">{stats.peakHourLabel}</div>
                  <div className="text-[11px] opacity-75">Giờ vàng học tập</div>
                </div>
                <div className={`rounded-2xl p-3.5 ${isLoveTheme ? 'bg-white/80' : 'bg-white/10'}`}>
                  <Flame className="mx-auto mb-1 h-4 w-4 opacity-80" />
                  <div className="text-sm font-extrabold">{stats.mistakesReviewedQuestions} câu</div>
                  <div className="text-[11px] opacity-75">Câu sai đã diệt</div>
                </div>
              </div>
            </div>
          ) : slideIdx === 3 ? (
            <div className="space-y-4">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase opacity-80">
                <Trophy className="h-4 w-4" />
                {isLoveTheme ? 'thành tích nổi bật' : 'Đỉnh cao phong độ'}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className={`rounded-2xl p-4 ${isLoveTheme ? 'bg-white/85' : 'bg-white/10'}`}>
                  <div className="text-3xl font-black">{stats.bestScore.toFixed(2)}</div>
                  <div className="text-xs opacity-75">Điểm cao nhất</div>
                </div>
                <div className={`rounded-2xl p-4 ${isLoveTheme ? 'bg-white/85' : 'bg-white/10'}`}>
                  <div className="text-3xl font-black">{stats.maxStreak} ngày</div>
                  <div className="text-xs opacity-75">Max Streak</div>
                </div>
              </div>
              <div className={`rounded-2xl p-4 ${isLoveTheme ? 'bg-white/85' : 'bg-white/10'}`}>
                <div className="mb-2 flex items-center gap-1.5 text-xs font-bold opacity-85">
                  <Award className="h-4 w-4" /> Huy hiệu đã mở ({stats.unlockedBadges.length})
                </div>
                {stats.unlockedBadges.length === 0 ? (
                  <p className="text-xs opacity-75">Chưa mở khóa huy hiệu nào.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {stats.unlockedBadges.map((b) => (
                      <span
                        key={b.id}
                        className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                          isLoveTheme ? 'bg-pink-100 text-pink-800' : 'bg-white/15 text-white'
                        }`}
                      >
                        {b.emoji} {b.title}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-5 text-center">
              <div className="text-4xl">🎓</div>
              <h3 className="text-2xl font-black">
                {isLoveTheme ? 'lưu lại kỷ niệm ôn thi' : 'Tổng kết hoàn tất!'}
              </h3>
              <p className="text-xs leading-relaxed opacity-85">
                Tải ngay ảnh Poster Story (1080×1920) chất lượng cao để chia sẻ lên Story hoặc giữ làm kỷ niệm cho {stats.periodLabel.toLowerCase()}.
              </p>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleDownloadPoster()}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-extrabold shadow-lg transition disabled:opacity-60 ${
                  isLoveTheme
                    ? 'bg-gradient-to-r from-pink-500 to-sky-500 text-white hover:brightness-105'
                    : 'bg-gradient-to-r from-emerald-400 to-cyan-400 text-slate-950 hover:brightness-105'
                }`}
              >
                {exporting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                {exporting ? 'Đang vẽ Poster...' : 'Tải ảnh Poster (.png)'}
              </button>
            </div>
          )}
        </div>

        {/* Bottom Slide Controls */}
        <div className="relative z-10 flex items-center justify-between px-4 pb-4">
          <button
            type="button"
            disabled={slideIdx === 0}
            onClick={handlePrev}
            className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold transition disabled:opacity-30 ${
              isLoveTheme ? 'bg-white/80 text-pink-700' : 'bg-white/10 text-white'
            }`}
          >
            <ChevronLeft className="h-4 w-4" /> Trước
          </button>
          <span className="text-xs font-bold opacity-70">
            {slideIdx + 1} / {TOTAL_SLIDES}
          </span>
          <button
            type="button"
            disabled={slideIdx === TOTAL_SLIDES - 1}
            onClick={handleNext}
            className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold transition disabled:opacity-30 ${
              isLoveTheme ? 'bg-white/80 text-pink-700' : 'bg-white/10 text-white'
            }`}
          >
            Tiếp <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
