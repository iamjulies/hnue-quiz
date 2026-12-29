import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { MessageCircle, X } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { usePresence } from '../lib/presence';
import { useRealtimeIdleSuspend } from '../lib/realtimeIdle';
import { COURSES_CACHE_KEY, fetchAllCourses, filterVisibleCourses } from '../lib/courses';
import { getCached, loadSWR } from '../lib/cache';
import {
  editFriendMessage,
  getFriendMessageText,
  parseStickerId,
  recallFriendMessage,
  sendFriendPing,
  usePresetMessages,
} from '../lib/presetMessages';
import {
  NOTIFICATIONS_SYNCED_EVENT,
  playNotificationChime,
  showBrowserNotification,
} from '../lib/notifyAlert';
import { supabase } from '../lib/supabase';
import { cfMessages, cfProfile, isCfPrimaryActive } from '../lib/cfDataApi';
import { cfRealtime } from '../lib/cfRealtime';
import {
  fetchPublicProfilesWithFallback,
  searchPublicProfiles,
  type PublicProfileSearchItem,
} from '../lib/profile';
import type { Course, FriendMessage, FriendMessageReaction } from '../types/database';
import { UserAvatar } from './UserAvatar';
import { ChatFriendsDrawer } from './chat/ChatFriendsDrawer';
import { ChatConversationPane } from './chat/ChatConversationPane';
import {
  STUDY_NOTES,
  buildConversationsSummary,
  fetchAllFriendMessagesList,
  fetchConversationMessagesPage,
  fetchQuizMetaMapByIds,
  loadChatPickerQuizzes,
  loadFriendChatDirectory,
  mergeMessagesList,
  resolveIncomingToastDetails,
  type FriendProfileSummary,
  type QuizMiniMeta,
} from './chat/chatHelpers';

interface FloatingFriendChatProps {
  isExamFocus: boolean;
}

export const OPEN_DIRECT_CHAT_EVENT = 'hnue-open-direct-chat';

export interface OpenDirectChatTarget {
  id: string;
  full_name?: string | null;
  avatar_url?: string | null;
}

export function openDirectChatWithUser(targetUser: OpenDirectChatTarget): void {
  if (typeof window === 'undefined' || !targetUser?.id) return;
  window.dispatchEvent(
    new CustomEvent<OpenDirectChatTarget>(OPEN_DIRECT_CHAT_EVENT, { detail: targetUser }),
  );
}

export const FloatingFriendChat: React.FC<FloatingFriendChatProps> = ({ isExamFocus }) => {
  const { user, profile, refreshProfile } = useAuth();
  const isRealtimeSuspended = useRealtimeIdleSuspend(45_000);
  const wasRealtimeSuspendedRef = useRef(false);
  const lastPopupLoadAtRef = useRef(0);
  const { canSeePresence, isUserOnline, getUserActiveQuiz, setChatPresenceOpen } = usePresence();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const presetMessages = usePresetMessages();

  const [open, setOpen] = useState(false);

  useEffect(() => {
    setChatPresenceOpen(open);
    return () => setChatPresenceOpen(false);
  }, [open, setChatPresenceOpen]);

  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list');

  const [friends, setFriends] = useState<FriendProfileSummary[]>([]);
  const [followingIdsSet, setFollowingIdsSet] = useState<Set<string>>(() => new Set());
  const [followerIdsSet, setFollowerIdsSet] = useState<Set<string>>(() => new Set());
  const [chatListTab, setChatListTab] = useState<'friends' | 'strangers'>('friends');
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [friendSearch, setFriendSearch] = useState('');
  const [remoteUsers, setRemoteUsers] = useState<PublicProfileSearchItem[]>([]);
  const [searchingRemoteUsers, setSearchingRemoteUsers] = useState(false);
  const [selectedFriendId, setSelectedFriendId] = useState('');

  const [messages, setMessages] = useState<FriendMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [hasMoreByFriend, setHasMoreByFriend] = useState<Record<string, boolean>>({});
  const [loadingMoreFriendId, setLoadingMoreFriendId] = useState<string | null>(null);
  const fetchedConversationFriendsRef = useRef<Set<string>>(new Set());
  const suppressAutoScrollRef = useRef(false);

  const [courses, setCourses] = useState<Course[]>(() => {
    const cached = getCached<Course[]>(COURSES_CACHE_KEY, 30 * 60 * 1000, { persist: true });
    return cached ? filterVisibleCourses(cached.data) : [];
  });
  const [quizMetaMap, setQuizMetaMap] = useState<Record<string, QuizMiniMeta>>({});
  const [pickerQuizzes, setPickerQuizzes] = useState<QuizMiniMeta[]>([]);
  const [loadingQuizzes, setLoadingQuizzes] = useState(false);

  // Smart QuizPicker states
  const [showQuizPicker, setShowQuizPicker] = useState(false);
  const [quizSearch, setQuizSearch] = useState('');
  const [quizCourseFilter, setQuizCourseFilter] = useState('');
  const [quizGroupFilter, setQuizGroupFilter] = useState<'all' | 'mine' | 'saved' | 'recent'>(
    'all',
  );
  const [attachedQuizId, setAttachedQuizId] = useState<string | null>(null);

  // Message composer states
  const [messageText, setMessageText] = useState('');
  const [showQuickChips, setShowQuickChips] = useState(true);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [isNarrowScreen, setIsNarrowScreen] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 639px)').matches
      : false,
  );
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Realtime typing indicator states (zero DB writes)
  const [typingByFriend, setTypingByFriend] = useState<Record<string, boolean>>({});
  const typingTimersRef = useRef<Record<string, number>>({});
  const lastMessagesFetchAtRef = useRef<number>(0);
  const lastTypingEmitRef = useRef<{ targetId: string; ts: number; isTyping: boolean }>({
    targetId: '',
    ts: 0,
    isTyping: false,
  });
  const typingSendChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const typingSendTargetRef = useRef<string | null>(null);

  // IG Notes picker state
  const [showNotePicker, setShowNotePicker] = useState(false);
  const [savingNote, setSavingNote] = useState(false);

  // Reaction menu & Reply & Emoji/Sticker picker states
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(null);
  const [reactionEmojiPickerMsgId, setReactionEmojiPickerMsgId] = useState<string | null>(null);
  const [replyingToMsg, setReplyingToMsg] = useState<FriendMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<FriendMessage | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [showComposerEmoji, setShowComposerEmoji] = useState(false);
  const [showStickerPicker, setShowStickerPicker] = useState(false);
  const messageRefsMap = useRef<Record<string, HTMLDivElement | null>>({});
  const [chatToast, setChatToast] = useState<{
    id: string;
    senderId: string;
    senderName: string;
    senderAvatar: string;
    msgText: string;
    quizTitle?: string | null;
  } | null>(null);

  const [notesCanScrollLeft, setNotesCanScrollLeft] = useState(false);
  const [notesCanScrollRight, setNotesCanScrollRight] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const notesStripRef = useRef<HTMLDivElement | null>(null);
  const messagesCountRef = useRef(0);
  messagesCountRef.current = messages.length;
  const prevScrollCtxRef = useRef<{
    open: boolean;
    friendId: string | null;
    mobileView: 'list' | 'chat';
    count: number;
  }>({ open: false, friendId: null, mobileView: 'list', count: 0 });

  const updateNotesScrollState = useCallback(() => {
    const el = notesStripRef.current;
    if (!el) {
      setNotesCanScrollLeft(false);
      setNotesCanScrollRight(false);
      return;
    }
    setNotesCanScrollLeft(el.scrollLeft > 4);
    setNotesCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  const shouldHide = !user || isExamFocus || pathname.startsWith('/quiz');

  const openRef = useRef(open);
  const mobileViewRef = useRef(mobileView);
  const selectedFriendIdRef = useRef(selectedFriendId);
  const friendsRef = useRef(friends);
  const presetMessagesRef = useRef(presetMessages);
  const quizMetaMapRef = useRef(quizMetaMap);
  const shouldHideRef = useRef(shouldHide);

  useEffect(() => {
    openRef.current = open;
    if (open) setChatToast(null);
  }, [open]);
  useEffect(() => {
    mobileViewRef.current = mobileView;
  }, [mobileView]);
  useEffect(() => {
    selectedFriendIdRef.current = selectedFriendId;
  }, [selectedFriendId]);
  useEffect(() => {
    friendsRef.current = friends;
  }, [friends]);
  useEffect(() => {
    presetMessagesRef.current = presetMessages;
  }, [presetMessages]);
  useEffect(() => {
    quizMetaMapRef.current = quizMetaMap;
  }, [quizMetaMap]);
  useEffect(() => {
    shouldHideRef.current = shouldHide;
    if (shouldHide) setChatToast(null);
  }, [shouldHide]);

  useEffect(() => {
    if (!chatToast) return;
    const timer = window.setTimeout(() => setChatToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [chatToast]);

  const courseById = useMemo(() => {
    const map = new Map<string, Course>();
    for (const c of courses) map.set(c.id, c);
    return map;
  }, [courses]);

  const unreadCount = useMemo(() => {
    if (!user?.id) return 0;
    return messages.filter((m) => m.recipient_id === user.id && !m.is_read).length;
  }, [messages, user?.id]);

  // Preset messages filtered by whether a quiz is attached
  const composerPresetMessages = useMemo(() => {
    const targetCat = attachedQuizId ? 'quiz' : 'quick';
    const filtered = presetMessages.filter((m) => m.category === targetCat);
    return filtered.length > 0 ? filtered : presetMessages;
  }, [attachedQuizId, presetMessages]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsNarrowScreen(mq.matches);
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, []);

  useEffect(() => {
    const el = composerTextareaRef.current;
    if (!el) return;
    if (!messageText) {
      el.style.height = '';
      return;
    }
    el.style.height = 'auto';
    el.style.height = `${Math.max(38, Math.min(el.scrollHeight, 112))}px`;
  }, [messageText, open, selectedFriendId]);

  const fetchQuizMetaByIds = useCallback(async (ids: string[]) => {
    const foundMap = await fetchQuizMetaMapByIds(ids);
    if (foundMap.size > 0) {
      setQuizMetaMap((prev) => {
        const next = { ...prev };
        for (const [id, meta] of foundMap.entries()) {
          next[id] = {
            ...(prev[id] ?? {}),
            ...meta,
            question_count: meta.question_count || prev[id]?.question_count || 0,
          };
        }
        return next;
      });
    }
  }, []);

  const fetchAllMessages = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!user?.id) return;
      const shouldShowLoader = !options?.silent && messagesCountRef.current === 0;
      if (shouldShowLoader) {
        setLoadingMessages(true);
      }
      try {
        const rows = await fetchAllFriendMessagesList(user.id);
        if (rows) {
          lastMessagesFetchAtRef.current = Date.now();
          setMessages((prev) => mergeMessagesList(prev, rows));
          const quizIds = rows.map((r) => r.quiz_id).filter((id): id is string => Boolean(id));
          if (quizIds.length > 0) {
            void fetchQuizMetaByIds(quizIds);
          }
        }
      } finally {
        if (shouldShowLoader) {
          setLoadingMessages(false);
        }
      }
    },
    [fetchQuizMetaByIds, user?.id],
  );

  const fetchConversationMessages = useCallback(
    async (friendId: string, options?: { before?: string }) => {
      if (!user?.id || !friendId) return;
      const isLoadOlder = Boolean(options?.before);
      if (isLoadOlder) {
        setLoadingMoreFriendId(friendId);
        suppressAutoScrollRef.current = true;
      }
      try {
        const page = await fetchConversationMessagesPage(user.id, friendId, options?.before);
        if (page) {
          fetchedConversationFriendsRef.current.add(friendId);
          setHasMoreByFriend((prev) => ({ ...prev, [friendId]: page.hasMore }));
          setMessages((prev) => mergeMessagesList(prev, page.messages));
          const quizIds = page.messages
            .map((r) => r.quiz_id)
            .filter((id): id is string => Boolean(id));
          if (quizIds.length > 0) {
            void fetchQuizMetaByIds(quizIds);
          }
        }
      } finally {
        if (isLoadOlder) {
          setLoadingMoreFriendId((prev) => (prev === friendId ? null : prev));
        }
      }
    },
    [fetchQuizMetaByIds, user?.id],
  );

  const clearFriendTyping = useCallback((friendId: string) => {
    if (typingTimersRef.current[friendId]) {
      window.clearTimeout(typingTimersRef.current[friendId]);
      delete typingTimersRef.current[friendId];
    }
    setTypingByFriend((prev) => {
      if (!prev[friendId]) return prev;
      const next = { ...prev };
      delete next[friendId];
      return next;
    });
  }, []);

  // Inbox Broadcast listener for incoming typing indicators (only active while chat drawer is open)
  useEffect(() => {
    if (!open || !user?.id || shouldHide || isRealtimeSuspended) return;

    const handleTypingData = (
      data: {
        fromUserId?: string;
        toUserId?: string;
        isTyping?: boolean;
      } | null,
    ) => {
      if (!data || data.toUserId !== user.id || !data.fromUserId) return;
      const fromId = data.fromUserId;
      if (data.isTyping) {
        if (typingTimersRef.current[fromId]) {
          window.clearTimeout(typingTimersRef.current[fromId]);
        }
        setTypingByFriend((prev) => (prev[fromId] ? prev : { ...prev, [fromId]: true }));
        typingTimersRef.current[fromId] = window.setTimeout(() => {
          delete typingTimersRef.current[fromId];
          setTypingByFriend((prev) => {
            if (!prev[fromId]) return prev;
            const next = { ...prev };
            delete next[fromId];
            return next;
          });
        }, 2800);
      } else {
        clearFriendTyping(fromId);
      }
    };

    const unsubCfTyping = isCfPrimaryActive()
      ? cfRealtime.subscribeTyping((ev) => handleTypingData(ev))
      : null;

    const channel = isCfPrimaryActive()
      ? null
      : supabase
          .channel(`direct-typing:${user.id}`)
          .on('broadcast', { event: 'typing' }, ({ payload }) => {
            handleTypingData(
              payload as {
                fromUserId?: string;
                toUserId?: string;
                isTyping?: boolean;
              } | null,
            );
          })
          .subscribe();

    return () => {
      if (unsubCfTyping) unsubCfTyping();
      if (channel) void supabase.removeChannel(channel);
      for (const key of Object.keys(typingTimersRef.current)) {
        window.clearTimeout(typingTimersRef.current[key]);
      }
      typingTimersRef.current = {};
      setTypingByFriend({});
    };
  }, [clearFriendTyping, isRealtimeSuspended, open, shouldHide, user?.id]);

  // Outbound Broadcast channel for active conversation
  useEffect(() => {
    if (isCfPrimaryActive()) {
      if (!open || !selectedFriendId || !user?.id || shouldHide || isRealtimeSuspended) {
        return;
      }
      return () => {
        if (
          lastTypingEmitRef.current.isTyping &&
          lastTypingEmitRef.current.targetId === selectedFriendId &&
          profile?.show_active_status !== false
        ) {
          cfRealtime.sendTyping(selectedFriendId, false);
          lastTypingEmitRef.current = {
            targetId: selectedFriendId,
            ts: Date.now(),
            isTyping: false,
          };
        }
      };
    }

    if (!open || !selectedFriendId || !user?.id || shouldHide || isRealtimeSuspended) {
      if (typingSendChannelRef.current) {
        void supabase.removeChannel(typingSendChannelRef.current);
        typingSendChannelRef.current = null;
        typingSendTargetRef.current = null;
      }
      return;
    }

    const channel = supabase.channel(`direct-typing:${selectedFriendId}`).subscribe();
    typingSendChannelRef.current = channel;
    typingSendTargetRef.current = selectedFriendId;

    return () => {
      if (
        lastTypingEmitRef.current.isTyping &&
        lastTypingEmitRef.current.targetId === selectedFriendId &&
        profile?.show_active_status !== false
      ) {
        void channel.send({
          type: 'broadcast',
          event: 'typing',
          payload: {
            fromUserId: user.id,
            toUserId: selectedFriendId,
            isTyping: false,
          },
        });
        lastTypingEmitRef.current = {
          targetId: selectedFriendId,
          ts: Date.now(),
          isTyping: false,
        };
      }
      void supabase.removeChannel(channel);
      if (typingSendChannelRef.current === channel) {
        typingSendChannelRef.current = null;
        typingSendTargetRef.current = null;
      }
    };
  }, [
    isRealtimeSuspended,
    open,
    profile?.show_active_status,
    selectedFriendId,
    shouldHide,
    user?.id,
  ]);

  const emitTyping = useCallback(
    (isTyping: boolean) => {
      if (!user?.id || !selectedFriendId) return;
      if (profile?.show_active_status === false) return;

      const cfPrimary = isCfPrimaryActive();
      const ch = cfPrimary ? null : typingSendChannelRef.current;
      if (!cfPrimary && (!ch || typingSendTargetRef.current !== selectedFriendId)) return;

      const now = Date.now();
      if (isTyping) {
        if (
          lastTypingEmitRef.current.isTyping &&
          lastTypingEmitRef.current.targetId === selectedFriendId &&
          now - lastTypingEmitRef.current.ts < 1500
        ) {
          return;
        }
      } else if (
        !lastTypingEmitRef.current.isTyping &&
        lastTypingEmitRef.current.targetId === selectedFriendId
      ) {
        return;
      }

      lastTypingEmitRef.current = { targetId: selectedFriendId, ts: now, isTyping };
      if (cfPrimary) {
        cfRealtime.sendTyping(selectedFriendId, isTyping);
        return;
      }
      void ch!.send({
        type: 'broadcast',
        event: 'typing',
        payload: {
          fromUserId: user.id,
          toUserId: selectedFriendId,
          isTyping,
        },
      });
    },
    [profile?.show_active_status, selectedFriendId, user?.id],
  );

  useEffect(() => {
    if (!open || !selectedFriendId) return;
    const handleVisibility = () => {
      if (document.hidden) emitTyping(false);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [emitTyping, open, selectedFriendId]);

  useEffect(() => {
    if (!user?.id || shouldHide) return;
    void fetchAllMessages();
  }, [fetchAllMessages, shouldHide, user?.id]);

  // Realtime subscription for 2-way friend_messages (auto-suspends after 60s hidden)
  useEffect(() => {
    if (!user?.id) return;
    if (isRealtimeSuspended) {
      wasRealtimeSuspendedRef.current = true;
      return;
    }
    if (wasRealtimeSuspendedRef.current) {
      wasRealtimeSuspendedRef.current = false;
      if (openRef.current) {
        void fetchAllMessages({ silent: true });
      }
    }
    let active = true;
    const handleMessageEvent = (payload: {
      eventType: string;
      new: Record<string, unknown>;
    }) => {
      if (!active) return;
      if (payload.eventType === 'INSERT') {
        const row = payload.new as unknown as FriendMessage;
        if (!row?.id) return;
        if (row.sender_id !== user.id && row.recipient_id !== user.id) return;
        setMessages((prev) => {
          if (prev.some((m) => m.id === row.id)) return prev;
          return [...prev, row];
        });
        if (row.quiz_id) {
          void fetchQuizMetaByIds([row.quiz_id]);
        }

        if (row.sender_id !== user.id && row.recipient_id === user.id) {
          clearFriendTyping(row.sender_id);
        }

        if (row.sender_id !== user.id && row.recipient_id === user.id && !shouldHideRef.current) {
          const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;
          const isViewingThisThread =
            openRef.current &&
            selectedFriendIdRef.current === row.sender_id &&
            (isDesktop || mobileViewRef.current === 'chat');

          if (!isViewingThisThread) {
            playNotificationChime();
            const msgText = getFriendMessageText(row, presetMessagesRef.current);

            void resolveIncomingToastDetails(
              row,
              friendsRef.current,
              quizMetaMapRef.current,
            ).then(({ senderName, senderAvatar, quizTitle }) => {
              if (!active || shouldHideRef.current) return;

              showBrowserNotification({
                title: `${senderName} • Direct Ôn Thi`,
                body: quizTitle ? `${msgText} — 📝 ${quizTitle}` : msgText,
                tag: `dm-${row.sender_id}`,
                onClick: () => {
                  setChatToast(null);
                  setOpen(true);
                  setSelectedFriendId(row.sender_id);
                  setMobileView('chat');
                },
              });

              setChatToast({
                id: row.id,
                senderId: row.sender_id,
                senderName,
                senderAvatar,
                msgText,
                quizTitle,
              });
            });
          }
        }
      } else if (payload.eventType === 'UPDATE') {
        const row = payload.new as unknown as FriendMessage;
        if (!row?.id) return;
        setMessages((prev) => prev.map((m) => (m.id === row.id ? { ...m, ...row } : m)));
      }
    };

    if (isCfPrimaryActive()) {
      const unsub = cfRealtime.subscribeFriendMessages((ev) => {
        if (!active) return;
        if (ev.event === 'MARK_READ' && ev.senderId && ev.readerId) {
          setMessages((prev) =>
            prev.map((m) =>
              m.sender_id === ev.senderId && m.recipient_id === ev.readerId && !m.is_read
                ? { ...m, is_read: true }
                : m,
            ),
          );
          return;
        }
        if ((ev.event === 'INSERT' || ev.event === 'UPDATE') && ev.message) {
          handleMessageEvent({ eventType: ev.event, new: ev.message });
        }
      });

      return () => {
        active = false;
        unsub();
      };
    }

    const channel = supabase
      .channel(`friend-messages-rt:${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'friend_messages',
          filter: `recipient_id=eq.${user.id}`,
        },
        handleMessageEvent,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'friend_messages',
          filter: `sender_id=eq.${user.id}`,
        },
        handleMessageEvent,
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [clearFriendTyping, fetchAllMessages, fetchQuizMetaByIds, isRealtimeSuspended, user?.id]);

  // Load mutual friends, courses, and smart quiz picker items when popup opens (cached 3 min)
  useEffect(() => {
    if (!open || !user?.id) return;
    if (Date.now() - lastPopupLoadAtRef.current < 3 * 60 * 1000 && friendsRef.current.length > 0) {
      return;
    }
    lastPopupLoadAtRef.current = Date.now();
    let active = true;

    void loadSWR<Course[]>(
      COURSES_CACHE_KEY,
      fetchAllCourses,
      (raw) => {
        if (active) setCourses(filterVisibleCourses(raw));
      },
      { ttlMs: 30 * 60 * 1000, persist: true, isActive: () => active },
    );

    setLoadingFriends(true);
    void loadFriendChatDirectory(user.id, messages)
      .then(({ followingSet, followerSet, friends: loadedFriends }) => {
        if (!active) return;
        setFollowingIdsSet(followingSet);
        setFollowerIdsSet(followerSet);
        setFriends(loadedFriends);
        setLoadingFriends(false);
      })
      .catch(() => {
        if (active) setLoadingFriends(false);
      });

    setLoadingQuizzes(true);
    void loadChatPickerQuizzes(user.id)
      .then((rows) => {
        if (!active) return;
        setPickerQuizzes(rows);
        setQuizMetaMap((prev) => {
          const next = { ...prev };
          for (const q of rows) next[q.id] = q;
          return next;
        });
        setLoadingQuizzes(false);
      })
      .catch(() => {
        if (active) setLoadingQuizzes(false);
      });

    return () => {
      active = false;
    };
  }, [open, user?.id]);

  // Build sorted conversations with preview, unread count, streak, and stranger status
  const conversations = useMemo(
    () =>
      buildConversationsSummary({
        userId: user?.id,
        friends,
        messages,
        followingIdsSet,
        followerIdsSet,
      }),
    [friends, messages, user?.id, followingIdsSet, followerIdsSet],
  );

  const friendConversations = useMemo(
    () => conversations.filter((c) => !c.isIncomingStranger),
    [conversations],
  );
  const strangerConversations = useMemo(
    () => conversations.filter((c) => c.isIncomingStranger),
    [conversations],
  );
  const strangerPendingCount = useMemo(
    () => strangerConversations.reduce((sum, c) => sum + Math.max(c.unread, 0), 0),
    [strangerConversations],
  );

  // Auto-select first conversation on desktop when opening
  useEffect(() => {
    if (!open || conversations.length === 0) return;
    if (!selectedFriendId || !conversations.some((c) => c.friend.id === selectedFriendId)) {
      setSelectedFriendId(conversations[0].friend.id);
    }
  }, [conversations, open, selectedFriendId]);

  // Listen for external openDirectChatWithUser() triggers (e.g. from PublicProfilePage)
  useEffect(() => {
    const handler = (ev: Event) => {
      const target = (ev as CustomEvent<OpenDirectChatTarget>).detail;
      if (!target?.id || target.id === user?.id) return;

      setFollowingIdsSet((prev) => {
        if (prev.has(target.id)) return prev;
        const next = new Set(prev);
        next.add(target.id);
        return next;
      });

      setFriends((prev) => {
        if (prev.some((f) => f.id === target.id)) return prev;
        return [
          {
            id: target.id,
            full_name: target.full_name || 'Thành viên',
            avatar_url: target.avatar_url || '',
            study_note_code: null,
            last_seen_at: null,
            show_active_status: true,
          },
          ...prev,
        ];
      });

      setChatListTab('friends');
      setSelectedFriendId(target.id);
      setMobileView('chat');
      setSendError('');
      setOpen(true);
      void fetchAllMessages({ silent: true });
    };

    window.addEventListener(OPEN_DIRECT_CHAT_EVENT, handler);
    return () => window.removeEventListener(OPEN_DIRECT_CHAT_EVENT, handler);
  }, [fetchAllMessages, user?.id]);

  // Sync latest messages when opening the chat bubble or when notifications sync
  useEffect(() => {
    if (!open || !user?.id || shouldHide) return;
    if (Date.now() - lastMessagesFetchAtRef.current > 6000) {
      void fetchAllMessages({ silent: true });
    }
  }, [fetchAllMessages, open, shouldHide, user?.id]);

  // Fetch per-friend message history when opening/switching a conversation so older messages are never lost
  useEffect(() => {
    if (!open || !user?.id || !selectedFriendId || shouldHide) return;
    if (!fetchedConversationFriendsRef.current.has(selectedFriendId)) {
      void fetchConversationMessages(selectedFriendId);
    }
  }, [fetchConversationMessages, open, selectedFriendId, shouldHide, user?.id]);

  useEffect(() => {
    if (!user?.id || shouldHide) return;
    const onNotifSynced = () => {
      if (Date.now() - lastMessagesFetchAtRef.current > 5000) {
        void fetchAllMessages({ silent: true });
      }
    };
    window.addEventListener(NOTIFICATIONS_SYNCED_EVENT, onNotifSynced);
    return () => window.removeEventListener(NOTIFICATIONS_SYNCED_EVENT, onNotifSynced);
  }, [fetchAllMessages, shouldHide, user?.id]);

  // Open direct chat when launched from a push notification URL (?openChatWith=<sender_id>)
  useEffect(() => {
    if (!user?.id) return;
    const params = new URLSearchParams(search);
    const targetId = params.get('openChatWith');
    if (!targetId || targetId === user.id) return;

    if (isCfPrimaryActive()) {
      void fetchPublicProfilesWithFallback([targetId]).then((pMap) => {
        const data = pMap.get(targetId);
        openDirectChatWithUser({
          id: targetId,
          full_name: data?.full_name ?? null,
          avatar_url: data?.avatar_url ?? null,
        });
      });
    } else {
      supabase
        .from('profiles')
        .select('id, full_name, avatar_url')
        .eq('id', targetId)
        .maybeSingle()
        .then(({ data }) => {
          openDirectChatWithUser({
            id: targetId,
            full_name: (data as { full_name?: string | null } | null)?.full_name ?? null,
            avatar_url: (data as { avatar_url?: string | null } | null)?.avatar_url ?? null,
          });
        });
    }

    params.delete('openChatWith');
    const nextSearch = params.toString();
    navigate(`${pathname}${nextSearch ? `?${nextSearch}` : ''}`, { replace: true });
  }, [user?.id, search, pathname, navigate]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.friend.id === selectedFriendId) ?? null,
    [conversations, selectedFriendId],
  );

  // Mark messages from active friend as read when viewing their thread
  useEffect(() => {
    if (!open || !user?.id || !selectedFriendId) return;
    // On mobile, only mark read when actually inside the chat view
    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;
    if (!isDesktop && mobileView !== 'chat') return;

    const hasUnread = messages.some(
      (m) => m.sender_id === selectedFriendId && m.recipient_id === user.id && !m.is_read,
    );
    if (!hasUnread) return;

    setMessages((prev) =>
      prev.map((m) =>
        m.sender_id === selectedFriendId && m.recipient_id === user.id
          ? { ...m, is_read: true }
          : m,
      ),
    );
    void (
      isCfPrimaryActive()
        ? cfMessages.markRead(selectedFriendId).catch(() => {})
        : Promise.all([
            supabase
              .from('friend_messages')
              .update({ is_read: true })
              .eq('recipient_id', user.id)
              .eq('sender_id', selectedFriendId)
              .eq('is_read', false),
            supabase
              .from('notifications')
              .delete()
              .eq('user_id', user.id)
              .eq('actor_id', selectedFriendId)
              .eq('type', 'friend_ping'),
          ])
    ).then(() => {
      window.dispatchEvent(new CustomEvent(NOTIFICATIONS_SYNCED_EVENT));
    });
  }, [messages, mobileView, open, selectedFriendId, user?.id]);

  // Scroll to bottom of chat: instant on open/switch, smooth only for new messages in same thread
  useEffect(() => {
    if (!open || !activeConversation) {
      prevScrollCtxRef.current = {
        open,
        friendId: selectedFriendId,
        mobileView,
        count: activeConversation?.thread.length ?? 0,
      };
      return;
    }
    const count = activeConversation.thread.length;
    const prev = prevScrollCtxRef.current;
    const isContextSwitch =
      !prev.open ||
      prev.friendId !== activeConversation.friend.id ||
      prev.mobileView !== mobileView;
    prevScrollCtxRef.current = {
      open,
      friendId: activeConversation.friend.id,
      mobileView,
      count,
    };

    if (isContextSwitch) {
      suppressAutoScrollRef.current = false;
      const raf = window.requestAnimationFrame(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'auto' });
      });
      return () => window.cancelAnimationFrame(raf);
    }

    if (suppressAutoScrollRef.current) {
      suppressAutoScrollRef.current = false;
      return;
    }

    if (count > prev.count) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeConversation, mobileView, open, selectedFriendId]);

  // Lock background page scroll when chat modal is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Update IG Notes horizontal scroll arrow visibility
  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(updateNotesScrollState);
    window.addEventListener('resize', updateNotesScrollState);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', updateNotesScrollState);
    };
  }, [open, friends.length, mobileView, updateNotesScrollState]);

  // Close popup on Escape or clicking outside
  useEffect(() => {
    if (!open) return;
    const closeAll = () => {
      setOpen(false);
      setShowQuizPicker(false);
      setShowNotePicker(false);
      setActiveReactionMsgId(null);
    };
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        closeAll();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAll();
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const filteredConversations = useMemo(() => {
    const source = chatListTab === 'strangers' ? strangerConversations : friendConversations;
    const q = friendSearch.trim().toLowerCase();
    if (!q) return source;
    return source.filter((c) => c.friend.full_name.toLowerCase().includes(q));
  }, [chatListTab, strangerConversations, friendConversations, friendSearch]);

  useEffect(() => {
    if (!open || !user?.id) return;
    const q = friendSearch.trim();
    if (q.length < 2) {
      setRemoteUsers([]);
      setSearchingRemoteUsers(false);
      return;
    }
    let active = true;
    setSearchingRemoteUsers(true);
    const timer = window.setTimeout(() => {
      void searchPublicProfiles(q, 8)
        .then((rows) => {
          if (!active) return;
          setRemoteUsers(rows);
        })
        .catch(() => {
          if (!active) return;
          setRemoteUsers([]);
        })
        .finally(() => {
          if (active) setSearchingRemoteUsers(false);
        });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [friendSearch, open, user?.id]);

  const filteredRemoteUsers = useMemo(() => {
    const existingIds = new Set<string>();
    if (user?.id) existingIds.add(user.id);
    for (const c of friendConversations) existingIds.add(c.friend.id);
    for (const c of strangerConversations) existingIds.add(c.friend.id);
    return remoteUsers.filter((u) => !existingIds.has(u.id));
  }, [friendConversations, remoteUsers, strangerConversations, user?.id]);

  const filteredPickerQuizzes = useMemo(() => {
    const q = quizSearch.trim().toLowerCase();
    return pickerQuizzes.filter((item) => {
      if (quizCourseFilter && item.course_id !== quizCourseFilter) return false;
      if (quizGroupFilter === 'mine' && item.author_id !== user?.id) return false;
      if (quizGroupFilter === 'saved' && !item.isBookmarked) return false;
      if (quizGroupFilter === 'recent' && !item.isRecentAttempt) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.share_code && item.share_code.toLowerCase().includes(q))
      );
    });
  }, [pickerQuizzes, quizCourseFilter, quizGroupFilter, quizSearch, user?.id]);

  const attachedQuiz = attachedQuizId ? quizMetaMap[attachedQuizId] ?? null : null;

  if (shouldHide) return null;

  const handleSelectConversation = (friendId: string) => {
    setSelectedFriendId(friendId);
    setMobileView('chat');
    setSendError('');
    setActiveReactionMsgId(null);
    setEditingMsg(null);
  };

  const handleStartEdit = (msg: FriendMessage) => {
    const text = msg.custom_text?.trim() || '';
    if (!text || msg.recalled_at || msg.quiz_id || parseStickerId(text)) return;
    setReplyingToMsg(null);
    setAttachedQuizId(null);
    setEditingMsg(msg);
    setMessageText(text);
    setSendError('');
    window.requestAnimationFrame(() => composerTextareaRef.current?.focus());
  };

  const handleRecallMessage = async (msg: FriendMessage) => {
    if (!user || msg.sender_id !== user.id || msg.recalled_at) return;
    const prevSnapshot = msg;
    const nowIso = new Date().toISOString();
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msg.id
          ? { ...m, recalled_at: nowIso, custom_text: null, quiz_id: null, reaction: null }
          : m,
      ),
    );
    if (editingMsg?.id === msg.id) {
      setEditingMsg(null);
      setMessageText('');
    }
    if (replyingToMsg?.id === msg.id) {
      setReplyingToMsg(null);
    }
    try {
      await recallFriendMessage(msg.id);
    } catch (err) {
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? prevSnapshot : m)));
      setSendError(err instanceof Error ? err.message : 'Không thể thu hồi tin nhắn.');
    }
  };

  const submitMessage = async () => {
    const trimmed = messageText.trim();
    if (!selectedFriendId || sending) return;
    if (editingMsg) {
      if (!trimmed) {
        setSendError('Nội dung chỉnh sửa không được để trống.');
        return;
      }
      if (trimmed.length > 400) {
        setSendError('Tin nhắn tối đa 400 ký tự.');
        return;
      }
      const targetEdit = editingMsg;
      const nowIso = new Date().toISOString();
      setSendError('');
      setSending(true);
      emitTyping(false);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === targetEdit.id ? { ...m, custom_text: trimmed, edited_at: nowIso } : m,
        ),
      );
      setEditingMsg(null);
      setMessageText('');
      try {
        await editFriendMessage(targetEdit.id, trimmed);
      } catch (err) {
        setMessages((prev) => prev.map((m) => (m.id === targetEdit.id ? targetEdit : m)));
        setEditingMsg(targetEdit);
        setMessageText(trimmed);
        setSendError(err instanceof Error ? err.message : 'Không thể sửa tin nhắn.');
      } finally {
        setSending(false);
      }
      return;
    }
    if (!trimmed && !attachedQuizId) return;
    if (trimmed.length > 400) {
      setSendError('Tin nhắn tối đa 400 ký tự.');
      return;
    }
    setSendError('');
    setSending(true);
    emitTyping(false);
    try {
      const matchedPreset = trimmed ? presetMessages.find((m) => m.label === trimmed) : undefined;
      await sendFriendPing({
        targetUserId: selectedFriendId,
        msgCode: matchedPreset
          ? matchedPreset.code
          : !trimmed && attachedQuizId
            ? (composerPresetMessages[0]?.code ?? 2)
            : null,
        customText: matchedPreset ? null : trimmed || null,
        quizId: attachedQuizId,
        replyToId: replyingToMsg?.id ?? null,
      });
      setMessageText('');
      setAttachedQuizId(null);
      setReplyingToMsg(null);
      setShowQuizPicker(false);
      setShowComposerEmoji(false);
      setShowStickerPicker(false);
      // Silent fallback refresh in case Realtime lags
      void fetchAllMessages({ silent: true });
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Không thể gửi tin nhắn lúc này.');
    } finally {
      setSending(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitMessage();
  };

  const handleSendSticker = async (stickerId: string) => {
    if (!selectedFriendId || sending) return;
    setSendError('');
    setSending(true);
    emitTyping(false);
    try {
      await sendFriendPing({
        targetUserId: selectedFriendId,
        customText: `[sticker:${stickerId}]`,
        quizId: attachedQuizId,
        replyToId: replyingToMsg?.id ?? null,
      });
      setAttachedQuizId(null);
      setReplyingToMsg(null);
      setShowStickerPicker(false);
      setShowComposerEmoji(false);
      void fetchAllMessages({ silent: true });
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Không thể gửi sticker lúc này.');
    } finally {
      setSending(false);
    }
  };

  const insertEmojiAtCursor = (emoji: string) => {
    const el = composerTextareaRef.current;
    if (!el) {
      setMessageText((prev) => (prev + emoji).slice(0, 400));
      return;
    }
    const start = el.selectionStart ?? messageText.length;
    const end = el.selectionEnd ?? messageText.length;
    const next = (messageText.slice(0, start) + emoji + messageText.slice(end)).slice(0, 400);
    setMessageText(next);
    if (next.trim().length > 0) emitTyping(true);
    requestAnimationFrame(() => {
      el.focus();
      const caret = Math.min(start + emoji.length, next.length);
      el.setSelectionRange(caret, caret);
    });
  };

  const scrollToOriginalMessage = (msgId: string) => {
    const target = messageRefsMap.current[msgId];
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(msgId);
    window.setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === msgId ? null : prev));
    }, 1800);
  };

  const handleReact = async (msg: FriendMessage, emoji: FriendMessageReaction) => {
    if (msg.recipient_id !== user.id) return;
    const nextReaction = msg.reaction === emoji ? null : emoji;
    setActiveReactionMsgId(null);
    setReactionEmojiPickerMsgId(null);
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, reaction: nextReaction } : m)),
    );
    if (isCfPrimaryActive()) {
      await cfMessages.setReaction(msg.id, nextReaction).catch(() => {});
      return;
    }
    await supabase
      .from('friend_messages')
      .update({ reaction: nextReaction })
      .eq('id', msg.id)
      .eq('recipient_id', user.id);
  };

  const handleSaveStudyNote = async (code: number | null) => {
    if (!user?.id || savingNote) return;
    setSavingNote(true);
    setShowNotePicker(false);
    try {
      if (isCfPrimaryActive()) {
        await cfProfile.update({ study_note_code: code });
      } else {
        await supabase.from('profiles').update({ study_note_code: code }).eq('id', user.id);
      }
      await refreshProfile();
    } finally {
      setSavingNote(false);
    }
  };

  const myStudyNote = STUDY_NOTES.find((n) => n.code === profile?.study_note_code) ?? null;

  return (
    <div ref={containerRef} className="print:hidden">
      {/* Floating Incoming DM Toast above bubble */}
      {!open && chatToast && (
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            const targetSender = chatToast.senderId;
            setChatToast(null);
            setOpen(true);
            setSelectedFriendId(targetSender);
            setMobileView('chat');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              const targetSender = chatToast.senderId;
              setChatToast(null);
              setOpen(true);
              setSelectedFriendId(targetSender);
              setMobileView('chat');
            }
          }}
          className="fixed bottom-34 left-4 z-50 w-[min(calc(100vw-2rem),320px)] cursor-pointer rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-2xl ring-1 ring-slate-900/5 transition-all duration-200 hover:border-indigo-300 xl:bottom-20 xl:left-6 dark:border-slate-700 dark:bg-slate-900 dark:ring-white/10 love:border-pink-200 love:bg-[#fffbfc]"
        >
          <div className="flex items-start gap-2.5">
            <UserAvatar
              src={chatToast.senderAvatar}
              name={chatToast.senderName}
              size="sm"
              className="shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                  {chatToast.senderName}
                </span>
                <button
                  type="button"
                  aria-label="Đóng"
                  onClick={(e) => {
                    e.stopPropagation();
                    setChatToast(null);
                  }}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-700 dark:text-slate-300">
                “{chatToast.msgText}”
              </p>
              {chatToast.quizTitle && (
                <p className="mt-1 truncate text-[10px] font-bold text-indigo-600 dark:text-indigo-400 love:text-pink-600">
                  📝 {chatToast.quizTitle}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating Chat Bubble */}
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) setMobileView('list');
        }}
        aria-label="Nhắn tin nhanh bạn bè"
        title="Nhắn tin nhanh bạn bè"
        className="fixed bottom-[5.25rem] left-4 z-40 inline-flex h-12 w-12 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg shadow-indigo-500/30 transition hover:scale-105 hover:bg-indigo-700 xl:bottom-6 xl:left-6 dark:bg-indigo-500 dark:hover:bg-indigo-400 love:bg-pink-500 love:shadow-pink-500/30 love:hover:bg-pink-600"
      >
        {open ? <X className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 inline-flex min-w-5 items-center justify-center rounded-full border-2 border-white bg-rose-500 px-1 text-[10px] font-black leading-tight text-white shadow-xs dark:border-slate-950 love:border-[#fff5f8]">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* Instagram Direct Style Modal */}
      {open && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setOpen(false);
              setShowQuizPicker(false);
              setShowNotePicker(false);
              setActiveReactionMsgId(null);
            }
          }}
          className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-end justify-center p-3 pb-24 sm:p-4 md:items-center md:bg-slate-950/60"
        >
          <div className="hnue-liquid-modal flex h-[min(82vh,620px)] w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-3xl border border-slate-300 ring-1 ring-slate-900/10 md:h-[88vh] md:w-[95vw] md:max-w-6xl md:flex-row dark:border-indigo-400/30 dark:ring-white/15 love:border-pink-300 love:bg-[#fffbfc] love:ring-pink-400/20">
            <ChatFriendsDrawer
              mobileView={mobileView}
              onCloseModal={() => setOpen(false)}
              friendSearch={friendSearch}
              onChangeFriendSearch={setFriendSearch}
              notesStripRef={notesStripRef}
              notesCanScrollLeft={notesCanScrollLeft}
              notesCanScrollRight={notesCanScrollRight}
              onUpdateNotesScrollState={updateNotesScrollState}
              myAvatarUrl={profile?.avatar_url}
              myName={profile?.full_name || 'Bạn'}
              myStudyNote={myStudyNote}
              myStudyNoteCode={profile?.study_note_code}
              showNotePicker={showNotePicker}
              onToggleNotePicker={() => setShowNotePicker((v) => !v)}
              onSaveStudyNote={(code) => void handleSaveStudyNote(code)}
              friends={friends}
              chatListTab={chatListTab}
              onChangeChatListTab={setChatListTab}
              friendConversations={friendConversations}
              strangerConversations={strangerConversations}
              strangerPendingCount={strangerPendingCount}
              filteredConversations={filteredConversations}
              loadingFriends={loadingFriends}
              selectedFriendId={selectedFriendId}
              userId={user.id}
              searchingRemoteUsers={searchingRemoteUsers}
              filteredRemoteUsers={filteredRemoteUsers}
              isUserOnline={isUserOnline}
              canSeePresence={canSeePresence}
              getUserActiveQuiz={getUserActiveQuiz}
              presetMessages={presetMessages}
              onSelectConversation={handleSelectConversation}
              onOpenDirectWithRemoteUser={(member) =>
                openDirectChatWithUser({
                  id: member.id,
                  full_name: member.full_name,
                  avatar_url: member.avatar_url,
                })
              }
            />

            <ChatConversationPane
              mobileView={mobileView}
              onBackToList={() => setMobileView('list')}
              onCloseModal={() => setOpen(false)}
              onNavigateTarget={(targetPath) => {
                setOpen(false);
                navigate(targetPath);
              }}
              userId={user.id}
              activeConversation={activeConversation}
              isUserOnline={isUserOnline}
              canSeePresence={canSeePresence}
              getUserActiveQuiz={getUserActiveQuiz}
              typingByFriend={typingByFriend}
              loadingMessages={loadingMessages}
              hasMoreByFriend={hasMoreByFriend}
              loadingMoreFriendId={loadingMoreFriendId}
              onLoadMoreMessages={(friendId, before) =>
                void fetchConversationMessages(friendId, { before })
              }
              presetMessages={presetMessages}
              composerPresetMessages={composerPresetMessages}
              quizMetaMap={quizMetaMap}
              courseById={courseById}
              courses={courses}
              activeReactionMsgId={activeReactionMsgId}
              onToggleReactionMenu={(msgId) => {
                setActiveReactionMsgId((prev) => (prev === msgId ? null : msgId));
                setReactionEmojiPickerMsgId(null);
              }}
              reactionEmojiPickerMsgId={reactionEmojiPickerMsgId}
              onToggleReactionEmojiPicker={(msgId) =>
                setReactionEmojiPickerMsgId((prev) => (prev === msgId ? null : msgId))
              }
              highlightedMsgId={highlightedMsgId}
              messageRefsMap={messageRefsMap}
              chatEndRef={chatEndRef}
              composerTextareaRef={composerTextareaRef}
              onScrollToOriginalMessage={scrollToOriginalMessage}
              onReact={(msg, emoji) => void handleReact(msg, emoji)}
              onStartReply={(msg) => {
                setEditingMsg(null);
                setReplyingToMsg(msg);
                composerTextareaRef.current?.focus();
              }}
              onStartEdit={handleStartEdit}
              onRecallMessage={(msg) => void handleRecallMessage(msg)}
              showQuizPicker={showQuizPicker}
              onToggleQuizPicker={() => setShowQuizPicker((v) => !v)}
              onCloseQuizPicker={() => setShowQuizPicker(false)}
              quizSearch={quizSearch}
              onChangeQuizSearch={setQuizSearch}
              quizCourseFilter={quizCourseFilter}
              onChangeQuizCourseFilter={setQuizCourseFilter}
              quizGroupFilter={quizGroupFilter}
              onChangeQuizGroupFilter={setQuizGroupFilter}
              loadingQuizzes={loadingQuizzes}
              filteredPickerQuizzes={filteredPickerQuizzes}
              attachedQuizId={attachedQuizId}
              attachedQuiz={attachedQuiz}
              onSelectAttachedQuiz={setAttachedQuizId}
              editingMsg={editingMsg}
              onCancelEdit={() => {
                setEditingMsg(null);
                setMessageText('');
              }}
              replyingToMsg={replyingToMsg}
              onCancelReply={() => setReplyingToMsg(null)}
              showComposerEmoji={showComposerEmoji}
              onToggleComposerEmoji={() => {
                setShowComposerEmoji((v) => !v);
                setShowStickerPicker(false);
              }}
              onCloseComposerEmoji={() => setShowComposerEmoji(false)}
              onInsertEmoji={insertEmojiAtCursor}
              showStickerPicker={showStickerPicker}
              onToggleStickerPicker={() => {
                setShowStickerPicker((v) => !v);
                setShowComposerEmoji(false);
              }}
              onCloseStickerPicker={() => setShowStickerPicker(false)}
              onSendSticker={(stickerId) => void handleSendSticker(stickerId)}
              sendError={sendError}
              showQuickChips={showQuickChips}
              onToggleQuickChips={() => setShowQuickChips((v) => !v)}
              messageText={messageText}
              onChangeMessageText={setMessageText}
              onTypingEmit={emitTyping}
              onSubmitForm={(e) => void handleSend(e)}
              onSubmitMessage={() => void submitMessage()}
              sending={sending}
              isNarrowScreen={isNarrowScreen}
            />
          </div>
        </div>
      )}
    </div>
  );
};
