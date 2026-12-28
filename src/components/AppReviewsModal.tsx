import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Loader2, MessageSquareHeart, Send, Star, X } from 'lucide-react';
import { queryPublicWithFallback, supabase, syncRecordToD1 } from '../lib/supabase';
import { cfContent, isCfPrimaryActive } from '../lib/cfDataApi';
import { useAuth } from '../lib/auth';
import { UserAvatar } from './UserAvatar';

export const APP_REVIEW_DISMISSED_KEY = 'hnue_app_review_dismissed';
export const APP_REVIEW_SUBMITTED_EVENT = 'hnue:app-review-submitted';

export const APP_REVIEW_TAGS = [
  'Giao diện đẹp',
  'Đề sát KTHP',
  'Chấm OMR xịn',
  'AI tạo đề nhanh',
  'Tiện ôn trên ĐT',
  'Lý thuyết dễ hiểu',
] as const;

interface AppReviewRow {
  id: string;
  user_id: string;
  rating: number;
  tags: string[];
  comment: string;
  created_at: string;
  updated_at: string;
  profile?: {
    id: string;
    full_name: string | null;
    avatar_url: string | null;
    student_class: string | null;
  } | null;
}

interface AppReviewsModalProps {
  open: boolean;
  onClose: () => void;
}

export const AppReviewsModal: React.FC<AppReviewsModalProps> = ({ open, onClose }) => {
  const { user } = useAuth();
  const [reviews, setReviews] = useState<AppReviewRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');

  const loadReviews = async (bypassCache = false) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const runQuery = (client: typeof supabase) =>
        client
          .from('app_reviews')
          .select(
            'id, user_id, rating, tags, comment, created_at, updated_at, profile:profiles!app_reviews_user_id_fkey(id, full_name, avatar_url, student_class)',
          )
          .order('updated_at', { ascending: false })
          .limit(100);
      const { data, error } = bypassCache
        ? await runQuery(supabase)
        : await queryPublicWithFallback(runQuery);
      if (error) throw error;
      const rows = (data as unknown as AppReviewRow[]) ?? [];
      setReviews(rows);
      if (user?.id) {
        const mine = rows.find((r) => r.user_id === user.id);
        if (mine) {
          setRating(mine.rating);
          setSelectedTags(Array.isArray(mine.tags) ? mine.tags : []);
          setComment(mine.comment || '');
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể tải danh sách đánh giá.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setSavedNotice(false);
    void loadReviews();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user?.id]);

  const stats = useMemo(() => {
    const total = reviews.length;
    const counts: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let sum = 0;
    for (const r of reviews) {
      const s = Math.min(5, Math.max(1, Math.round(Number(r.rating) || 5)));
      counts[s] = (counts[s] || 0) + 1;
      sum += s;
    }
    const avg = total > 0 ? sum / total : 5.0;
    return { total, counts, avg };
  }, [reviews]);

  const myReview = useMemo(
    () => (user?.id ? reviews.find((r) => r.user_id === user.id) ?? null : null),
    [reviews, user?.id],
  );

  if (!open || typeof document === 'undefined') return null;

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id || submitting) return;
    setSubmitting(true);
    setErrorMsg('');
    setSavedNotice(false);
    try {
      const nowIso = new Date().toISOString();
      if (isCfPrimaryActive()) {
        await cfContent.upsertAppReview({
          rating,
          tags: selectedTags,
          comment: comment.trim().slice(0, 800),
        });
      } else {
        const { error } = await supabase.from('app_reviews').upsert(
          {
            user_id: user.id,
            rating,
            tags: selectedTags,
            comment: comment.trim().slice(0, 800),
            updated_at: nowIso,
          },
          { onConflict: 'user_id' },
        );
        if (error) throw error;
        syncRecordToD1('app_reviews', user.id);
      }
      try {
        localStorage.setItem(APP_REVIEW_DISMISSED_KEY, '1');
      } catch {
        // ignore storage errors
      }
      window.dispatchEvent(new CustomEvent(APP_REVIEW_SUBMITTED_EVENT));
      setSavedNotice(true);
      await loadReviews(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể gửi đánh giá lúc này.');
    } finally {
      setSubmitting(false);
    }
  };

  const displayStars = hoverRating || rating;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xl sm:p-5"
      onClick={onClose}
    >
      <div
        className="hnue-modal-pop relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200/90 bg-white/95 shadow-2xl dark:border-white/12 dark:bg-slate-900/95"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
              <MessageSquareHeart className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Đánh giá & Góp ý HNUE Quiz
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Trải nghiệm của bạn giúp nền tảng hoàn thiện hơn mỗi ngày
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* CH Play / App Store Summary Card */}
          <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:grid-cols-[150px_1fr] dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-col items-center justify-center border-b border-slate-200/70 pb-3 sm:border-r sm:border-b-0 sm:pr-4 sm:pb-0 dark:border-slate-800">
              <div className="text-4xl font-black tracking-tight text-slate-900 dark:text-white">
                {stats.total > 0 ? stats.avg.toFixed(1) : '5.0'}
              </div>
              <div className="mt-1 flex items-center gap-0.5 text-amber-400">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star
                    key={s}
                    className={`h-4 w-4 ${
                      s <= Math.round(stats.avg) ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-700'
                    }`}
                  />
                ))}
              </div>
              <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                {stats.total} lượt đánh giá
              </p>
            </div>

            <div className="space-y-1.5">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = stats.counts[star] || 0;
                const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
                return (
                  <div key={star} className="flex items-center gap-2 text-xs">
                    <span className="w-7 text-right font-bold text-slate-600 dark:text-slate-300">
                      {star} ★
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-amber-400 transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-8 text-right text-[11px] font-medium text-slate-400">
                      {count}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Review Composer */}
          {user && (
            <form
              onSubmit={handleSubmit}
              className="space-y-3 rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4 dark:border-indigo-900/40 dark:bg-indigo-950/20"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                  {myReview ? 'Cập nhật đánh giá của bạn' : 'Chấm điểm HNUE Quiz'}
                </span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onMouseEnter={() => setHoverRating(s)}
                      onMouseLeave={() => setHoverRating(0)}
                      onClick={() => setRating(s)}
                      className="rounded-lg p-1 transition hover:scale-110"
                      aria-label={`${s} sao`}
                    >
                      <Star
                        className={`h-6 w-6 transition ${
                          s <= displayStars
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-slate-300 dark:text-slate-600'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {APP_REVIEW_TAGS.map((tag) => {
                  const active = selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                        active
                          ? 'border-indigo-500 bg-indigo-600 text-white shadow-2xs'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {active && <Check className="h-3 w-3" />}
                      {tag}
                    </button>
                  );
                })}
              </div>

              <textarea
                rows={3}
                maxLength={800}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Chia sẻ cảm nhận hoặc góp ý tính năng bạn muốn có thêm..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />

              {errorMsg && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{errorMsg}</p>
              )}
              {savedNotice && (
                <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  Cảm ơn bạn! Đánh giá của bạn đã được lưu công khai.
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  {myReview ? 'Cập nhật đánh giá' : 'Gửi đánh giá'}
                </button>
              </div>
            </form>
          )}

          {/* Public Reviews List */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-extrabold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Nhận xét từ cộng đồng ({reviews.length})
            </h3>
            {loading && reviews.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin" /> Đang tải đánh giá...
              </div>
            ) : reviews.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                Chưa có đánh giá nào — hãy là người đầu tiên chia sẻ cảm nhận!
              </div>
            ) : (
              <div className="space-y-2.5">
                {reviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-2xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <UserAvatar
                          src={rev.profile?.avatar_url}
                          name={rev.profile?.full_name || 'Sinh viên HNUE'}
                          size="sm"
                        />
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                              {rev.profile?.full_name || 'Sinh viên HNUE'}
                            </span>
                            {rev.profile?.student_class && (
                              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                {rev.profile.student_class}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <div className="flex items-center gap-0.5">
                              {[1, 2, 3, 4, 5].map((s) => (
                                <Star
                                  key={s}
                                  className={`h-3 w-3 ${
                                    s <= rev.rating
                                      ? 'fill-amber-400 text-amber-400'
                                      : 'text-slate-200 dark:text-slate-700'
                                  }`}
                                />
                              ))}
                            </div>
                            <span className="text-[10px] text-slate-400">
                              {new Date(rev.updated_at).toLocaleDateString('vi-VN')}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {Array.isArray(rev.tags) && rev.tags.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {rev.tags.map((t) => (
                          <span
                            key={t}
                            className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}

                    {rev.comment && (
                      <p className="mt-2 text-xs leading-relaxed whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                        {rev.comment}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
