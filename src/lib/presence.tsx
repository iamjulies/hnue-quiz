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
import { useAuth } from './auth';
import { supabase } from './supabase';

export interface PresenceLabelResult {
  isOnline: boolean;
  shortBadge: string | null;
  text: string;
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
  canSeePresence: boolean;
  isUserOnline: (userId?: string | null, targetShowStatus?: boolean | null) => boolean;
}

const PresenceContext = createContext<PresenceContextValue>({
  onlineUserIds: new Set<string>(),
  canSeePresence: true,
  isUserOnline: () => false,
});

const PRESENCE_CHANNEL_NAME = 'hnue-server-presence';
const HEARTBEAT_INTERVAL_MS = 60_000;

export const PresenceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, profile } = useAuth();
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());
  const channelRef = useRef<RealtimeChannel | null>(null);
  const lastTouchRef = useRef<number>(0);

  const canSeePresence = !user || profile?.show_active_status !== false;
  const shouldTrackSelf = Boolean(user?.id && profile?.show_active_status !== false);

  const touchLastSeen = useCallback(
    async (force = false) => {
      if (!user?.id || profile?.show_active_status === false) return;
      const now = Date.now();
      if (!force && now - lastTouchRef.current < 25_000) return;
      lastTouchRef.current = now;
      await supabase
        .from('profiles')
        .update({ last_seen_at: new Date(now).toISOString() })
        .eq('id', user.id);
    },
    [profile?.show_active_status, user?.id],
  );

  // Subscribe to global server presence channel
  useEffect(() => {
    let active = true;
    const channel = supabase.channel(PRESENCE_CHANNEL_NAME, {
      config: {
        presence: {
          key: user?.id || `guest-${Math.random().toString(36).slice(2, 9)}`,
        },
      },
    });
    channelRef.current = channel;

    const syncOnlineUsers = () => {
      if (!active) return;
      const state = channel.presenceState<{ user_id?: string }>();
      const next = new Set<string>();
      for (const key of Object.keys(state)) {
        const metas = state[key] ?? [];
        for (const meta of metas) {
          if (meta?.user_id) {
            next.add(meta.user_id);
          }
        }
      }
      setOnlineUserIds(next);
    };

    channel
      .on('presence', { event: 'sync' }, syncOnlineUsers)
      .on('presence', { event: 'join' }, syncOnlineUsers)
      .on('presence', { event: 'leave' }, syncOnlineUsers)
      .subscribe((status) => {
        if (!active || status !== 'SUBSCRIBED') return;
        if (shouldTrackSelf && user?.id) {
          void channel.track({
            user_id: user.id,
            online_at: new Date().toISOString(),
          });
        }
      });

    return () => {
      active = false;
      channelRef.current = null;
      void channel.untrack().catch(() => {});
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  // React to user toggling show_active_status on/off without recreating channel
  useEffect(() => {
    const channel = channelRef.current;
    if (!channel) return;
    if (shouldTrackSelf && user?.id) {
      void channel
        .track({
          user_id: user.id,
          online_at: new Date().toISOString(),
        })
        .catch(() => {});
    } else {
      void channel.untrack().catch(() => {});
    }
  }, [shouldTrackSelf, user?.id]);

  // Sync profiles.last_seen_at on open, every 60s when visible, and on hide/pagehide
  useEffect(() => {
    if (!user?.id || profile?.show_active_status === false) return;

    void touchLastSeen(true);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void touchLastSeen(true);
      }
    }, HEARTBEAT_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void touchLastSeen(true);
      } else if (document.visibilityState === 'visible') {
        void touchLastSeen(false);
      }
    };

    const onPageHide = () => {
      void touchLastSeen(true);
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [profile?.show_active_status, touchLastSeen, user?.id]);

  const isUserOnline = useCallback(
    (targetUserId?: string | null, targetShowStatus?: boolean | null): boolean => {
      if (!canSeePresence) return false;
      if (!targetUserId) return false;
      if (targetShowStatus === false) return false;
      return onlineUserIds.has(targetUserId);
    },
    [canSeePresence, onlineUserIds],
  );

  const value = useMemo<PresenceContextValue>(
    () => ({
      onlineUserIds,
      canSeePresence,
      isUserOnline,
    }),
    [onlineUserIds, canSeePresence, isUserOnline],
  );

  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>;
};

export function usePresence(): PresenceContextValue {
  return useContext(PresenceContext);
}
