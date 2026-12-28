import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Dices, Sparkles, X } from 'lucide-react';
import { getCourseColor } from '../lib/courseColors';
import { playCorrect } from '../lib/sfx';
import type { QuizCardItem } from './QuizCard';
import { CourseArtwork } from './CourseArtwork';

interface RandomQuizRouletteModalProps {
  open: boolean;
  picked: QuizCardItem | null;
  pool: QuizCardItem[];
  spinKey?: number;
  onClose: () => void;
  onReroll?: () => void;
  onConfirmNavigate: (quizId: string) => void;
}

const STRIP_COUNT = 14;
const TARGET_INDEX = 11;
const CARD_WIDTH = 220;
const CARD_GAP = 12;
const STEP = CARD_WIDTH + CARD_GAP;
const START_OFFSET = -(1 * STEP + CARD_WIDTH / 2);
const TARGET_OFFSET = -(TARGET_INDEX * STEP + CARD_WIDTH / 2);

export const RandomQuizRouletteModal: React.FC<RandomQuizRouletteModalProps> = ({
  open,
  picked,
  pool,
  spinKey = 0,
  onClose,
  onReroll,
  onConfirmNavigate,
}) => {
  const [phase, setPhase] = useState<'ready' | 'spinning' | 'landed'>('ready');
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const stripItems = useMemo(() => {
    if (!picked) return [];
    const others = pool.filter((q) => q.id !== picked.id);
    const items: QuizCardItem[] = [];
    for (let i = 0; i < STRIP_COUNT; i++) {
      if (i === TARGET_INDEX) {
        items.push(picked);
      } else if (others.length > 0) {
        items.push(others[(i * 7 + spinKey + (picked.title.length % others.length)) % others.length]);
      } else {
        items.push(picked);
      }
    }
    return items;
  }, [picked, pool, spinKey]);

  useEffect(() => {
    if (!open || !picked?.id) {
      setPhase('ready');
      return;
    }

    setPhase('ready');
    let raf1 = 0;
    let raf2 = 0;

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setPhase('spinning');
      });
    });

    const landTimer = window.setTimeout(() => {
      setPhase('landed');
      playCorrect();
    }, 2240);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.clearTimeout(landTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, picked?.id, spinKey]);

  if (!open || !picked || typeof document === 'undefined') return null;

  const translateX = phase === 'ready' ? START_OFFSET : TARGET_OFFSET;

  return createPortal(
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-5 print:hidden"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="hnue-liquid-modal relative w-full max-w-3xl overflow-hidden rounded-3xl border shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-indigo-50/90 via-violet-50/70 to-amber-50/70 px-5 py-3.5 dark:border-slate-800 dark:from-indigo-950/40 dark:via-slate-900 dark:to-slate-900">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300">
              <Dices className={`h-5 w-5 ${phase === 'spinning' ? 'animate-spin' : ''}`} />
            </span>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {phase === 'landed' ? 'Đã chọn được bộ đề cho bạn!' : 'Đang quay chọn đề ngẫu nhiên...'}
              </h2>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {pool.length} đề phù hợp trong bộ lọc hiện tại
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-white/80 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Horizontal Roulette Strip */}
        <div className="relative overflow-hidden bg-slate-50/90 py-8 dark:bg-slate-950/70">
          {/* Side fade masks */}
          <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-gradient-to-r from-slate-50 to-transparent sm:w-24 dark:from-slate-950" />
          <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-gradient-to-l from-slate-50 to-transparent sm:w-24 dark:from-slate-950" />

          {/* Center indicator needle */}
          <div className="pointer-events-none absolute inset-y-2 left-1/2 z-20 -translate-x-1/2 flex flex-col items-center justify-between">
            <div className="h-0 w-0 border-x-[7px] border-t-[10px] border-x-transparent border-t-amber-500 drop-shadow" />
            <div className="h-full w-0.5 bg-gradient-to-b from-amber-500 via-amber-400/70 to-amber-500 shadow-[0_0_10px_rgba(245,158,11,0.65)]" />
            <div className="h-0 w-0 border-x-[7px] border-b-[10px] border-x-transparent border-b-amber-500 drop-shadow" />
          </div>

          <div
            className="relative left-1/2 flex will-change-transform"
            style={{
              gap: `${CARD_GAP}px`,
              transform: `translateX(${translateX}px)`,
              transition:
                phase === 'ready'
                  ? 'none'
                  : 'transform 2.2s cubic-bezier(0.12, 0.88, 0.16, 1)',
            }}
          >
            {stripItems.map((item, idx) => {
              const isWinner = phase === 'landed' && idx === TARGET_INDEX;
              const badgeClass = getCourseColor(
                item.course?.code,
                item.course?.category,
              ).badge;

              return (
                <div
                  key={`${item.id}-${idx}`}
                  style={{ width: `${CARD_WIDTH}px` }}
                  className={`flex h-36 shrink-0 flex-col justify-between rounded-2xl border p-3.5 transition-all duration-300 ${
                    isWinner
                      ? 'scale-105 border-amber-400 bg-white ring-2 ring-amber-400 shadow-lg dark:border-amber-400 dark:bg-slate-900'
                      : 'border-slate-200/90 bg-white/95 opacity-85 dark:border-slate-800 dark:bg-slate-900/90'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className={`max-w-[140px] truncate rounded-md px-2 py-0.5 text-[10px] font-bold ${badgeClass}`}>
                      {item.course?.name || 'Học phần chung'}
                    </span>
                    <CourseArtwork
                      code={item.course?.code}
                      category={item.course?.category}
                      name={item.course?.name}
                      size="sm"
                    />
                  </div>
                  <p className="line-clamp-2 text-xs font-bold leading-snug text-slate-900 dark:text-white">
                    {item.title}
                  </p>
                  <div className="flex items-center justify-between text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    <span>{item.question_count ?? 0} câu</span>
                    <span>{item.time_limit_minutes}p</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <div className="min-w-0 flex-1 text-xs">
            {phase === 'landed' ? (
              <div className="flex items-center gap-1.5 font-bold text-amber-700 dark:text-amber-300">
                <Sparkles className="h-4 w-4 shrink-0 text-amber-500" />
                <span className="truncate">Trúng đề: {picked.title}</span>
              </div>
            ) : (
              <span className="text-slate-500 dark:text-slate-400">
                Vòng quay đang chọn đề ngẫu nhiên cho bạn...
              </span>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="hnue-spring-btn rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Đóng
            </button>
            {phase === 'landed' && (
              <>
                {onReroll && (
                  <button
                    type="button"
                    onClick={onReroll}
                    className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-200"
                  >
                    🎲 Ngẫu nhiên lại
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onConfirmNavigate(picked.id)}
                  className="hnue-spring-btn hnue-cta-gloss inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
                >
                  Vào làm đề này <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
