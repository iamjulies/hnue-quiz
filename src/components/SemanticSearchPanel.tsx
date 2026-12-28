import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  FileText,
  HelpCircle,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { cfSemantic, type SemanticSearchHit } from '../lib/cfDataApi';

export function useSemanticSearch(
  query: string,
  enabled: boolean,
  type: 'all' | 'quiz' | 'note' | 'question' = 'all',
  topK = 12,
) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SemanticSearchHit[]>([]);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      setError(null);
      return;
    }
    const clean = query.trim();
    if (clean.length < 3) {
      setLoading(false);
      setError(null);
      setResults([]);
      setUnavailable(false);
      return;
    }

    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const timer = window.setTimeout(() => {
      void cfSemantic
        .search(clean, type, topK, controller.signal)
        .then((res) => {
          if (!active) return;
          setResults(Array.isArray(res.results) ? res.results : []);
          setUnavailable(Boolean(res.unavailable));
          setLoading(false);
        })
        .catch((err) => {
          if (!active) return;
          if (err instanceof Error && err.name === 'AbortError') return;
          setError(err instanceof Error ? err.message : 'Lỗi tìm kiếm AI.');
          setLoading(false);
        });
    }, 420);

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, query, topK, type]);

  return { loading, error, results, unavailable };
}

interface SemanticSearchPanelProps {
  query: string;
  loading: boolean;
  error: string | null;
  results: SemanticSearchHit[];
  unavailable?: boolean;
  onSelectNote?: (noteId: string) => void;
  onDisableAiSearch?: () => void;
}

export const SemanticSearchPanel: React.FC<SemanticSearchPanelProps> = ({
  query,
  loading,
  error,
  results,
  unavailable,
  onSelectNote,
  onDisableAiSearch,
}) => {
  const trimmed = query.trim();

  if (trimmed.length < 3) {
    return (
      <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/60 p-5 text-center text-xs text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200">
        <Sparkles className="mx-auto mb-1.5 h-5 w-5 text-indigo-500" />
        Nhập ít nhất <strong>3 ký tự</strong> mô tả ý tưởng hoặc khái niệm cần tìm (VD:{' '}
        <em>“nguyên lý chuyển dịch cân bằng Le Chatelier”</em>) để AI tìm theo ngữ nghĩa.
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-indigo-200/80 bg-white/95 p-8 text-sm font-semibold text-indigo-700 dark:border-indigo-900/60 dark:bg-slate-900/95 dark:text-indigo-300">
        <Loader2 className="h-4 w-4 animate-spin" />
        AI đang phân tích ngữ nghĩa cho “{trimmed}”...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-5 text-center text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
        Không thể tìm theo ý AI lúc này: {error}
      </div>
    );
  }

  if (unavailable) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-5 text-center text-xs font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
        Tìm kiếm ngữ nghĩa AI chưa được kích hoạt trên máy chủ. Admin cần đồng bộ Vectorize trước.
      </div>
    );
  }

  if (results.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-indigo-300 bg-white/95 p-8 text-center dark:border-indigo-800/70 dark:bg-slate-900/95">
        <Sparkles className="mx-auto mb-2 h-6 w-6 text-indigo-400" />
        <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
          Chưa tìm thấy nội dung khớp ngữ nghĩa với “{trimmed}”
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Thử diễn đạt ngắn gọn hơn bằng khái niệm cốt lõi hoặc tắt tìm AI để duyệt theo từ khóa.
        </p>
        {onDisableAiSearch && (
          <button
            type="button"
            onClick={onDisableAiSearch}
            className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Quay lại tìm từ khóa thường
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-xs">
        <span className="inline-flex items-center gap-1.5 font-extrabold text-indigo-700 dark:text-indigo-300">
          <Sparkles className="h-3.5 w-3.5" />
          Tìm thấy {results.length} kết quả khớp theo ý nghĩa cho “{trimmed}”
        </span>
        {onDisableAiSearch && (
          <button
            type="button"
            onClick={onDisableAiSearch}
            className="font-semibold text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline dark:text-slate-400 dark:hover:text-slate-200"
          >
            Về tìm từ khóa
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {results.map((hit) => {
          const pct = Math.max(1, Math.min(99, Math.round(hit.score * 100)));
          const isNote = hit.kind === 'note';
          const isQuestion = hit.kind === 'question';
          const toUrl = isNote
            ? `/notes/${hit.noteId || hit.id}`
            : `/quiz/${hit.quizId || hit.id}`;

          const kindBadge = isNote ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
              <FileText className="h-3 w-3" /> Lý thuyết
            </span>
          ) : isQuestion ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
              <HelpCircle className="h-3 w-3" /> Câu hỏi khớp
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300">
              <BookOpen className="h-3 w-3" /> Bộ đề
            </span>
          );

          const cardInner = (
            <div className="flex h-full flex-col justify-between gap-2.5">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {kindBadge}
                    {(hit.courseCode || hit.courseName) && (
                      <span className="max-w-[190px] truncate rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {hit.courseCode ? `${hit.courseCode} • ` : ''}
                        {hit.courseName || ''}
                      </span>
                    )}
                  </div>
                  <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-extrabold text-violet-700 dark:bg-violet-950/70 dark:text-violet-300">
                    {pct}% khớp
                  </span>
                </div>

                <h3 className="line-clamp-2 text-sm font-extrabold text-slate-900 group-hover:text-indigo-600 dark:text-white dark:group-hover:text-indigo-400">
                  {hit.title}
                </h3>

                {hit.snippet && (
                  <p className="line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {hit.snippet}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <span>
                  {!isNote && typeof hit.questionCount === 'number' && hit.questionCount > 0
                    ? `${hit.questionCount} câu${hit.timeLimitMinutes ? ` • ${hit.timeLimitMinutes}p` : ''}`
                    : isNote
                      ? 'Tóm tắt học phần'
                      : 'Khớp nội dung'}
                </span>
                <span className="inline-flex items-center gap-1 font-bold text-indigo-600 dark:text-indigo-400">
                  {isNote ? 'Đọc ngay' : 'Mở đề'}
                  <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
                </span>
              </div>
            </div>
          );

          if (isNote && onSelectNote) {
            return (
              <button
                key={`${hit.kind}-${hit.id}`}
                type="button"
                onClick={() => onSelectNote(hit.noteId || hit.id)}
                className="hnue-glass-card hnue-spotlight-card group rounded-2xl border border-indigo-200/80 bg-white/95 p-4 text-left transition hover:border-indigo-400 dark:border-indigo-900/60 dark:bg-slate-900/95"
              >
                {cardInner}
              </button>
            );
          }

          return (
            <Link
              key={`${hit.kind}-${hit.id}`}
              to={toUrl}
              className="hnue-glass-card hnue-spotlight-card group rounded-2xl border border-indigo-200/80 bg-white/95 p-4 transition hover:border-indigo-400 dark:border-indigo-900/60 dark:bg-slate-900/95"
            >
              {cardInner}
            </Link>
          );
        })}
      </div>
    </div>
  );
};
