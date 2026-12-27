import React from 'react';
import { Link } from 'react-router-dom';
import type { Profile } from '../types/database';
import type { RankDeltaValue } from '../lib/leaderboardRewards';
import { EquippedBadgePill } from './EquippedBadgePill';
import { RankDeltaBadge } from './RankDeltaBadge';
import { formatPresenceLabel, usePresence } from '../lib/presence';

export interface PodiumLearnerEntry {
  userId: string;
  profile: Profile | null;
  quizzesCompleted: number;
  avgScore: number;
  totalXp: number;
}

export interface PodiumCreatorEntry {
  authorId: string;
  profile: Profile | null;
  publicQuizzesCount: number;
  uniqueLearnersCount: number;
  otherAttemptsCount: number;
}

export interface PodiumDonorEntry {
  donorId: string;
  userId: string | null;
  displayName: string;
  profile: Profile | null;
  isAnonymous: boolean;
  totalAmount: number;
  donationsCount: number;
  noodleLabel: string;
  latestNote?: string;
}

export interface PodiumSlot {
  rank: 1 | 2 | 3;
  learnerEntry: PodiumLearnerEntry | null;
  creatorEntry: PodiumCreatorEntry | null;
  donorEntry?: PodiumDonorEntry | null;
  rankDelta?: RankDeltaValue | null;
  isOnline?: boolean;
  offlineBadge?: string | null;
  lastSeenAt?: string | null;
  showActiveStatus?: boolean;
}

interface LeaderboardPodiumProps {
  slots: PodiumSlot[];
  mode: 'learner' | 'creators' | 'donations';
  emptyTargetUrl?: string;
  onEmptyDonateClick?: () => void;
  transitionTitle?: string;
  transitionSubtitle?: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const LeaderboardPodium: React.FC<LeaderboardPodiumProps> = ({
  slots,
  mode,
  emptyTargetUrl = '/courses',
  onEmptyDonateClick,
  transitionTitle,
  transitionSubtitle,
}) => {
  const { canSeePresence, isUserOnline } = usePresence();
  // Desktop order: 2 - 1 - 3; Mobile CSS order: 1 - 2 - 3
  const desktopOrderedSlots = [
    slots.find((s) => s.rank === 2)!,
    slots.find((s) => s.rank === 1)!,
    slots.find((s) => s.rank === 3)!,
  ];

  return (
    <section className="podium-stage hnue-glass-surface hnue-spotlight-card" aria-label="Bảng xếp hạng Top 3">
      <div className="podium-grid">
        {desktopOrderedSlots.map(
          ({
            rank,
            learnerEntry,
            creatorEntry,
            donorEntry = null,
            rankDelta,
            isOnline: slotIsOnline,
            offlineBadge: slotOfflineBadgeProp,
            lastSeenAt: slotLastSeenAtProp,
            showActiveStatus: slotShowStatusProp,
          }) => {
            const activeEntry =
              mode === 'creators'
                ? creatorEntry
                : mode === 'donations'
                  ? donorEntry
                  : learnerEntry;
            const rankClass = rank === 1 ? 'rank-1' : rank === 2 ? 'rank-2' : 'rank-3';

            if (!activeEntry) {
              return (
                <article key={`placeholder-${rank}`} className={`podium-slot ${rankClass}`}>
                  <div className="podium-pentagon-wrap podium-pentagon-glow">
                    <div className="podium-pentagon-border">
                      <div className="podium-pentagon-inner text-2xl opacity-75">?</div>
                    </div>
                  </div>

                  <div className="mb-3 space-y-1 px-2">
                    <h3 className="text-sm font-extrabold text-slate-700 dark:text-slate-200">
                      Vị trí Top {rank} đang chờ
                    </h3>
                    {mode === 'donations' && onEmptyDonateClick ? (
                      <button
                        type="button"
                        onClick={onEmptyDonateClick}
                        className="inline-block rounded-xl border border-amber-300 bg-white px-3 py-1 text-[11px] font-bold text-amber-700 transition hover:bg-amber-50 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-300 love:border-pink-200 love:text-pink-600"
                      >
                        🍜 Mời dev gói mì →
                      </button>
                    ) : (
                      <Link
                        to={emptyTargetUrl}
                        className="inline-block rounded-xl border border-indigo-200 bg-white px-3 py-1 text-[11px] font-bold text-indigo-600 transition hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-400"
                      >
                        {mode === 'creators' ? 'Tạo đề ngay →' : 'Làm đề ghi điểm →'}
                      </Link>
                    )}
                  </div>

                  <img
                    src={`${import.meta.env.BASE_URL}cute/rank-${rank}.webp`}
                    alt={`Huy hiệu Top ${rank}`}
                    loading="lazy"
                    decoding="async"
                    className={`relative z-[4] -mb-2 object-contain drop-shadow-[0_6px_12px_rgba(15,23,42,0.28)] ${
                      rank === 1 ? 'h-12 w-12 sm:h-14 sm:w-14' : 'h-10 w-10 sm:h-11 sm:w-11'
                    }`}
                  />
                  <div className="podium-hex-badge">{rank}</div>
                  <div className="podium-cylinder">
                    <div className="podium-cylinder-top" />
                    <div className="podium-cylinder-body" />
                  </div>
                </article>
              );
            }

            const donor = mode === 'donations' ? (activeEntry as PodiumDonorEntry) : null;
            const entryKey =
              mode === 'creators'
                ? (activeEntry as PodiumCreatorEntry).authorId
                : mode === 'donations'
                  ? donor!.donorId
                  : (activeEntry as PodiumLearnerEntry).userId;
            const entryProfileUserId =
              mode === 'creators'
                ? (activeEntry as PodiumCreatorEntry).authorId
                : mode === 'donations'
                  ? donor!.isAnonymous
                    ? null
                    : donor!.userId
                  : (activeEntry as PodiumLearnerEntry).userId;
            const profile = donor?.isAnonymous ? null : activeEntry.profile;
            const name =
              mode === 'donations'
                ? donor!.isAnonymous
                  ? 'Bạn ẩn danh'
                  : donor!.displayName
                : profile?.full_name?.trim() || 'Thành viên';
            const cohortParts = [profile?.student_class?.trim(), profile?.faculty?.trim()].filter(
              Boolean,
            );
            const cohortLabel = cohortParts.join(' • ');
            const schoolLabel = profile?.school?.trim();

            const primaryMetricLabel =
              mode === 'creators'
                ? `${(activeEntry as PodiumCreatorEntry).otherAttemptsCount.toLocaleString('vi-VN')} lượt làm`
                : mode === 'donations'
                  ? `${donor!.totalAmount.toLocaleString('vi-VN')}đ`
                  : `${(activeEntry as PodiumLearnerEntry).totalXp.toLocaleString('vi-VN')} XP`;

            const secondaryLabel =
              mode === 'creators'
                ? `${(activeEntry as PodiumCreatorEntry).publicQuizzesCount} đề • ${(activeEntry as PodiumCreatorEntry).uniqueLearnersCount} người`
                : mode === 'donations'
                  ? donor!.noodleLabel
                  : `${(activeEntry as PodiumLearnerEntry).quizzesCompleted} đề • ${(activeEntry as PodiumLearnerEntry).avgScore.toFixed(2)}`;

            const effectiveShowStatus = slotShowStatusProp ?? profile?.show_active_status;
            const effectiveLastSeen = slotLastSeenAtProp ?? profile?.last_seen_at;
            const online =
              entryProfileUserId
                ? (slotIsOnline ??
                  isUserOnline(entryProfileUserId, effectiveShowStatus, effectiveLastSeen))
                : false;
            const presence = entryProfileUserId
              ? formatPresenceLabel(
                  online,
                  effectiveLastSeen,
                  canSeePresence && effectiveShowStatus !== false,
                )
              : null;
            const offlineBadge =
              entryProfileUserId
                ? slotOfflineBadgeProp !== undefined
                  ? slotOfflineBadgeProp
                  : (presence?.shortBadge ?? null)
                : null;

            const avatarContent = (
              <div className="podium-pentagon-wrap podium-pentagon-glow">
                <div className="podium-pentagon-border">
                  <div className="podium-pentagon-inner">
                    {profile?.avatar_url ? (
                      <img
                        src={profile.avatar_url}
                        alt={name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className={rank === 1 ? 'text-2xl' : 'text-xl'}>
                        {getInitials(name)}
                      </span>
                    )}
                  </div>
                </div>
                {online && (
                  <span
                    title="Đang hoạt động"
                    className="absolute right-1 bottom-1 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-500 shadow-xs dark:border-slate-900"
                  />
                )}
                {!online && offlineBadge && (
                  <span
                    className={`absolute right-0 bottom-0 rounded-full border border-slate-200 px-1.5 py-0.2 text-[9px] font-bold shadow-xs dark:border-slate-700 ${
                      offlineBadge.endsWith('g')
                        ? 'bg-slate-100 text-slate-500 dark:bg-slate-800/90 dark:text-slate-400'
                        : 'bg-emerald-50 text-emerald-700 dark:bg-slate-900 dark:text-emerald-400'
                    }`}
                  >
                    {offlineBadge}
                  </span>
                )}
                {rankDelta !== undefined && rankDelta !== null && (
                  <div className="absolute -top-1 -right-2 z-10">
                    <RankDeltaBadge delta={rankDelta} compact />
                  </div>
                )}
              </div>
            );

            return (
              <article key={entryKey} className={`podium-slot ${rankClass}`}>
                {entryProfileUserId ? (
                  <Link to={`/user/${entryProfileUserId}`} className="group block">
                    {avatarContent}
                  </Link>
                ) : (
                  avatarContent
                )}

                <div className="mb-3 flex max-w-[230px] flex-col items-center gap-0.5 px-1">
                  {entryProfileUserId ? (
                    <Link
                      to={`/user/${entryProfileUserId}`}
                      className="line-clamp-1 text-sm font-extrabold text-slate-900 hover:text-indigo-600 hover:underline sm:text-[15px] dark:text-white dark:hover:text-amber-300"
                    >
                      {name}
                    </Link>
                  ) : (
                    <h3 className="line-clamp-1 text-sm font-extrabold text-slate-900 sm:text-[15px] dark:text-white">
                      {name}
                    </h3>
                  )}

                  <div
                    className={`text-base font-black tracking-tight sm:text-lg ${
                      rank === 1
                        ? 'text-amber-600 dark:text-amber-400'
                        : rank === 2
                          ? 'text-slate-600 dark:text-slate-300'
                          : 'text-amber-700 dark:text-orange-300'
                    }`}
                  >
                    {primaryMetricLabel}
                  </div>

                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {secondaryLabel}
                  </div>

                  {(cohortLabel || schoolLabel || profile?.equipped_badge_id) && (
                    <div className="mt-0.5 flex flex-wrap items-center justify-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                      {profile?.equipped_badge_id && (
                        <EquippedBadgePill badgeId={profile.equipped_badge_id} compact />
                      )}
                      {(cohortLabel || schoolLabel) && (
                        <span className="line-clamp-1">{cohortLabel || schoolLabel}</span>
                      )}
                    </div>
                  )}
                </div>

                <img
                  src={`${import.meta.env.BASE_URL}cute/rank-${rank}.webp`}
                  alt={`Huy hiệu Top ${rank}`}
                  loading="lazy"
                  decoding="async"
                  className={`relative z-[4] -mb-2 object-contain drop-shadow-[0_6px_12px_rgba(15,23,42,0.28)] transition-transform duration-300 hover:-translate-y-1 ${
                    rank === 1 ? 'h-12 w-12 sm:h-14 sm:w-14' : 'h-10 w-10 sm:h-11 sm:w-11'
                  }`}
                />
                <div className="podium-hex-badge">{rank}</div>
                <div className="podium-cylinder">
                  <div className="podium-cylinder-top" />
                  <div className="podium-cylinder-body" />
                </div>
              </article>
            );
          },
        )}
      </div>

      {(transitionTitle || transitionSubtitle) && (
        <div className="relative z-10 mt-6 border-t border-slate-200/70 pt-5 text-center dark:border-slate-800/80">
          {transitionTitle && (
            <h3 className="text-xs font-black tracking-[0.14em] text-amber-600 uppercase sm:text-sm dark:text-amber-400">
              {transitionTitle}
            </h3>
          )}
          {transitionSubtitle && (
            <p className="mx-auto mt-1 max-w-xl text-xs text-slate-500 dark:text-slate-400">
              {transitionSubtitle}
            </p>
          )}
        </div>
      )}
    </section>
  );
};
