import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useLocation } from 'react-router-dom';
import { useAuth } from './auth';
import { useRealtimeIdleSuspend } from './realtimeIdle';
import { supabase } from './supabase';
import { cfProfile, isCfPrimaryActive } from './cfDataApi';
import { cfRealtime } from './cfRealtime';

export interface PresenceLabelResult {
  isOnline: boolean;
  shortBadge: string | null;
  text: string;
}

export interface ActiveQuizActivity {
  id: string;
  title: string;
  courseCode?: string | null;
}

export function formatPresenceLabel(
  isOnline: boolean,
  lastSeenAt?: string | null,
  showStatus = true,
): PresenceLabelResult | null {
  if (!showStatus) return null;
  if (isOnline) {
    return {
      isOnline: true,
      shortBadge: null,
      text: 'Đang hoạt động',
    };
  }
  if (!lastSeenAt) return null;
  const ts = new Date(lastSeenAt).getTime();
  if (!Number.isFinite(ts)) return null;

  const diffMs = Date.now() - ts;
  if (diffMs < 0) return null;

  const mins = Math.max(1, Math.floor(diffMs / 60_000));
  if (mins < 60) {
    return {
      isOnline: false,
      shortBadge: `${mins}p`,
      text: `Hoạt động ${mins} phút trước`,
    };
  }

  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    return {
      isOnline: false,
      shortBadge: `${hours}g`,
      text: `Hoạt động ${hours} giờ trước`,
    };
  }

  const days = Math.floor(hours / 24);
  if (days <= 7) {
    return {
      isOnline: false,
      shortBadge: null,
      text: `Hoạt động ${days} ngày trước`,
    };
  }

  return null;
}

interface PresenceContextValue {
  onlineUserIds: Set<string>;
  activeQuizByUser: Record<string, ActiveQuizActivity>;
  canSeePresence: boolean;
  isUserOnline: (
    userId?: string | null,
    targetShowStatus?: boolean | null,
    targetLastSeenAt?: string | null,
  ) => boolean;
  setActiveQuizActivity: (quiz: ActiveQuizActivity | null) => void;
  setChatPresenceOpen: (open: boolean) => void;
  getUserActiveQuiz: (
    userId?: string | null,
    targetShowStatus?: boolean | null,
  ) => ActiveQuizActivity | null;
}

const PresenceContext = createContext<PresenceContextValue>({
  onlineUserIds: new Set<string>(),
  activeQuizByUser: {},
  canSeePresence: true,
  isUserOnline: () => false,
  setActiveQuizActivity: () => {},
  setChatPresenceOpen: () => {},
  getUserActiveQuiz: () => null,
});

const PRESENCE_CHANNEL_NAME = 'hnue-server-presence';
const HEARTBEAT_INTERVAL_MS = 180_000;
const ONLINE_FALLBACK_WINDOW_MS = 240_000;

export const PresenceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, profile } = useAuth();
  const { pathname } = useLocation();
  const isRealtimeSuspended = useRealtimeIdleSuspend(45_000);
  const [chatPresenceOpen, setChatPresenceOpen] = useState(false);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());
  const [activeQuizByUser, setActiveQuizByUser] = useState<Record<string, ActiveQuizActivity>>({});
  const [realtimeConnected, setRealtimeConnected] = useState<boolean>(() =>
    isCfPrimaryActive() ? cfRealtime.isConnected() : false,
  );
  const [hasPresenceSnapshot, setHasPresenceSnapshot] = useState(false);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const subscribedRef = useRef(false);
  const lastTouchRef = useRef<number>(0);
  const selfActiveQuizRef = useRef<ActiveQuizActivity | null>(null);

  const canSeePresence = !user || profile?.show_active_status !== false;
  const shouldTrackSelf = Boolean(user?.id && profile?.show_active_status !== false);
  const shouldTrackRef = useRef(shouldTrackSelf);
  shouldTrackRef.current = shouldTrackSelf;

  const isCommunityRoute = useMemo(
    () =>
      pathname.startsWith('/dashboard') ||
      pathname.startsWith('/user/') ||
      pathname.startsWith('/leaderboard'),
    [pathname],
  );

  const cfPrimaryActive = isCfPrimaryActive();
  const shouldConnectPresence = Boolean(
    user?.id &&
      !isRealtimeSuspended &&
      (cfPrimaryActive
        ? canSeePresence || shouldTrackSelf
        : canSeePresence && (isCommunityRoute || chatPresenceOpen)),
  );

  useEffect(() => {
    if (!cfPrimaryActive) {
      setRealtimeConnected(false);
      setHasPresenceSnapshot(false);
      return;
    }
    return cfRealtime.subscribeConnection((connected) => {
      setRealtimeConnected(connected);
      if (!connected) {
        setHasPresenceSnapshot(false);
      }
    });
  }, [cfPrimaryActive]);

  const trackSelf = useCallback(
    (targetUserId?: string | null) => {
      const uid = targetUserId ?? user?.id;
      const compactQuiz = selfActiveQuizRef.current
        ? {
            id: selfActiveQuizRef.current.id,
            title: selfActiveQuizRef.current.title.slice(0, 60),
            courseCode: selfActiveQuizRef.current.courseCode ?? null,
          }
        : null;
      if (isCfPrimaryActive()) {
        if (!uid) return;
        cfRealtime.updatePresence({
          track: shouldTrackRef.current,
          activeQuiz: compactQuiz,
        });
        return;
      }
      if (!shouldTrackRef.current || !uid) return;
      const channel = channelRef.current;
      if (!channel || !subscribedRef.current) return;
      void channel
        .track({
          user_id: uid,
          active_quiz: compactQuiz,
        })
        .catch(() => {});
    },
    [user?.id],
  );

  const setActiveQuizActivity = useCallback(
    (quiz: ActiveQuizActivity | null) => {
      selfActiveQuizRef.current = quiz;
      if (user?.id && shouldTrackRef.current) {
        setActiveQuizByUser((prev) => {
          const next = { ...prev };
          if (quiz) next[user.id] = quiz;
          else delete next[user.id];
          return next;
        });
      }
      trackSelf(user?.id);
    },
    [trackSelf, user?.id],
  );

  const touchLastSeen = useCallback(
    async (force = false) => {
      if (!user?.id || profile?.show_active_status === false) return;
      const now = Date.now();
      const storageKey = `hnue_last_seen_touch_v1:${user.id}`;
      let persistedTs = lastTouchRef.current;
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) persistedTs = Math.max(persistedTs, Number(raw) || 0);
      } catch {
        // ignore storage errors
      }
      // Patch profiles.last_seen_at at most once every 15 minutes under D1 primary (or 3m / 60s under Supabase)
      const cfPrimary = isCfPrimaryActive();
      const minGap = cfPrimary ? 900_000 : force ? 60_000 : 180_000;
      if (now - persistedTs < minGap) return;
      lastTouchRef.current = now;
      try {
        localStorage.setItem(storageKey, String(now));
      } catch {
        // ignore storage errors
      }
      const nextSeenIso = new Date(now).toISOString();
      if (cfPrimary) {
        await cfProfile.update({ last_seen_at: nextSeenIso }).catch(() => {});
        return;
      }
      await supabase
        .from('profiles')
        .update({ last_seen_at: nextSeenIso })
        .eq('id', user.id);
    },
    [profile?.show_active_status, user?.id],
  );

  // Subscribe to server presence (all active routes under RealtimeHub DO; community routes + open chat under Supabase fallback)
  useEffect(() => {
    if (!shouldConnectPresence || !user?.id) {
      subscribedRef.current = false;
      channelRef.current = null;
      setOnlineUserIds(new Set());
      setActiveQuizByUser({});
      setHasPresenceSnapshot(false);
      if (isCfPrimaryActive()) {
        cfRealtime.updatePresence({ subscribe: false, track: false, activeQuiz: null });
      }
      return;
    }

    if (isCfPrimaryActive()) {
      const compactQuiz =
        shouldTrackRef.current && selfActiveQuizRef.current
          ? {
              id: selfActiveQuizRef.current.id,
              title: selfActiveQuizRef.current.title.slice(0, 60),
              courseCode: selfActiveQuizRef.current.courseCode ?? null,
            }
          : null;
      const unsub = cfRealtime.subscribePresence((state) => {
        setHasPresenceSnapshot(true);
        setOnlineUserIds(new Set(Array.isArray(state.onlineUserIds) ? state.onlineUserIds : []));
        setActiveQuizByUser(state.activeQuizByUser ?? {});
      });
      cfRealtime.updatePresence({
        subscribe: canSeePresence,
        track: shouldTrackRef.current,
        activeQuiz: compactQuiz,
      });
      return () => {
        unsub();
      };
    }

    let active = true;
    subscribedRef.current = false;
    const channel = supabase.channel(PRESENCE_CHANNEL_NAME, {
      config: {
        presence: {
          key: user.id,
        },
      },
    });
    channelRef.current = channel;

    const syncOnlineUsers = () => {
      if (!active) return;
      const state = channel.presenceState<{
        user_id?: string;
        active_quiz?: ActiveQuizActivity | null;
      }>();
      const next = new Set<string>();
      const nextQuizzes: Record<string, ActiveQuizActivity> = {};
      for (const key of Object.keys(state)) {
        const metas = state[key] ?? [];
        for (const meta of metas) {
          if (meta?.user_id) {
            next.add(meta.user_id);
            if (meta.active_quiz && meta.active_quiz.id && meta.active_quiz.title) {
              nextQuizzes[meta.user_id] = {
                id: meta.active_quiz.id,
                title: meta.active_quiz.title,
                courseCode: meta.active_quiz.courseCode ?? null,
              };
            }
          }
        }
      }
      setOnlineUserIds(next);
      setActiveQuizByUser(nextQuizzes);
    };

    channel
      .on('presence', { event: 'sync' }, syncOnlineUsers)
      .on('presence', { event: 'join' }, syncOnlineUsers)
      .on('presence', { event: 'leave' }, syncOnlineUsers)
      .subscribe((status) => {
        if (!active) return;
        if (status === 'SUBSCRIBED') {
          subscribedRef.current = true;
          if (shouldTrackRef.current && user?.id) {
            trackSelf(user.id);
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          subscribedRef.current = false;
        }
      });

    return () => {
      active = false;
      subscribedRef.current = false;
      channelRef.current = null;
      void channel.untrack().catch(() => {});
      void supabase.removeChannel(channel);
    };
  }, [shouldConnectPresence, trackSelf, user?.id]);

  // React to user toggling show_active_status on/off or profile loading after SUBSCRIBED
  useEffect(() => {
    if (isCfPrimaryActive()) {
      if (!shouldConnectPresence || !user?.id) return;
      if (shouldTrackSelf) {
        trackSelf(user.id);
      } else {
        cfRealtime.updatePresence({ track: false, activeQuiz: null });
      }
      return;
    }
    const channel = channelRef.current;
    if (!channel || !subscribedRef.current) return;
    if (shouldTrackSelf && user?.id) {
      trackSelf(user.id);
    } else {
      void channel.untrack().catch(() => {});
    }
  }, [shouldConnectPresence, shouldTrackSelf, trackSelf, user?.id]);

  // Sync profiles.last_seen_at (throttled >= 3m) & re-track presence every 45s when visible
  useEffect(() => {
    if (!user?.id || profile?.show_active_status === false) return;

    void touchLastSeen(false);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        trackSelf(user.id);
        void touchLastSeen(false);
      }
    }, HEARTBEAT_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void touchLastSeen(true);
      } else if (document.visibilityState === 'visible') {
        trackSelf(user.id);
        void touchLastSeen(false);
      }
    };

    const onOnline = () => {
      trackSelf(user.id);
      void touchLastSeen(false);
    };

    const onPageHide = () => {
      void touchLastSeen(true);
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [profile?.show_active_status, touchLastSeen, trackSelf, user?.id]);

  const isUserOnline = useCallback(
    (
      targetUserId?: string | null,
      targetShowStatus?: boolean | null,
      targetLastSeenAt?: string | null,
    ): boolean => {
      if (!canSeePresence) return false;
      if (!targetUserId) return false;
      if (targetShowStatus === false) return false;
      if (onlineUserIds.has(targetUserId)) return true;
      // When RealtimeHub WebSocket is live & synced, trust its onlineUserIds snapshot strictly so disconnects update immediately
      if (isCfPrimaryActive() && realtimeConnected && hasPresenceSnapshot) {
        return false;
      }
      if (targetLastSeenAt) {
        const ts = new Date(targetLastSeenAt).getTime();
        if (Number.isFinite(ts)) {
          const diff = Date.now() - ts;
          if (diff >= 0 && diff <= ONLINE_FALLBACK_WINDOW_MS) {
            return true;
          }
        }
      }
      return false;
    },
    [canSeePresence, hasPresenceSnapshot, onlineUserIds, realtimeConnected],
  );

  const getUserActiveQuiz = useCallback(
    (targetUserId?: string | null, targetShowStatus?: boolean | null): ActiveQuizActivity | null => {
      if (!canSeePresence) return null;
      if (!targetUserId) return null;
      if (targetShowStatus === false) return null;
      return activeQuizByUser[targetUserId] ?? null;
    },
    [activeQuizByUser, canSeePresence],
  );

  const value = useMemo<PresenceContextValue>(
    () => ({
      onlineUserIds,
      activeQuizByUser,
      canSeePresence,
      isUserOnline,
      setActiveQuizActivity,
      setChatPresenceOpen,
      getUserActiveQuiz,
    }),
    [
      onlineUserIds,
      activeQuizByUser,
      canSeePresence,
      isUserOnline,
      setActiveQuizActivity,
      setChatPresenceOpen,
      getUserActiveQuiz,
    ],
  );

  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>;
};

export function usePresence(): PresenceContextValue {
  return useContext(PresenceContext);
}
