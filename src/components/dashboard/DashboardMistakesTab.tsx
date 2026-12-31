import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronDown,
  Layers,
  Loader2,
  Play,
  Plus,
  Printer,
  RotateCcw,
} from 'lucide-react';
import type { WrongQuestionItem } from '../../lib/wrongBank';
import {
  formatShortAnswerKey,
  getNormalizedTrueFalseAnswers,
  getOptionImageUrl,
  getTrueFalseSubLabel,
  hasVisualInQuestionOptions,
  isShortAnswerQuestion,
  isTrueFalseQuestion,
  shouldLockOptionShuffle,
} from '../../lib/scoring';
import { MathChemRenderer } from '../MathChemRenderer';
import { OptionVisualContent } from '../quiz/OptionVisualContent';
import { WrongBankPractice } from '../WrongBankPractice';
import { CustomSelect } from '../CustomSelect';
import { SearchableCombobox } from '../SearchableCombobox';
import { QuestionFlashcardModal } from './SavedFlashcardModal';
import { SemanticRecommendPanel } from '../SemanticRecommendPanel';

export interface WrongCourseOption {
  id: string;
  label: string;
  count: number;
}

interface DashboardMistakesTabProps {
  wrongItems: WrongQuestionItem[];
  filteredWrongItems: WrongQuestionItem[];
  wrongPracticePool: WrongQuestionItem[];
  wrongCourseOptions: WrongCourseOption[];
  wrongCourseFilter: string;
  onChangeWrongCourseFilter: (value: string) => void;
  wrongPracticeLimit: '20' | '30' | 'all';
  onChangeWrongPracticeLimit: (value: '20' | '30' | 'all') => void;
  practicingWrongItems: WrongQuestionItem[] | null;
  onStartPracticingWrong: (pool: WrongQuestionItem[]) => void;
  onClosePracticingWrong: () => void;
  onMasteredWrongQuestion: (questionId: string) => Promise<void> | void;
  onCreateQuizFromWrongBank?: () => void;
  wrongPrintMenuRef: React.RefObject<HTMLDivElement | null>;
  showWrongPrintMenu: boolean;
  onToggleWrongPrintMenu: () => void;
  preparingWrongPrint: boolean;
  onPrintWrongBank: (includeAnswers: boolean) => void;
  revealedIds: Record<string, number>;
  onRevealMcq: (questionId: string, idx: number) => void;
  revealedTfIds: Record<string, boolean>;
  onRevealTf: (questionId: string) => void;
  revealedShortIds: Record<string, boolean>;
  onRevealShort: (questionId: string) => void;
  courseTerm?: string;
}

export const DashboardMistakesTab: React.FC<DashboardMistakesTabProps> = ({
  wrongItems,
  filteredWrongItems,
  wrongPracticePool,
  wrongCourseOptions,
  wrongCourseFilter,
  onChangeWrongCourseFilter,
  wrongPracticeLimit,
  onChangeWrongPracticeLimit,
  practicingWrongItems,
  onStartPracticingWrong,
  onClosePracticingWrong,
  onMasteredWrongQuestion,
  onCreateQuizFromWrongBank,
  wrongPrintMenuRef,
  showWrongPrintMenu,
  onToggleWrongPrintMenu,
  preparingWrongPrint,
  onPrintWrongBank,
  revealedIds,
  onRevealMcq,
  revealedTfIds,
  onRevealTf,
  revealedShortIds,
  onRevealShort,
  courseTerm = 'học phần',
}) => {
  const [flashcardOpen, setFlashcardOpen] = useState(false);

  const flashcardWrongPool = useMemo(() => {
    return [...wrongPracticePool].sort((a, b) => {
      const countDiff = (b.wrongCount ?? 1) - (a.wrongCount ?? 1);
      if (countDiff !== 0) return countDiff;
      const aTime = a.lastWrongAt ? new Date(a.lastWrongAt).getTime() : 0;
      const bTime = b.lastWrongAt ? new Date(b.lastWrongAt).getTime() : 0;
      return aTime - bTime;
    });
  }, [wrongPracticePool]);

  return (
    <div className="space-y-4">
      {practicingWrongItems ? (
        <WrongBankPractice
          items={practicingWrongItems}
          onMastered={onMasteredWrongQuestion}
          onClose={onClosePracticingWrong}
        />
      ) : wrongItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <img
            src={`${import.meta.env.BASE_URL}cute/mascot-boba.webp`}
            alt="Mèo uống trà sữa chúc mừng"
            loading="lazy"
            decoding="async"
            className="mx-auto mb-2.5 h-24 w-24 object-contain drop-shadow-[0_8px_16px_rgba(15,23,42,0.16)]"
          />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Tuyệt vời! Bạn không còn câu sai nào tồn đọng.
          </p>
        </div>
      ) : (
        <>
          {/* Practice launcher & filter bar */}
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/50 p-4 sm:flex-row sm:items-center dark:border-indigo-900/60 dark:bg-indigo-950/25">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {wrongCourseOptions.length > 0 && (
                <div className="w-full min-w-0 sm:w-64">
                  <SearchableCombobox
                    value={(() => {
                      if (wrongCourseFilter === 'all') return '';
                      const found = wrongCourseOptions.find((o) => o.id === wrongCourseFilter);
                      return found ? `${found.label} (${found.count})` : '';
                    })()}
                    onChange={(label) => {
                      if (!label) {
                        onChangeWrongCourseFilter('all');
                        return;
                      }
                      const found = wrongCourseOptions.find(
                        (o) => `${o.label} (${o.count})` === label,
                      );
                      if (found) onChangeWrongCourseFilter(found.id);
                    }}
                    options={wrongCourseOptions.map((opt) => ({
                      name: `${opt.label} (${opt.count})`,
                      abbr: opt.label.split('—')[0]?.trim(),
                    }))}
                    placeholder={`Tất cả ${courseTerm} (${wrongItems.length} câu)`}
                    searchPlaceholder={`Tìm ${courseTerm}...`}
                    hideAnonymous
                    allOptionLabel={`Tất cả ${courseTerm} (${wrongItems.length} câu)`}
                    triggerClassName="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white py-2 pl-3 pr-8 text-left text-xs font-semibold text-slate-800 outline-none transition focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 love:border-pink-200 love:bg-white love:text-rose-950"
                  />
                </div>
              )}

              {filteredWrongItems.length > 20 && (
                <div className="w-40 min-w-0">
                  <CustomSelect<'20' | '30' | 'all'>
                    value={wrongPracticeLimit}
                    onChange={onChangeWrongPracticeLimit}
                    size="sm"
                    ariaLabel="Số câu ôn lại"
                    options={[
                      { value: '20', label: 'Tối đa 20 câu' },
                      { value: '30', label: 'Tối đa 30 câu' },
                      { value: 'all', label: `Tất cả (${filteredWrongItems.length} câu)` },
                    ]}
                    triggerClassName="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 love:border-pink-200 love:bg-white love:text-rose-950"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative" ref={wrongPrintMenuRef}>
                <button
                  type="button"
                  disabled={wrongPracticePool.length === 0 || preparingWrongPrint}
                  onClick={onToggleWrongPrintMenu}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 shadow-xs transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {preparingWrongPrint ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Printer className="h-3.5 w-3.5" />
                  )}
                  {preparingWrongPrint ? 'Đang tải font in...' : 'In / Xuất PDF'}
                  {!preparingWrongPrint && <ChevronDown className="h-3.5 w-3.5 opacity-70" />}
                </button>

                {showWrongPrintMenu && (
                  <div className="absolute right-0 z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => onPrintWrongBank(false)}
                      className="flex w-full flex-col rounded-xl px-3 py-2 text-left transition hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                    >
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Chỉ đề câu hỏi ({wrongPracticePool.length} câu)
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Xuất phiếu ôn tập sạch để tự làm trên giấy / PDF
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onPrintWrongBank(true)}
                      className="mt-1 flex w-full flex-col rounded-xl px-3 py-2 text-left transition hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                    >
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Kèm đáp án &amp; hướng dẫn giải
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Ngắt trang riêng bảng đáp án và lời giải ở cuối
                      </span>
                    </button>
                    <div className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-[10px] leading-relaxed text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                      Mẹo: Bỏ chọn <strong>Headers and footers</strong> trong hộp thoại in trình duyệt để PDF không dính link URL.
                    </div>
                  </div>
                )}
              </div>

              {onCreateQuizFromWrongBank && (
                <button
                  type="button"
                  disabled={wrongPracticePool.length === 0}
                  onClick={onCreateQuizFromWrongBank}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-700 shadow-xs transition hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tạo bộ đề từ câu sai
                </button>
              )}

              <button
                type="button"
                disabled={flashcardWrongPool.length === 0}
                onClick={() => setFlashcardOpen(true)}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-violet-300 bg-violet-50 px-3.5 py-2.5 text-xs font-bold text-violet-700 shadow-xs transition hover:bg-violet-100 disabled:opacity-50 dark:border-violet-800/70 dark:bg-violet-950/40 dark:text-violet-200 dark:hover:bg-violet-900/50 love:border-pink-300 love:bg-pink-50 love:text-pink-700"
              >
                <Layers className="h-3.5 w-3.5" />
                Ôn nhanh Flashcard 3D ({flashcardWrongPool.length})
              </button>

              <button
                type="button"
                disabled={wrongPracticePool.length === 0}
                onClick={() => onStartPracticingWrong(wrongPracticePool)}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                Luyện lại {wrongPracticePool.length} câu hay sai
              </button>
            </div>
          </div>

          <SemanticRecommendPanel
            questionIds={wrongPracticePool.map((w) => w.question.id)}
            texts={wrongPracticePool.map((w) => w.question.content)}
            excludeQuizIds={Array.from(new Set(wrongPracticePool.map((w) => w.quizId)))}
            courseId={wrongCourseFilter !== 'all' ? wrongCourseFilter : null}
            limit={3}
          />

          {filteredWrongItems.map(({ question, quizTitle, quizId, courseCode, wrongCount }) => {
            const picked = revealedIds[question.id];
            const isTf = isTrueFalseQuestion(question);
            const isShort = isShortAnswerQuestion(question);
            const isTfRevealed = Boolean(revealedTfIds[question.id]);
            const isShortRevealed = Boolean(revealedShortIds[question.id]);
            const tfExpected = getNormalizedTrueFalseAnswers(question);
            return (
              <div
                key={question.id}
                className="hnue-glass-surface hnue-spotlight-card rounded-2xl border border-slate-200 bg-white/95 p-5 dark:border-slate-800 dark:bg-slate-900/95"
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    {courseCode && (
                      <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                        {courseCode}
                      </span>
                    )}
                    {isTf && (
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        Đúng/Sai {question.options.length} ý
                      </span>
                    )}
                    {isShort && (
                      <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                        Trả lời ngắn
                      </span>
                    )}
                    {typeof wrongCount === 'number' && wrongCount > 1 && (
                      <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                        Sai {wrongCount} lần
                      </span>
                    )}
                    <span className="font-bold text-amber-600 dark:text-amber-400">
                      Từ đề: {quizTitle}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void onMasteredWrongQuestion(question.id)}
                      className="inline-flex items-center gap-1 font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                      title="Đánh dấu đã thuộc và gỡ khỏi Ngân hàng câu sai (vẫn giữ lịch sử bài làm)"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Đã thuộc
                    </button>
                    <Link
                      to={`/quiz/${quizId}`}
                      className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      <RotateCcw className="h-3 w-3" /> Luyện lại trong đề
                    </Link>
                  </div>
                </div>

                <div className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
                  <MathChemRenderer content={question.content} />
                </div>

                {isShort ? (
                  <div className="space-y-2">
                    {isShortRevealed ? (
                      <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 px-3.5 py-2.5 text-sm font-bold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/35 dark:text-emerald-200">
                        Đáp án chuẩn:{' '}
                        <span className="font-mono text-base font-extrabold">
                          {formatShortAnswerKey(question, true)}
                        </span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onRevealShort(question.id)}
                        className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                      >
                        Xem đáp án Trả lời ngắn &amp; giải thích
                      </button>
                    )}
                  </div>
                ) : isTf ? (
                  <div className="space-y-2">
                    {question.options.map((opt, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm dark:border-slate-800 dark:bg-slate-950"
                      >
                        <div className="min-w-0 flex-1 leading-relaxed">
                          <strong className="mr-1.5">{getTrueFalseSubLabel(idx)})</strong>
                          <MathChemRenderer content={opt} inline />
                        </div>
                        {isTfRevealed && (
                          <span
                            className={`shrink-0 rounded-lg px-2.5 py-0.5 text-xs font-extrabold ${
                              tfExpected[idx]
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                            }`}
                          >
                            {tfExpected[idx] ? 'Đúng' : 'Sai'}
                          </span>
                        )}
                      </div>
                    ))}
                    {!isTfRevealed && (
                      <button
                        type="button"
                        onClick={() => onRevealTf(question.id)}
                        className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                      >
                        Xem đáp án Đúng/Sai &amp; giải thích
                      </button>
                    )}
                  </div>
                ) : (() => {
                  const optionsHaveVisual = hasVisualInQuestionOptions(question);
                  const useThreeColGrid =
                    (optionsHaveVisual && question.options.length === 3) ||
                    (shouldLockOptionShuffle(question) && question.options.length === 3);
                  return (
                  <div className={`grid grid-cols-1 gap-2 ${useThreeColGrid ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                    {question.options.map((opt, idx) => {
                      const optImgUrl = getOptionImageUrl(question, idx);
                      const isRevealed = picked !== undefined;
                      const isCorrect = idx === question.correct_index;
                      const isPicked = idx === picked;
                      let cls =
                        'border-slate-200 bg-slate-50 hover:border-indigo-400 dark:border-slate-800 dark:bg-slate-950';
                      if (isRevealed) {
                        if (isCorrect) {
                          cls = 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40';
                        } else if (isPicked) {
                          cls = 'border-rose-500 bg-rose-50 dark:bg-rose-950/40';
                        }
                      }
                      if (optionsHaveVisual) {
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => onRevealMcq(question.id, idx)}
                            className={`flex min-w-0 flex-col gap-1.5 rounded-xl border p-3 text-left text-sm leading-relaxed transition ${cls}`}
                          >
                            <div>
                              <strong>{String.fromCharCode(65 + idx)}.</strong>
                            </div>
                            <div className="flex w-full flex-1 items-center justify-center">
                              <OptionVisualContent
                                content={opt}
                                imageUrl={optImgUrl}
                                alt={`Lựa chọn ${String.fromCharCode(65 + idx)}`}
                              />
                            </div>
                          </button>
                        );
                      }
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => onRevealMcq(question.id, idx)}
                          className={`min-w-0 rounded-xl border p-3.5 text-left text-sm leading-relaxed transition ${cls}`}
                        >
                          <strong className="mr-1.5">{String.fromCharCode(65 + idx)}.</strong>
                          <MathChemRenderer content={opt} inline />
                        </button>
                      );
                    })}
                  </div>
                  );
                })()}

                {(isTf ? isTfRevealed : isShort ? isShortRevealed : picked !== undefined) &&
                  question.explanation && (
                    <div className="mt-3 rounded-xl bg-indigo-50/60 p-3.5 text-sm leading-relaxed text-slate-700 dark:bg-indigo-950/30 dark:text-slate-300">
                      <strong>Giải thích: </strong>
                      <MathChemRenderer content={question.explanation} />
                    </div>
                  )}
              </div>
            );
          })}
        </>
      )}

      <QuestionFlashcardModal
        open={flashcardOpen}
        items={flashcardWrongPool}
        onClose={() => setFlashcardOpen(false)}
        title="Ôn nhanh Flashcard 3D — Câu hay sai"
        emptyCourseLabel="Ngân hàng câu sai"
        rememberedButtonLabel="Đã nhớ / Bỏ khỏi hàng đợi ôn"
        notYetButtonLabel="Vẫn chưa chắc"
        onMarkRemembered={onMasteredWrongQuestion}
      />
    </div>
  );
};
