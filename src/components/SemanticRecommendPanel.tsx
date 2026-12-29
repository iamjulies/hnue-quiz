import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { parseQuizDescription } from '../lib/quizReferenceNote';
import { ArrowRight, BookOpen, Loader2, Sparkles } from 'lucide-react';
import { cfSemantic, type SemanticRecommendQuiz } from '../lib/cfDataApi';

interface SemanticRecommendPanelProps {
  questionIds: string[];
  texts: string[];
  excludeQuizIds?: string[];
  courseId?: string | null;
  limit?: number;
  disabled?: boolean;
}

export const SemanticRecommendPanel: React.FC<SemanticRecommendPanelProps> = ({
  questionIds,
  texts,
  excludeQuizIds = [],
  courseId = null,
  limit = 3,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<SemanticRecommendQuiz[]>([]);

  if (disabled || (questionIds.length === 0 && texts.length === 0)) return null;

  const handleFetch = async () => {
    setOpen(true);
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await cfSemantic.recommend({
        questionIds: questionIds.slice(0, 12),
        texts: texts.slice(0, 10),
        excludeQuizIds,
        courseId,
        limit,
      });
      setItems(Array.isArray(res.recommendations) ? res.recommendations : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể tải gợi ý lúc này.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-2xl border border-violet-200/80 bg-gradient-to-br from-violet-50/80 via-white to-indigo-50/70 p-4 shadow-2xs dark:border-violet-900/60 dark:from-violet-950/30 dark:via-slate-900 dark:to-indigo-950/25 love:border-pink-200 love:from-pink-50/80 love:to-rose-50/60">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-700 dark:bg-violet-900/60 dark:text-violet-300 love:bg-pink-100 love:text-pink-600">
            <Sparkles className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-xs font-extrabold text-slate-900 sm:text-sm dark:text-white">
              Gợi ý đề ôn bù lỗ hổng bằng AI
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              Tìm các bộ đề có câu hỏi tương đồng với những phần bạn hay sai để luyện bổ sung.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleFetch()}
          disabled={loading}
          className="hnue-spring-btn inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-violet-700 disabled:opacity-60 love:bg-pink-500 love:hover:bg-pink-600"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {open && items.length > 0 ? 'Cập nhật gợi ý' : '✨ Gợi ý đề ôn bù lỗ hổng'}
        </button>
      </div>

      {open && (
        <div className="mt-3">
          {loading ? (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-violet-200/70 bg-white/80 p-4 text-xs font-semibold text-violet-700 dark:border-violet-800/50 dark:bg-slate-950/60 dark:text-violet-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Đang quét lỗ hổng kiến thức &amp; đối chiếu kho đề Vectorize...
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
              {error}
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-violet-200 bg-white/80 px-3 py-3 text-center text-xs text-slate-500 dark:border-violet-800/60 dark:bg-slate-950/60 dark:text-slate-400">
              Chưa tìm thấy đề ôn bù phù hợp trong chỉ mục AI (hoặc các đề liên quan đều chính là đề bạn vừa làm).
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
              {items.map((qz) => {
                const pct = Math.max(1, Math.min(99, Math.round(qz.score * 100)));
                return (
                  <Link
                    key={qz.id}
                    to={`/quiz/${qz.id}`}
                    className="group flex flex-col justify-between gap-2 rounded-xl border border-violet-200/80 bg-white p-3 transition hover:-translate-y-0.5 hover:border-violet-400 hover:shadow-sm dark:border-violet-800/60 dark:bg-slate-950/80"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-1.5 text-[10px] font-bold">
                        <span className="inline-flex items-center gap-1 truncate text-slate-500 dark:text-slate-400">
                          <BookOpen className="h-3 w-3 shrink-0 text-violet-500" />
                          {qz.course_code || qz.course_name || 'Đề ôn tập'}
                        </span>
                        <span className="shrink-0 rounded-full bg-violet-100 px-1.5 py-0.5 font-extrabold text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                          {pct}% sát
                        </span>
                      </div>
                      <h4 className="line-clamp-2 text-xs font-extrabold text-slate-900 group-hover:text-violet-600 dark:text-white dark:group-hover:text-violet-400">
                        {qz.title}
                      </h4>
                      {(qz.matchedSnippet || parseQuizDescription(qz.description).cleanDescription) && (
                        <p className="line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                          {qz.matchedSnippet || parseQuizDescription(qz.description).cleanDescription}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-100 pt-1.5 text-[11px] font-bold dark:border-slate-800">
                      <span className="text-slate-500 dark:text-slate-400">
                        {qz.question_count} câu • {qz.time_limit_minutes}p
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-violet-600 dark:text-violet-400">
                        Ôn ngay <ArrowRight className="h-3 w-3" />
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
