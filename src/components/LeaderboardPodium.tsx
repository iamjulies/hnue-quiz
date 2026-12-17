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
}) => {
  const { canSeePresence, isUserOnline } = usePresence();
  // Desktop order: 2 - 1 - 3; Mobile CSS order: 1 - 2 - 3
  const desktopOrderedSlots = [
    slots.find((s) => s.rank === 2)!,
    slots.find((s) => s.rank === 1)!,
    slots.find((s) => s.rank === 3)!,
  ];

  const handleMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    const card = e.currentTarget;
    const rect = card.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rotateY = (x / rect.width - 0.5) * 9;
    const rotateX = (0.5 - y / rect.height) * 9;

    card.style.transform = `perspective(900px) translateY(-8px) rotateX(${rotateX.toFixed(
      2,
    )}deg) rotateY(${rotateY.toFixed(2)}deg)`;
    const glare = card.querySelector('.glare') as HTMLElement | null;
    if (glare) {
      glare.style.setProperty('--mx', `${x}px`);
      glare.style.setProperty('--my', `${y}px`);
    }
  };

  const handleMouseLeave = (e: React.MouseEvent<HTMLElement>) => {
    e.currentTarget.style.transform = '';
  };

  return (
    <section className="podium-stage" aria-label="Bảng xếp hạng Top 3">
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
          const pedestalTitle =
            rank === 1
              ? 'Quán Quân • Top 1'
              : rank === 2
                ? 'Á Quân • Top 2'
                : 'Quý Quân • Top 3';

          if (!activeEntry) {
            return (
              <article
                key={`placeholder-${rank}`}
                className={`podium-card ${rankClass}`}
                onMouseMove={handleMouseMove}
                onMouseLeave={handleMouseLeave}
              >
                <div className="card-sheen">
                  <div className="glare" />
                </div>

                <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-extrabold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  #{rank}
                </div>

                <div className="podium-avatar-wrap">
                  <div className="podium-avatar-ring" />
                  <div
                    className={`podium-avatar-inner ${
                      rank === 1
                        ? 'bg-gradient-to-br from-amber-500 to-amber-700 text-2xl'
                        : rank === 2
                          ? 'bg-gradient-to-br from-sky-600 to-blue-700 text-xl'
                          : 'bg-gradient-to-br from-blue-500 to-indigo-700 text-xl'
                    }`}
                  >
                    ?
                  </div>
                </div>

                <div className="w-full px-4 pb-5">
                  <h3 className="text-base font-extrabold text-slate-700 dark:text-slate-200">
                    Vị trí Top {rank} đang chờ
                  </h3>
                  {mode === 'donations' && onEmptyDonateClick ? (
                    <button
                      type="button"
                      onClick={onEmptyDonateClick}
                      className="mt-3 inline-block rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-700 transition hover:bg-amber-50 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-300 love:border-pink-200 love:text-pink-600"
                    >
                      🍜 Mời dev gói mì →
                    </button>
                  ) : (
                    <Link
                      to={emptyTargetUrl}
                      className="mt-3 inline-block rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-bold text-indigo-600 transition hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-400"
                    >
                      {mode === 'creators' ? 'Tạo đề ngay →' : 'Làm đề ghi điểm →'}
                    </Link>
                  )}
                </div>

                <div className="podium-pedestal">
                  <div className="podium-pedestal-bevel" />
                  <div className="podium-pedestal-body">
                    <span
                      className={`font-black leading-none tracking-tighter ${
                        rank === 1 ? 'text-5xl' : 'text-4xl'
                      }`}
                    >
                      {rank}
                    </span>
                    <span className="mt-1 text-[10px] font-extrabold tracking-[0.14em] uppercase opacity-90">
                      {pedestalTitle}
                    </span>
                  </div>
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

          const cardInner = (
            <>
              <div className="card-sheen">
                <div className="glare" />
              </div>

              {rankDelta !== undefined && rankDelta !== null && (
                <div className="pointer-events-none absolute top-3.5 right-3.5 z-[3]">
                  <RankDeltaBadge delta={rankDelta} compact />
                </div>
              )}

              {rank === 1 ? (
                <div className="podium-crown-wrap" aria-hidden="true">
                  <svg width="34" height="26" viewBox="0 0 36 28" fill="none">
                    <path
                      d="M3 22L6.5 7L14 14L18 4L22 14L29.5 7L33 22H3Z"
                      fill="url(#podiumCrownGrad)"
                      stroke="#B45309"
                      strokeWidth="1.8"
                      strokeLinejoin="round"
                    />
                    <rect x="4" y="23.5" width="28" height="3" rx="1.5" fill="#D97706" />
                    <defs>
                      <linearGradient
                        id="podiumCrownGrad"
                        x1="18"
                        y1="4"
                        x2="18"
                        y2="22"
                        gradientUnits="userSpaceOnUse"
                      >
                        <stop stopColor="#FEF08A" />
                        <stop offset="0.55" stopColor="#FACC15" />
                        <stop offset="1" stopColor="#F59E0B" />
                      </linearGradient>
                    </defs>
                  </svg>
                </div>
              ) : (
                <div
                  className={`mb-3 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold tracking-wide ${
                    rank === 2
                      ? 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      : 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/60 dark:bg-orange-950/60 dark:text-orange-300'
                  }`}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                    <circle
                      cx="12"
                      cy="14"
                      r="7"
                      fill={rank === 2 ? '#94A3B8' : '#FB923C'}
                      stroke={rank === 2 ? '#475569' : '#9A3412'}
                      strokeWidth="2"
                    />
                    <path
                      d="M8 3L10.5 8M16 3L13.5 8"
                      stroke="#3B82F6"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                  </svg>
                  <span>#{rank}</span>
                </div>
              )}

              <div className="podium-avatar-wrap">
                <div className="podium-avatar-ring" />
                <div
                  className={`podium-avatar-inner ${
                    rank === 1
                      ? 'bg-gradient-to-br from-amber-500 to-amber-700 text-2xl'
                      : rank === 2
                        ? 'bg-gradient-to-br from-sky-600 to-blue-700 text-xl'
                        : 'bg-gradient-to-br from-blue-500 to-indigo-700 text-xl'
                  }`}
                >
                  {profile?.avatar_url ? (
                    <img
                      src={profile.avatar_url}
                      alt={name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    getInitials(name)
                  )}
                </div>
                {online ? (
                  <span
                    title="Đang hoạt động"
                    className="pointer-events-none absolute right-0.5 bottom-0.5 z-10 h-3.5 w-3.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
                  />
                ) : offlineBadge ? (
                  <span
                    title={presence?.text ?? undefined}
                    className="pointer-events-none absolute -right-1 bottom-0 z-10 rounded-full bg-slate-800/90 px-1.5 py-0.5 text-[9px] leading-none font-bold text-white ring-1 ring-white dark:bg-slate-700 dark:ring-slate-900"
                  >
                    {offlineBadge}
                  </span>
                ) : null}
              </div>

              <div className="w-full px-4">
                <h3
                  className={`font-extrabold leading-snug tracking-tight text-slate-900 dark:text-white ${
                    rank === 1 ? 'text-xl' : 'text-[17px]'
                  }`}
                >
                  {name}
                </h3>

                {profile?.equipped_badge_id && (
                  <div className="mt-1 flex justify-center">
                    <EquippedBadgePill badgeId={profile.equipped_badge_id} compact />
                  </div>
                )}

                {(cohortLabel || schoolLabel) && (
                  <div className="mt-1.5 flex flex-col items-center gap-1">
                    {cohortLabel && (
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ${
                          rank === 1
                            ? 'bg-amber-100/90 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200'
                            : rank === 2
                              ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                              : 'bg-orange-50 text-orange-800 dark:bg-orange-950/60 dark:text-orange-200'
                        }`}
                      >
                        {cohortLabel}
                      </span>
                    )}
                    {schoolLabel && (
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {schoolLabel}
                      </span>
                    )}
                  </div>
                )}

                <div
                  className={`mt-3.5 inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 font-extrabold tabular-nums ${
                    rank === 1
                      ? 'bg-gradient-to-br from-yellow-300 to-amber-500 text-[15px] text-amber-950 shadow-[0_8px_20px_-4px_rgba(245,158,11,0.48)]'
                      : 'bg-gradient-to-br from-rose-500 to-pink-600 text-[13.5px] text-white shadow-[0_8px_18px_-4px_rgba(219,39,119,0.36)]'
                  }`}
                >
                  <svg
                    width={rank === 1 ? 15 : 14}
                    height={rank === 1 ? 15 : 14}
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M13.5 2C13.5 2 19 6.5 19 13C19 17.4183 15.4183 21 11 21C6.58172 21 3 17.4183 3 13C3 10.2 4.5 7.6 6.8 6.1C6.5 8.1 7.6 9.8 9.2 10.3C8.5 7.4 10.3 4.1 13.5 2Z" />
                  </svg>
                  <span>{primaryMetricLabel}</span>
                </div>

                <div className="mx-auto mt-3 mb-5 inline-flex max-w-full flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-200/80 bg-slate-100/80 px-3 py-1.5 text-xs text-slate-600 tabular-nums dark:border-slate-700/70 dark:bg-slate-800/75 dark:text-slate-300">
                  {mode === 'creators' ? (
                    <>
                      <span>
                        <strong className="font-extrabold text-slate-900 dark:text-white">
                          {(activeEntry as PodiumCreatorEntry).publicQuizzesCount}
                        </strong>{' '}
                        đề
                      </span>
                      <span className="h-3 w-px bg-slate-300 dark:bg-slate-600" />
                      <span>
                        <strong className="font-extrabold text-slate-900 dark:text-white">
                          {(activeEntry as PodiumCreatorEntry).uniqueLearnersCount}
                        </strong>{' '}
                        người
                      </span>
                    </>
                  ) : mode === 'donations' ? (
                    <>
                      <span className="truncate font-bold text-amber-700 dark:text-amber-300 love:text-pink-600">
                        {donor!.noodleLabel}
                      </span>
                      <span className="h-3 w-px bg-slate-300 dark:bg-slate-600" />
                      <span>
                        <strong className="font-extrabold text-slate-900 dark:text-white">
                          {donor!.donationsCount}
                        </strong>{' '}
                        lượt
                      </span>
                    </>
                  ) : (
                    <>
                      <span>
                        <strong className="font-extrabold text-slate-900 dark:text-white">
                          {(activeEntry as PodiumLearnerEntry).quizzesCompleted}
                        </strong>{' '}
                        đề
                      </span>
                      <span className="h-3 w-px bg-slate-300 dark:bg-slate-600" />
                      <span>
                        TB:{' '}
                        <strong className="font-extrabold text-slate-900 dark:text-white">
                          {(activeEntry as PodiumLearnerEntry).avgScore.toFixed(2)}
                        </strong>
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="podium-pedestal">
                <div className="podium-pedestal-bevel" />
                <div className="podium-pedestal-body">
                  <span
                    className={`font-black leading-none tracking-tighter ${
                      rank === 1 ? 'text-[54px]' : 'text-[42px]'
                    }`}
                  >
                    {rank}
                  </span>
                  <span
                    className={`mt-1 text-[10px] font-extrabold tracking-[0.14em] uppercase ${
                      rank === 1
                        ? 'rounded-full bg-white/35 px-2.5 py-0.5 text-amber-950'
                        : rank === 2
                          ? 'text-slate-900/85'
                          : 'text-orange-100/95'
                    }`}
                  >
                    {pedestalTitle}
                  </span>
                </div>
              </div>
            </>
          );

          return entryProfileUserId ? (
            <Link
              key={entryKey}
              to={`/user/${entryProfileUserId}`}
              className={`podium-card ${rankClass} no-underline`}
              onMouseMove={handleMouseMove}
              onMouseLeave={handleMouseLeave}
            >
              {cardInner}
            </Link>
          ) : (
            <article
              key={entryKey}
              className={`podium-card ${rankClass}`}
              onMouseMove={handleMouseMove}
              onMouseLeave={handleMouseLeave}
            >
              {cardInner}
            </article>
          );
        })}
      </div>
    </section>
  );
};
