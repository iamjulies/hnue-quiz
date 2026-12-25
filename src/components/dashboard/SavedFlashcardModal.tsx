import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Layers,
  RotateCcw,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import type { Question } from '../../types/database';
import {
  formatShortAnswerKey,
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedTrueFalseAnswers,
  getTrueFalseSubLabel,
  isDropdownMatchQuestion,
  isMultiSelectQuestion,
  isShortAnswerQuestion,
  isTrueFalseQuestion,
} from '../../lib/scoring';
import { MathChemRenderer } from '../MathChemRenderer';
import { QuestionImageViewer } from '../QuestionImageViewer';
import { playFlip, playPop, playTap } from '../../lib/sfx';

export interface QuestionFlashcardItem {
  question: Question;
  courseCode?: string;
  courseName?: string;
  quizTitle?: string;
  wrongCount?: number;
}

interface QuestionFlashcardModalProps {
  open: boolean;
  items: QuestionFlashcardItem[];
  onClose: () => void;
  title?: string;
  emptyCourseLabel?: string;
  rememberedButtonLabel?: string;
  notYetButtonLabel?: string;
  onMarkRemembered?: (questionId: string) => Promise<void> | void;
}

export const QuestionFlashcardModal: React.FC<QuestionFlashcardModalProps> = ({
  open,
  items,
  onClose,
  title = 'Học Flashcard',
  emptyCourseLabel = 'Câu đã lưu',
  rememberedButtonLabel = 'Đã nhớ ✓',
  notYetButtonLabel = 'Chưa thuộc (Đẩy xuống cuối)',
  onMarkRemembered,
}) => {
  const [queue, setQueue] = useState<QuestionFlashcardItem[]>([]);
  const [rememberedIds, setRememberedIds] = useState<Set<string>>(new Set());
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showMcqHints, setShowMcqHints] = useState(false);
  const [sessionTotal, setSessionTotal] = useState(0);

  const resetSession = useCallback(() => {
    setQueue(items);
    setSessionTotal(items.length);
    setRememberedIds(new Set());
    setCurrentIndex(0);
    setFlipped(false);
    setShowMcqHints(false);
  }, [items]);

  useEffect(() => {
    if (open) {
      resetSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const activeCard = queue[currentIndex] ?? null;
  const totalCount = sessionTotal || items.length;
  const rememberedCount = rememberedIds.size;
  const isCompleted = open && totalCount > 0 && queue.length === 0;

  const handlePrev = useCallback(() => {
    if (queue.length <= 1) return;
    playTap();
    setFlipped(false);
    setShowMcqHints(false);
    setCurrentIndex((prev) => (prev - 1 + queue.length) % queue.length);
  }, [queue.length]);

  const handleNext = useCallback(() => {
    if (queue.length <= 1) return;
    playTap();
    setFlipped(false);
    setShowMcqHints(false);
    setCurrentIndex((prev) => (prev + 1) % queue.length);
  }, [queue.length]);

  const handleNotYet = useCallback(() => {
    if (!activeCard) return;
    playTap();
    setFlipped(false);
    setShowMcqHints(false);
    if (queue.length <= 1) return;
    setQueue((prev) => {
      const nextQueue = [...prev];
      const [moved] = nextQueue.splice(currentIndex, 1);
      if (moved) nextQueue.push(moved);
      return nextQueue;
    });
    setCurrentIndex((prev) => (prev >= queue.length - 1 ? 0 : prev));
  }, [activeCard, currentIndex, queue.length]);

  const handleRemembered = useCallback(() => {
    if (!activeCard) return;
    playPop();
    const qId = activeCard.question.id;
    setFlipped(false);
    setShowMcqHints(false);
    setRememberedIds((prev) => {
      const next = new Set(prev);
      next.add(qId);
      return next;
    });
    setQueue((prev) => {
      const nextQueue = prev.filter((_, idx) => idx !== currentIndex);
      return nextQueue;
    });
    setCurrentIndex((prev) => (prev >= queue.length - 1 ? 0 : prev));
    if (onMarkRemembered) {
      void onMarkRemembered(qId);
    }
  }, [activeCard, currentIndex, onMarkRemembered, queue.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (isCompleted) return;
      if (e.code === 'Space') {
        e.preventDefault();
        playFlip();
        setFlipped((f) => !f);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isCompleted, onClose, handlePrev, handleNext]);

  const progressPct = useMemo(() => {
    if (totalCount === 0) return 0;
    return Math.round((rememberedCount / totalCount) * 100);
  }, [rememberedCount, totalCount]);

  if (!open) return null;

  const q = activeCard?.question;
  const isTF = q ? isTrueFalseQuestion(q) : false;
  const isShort = q ? isShortAnswerQuestion(q) : false;
  const isMulti = q ? isMultiSelectQuestion(q) : false;
  const isDropdown = q ? isDropdownMatchQuestion(q) : false;
  const tfAnswers = q && isTF ? getNormalizedTrueFalseAnswers(q) : [];
  const multiIndices = q && isMulti ? getNormalizedCorrectIndices(q) : [];
  const matchItems = q && isDropdown ? getNormalizedMatchItems(q) : [];

  const questionTypeBadge = isTF
    ? 'Đúng / Sai'
    : isShort
      ? 'Trả lời ngắn'
      : isMulti
        ? 'Chọn nhiều'
        : isDropdown
          ? 'Dropdown'
          : 'Trắc nghiệm';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-sm sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Học Flashcard câu hỏi đã lưu"
    >
      <div
        className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl dark:border-white/10 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffafb]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-white/10 love:border-pink-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300 love:bg-pink-100 love:text-pink-600">
              <Layers className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h2 className="font-editorial truncate text-lg font-bold text-slate-900 dark:text-white">
                {title}
              </h2>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Space để lật thẻ • ← / → để chuyển thẻ • Esc để đóng
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng Flashcard"
            className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Progress Bar */}
        <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 dark:border-white/10 dark:bg-slate-950/50 love:border-pink-100 love:bg-pink-50/40">
          <div className="mb-1.5 flex items-center justify-between text-xs font-bold">
            <span className="text-emerald-700 dark:text-emerald-300">
              Đã nhớ {rememberedCount} / {totalCount} thẻ
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              Còn lại {queue.length} thẻ • {progressPct}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800 love:bg-pink-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-emerald-500 transition-all duration-300 love:from-pink-500 love:to-rose-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Main Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">
          {isCompleted ? (
            <div className="mx-auto max-w-md py-8 text-center">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300">
                <Trophy className="h-8 w-8" />
              </div>
              <h3 className="font-editorial text-2xl font-bold text-slate-900 dark:text-white">
                Xuất sắc! Bạn đã nhớ hết {totalCount} thẻ
              </h3>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                Tất cả câu hỏi trong danh sách lọc hiện tại đã được đánh dấu hoàn thành. Bạn có thể ôn lại thêm một vòng để khắc sâu trí nhớ.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={resetSession}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-indigo-700 love:bg-pink-600 love:hover:bg-pink-700"
                >
                  <RotateCcw className="h-4 w-4" /> Ôn lại từ đầu
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  Đóng
                </button>
              </div>
            </div>
          ) : activeCard && q ? (
            <div className="space-y-4">
              {/* 3D Flip Card */}
              <div
                className="flashcard-perspective cursor-pointer select-none"
                onClick={() => {
                  playFlip();
                  setFlipped((f) => !f);
                }}
              >
                <div
                  className={`flashcard-inner relative min-h-[310px] w-full sm:min-h-[340px] ${
                    flipped ? 'is-flipped' : ''
                  }`}
                >
                  {/* Front Face */}
                  <div className="flashcard-face flex min-h-[310px] w-full flex-col justify-between rounded-2xl border border-slate-200/90 bg-gradient-to-br from-white to-slate-50/80 p-5 shadow-sm sm:min-h-[340px] sm:p-6 dark:border-white/10 dark:from-slate-900 dark:to-slate-950 love:border-pink-200 love:from-white love:to-pink-50/50">
                    <div>
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-lg bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 love:bg-pink-100 love:text-pink-700">
                            {activeCard.courseCode || activeCard.courseName || emptyCourseLabel}
                          </span>
                          <span className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                            {questionTypeBadge}
                          </span>
                          {typeof activeCard.wrongCount === 'number' && activeCard.wrongCount > 0 && (
                            <span className="rounded-lg bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                              Sai {activeCard.wrongCount} lần
                            </span>
                          )}
                        </div>
                        <span className="text-xs font-bold text-slate-400">
                          Thẻ {currentIndex + 1} / {queue.length}
                        </span>
                      </div>

                      {q.passage && (
                        <div className="mb-3 max-h-28 overflow-y-auto rounded-xl border border-slate-200/80 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 dark:border-white/10 dark:bg-slate-950/70 dark:text-slate-300">
                          <MathChemRenderer content={q.passage} />
                        </div>
                      )}

                      <div className="text-sm font-semibold leading-relaxed text-slate-900 sm:text-base dark:text-slate-100">
                        <MathChemRenderer content={q.content} />
                      </div>

                      {q.image_url && (
                        <div
                          className="mt-3"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <QuestionImageViewer src={q.image_url} />
                        </div>
                      )}

                      {(q.options?.length ?? 0) > 0 && !isTF && !isShort && !isDropdown && (
                        <div className="mt-4" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => setShowMcqHints((v) => !v)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                          >
                            {showMcqHints ? (
                              <>
                                <EyeOff className="h-3.5 w-3.5" /> Ẩn gợi ý phương án
                              </>
                            ) : (
                              <>
                                <Eye className="h-3.5 w-3.5" /> Hiện gợi ý A/B/C/D
                              </>
                            )}
                          </button>

                          {showMcqHints && (
                            <div className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
                              {q.options.map((opt, idx) => (
                                <div
                                  key={idx}
                                  className="flex items-start gap-2 rounded-xl border border-slate-200/80 bg-white/90 px-3 py-2 text-xs text-slate-700 dark:border-white/10 dark:bg-slate-950/60 dark:text-slate-300"
                                >
                                  <span className="font-bold text-slate-500">
                                    {String.fromCharCode(65 + idx)}.
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <MathChemRenderer content={opt} inline />
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs font-medium text-slate-400 dark:border-white/10">
                      <span className="inline-flex items-center gap-1">
                        <Sparkles className="h-3.5 w-3.5 text-indigo-400" /> Mặt trước — Câu hỏi
                      </span>
                      <span>Nhấn thẻ hoặc Space để lật</span>
                    </div>
                  </div>

                  {/* Back Face */}
                  <div
                    className={`flashcard-face flashcard-face-back absolute inset-0 flex min-h-[310px] w-full flex-col justify-between overflow-y-auto rounded-2xl border border-emerald-200/90 bg-gradient-to-br from-emerald-50/70 via-white to-white p-5 shadow-sm sm:min-h-[340px] sm:p-6 dark:border-emerald-800/60 dark:from-emerald-950/35 dark:via-slate-900 dark:to-slate-950 ${
                      flipped ? 'pointer-events-auto' : 'pointer-events-none'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-100 px-2.5 py-1 text-xs font-extrabold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Đáp án đúng
                        </span>
                        <span className="text-xs font-bold text-slate-400">
                          Thẻ {currentIndex + 1} / {queue.length}
                        </span>
                      </div>

                      {/* Answer Display by Question Type */}
                      {isTF ? (
                        <div className="space-y-1.5">
                          {(q.options ?? []).map((stmt, idx) => {
                            const ans = tfAnswers[idx];
                            return (
                              <div
                                key={idx}
                                className="flex items-start gap-2 rounded-xl border border-emerald-200/80 bg-white/90 px-3 py-2 text-xs dark:border-emerald-800/50 dark:bg-slate-950/60"
                              >
                                <span className="font-bold text-slate-500">
                                  {getTrueFalseSubLabel(idx)})
                                </span>
                                <span className="min-w-0 flex-1 text-slate-800 dark:text-slate-200">
                                  <MathChemRenderer content={stmt} inline />
                                </span>
                                <span
                                  className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold ${
                                    ans
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200'
                                      : 'bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-200'
                                  }`}
                                >
                                  {ans ? 'Đúng' : 'Sai'}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ) : isShort ? (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-sm font-bold text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-200">
                          {formatShortAnswerKey(q)}
                        </div>
                      ) : isDropdown ? (
                        <div className="space-y-1.5">
                          {matchItems.map((item, idx) => (
                            <div
                              key={idx}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-white/90 px-3 py-2 text-xs dark:border-emerald-800/50 dark:bg-slate-950/60"
                            >
                              <span className="font-medium text-slate-700 dark:text-slate-300">
                                <MathChemRenderer content={item.label} inline />
                              </span>
                              <span className="rounded-lg bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                                <MathChemRenderer content={item.answer} inline />
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : isMulti ? (
                        <div className="space-y-1.5">
                          {multiIndices.map((idx) => (
                            <div
                              key={idx}
                              className="flex items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50/90 px-3.5 py-2.5 text-sm font-semibold text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-100"
                            >
                              <span className="font-bold">{String.fromCharCode(65 + idx)}.</span>
                              <span className="min-w-0 flex-1">
                                <MathChemRenderer content={q.options?.[idx] ?? ''} inline />
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-300 bg-emerald-50/90 px-4 py-3 text-sm font-semibold text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-100">
                          <span className="font-bold">
                            {String.fromCharCode(65 + (q.correct_index ?? 0))}.
                          </span>
                          <span className="min-w-0 flex-1">
                            <MathChemRenderer
                              content={q.options?.[q.correct_index ?? 0] ?? ''}
                              inline
                            />
                          </span>
                        </div>
                      )}

                      {q.explanation && (
                        <div className="rounded-xl border border-slate-200/80 bg-white/90 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-white/10 dark:bg-slate-950/60 dark:text-slate-300">
                          <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">
                            Giải thích chi tiết
                          </p>
                          <MathChemRenderer content={q.explanation} />
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-emerald-100 pt-3 text-xs font-medium text-slate-400 dark:border-emerald-900/40">
                      <span>Mặt sau — Đáp án &amp; Giải thích</span>
                      <span>Nhấn thẻ để quay lại</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Action Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handlePrev}
                  disabled={queue.length <= 1}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Trước
                </button>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleNotYet}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-800 transition hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> {notYetButtonLabel}
                  </button>
                  <button
                    type="button"
                    onClick={handleRemembered}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> {rememberedButtonLabel}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleNext}
                  disabled={queue.length <= 1}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  Sau <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};

interface SavedFlashcardModalProps {
  open: boolean;
  items: QuestionFlashcardItem[];
  onClose: () => void;
}

export const SavedFlashcardModal: React.FC<SavedFlashcardModalProps> = (props) => (
  <QuestionFlashcardModal {...props} />
);
