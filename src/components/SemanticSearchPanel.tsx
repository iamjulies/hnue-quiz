import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import {
  Atom,
  BookOpen,
  Bookmark,
  Check,
  Clock,
  Copy,
  Eye,
  FileText,
  FlaskConical,
  HelpCircle,
  Loader2,
  Sparkles,
  Star,
  Swords,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import {
  BOOKMARKS_CHANGED_EVENT,
  fetchBookmarkIds,
  toggleQuizBookmark,
} from '../lib/bookmarks';
import { cfArena, cfSemantic, type SemanticSearchHit } from '../lib/cfDataApi';
import { getCourseColor } from '../lib/courseColors';
import { formatGradeLevelLabel, matchesStudyTrackCourse, useStudyTrack } from '../lib/studyTrack';
import { parseQuizDescription } from '../lib/quizReferenceNote';
import { hasSvgInQuestionOptions } from '../lib/scoring';
import type { Difficulty } from '../types/database';
import { CourseArtwork } from './CourseArtwork';
import { MathChemRenderer } from './MathChemRenderer';
import { QuizDifficultyBadge } from './QuizDifficultyBadge';

export function useSemanticSearch(
  query: string,
  enabled: boolean,
  type: 'all' | 'quiz' | 'note' | 'question' = 'all',
  topK = 12,
) {
  const { studyTrack } = useStudyTrack();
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
        .search(clean, type, topK, controller.signal, studyTrack)
        .then((res) => {
          if (!active) return;
          const raw = Array.isArray(res.results) ? res.results : [];
          setResults(
            raw.filter((hit) =>
              matchesStudyTrackCourse({ code: hit.courseCode }, studyTrack),
            ),
          );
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
  }, [enabled, query, topK, type, studyTrack]);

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
  const { user } = useAuth();
  const navigate = useNavigate();
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(() => new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [previewHit, setPreviewHit] = useState<SemanticSearchHit | null>(null);
  const [startingArena, setStartingArena] = useState(false);

  const handleOpenArenaFromHit = async (quizId: string) => {
    if (startingArena) return;
    if (!user?.id) {
      setPreviewHit(null);
      navigate(`/login?redirect=${encodeURIComponent(`/arena?createQuizId=${quizId}`)}`);
      return;
    }
    setStartingArena(true);
    try {
      const res = await cfArena.createRoom({ quizId, mode: 'kahoot' });
      setPreviewHit(null);
      navigate(`/arena/${res.roomCode}`);
    } catch {
      setPreviewHit(null);
      navigate(`/arena?createQuizId=${quizId}`);
    } finally {
      setStartingArena(false);
    }
  };

  useEffect(() => {
    let active = true;
    const syncBookmarks = () => {
      void fetchBookmarkIds(user?.id ?? null).then((ids) => {
        if (active) setBookmarkedIds(new Set(ids));
      });
    };
    syncBookmarks();
    window.addEventListener(BOOKMARKS_CHANGED_EVENT, syncBookmarks);
    return () => {
      active = false;
      window.removeEventListener(BOOKMARKS_CHANGED_EVENT, syncBookmarks);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!previewHit) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewHit(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [previewHit]);

  const handleCopyShareCode = async (e: React.MouseEvent, code: string, key: string) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(code);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleToggleBookmark = async (e: React.MouseEvent, quizId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const currentlyBookmarked = bookmarkedIds.has(quizId);
    const nextBookmarked = await toggleQuizBookmark(
      quizId,
      currentlyBookmarked,
      user?.id ?? null,
    );
    setBookmarkedIds((prev) => {
      const next = new Set(prev);
      if (nextBookmarked) next.add(quizId);
      else next.delete(quizId);
      return next;
    });
  };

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

      <div className={`grid grid-cols-1 gap-4${onSelectNote ? '' : ' md:grid-cols-2'}`}>
        {results.map((hit) => {
          const hitKey = `${hit.kind}-${hit.id}`;
          const pct = Math.max(1, Math.min(99, Math.round(hit.score * 100)));
          const isNote = hit.kind === 'note';
          const isQuestion = hit.kind === 'question';
          const targetQuizId = hit.quizId || hit.id;
          const isBookmarked = !isNote && bookmarkedIds.has(targetQuizId);
          const copied = copiedKey === hitKey;
          const courseBadgeCls = getCourseColor(
            hit.courseCode ?? undefined,
            hit.courseCategory ?? undefined,
          ).badge;

          const kindBadge = isNote ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
              <FileText className="h-3 w-3 shrink-0" /> Lý thuyết
            </span>
          ) : isQuestion ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
              <HelpCircle className="h-3 w-3 shrink-0" /> Câu hỏi khớp
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-100 px-2 py-0.5 text-[11px] font-bold text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300">
              <BookOpen className="h-3 w-3 shrink-0" /> Bộ đề
            </span>
          );

          return (
            <article
              key={hitKey}
              onClick={() => {
                if (isNote && onSelectNote) {
                  onSelectNote(hit.noteId || hit.id);
                } else {
                  setPreviewHit(hit);
                }
              }}
              className="hnue-glass-card hnue-spotlight-card group relative flex cursor-pointer flex-col justify-between rounded-2xl border border-white/75 bg-white/88 p-5 transition-all hover:border-indigo-300/80 dark:border-white/10 dark:bg-slate-900/80 dark:hover:border-indigo-500/40 love:border-pink-200/80 love:bg-[#fffbfc]/92"
            >
              <div className="flex-1">
                {/* Top metadata badges row */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    {hit.courseName && (
                      <span className={`max-w-[200px] truncate rounded-lg px-2.5 py-0.5 text-[11px] font-semibold ${courseBadgeCls}`}>
                        {hit.courseName}
                      </span>
                    )}
                    {kindBadge}
                    {formatGradeLevelLabel(hit.gradeLevel, true) && (
                      <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
                        {formatGradeLevelLabel(hit.gradeLevel, true)}
                      </span>
                    )}
                    <span className="rounded-lg bg-violet-100 px-2 py-0.5 text-[11px] font-extrabold text-violet-700 dark:bg-violet-950/70 dark:text-violet-300">
                      {pct}% khớp
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {hit.shareCode && (
                      <button
                        type="button"
                        onClick={(e) => void handleCopyShareCode(e, hit.shareCode!, hitKey)}
                        title={copied ? 'Đã sao chép mã đề!' : 'Bấm để sao chép mã đề'}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums transition ${
                          copied
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                            : 'border-slate-200/80 bg-slate-100/70 text-slate-600 hover:bg-slate-200/75 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'
                        }`}
                      >
                        {copied ? (
                          <>
                            <Check className="h-3 w-3 shrink-0" />
                            <span>Đã chép</span>
                          </>
                        ) : (
                          <span>{hit.shareCode}</span>
                        )}
                      </button>
                    )}
                    {!isNote && hit.difficulty && (
                      <QuizDifficultyBadge
                        difficulty={
                          (hit.difficulty === 'easy' || hit.difficulty === 'hard'
                            ? hit.difficulty
                            : 'medium') as Difficulty
                        }
                      />
                    )}
                    {!isNote && hit.purpose && (
                      <span className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200/80 bg-slate-100/65 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
                        {hit.purpose === 'learn_new' ? '🌱 Học bài mới' : '📝 Kiểm tra'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Title & Artwork */}
                <div className="flex items-start gap-3">
                  <CourseArtwork
                    code={hit.courseCode}
                    category={hit.courseCategory}
                    name={hit.courseName}
                    size="sm"
                    className="mt-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-bold leading-snug text-slate-900 transition-colors group-hover:text-indigo-600 dark:text-white dark:group-hover:text-indigo-400">
                      {hit.title}
                    </h3>
                    {hit.snippet && (
                      <div className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        <MathChemRenderer content={hit.snippet} inline />
                      </div>
                    )}
                  </div>
                </div>

                {(hit.isOfficial || hit.authorName || hit.authorId) && (
                  <p className="mt-3 text-[11px] text-slate-400">
                    Tác giả:{' '}
                    {hit.isOfficial ? (
                      <span className="font-medium text-slate-600 dark:text-slate-300">
                        Khoa Hóa học HNUE
                      </span>
                    ) : hit.authorId ? (
                      <Link
                        to={`/user/${hit.authorId}`}
                        onClick={(e) => e.stopPropagation()}
                        className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        {hit.authorName || 'Thành viên'}
                      </Link>
                    ) : (
                      <span className="font-medium text-slate-600 dark:text-slate-300">
                        {hit.authorName || 'Thành viên'}
                      </span>
                    )}
                  </p>
                )}
              </div>

              {/* Footer metrics & actions */}
              <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                {!isNote ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <Atom className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                      {hit.questionCount ?? 0} câu
                    </span>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      {hit.timeLimitMinutes ?? 0}p
                    </span>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <Users className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                      {(hit.attemptCount ?? 0).toLocaleString('vi-VN')} lượt làm
                    </span>
                    {(hit.ratingCount ?? 0) > 0 && (
                      <span className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-amber-600 dark:text-amber-400">
                        <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />
                        {Number(hit.ratingAvg ?? 0).toFixed(1)} ({hit.ratingCount})
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Tóm tắt kiến thức học phần • Bấm để xem chi tiết
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {!isNote && (
                      <button
                        type="button"
                        onClick={(e) => void handleToggleBookmark(e, targetQuizId)}
                        title={isBookmarked ? 'Bỏ lưu đề' : 'Lưu bộ đề để làm sau'}
                        className={`rounded-xl border p-2 text-xs transition ${
                          isBookmarked
                            ? 'border-amber-300 bg-amber-50 text-amber-600 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-400'
                            : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        <Bookmark className={`h-3.5 w-3.5 ${isBookmarked ? 'fill-current' : ''}`} />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPreviewHit(hit);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Xem chi tiết</span>
                    </button>
                  </div>

                  {isNote ? (
                    onSelectNote ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectNote(hit.noteId || hit.id);
                        }}
                        className="hnue-spring-btn hnue-cta-gloss inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
                      >
                        <FileText className="h-3.5 w-3.5" /> Đọc ngay
                      </button>
                    ) : (
                      <Link
                        to={`/notes/${hit.noteId || hit.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="hnue-spring-btn hnue-cta-gloss inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
                      >
                        <FileText className="h-3.5 w-3.5" /> Đọc ngay
                      </Link>
                    )
                  ) : (
                    <Link
                      to={`/quiz/${targetQuizId}`}
                      onClick={(e) => e.stopPropagation()}
                      className="hnue-spring-btn hnue-cta-gloss hnue-wiggle-trigger inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 love:bg-pink-500 love:hover:bg-pink-600"
                    >
                      <FlaskConical className="hnue-icon-wiggle h-3.5 w-3.5" /> Làm bài
                    </Link>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Quick Preview Modal */}
      {previewHit &&
        typeof document !== 'undefined' &&
        createPortal(
          (() => {
            const isNote = previewHit.kind === 'note';
            const isQuestion = previewHit.kind === 'question';
            const pct = Math.max(1, Math.min(99, Math.round(previewHit.score * 100)));
            const targetQuizId = previewHit.quizId || previewHit.id;
            const modalBookmarked = !isNote && bookmarkedIds.has(targetQuizId);
            const modalCopied = copiedKey === `modal-${previewHit.kind}-${previewHit.id}`;
            const courseBadgeCls = getCourseColor(
              previewHit.courseCode ?? undefined,
              previewHit.courseCategory ?? undefined,
            ).badge;

            return (
              <div
                onClick={() => setPreviewHit(null)}
                className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="hnue-liquid-modal flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border"
                >
                  {/* Modal Header */}
                  <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6 dark:border-slate-800">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {previewHit.courseName && (
                          <span className={`rounded-lg px-2.5 py-0.5 text-[11px] font-semibold ${courseBadgeCls}`}>
                            {previewHit.courseCode ? `${previewHit.courseCode} — ` : ''}
                            {previewHit.courseName}
                          </span>
                        )}
                        <span className="rounded-lg bg-violet-100 px-2 py-0.5 text-[11px] font-extrabold text-violet-700 dark:bg-violet-950/70 dark:text-violet-300">
                          {pct}% khớp ngữ nghĩa
                        </span>
                        {!isNote && previewHit.difficulty && (
                          <QuizDifficultyBadge
                            difficulty={
                              (previewHit.difficulty === 'easy' || previewHit.difficulty === 'hard'
                                ? previewHit.difficulty
                                : 'medium') as Difficulty
                            }
                          />
                        )}
                        {!isNote && previewHit.purpose && (
                          <span className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200/80 bg-slate-100/70 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
                            {previewHit.purpose === 'learn_new' ? '🌱 Học bài mới' : '📝 Kiểm tra'}
                          </span>
                        )}
                      </div>

                      <h3 className="text-lg font-extrabold leading-snug text-slate-900 dark:text-white">
                        {previewHit.title}
                      </h3>

                      {(previewHit.isOfficial || previewHit.authorName || previewHit.authorId) && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Tác giả:{' '}
                          {previewHit.isOfficial ? (
                            <strong className="font-semibold text-slate-700 dark:text-slate-200">
                              Khoa Hóa học HNUE
                            </strong>
                          ) : previewHit.authorId ? (
                            <Link
                              to={`/user/${previewHit.authorId}`}
                              onClick={() => setPreviewHit(null)}
                              className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                            >
                              {previewHit.authorName || 'Thành viên'}
                            </Link>
                          ) : (
                            <strong className="font-semibold text-slate-700 dark:text-slate-200">
                              {previewHit.authorName || 'Thành viên'}
                            </strong>
                          )}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setPreviewHit(null)}
                      aria-label="Đóng"
                      className="shrink-0 rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>

                  {/* Modal Body */}
                  <div className="space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
                    {!isNote && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-2xl border border-slate-200/80 bg-slate-50/80 px-4 py-2.5 text-xs text-slate-600 tabular-nums dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1.5">
                          <Atom className="h-3.5 w-3.5 text-indigo-500" />
                          <strong>{previewHit.questionCount ?? 0}</strong> câu
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-emerald-500" />
                          <strong>{previewHit.timeLimitMinutes ?? 0}</strong> phút
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="h-3.5 w-3.5 text-sky-500" />
                          <strong>{(previewHit.attemptCount ?? 0).toLocaleString('vi-VN')}</strong> lượt làm
                        </span>
                        {(previewHit.ratingCount ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
                            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                            {Number(previewHit.ratingAvg ?? 0).toFixed(1)} ({previewHit.ratingCount})
                          </span>
                        )}
                        {previewHit.shareCode && (
                          <span className="ml-auto font-mono text-[11px] font-bold text-slate-500 dark:text-slate-400">
                            Mã đề: {previewHit.shareCode}
                          </span>
                        )}
                      </div>
                    )}

                    {(() => {
                      const cleanPreviewDesc = parseQuizDescription(
                        previewHit.description,
                      ).cleanDescription;
                      return cleanPreviewDesc ? (
                        <div className="space-y-1">
                          <div className="text-[11px] font-bold tracking-wide text-slate-400 uppercase">
                            Mô tả bộ đề
                          </div>
                          <div className="rounded-2xl border border-slate-200/70 bg-slate-50/50 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300">
                            <MathChemRenderer content={cleanPreviewDesc} />
                          </div>
                        </div>
                      ) : null;
                    })()}

                    {isQuestion && (previewHit.fullContent || previewHit.snippet) && (
                      <div className="space-y-2">
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-amber-700 uppercase dark:text-amber-300">
                          <HelpCircle className="h-3.5 w-3.5" />
                          Câu hỏi khớp ngữ nghĩa
                        </div>
                        <div className="rounded-2xl border border-amber-200/90 bg-amber-50/60 p-4 text-sm leading-relaxed text-slate-900 dark:border-amber-800/60 dark:bg-amber-950/25 dark:text-slate-100">
                          <MathChemRenderer
                            content={previewHit.fullContent || previewHit.snippet}
                          />
                          {Array.isArray(previewHit.options) && previewHit.options.length > 0 && (() => {
                            const optionsHaveSvg = hasSvgInQuestionOptions(previewHit.options);
                            const useThreeColGrid =
                              optionsHaveSvg && previewHit.options.length === 3;
                            return (
                            <div
                              className={`mt-3 grid grid-cols-1 gap-1.5 border-t border-amber-200/70 pt-3 dark:border-amber-800/50 ${
                                useThreeColGrid ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
                              }`}
                            >
                              {previewHit.options.map((opt, idx) => (
                                <div
                                  key={idx}
                                  className={`rounded-xl border border-amber-200/70 bg-white/85 px-3 py-1.5 text-xs text-slate-700 dark:border-amber-800/50 dark:bg-slate-900/80 dark:text-slate-200 ${
                                    optionsHaveSvg ? 'flex flex-col gap-1.5 p-2.5' : ''
                                  }`}
                                >
                                  <span className="mr-1.5 font-bold text-amber-700 dark:text-amber-400">
                                    {String.fromCharCode(65 + idx)}.
                                  </span>
                                  {optionsHaveSvg ? (
                                    <div className="flex w-full flex-1 items-center justify-center">
                                      <MathChemRenderer content={opt} inline className="w-full" />
                                    </div>
                                  ) : (
                                    <MathChemRenderer content={opt} inline />
                                  )}
                                </div>
                              ))}
                            </div>
                            );
                          })()}
                        </div>
                      </div>
                    )}

                    {isNote && (previewHit.fullContent || previewHit.snippet) && (
                      <div className="space-y-2">
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-emerald-700 uppercase dark:text-emerald-300">
                          <FileText className="h-3.5 w-3.5" />
                          Tóm tắt lý thuyết
                        </div>
                        <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/50 p-4 text-sm leading-relaxed text-slate-800 dark:border-emerald-800/60 dark:bg-emerald-950/25 dark:text-slate-200">
                          <MathChemRenderer
                            content={previewHit.fullContent || previewHit.snippet}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Modal Footer */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 sm:px-6 dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="flex flex-wrap items-center gap-2">
                      {!isNote && (
                        <button
                          type="button"
                          onClick={(e) => void handleToggleBookmark(e, targetQuizId)}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                            modalBookmarked
                              ? 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Bookmark className={`h-3.5 w-3.5 ${modalBookmarked ? 'fill-current' : ''}`} />
                          {modalBookmarked ? 'Đã lưu' : 'Lưu đề'}
                        </button>
                      )}
                      {previewHit.shareCode && (
                        <button
                          type="button"
                          onClick={(e) =>
                            void handleCopyShareCode(
                              e,
                              previewHit.shareCode!,
                              `modal-${previewHit.kind}-${previewHit.id}`,
                            )
                          }
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                            modalCopied
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          {modalCopied ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {modalCopied ? 'Đã chép mã' : `Chép mã (${previewHit.shareCode})`}
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPreviewHit(null)}
                        className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        Đóng
                      </button>
                      {isNote ? (
                        onSelectNote ? (
                          <button
                            type="button"
                            onClick={() => {
                              const nid = previewHit.noteId || previewHit.id;
                              setPreviewHit(null);
                              onSelectNote(nid);
                            }}
                            className="hnue-spring-btn hnue-cta-gloss inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
                          >
                            <FileText className="h-3.5 w-3.5" /> Mở bài lý thuyết
                          </button>
                        ) : (
                          <Link
                            to={`/notes/${previewHit.noteId || previewHit.id}`}
                            onClick={() => setPreviewHit(null)}
                            className="hnue-spring-btn hnue-cta-gloss inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
                          >
                            <FileText className="h-3.5 w-3.5" /> Mở bài lý thuyết
                          </Link>
                        )
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={startingArena}
                            onClick={() => void handleOpenArenaFromHit(targetQuizId)}
                            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-800 shadow-xs hover:bg-amber-100 disabled:opacity-60 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-300"
                          >
                            {startingArena ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Swords className="h-3.5 w-3.5" />
                            )}
                            ⚔️ Đấu Trường
                          </button>
                          <Link
                            to={`/quiz/${targetQuizId}`}
                            onClick={() => setPreviewHit(null)}
                            className="hnue-spring-btn hnue-cta-gloss inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 love:bg-pink-500 love:hover:bg-pink-600"
                          >
                            <FlaskConical className="h-3.5 w-3.5" /> Vào làm bài ngay
                          </Link>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })(),
          document.body,
        )}
    </div>
  );
};
