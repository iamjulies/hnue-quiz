import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquare, Star, Trash2 } from 'lucide-react';
import { supabase, syncRecordToD1 } from '../lib/supabase';
import { cfContent, isCfPrimaryActive } from '../lib/cfDataApi';
import { invalidateCache } from '../lib/cache';
import { formatPresenceLabel, usePresence } from '../lib/presence';
import type { QuizRating } from '../types/database';
import { UserAvatar } from './UserAvatar';

interface QuizRatingSectionProps {
  quizId: string;
  userId?: string | null;
  hasAttempted: boolean;
  submittingAttempt?: boolean;
  ratings: QuizRating[];
  onRatingsChange: (nextRatings: QuizRating[]) => void;
  compact?: boolean;
}

const STAR_LABELS = ['', 'Chưa ổn', 'Tạm được', 'Khá tốt', 'Rất hay', 'Xuất sắc'];

export const QuizRatingSection: React.FC<QuizRatingSectionProps> = ({
  quizId,
  userId,
  hasAttempted,
  submittingAttempt = false,
  ratings,
  onRatingsChange,
  compact = false,
}) => {
  const { canSeePresence, isUserOnline } = usePresence();
  const existingMine = userId ? ratings.find((r) => r.user_id === userId) || null : null;

  const [selectedRating, setSelectedRating] = useState<number>(existingMine?.rating ?? 0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [comment, setComment] = useState<string>(existingMine?.comment ?? '');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (existingMine) {
      setSelectedRating(existingMine.rating);
      setComment(existingMine.comment || '');
    } else {
      setSelectedRating(0);
      setComment('');
    }
  }, [existingMine?.rating, existingMine?.comment, existingMine?.user_id]);

  const totalCount = ratings.length;
  const avgScore =
    totalCount > 0
      ? Number((ratings.reduce((sum, r) => sum + Number(r.rating), 0) / totalCount).toFixed(1))
      : 0;

  const commentsToShow = ratings.filter((r) => r.comment?.trim());
  const activeStars = hoverRating || selectedRating;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId || !hasAttempted || submittingAttempt) return;
    if (selectedRating < 1 || selectedRating > 5) {
      setErrorMsg('Vui lòng chọn số sao trước khi gửi đánh giá.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    setStatusMsg('');

    const payload = {
      quiz_id: quizId,
      user_id: userId,
      rating: selectedRating,
      comment: comment.trim(),
      updated_at: new Date().toISOString(),
    };

    if (isCfPrimaryActive()) {
      try {
        const updated = await cfContent.upsertQuizRating({
          quiz_id: quizId,
          rating: selectedRating,
          comment: comment.trim(),
        });
        setSaving(false);
        if (updated) {
          const others = ratings.filter((r) => r.user_id !== userId);
          onRatingsChange([updated, ...others]);
          invalidateCache('quizzes:');
          setStatusMsg(existingMine ? 'Đã cập nhật đánh giá của bạn!' : 'Cảm ơn bạn đã đánh giá bộ đề!');
          setTimeout(() => setStatusMsg(''), 3000);
        }
      } catch (err) {
        setSaving(false);
        setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu đánh giá. Hãy thử lại.');
      }
      return;
    }

    const { data, error } = await supabase
      .from('quiz_ratings')
      .upsert(payload, { onConflict: 'quiz_id,user_id' })
      .select('quiz_id, user_id, rating, comment, created_at, updated_at, profile:profiles(id, full_name, student_class, avatar_url, last_seen_at, show_active_status)')
      .single();

    setSaving(false);

    if (error) {
      setErrorMsg(error.message || 'Không thể lưu đánh giá. Hãy thử lại.');
      return;
    }

    if (data) {
      const updated = data as unknown as QuizRating;
      const others = ratings.filter((r) => r.user_id !== userId);
      onRatingsChange([updated, ...others]);
      invalidateCache('quizzes:');
      syncRecordToD1('quiz_ratings', quizId);
      setStatusMsg(existingMine ? 'Đã cập nhật đánh giá của bạn!' : 'Cảm ơn bạn đã đánh giá bộ đề!');
      setTimeout(() => setStatusMsg(''), 3000);
    }
  };

  const handleDelete = async () => {
    if (!userId || !existingMine) return;
    setSaving(true);
    setErrorMsg('');
    if (isCfPrimaryActive()) {
      try {
        await cfContent.deleteQuizRating(quizId);
        setSaving(false);
        onRatingsChange(ratings.filter((r) => r.user_id !== userId));
        invalidateCache('quizzes:');
        setSelectedRating(0);
        setComment('');
        setStatusMsg('Đã xóa đánh giá của bạn.');
        setTimeout(() => setStatusMsg(''), 2500);
      } catch (err) {
        setSaving(false);
        setErrorMsg(err instanceof Error ? err.message : 'Không thể xóa đánh giá.');
      }
      return;
    }
    const { error } = await supabase
      .from('quiz_ratings')
      .delete()
      .eq('quiz_id', quizId)
      .eq('user_id', userId);
    setSaving(false);
    if (error) {
      setErrorMsg(error.message || 'Không thể xóa đánh giá.');
      return;
    }
    onRatingsChange(ratings.filter((r) => r.user_id !== userId));
    invalidateCache('quizzes:');
    syncRecordToD1('quiz_ratings', quizId);
    setSelectedRating(0);
    setComment('');
    setStatusMsg('Đã xóa đánh giá của bạn.');
    setTimeout(() => setStatusMsg(''), 2500);
  };

  return (
    <div className="hnue-glass-surface flex flex-col justify-between rounded-3xl border border-slate-200/85 bg-white/85 p-6 dark:border-white/10 dark:bg-slate-900/80">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
            <Star className="h-5 w-5 fill-amber-400 text-amber-400" />
            Đánh giá chất lượng bộ đề
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {totalCount > 0
              ? `Trung bình ${avgScore}/5 sao từ ${totalCount} lượt đánh giá`
              : 'Chưa có đánh giá nào — hãy là người đầu tiên chấm sao sau khi làm đề!'}
          </p>
        </div>

        {totalCount > 0 && (
          <div className="inline-flex items-center gap-1.5 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-1.5 text-sm font-extrabold text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
            <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
            <span>{avgScore.toFixed(1)}</span>
            <span className="text-xs font-semibold text-amber-700/80 dark:text-amber-400/80">
              ({totalCount})
            </span>
          </div>
        )}
      </div>

      {userId && hasAttempted ? (
        <form
          onSubmit={handleSave}
          className="mt-4 space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {existingMine ? 'Đánh giá của bạn (có thể sửa):' : 'Chấm điểm bộ đề này:'}
            </span>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((star) => {
                const filled = star <= activeStars;
                return (
                  <button
                    key={star}
                    type="button"
                    onMouseEnter={() => setHoverRating(star)}
                    onMouseLeave={() => setHoverRating(0)}
                    onClick={() => setSelectedRating(star)}
                    title={`${star} sao - ${STAR_LABELS[star]}`}
                    className="rounded-lg p-1 transition hover:scale-110"
                  >
                    <Star
                      className={`h-6 w-6 transition ${
                        filled
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-slate-300 dark:text-slate-600'
                      }`}
                    />
                  </button>
                );
              })}
              <span
                className={`ml-2 text-xs font-semibold ${
                  activeStars > 0
                    ? 'text-amber-700 dark:text-amber-300'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {activeStars > 0 ? STAR_LABELS[activeStars] : 'Chọn số sao'}
              </span>
            </div>
          </div>

          <textarea
            rows={2}
            maxLength={300}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Nhận xét ngắn về độ bám sát đề thi, độ hay hoặc điểm cần góp ý (tùy chọn)..."
            className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:focus:bg-slate-950"
          />

          {errorMsg && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{errorMsg}</p>
          )}
          {statusMsg && (
            <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{statusMsg}</p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-slate-400">{comment.length}/300 ký tự</span>
            <div className="flex items-center gap-2">
              {existingMine && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDelete}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Xóa
                </button>
              )}
              <button
                type="submit"
                disabled={saving || submittingAttempt || selectedRating === 0}
                className="rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submittingAttempt
                  ? 'Đang lưu bài làm...'
                  : saving
                    ? 'Đang lưu...'
                    : existingMine
                      ? 'Cập nhật đánh giá'
                      : 'Gửi đánh giá'}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="mt-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
          {userId ? (
            'Hoàn thành ít nhất 1 lượt làm bài trên bộ đề này để chấm điểm sao & viết nhận xét.'
          ) : (
            <>
              <Link to="/login" className="font-bold text-indigo-600 underline dark:text-indigo-400">
                Đăng nhập
              </Link>{' '}
              và hoàn thành ít nhất 1 lượt làm đề để chấm sao đánh giá bộ đề.
            </>
          )}
        </div>
      )}

      {!compact && commentsToShow.length > 0 && (
        <div className="mt-5 space-y-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300">
            <MessageSquare className="h-3.5 w-3.5 text-indigo-500" />
            Nhận xét từ người học ({commentsToShow.length})
          </div>
          <div className="space-y-2">
            {commentsToShow.slice(0, 6).map((item) => {
              const online = isUserOnline(
                item.user_id,
                item.profile?.show_active_status,
                item.profile?.last_seen_at,
              );
              const presence = formatPresenceLabel(
                online,
                item.profile?.last_seen_at,
                canSeePresence && item.profile?.show_active_status !== false,
              );
              return (
              <div
                key={item.user_id}
                className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-950"
              >
                <UserAvatar
                  src={item.profile?.avatar_url}
                  name={item.profile?.full_name || 'Thành viên'}
                  size="xs"
                  isOnline={online}
                  offlineBadge={presence?.shortBadge ?? null}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                      to={`/user/${item.user_id}`}
                      className="font-bold text-slate-800 hover:text-indigo-600 hover:underline dark:text-slate-200 dark:hover:text-indigo-400"
                    >
                      {item.profile?.full_name || 'Thành viên'}
                    </Link>
                    <span className="inline-flex items-center gap-0.5 font-bold text-amber-600 dark:text-amber-400">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                      {item.rating}/5
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">{item.comment}</p>
                </div>
              </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
