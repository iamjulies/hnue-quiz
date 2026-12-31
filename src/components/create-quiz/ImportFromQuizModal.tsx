import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  FolderInput,
  Loader2,
  Search,
  Shuffle,
  Square,
  X,
} from 'lucide-react';
import { queryPublicWithFallback, supabase } from '../../lib/supabase';
import {
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
} from '../../lib/scoring';
import type { DraftQuestion, Question } from '../../types/database';
import { MathChemRenderer } from '../MathChemRenderer';

interface SourceQuizOption {
  id: string;
  title: string;
  share_code: string;
  author_id: string;
  visibility?: string;
  course?: { name: string; code: string } | null;
}

interface ImportFromQuizModalProps {
  open: boolean;
  currentQuizId?: string;
  userId?: string;
  onClose: () => void;
  onImportQuestions: (picked: DraftQuestion[]) => void;
}

function makeTempId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `imp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export const ImportFromQuizModal: React.FC<ImportFromQuizModalProps> = ({
  open,
  currentQuizId,
  userId,
  onClose,
  onImportQuestions,
}) => {
  const [quizzes, setQuizzes] = useState<SourceQuizOption[]>([]);
  const [loadingQuizzes, setLoadingQuizzes] = useState(false);
  const [quizzesError, setQuizzesError] = useState<string | null>(null);
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [search, setSearch] = useState('');
  const [selectedQuizId, setSelectedQuizId] = useState<string>('');
  const [sourceQuestions, setSourceQuestions] = useState<Question[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [questionsError, setQuestionsError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [randomCount, setRandomCount] = useState(5);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const loadQuizzes = async () => {
      setLoadingQuizzes(true);
      setQuizzesError(null);
      try {
        const selectCols =
          'id, title, share_code, author_id, visibility, course:courses(name, code)';
        const { data, error } =
          userId && scope === 'mine'
            ? await supabase
                .from('quizzes')
                .select(selectCols)
                .eq('author_id', userId)
                .order('created_at', { ascending: false })
                .limit(60)
            : await queryPublicWithFallback((client) =>
                client
                  .from('quizzes')
                  .select(selectCols)
                  .eq('visibility', 'public')
                  .order('created_at', { ascending: false })
                  .limit(60),
              );
        if (!active) return;
        if (error) {
          setQuizzes([]);
          setQuizzesError(error.message || 'Không thể tải danh sách bộ đề.');
        } else if (data) {
          const filtered = (data as unknown as SourceQuizOption[]).filter(
            (q) => q.id !== currentQuizId,
          );
          setQuizzes(filtered);
        }
      } catch (err) {
        if (active) {
          setQuizzes([]);
          setQuizzesError(
            err instanceof Error ? err.message : 'Không thể tải danh sách bộ đề.',
          );
        }
      } finally {
        if (active) setLoadingQuizzes(false);
      }
    };
    void loadQuizzes();
    return () => {
      active = false;
    };
  }, [open, scope, userId, currentQuizId]);

  useEffect(() => {
    if (!open || !selectedQuizId) {
      setSourceQuestions([]);
      setQuestionsError(null);
      setSelectedIds(new Set());
      return;
    }
    let active = true;
    const loadQuestions = async () => {
      setLoadingQuestions(true);
      setQuestionsError(null);
      try {
        const selectedMeta = quizzes.find((q) => q.id === selectedQuizId);
        const canUsePublicCache =
          selectedMeta?.visibility === 'public' &&
          (!userId || selectedMeta.author_id !== userId);
        const questionCols =
          'id, quiz_id, question_type, passage, content, options, option_images, option_image_prompts, correct_index, correct_indices, tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index';
        const legacyQuestionCols =
          'id, quiz_id, question_type, passage, content, options, correct_index, correct_indices, tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index';
        const runQuestions = (client: typeof supabase) =>
          client
            .from('questions')
            .select((client === supabase ? legacyQuestionCols : questionCols) as '*')
            .eq('quiz_id', selectedQuizId)
            .order('order_index', { ascending: true });
        const { data, error } = canUsePublicCache
          ? await queryPublicWithFallback(runQuestions)
          : await runQuestions(supabase);
        if (!active) return;
        if (error) {
          setSourceQuestions([]);
          setQuestionsError(error.message || 'Không thể tải danh sách câu hỏi.');
        } else if (data) {
          setSourceQuestions(data as Question[]);
          setSelectedIds(new Set());
        }
      } catch (err) {
        if (active) {
          setSourceQuestions([]);
          setQuestionsError(
            err instanceof Error ? err.message : 'Không thể tải danh sách câu hỏi.',
          );
        }
      } finally {
        if (active) setLoadingQuestions(false);
      }
    };
    void loadQuestions();
    return () => {
      active = false;
    };
  }, [open, selectedQuizId]);

  const filteredQuizzes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return quizzes;
    return quizzes.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.share_code || '').toLowerCase().includes(q) ||
        (item.course?.name || '').toLowerCase().includes(q),
    );
  }, [quizzes, search]);

  if (!open) return null;

  const toggleQuestion = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelectedIds(new Set(sourceQuestions.map((q) => q.id)));
  };

  const handleClearAll = () => {
    setSelectedIds(new Set());
  };

  const handlePickRandom = () => {
    if (sourceQuestions.length === 0) return;
    const count = Math.max(1, Math.min(randomCount, sourceQuestions.length));
    const shuffled = [...sourceQuestions];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    setSelectedIds(new Set(shuffled.slice(0, count).map((q) => q.id)));
  };

  const handleConfirmImport = () => {
    const picked = sourceQuestions
      .filter((q) => selectedIds.has(q.id))
      .map<DraftQuestion>((q) => ({
        tempId: makeTempId(),
        question_type: q.question_type || 'mcq',
        passage: q.passage || '',
        content: q.content,
        options: Array.isArray(q.options) ? [...q.options] : [],
        ...(Array.isArray(q.option_images) && q.option_images.some(Boolean)
          ? { option_images: [...q.option_images] }
          : {}),
        ...(Array.isArray(q.option_image_prompts) && q.option_image_prompts.some(Boolean)
          ? { option_image_prompts: [...q.option_image_prompts] }
          : {}),
        correct_index: q.correct_index ?? 0,
        ...(q.question_type === 'multi_select'
          ? { correct_indices: getNormalizedCorrectIndices(q) }
          : {}),
        ...(q.question_type === 'dropdown_match'
          ? { match_items: getNormalizedMatchItems(q).map((m) => ({ ...m, choices: [...m.choices] })) }
          : {}),
        tf_answers: getNormalizedTrueFalseAnswers(q),
        short_answers: getNormalizedShortAnswers(q),
        explanation: q.explanation || '',
        difficulty: q.difficulty || 'medium',
        image_url: q.image_url ?? null,
      }));

    if (picked.length === 0) return;
    onImportQuestions(picked);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div>
            <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
              <FolderInput className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              Lấy câu hỏi từ bộ đề có sẵn
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Chọn bộ đề nguồn rồi tick từng câu hoặc bốc ngẫu nhiên để thêm nhanh vào đề đang soạn.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 divide-y divide-slate-100 overflow-hidden md:grid-cols-12 md:divide-x md:divide-y-0 dark:divide-slate-800">
          {/* Cột trái: Danh sách đề nguồn */}
          <div className="flex min-h-0 flex-col p-4 md:col-span-5">
            <div className="mb-3 flex gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-bold dark:bg-slate-950">
              <button
                type="button"
                onClick={() => {
                  setScope('mine');
                  setSelectedQuizId('');
                }}
                className={`flex-1 rounded-lg px-2.5 py-1.5 transition ${
                  scope === 'mine'
                    ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                Đề của tôi
              </button>
              <button
                type="button"
                onClick={() => {
                  setScope('all');
                  setSelectedQuizId('');
                }}
                className={`flex-1 rounded-lg px-2.5 py-1.5 transition ${
                  scope === 'all'
                    ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-800 dark:text-indigo-300'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                Đề công khai
              </button>
            </div>

            <div className="relative mb-3">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm tên đề, mã đề, môn..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-8 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
              />
            </div>

            <div className="min-h-[160px] flex-1 space-y-1.5 overflow-y-auto pr-1">
              {loadingQuizzes ? (
                <div className="flex items-center justify-center py-8 text-xs text-slate-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Đang tải bộ đề...
                </div>
              ) : quizzesError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-3 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                  {quizzesError}
                </div>
              ) : filteredQuizzes.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">
                  Không tìm thấy bộ đề phù hợp.
                </p>
              ) : (
                filteredQuizzes.map((qz) => {
                  const active = selectedQuizId === qz.id;
                  return (
                    <button
                      key={qz.id}
                      type="button"
                      onClick={() => setSelectedQuizId(qz.id)}
                      className={`w-full rounded-xl border p-2.5 text-left transition ${
                        active
                          ? 'border-indigo-500 bg-indigo-50/80 dark:border-indigo-600 dark:bg-indigo-950/50'
                          : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                          {qz.title}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] font-bold text-slate-400">
                          #{qz.share_code}
                        </span>
                      </div>
                      {qz.course?.name && (
                        <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {qz.course.name}
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Cột phải: Câu hỏi trong đề đã chọn */}
          <div className="flex min-h-0 flex-col p-4 md:col-span-7">
            {!selectedQuizId ? (
              <div className="flex flex-1 items-center justify-center text-center text-xs text-slate-400">
                Chọn một bộ đề ở cột bên trái để xem và chọn câu hỏi.
              </div>
            ) : loadingQuestions ? (
              <div className="flex flex-1 items-center justify-center text-xs text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Đang tải câu hỏi...
              </div>
            ) : questionsError ? (
              <div className="flex flex-1 items-center justify-center p-4">
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
                  {questionsError}
                </div>
              </div>
            ) : (
              <>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSelectAll}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Chọn tất cả ({sourceQuestions.length})
                    </button>
                    <button
                      type="button"
                      onClick={handleClearAll}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400"
                    >
                      Bỏ chọn
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, sourceQuestions.length)}
                      value={randomCount}
                      onChange={(e) => setRandomCount(Number(e.target.value) || 1)}
                      className="w-14 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-center text-xs font-bold dark:border-slate-700 dark:bg-slate-950"
                    />
                    <button
                      type="button"
                      onClick={handlePickRandom}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                    >
                      <Shuffle className="h-3 w-3" /> Chọn ngẫu nhiên
                    </button>
                  </div>
                </div>

                <div className="min-h-[200px] flex-1 space-y-2 overflow-y-auto pr-1">
                  {sourceQuestions.map((q, idx) => {
                    const checked = selectedIds.has(q.id);
                    const typeLabel =
                      q.question_type === 'true_false'
                        ? `Đ/S (${Array.isArray(q.options) ? q.options.length : 4} ý)`
                        : q.question_type === 'short_answer'
                          ? 'TLN'
                          : q.question_type === 'multi_select'
                            ? 'Chọn nhiều'
                            : q.question_type === 'dropdown_match'
                              ? `Dropdown (${Array.isArray(q.match_items) ? q.match_items.length : 0} mục)`
                              : 'MCQ';
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => toggleQuestion(q.id)}
                        className={`flex w-full items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                          checked
                            ? 'border-indigo-500 bg-indigo-50/60 dark:border-indigo-700 dark:bg-indigo-950/30'
                            : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900'
                        }`}
                      >
                        <span className="mt-0.5 shrink-0 text-indigo-600 dark:text-indigo-400">
                          {checked ? (
                            <CheckSquare className="h-4 w-4" />
                          ) : (
                            <Square className="h-4 w-4 text-slate-400" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1 text-xs">
                          <div className="flex items-center gap-1.5">
                            <span className="font-extrabold text-indigo-700 dark:text-indigo-300">
                              Câu {idx + 1}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {typeLabel}
                            </span>
                          </div>
                          <div className="line-clamp-2 text-slate-700 dark:text-slate-200">
                            <MathChemRenderer content={q.content} inline />
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <span className="text-xs font-semibold text-slate-500">
            Đã chọn <strong className="text-indigo-600 dark:text-indigo-400">{selectedIds.size}</strong> câu hỏi
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={handleConfirmImport}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              <FolderInput className="h-3.5 w-3.5" />
              Thêm {selectedIds.size} câu vào đề
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
