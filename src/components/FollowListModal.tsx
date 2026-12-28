import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, UserCheck, UserPlus, Users, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { cfFollows, isCfPrimaryActive } from '../lib/cfDataApi';
import { useAuth } from '../lib/auth';
import { formatPresenceLabel, usePresence } from '../lib/presence';
import { invalidateCache } from '../lib/cache';
import { formatProfileAffiliation } from '../lib/profile';
import type { Profile } from '../types/database';
import { UserAvatar } from './UserAvatar';

type FollowMember = Pick<
  Profile,
  | 'id'
  | 'full_name'
  | 'avatar_url'
  | 'school'
  | 'faculty'
  | 'student_class'
  | 'last_seen_at'
  | 'show_active_status'
>;

interface FollowListModalProps {
  userId: string;
  initialTab: 'followers' | 'following';
  open: boolean;
  onClose: () => void;
  titleName?: string;
  onCountsSync?: (counts: { followersCount: number; followingCount: number }) => void;
  onFollowingDelta?: (delta: number) => void;
  onTargetFollowChange?: (targetId: string, isNowFollowing: boolean) => void;
}

export const FollowListModal: React.FC<FollowListModalProps> = ({
  userId,
  initialTab,
  open,
  onClose,
  titleName,
  onCountsSync,
  onFollowingDelta,
  onTargetFollowChange,
}) => {
  const { user } = useAuth();
  const { canSeePresence, isUserOnline } = usePresence();
  const [activeTab, setActiveTab] = useState<'followers' | 'following'>(initialTab);
  const [followers, setFollowers] = useState<FollowMember[]>([]);
  const [following, setFollowing] = useState<FollowMember[]>([]);
  const [myFollowingIds, setMyFollowingIds] = useState<Set<string>>(new Set());
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !userId) return;
    let active = true;

    async function loadLists() {
      setLoading(true);
      setErrorMsg('');

      if (isCfPrimaryActive() && user) {
        try {
          const cfRes = await cfFollows.getFull(userId);
          if (!active) return;
          setFollowers(cfRes.followers as FollowMember[]);
          setFollowing(cfRes.following as FollowMember[]);
          setMyFollowingIds(new Set(cfRes.myFollowingIds));
          onCountsSync?.({
            followersCount: cfRes.followers.length,
            followingCount: cfRes.following.length,
          });
        } catch {
          if (active) setErrorMsg('Không thể tải danh sách theo dõi. Vui lòng thử lại.');
        } finally {
          if (active) setLoading(false);
        }
        return;
      }

      const needSeparateViewerFollows = Boolean(user && user.id !== userId);

      const [followersRes, followingRes, myFollowsRes] = await Promise.all([
        supabase
          .from('user_follows')
          .select(
            'created_at, profile:profiles!user_follows_follower_id_fkey(id, full_name, avatar_url, school, faculty, student_class, last_seen_at, show_active_status)',
          )
          .eq('following_id', userId)
          .order('created_at', { ascending: false }),
        supabase
          .from('user_follows')
          .select(
            'created_at, profile:profiles!user_follows_following_id_fkey(id, full_name, avatar_url, school, faculty, student_class, last_seen_at, show_active_status)',
          )
          .eq('follower_id', userId)
          .order('created_at', { ascending: false }),
        needSeparateViewerFollows
          ? supabase.from('user_follows').select('following_id').eq('follower_id', user!.id)
          : Promise.resolve({ data: null, error: null }),
      ]);

      if (!active) return;

      if (followersRes.error || followingRes.error) {
        setErrorMsg('Không thể tải danh sách theo dõi. Vui lòng thử lại.');
        setLoading(false);
        return;
      }

      const nextFollowers = (
        (followersRes.data as unknown as Array<{ profile: FollowMember | null }>) ?? []
      )
        .map((r) => r.profile)
        .filter((p): p is FollowMember => Boolean(p));

      const nextFollowing = (
        (followingRes.data as unknown as Array<{ profile: FollowMember | null }>) ?? []
      )
        .map((r) => r.profile)
        .filter((p): p is FollowMember => Boolean(p));

      setFollowers(nextFollowers);
      setFollowing(nextFollowing);

      if (user?.id === userId) {
        setMyFollowingIds(new Set(nextFollowing.map((p) => p.id)));
      } else if (myFollowsRes.data) {
        setMyFollowingIds(
          new Set((myFollowsRes.data as Array<{ following_id: string }>).map((r) => r.following_id)),
        );
      } else {
        setMyFollowingIds(new Set());
      }

      onCountsSync?.({
        followersCount: nextFollowers.length,
        followingCount: nextFollowing.length,
      });
      setLoading(false);
    }

    void loadLists();
    return () => {
      active = false;
    };
  }, [open, userId, user?.id]);

  if (!open) return null;

  const handleToggleQuickFollow = async (targetId: string) => {
    if (!user || targetId === user.id || busyIds.has(targetId)) return;

    const currentlyFollowing = myFollowingIds.has(targetId);
    setBusyIds((prev) => new Set(prev).add(targetId));

    try {
      if (isCfPrimaryActive()) {
        if (currentlyFollowing) {
          await cfFollows.unfollow(targetId);
          setMyFollowingIds((prev) => {
            const next = new Set(prev);
            next.delete(targetId);
            return next;
          });
          invalidateCache('quizzes:courses:');
          onFollowingDelta?.(-1);
          onTargetFollowChange?.(targetId, false);
        } else {
          await cfFollows.follow(targetId);
          setMyFollowingIds((prev) => new Set(prev).add(targetId));
          invalidateCache('quizzes:courses:');
          onFollowingDelta?.(1);
          onTargetFollowChange?.(targetId, true);
        }
      } else if (currentlyFollowing) {
        const { error } = await supabase
          .from('user_follows')
          .delete()
          .eq('follower_id', user.id)
          .eq('following_id', targetId);

        if (!error) {
          setMyFollowingIds((prev) => {
            const next = new Set(prev);
            next.delete(targetId);
            return next;
          });
          invalidateCache('quizzes:courses:');
          onFollowingDelta?.(-1);
          onTargetFollowChange?.(targetId, false);
        }
      } else {
        const { error } = await supabase.from('user_follows').insert({
          follower_id: user.id,
          following_id: targetId,
        });

        if (!error) {
          setMyFollowingIds((prev) => new Set(prev).add(targetId));
          invalidateCache('quizzes:courses:');
          onFollowingDelta?.(1);
          onTargetFollowChange?.(targetId, true);
        }
      }
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(targetId);
        return next;
      });
    }
  };

  const visibleList = activeTab === 'followers' ? followers : following;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Danh sách theo dõi"
    >
      <div
        className="flex max-h-[82vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
              <Users className="h-4.5 w-4.5 shrink-0 text-indigo-500" />
              <span className="truncate">
                {titleName ? `Kết nối của ${titleName}` : 'Danh sách kết nối'}
              </span>
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-2 gap-2 border-b border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
          <button
            type="button"
            onClick={() => setActiveTab('followers')}
            className={`rounded-xl px-3 py-2 text-xs font-bold transition ${
              activeTab === 'followers'
                ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-800 dark:text-indigo-400'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Người theo dõi ({followers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('following')}
            className={`rounded-xl px-3 py-2 text-xs font-bold transition ${
              activeTab === 'following'
                ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-800 dark:text-indigo-400'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Đang theo dõi ({following.length})
          </button>
        </div>

        {/* List Content */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4">
          {loading ? (
            <div className="space-y-2.5 py-2">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-14 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800/70"
                />
              ))}
            </div>
          ) : errorMsg ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-center text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {errorMsg}
            </div>
          ) : visibleList.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              <Users className="mx-auto mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" />
              {activeTab === 'followers'
                ? 'Chưa có ai theo dõi thành viên này.'
                : 'Chưa theo dõi thành viên nào.'}
            </div>
          ) : (
            <div className="space-y-2">
              {visibleList.map((member) => {
                const displayName = member.full_name?.trim() || 'Thành viên';
                const affiliation = formatProfileAffiliation(member);
                const isSelf = user?.id === member.id;
                const isFollowingMember = myFollowingIds.has(member.id);
                const isBusy = busyIds.has(member.id);
                const targetPath = isSelf ? '/user/profile' : `/user/${member.id}`;

                return (
                  <div
                    key={member.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-2.5 transition hover:border-indigo-200 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-indigo-900/60 dark:hover:bg-slate-800/60"
                  >
                    <Link
                      to={targetPath}
                      onClick={onClose}
                      className="flex min-w-0 flex-1 items-center gap-3"
                    >
                      {(() => {
                        const online = isUserOnline(
                          member.id,
                          member.show_active_status,
                          member.last_seen_at,
                        );
                        const presence = formatPresenceLabel(
                          online,
                          member.last_seen_at,
                          canSeePresence && member.show_active_status !== false,
                        );
                        return (
                          <UserAvatar
                            src={member.avatar_url}
                            name={displayName}
                            size="md"
                            isOnline={online}
                            offlineBadge={presence?.shortBadge ?? null}
                          />
                        );
                      })()}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                            {displayName}
                          </span>
                          {isSelf && (
                            <span className="shrink-0 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                              Bạn
                            </span>
                          )}
                        </div>
                        {affiliation ? (
                          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {affiliation}
                          </p>
                        ) : (
                          <p className="text-[11px] text-slate-400 dark:text-slate-500">
                            Xem hồ sơ học tập
                          </p>
                        )}
                      </div>
                    </Link>

                    {user && !isSelf && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleQuickFollow(member.id)}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold transition disabled:opacity-60 ${
                          isFollowingMember
                            ? 'border border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:border-rose-800 dark:hover:bg-rose-950/50 dark:hover:text-rose-300'
                            : 'bg-indigo-600 text-white hover:bg-indigo-700'
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : isFollowingMember ? (
                          <>
                            <UserCheck className="h-3.5 w-3.5" /> Đang theo dõi
                          </>
                        ) : (
                          <>
                            <UserPlus className="h-3.5 w-3.5" /> Theo dõi
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
