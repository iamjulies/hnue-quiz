import React, { useEffect, useState } from 'react';
import { MessageSquareHeart, Star } from 'lucide-react';
import { loadSWR } from '../../lib/cache';
import { sanitizeDisplayName } from '../../lib/profile';
import { queryPublicWithFallback } from '../../lib/supabase';
import { UserAvatar } from '../UserAvatar';

interface PublicAppReviewItem {
  id: string;
  user_id: string;
  rating: number;
  tags: string[];
  comment: string;
  updated_at: string;
  profile?: {
    id: string;
    full_name: string | null;
    avatar_url: string | null;
    student_class: string | null;
  } | null;
}

const HOME_REVIEWS_CACHE_KEY = 'home:app-reviews:v2';

interface CommunityReviewsStripProps {
  onOpenReviewsModal: () => void;
}

export const CommunityReviewsStrip: React.FC<CommunityReviewsStripProps> = ({
  onOpenReviewsModal,
}) => {
  const [reviews, setReviews] = useState<PublicAppReviewItem[]>([]);

  useEffect(() => {
    let active = true;
    void loadSWR<PublicAppReviewItem[]>(
      HOME_REVIEWS_CACHE_KEY,
      async () => {
        const { data, error } = await queryPublicWithFallback((client) =>
          client
            .from('app_reviews')
            .select(
              'id, user_id, rating, tags, comment, updated_at, profile:profiles!app_reviews_user_id_fkey(id, full_name, avatar_url, student_class)',
            )
            .gte('rating', 4)
            .order('updated_at', { ascending: false })
            .limit(30),
        );
        if (error || !Array.isArray(data)) return [];
        return data as unknown as PublicAppReviewItem[];
      },
      (list) => {
        if (active) setReviews(list);
      },
      { isActive: () => active, ttlMs: 10 * 60 * 1000, persist: true },
    );
    return () => {
      active = false;
    };
  }, []);

  const goodReviews = reviews.filter((r) => Number(r.rating) >= 4);
  if (goodReviews.length === 0) return null;

  const visibleReviews =
    goodReviews.length <= 15
      ? goodReviews
      : (() => {
          const quality = goodReviews.filter((r) => (r.comment || '').trim().length >= 15);
          return quality.length >= 3 ? quality : goodReviews.slice(0, 15);
        })();

  const shouldMarquee = visibleReviews.length >= 3;
  const displayItems = shouldMarquee ? [...visibleReviews, ...visibleReviews] : visibleReviews;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquareHeart className="h-5 w-5 text-rose-500" />
          <h2 className="text-lg font-extrabold text-slate-900 sm:text-xl dark:text-white">
            Nhận xét từ Cộng đồng
          </h2>
        </div>
        <button
          type="button"
          onClick={onOpenReviewsModal}
          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 transition hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/70 love:border-pink-200 love:bg-pink-50 love:text-pink-700"
        >
          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
          Viết đánh giá của bạn
        </button>
      </div>

      <div className="hnue-marquee-wrapper overflow-x-auto pb-2 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden md:overflow-hidden">
        <div className={shouldMarquee ? 'hnue-marquee-track gap-3.5' : 'flex gap-3.5'}>
          {displayItems.map((rev, idx) => {
            const name = sanitizeDisplayName(rev.profile?.full_name, 'Thành viên HNUE');
            return (
              <div
                key={`${rev.id}-${idx}`}
                className="flex w-72 shrink-0 flex-col justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:w-80 dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <UserAvatar
                        src={rev.profile?.avatar_url}
                        name={name}
                        size="xs"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                          {name}
                        </p>
                        {rev.profile?.student_class && (
                          <p className="truncate text-[10px] text-slate-400">
                            {rev.profile.student_class}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5 text-amber-400">
                      {Array.from({ length: 5 }, (_, sIdx) => (
                        <Star
                          key={sIdx}
                          className={`h-3 w-3 ${
                            sIdx < rev.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-700'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  {rev.comment && (
                    <p className="line-clamp-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      &ldquo;{rev.comment}&rdquo;
                    </p>
                  )}
                </div>
                {Array.isArray(rev.tags) && rev.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {rev.tags.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 love:bg-pink-50 love:text-pink-700"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
