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
  Lock,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { useTheme } from '../../lib/theme';
import type { Attempt, Quiz } from '../../types/database';
import { formatTotalStudyTime } from '../StudyStatsSection';
import { DonateModal } from '../DonateModal';
import { computeWrappedStats, getWrappedAvailability } from './streakAndBadges';
import { generateWrappedPosterPng, type WrappedPosterStyle } from './wrappedPoster';

interface QuizWrappedModalProps {
  open: boolean;
  onClose: () => void;
  displayName: string;
  affiliation: string;
  rankLabel: string;
  avatarUrl?: string | null;
  attempts: Attempt[];
  myQuizzes: Quiz[];
  isGoldChampionUnlocked?: boolean;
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
  isGoldChampionUnlocked = false,
}) => {
  const { theme } = useTheme();
  const isLoveTheme = theme === 'girl_in_love';

  const availability = useMemo(() => getWrappedAvailability(), []);
  const [period, setPeriod] = useState<'month' | 'year'>(() => availability.defaultPeriod);
  const [slideIdx, setSlideIdx] = useState(0);
  const [posterStyle, setPosterStyle] = useState<WrappedPosterStyle>('paper');
  const [goldLockHint, setGoldLockHint] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [donateOpen, setDonateOpen] = useState(false);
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
    setPosterStyle('paper');
    setGoldLockHint(false);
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
        posterStyle,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hnue-quiz-wrapped-${period}${posterStyle === 'gold' ? '-gold' : ''}.png`;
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
            <div className="flex h-full flex-col justify-between gap-2.5 overflow-y-auto pr-0.5">
              {/* Poster Style Selector */}
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-black/15 p-1 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setPosterStyle('paper');
                      setGoldLockHint(false);
                    }}
                    className={`rounded-lg px-2.5 py-1.5 transition ${
                      posterStyle === 'paper'
                        ? 'bg-[#f6f1e7] text-[#171219] shadow-xs'
                        : isLoveTheme
                          ? 'text-[#3B1D36]/75 hover:bg-white/40'
                          : 'text-white/75 hover:bg-white/10'
                    }`}
                  >
                    Editorial Paper
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isGoldChampionUnlocked) {
                        setGoldLockHint(true);
                        return;
                      }
                      setGoldLockHint(false);
                      setPosterStyle('gold');
                    }}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 transition ${
                      posterStyle === 'gold'
                        ? 'bg-[#121016] text-[#f5e663] ring-1 ring-[#e5b94c] shadow-xs'
                        : !isGoldChampionUnlocked
                          ? isLoveTheme
                            ? 'text-[#3B1D36]/55 hover:bg-white/30'
                            : 'text-white/55 hover:bg-white/10'
                          : isLoveTheme
                            ? 'text-[#3B1D36] hover:bg-white/40'
                            : 'text-amber-300 hover:bg-white/10'
                    }`}
                  >
                    {!isGoldChampionUnlocked && <Lock className="h-3 w-3" />}
                    <span>Gold Champion 🏆</span>
                  </button>
                </div>

                {goldLockHint && !isGoldChampionUnlocked && (
                  <p
                    className={`rounded-xl px-3 py-1.5 text-[10px] font-semibold ${
                      isLoveTheme
                        ? 'bg-white/80 text-pink-800'
                        : 'bg-amber-500/15 text-amber-200 ring-1 ring-amber-400/30'
                    }`}
                  >
                    🔒 Lọt Top 3 Tuần/Tháng hoặc đạt Streak 14 ngày để mở khóa phiên bản Gold Champion.
                  </p>
                )}
              </div>

              {/* Swiss Editorial / Gold Champion Poster Preview */}
              {(() => {
                const isGold = posterStyle === 'gold';
                return (
                  <div
                    className={`relative overflow-hidden rounded-[20px] border-[1.5px] p-3.5 ${
                      isGold
                        ? 'border-[#e5b94c] bg-[#121016] text-[#fffdf9] shadow-[0_2px_0_#e5b94c]'
                        : 'border-[#171219] bg-[#f6f1e7] text-[#171219] shadow-[0_2px_0_#171219]'
                    }`}
                    style={{
                      backgroundImage: isGold
                        ? 'radial-gradient(circle at 100% 0%, rgba(229,185,76,0.16), transparent 55%), radial-gradient(circle at 0% 100%, rgba(245,230,99,0.08), transparent 55%)'
                        : 'radial-gradient(circle at 100% 0%, rgba(207,25,76,0.09), transparent 55%), radial-gradient(circle at 0% 100%, rgba(30,64,175,0.07), transparent 55%)',
                    }}
                  >
                    {/* Masthead */}
                    <div
                      className={`flex items-center justify-between gap-2 border-b pb-1.5 ${
                        isGold ? 'border-[#e5b94c]/30' : 'border-[#171219]/20'
                      }`}
                    >
                      <span
                        className={`truncate text-xs font-semibold italic ${
                          isGold ? 'text-[#f5e663]' : 'text-[#cf194c]'
                        }`}
                        style={{ fontFamily: '"Newsreader", Georgia, serif' }}
                      >
                        {isGold
                          ? 'hnue quiz • gold champion'
                          : isLoveTheme
                            ? 'hnue quiz • a girl so in love'
                            : 'hnue quiz • wrapped'}
                      </span>
                      <span
                        className={`shrink-0 text-[10px] font-extrabold tracking-wide uppercase ${
                          isGold ? 'text-[#e5b94c]' : ''
                        }`}
                        style={{ fontFamily: '"JetBrains Mono", monospace' }}
                      >
                        {stats.periodLabel}
                      </span>
                    </div>

                    {/* Identity */}
                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden text-xs font-black text-[#fffdf9] ${
                            isGold
                              ? 'border border-[#e5b94c] bg-[#1c1824] shadow-[2.5px_2.5px_0_#e5b94c]'
                              : 'bg-[#171219] shadow-[2.5px_2.5px_0_#cf194c]'
                          }`}
                        >
                          {avatarUrl ? (
                            <img
                              src={avatarUrl}
                              alt={displayName}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            (displayName || 'HQ').slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-black">{displayName}</div>
                          <div
                            className={`truncate text-[10px] ${
                              isGold ? 'text-[#fffdf9]/70' : 'text-[#171219]/70'
                            }`}
                          >
                            {affiliation}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rotate-[2.5deg] rounded border border-[#171219] px-1.5 py-0.5 text-[9px] font-extrabold text-[#171219] ${
                          isGold ? 'bg-[#e5b94c]' : 'bg-[#f5e663]'
                        }`}
                        style={{ fontFamily: '"JetBrains Mono", monospace' }}
                      >
                        {isGold ? '🏆 GOLD TIER' : `★ ${rankLabel || 'HNUE'}`}
                      </span>
                    </div>

                    {/* Archetype Strip */}
                    <div
                      className={`-mx-3.5 mt-2.5 flex items-center justify-between border-y-[1.2px] px-3.5 py-1 text-[10px] font-extrabold ${
                        isGold
                          ? 'border-[#e5b94c] bg-[#1d1926] text-[#f5e663]'
                          : 'border-[#171219] bg-[#f9e3ea]'
                      }`}
                      style={{ fontFamily: '"JetBrains Mono", monospace' }}
                    >
                      <span className="truncate">HỆ ÔN THI: {stats.personaTitle.toUpperCase()}</span>
                      <span className={`shrink-0 ${isGold ? 'text-[#e5b94c]' : 'text-[#cf194c]'}`}>
                        [{stats.peakHourLabel.slice(0, 2)}H+]
                      </span>
                    </div>

                    {/* Hero Number + 4-Week Bars */}
                    <div className="mt-2.5 flex items-end justify-between gap-2">
                      <div>
                        <div className="flex items-baseline text-4xl leading-none font-black tracking-tight">
                          {String(stats.totalQuestionsConquered)
                            .split('')
                            .map((ch, idx) => (
                              <span
                                key={idx}
                                style={{
                                  color: isGold
                                    ? idx % 3 === 0
                                      ? '#f5e663'
                                      : idx % 3 === 1
                                        ? '#fffdf9'
                                        : '#e5b94c'
                                    : idx % 3 === 0
                                      ? '#cf194c'
                                      : idx % 3 === 1
                                        ? '#171219'
                                        : '#1e40af',
                                }}
                              >
                                {ch}
                              </span>
                            ))}
                        </div>
                        <div className="mt-0.5 text-[11px] font-semibold">
                          câu hỏi{' '}
                          <span
                            className={`italic ${isGold ? 'text-[#e5b94c]' : 'text-[#cf194c]'}`}
                            style={{ fontFamily: '"Newsreader", Georgia, serif' }}
                          >
                            đã chinh phục
                          </span>
                        </div>
                      </div>

                      {/* 4-week mini bar chart */}
                      <div className="flex items-end gap-1.5">
                        {(() => {
                          const maxB = Math.max(1, ...stats.weeklyBars);
                          let peakI = 0;
                          stats.weeklyBars.forEach((v, i) => {
                            if (v > stats.weeklyBars[peakI]) peakI = i;
                          });
                          return stats.weeklyBars.map((val, idx) => {
                            const hPx = Math.max(10, Math.round((val / maxB) * 38));
                            const isPeak = idx === peakI && val > 0;
                            return (
                              <div key={idx} className="flex flex-col items-center gap-0.5">
                                <div
                                  className={`w-3.5 border ${
                                    isGold ? 'border-[#e5b94c]' : 'border-[#171219]'
                                  } ${
                                    isPeak
                                      ? isGold
                                        ? 'bg-[#e5b94c] shadow-[1.5px_1.5px_0_#f5e663]'
                                        : 'bg-[#cf194c] shadow-[1.5px_1.5px_0_#171219]'
                                      : isGold
                                        ? 'bg-[repeating-linear-gradient(45deg,rgba(229,185,76,0.28),rgba(229,185,76,0.28)_2px,transparent_2px,transparent_4px)]'
                                        : 'bg-[repeating-linear-gradient(45deg,rgba(23,18,25,0.22),rgba(23,18,25,0.22)_2px,transparent_2px,transparent_4px)]'
                                  }`}
                                  style={{ height: `${hPx}px` }}
                                />
                                <span
                                  className={`text-[8px] font-bold ${
                                    isPeak
                                      ? isGold
                                        ? 'text-[#f5e663]'
                                        : 'text-[#cf194c]'
                                      : isGold
                                        ? 'text-[#fffdf9]/65'
                                        : 'text-[#171219]/70'
                                  }`}
                                  style={{ fontFamily: '"JetBrains Mono", monospace' }}
                                >
                                  T{idx + 1}
                                </span>
                              </div>
                            );
                          });
                        })()}
                      </div>
                    </div>

                    {/* Swiss Matrix 2x2 */}
                    <div
                      className={`mt-2.5 grid grid-cols-2 border text-[10px] ${
                        isGold ? 'border-[#e5b94c]/30' : 'border-[#171219]/20'
                      }`}
                    >
                      <div
                        className={`border-r border-b p-2 ${
                          isGold ? 'border-[#e5b94c]/30' : 'border-[#171219]/20'
                        }`}
                      >
                        <div
                          className={`text-[8px] font-extrabold ${
                            isGold ? 'text-[#e5b94c]' : 'text-[#cf194c]'
                          }`}
                          style={{ fontFamily: '"JetBrains Mono", monospace' }}
                        >
                          01 • LƯỢT LÀM ĐỀ
                        </div>
                        <div className="mt-0.5 text-sm font-black">{stats.attemptCount} lượt</div>
                      </div>
                      <div
                        className={`border-b p-2 ${
                          isGold ? 'border-[#e5b94c]/30' : 'border-[#171219]/20'
                        }`}
                      >
                        <div
                          className={`text-[8px] font-extrabold ${
                            isGold ? 'text-[#e5b94c]' : 'text-[#cf194c]'
                          }`}
                          style={{ fontFamily: '"JetBrains Mono", monospace' }}
                        >
                          02 • THỜI GIAN ÔN
                        </div>
                        <div className="mt-0.5 text-sm font-black">
                          {formatTotalStudyTime(stats.totalDurationSec)}
                        </div>
                      </div>
                      <div
                        className={`border-r p-2 ${
                          isGold ? 'border-[#e5b94c]/30' : 'border-[#171219]/20'
                        }`}
                      >
                        <div
                          className={`text-[8px] font-extrabold ${
                            isGold ? 'text-[#e5b94c]' : 'text-[#cf194c]'
                          }`}
                          style={{ fontFamily: '"JetBrains Mono", monospace' }}
                        >
                          03 • ĐIỂM CAO NHẤT
                        </div>
                        <div className="mt-0.5 text-sm font-black">
                          {stats.bestScore.toFixed(2)} / 10
                        </div>
                      </div>
                      <div className="p-2">
                        <div
                          className={`text-[8px] font-extrabold ${
                            isGold ? 'text-[#e5b94c]' : 'text-[#cf194c]'
                          }`}
                          style={{ fontFamily: '"JetBrains Mono", monospace' }}
                        >
                          04 • STREAK MAX
                        </div>
                        <div className="mt-0.5 text-sm font-black">{stats.maxStreak} ngày</div>
                      </div>
                    </div>

                    {/* Favorite Course Box */}
                    <div
                      className={`relative mt-2.5 rounded-xl p-2.5 ${
                        isGold
                          ? 'border border-[#e5b94c] bg-[#1c1824] text-[#fffdf9]'
                          : 'bg-[#171219] text-[#f6f1e7]'
                      }`}
                    >
                      <span
                        className={`absolute top-2 right-2.5 text-[10px] font-bold ${
                          isGold ? 'text-[#e5b94c]/40' : 'text-[#f6f1e7]/25'
                        }`}
                        style={{ fontFamily: '"JetBrains Mono", monospace' }}
                      >
                        [ • • ]
                      </span>
                      <div
                        className="text-[8px] font-extrabold text-[#f5e663]"
                        style={{ fontFamily: '"JetBrains Mono", monospace' }}
                      >
                        HỌC PHẦN CHÂN ÁI
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-xs leading-snug font-extrabold">
                        {stats.favoriteCourse
                          ? `${stats.favoriteCourse.code} — ${stats.favoriteCourse.name}`
                          : 'Chưa có học phần nổi bật'}
                      </div>
                    </div>

                    {/* Unlocked Badges Stamps */}
                    {stats.unlockedBadges.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {stats.unlockedBadges.slice(0, 4).map((b) => (
                          <span
                            key={b.id}
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-extrabold ${
                              isGold
                                ? 'border-[#e5b94c] bg-[#1c1824] text-[#fffdf9] shadow-[1.5px_1.5px_0_#e5b94c]'
                                : 'border-[#171219] bg-[#fffdf9] shadow-[1.5px_1.5px_0_#171219]'
                            }`}
                          >
                            {b.emoji} {b.title}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Footer */}
                    <div
                      className={`mt-2.5 flex items-center justify-between gap-2 border-t border-dashed pt-2 ${
                        isGold ? 'border-[#e5b94c]/40' : 'border-[#171219]/35'
                      }`}
                    >
                      <span
                        className={`truncate text-[9px] font-semibold ${
                          isGold ? 'text-[#fffdf9]/70' : 'text-[#171219]/70'
                        }`}
                      >
                        hnue-quiz.iamjulies.id.vn
                      </span>
                      <div className="flex items-center gap-1.5">
                        <svg
                          width="36"
                          height="12"
                          viewBox="0 0 36 12"
                          fill={isGold ? '#e5b94c' : '#171219'}
                          aria-hidden="true"
                        >
                          <rect x="0" y="0" width="2" height="12" />
                          <rect x="4" y="0" width="1" height="12" />
                          <rect x="7" y="0" width="3" height="12" />
                          <rect x="12" y="0" width="2" height="12" />
                          <rect x="16" y="0" width="1" height="12" />
                          <rect x="19" y="0" width="3" height="12" />
                          <rect x="24" y="0" width="2" height="12" />
                          <rect x="28" y="0" width="1" height="12" />
                          <rect x="31" y="0" width="3" height="12" />
                        </svg>
                        <span
                          className={`text-[8px] font-extrabold ${
                            isGold ? 'text-[#f5e663]' : ''
                          }`}
                          style={{ fontFamily: '"JetBrains Mono", monospace' }}
                        >
                          {isGold ? 'HNUE•GOLD' : 'HNUE•K76'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleDownloadPoster()}
                className={`inline-flex w-full shrink-0 items-center justify-center gap-2 rounded-2xl border-[1.5px] px-5 py-3 text-sm font-extrabold transition hover:brightness-110 disabled:opacity-60 ${
                  posterStyle === 'gold'
                    ? 'border-[#f5e663] bg-gradient-to-r from-[#e5b94c] to-[#f5e663] text-[#121016] shadow-[0_3px_0_#92400e]'
                    : 'border-[#171219] bg-[#cf194c] text-[#fffdf9] shadow-[0_3px_0_#171219]'
                }`}
              >
                {exporting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                {exporting ? 'Đang xuất Poster 1080×1920...' : 'Tải ảnh Poster (.png)'}
              </button>

              <button
                type="button"
                onClick={() => setDonateOpen(true)}
                className={`mt-1 text-center text-xs font-semibold underline-offset-4 transition hover:underline ${
                  isLoveTheme ? 'text-[#6d4c64] hover:text-pink-700' : 'text-slate-300 hover:text-amber-300'
                }`}
              >
                Thấy Wrapped xịn không? Mời tác giả gói mì 🍜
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

      <DonateModal open={donateOpen} onClose={() => setDonateOpen(false)} />
    </div>
  );
};
