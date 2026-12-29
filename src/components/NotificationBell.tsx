import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  BellRing,
  BookOpen,
  CheckCheck,
  CheckCircle2,
  Flag,
  Heart,
  LockOpen,
  Receipt,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Trophy,
  UserPlus,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { invalidateCache } from '../lib/cache';
import { cfNotifications, isCfPrimaryActive } from '../lib/cfDataApi';
import { cfRealtime } from '../lib/cfRealtime';
import { fetchPublicProfilesWithFallback } from '../lib/profile';
import { useRealtimeIdleSuspend } from '../lib/realtimeIdle';
import { useQuizSession } from '../lib/quizSession';
import {
  NOTIFICATIONS_SYNCED_EVENT,
  playNotificationChime,
  showBrowserNotification,
} from '../lib/notifyAlert';
import {
  disableWebPush,
  enableWebPush,
  getWebPushStatus,
  type WebPushStatus,
} from '../lib/webPush';
import {
  getFriendMessageText,
  usePresetMessages,
  type PresetMessageItem,
} from '../lib/presetMessages';
import type { NotificationItem } from '../types/database';
import { openDirectChatWithUser } from './FloatingFriendChat';
import { formatVnd } from '../lib/donations';
import { formatPresenceLabel, usePresence } from '../lib/presence';
import { UserAvatar } from './UserAvatar';
import { AppReviewsModal } from './AppReviewsModal';

interface NotificationBellProps {
  userId: string;
}

function formatRelativeTime(isoString: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoString).getTime()) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ngày trước`;
  return new Date(isoString).toLocaleDateString('vi-VN');
}

function getNotificationDisplayInfo(item: NotificationItem) {
  const donorLabel = item.metadata?.is_anonymous
    ? 'Bạn ẩn danh'
    : item.metadata?.donor_name?.trim() || item.actor?.full_name?.trim() || 'Một thành viên';
  const actorName =
    item.type === 'donation_received'
      ? donorLabel
      : item.actor?.full_name?.trim() ||
        (item.type === 'collection_unlocked' || item.type === 'weekly_leaderboard_award'
          ? 'HNUE Quiz'
          : 'Một thành viên');
  const quizTitle =
    typeof item.metadata?.quiz_title === 'string' && item.metadata.quiz_title.trim()
      ? item.metadata.quiz_title
      : 'Bộ đề trắc nghiệm';
  return { actorName, quizTitle };
}

function renderNotificationTypeBadge(type: NotificationItem['type']) {
  const badgeClass =
    type === 'mutual_attempt'
      ? 'bg-amber-500 text-white'
      : type === 'new_follower'
        ? 'bg-sky-500 text-white'
        : type === 'friend_ping'
          ? 'bg-pink-500 text-white'
          : type === 'admin_edited'
            ? 'bg-amber-500 text-white'
            : type === 'question_reported'
              ? 'bg-rose-500 text-white'
              : type === 'donation_received'
                ? 'bg-rose-500 text-white'
                : type === 'collection_order_pending'
                  ? 'bg-amber-500 text-white'
                  : type === 'collection_unlocked'
                    ? 'bg-emerald-500 text-white'
                    : type === 'app_review' || type === 'quiz_rated'
                      ? 'bg-amber-500 text-white'
                      : type === 'weekly_leaderboard_award'
                        ? 'bg-gradient-to-br from-amber-400 to-orange-500 text-white'
                        : 'bg-emerald-500 text-white';

  return (
    <span
      className={`absolute -right-1 -bottom-1 flex h-4 w-4 items-center justify-center rounded-full ring-2 ring-white dark:ring-slate-900 ${badgeClass}`}
    >
      {type === 'mutual_attempt' ? (
        <Trophy className="h-2.5 w-2.5" />
      ) : type === 'new_follower' ? (
        <UserPlus className="h-2.5 w-2.5" />
      ) : type === 'friend_ping' ? (
        <Send className="h-2.5 w-2.5" />
      ) : type === 'report_resolved' ? (
        <CheckCircle2 className="h-2.5 w-2.5" />
      ) : type === 'admin_edited' ? (
        <ShieldCheck className="h-2.5 w-2.5" />
      ) : type === 'question_reported' ? (
        <Flag className="h-2.5 w-2.5" />
      ) : type === 'donation_received' ? (
        <Heart className="h-2.5 w-2.5 fill-current" />
      ) : type === 'collection_order_pending' ? (
        <Receipt className="h-2.5 w-2.5" />
      ) : type === 'collection_unlocked' ? (
        <LockOpen className="h-2.5 w-2.5" />
      ) : type === 'app_review' || type === 'quiz_rated' ? (
        <Star className="h-2.5 w-2.5 fill-current" />
      ) : type === 'weekly_leaderboard_award' ? (
        <Trophy className="h-2.5 w-2.5" />
      ) : (
        <BookOpen className="h-2.5 w-2.5" />
      )}
    </span>
  );
}

function renderNotificationMessage(
  item: NotificationItem,
  presetMessages: PresetMessageItem[],
) {
  const { actorName, quizTitle } = getNotificationDisplayInfo(item);

  if (item.type === 'new_follower') {
    return (
      <>
        <strong className="font-bold text-slate-900 dark:text-white">{actorName}</strong>{' '}
        {item.metadata?.is_mutual
          ? 'vừa theo dõi lại bạn — hai bạn đã là bạn bè'
          : 'vừa bắt đầu theo dõi bạn'}
      </>
    );
  }

  if (item.type === 'friend_ping') {
    const pingText = getFriendMessageText(
      { custom_text: item.metadata?.custom_text, msg_code: item.metadata?.msg_code },
      presetMessages,
    );
    return (
      <>
        <strong className="font-bold text-slate-900 dark:text-white">{actorName}</strong>:{' '}
        <span>“{pingText}”</span>
        {item.quiz_id && (
          <>
            {' '}
            —{' '}
            <strong className="font-semibold text-indigo-700 dark:text-indigo-300">
              {quizTitle}
            </strong>
          </>
        )}
      </>
    );
  }

  if (item.type === 'report_resolved') {
    const qOrder =
      typeof item.metadata?.question_order === 'number'
        ? ` (Câu ${item.metadata.question_order + 1})`
        : '';
    const resolutionNote = item.metadata?.resolution_note?.trim();
    return (
      <>
        <strong className="font-bold text-slate-900 dark:text-white">{actorName}</strong> đã kiểm
        tra và cập nhật câu hỏi{qOrder} theo góp ý của bạn trong{' '}
        <strong className="font-semibold text-emerald-700 dark:text-emerald-300">
          {quizTitle}
        </strong>
        {resolutionNote ? (
          <span className="mt-1 block rounded-lg bg-emerald-50/90 px-2 py-1 text-[11px] font-medium text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
            Phản hồi: “{resolutionNote}”
          </span>
        ) : null}
      </>
    );
  }

  if (item.type === 'question_reported') {
    const qOrder =
      typeof item.metadata?.question_order === 'number'
        ? `Câu ${item.metadata.question_order + 1}`
        : '1 câu hỏi';
    const reason = item.metadata?.report_reason?.trim();
    return (
      <>
        <strong className="font-bold text-slate-900 dark:text-white">{actorName}</strong> vừa báo
        lỗi <strong className="font-semibold text-rose-600 dark:text-rose-400">{qOrder}</strong>{' '}
        trong{' '}
        <strong className="font-semibold text-indigo-700 dark:text-indigo-300">{quizTitle}</strong>
        {reason ? `: “${reason}”` : ''}
      </>
    );
  }

  if (item.type === 'donation_received') {
    const amount = Number(item.metadata?.amount ?? 0);
    const transferCode = item.metadata?.transfer_code?.trim();
    const isPaid = item.metadata?.status === 'paid';
    return (
      <>
        <strong className="font-bold text-slate-900 dark:text-white">{actorName}</strong> vừa gửi
        lượt ủng hộ gói mì{' '}
        <strong className="font-bold text-rose-600 dark:text-rose-400">
          {amount > 0 ? formatVnd(amount) : 'mới'}
        </strong>
        {transferCode ? (
          <>
            {' '}
            (mã{' '}
            <strong className="font-mono font-bold text-slate-800 dark:text-slate-100">
              {transferCode}
            </strong>
            )
          </>
        ) : null}{' '}
        —{' '}
        <span
          className={
            isPaid
              ? 'font-semibold text-emerald-700 dark:text-emerald-300'
              : 'font-semibold text-amber-700 dark:text-amber-300'
          }
        >
          {isPaid ? 'Đã nhận' : 'Chờ duyệt'}
        </span>
        . Bấm để mở Bảng tiếp sức!
      </>
    );
  }

  if (item.type === 'collection_order_pending') {
    const orderCode = item.metadata?.order_code || 'MUA-XXXX';
    const colTitle = item.metadata?.collection_title || 'Tuyển tập bộ đề';
    const amountVnd = Number(item.metadata?.amount_vnd ?? 0);
    return (
      <>
        <strong className="font-bold text-slate-900 dark:text-white">{actorName}</strong> đã xác
        nhận chuyển khoản đơn{' '}
        <strong className="font-mono font-bold text-amber-700 dark:text-amber-300">
          {orderCode}
        </strong>
        {amountVnd > 0 ? ` (${amountVnd.toLocaleString('vi-VN')}đ)` : ''} cho{' '}
        <strong className="font-semibold text-indigo-700 dark:text-indigo-300">
          {colTitle}
        </strong>
      </>
    );
  }

  if (item.type === 'collection_unlocked') {
    const colTitle = item.metadata?.collection_title || 'Tuyển tập bộ đề';
    return (
      <>
        Tuyển tập{' '}
        <strong className="font-semibold text-emerald-700 dark:text-emerald-300">
          {colTitle}
        </strong>{' '}
        đã được mở khóa! Bấm để vào làm trọn bộ ngay.
      </>
    );
  }

  if (item.type === 'app_review') {
    const ratingVal = typeof item.metadata?.rating === 'number' ? item.metadata.rating : 5;
    const commentText = item.metadata?.comment?.trim();
    const isUpdate = Boolean(item.metadata?.is_update);
    return (
      <>
        <strong className="font-bold text-slate-900 dark:text-white">{actorName}</strong>{' '}
        {isUpdate ? 'vừa cập nhật đánh giá Web' : 'vừa đánh giá Web'}{' '}
        <strong className="font-bold text-amber-600 dark:text-amber-400">★ {ratingVal}/5</strong>
        {commentText ? `: “${commentText}”` : ''}
      </>
    );
  }

  if (item.type === 'quiz_rated') {
    const ratingVal = typeof item.metadata?.rating === 'number' ? item.metadata.rating : 5;
    const commentText = item.metadata?.comment?.trim();
    const isUpdate = Boolean(item.metadata?.is_update);
    return (
      <>
        <strong className="font-bold text-slate-900 dark:text-white">{actorName}</strong>{' '}
        {isUpdate ? 'vừa cập nhật đánh giá' : 'vừa đánh giá'}{' '}
        <strong className="font-bold text-amber-600 dark:text-amber-400">★ {ratingVal}/5</strong>{' '}
        cho{' '}
        <strong className="font-semibold text-indigo-700 dark:text-indigo-300">{quizTitle}</strong>
        {commentText ? `: “${commentText}”` : ''}
      </>
    );
  }

  if (item.type === 'admin_edited') {
    const targetType = item.metadata?.target_type;
    const targetTypeLabel =
      targetType === 'study_note'
        ? 'Bài lý thuyết'
        : targetType === 'course'
          ? 'Học phần'
          : 'Bộ đề';
    const targetTitle =
      item.metadata?.target_title?.trim() || item.metadata?.quiz_title?.trim() || targetTypeLabel;
    const editNote = item.metadata?.edit_note?.trim();
    return (
      <>
        <strong className="font-bold text-slate-900 dark:text-white">{actorName}</strong>{' '}
        (Admin) vừa cập nhật {targetTypeLabel}{' '}
        <strong className="font-semibold text-amber-700 dark:text-amber-300">
          {targetTitle}
        </strong>
        {editNote ? `: “${editNote}”` : ''}
      </>
    );
  }

  if (item.type === 'weekly_leaderboard_award') {
    const rank = Number(item.metadata?.rank ?? 1);
    const weekLabel = item.metadata?.week_label || item.metadata?.week_key || 'tuần vừa qua';
    const isCreator = item.metadata?.category === 'creator';
    if (isCreator) {
      const otherAttempts = Number(item.metadata?.other_attempts_count ?? 0);
      return (
        <>
          Chúc mừng bạn đạt{' '}
          <strong className="font-extrabold text-amber-600 dark:text-amber-400">
            Top {rank} Tác giả Tuần ({weekLabel})
          </strong>{' '}
          với{' '}
          <strong className="font-bold text-indigo-700 dark:text-indigo-300">
            {otherAttempts.toLocaleString('vi-VN')} lượt học
          </strong>{' '}
          từ cộng đồng!
        </>
      );
    }
    const totalXp = Number(item.metadata?.total_xp ?? 0);
    const shieldBonus = Number(item.metadata?.shield_bonus ?? 1);
    return (
      <>
        Chúc mừng bạn đạt{' '}
        <strong className="font-extrabold text-amber-600 dark:text-amber-400">
          Top {rank} Học viên Tuần ({weekLabel})
        </strong>{' '}
        với{' '}
        <strong className="font-bold text-indigo-700 dark:text-indigo-300">
          {totalXp.toLocaleString('vi-VN')} XP
        </strong>
        {shieldBonus > 0 ? ` — nhận +${shieldBonus} Khiên bảo vệ tuần này 🛡️` : '!'}
      </>
    );
  }

  return (
    <>
      <strong className="font-bold text-slate-900 dark:text-white">{actorName}</strong>{' '}
      {item.type === 'mutual_attempt'
        ? 'vừa hoàn thành đề '
        : 'vừa chia sẻ đề công khai mới: '}
      <strong className="font-semibold text-indigo-700 dark:text-indigo-300">{quizTitle}</strong>
    </>
  );
}

export const NotificationBell: React.FC<NotificationBellProps> = ({ userId }) => {
  const { isExamFocus } = useQuizSession();
  const { canSeePresence, isUserOnline } = usePresence();
  const presetMessages = usePresetMessages();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [toastItem, setToastItem] = useState<NotificationItem | null>(null);
  const [pushStatus, setPushStatus] = useState<WebPushStatus>('disabled');
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState('');
  const [appReviewsOpen, setAppReviewsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isExamFocusRef = useRef(isExamFocus);
  const wasOpenRef = useRef(false);
  const knownNotificationIdsRef = useRef<Set<string>>(new Set());
  const navigate = useNavigate();

  useEffect(() => {
    isExamFocusRef.current = isExamFocus;
    if (isExamFocus) {
      setToastItem(null);
    }
  }, [isExamFocus]);

  const lastFetchAtRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  const fetchNotifications = useCallback(
    async (options?: { checkToastOnPoll?: boolean }) => {
      lastFetchAtRef.current = Date.now();
      setLoading(true);
      try {
        if (isCfPrimaryActive()) {
          const { items: cfItems, unreadCount: cfUnread } = await cfNotifications.list({
            limit: 20,
          });
          if (options?.checkToastOnPoll && hasLoadedOnceRef.current) {
            const newlyArrived = cfItems.find(
              (x) => !x.is_read && x.type !== 'friend_ping' && !knownNotificationIdsRef.current.has(x.id),
            );
            if (newlyArrived && !isExamFocusRef.current) {
              setToastItem(newlyArrived);
              playNotificationChime();
            }
          }
          knownNotificationIdsRef.current = new Set(cfItems.map((x) => x.id));
          hasLoadedOnceRef.current = true;
          setItems(cfItems);
          setUnreadCount(cfUnread);
          return;
        }

        const [listRes, countRes] = await Promise.all([
          supabase
            .from('notifications')
            .select(
              'id, user_id, actor_id, type, quiz_id, metadata, is_read, created_at, actor:profiles!notifications_actor_id_fkey(id, full_name, avatar_url, last_seen_at, show_active_status)',
            )
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(20),
          supabase
            .from('notifications')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', userId)
            .eq('is_read', false),
        ]);

        if (!listRes.error && listRes.data) {
          const fetched = listRes.data as unknown as NotificationItem[];
          knownNotificationIdsRef.current = new Set(fetched.map((x) => x.id));
          hasLoadedOnceRef.current = true;
          setItems(fetched);
        }
        if (!countRes.error && typeof countRes.count === 'number') {
          setUnreadCount(countRes.count);
        }
      } finally {
        setLoading(false);
      }
    },
    [userId],
  );

  useEffect(() => {
    void fetchNotifications();
  }, [fetchNotifications]);

  useEffect(() => {
    const onFocus = () => {
      if (Date.now() - lastFetchAtRef.current < 120_000) return;
      void fetchNotifications();
    };
    const onSynced = () => {
      void fetchNotifications();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener(NOTIFICATIONS_SYNCED_EVENT, onSynced);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener(NOTIFICATIONS_SYNCED_EVENT, onSynced);
    };
  }, [fetchNotifications]);

  const isRealtimeSuspended = useRealtimeIdleSuspend(45_000);
  const wasSuspendedRef = useRef(false);

  // Realtime subscription for incoming / updated / deleted notifications
  useEffect(() => {
    if (isRealtimeSuspended) {
      wasSuspendedRef.current = true;
      return;
    }
    if (wasSuspendedRef.current) {
      wasSuspendedRef.current = false;
      void fetchNotifications();
    }

    let active = true;

    const handleDeletedNotification = (deletedId?: string | null, clearAll?: boolean) => {
      if (!active) return;
      if (clearAll) {
        setItems([]);
        setUnreadCount(0);
        return;
      }
      if (deletedId) {
        setItems((prev) => {
          const target = prev.find((x) => x.id === deletedId);
          if (target && !target.is_read) {
            setUnreadCount((c) => Math.max(0, c - 1));
          }
          return prev.filter((x) => x.id !== deletedId);
        });
      }
    };

    const handleUpdatedNotification = (updated: Partial<NotificationItem> | undefined) => {
      if (!active || !updated?.id) return;
      setItems((prev) => {
        const oldItem = prev.find((x) => x.id === updated.id);
        if (oldItem && !oldItem.is_read && updated.is_read) {
          setUnreadCount((c) => Math.max(0, c - 1));
        }
        return prev.map((x) => (x.id === updated.id ? { ...x, ...updated } : x));
      });
    };

    const handleInsertedNotification = async (inserted: NotificationItem | undefined) => {
      if (!inserted?.id || !active) return;

      let enriched: NotificationItem = {
        ...inserted,
        metadata: inserted.metadata ?? {},
      };

      if (inserted.actor_id && !enriched.actor) {
        if (isCfPrimaryActive()) {
          const pMap = await fetchPublicProfilesWithFallback([inserted.actor_id]);
          if (!active) return;
          const p = pMap.get(inserted.actor_id);
          if (p) {
            enriched = {
              ...enriched,
              actor: {
                id: p.id,
                full_name: p.full_name,
                avatar_url: p.avatar_url,
              },
            };
          }
        } else {
          const { data: actorProfile } = await supabase
            .from('profiles')
            .select('id, full_name, avatar_url, last_seen_at, show_active_status')
            .eq('id', inserted.actor_id)
            .maybeSingle();

          if (!active) return;
          if (actorProfile) {
            enriched = { ...enriched, actor: actorProfile };
          }
        }
      }

      if (knownNotificationIdsRef.current.has(enriched.id)) {
        return;
      }
      knownNotificationIdsRef.current.add(enriched.id);

      if (enriched.type === 'question_reported' || enriched.type === 'report_resolved') {
        invalidateCache('dashboard:');
        invalidateCache('admin:');
        window.dispatchEvent(
          new CustomEvent('hnue:reports-updated', {
            detail: {
              type: enriched.type,
              quizId: enriched.quiz_id ?? null,
            },
          }),
        );
      }

      setItems((prev) => [enriched, ...prev.filter((x) => x.id !== enriched.id)].slice(0, 20));
      if (!enriched.is_read) {
        setUnreadCount((prev) => prev + 1);
      }

      if (!isExamFocusRef.current && enriched.type !== 'friend_ping') {
        setToastItem(enriched);
        playNotificationChime();
        const { actorName, quizTitle } = getNotificationDisplayInfo(enriched);
        let body = `vừa chia sẻ đề công khai mới: ${quizTitle}`;
        if (enriched.type === 'new_follower') {
          body = enriched.metadata?.is_mutual
            ? 'vừa theo dõi lại bạn — hai bạn đã là bạn bè'
            : 'vừa bắt đầu theo dõi bạn';
        } else if (enriched.type === 'mutual_attempt') {
          body = `vừa hoàn thành đề ${quizTitle}`;
        } else if (enriched.type === 'report_resolved') {
          const resNote = enriched.metadata?.resolution_note?.trim();
          body = `đã kiểm tra và cập nhật câu hỏi theo góp ý của bạn trong ${quizTitle}${resNote ? `: “${resNote}”` : ''}`;
        } else if (enriched.type === 'weekly_leaderboard_award') {
          const rank = Number(enriched.metadata?.rank ?? 1);
          const weekLabel = enriched.metadata?.week_label || 'tuần vừa qua';
          body =
            enriched.metadata?.category === 'creator'
              ? `Chúc mừng Top ${rank} Tác giả Tuần (${weekLabel})!`
              : `Chúc mừng Top ${rank} Học viên Tuần (${weekLabel}) — +1 Khiên bảo vệ!`;
        }
        showBrowserNotification({
          title: `${actorName} • HNUE Quiz`,
          body,
          tag: `notif-${enriched.id}`,
          onClick: () => {
            if (enriched.type === 'weekly_leaderboard_award') {
              navigate('/leaderboard');
            } else if (enriched.type === 'question_reported') {
              navigate(enriched.quiz_id ? `/edit/${enriched.quiz_id}#author-reports` : '/dashboard');
            } else if (enriched.type === 'new_follower' && enriched.actor_id) {
              navigate(`/user/${enriched.actor_id}`);
            } else if (enriched.quiz_id) {
              navigate(`/quiz/${enriched.quiz_id}`);
            } else if (enriched.actor_id) {
              navigate(`/user/${enriched.actor_id}`);
            }
          },
        });
      }
    };

    if (isCfPrimaryActive()) {
      const unsub = cfRealtime.subscribeNotifications((ev) => {
        if (!active) return;
        if (ev.event === 'DELETE') {
          handleDeletedNotification(ev.id, ev.all);
          return;
        }
        if (ev.event === 'UPDATE') {
          if (ev.markAll) {
            const readFlag = ev.is_read !== false;
            setItems((prev) => prev.map((x) => ({ ...x, is_read: readFlag })));
            if (readFlag) setUnreadCount(0);
            return;
          }
          if (Array.isArray(ev.ids) && ev.ids.length > 0) {
            const idSet = new Set(ev.ids);
            const readFlag = ev.is_read !== false;
            setItems((prev) => {
              let newlyRead = 0;
              const next = prev.map((x) => {
                if (!idSet.has(x.id)) return x;
                if (!x.is_read && readFlag) newlyRead += 1;
                return { ...x, is_read: readFlag };
              });
              if (newlyRead > 0) {
                setUnreadCount((c) => Math.max(0, c - newlyRead));
              }
              return next;
            });
          }
          return;
        }
        if (ev.event === 'INSERT' && ev.notification) {
          void handleInsertedNotification(ev.notification as unknown as NotificationItem);
        }
      });

      return () => {
        active = false;
        unsub();
      };
    }

    const channel = supabase
      .channel(`notifications:${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        async (payload) => {
          if (!active) return;

          if (payload.eventType === 'DELETE') {
            const deletedId = (payload.old as { id?: string } | undefined)?.id;
            handleDeletedNotification(deletedId, false);
            return;
          }

          if (payload.eventType === 'UPDATE') {
            handleUpdatedNotification(payload.new as NotificationItem | undefined);
            return;
          }

          if (payload.eventType !== 'INSERT') return;
          await handleInsertedNotification(payload.new as NotificationItem | undefined);
        },
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [fetchNotifications, isRealtimeSuspended, userId]);

  useEffect(() => {
    if (!toastItem) return;
    const timer = window.setTimeout(() => {
      setToastItem(null);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [toastItem]);

  useEffect(() => {
    if (!open) return;
    void getWebPushStatus().then(setPushStatus);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleToggle = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      void fetchNotifications();
    }
  };

  const handleMarkAllRead = useCallback(async () => {
    if (unreadCount === 0 && items.every((i) => i.is_read)) return;
    setItems((prev) => prev.map((item) => ({ ...item, is_read: true })));
    setUnreadCount(0);
    if (isCfPrimaryActive()) {
      await cfNotifications.markAllRead().catch(() => {});
      return;
    }
    await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .eq('is_read', false);
  }, [items, unreadCount, userId]);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      if (unreadCount > 0 || items.some((i) => !i.is_read)) {
        void handleMarkAllRead();
      }
    }
  }, [open, unreadCount, items, handleMarkAllRead]);

  const handleItemClick = async (item: NotificationItem) => {
    setItems((prev) => prev.filter((x) => x.id !== item.id));
    if (!item.is_read) {
      setUnreadCount((prev) => Math.max(0, prev - 1));
    }
    setOpen(false);
    if (isCfPrimaryActive()) {
      void cfNotifications.remove(item.id).catch(() => {});
    } else {
      void supabase.from('notifications').delete().eq('id', item.id).eq('user_id', userId);
    }

  if (item.type === 'admin_edited') {
      if (item.metadata?.target_type === 'study_note' && item.metadata?.target_id) {
        navigate(`/notes/${item.metadata.target_id}`);
        return;
      }
      if (item.metadata?.target_type === 'course' && item.metadata?.target_id) {
        navigate(`/courses/${item.metadata.target_id}`);
        return;
      }
      if (item.quiz_id || item.metadata?.target_id) {
        navigate(`/quiz/${item.quiz_id || item.metadata?.target_id}`);
        return;
      }
    }

    if (item.type === 'weekly_leaderboard_award') {
      navigate('/leaderboard');
      return;
    }

    if (item.type === 'donation_received') {
      navigate('/leaderboard?tab=donations');
      return;
    }

    if (item.type === 'collection_order_pending') {
      navigate('/admin/orders');
      return;
    }

    if (item.type === 'collection_unlocked') {
      const colId = item.metadata?.collection_id;
      navigate(colId ? `/courses?tab=collections&collection=${colId}` : '/courses?tab=collections');
      return;
    }

    if (item.type === 'app_review') {
      setAppReviewsOpen(true);
      return;
    }

    if (item.type === 'quiz_rated') {
      if (item.quiz_id) {
        navigate(`/quiz/${item.quiz_id}`);
      }
      return;
    }

    if (item.type === 'question_reported') {
      if (item.quiz_id) {
        navigate(`/edit/${item.quiz_id}#author-reports`);
      } else {
        navigate('/dashboard');
      }
      return;
    }

    if (item.type === 'friend_ping' && item.actor_id) {
      openDirectChatWithUser({
        id: item.actor_id,
        full_name: item.actor?.full_name ?? null,
        avatar_url: item.actor?.avatar_url ?? null,
      });
      return;
    }

    if (item.type === 'new_follower' && item.actor_id) {
      navigate(`/user/${item.actor_id}`);
    } else if (item.quiz_id) {
      navigate(`/quiz/${item.quiz_id}`);
    } else if (item.actor_id) {
      navigate(`/user/${item.actor_id}`);
    }
  };

  const handleDeleteItem = async (e: React.MouseEvent, item: NotificationItem) => {
    e.stopPropagation();
    setItems((prev) => prev.filter((x) => x.id !== item.id));
    if (!item.is_read) {
      setUnreadCount((prev) => Math.max(0, prev - 1));
    }
    if (isCfPrimaryActive()) {
      await cfNotifications.remove(item.id).catch(() => {});
      return;
    }
    await supabase.from('notifications').delete().eq('id', item.id).eq('user_id', userId);
  };

  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        aria-label="Thông báo"
        aria-expanded={open}
        title="Thông báo"
        className="relative rounded-xl border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:bg-slate-100 sm:p-2 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 py-0.2 text-[10px] leading-tight font-extrabold text-white shadow-xs ring-2 ring-white dark:ring-slate-950">
            {badgeText}
          </span>
        )}
      </button>

      {open && (
        <div className="hnue-pop-in hnue-liquid-popover fixed inset-x-3 top-14 z-50 overflow-hidden rounded-2xl border sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-96">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                Thông báo
              </span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                  {badgeText} mới
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-indigo-600 transition hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/40"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Đánh dấu tất cả đã đọc
              </button>
            )}
          </div>

          {/* Web Push toggle banner */}
          <div className="border-b border-slate-100 bg-slate-50/80 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-100">
                  <BellRing className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <span className="truncate">Thông báo đẩy trên thiết bị này</span>
                </div>
                <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                  {pushStatus === 'enabled'
                    ? 'Đã bật — nhận thông báo ngay cả khi đóng app.'
                    : pushStatus === 'denied'
                      ? 'Đã chặn quyền trên trình duyệt — hãy mở lại trong cài đặt.'
                      : pushStatus === 'ios_install_required'
                        ? 'Trên iPhone, bấm Chia sẻ → Thêm vào Màn hình chính rồi mở app để bật thông báo.'
                        : pushStatus === 'missing_vapid'
                          ? 'Chưa cấu hình VITE_VAPID_PUBLIC_KEY trên bản build này.'
                          : pushStatus === 'unsupported'
                            ? 'Trình duyệt hiện tại chưa hỗ trợ Web Push.'
                            : 'Chưa bật — bật để nhận tin nhắn & đề mới tức thì.'}
                </p>
              </div>
              {pushStatus !== 'ios_install_required' &&
                pushStatus !== 'unsupported' &&
                pushStatus !== 'missing_vapid' && (
                  <button
                    type="button"
                    disabled={pushBusy || pushStatus === 'denied'}
                    onClick={async () => {
                      setPushBusy(true);
                      setPushError('');
                      try {
                        const next =
                          pushStatus === 'enabled'
                            ? await disableWebPush(userId)
                            : await enableWebPush(userId);
                        setPushStatus(next);
                      } catch (err) {
                        setPushError(
                          err instanceof Error ? err.message : 'Không thể cập nhật thông báo đẩy.',
                        );
                      } finally {
                        setPushBusy(false);
                      }
                    }}
                    className={`shrink-0 rounded-lg px-2.5 py-1 text-[10px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      pushStatus === 'enabled'
                        ? 'border border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-indigo-600 text-white hover:bg-indigo-700'
                    }`}
                  >
                    {pushBusy ? '...' : pushStatus === 'enabled' ? 'Đã bật (Tắt)' : 'Bật ngay'}
                  </button>
                )}
            </div>
            {pushError && (
              <p className="mt-1 text-[10px] font-medium text-rose-600 dark:text-rose-400">
                {pushError}
              </p>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {loading && items.length === 0 ? (
              <div className="space-y-2 p-4">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800"
                  />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <Sparkles className="mx-auto mb-2 h-7 w-7 text-slate-300 dark:text-slate-600" />
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Chưa có thông báo nào từ bạn bè đang theo dõi.
                </p>
              </div>
            ) : (
              items.map((item) => {
                const { actorName } = getNotificationDisplayInfo(item);

                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => void handleItemClick(item)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void handleItemClick(item);
                      }
                    }}
                    className={`group flex cursor-pointer items-start gap-3 px-4 py-3 text-left transition ${
                      item.is_read
                        ? 'bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800/60'
                        : 'bg-indigo-50/55 hover:bg-indigo-50 dark:bg-indigo-950/25 dark:hover:bg-indigo-950/40'
                    }`}
                  >
                    <div className="relative shrink-0">
                      {(() => {
                        const actorId = item.actor?.id || item.actor_id;
                        const online = isUserOnline(
                          actorId,
                          item.actor?.show_active_status,
                          item.actor?.last_seen_at,
                        );
                        const presence = formatPresenceLabel(
                          online,
                          item.actor?.last_seen_at,
                          canSeePresence && item.actor?.show_active_status !== false,
                        );
                        return (
                          <UserAvatar
                            src={item.actor?.avatar_url}
                            name={actorName}
                            size="sm"
                            isOnline={online}
                            offlineBadge={presence?.shortBadge ?? null}
                          />
                        );
                      })()}
                      {renderNotificationTypeBadge(item.type)}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                        {renderNotificationMessage(item, presetMessages)}
                      </p>

                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400 dark:text-slate-500">
                        <span>{formatRelativeTime(item.created_at)}</span>
                        {item.type === 'mutual_attempt' &&
                          typeof item.metadata?.score === 'number' && (
                            <span className="rounded bg-amber-100/80 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              Điểm: {Number(item.metadata.score).toFixed(2)}/10
                            </span>
                          )}
                        {item.type === 'new_quiz' && item.metadata?.share_code && (
                          <span className="rounded bg-emerald-100/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                            {item.metadata.share_code}
                          </span>
                        )}
                        {item.type === 'new_follower' && item.metadata?.is_mutual && (
                          <span className="rounded bg-sky-100/80 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                            Bạn bè
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      {!item.is_read && (
                        <span className="mt-1 h-2 w-2 rounded-full bg-indigo-600 dark:bg-indigo-400" />
                      )}
                      <button
                        type="button"
                        onClick={(e) => void handleDeleteItem(e, item)}
                        aria-label="Xóa thông báo"
                        title="Xóa thông báo"
                        className="rounded p-0.5 text-slate-300 opacity-0 transition group-hover:opacity-100 hover:bg-slate-200/70 hover:text-slate-600 dark:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-300"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {toastItem && !isExamFocus && (() => {
        const { actorName } = getNotificationDisplayInfo(toastItem);
        return (
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              const target = toastItem;
              setToastItem(null);
              void handleItemClick(target);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                const target = toastItem;
                setToastItem(null);
                void handleItemClick(target);
              }
            }}
            className="fixed top-16 right-4 z-50 w-[min(calc(100vw-2rem),360px)] cursor-pointer rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-2xl ring-1 ring-slate-900/5 transition-all duration-200 hover:border-indigo-300 hover:bg-slate-50/90 print:hidden dark:border-slate-700 dark:bg-slate-900 dark:ring-white/10 dark:hover:border-indigo-700 dark:hover:bg-slate-800/90"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-indigo-600 dark:text-indigo-400">
                <span className="h-2 w-2 rounded-full bg-indigo-600 dark:bg-indigo-400" />
                Thông báo mới
              </span>
              <button
                type="button"
                aria-label="Đóng thông báo"
                onClick={(e) => {
                  e.stopPropagation();
                  setToastItem(null);
                }}
                className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-start gap-3">
              <div className="relative shrink-0">
                {(() => {
                  const actorId = toastItem.actor?.id || toastItem.actor_id;
                  const online = isUserOnline(
                    actorId,
                    toastItem.actor?.show_active_status,
                    toastItem.actor?.last_seen_at,
                  );
                  const presence = formatPresenceLabel(
                    online,
                    toastItem.actor?.last_seen_at,
                    canSeePresence && toastItem.actor?.show_active_status !== false,
                  );
                  return (
                    <UserAvatar
                      src={toastItem.actor?.avatar_url}
                      name={actorName}
                      size="md"
                      isOnline={online}
                      offlineBadge={presence?.shortBadge ?? null}
                    />
                  );
                })()}
                {renderNotificationTypeBadge(toastItem.type)}
              </div>

              <div className="min-w-0 flex-1">
                <p className="line-clamp-3 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                  {renderNotificationMessage(toastItem, presetMessages)}
                </p>

                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400 dark:text-slate-500">
                  <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                    {formatRelativeTime(toastItem.created_at)}
                  </span>
                  {toastItem.type === 'mutual_attempt' &&
                    typeof toastItem.metadata?.score === 'number' && (
                      <span className="rounded bg-amber-100/80 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        Điểm: {Number(toastItem.metadata.score).toFixed(2)}/10
                      </span>
                    )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      <AppReviewsModal open={appReviewsOpen} onClose={() => setAppReviewsOpen(false)} />
    </div>
  );
};
