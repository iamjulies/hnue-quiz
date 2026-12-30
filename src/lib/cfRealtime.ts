import { isCfPrimaryActive } from './cfDataApi';
import { PUBLIC_CACHE_URL, supabase } from './supabase';

export interface RealtimeActiveQuiz {
  id: string;
  title: string;
  courseCode?: string | null;
}

export interface PresenceStateRealtimeEvent {
  type: 'presence_state';
  onlineUserIds: string[];
  activeQuizByUser: Record<string, RealtimeActiveQuiz>;
}

export interface NotificationRealtimeEvent {
  type: 'notification';
  event: 'INSERT' | 'UPDATE' | 'DELETE';
  notification?: Record<string, unknown>;
  id?: string | null;
  ids?: string[];
  markAll?: boolean;
  all?: boolean;
  is_read?: boolean;
}

export interface FriendMessageRealtimeEvent {
  type: 'friend_message';
  event: 'INSERT' | 'UPDATE' | 'MARK_READ';
  message?: Record<string, unknown>;
  senderId?: string;
  readerId?: string;
}

export interface TypingRealtimeEvent {
  type: 'typing';
  fromUserId: string;
  toUserId: string;
  isTyping: boolean;
}

export interface OrderUpdateRealtimeEvent {
  type: 'order_update';
  event: 'UPDATE';
  order: {
    id: string | null;
    collection_id: string;
    user_id: string;
    status: string;
  };
}

export interface DonationUpdateRealtimeEvent {
  type: 'donation_update';
  event: 'INSERT' | 'UPDATE' | 'DELETE';
  donation: Record<string, unknown>;
}

export interface LiveQuizCountsRealtimeEvent {
  type: 'live_quiz_counts';
  counts: Record<string, number>;
  totalOnline: number;
  inExamCount?: number;
  updatedAt?: string;
}

type Listener<T> = (event: T) => void;

class CfRealtimeHubClient {
  private ws: WebSocket | null = null;
  private socketConnected = false;
  private connectedUserId: string | null = null;
  private connecting = false;
  private reconnectTimer: number | null = null;
  private closeGraceTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private reconnectAttempts = 0;
  private authInitialized = false;

  private connectionListeners = new Set<Listener<boolean>>();
  private presenceListeners = new Set<Listener<PresenceStateRealtimeEvent>>();
  private notificationListeners = new Set<Listener<NotificationRealtimeEvent>>();
  private messageListeners = new Set<Listener<FriendMessageRealtimeEvent>>();
  private typingListeners = new Set<Listener<TypingRealtimeEvent>>();
  private orderListeners = new Set<Listener<OrderUpdateRealtimeEvent>>();
  private donationListeners = new Set<Listener<DonationUpdateRealtimeEvent>>();
  private liveCountsListeners = new Set<Listener<LiveQuizCountsRealtimeEvent>>();

  private desiredPresence: {
    subscribe: boolean;
    track: boolean;
    activeQuiz: RealtimeActiveQuiz | null;
  } = {
    subscribe: false,
    track: false,
    activeQuiz: null,
  };

  private get totalListeners(): number {
    return (
      this.presenceListeners.size +
      this.notificationListeners.size +
      this.messageListeners.size +
      this.typingListeners.size +
      this.orderListeners.size +
      this.donationListeners.size +
      this.liveCountsListeners.size +
      (this.desiredPresence.track || this.desiredPresence.activeQuiz ? 1 : 0)
    );
  }

  private setSocketConnected(connected: boolean) {
    if (this.socketConnected === connected) return;
    this.socketConnected = connected;
    for (const cb of this.connectionListeners) {
      cb(connected);
    }
  }

  public isConnected(): boolean {
    return this.socketConnected && Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  public subscribeConnection(cb: Listener<boolean>): () => void {
    this.connectionListeners.add(cb);
    cb(this.isConnected());
    return () => {
      this.connectionListeners.delete(cb);
    };
  }

  private ensureBrowserInit() {
    if (this.authInitialized || typeof window === 'undefined') return;
    this.authInitialized = true;

    supabase.auth.onAuthStateChange((event, session) => {
      if (!isCfPrimaryActive()) return;
      if (event === 'SIGNED_OUT' || !session?.access_token) {
        this.teardownSocket();
        return;
      }
      const nextUid = session.user?.id ?? null;
      if (this.connectedUserId && nextUid && this.connectedUserId !== nextUid) {
        this.teardownSocket();
      }
      if (this.totalListeners > 0) {
        void this.ensureConnected();
      }
    });

    window.addEventListener('online', () => {
      if (this.totalListeners > 0 && isCfPrimaryActive()) {
        this.reconnectAttempts = 0;
        void this.ensureConnected();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (
        document.visibilityState === 'visible' &&
        this.totalListeners > 0 &&
        isCfPrimaryActive() &&
        (!this.ws || this.ws.readyState !== WebSocket.OPEN)
      ) {
        void this.ensureConnected();
      }
    });

    window.addEventListener('pagehide', (ev) => {
      if (!ev.persisted) {
        this.teardownSocket();
      }
    });

    window.addEventListener('pageshow', () => {
      if (this.totalListeners > 0 && isCfPrimaryActive()) {
        this.reconnectAttempts = 0;
        void this.ensureConnected();
      }
    });
  }

  private scheduleCloseIfIdle() {
    if (this.closeGraceTimer !== null || typeof window === 'undefined') return;
    this.closeGraceTimer = window.setTimeout(() => {
      this.closeGraceTimer = null;
      if (this.totalListeners === 0) {
        this.teardownSocket();
      }
    }, 1500);
  }

  private cancelIdleClose() {
    if (this.closeGraceTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.closeGraceTimer);
      this.closeGraceTimer = null;
    }
  }

  private teardownSocket() {
    this.cancelIdleClose();
    if (this.reconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.connecting = false;
    this.connectedUserId = null;
    this.setSocketConnected(false);
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.onopen = null;
        sock.onmessage = null;
        sock.onerror = null;
        sock.onclose = null;
        sock.close(1000, 'Client idle');
      } catch {
        // ignore close errors
      }
    }
  }

  private startHeartbeat() {
    if (typeof window === 'undefined') return;
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
    }
    this.heartbeatTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send('ping');
        } catch {
          // ignore
        }
      }
    }, 35_000);
  }

  private scheduleReconnect() {
    if (typeof window === 'undefined') return;
    if (this.totalListeners === 0 || !isCfPrimaryActive()) return;
    if (this.reconnectTimer !== null) return;
    const delayMs = Math.min(30_000, 1000 * Math.pow(2, this.reconnectAttempts));
    this.reconnectAttempts = Math.min(this.reconnectAttempts + 1, 5);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.totalListeners > 0) {
        void this.ensureConnected();
      }
    }, delayMs);
  }

  private sendRaw(payload: string | Record<string, unknown>) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
    } catch {
      // ignore send errors
    }
  }

  private syncInitialSubscriptions() {
    if (
      this.desiredPresence.subscribe ||
      this.desiredPresence.track ||
      this.desiredPresence.activeQuiz
    ) {
      this.sendRaw({
        type: 'presence',
        subscribe: this.desiredPresence.subscribe,
        track: this.desiredPresence.track,
        activeQuiz: this.desiredPresence.activeQuiz,
      });
    }
    if (this.donationListeners.size > 0) {
      this.sendRaw({ type: 'donations', subscribe: true });
    }
    if (this.liveCountsListeners.size > 0) {
      this.sendRaw({ type: 'live_counts', subscribe: true });
    }
  }

  private async ensureConnected() {
    if (typeof window === 'undefined' || !isCfPrimaryActive()) return;
    this.ensureBrowserInit();
    this.cancelIdleClose();

    if (this.totalListeners === 0) return;
    if (
      this.connecting ||
      (this.ws &&
        (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING))
    ) {
      return;
    }

    this.connecting = true;
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const token = session?.access_token;
      const uid = session?.user?.id ?? null;
      if (!token || !uid || this.totalListeners === 0) {
        this.connecting = false;
        return;
      }

      const wsBase = PUBLIC_CACHE_URL.replace(/^https:\/\//i, 'wss://').replace(
        /^http:\/\//i,
        'ws://',
      );
      const wsUrl = `${wsBase}/api/cf/ws?token=${encodeURIComponent(token)}`;
      const sock = new WebSocket(wsUrl);
      this.ws = sock;
      this.connectedUserId = uid;

      sock.onopen = () => {
        if (this.ws !== sock) return;
        this.connecting = false;
        this.reconnectAttempts = 0;
        this.setSocketConnected(true);
        this.startHeartbeat();
        this.syncInitialSubscriptions();
      };

      sock.onmessage = (ev) => {
        if (typeof ev.data !== 'string' || ev.data === 'pong') return;
        let msg: Record<string, unknown> | null = null;
        try {
          msg = JSON.parse(ev.data) as Record<string, unknown>;
        } catch {
          return;
        }
        if (!msg || typeof msg.type !== 'string') return;

        switch (msg.type) {
          case 'presence_state':
            for (const cb of this.presenceListeners) {
              cb(msg as unknown as PresenceStateRealtimeEvent);
            }
            break;
          case 'notification':
            for (const cb of this.notificationListeners) {
              cb(msg as unknown as NotificationRealtimeEvent);
            }
            break;
          case 'friend_message':
            for (const cb of this.messageListeners) {
              cb(msg as unknown as FriendMessageRealtimeEvent);
            }
            break;
          case 'typing':
            for (const cb of this.typingListeners) {
              cb(msg as unknown as TypingRealtimeEvent);
            }
            break;
          case 'order_update':
            for (const cb of this.orderListeners) {
              cb(msg as unknown as OrderUpdateRealtimeEvent);
            }
            break;
          case 'donation_update':
            for (const cb of this.donationListeners) {
              cb(msg as unknown as DonationUpdateRealtimeEvent);
            }
            break;
          case 'live_quiz_counts':
            for (const cb of this.liveCountsListeners) {
              cb(msg as unknown as LiveQuizCountsRealtimeEvent);
            }
            break;
          default:
            break;
        }
      };

      sock.onerror = () => {
        // onclose handles reconnect
      };

      sock.onclose = () => {
        if (this.ws === sock) {
          this.ws = null;
          this.connecting = false;
          this.connectedUserId = null;
          this.setSocketConnected(false);
          if (this.heartbeatTimer !== null && typeof window !== 'undefined') {
            window.clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
          }
          if (this.totalListeners > 0) {
            this.scheduleReconnect();
          }
        }
      };
    } catch {
      this.connecting = false;
      if (this.totalListeners > 0) {
        this.scheduleReconnect();
      }
    }
  }

  public subscribePresence(cb: Listener<PresenceStateRealtimeEvent>): () => void {
    this.presenceListeners.add(cb);
    void this.ensureConnected();
    return () => {
      this.presenceListeners.delete(cb);
      if (this.presenceListeners.size === 0) {
        this.updatePresence({ subscribe: false });
      }
      if (this.totalListeners === 0) {
        this.scheduleCloseIfIdle();
      }
    };
  }

  public updatePresence(opts: {
    subscribe?: boolean;
    track?: boolean;
    activeQuiz?: RealtimeActiveQuiz | null;
  }) {
    if (typeof opts.subscribe === 'boolean') {
      this.desiredPresence.subscribe = opts.subscribe;
    }
    if (typeof opts.track === 'boolean') {
      this.desiredPresence.track = opts.track;
    }
    if (opts.activeQuiz !== undefined) {
      this.desiredPresence.activeQuiz = opts.activeQuiz;
    }
    if (this.desiredPresence.track || this.desiredPresence.subscribe || this.desiredPresence.activeQuiz) {
      void this.ensureConnected();
    } else if (this.totalListeners === 0) {
      this.scheduleCloseIfIdle();
    }
    this.sendRaw({
      type: 'presence',
      subscribe: this.desiredPresence.subscribe,
      track: this.desiredPresence.track,
      activeQuiz: this.desiredPresence.activeQuiz,
    });
  }

  public subscribeNotifications(cb: Listener<NotificationRealtimeEvent>): () => void {
    this.notificationListeners.add(cb);
    void this.ensureConnected();
    return () => {
      this.notificationListeners.delete(cb);
      if (this.totalListeners === 0) {
        this.scheduleCloseIfIdle();
      }
    };
  }

  public subscribeFriendMessages(cb: Listener<FriendMessageRealtimeEvent>): () => void {
    this.messageListeners.add(cb);
    void this.ensureConnected();
    return () => {
      this.messageListeners.delete(cb);
      if (this.totalListeners === 0) {
        this.scheduleCloseIfIdle();
      }
    };
  }

  public subscribeTyping(cb: Listener<TypingRealtimeEvent>): () => void {
    this.typingListeners.add(cb);
    void this.ensureConnected();
    return () => {
      this.typingListeners.delete(cb);
      if (this.totalListeners === 0) {
        this.scheduleCloseIfIdle();
      }
    };
  }

  public sendTyping(toUserId: string, isTyping: boolean) {
    if (!toUserId) return;
    this.sendRaw({
      type: 'typing',
      toUserId,
      isTyping,
    });
  }

  public subscribeOrders(cb: Listener<OrderUpdateRealtimeEvent>): () => void {
    this.orderListeners.add(cb);
    void this.ensureConnected();
    return () => {
      this.orderListeners.delete(cb);
      if (this.totalListeners === 0) {
        this.scheduleCloseIfIdle();
      }
    };
  }

  public subscribeDonations(cb: Listener<DonationUpdateRealtimeEvent>): () => void {
    const wasEmpty = this.donationListeners.size === 0;
    this.donationListeners.add(cb);
    void this.ensureConnected();
    if (wasEmpty) {
      this.sendRaw({ type: 'donations', subscribe: true });
    }
    return () => {
      this.donationListeners.delete(cb);
      if (this.donationListeners.size === 0) {
        this.sendRaw({ type: 'donations', subscribe: false });
      }
      if (this.totalListeners === 0) {
        this.scheduleCloseIfIdle();
      }
    };
  }

  public subscribeLiveQuizCounts(cb: Listener<LiveQuizCountsRealtimeEvent>): () => void {
    const wasEmpty = this.liveCountsListeners.size === 0;
    this.liveCountsListeners.add(cb);
    void this.ensureConnected();
    if (wasEmpty) {
      this.sendRaw({ type: 'live_counts', subscribe: true });
    }
    return () => {
      this.liveCountsListeners.delete(cb);
      if (this.liveCountsListeners.size === 0) {
        this.sendRaw({ type: 'live_counts', subscribe: false });
      }
      if (this.totalListeners === 0) {
        this.scheduleCloseIfIdle();
      }
    };
  }
}

export const cfRealtime = new CfRealtimeHubClient();
