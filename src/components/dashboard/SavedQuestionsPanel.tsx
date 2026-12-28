import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  Eye,
  EyeOff,
  Loader2,
  Play,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { getCourseColor } from '../../lib/courseColors';
import { printWithKatexReady } from '../../lib/print';
import type { BookmarkedQuestionItem } from '../../lib/questionBookmarks';
import {
  formatShortAnswerKey,
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
  getTrueFalseSubLabel,
  isDropdownMatchQuestion,
  isMultiSelectQuestion,
  isShortAnswerQuestion,
  isTrueFalseQuestion,
} from '../../lib/scoring';
import { normalizeVietnamese } from '../../lib/vietnamese';
import { MathChemRenderer } from '../MathChemRenderer';
import { SearchableCombobox } from '../SearchableCombobox';
import { WrongBankPractice } from '../WrongBankPractice';
import { SavedFlashcardModal } from './SavedFlashcardModal';

interface SavedQuestionsPanelProps {
  items: BookmarkedQuestionItem[];
  onRemoveBookmark: (questionId: string, quizId: string) => Promise<void> | void;
  courseTerm?: string;
}

export const SavedQuestionsPanel: React.FC<SavedQuestionsPanelProps> = ({
  items,
  onRemoveBookmark,
  courseTerm = 'học phần',
}) => {
  const [courseFilter, setCourseFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [revealedMap, setRevealedMap] = useState<Record<string, boolean>>({});
  const [practicing, setPracticing] = useState(false);
  const [flashcardOpen, setFlashcardOpen] = useState(false);
  const [printWithAnswers, setPrintWithAnswers] = useState(true);
  const [preparingPrint, setPreparingPrint] = useState(false);

  const courseOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string }>();
    for (const item of items) {
      const key = item.courseId || 'general';
      if (!map.has(key)) {
        map.set(key, {
          id: key,
          label: item.courseName
            ? `${item.courseCode ? `${item.courseCode} — ` : ''}${item.courseName}`
            : 'Học phần chung',
        });
      }
    }
    return Array.from(map.values());
  }, [items]);

  const filteredItems = useMemo(() => {
    const qNorm = normalizeVietnamese(search);
    return items.filter((item) => {
      const key = item.courseId || 'general';
      if (courseFilter !== 'all' && key !== courseFilter) return false;
      if (!qNorm) return true;
      return normalizeVietnamese(
        `${item.question.content} ${item.question.explanation || ''} ${item.quizTitle} ${item.courseName || ''}`,
      ).includes(qNorm);
    });
  }, [items, courseFilter, search]);

  const allRevealed =
    filteredItems.length > 0 &&
    filteredItems.every((item) => Boolean(revealedMap[item.question.id]));

  const handleToggleAll = () => {
    if (allRevealed) {
      setRevealedMap({});
      return;
    }
    const next: Record<string, boolean> = {};
    filteredItems.forEach((item) => {
      next[item.question.id] = true;
    });
    setRevealedMap(next);
  };

  const handlePrint = async () => {
    if (filteredItems.length === 0 || preparingPrint) return;
    await printWithKatexReady({
      fileTitle: 'HNUE Quiz - Cau hoi hoc thuoc',
      printMode: 'wrong-bank',
      onBefore: () => setPreparingPrint(true),
      onAfter: () => setPreparingPrint(false),
    });
  };

  if (practicing && filteredItems.length > 0) {
    return (
      <WrongBankPractice
        items={filteredItems.map((it) => ({
          question: it.question,
          quizTitle: it.quizTitle,
          quizId: it.quizId,
          courseCode: it.courseCode,
          courseName: it.courseName,
        }))}
        onMastered={() => {
          // Không tự xóa khỏi danh sách học thuộc khi trả lời đúng
        }}
        onClose={() => setPracticing(false)}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm nhanh trong câu hỏi học thuộc..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-8 pl-9 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="min-w-0 sm:w-64">
            <SearchableCombobox
              value={(() => {
                if (courseFilter === 'all') return '';
                const found = courseOptions.find((c) => c.id === courseFilter);
                return found ? found.label : '';
              })()}
              onChange={(label) => {
                if (!label) {
                  setCourseFilter('all');
                  return;
                }
                const found = courseOptions.find((c) => c.label === label);
                if (found) setCourseFilter(found.id);
              }}
              options={courseOptions.map((c) => ({
                name: c.label,
                abbr: c.label.split('—')[0]?.trim(),
              }))}
              placeholder={`Tất cả ${courseTerm} (${items.length})`}
              searchPlaceholder={`Tìm ${courseTerm}...`}
              hideAnonymous
              allOptionLabel={`Tất cả ${courseTerm} (${items.length})`}
              triggerClassName="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 py-2 pl-3 pr-8 text-left text-xs font-semibold text-slate-800 outline-none transition focus:border-indigo-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 love:border-pink-200 love:bg-white love:text-rose-950"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={filteredItems.length === 0}
              onClick={handleToggleAll}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              {allRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {allRevealed ? 'Ẩn tất cả đáp án' : 'Hiện tất cả đáp án'}
            </button>

            <button
              type="button"
              disabled={filteredItems.length === 0}
              onClick={() => setPracticing(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" /> Luyện tập ({filteredItems.length} câu)
            </button>

            <button
              type="button"
              disabled={filteredItems.length === 0}
              onClick={() => setFlashcardOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-1.5 text-xs font-bold text-amber-800 shadow-xs transition hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200 dark:hover:bg-amber-900/60"
            >
              🃏 Học Flashcard ({filteredItems.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={printWithAnswers}
                onChange={(e) => setPrintWithAnswers(e.target.checked)}
                className="rounded text-indigo-600"
              />
              In kèm đáp án
            </label>
            <button
              type="button"
              disabled={filteredItems.length === 0 || preparingPrint}
              onClick={() => void handlePrint()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {preparingPrint ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Printer className="h-3.5 w-3.5" />
              )}
              In PDF
            </button>
          </div>
        </div>
      </div>

      {/* Flashcard List */}
      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          <Bookmark className="mx-auto mb-2 h-8 w-8 text-indigo-400" />
          Chưa có câu hỏi học thuộc nào. Hãy bấm nút <strong>Lưu câu</strong> khi ôn tập hoặc xem lại bài làm để gom vào đây!
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item, idx) => {
            const q = item.question;
            const isRevealed = Boolean(revealedMap[q.id]);
            const isTf = isTrueFalseQuestion(q);
            const isShort = isShortAnswerQuestion(q);
            const isMulti = isMultiSelectQuestion(q);
            const isDropdown = isDropdownMatchQuestion(q);
            const tfAns = isTf ? getNormalizedTrueFalseAnswers(q) : [];
            const shortAns = isShort ? getNormalizedShortAnswers(q) : [];
            const multiAns = isMulti ? new Set(getNormalizedCorrectIndices(q)) : new Set<number>();
            const matchItems = isDropdown ? getNormalizedMatchItems(q) : [];

            return (
              <div
                key={q.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="rounded-lg bg-indigo-50 px-2 py-0.5 font-extrabold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                      Câu {idx + 1}
                    </span>
                    {item.courseName && (
                      <span
                        className={`rounded-md px-2 py-0.5 font-bold ${
                          getCourseColor(item.courseCode, item.courseCategory).badge
                        }`}
                      >
                        {item.courseCode || item.courseName}
                      </span>
                    )}
                    <span className="text-slate-400">• {item.quizTitle}</span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedMap((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                      }
                      className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1 text-xs font-bold transition ${
                        isRevealed
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300'
                      }`}
                    >
                      {isRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      {isRevealed ? 'Ẩn đáp án' : 'Lật đáp án'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onRemoveBookmark(q.id, item.quizId)}
                      title="Bỏ lưu câu hỏi này"
                      className="rounded-xl border border-slate-200 p-1.5 text-slate-400 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {q.passage?.trim() && (
                  <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                    <MathChemRenderer content={q.passage} />
                  </div>
                )}

                <div className="text-sm font-semibold leading-relaxed text-slate-900 dark:text-white">
                  <MathChemRenderer content={q.content} />
                </div>

                {isDropdown ? (
                  <div className="mt-3 space-y-1.5">
                    {matchItems.map((item, mIdx) => (
                      <div
                        key={mIdx}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                      >
                        <div className="min-w-0 flex-1 font-medium">
                          <MathChemRenderer content={item.label} inline />
                        </div>
                        <span className="shrink-0 rounded-lg bg-emerald-100 px-2 py-0.5 text-[11px] font-extrabold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                          {isRevealed ? `✓ ${item.answer}` : `▾ ${item.choices.length} lựa chọn`}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : isMulti ? (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {q.options.map((opt, oIdx) => {
                      const isCorrect = isRevealed && multiAns.has(oIdx);
                      return (
                        <div
                          key={oIdx}
                          className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                            isCorrect
                              ? 'border-emerald-500 bg-emerald-50/70 font-semibold text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-100'
                              : 'border-slate-200 bg-slate-50/60 text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200'
                          }`}
                        >
                          <span className="mt-0.5 font-mono text-xs">{isCorrect ? '☑' : '☐'}</span>
                          <div className="min-w-0 flex-1">
                            <strong className="mr-1.5">{String.fromCharCode(65 + oIdx)}.</strong>
                            <MathChemRenderer content={opt} inline />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : isShort ? (
                  isRevealed && (
                    <div className="mt-3 rounded-xl border border-emerald-400 bg-emerald-50/70 p-3 text-sm dark:border-emerald-700 dark:bg-emerald-950/30">
                      <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                        Đáp số chuẩn:{' '}
                      </span>
                      <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                        {formatShortAnswerKey(q) || shortAns.join(' / ')}
                      </span>
                    </div>
                  )
                ) : isTf ? (
                  <div className="mt-3 space-y-1.5">
                    {q.options.map((opt, oIdx) => {
                      const isTrue = tfAns[oIdx];
                      return (
                        <div
                          key={oIdx}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                        >
                          <div className="min-w-0 flex-1 leading-relaxed">
                            <strong className="mr-1.5">{getTrueFalseSubLabel(oIdx)})</strong>
                            <MathChemRenderer content={opt} inline />
                          </div>
                          {isRevealed && (
                            <span
                              className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-extrabold ${
                                isTrue
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                              }`}
                            >
                              {isTrue ? 'Đúng' : 'Sai'}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {q.options.map((opt, oIdx) => {
                      const isCorrect = isRevealed && q.correct_index === oIdx;
                      return (
                        <div
                          key={oIdx}
                          className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                            isCorrect
                              ? 'border-emerald-500 bg-emerald-50/70 font-semibold text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-100'
                              : 'border-slate-200 bg-slate-50/60 text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200'
                          }`}
                        >
                          <strong className="mr-1.5">{String.fromCharCode(65 + oIdx)}.</strong>
                          <MathChemRenderer content={opt} inline />
                        </div>
                      );
                    })}
                  </div>
                )}

                {isRevealed && q.explanation && (
                  <div className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                    <strong className="text-slate-800 dark:text-slate-100">Giải thích: </strong>
                    <MathChemRenderer content={q.explanation} inline />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Off-screen Printable PDF sheet */}
      {filteredItems.length > 0 && (
        <div
          className={`print-note-sheet ${
            preparingPrint
              ? 'fixed top-0 -left-[9999px] opacity-0 pointer-events-none print:static print:left-0 print:opacity-100 print:block'
              : 'hidden print:block'
          }`}
        >
          <header className="mb-5 border-b-2 border-black pb-3">
            <div className="flex items-center justify-between text-xs font-bold uppercase">
              <span>HNUE QUIZ • ÔN THI CỘNG ĐỒNG</span>
              <span>CÂU HỎI HỌC THUỘC ({filteredItems.length} CÂU)</span>
            </div>
            <h1 className="mt-1 text-lg font-bold">
              Tổng hợp câu hỏi đã lưu để học thuộc
            </h1>
          </header>

          <div className="space-y-4">
            {filteredItems.map((item, idx) => {
              const q = item.question;
              const isTf = isTrueFalseQuestion(q);
              const isShort = isShortAnswerQuestion(q);
              const isMulti = isMultiSelectQuestion(q);
              const isDropdown = isDropdownMatchQuestion(q);
              const tfAns = isTf ? getNormalizedTrueFalseAnswers(q) : [];
              const shortAns = isShort ? getNormalizedShortAnswers(q) : [];
              const multiAns = isMulti ? new Set(getNormalizedCorrectIndices(q)) : new Set<number>();
              const matchItems = isDropdown ? getNormalizedMatchItems(q) : [];
              return (
                <div key={q.id} className="border-b border-slate-300 pb-3 print:break-inside-avoid">
                  <div className="font-bold">
                    Câu {idx + 1}: <MathChemRenderer content={q.content} inline />
                  </div>
                  {isDropdown ? (
                    <div className="mt-1 space-y-0.5 pl-3 text-sm">
                      {matchItems.map((item, mIdx) => (
                        <div key={mIdx}>
                          <MathChemRenderer content={item.label} inline /> ={' '}
                          <strong>{printWithAnswers ? item.answer : '______'}</strong>
                        </div>
                      ))}
                    </div>
                  ) : isMulti ? (
                    <div className="mt-1 grid grid-cols-2 gap-1 pl-3 text-sm">
                      {q.options.map((opt, oIdx) => (
                        <div key={oIdx}>
                          ☐ <strong>{String.fromCharCode(65 + oIdx)}.</strong>{' '}
                          <MathChemRenderer content={opt} inline />
                          {printWithAnswers && multiAns.has(oIdx) && (
                            <span className="ml-1 font-bold">✓</span>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : isShort ? (
                    <div className="mt-1 text-sm">
                      Đáp số:{' '}
                      <strong>
                        {printWithAnswers
                          ? formatShortAnswerKey(q) || shortAns.join(' / ')
                          : '________'}
                      </strong>
                    </div>
                  ) : isTf ? (
                    <div className="mt-1 space-y-0.5 pl-3 text-sm">
                      {q.options.map((opt, oIdx) => (
                        <div key={oIdx}>
                          <strong>{getTrueFalseSubLabel(oIdx)})</strong>{' '}
                          <MathChemRenderer content={opt} inline />
                          {printWithAnswers && (
                            <span className="ml-2 font-bold">
                              [{tfAns[oIdx] ? 'Đúng' : 'Sai'}]
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-1 grid grid-cols-2 gap-1 pl-3 text-sm">
                      {q.options.map((opt, oIdx) => (
                        <div key={oIdx}>
                          <strong>{String.fromCharCode(65 + oIdx)}.</strong>{' '}
                          <MathChemRenderer content={opt} inline />
                          {printWithAnswers && q.correct_index === oIdx && (
                            <span className="ml-1 font-bold">✓</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {printWithAnswers && q.explanation && (
                    <div className="mt-1 text-xs italic">
                      Giải thích: <MathChemRenderer content={q.explanation} inline />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <SavedFlashcardModal
        open={flashcardOpen}
        items={filteredItems}
        onClose={() => setFlashcardOpen(false)}
      />
    </div>
  );
};
