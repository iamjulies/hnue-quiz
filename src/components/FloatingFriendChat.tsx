import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Loader2,
  MessageCircle,
  Paperclip,
  Pencil,
  Plus,
  Reply,
  RotateCcw,
  Search,
  Send,
  Smile,
  Sparkles,
  Sticker,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { formatPresenceLabel, usePresence } from '../lib/presence';
import { useRealtimeIdleSuspend } from '../lib/realtimeIdle';
import { fetchBookmarkIds } from '../lib/bookmarks';
import { COURSES_CACHE_KEY, fetchAllCourses, filterVisibleCourses } from '../lib/courses';
import { getCourseColor } from '../lib/courseColors';
import { getCached, loadSWR } from '../lib/cache';
import {
  CHAT_STICKER_LABELS,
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
import {
  fetchFromR2Cdn,
  queryPublicWithFallback,
  supabase,
} from '../lib/supabase';
import {
  cfAttempts,
  cfContent,
  cfFollows,
  cfMessages,
  cfProfile,
  isCfPrimaryActive,
} from '../lib/cfDataApi';
import { cfRealtime } from '../lib/cfRealtime';
import {
  fetchPublicProfilesWithFallback,
  searchPublicProfiles,
  type PublicProfileSearchItem,
} from '../lib/profile';
import type {
  Course,
  FriendMessage,
  FriendMessageReaction,
  Profile,
} from '../types/database';
import { UserAvatar } from './UserAvatar';
import {
  ChatInternalLinkPreview,
  extractInternalLinks,
} from './chat/ChatInternalLinkPreview';
import { SearchableCombobox } from './SearchableCombobox';

interface FloatingFriendChatProps {
  isExamFocus: boolean;
}

interface FriendProfileSummary {
  id: string;
  full_name: string;
  avatar_url: string;
  study_note_code?: number | null;
  last_seen_at?: string | null;
  show_active_status?: boolean;
}

interface QuizMiniMeta {
  id: string;
  title: string;
  share_code: string | null;
  course_id: string | null;
  author_id: string | null;
  time_limit_minutes: number;
  question_count: number;
  isBookmarked?: boolean;
  isRecentAttempt?: boolean;
}

const REACTIONS: FriendMessageReaction[] = ['❤️', '😂', '😮', '😢', '🔥', '👏'];

const CHAT_EMOJI_GROUPS: Array<{ label: string; emojis: string[] }> = [
  {
    label: 'Cảm xúc',
    emojis: [
      '😀', '😄', '😂', '🤣', '🥹', '😊', '😍', '🥰',
      '😘', '😎', '🤩', '🥳', '😭', '😢', '😱', '🤯',
      '😴', '🤤', '🤔', '🫡', '🫠', '🫣', '😬', '🙏',
    ],
  },
  {
    label: 'Học tập',
    emojis: [
      '📚', '📖', '📝', '✏️', '🖊️', '📐', '🧪', '🧬',
      '🧮', '💻', '🧠', '🎓', '🏫', '⏰', '📅', '📌',
      '🔍', '💡', '📊', '📈', '🗒️', '💯',
    ],
  },
  {
    label: 'Cổ vũ',
    emojis: [
      '🔥', '⚡', '✨', '🌟', '🏆', '🥇', '🎯', '💪',
      '👍', '👏', '🙌', '🤝', '🫶', '❤️', '🧡', '💛',
      '💚', '💙', '💜', '🩷', '🎉', '🎊',
    ],
  },
  {
    label: 'Ký hiệu',
    emojis: [
      '✅', '❌', '⚠️', '❓', '❗', '💬', '👀', '☕',
      '🧋', '🍜', '💤', '🍀', '🌈', '🎵', '🚀', '⭐',
      '🔔', '🏳️', '🔄', '➕',
    ],
  },
];

const CHAT_STICKERS: Array<{ id: string; label: string; src: string }> = Object.entries(
  CHAT_STICKER_LABELS,
).map(([id, label]) => ({
  id,
  label,
  src: `${import.meta.env.BASE_URL}stickers/${id}.webp`,
}));

const STUDY_NOTES: Array<{ code: number; short: string; full: string }> = [
  { code: 1, short: '📚 Cày đề', full: '📚 Đang cày đề' },
  { code: 2, short: '🔥 Giữ Streak', full: '🔥 Đang giữ Streak' },
  { code: 3, short: '🎯 Chuẩn bị thi', full: '🎯 Chuẩn bị thi' },
  { code: 4, short: '☕ Giải lao', full: '☕ Nghỉ giải lao' },
  { code: 5, short: '💪 Thách đấu', full: '💪 Sẵn sàng thách đấu' },
];

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function toVnDateKey(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const vn = new Date(ts + VN_OFFSET_MS);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vn.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function computePairStreak(messages: FriendMessage[]): number {
  if (messages.length === 0) return 0;
  const dateSet = new Set<string>();
  for (const m of messages) {
    const key = toVnDateKey(m.created_at);
    if (key) dateSet.add(key);
  }
  if (dateSet.size === 0) return 0;

  const nowVnMs = Date.now() + VN_OFFSET_MS;
  const todayKey = toVnDateKey(new Date().toISOString());
  const yesterdayKey = toVnDateKey(new Date(nowVnMs - VN_OFFSET_MS - 24 * 60 * 60 * 1000).toISOString());

  let cursorMs = 0;
  if (dateSet.has(todayKey)) {
    cursorMs = Date.now();
  } else if (dateSet.has(yesterdayKey)) {
    cursorMs = Date.now() - 24 * 60 * 60 * 1000;
  } else {
    return 0;
  }

  let streak = 0;
  while (streak < 365) {
    const key = toVnDateKey(new Date(cursorMs).toISOString());
    if (!dateSet.has(key)) break;
    streak += 1;
    cursorMs -= 24 * 60 * 60 * 1000;
  }
  return streak;
}

function formatShortTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}p`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay}n`;
  return new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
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
  const [quizGroupFilter, setQuizGroupFilter] = useState<'all' | 'mine' | 'saved' | 'recent'>('all');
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
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0) return;

    if (isCfPrimaryActive()) {
      const idSet = new Set(unique);
      const foundMap = new Map<string, QuizMiniMeta>();
      const cdnQuizzes = await fetchFromR2Cdn<
        Array<{
          id: string;
          title: string;
          share_code?: string | null;
          course_id?: string | null;
          author_id?: string | null;
          time_limit_minutes?: number;
          question_count?: number;
        }>
      >('catalog/quizzes.json').catch(() => null);
      if (Array.isArray(cdnQuizzes)) {
        for (const q of cdnQuizzes) {
          if (idSet.has(q.id)) {
            foundMap.set(q.id, {
              id: q.id,
              title: q.title,
              share_code: q.share_code ?? null,
              course_id: q.course_id ?? null,
              author_id: q.author_id ?? null,
              time_limit_minutes: Number(q.time_limit_minutes ?? 0),
              question_count: Number(q.question_count ?? 0),
            });
          }
        }
      }
      const missing = unique.filter((id) => !foundMap.has(id));
      if (missing.length > 0) {
        const { data } = await queryPublicWithFallback((db) =>
          db
            .from('quizzes')
            .select('id, title, share_code, course_id, author_id, time_limit_minutes, questions(count)')
            .in('id', missing),
        );
        for (const row of (data as Array<{
          id: string;
          title: string;
          share_code: string | null;
          course_id: string | null;
          author_id: string | null;
          time_limit_minutes: number;
          questions?: Array<{ count: number }>;
        }>) ?? []) {
          foundMap.set(row.id, {
            id: row.id,
            title: row.title,
            share_code: row.share_code,
            course_id: row.course_id,
            author_id: row.author_id,
            time_limit_minutes: row.time_limit_minutes,
            question_count: row.questions?.[0]?.count ?? 0,
          });
        }
      }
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
      return;
    }

    const { data, error } = await supabase
      .from('quizzes')
      .select('id, title, share_code, course_id, author_id, time_limit_minutes, questions(count)')
      .in('id', unique);
    if (error || !data) return;

    setQuizMetaMap((prev) => {
      const next = { ...prev };
      for (const row of data as Array<{
        id: string;
        title: string;
        share_code: string | null;
        course_id: string | null;
        author_id: string | null;
        time_limit_minutes: number;
        questions?: Array<{ count: number }>;
      }>) {
        next[row.id] = {
          ...(prev[row.id] ?? {}),
          id: row.id,
          title: row.title,
          share_code: row.share_code,
          course_id: row.course_id,
          author_id: row.author_id,
          time_limit_minutes: row.time_limit_minutes,
          question_count: row.questions?.[0]?.count ?? prev[row.id]?.question_count ?? 0,
        };
      }
      return next;
    });
  }, []);

  const mergeMessages = useCallback((existing: FriendMessage[], incoming: FriendMessage[]) => {
    const map = new Map<string, FriendMessage>();
    for (const msg of existing) map.set(msg.id, msg);
    for (const msg of incoming) map.set(msg.id, msg);
    return Array.from(map.values()).sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    );
  }, []);

  const fetchAllMessages = useCallback(async (options?: { silent?: boolean }) => {
    if (!user?.id) return;
    const shouldShowLoader = !options?.silent && messagesCountRef.current === 0;
    if (shouldShowLoader) {
      setLoadingMessages(true);
    }
    try {
      if (isCfPrimaryActive()) {
        const cfRows = await cfMessages.list({ limit: 120 });
        lastMessagesFetchAtRef.current = Date.now();
        const rows = cfRows.slice().reverse();
        setMessages((prev) => mergeMessages(prev, rows));
        const quizIds = rows.map((r) => r.quiz_id).filter((id): id is string => Boolean(id));
        if (quizIds.length > 0) {
          void fetchQuizMetaByIds(quizIds);
        }
        return;
      }

      const { data, error } = await supabase
        .from('friend_messages')
        .select(
          'id, sender_id, recipient_id, msg_code, custom_text, quiz_id, reply_to_id, reaction, is_read, created_at, edited_at, recalled_at',
        )
        .or(`sender_id.eq.${user.id},recipient_id.eq.${user.id}`)
        .order('created_at', { ascending: false })
        .limit(120);

      if (!error && data) {
        lastMessagesFetchAtRef.current = Date.now();
        const rows = (data as FriendMessage[]).slice().reverse();
        setMessages((prev) => mergeMessages(prev, rows));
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
  }, [fetchQuizMetaByIds, mergeMessages, user?.id]);

  const CONVERSATION_PAGE_SIZE = 60;

  const fetchConversationMessages = useCallback(
    async (friendId: string, options?: { before?: string }) => {
      if (!user?.id || !friendId) return;
      const isLoadOlder = Boolean(options?.before);
      if (isLoadOlder) {
        setLoadingMoreFriendId(friendId);
        suppressAutoScrollRef.current = true;
      }
      try {
        if (isCfPrimaryActive()) {
          const cfRows = await cfMessages.list({
            friendId,
            before: options?.before,
            limit: CONVERSATION_PAGE_SIZE + 1,
          });
          fetchedConversationFriendsRef.current.add(friendId);
          const hasMore = cfRows.length > CONVERSATION_PAGE_SIZE;
          const sliced = hasMore ? cfRows.slice(0, CONVERSATION_PAGE_SIZE) : cfRows;
          setHasMoreByFriend((prev) => ({ ...prev, [friendId]: hasMore }));
          setMessages((prev) => mergeMessages(prev, sliced));
          const quizIds = sliced
            .map((r) => r.quiz_id)
            .filter((id): id is string => Boolean(id));
          if (quizIds.length > 0) {
            void fetchQuizMetaByIds(quizIds);
          }
          return;
        }

        let query = supabase
          .from('friend_messages')
          .select(
            'id, sender_id, recipient_id, msg_code, custom_text, quiz_id, reply_to_id, reaction, is_read, created_at, edited_at, recalled_at',
          )
          .or(
            `and(sender_id.eq.${user.id},recipient_id.eq.${friendId}),and(sender_id.eq.${friendId},recipient_id.eq.${user.id})`,
          )
          .order('created_at', { ascending: false })
          .limit(CONVERSATION_PAGE_SIZE + 1);

        if (options?.before) {
          query = query.lt('created_at', options.before);
        }

        const { data, error } = await query;
        if (!error && data) {
          fetchedConversationFriendsRef.current.add(friendId);
          const hasMore = data.length > CONVERSATION_PAGE_SIZE;
          const sliced = (
            hasMore ? data.slice(0, CONVERSATION_PAGE_SIZE) : data
          ) as FriendMessage[];
          setHasMoreByFriend((prev) => ({ ...prev, [friendId]: hasMore }));
          setMessages((prev) => mergeMessages(prev, sliced));
          const quizIds = sliced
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
    [fetchQuizMetaByIds, mergeMessages, user?.id],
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

    const handleTypingData = (data: {
      fromUserId?: string;
      toUserId?: string;
      isTyping?: boolean;
    } | null) => {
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
  }, [isRealtimeSuspended, open, profile?.show_active_status, selectedFriendId, shouldHide, user?.id]);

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

            void (async () => {
              let sender = friendsRef.current.find((f) => f.id === row.sender_id);
              if (!sender) {
                if (isCfPrimaryActive()) {
                  const pMap = await fetchPublicProfilesWithFallback([row.sender_id]);
                  const prof = pMap.get(row.sender_id);
                  if (prof && active) {
                    sender = {
                      id: prof.id,
                      full_name: prof.full_name || 'Bạn bè',
                      avatar_url: prof.avatar_url || '',
                    };
                  }
                } else {
                  const { data: prof } = await supabase
                    .from('profiles')
                    .select('id, full_name, avatar_url')
                    .eq('id', row.sender_id)
                    .maybeSingle();
                  if (prof && active) {
                    sender = {
                      id: prof.id,
                      full_name: prof.full_name || 'Bạn bè',
                      avatar_url: prof.avatar_url || '',
                    };
                  }
                }
              }

              let quizTitle: string | null = row.quiz_id
                ? quizMetaMapRef.current[row.quiz_id]?.title ?? null
                : null;
              if (row.quiz_id && !quizTitle) {
                const { data: qData } = isCfPrimaryActive()
                  ? await queryPublicWithFallback((db) =>
                      db.from('quizzes').select('title').eq('id', row.quiz_id!).maybeSingle(),
                    )
                  : await supabase
                      .from('quizzes')
                      .select('title')
                      .eq('id', row.quiz_id)
                      .maybeSingle();
                if (qData?.title) quizTitle = qData.title;
              }

              if (!active || shouldHideRef.current) return;
              const senderName = sender?.full_name || 'Một người bạn';
              const senderAvatar = sender?.avatar_url || '';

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
            })();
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
  }, [fetchAllMessages, fetchQuizMetaByIds, isRealtimeSuspended, user?.id]);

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
    const loadFollowContacts = isCfPrimaryActive()
      ? cfFollows.getFull(user.id).then(({ followers, following }) => {
          if (!active) return;
          const followingSet = new Set(following.map((f) => f.id));
          const followerSet = new Set(followers.map((f) => f.id));
          setFollowingIdsSet(followingSet);
          setFollowerIdsSet(followerSet);
          setFriends(
            following.map((p) => ({
              id: p.id,
              full_name: p.full_name || 'Thành viên',
              avatar_url: p.avatar_url || '',
              study_note_code: null,
              last_seen_at: p.last_seen_at ?? null,
              show_active_status: p.show_active_status !== false,
            })),
          );
          setLoadingFriends(false);
        })
      : Promise.all([
          supabase.from('user_follows').select('following_id').eq('follower_id', user.id),
          supabase.from('user_follows').select('follower_id').eq('following_id', user.id),
        ]).then(async ([followingRes, followersRes]) => {
          if (!active) return;
          const followingSet = new Set(
            ((followingRes.data as Array<{ following_id: string }>) ?? []).map(
              (r) => r.following_id,
            ),
          );
          const followerSet = new Set(
            ((followersRes.data as Array<{ follower_id: string }>) ?? []).map(
              (r) => r.follower_id,
            ),
          );
          setFollowingIdsSet(followingSet);
          setFollowerIdsSet(followerSet);

          const contactIds = new Set<string>(followingSet);
          for (const m of messages) {
            const otherId = m.sender_id === user.id ? m.recipient_id : m.sender_id;
            if (otherId && otherId !== user.id) contactIds.add(otherId);
          }

          if (contactIds.size === 0) {
            setFriends([]);
            setLoadingFriends(false);
            return;
          }

          const { data: profs } = await supabase
            .from('profiles')
            .select('id, full_name, avatar_url, study_note_code, last_seen_at, show_active_status')
            .in('id', Array.from(contactIds));
          if (!active) return;
          const list = ((profs as Profile[]) ?? []).map((p) => ({
            id: p.id,
            full_name: p.full_name || 'Thành viên',
            avatar_url: p.avatar_url || '',
            study_note_code: p.study_note_code ?? null,
            last_seen_at: p.last_seen_at ?? null,
            show_active_status: p.show_active_status !== false,
          }));
          setFriends(list);
          setLoadingFriends(false);
        });

    loadFollowContacts.catch(() => {
      if (active) setLoadingFriends(false);
    });

    setLoadingQuizzes(true);
    Promise.all([
      fetchBookmarkIds(user.id),
      isCfPrimaryActive()
        ? cfAttempts.list({ limit: 30 }).then((data) => ({ data }))
        : supabase
            .from('attempts')
            .select('quiz_id')
            .eq('user_id', user.id)
            .order('completed_at', { ascending: false })
            .limit(30),
      isCfPrimaryActive()
        ? Promise.all([
            fetchFromR2Cdn<
              Array<{
                id: string;
                title: string;
                share_code?: string | null;
                course_id?: string | null;
                author_id?: string | null;
                time_limit_minutes?: number;
                question_count?: number;
                questions?: Array<{ count: number }>;
                is_archived?: boolean;
                created_at?: string;
              }>
            >('catalog/quizzes.json').catch(() => null),
            cfContent.listMyQuizzes(80).catch(() => []),
          ]).then(([cdnQuizzes, myQuizzes]) => {
            const byId = new Map<
              string,
              {
                id: string;
                title: string;
                share_code: string | null;
                course_id: string | null;
                author_id: string | null;
                time_limit_minutes: number;
                questions?: Array<{ count: number }>;
                created_at?: string;
              }
            >();
            for (const q of [...(myQuizzes ?? []), ...(Array.isArray(cdnQuizzes) ? cdnQuizzes : [])]) {
              if (!q?.id || q.is_archived || byId.has(q.id)) continue;
              const rawCount = (q as { question_count?: number }).question_count;
              const nestedCount = (q as { questions?: Array<{ count: number }> }).questions?.[0]
                ?.count;
              const qCount = typeof rawCount === 'number' ? rawCount : nestedCount ?? 0;
              byId.set(q.id, {
                id: q.id,
                title: q.title,
                share_code: q.share_code ?? null,
                course_id: q.course_id ?? null,
                author_id: q.author_id ?? null,
                time_limit_minutes: Number(q.time_limit_minutes ?? 0),
                questions: [{ count: qCount }],
                created_at: q.created_at,
              });
            }
            const merged = Array.from(byId.values())
              .sort((a, b) =>
                String(b.created_at || '').localeCompare(String(a.created_at || '')),
              )
              .slice(0, 80);
            return { data: merged };
          })
        : supabase
            .from('quizzes')
            .select(
              'id, title, share_code, course_id, author_id, time_limit_minutes, visibility, questions(count)',
            )
            .or(`visibility.eq.public,author_id.eq.${user.id}`)
            .eq('is_archived', false)
            .order('created_at', { ascending: false })
            .limit(80),
    ])
      .then(([bookmarkedIds, recentAttemptsRes, quizzesRes]) => {
        if (!active) return;
        const bookmarkSet = new Set(bookmarkedIds);
        const recentSet = new Set(
          ((recentAttemptsRes.data as Array<{ quiz_id: string }>) ?? []).map((a) => a.quiz_id),
        );
        const rows = (
          (quizzesRes.data as Array<{
            id: string;
            title: string;
            share_code: string | null;
            course_id: string | null;
            author_id: string | null;
            time_limit_minutes: number;
            questions?: Array<{ count: number }>;
          }>) ?? []
        ).map((q) => ({
          id: q.id,
          title: q.title,
          share_code: q.share_code,
          course_id: q.course_id,
          author_id: q.author_id,
          time_limit_minutes: q.time_limit_minutes,
          question_count: q.questions?.[0]?.count ?? 0,
          isBookmarked: bookmarkSet.has(q.id),
          isRecentAttempt: recentSet.has(q.id),
        }));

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
  const conversations = useMemo(() => {
    if (!user?.id) return [];
    const byFriend = new Map<string, FriendMessage[]>();
    for (const m of messages) {
      const otherId = m.sender_id === user.id ? m.recipient_id : m.sender_id;
      const arr = byFriend.get(otherId) ?? [];
      arr.push(m);
      byFriend.set(otherId, arr);
    }

    const nowMs = Date.now();
    return friends
      .map((f) => {
        const thread = byFriend.get(f.id) ?? [];
        const lastMsg = thread.length > 0 ? thread[thread.length - 1] : null;
        const unread = thread.filter((m) => m.recipient_id === user.id && !m.is_read).length;
        const streak = computePairStreak(thread);
        const isMutual = followingIdsSet.has(f.id) && followerIdsSet.has(f.id);
        const iSent = thread.some((m) => m.sender_id === user.id);
        const theySent = thread.some((m) => m.sender_id === f.id);
        const isIncomingStranger = !isMutual && theySent && !iSent;
        const isPendingOutgoing = !isMutual && !theySent;
        const sentLast24h =
          isPendingOutgoing &&
          thread.some(
            (m) =>
              m.sender_id === user.id &&
              nowMs - new Date(m.created_at).getTime() < 24 * 60 * 60 * 1000,
          );
        return {
          friend: f,
          thread,
          lastMsg,
          unread,
          streak,
          isMutual,
          isIncomingStranger,
          isPendingOutgoing,
          sentLast24h,
        };
      })
      .sort((a, b) => {
        if (a.lastMsg && b.lastMsg) {
          return (
            new Date(b.lastMsg.created_at).getTime() - new Date(a.lastMsg.created_at).getTime()
          );
        }
        if (a.lastMsg && !b.lastMsg) return -1;
        if (!a.lastMsg && b.lastMsg) return 1;
        return a.friend.full_name.localeCompare(b.friend.full_name, 'vi');
      });
  }, [friends, messages, user?.id, followingIdsSet, followerIdsSet]);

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
        setMessages((prev) =>
          prev.map((m) => (m.id === targetEdit.id ? targetEdit : m)),
        );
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
      const matchedPreset = trimmed
        ? presetMessages.find((m) => m.label === trimmed)
        : undefined;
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
            {/* LEFT COLUMN: Conversation List + IG Notes */}
            <aside
              className={`flex h-full flex-col border-slate-200 bg-slate-50/90 md:w-[330px] lg:w-[360px] md:shrink-0 md:border-r dark:border-slate-800 dark:bg-slate-950/75 love:border-pink-200/80 love:bg-pink-50/50 ${
                mobileView === 'chat' ? 'hidden md:flex' : 'flex w-full'
              }`}
            >
            {/* Left Header */}
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800 love:border-pink-100">
              <div className="flex items-center gap-2">
                <MessageCircle className="h-4 w-4 text-indigo-600 dark:text-indigo-400 love:text-pink-600" />
                <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Direct Ôn Thi
                </span>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 md:hidden dark:hover:bg-slate-800"
                aria-label="Đóng"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Search Friends */}
            <div className="px-3 pt-2.5 pb-1.5">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={friendSearch}
                  onChange={(e) => setFriendSearch(e.target.value)}
                  placeholder="Tìm bạn bè..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-800 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:focus:bg-white"
                />
              </div>
            </div>

            {/* Horizontal IG Notes Strip */}
            <div className="relative border-b border-slate-100 px-3 py-2 dark:border-slate-800 love:border-pink-100">
              {notesCanScrollLeft && (
                <button
                  type="button"
                  aria-label="Cuộn ghi chú sang trái"
                  onClick={() => notesStripRef.current?.scrollBy({ left: -180, behavior: 'smooth' })}
                  className="absolute top-1/2 left-1 z-20 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-600 shadow-md transition hover:scale-105 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200 love:border-pink-200 love:text-pink-600"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
              )}
              {notesCanScrollRight && (
                <button
                  type="button"
                  aria-label="Cuộn ghi chú sang phải"
                  onClick={() => notesStripRef.current?.scrollBy({ left: 180, behavior: 'smooth' })}
                  className="absolute top-1/2 right-1 z-20 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-600 shadow-md transition hover:scale-105 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200 love:border-pink-200 love:text-pink-600"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              )}
              <div
                ref={notesStripRef}
                onScroll={updateNotesScrollState}
                onWheel={(e) => {
                  const el = notesStripRef.current;
                  if (!el || el.scrollWidth <= el.clientWidth) return;
                  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                    el.scrollLeft += e.deltaY;
                  }
                }}
                className="flex items-end gap-3 overflow-x-auto overscroll-contain pt-4 pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
              >
                {/* My IG Note */}
                <button
                  type="button"
                  onClick={() => setShowNotePicker((v) => !v)}
                  className="group relative flex shrink-0 flex-col items-center gap-1"
                  title="Cập nhật trạng thái học tập của bạn"
                >
                  <span className="absolute -top-3.5 left-1/2 z-10 -translate-x-1/2 rounded-full border border-slate-200 bg-white px-1.5 py-0.5 text-[9px] font-bold whitespace-nowrap text-slate-700 shadow-2xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 love:border-pink-200">
                    {myStudyNote ? myStudyNote.short : '+ Ghi chú'}
                  </span>
                  <div className="rounded-full ring-2 ring-indigo-500/40 ring-offset-1 dark:ring-offset-slate-900 love:ring-pink-400/50">
                    <UserAvatar
                      src={profile?.avatar_url}
                      name={profile?.full_name || 'Bạn'}
                      size="sm"
                    />
                  </div>
                  <span className="max-w-[54px] truncate text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    Ghi chú
                  </span>
                </button>

                {/* Friends' IG Notes */}
                {friends.map((f) => {
                  const note = STUDY_NOTES.find((n) => n.code === f.study_note_code);
                  const online = isUserOnline(f.id, f.show_active_status, f.last_seen_at);
                  const presence = formatPresenceLabel(
                    online,
                    f.last_seen_at,
                    canSeePresence && f.show_active_status !== false,
                  );
                  return (
                    <button
                      key={`note-${f.id}`}
                      type="button"
                      onClick={() => handleSelectConversation(f.id)}
                      className="relative flex shrink-0 flex-col items-center gap-1"
                    >
                      {note && (
                        <span className="absolute -top-3.5 left-1/2 z-10 -translate-x-1/2 rounded-full border border-indigo-100 bg-indigo-50 px-1.5 py-0.5 text-[9px] font-bold whitespace-nowrap text-indigo-700 shadow-2xs dark:border-indigo-800 dark:bg-indigo-950 dark:text-indigo-200 love:border-pink-200 love:bg-pink-50 love:text-pink-700">
                          {note.short}
                        </span>
                      )}
                      <UserAvatar
                        src={f.avatar_url}
                        name={f.full_name}
                        size="sm"
                        isOnline={online}
                        offlineBadge={presence?.shortBadge ?? null}
                      />
                      <span className="max-w-[54px] truncate text-[10px] font-medium text-slate-600 dark:text-slate-300">
                        {f.full_name.split(' ').slice(-1)[0]}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* IG Note Picker Popover */}
              {showNotePicker && (
                <div className="mt-2 rounded-2xl border border-slate-200 bg-slate-50 p-2 shadow-sm dark:border-slate-700 dark:bg-slate-950 love:border-pink-200 love:bg-pink-50/60">
                  <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold text-slate-500">
                    <span>Trạng thái học tập của bạn</span>
                    {profile?.study_note_code && (
                      <button
                        type="button"
                        onClick={() => void handleSaveStudyNote(null)}
                        className="text-rose-500 hover:underline"
                      >
                        Xóa
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {STUDY_NOTES.map((n) => (
                      <button
                        key={n.code}
                        type="button"
                        onClick={() => void handleSaveStudyNote(n.code)}
                        className={`rounded-full px-2 py-1 text-[10px] font-bold transition ${
                          profile?.study_note_code === n.code
                            ? 'bg-indigo-600 text-white love:bg-pink-500'
                            : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        {n.full}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Friends / Strangers Tabs */}
            <div className="flex items-center gap-1 border-b border-slate-100 px-2.5 py-1.5 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => setChatListTab('friends')}
                className={`flex-1 rounded-xl px-2.5 py-1 text-[11px] font-bold transition ${
                  chatListTab === 'friends'
                    ? 'bg-indigo-600 text-white shadow-xs love:bg-pink-500'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                }`}
              >
                Bạn bè ({friendConversations.length})
              </button>
              <button
                type="button"
                onClick={() => setChatListTab('strangers')}
                className={`inline-flex flex-1 items-center justify-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-bold transition ${
                  chatListTab === 'strangers'
                    ? 'bg-amber-500 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                }`}
              >
                <span>Người lạ</span>
                {strangerConversations.length > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] font-extrabold ${
                      chatListTab === 'strangers'
                        ? 'bg-white/25 text-white'
                        : strangerPendingCount > 0
                          ? 'bg-rose-500 text-white'
                          : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {strangerPendingCount > 0 ? strangerPendingCount : strangerConversations.length}
                  </span>
                )}
              </button>
            </div>

            {/* Conversation List */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-1.5">
              {loadingFriends ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin" /> Đang tải...
                </div>
              ) : chatListTab === 'strangers' && strangerConversations.length === 0 ? (
                <div className="m-2 rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  Chưa có tin nhắn chờ từ người lạ.
                </div>
              ) : friends.length === 0 ? (
                <div className="m-2 rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  Hãy theo dõi bạn bè trên{' '}
                  <Link
                    to="/leaderboard"
                    onClick={() => setOpen(false)}
                    className="font-bold text-indigo-600 hover:underline dark:text-indigo-400 love:text-pink-600"
                  >
                    Bảng xếp hạng
                  </Link>{' '}
                  để nhắn tin ôn thi!
                </div>
              ) : filteredConversations.length === 0 && !(friendSearch.trim().length >= 2 && (searchingRemoteUsers || filteredRemoteUsers.length > 0)) ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  Không tìm thấy cuộc trò chuyện phù hợp.
                </p>
              ) : (
                filteredConversations.map(({ friend, lastMsg, unread, streak, isPendingOutgoing }) => {
                  const isActive = friend.id === selectedFriendId;
                  const lastText = lastMsg
                    ? `${lastMsg.sender_id === user.id ? 'Bạn: ' : ''}${getFriendMessageText(
                        lastMsg,
                        presetMessages,
                      )}`
                    : 'Chưa có tin nhắn • Bắt đầu ngay';

                  const online = isUserOnline(friend.id, friend.show_active_status, friend.last_seen_at);
                  const presence = formatPresenceLabel(
                    online,
                    friend.last_seen_at,
                    canSeePresence && friend.show_active_status !== false,
                  );
                  const friendActiveQuiz = getUserActiveQuiz(friend.id, friend.show_active_status);

                  return (
                    <button
                      key={friend.id}
                      type="button"
                      onClick={() => handleSelectConversation(friend.id)}
                      className={`flex w-full items-center gap-2.5 rounded-2xl px-2.5 py-2 text-left transition ${
                        isActive
                          ? 'bg-indigo-50/90 dark:bg-indigo-950/50 love:bg-pink-50'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="relative shrink-0">
                        <UserAvatar
                          src={friend.avatar_url}
                          name={friend.full_name}
                          size="sm"
                          isOnline={online}
                          offlineBadge={presence?.shortBadge ?? null}
                        />
                        {unread > 0 && (
                          <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-rose-500 dark:border-slate-900" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`truncate text-[13px] sm:text-sm ${
                              unread > 0
                                ? 'font-black text-slate-900 dark:text-white'
                                : 'font-bold text-slate-800 dark:text-slate-100'
                            }`}
                          >
                            {friend.full_name}
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            {isPendingOutgoing && (
                              <span className="rounded-full bg-sky-100 px-1.5 py-0.2 text-[9px] font-bold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                                Tin chờ
                              </span>
                            )}
                            {streak >= 2 && (
                              <span
                                className="rounded-full bg-amber-50 px-1.5 py-0.2 text-[9px] font-black text-amber-600 dark:bg-amber-950/60 dark:text-amber-300"
                                title={`Chuỗi ${streak} ngày tương tác liên tiếp`}
                              >
                                🔥{streak}
                              </span>
                            )}
                            {lastMsg && (
                              <span className="text-[11px] sm:text-xs text-slate-400">
                                {formatShortTime(lastMsg.created_at)}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-1.5">
                          <p
                            className={`min-w-0 flex-1 truncate text-[11px] sm:text-xs ${
                              unread > 0
                                ? 'font-semibold text-slate-800 dark:text-slate-200'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {lastText}
                          </p>
                          {lastMsg && lastMsg.sender_id === user.id && (
                            <span
                              title={lastMsg.is_read ? 'Đã xem' : 'Đã gửi'}
                              className={`shrink-0 ${
                                lastMsg.is_read
                                  ? 'text-indigo-500 dark:text-indigo-400 love:text-pink-500'
                                  : 'text-slate-400'
                              }`}
                            >
                              {lastMsg.is_read ? (
                                <CheckCheck className="h-3 w-3" />
                              ) : (
                                <Check className="h-3 w-3" />
                              )}
                            </span>
                          )}
                        </div>
                        {friendActiveQuiz && (
                          <Link
                            to={`/quiz/${friendActiveQuiz.id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpen(false);
                            }}
                            title={`Vào làm cùng: ${friendActiveQuiz.title}`}
                            className="mt-0.5 inline-flex max-w-full items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 transition hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 love:bg-pink-50 love:text-pink-700"
                          >
                            <span className="truncate">
                              ⚡ Đang làm:{' '}
                              {friendActiveQuiz.courseCode ? `[${friendActiveQuiz.courseCode}] ` : ''}
                              {friendActiveQuiz.title}
                            </span>
                          </Link>
                        )}
                      </div>
                    </button>
                  );
                })
              )}

              {friendSearch.trim().length >= 2 &&
                (searchingRemoteUsers || filteredRemoteUsers.length > 0) && (
                  <div className="mt-2 border-t border-slate-100 pt-2 dark:border-slate-800 love:border-pink-100">
                    <div className="flex items-center justify-between px-2.5 pb-1.5">
                      <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                        Tìm người dùng khác trên HNUE Quiz
                      </span>
                      {searchingRemoteUsers && (
                        <Loader2 className="h-3 w-3 animate-spin text-slate-400" />
                      )}
                    </div>
                    <div className="space-y-1">
                      {filteredRemoteUsers.map((member) => {
                        const sub = [member.student_class, member.school]
                          .map((s) => s?.trim())
                          .filter(Boolean)
                          .join(' • ');
                        return (
                          <div
                            key={member.id}
                            className="flex items-center gap-2 rounded-2xl px-2.5 py-2 transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
                          >
                            <UserAvatar
                              src={member.avatar_url}
                              name={member.full_name}
                              size="sm"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                                {member.full_name}
                              </p>
                              {sub && (
                                <p className="truncate text-[10px] text-slate-400">{sub}</p>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <Link
                                to={`/user/${member.id}`}
                                onClick={() => setOpen(false)}
                                className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                Hồ sơ
                              </Link>
                              <button
                                type="button"
                                onClick={() =>
                                  openDirectChatWithUser({
                                    id: member.id,
                                    full_name: member.full_name,
                                    avatar_url: member.avatar_url,
                                  })
                                }
                                className="rounded-lg bg-indigo-600 px-2 py-1 text-[10px] font-bold text-white transition hover:bg-indigo-700 love:bg-pink-500 love:hover:bg-pink-600"
                              >
                                Nhắn tin
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
            </div>
          </aside>

          {/* RIGHT COLUMN: 1-1 Chat View */}
          <section
            className={`flex h-full min-w-0 flex-1 flex-col bg-white dark:bg-slate-900 love:bg-[#fffbfc] ${
              mobileView === 'list' ? 'hidden md:flex' : 'flex w-full'
            }`}
          >
            {activeConversation ? (
              <>
                {/* Chat Header */}
                <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2.5 dark:border-slate-800 love:border-pink-100">
                  <div className="flex min-w-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setMobileView('list')}
                      className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 md:hidden dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <ArrowLeft className="h-4 w-4" />
                    </button>
                    {(() => {
                      const online = isUserOnline(
                        activeConversation.friend.id,
                        activeConversation.friend.show_active_status,
                        activeConversation.friend.last_seen_at,
                      );
                      const presence = formatPresenceLabel(
                        online,
                        activeConversation.friend.last_seen_at,
                        canSeePresence && activeConversation.friend.show_active_status !== false,
                      );
                      const activeFriendQuiz = getUserActiveQuiz(
                        activeConversation.friend.id,
                        activeConversation.friend.show_active_status,
                      );
                      const isFriendTyping = Boolean(typingByFriend[activeConversation.friend.id]);
                      return (
                        <>
                          <UserAvatar
                            src={activeConversation.friend.avatar_url}
                            name={activeConversation.friend.full_name}
                            size="sm"
                            isOnline={online}
                            offlineBadge={presence?.shortBadge ?? null}
                          />
                          <div className="min-w-0">
                            <Link
                              to={`/user/${activeConversation.friend.id}`}
                              onClick={() => setOpen(false)}
                              className="block truncate text-[13px] sm:text-sm font-extrabold text-slate-900 hover:text-indigo-600 hover:underline dark:text-white love:hover:text-pink-600"
                            >
                              {activeConversation.friend.full_name}
                            </Link>
                            <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-400">
                              {isFriendTyping ? (
                                <span className="font-bold text-emerald-600 dark:text-emerald-400 animate-pulse">
                                  Đang soạn tin...
                                </span>
                              ) : presence ? (
                                <span
                                  className={
                                    presence.isOnline
                                      ? 'font-bold text-emerald-600 dark:text-emerald-400'
                                      : 'font-medium text-slate-500 dark:text-slate-400'
                                  }
                                >
                                  {presence.text}
                                </span>
                              ) : (
                                <span>Bạn bè theo dõi chéo</span>
                              )}
                              {activeConversation.streak >= 1 && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-1.5 py-0.2 font-extrabold text-amber-600 dark:bg-amber-950/60 dark:text-amber-300">
                                  <Flame className="h-2.5 w-2.5" /> {activeConversation.streak} ngày
                                </span>
                              )}
                            </div>
                            {activeFriendQuiz && (
                              <Link
                                to={`/quiz/${activeFriendQuiz.id}`}
                                onClick={() => setOpen(false)}
                                className="mt-1 inline-flex max-w-full items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300 love:border-pink-200 love:bg-pink-50 love:text-pink-700"
                              >
                                <span className="truncate">
                                  ⚡ Đang làm:{' '}
                                  {activeFriendQuiz.courseCode
                                    ? `[${activeFriendQuiz.courseCode}] `
                                    : ''}
                                  {activeFriendQuiz.title}
                                </span>
                              </Link>
                            )}
                          </div>
                        </>
                      );
                    })()}
                  </div>

                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                    aria-label="Đóng"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Chat Messages */}
                <div className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-4 py-3">
                  {loadingMessages && activeConversation.thread.length === 0 ? (
                    <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-400">
                      <Loader2 className="h-4 w-4 animate-spin" /> Đang tải hội thoại...
                    </div>
                  ) : activeConversation.thread.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                      <Sparkles className="mb-2 h-7 w-7 text-indigo-300 love:text-pink-300" />
                      <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                        Bắt đầu cuộc trò chuyện với {activeConversation.friend.full_name}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Nhập tin nhắn, chọn gợi ý nhanh hoặc đính kèm bộ đề để rủ bạn cùng ôn thi!
                      </p>
                    </div>
                  ) : (
                    <>
                      {hasMoreByFriend[activeConversation.friend.id] && (
                        <div className="mb-3 flex justify-center">
                          <button
                            type="button"
                            disabled={loadingMoreFriendId === activeConversation.friend.id}
                            onClick={() => {
                              const oldest = activeConversation.thread[0];
                              if (oldest) {
                                void fetchConversationMessages(activeConversation.friend.id, {
                                  before: oldest.created_at,
                                });
                              }
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            {loadingMoreFriendId === activeConversation.friend.id ? (
                              <>
                                <Loader2 className="h-3 w-3 animate-spin" />
                                Đang tải tin cũ...
                              </>
                            ) : (
                              'Tải thêm tin nhắn cũ'
                            )}
                          </button>
                        </div>
                      )}
                      {(() => {
                      let lastMineMsgId: string | null = null;
                      const msgById = new Map<string, FriendMessage>();
                      for (let i = activeConversation.thread.length - 1; i >= 0; i -= 1) {
                        const m = activeConversation.thread[i];
                        msgById.set(m.id, m);
                        if (!lastMineMsgId && m.sender_id === user.id) {
                          lastMineMsgId = m.id;
                        }
                      }
                      const GROUP_WINDOW_MS = 2 * 60 * 1000;
                      return activeConversation.thread.map((msg, idx) => {
                      const prevMsg = idx > 0 ? activeConversation.thread[idx - 1] : null;
                      const nextMsg =
                        idx < activeConversation.thread.length - 1
                          ? activeConversation.thread[idx + 1]
                          : null;
                      const isGroupedWithPrev = Boolean(
                        prevMsg &&
                          prevMsg.sender_id === msg.sender_id &&
                          new Date(msg.created_at).getTime() -
                            new Date(prevMsg.created_at).getTime() <=
                            GROUP_WINDOW_MS,
                      );
                      const isGroupedWithNext = Boolean(
                        nextMsg &&
                          nextMsg.sender_id === msg.sender_id &&
                          new Date(nextMsg.created_at).getTime() -
                            new Date(msg.created_at).getTime() <=
                            GROUP_WINDOW_MS,
                      );
                      const isMine = msg.sender_id === user.id;
                      const isLastMine = isMine && msg.id === lastMineMsgId;
                      const isRecalled = Boolean(msg.recalled_at);
                      const stickerId = !isRecalled && !msg.quiz_id ? parseStickerId(msg.custom_text) : null;
                      const canEditMsg = Boolean(
                        isMine &&
                          !isRecalled &&
                          !msg.quiz_id &&
                          !stickerId &&
                          msg.custom_text?.trim(),
                      );
                      const msgText = getFriendMessageText(msg, presetMessages);
                      const repliedMsg = msg.reply_to_id
                        ? (msgById.get(msg.reply_to_id) ?? null)
                        : null;
                      const repliedText = repliedMsg
                        ? getFriendMessageText(repliedMsg, presetMessages)
                        : msg.reply_to_id
                          ? 'Tin nhắn gốc đã bị xóa'
                          : '';
                      const quizMeta = msg.quiz_id ? quizMetaMap[msg.quiz_id] : null;
                      const course = quizMeta?.course_id
                        ? courseById.get(quizMeta.course_id) ?? null
                        : null;
                      const courseColor = course
                        ? getCourseColor(course.code, course.category)
                        : null;
                      const reactionMenuOpen = activeReactionMsgId === msg.id;
                      const reactionFullPickerOpen = reactionEmojiPickerMsgId === msg.id;
                      const showFooter = !isGroupedWithNext || isLastMine;
                      const bubbleRounding = isMine
                        ? !isGroupedWithPrev && isGroupedWithNext
                          ? 'rounded-2xl rounded-br-md'
                          : isGroupedWithPrev && isGroupedWithNext
                            ? 'rounded-2xl rounded-r-md'
                            : isGroupedWithPrev && !isGroupedWithNext
                              ? 'rounded-2xl rounded-tr-md rounded-br-sm'
                              : 'rounded-2xl rounded-br-sm'
                        : !isGroupedWithPrev && isGroupedWithNext
                          ? 'rounded-2xl rounded-bl-md'
                          : isGroupedWithPrev && isGroupedWithNext
                            ? 'rounded-2xl rounded-l-md'
                            : isGroupedWithPrev && !isGroupedWithNext
                              ? 'rounded-2xl rounded-tl-md rounded-bl-sm'
                              : 'rounded-2xl rounded-bl-sm';

                      return (
                        <div
                          key={msg.id}
                          ref={(el) => {
                            messageRefsMap.current[msg.id] = el;
                          }}
                          className={`flex items-end gap-1.5 transition-colors duration-500 ${
                            idx === 0 ? 'mt-0' : isGroupedWithPrev ? 'mt-0.5' : 'mt-3'
                          } ${isMine ? 'justify-end' : 'justify-start'} ${
                            highlightedMsgId === msg.id
                              ? 'rounded-2xl bg-indigo-50/90 p-1 -mx-1 ring-2 ring-indigo-400/60 dark:bg-indigo-950/50 love:bg-pink-50/90 love:ring-pink-400/60'
                              : ''
                          }`}
                        >
                          {!isMine &&
                            (!isGroupedWithNext ? (
                              <UserAvatar
                                src={activeConversation.friend.avatar_url}
                                name={activeConversation.friend.full_name}
                                size="xs"
                                className="mb-4 shrink-0"
                              />
                            ) : (
                              <span className="w-6 shrink-0" aria-hidden="true" />
                            ))}

                          <div
                            className={`group relative flex max-w-[82%] flex-col ${
                              isMine ? 'items-end' : 'items-start'
                            }`}
                          >
                            {/* Reply Quote Preview above bubble */}
                            {msg.reply_to_id && (
                              <button
                                type="button"
                                onClick={() => repliedMsg && scrollToOriginalMessage(repliedMsg.id)}
                                disabled={!repliedMsg}
                                className={`mb-1 flex max-w-full items-center gap-1.5 rounded-xl border px-2.5 py-1 text-left text-[11px] transition ${
                                  repliedMsg ? 'cursor-pointer hover:opacity-90' : 'cursor-default opacity-70'
                                } ${
                                  isMine
                                    ? 'border-indigo-200/80 bg-indigo-50/70 text-indigo-900 dark:border-indigo-800/60 dark:bg-indigo-950/40 dark:text-indigo-200 love:border-pink-200 love:bg-pink-50/80 love:text-rose-900'
                                    : 'border-slate-200/90 bg-slate-50 text-slate-600 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-300 love:border-pink-200/80 love:bg-pink-50/60'
                                }`}
                              >
                                <Reply className="h-3 w-3 shrink-0 opacity-70" />
                                <span className="truncate font-semibold">
                                  {repliedMsg
                                    ? repliedMsg.sender_id === user.id
                                      ? 'Bạn: '
                                      : `${activeConversation.friend.full_name}: `
                                    : ''}
                                  <span className="font-normal opacity-85">{repliedText}</span>
                                </span>
                              </button>
                            )}

                            <div
                              className={`flex items-center gap-1.5 ${
                                isMine ? 'flex-row-reverse' : 'flex-row'
                              }`}
                            >
                              {isRecalled ? (
                                <div className="rounded-2xl border border-dashed border-slate-300/80 bg-slate-50/70 px-3.5 py-2 text-xs italic text-slate-400 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-500">
                                  Tin nhắn đã được thu hồi
                                </div>
                              ) : stickerId ? (
                                <div
                                  onClick={() => {
                                    if (!isMine) {
                                      setActiveReactionMsgId((prev) =>
                                        prev === msg.id ? null : msg.id,
                                      );
                                      setReactionEmojiPickerMsgId(null);
                                    }
                                  }}
                                  className={`relative select-none ${
                                    !isMine ? 'cursor-pointer' : ''
                                  } ${msg.reaction ? 'mb-1.5' : ''}`}
                                  title={CHAT_STICKER_LABELS[stickerId]}
                                >
                                  <img
                                    src={`${import.meta.env.BASE_URL}stickers/${stickerId}.webp`}
                                    alt={CHAT_STICKER_LABELS[stickerId]}
                                    className="h-28 w-28 sm:h-32 sm:w-32 object-contain drop-shadow-sm transition-transform hover:scale-105"
                                    loading="lazy"
                                  />
                                  {msg.reaction && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (!isMine) void handleReact(msg, msg.reaction!);
                                      }}
                                      className={`absolute -bottom-1 ${
                                        isMine ? 'left-1' : 'right-1'
                                      } rounded-full border border-slate-200 bg-white px-1.5 py-0.2 text-[12px] leading-tight shadow-xs dark:border-slate-700 dark:bg-slate-900`}
                                    >
                                      {msg.reaction}
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <div
                                  onClick={() => {
                                    if (!isMine) {
                                      setActiveReactionMsgId((prev) =>
                                        prev === msg.id ? null : msg.id,
                                      );
                                      setReactionEmojiPickerMsgId(null);
                                    }
                                  }}
                                  className={`relative ${bubbleRounding} px-3.5 py-2 text-[13px] sm:text-sm leading-relaxed shadow-2xs ${
                                    msg.reaction ? 'mb-1.5' : ''
                                  } ${
                                    isMine
                                      ? 'bg-indigo-600 text-white love:bg-pink-500'
                                      : 'cursor-pointer bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100 love:bg-pink-50 love:text-rose-950'
                                  }`}
                                >
                                  <p className="whitespace-pre-wrap break-words">{msgText}</p>

                                  {!isRecalled &&
                                    !msg.quiz_id &&
                                    extractInternalLinks(msg.custom_text).map((parsedLink) => (
                                      <ChatInternalLinkPreview
                                        key={`${parsedLink.kind}:${parsedLink.id}`}
                                        link={parsedLink}
                                        isMine={isMine}
                                        onNavigate={(targetPath) => {
                                          setOpen(false);
                                          navigate(targetPath);
                                        }}
                                      />
                                    ))}

                                  {/* Mini Quiz Card */}
                                  {msg.quiz_id && (
                                    <div
                                      className={`mt-2 rounded-xl border p-2.5 ${
                                        isMine
                                          ? 'border-white/20 bg-white/15 text-white'
                                          : 'border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 love:border-pink-200'
                                      }`}
                                    >
                                      <div className="mb-1 flex flex-wrap items-center gap-1">
                                        {course && courseColor && (
                                          <span
                                            className={`rounded px-1.5 py-0.2 text-[9px] font-extrabold ${
                                              isMine
                                                ? 'bg-white/25 text-white'
                                                : courseColor.badge
                                            }`}
                                          >
                                            {course.code}
                                          </span>
                                        )}
                                        {quizMeta?.share_code && (
                                          <span className="text-[9px] font-bold opacity-80">
                                            #{quizMeta.share_code}
                                          </span>
                                        )}
                                      </div>
                                      <div className="line-clamp-2 text-[11px] font-extrabold">
                                        {quizMeta?.title || 'Bộ đề ôn tập'}
                                      </div>
                                      {quizMeta && (
                                        <div className="mt-1 flex items-center gap-2 text-[10px] opacity-85">
                                          <span>{quizMeta.question_count} câu</span>
                                          <span>•</span>
                                          <span className="inline-flex items-center gap-0.5">
                                            <Clock className="h-2.5 w-2.5" />
                                            {quizMeta.time_limit_minutes}p
                                          </span>
                                        </div>
                                      )}
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setOpen(false);
                                          navigate(`/quiz/${msg.quiz_id}`);
                                        }}
                                        className={`mt-2 inline-flex w-full items-center justify-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition ${
                                          isMine
                                            ? 'bg-white text-indigo-700 hover:bg-indigo-50 love:text-pink-600'
                                            : 'bg-indigo-600 text-white hover:bg-indigo-700 love:bg-pink-500 love:hover:bg-pink-600'
                                        }`}
                                      >
                                        Làm bài ngay <ArrowRight className="h-3 w-3" />
                                      </button>
                                    </div>
                                  )}

                                  {/* Reaction Badge */}
                                  {msg.reaction && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (!isMine) void handleReact(msg, msg.reaction!);
                                      }}
                                      className={`absolute -bottom-2 ${
                                        isMine ? 'left-2' : 'right-2'
                                      } rounded-full border border-slate-200 bg-white px-1.5 py-0.2 text-[11px] leading-tight shadow-xs dark:border-slate-700 dark:bg-slate-900`}
                                    >
                                      {msg.reaction}
                                    </button>
                                  )}
                                </div>
                              )}

                              {/* Hover Actions: Reply + React + Edit + Recall */}
                              {!isRecalled && (
                                <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMsg(null);
                                      setReplyingToMsg(msg);
                                      composerTextareaRef.current?.focus();
                                    }}
                                    title="Trả lời tin nhắn này"
                                    aria-label="Trả lời"
                                    className="inline-flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-400 love:hover:text-pink-600"
                                  >
                                    <Reply className="h-3.5 w-3.5" />
                                  </button>
                                  {!isMine && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveReactionMsgId((prev) =>
                                          prev === msg.id ? null : msg.id,
                                        );
                                        setReactionEmojiPickerMsgId(null);
                                      }}
                                      title="Thả cảm xúc"
                                      aria-label="Thả cảm xúc"
                                      className="inline-flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-amber-500 dark:hover:bg-slate-800"
                                    >
                                      <Smile className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  {canEditMsg && (
                                    <button
                                      type="button"
                                      onClick={() => handleStartEdit(msg)}
                                      title="Sửa tin nhắn"
                                      aria-label="Sửa tin nhắn"
                                      className="inline-flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-400 love:hover:text-pink-600"
                                    >
                                      <Pencil className="h-3 w-3" />
                                    </button>
                                  )}
                                  {isMine && (
                                    <button
                                      type="button"
                                      onClick={() => void handleRecallMessage(msg)}
                                      title="Thu hồi tin nhắn"
                                      aria-label="Thu hồi tin nhắn"
                                      className="inline-flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                                    >
                                      <RotateCcw className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>

                            {/* Quick Reaction Picker on Friend's Message */}
                            {!isMine && reactionMenuOpen && (
                              <div className="relative mt-1 inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-1 shadow-md dark:border-slate-700 dark:bg-slate-900">
                                {REACTIONS.map((emoji) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => void handleReact(msg, emoji)}
                                    className={`rounded-full px-1 text-sm transition hover:scale-125 ${
                                      msg.reaction === emoji
                                        ? 'bg-indigo-100 dark:bg-indigo-950'
                                        : ''
                                    }`}
                                  >
                                    {emoji}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReactionEmojiPickerMsgId((prev) =>
                                      prev === msg.id ? null : msg.id,
                                    )
                                  }
                                  title="Chọn emoji khác"
                                  aria-label="Chọn emoji khác"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>

                                {reactionFullPickerOpen && (
                                  <div className="absolute bottom-full left-0 z-30 mb-1.5 w-64 max-h-56 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                                    {CHAT_EMOJI_GROUPS.map((grp) => (
                                      <div key={grp.label} className="mb-1.5 last:mb-0">
                                        <p className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                                          {grp.label}
                                        </p>
                                        <div className="grid grid-cols-8 gap-0.5">
                                          {grp.emojis.map((em) => (
                                            <button
                                              key={em}
                                              type="button"
                                              onClick={() => void handleReact(msg, em)}
                                              className="flex h-7 w-7 items-center justify-center rounded-lg text-base hover:bg-slate-100 dark:hover:bg-slate-800"
                                            >
                                              {em}
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}

                            {showFooter && (
                              <div
                                className={`mt-1 flex items-center gap-1.5 px-1 text-[11px] sm:text-xs text-slate-400 ${
                                  isMine ? 'justify-end' : 'justify-start'
                                }`}
                              >
                                {msg.edited_at && !isRecalled && (
                                  <span className="text-[10px] italic text-slate-400/90">
                                    Đã chỉnh sửa •
                                  </span>
                                )}
                                <span>{formatShortTime(msg.created_at)}</span>
                                {isLastMine && (
                                  <span
                                    className={`inline-flex items-center gap-0.5 font-semibold ${
                                      msg.is_read
                                        ? 'text-indigo-500 dark:text-indigo-400 love:text-pink-500'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    {msg.is_read ? (
                                      <>
                                        <CheckCheck className="h-3 w-3" /> Đã xem
                                      </>
                                    ) : (
                                      <>
                                        <Check className="h-3 w-3" /> Đã gửi
                                      </>
                                    )}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    });
                    })()}
                    </>
                  )}
                  {typingByFriend[activeConversation.friend.id] && (
                    <div className="flex items-end gap-2 pt-1">
                      <UserAvatar
                        src={activeConversation.friend.avatar_url}
                        name={activeConversation.friend.full_name}
                        size="xs"
                      />
                      <div
                        className="inline-flex items-center gap-1 rounded-2xl rounded-bl-sm border border-slate-200/80 bg-white px-3 py-2 shadow-2xs dark:border-slate-700/80 dark:bg-slate-800/90 love:border-pink-200 love:bg-white sour:border-violet-200 guts:border-purple-800/70 guts:bg-slate-900/90"
                        aria-label="Đang soạn tin"
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce"
                          style={{ animationDelay: '0ms' }}
                        />
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce"
                          style={{ animationDelay: '150ms' }}
                        />
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-bounce"
                          style={{ animationDelay: '300ms' }}
                        />
                      </div>
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>

                {/* Bottom Composer + Smart QuizPicker */}
                <div className="relative border-t border-slate-100 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50 love:border-pink-100 love:bg-pink-50/40">
                  {/* Smart QuizPicker Drawer */}
                  {showQuizPicker && (
                    <div className="mb-2.5 space-y-2 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-lg dark:border-slate-700 dark:bg-slate-900 love:border-pink-200">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-800 dark:text-slate-100">
                          <BookOpen className="h-3.5 w-3.5 text-indigo-500 love:text-pink-500" />
                          Chọn bộ đề đính kèm
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowQuizPicker(false)}
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        <input
                          type="text"
                          value={quizSearch}
                          onChange={(e) => setQuizSearch(e.target.value)}
                          placeholder="Tìm tên đề hoặc #mã đề..."
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-800 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                        />
                        <SearchableCombobox
                          value={(() => {
                            if (!quizCourseFilter) return '';
                            const found = courses.find((c) => c.id === quizCourseFilter);
                            return found ? `${found.code} — ${found.name}` : '';
                          })()}
                          onChange={(label) => {
                            if (!label) {
                              setQuizCourseFilter('');
                              return;
                            }
                            const found = courses.find((c) => `${c.code} — ${c.name}` === label);
                            if (found) setQuizCourseFilter(found.id);
                          }}
                          options={courses.map((c) => ({
                            name: `${c.code} — ${c.name}`,
                            abbr: c.code,
                          }))}
                          placeholder="Tất cả học phần"
                          searchPlaceholder="Tìm học phần..."
                          hideAnonymous
                          allOptionLabel="Tất cả học phần"
                          triggerClassName="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-2.5 pr-7 text-left text-[11px] text-slate-700 outline-none transition focus:border-indigo-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 love:border-pink-200 love:bg-white love:text-rose-950"
                        />
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {(
                          [
                            { id: 'all', label: 'Tất cả' },
                            { id: 'mine', label: 'Đề tôi tạo' },
                            { id: 'saved', label: 'Đã lưu' },
                            { id: 'recent', label: 'Vừa làm' },
                          ] as const
                        ).map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => setQuizGroupFilter(g.id)}
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold transition ${
                              quizGroupFilter === g.id
                                ? 'bg-indigo-600 text-white love:bg-pink-500'
                                : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                            }`}
                          >
                            {g.label}
                          </button>
                        ))}
                      </div>

                      <div className="max-h-36 space-y-1 overflow-y-auto overscroll-contain pr-0.5">
                        {loadingQuizzes ? (
                          <div className="flex items-center justify-center gap-1.5 py-4 text-[11px] text-slate-400">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Đang tải bộ đề...
                          </div>
                        ) : filteredPickerQuizzes.length === 0 ? (
                          <p className="py-3 text-center text-[11px] text-slate-400">
                            Không có bộ đề nào khớp bộ lọc.
                          </p>
                        ) : (
                          filteredPickerQuizzes.map((q) => {
                            const c = q.course_id ? courseById.get(q.course_id) : null;
                            const active = attachedQuizId === q.id;
                            return (
                              <button
                                key={q.id}
                                type="button"
                                onClick={() => {
                                  setAttachedQuizId(q.id);
                                  setShowQuizPicker(false);
                                }}
                                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-[11px] transition ${
                                  active
                                    ? 'border-indigo-500 bg-indigo-50 dark:border-indigo-400 dark:bg-indigo-950/60 love:border-pink-400 love:bg-pink-50'
                                    : 'border-slate-100 bg-slate-50/70 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:bg-slate-800'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="truncate font-bold text-slate-800 dark:text-slate-100">
                                    {q.title}
                                  </div>
                                  <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                                    {c && <span>{c.code}</span>}
                                    {q.share_code && <span>#{q.share_code}</span>}
                                    <span>• {q.question_count} câu</span>
                                  </div>
                                </div>
                                <span className="shrink-0 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 love:text-pink-600">
                                  Chọn
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {/* Editing Message Bar */}
                  {editingMsg && (
                    <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-2.5 py-1.5 text-[11px] shadow-2xs dark:border-indigo-800/60 dark:bg-indigo-950/40 love:border-pink-200 love:bg-pink-50/80">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <Pencil className="h-3.5 w-3.5 shrink-0 text-indigo-500 love:text-pink-500" />
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-indigo-700 dark:text-indigo-300 love:text-pink-700">
                            Đang chỉnh sửa tin nhắn
                          </p>
                          <p className="truncate text-slate-500 dark:text-slate-400">
                            {editingMsg.custom_text}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMsg(null);
                          setMessageText('');
                        }}
                        className="rounded p-0.5 text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800"
                        aria-label="Hủy chỉnh sửa"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Reply Preview Bar */}
                  {replyingToMsg && (
                    <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] shadow-2xs dark:border-slate-700 dark:bg-slate-900 love:border-pink-200">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <Reply className="h-3.5 w-3.5 shrink-0 text-indigo-500 love:text-pink-500" />
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-slate-700 dark:text-slate-200">
                            Đang trả lời{' '}
                            {replyingToMsg.sender_id === user.id
                              ? 'chính mình'
                              : activeConversation.friend.full_name}
                          </p>
                          <p className="truncate text-slate-500 dark:text-slate-400">
                            {getFriendMessageText(replyingToMsg, presetMessages)}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReplyingToMsg(null)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                        aria-label="Hủy trả lời"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Composer Emoji Popover */}
                  {showComposerEmoji && (
                    <div className="mb-2 max-h-56 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2.5 shadow-lg dark:border-slate-700 dark:bg-slate-900 love:border-pink-200">
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                          Chọn Emoji
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowComposerEmoji(false)}
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {CHAT_EMOJI_GROUPS.map((grp) => (
                        <div key={grp.label} className="mb-2 last:mb-0">
                          <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                            {grp.label}
                          </p>
                          <div className="grid grid-cols-8 sm:grid-cols-12 gap-1">
                            {grp.emojis.map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => insertEmojiAtCursor(em)}
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-lg transition hover:scale-110 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                {em}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Composer Sticker Drawer */}
                  {showStickerPicker && (
                    <div className="mb-2 max-h-64 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2.5 shadow-lg dark:border-slate-700 dark:bg-slate-900 love:border-pink-200">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                          <Sticker className="h-3.5 w-3.5 text-indigo-500 love:text-pink-500" />
                          Sticker Ôn Thi HNUE
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowStickerPicker(false)}
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                        {CHAT_STICKERS.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            disabled={sending || activeConversation.sentLast24h}
                            onClick={() => void handleSendSticker(st.id)}
                            className="group flex flex-col items-center gap-1 rounded-xl border border-transparent p-1.5 transition hover:border-indigo-200 hover:bg-indigo-50/60 disabled:opacity-50 dark:hover:border-indigo-800 dark:hover:bg-indigo-950/40 love:hover:border-pink-200 love:hover:bg-pink-50/70"
                          >
                            <img
                              src={st.src}
                              alt={st.label}
                              className="h-16 w-16 sm:h-20 sm:w-20 object-contain transition-transform group-hover:scale-105"
                              loading="lazy"
                            />
                            <span className="line-clamp-1 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                              {st.label}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Attached Quiz Preview */}
                  {attachedQuiz && (
                    <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/80 px-2.5 py-1.5 text-[11px] dark:border-indigo-800/60 dark:bg-indigo-950/40 love:border-pink-200 love:bg-pink-50">
                      <div className="min-w-0 flex-1">
                        <span className="font-extrabold text-indigo-800 dark:text-indigo-200 love:text-pink-800">
                          📝 {attachedQuiz.title}
                        </span>
                        <span className="ml-1.5 text-[10px] text-indigo-600/80 dark:text-indigo-300/80">
                          ({attachedQuiz.question_count} câu • {attachedQuiz.time_limit_minutes}p)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAttachedQuizId(null)}
                        className="rounded p-0.5 text-indigo-500 hover:bg-indigo-100 dark:hover:bg-indigo-900 love:text-pink-600"
                        aria-label="Gỡ bộ đề"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {activeConversation.isPendingOutgoing && (
                    <div
                      className={`mb-2 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium ${
                        activeConversation.sentLast24h
                          ? 'border-amber-300/80 bg-amber-50 text-amber-800 dark:border-amber-700/50 dark:bg-amber-950/40 dark:text-amber-200'
                          : 'border-sky-200 bg-sky-50/80 text-sky-800 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-200'
                      }`}
                    >
                      {activeConversation.sentLast24h
                        ? 'Bạn đã gửi 1 tin nhắn chờ trong 24 giờ qua. Hãy đợi đối phương trả lời hoặc follow lại nhé.'
                        : 'Người này chưa follow lại bạn — chỉ gửi được tối đa 1 tin nhắn chờ / 24 giờ cho đến khi họ phản hồi.'}
                    </div>
                  )}

                  {activeConversation.isIncomingStranger && (
                    <div className="mb-2 rounded-xl border border-amber-200 bg-amber-50/80 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 dark:border-amber-700/50 dark:bg-amber-950/40 dark:text-amber-200">
                      Tin nhắn chờ từ người lạ • Trả lời lại để chuyển cuộc trò chuyện sang mục Bạn bè.
                    </div>
                  )}

                  {sendError && (
                    <p className="mb-1.5 rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-600 dark:bg-rose-950/50 dark:text-rose-300">
                      {sendError}
                    </p>
                  )}

                  {showQuickChips && composerPresetMessages.length > 0 && (
                    <div className="mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                      {composerPresetMessages.map((m) => {
                        const active = messageText.trim() === m.label;
                        return (
                          <button
                            key={m.code}
                            type="button"
                            onClick={() => {
                              setMessageText(m.label);
                              composerTextareaRef.current?.focus();
                            }}
                            className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                              active
                                ? 'border-indigo-500 bg-indigo-50 font-bold text-indigo-800 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200 love:border-pink-400 love:bg-pink-50 love:text-pink-800 sour:border-violet-500 sour:bg-violet-50 sour:text-violet-800'
                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 love:border-pink-200/80 love:bg-pink-50/50 love:text-rose-900'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <form onSubmit={handleSend} className="flex flex-wrap items-end gap-1.5 sm:flex-nowrap">
                    <div className="flex w-full items-center gap-1.5 sm:w-auto sm:shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowQuizPicker((v) => !v)}
                        title="Đính kèm bộ đề"
                        className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border px-2.5 text-[11px] font-bold transition sm:h-9 ${
                          attachedQuizId || showQuizPicker
                            ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-200 love:border-pink-400 love:bg-pink-50 love:text-pink-700 sour:border-violet-500 sour:bg-violet-50 sour:text-violet-700'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        <Paperclip className="h-3.5 w-3.5" />
                        <span>Đề</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowQuickChips((v) => !v)}
                        title={showQuickChips ? 'Ẩn gợi ý nhanh' : 'Hiện gợi ý nhanh'}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition sm:h-9 sm:w-9 ${
                          showQuickChips
                            ? 'border-indigo-400 bg-indigo-50 text-indigo-600 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-300 love:border-pink-400 love:bg-pink-50 love:text-pink-600 sour:border-violet-500 sour:bg-violet-50 sour:text-violet-700'
                            : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                        }`}
                        aria-label="Gợi ý nhanh"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowComposerEmoji((v) => !v);
                          setShowStickerPicker(false);
                        }}
                        title="Chèn Emoji"
                        aria-label="Chèn Emoji"
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition sm:h-9 sm:w-9 ${
                          showComposerEmoji
                            ? 'border-amber-400 bg-amber-50 text-amber-600 dark:border-amber-500 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                        }`}
                      >
                        <Smile className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowStickerPicker((v) => !v);
                          setShowComposerEmoji(false);
                        }}
                        title="Gửi Sticker ôn thi"
                        aria-label="Sticker"
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition sm:h-9 sm:w-9 ${
                          showStickerPicker
                            ? 'border-indigo-400 bg-indigo-50 text-indigo-600 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-300 love:border-pink-400 love:bg-pink-50 love:text-pink-600'
                            : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                        }`}
                      >
                        <Sticker className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="relative min-w-0 flex-1">
                      <textarea
                        ref={composerTextareaRef}
                        rows={1}
                        maxLength={400}
                        value={messageText}
                        onChange={(e) => {
                          const val = e.target.value;
                          setMessageText(val);
                          if (val.trim().length > 0) {
                            emitTyping(true);
                          } else {
                            emitTyping(false);
                          }
                        }}
                        onBlur={() => emitTyping(false)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void submitMessage();
                          }
                        }}
                        disabled={activeConversation.sentLast24h}
                        placeholder={
                          activeConversation.sentLast24h
                            ? 'Đã gửi tin chờ hôm nay — đợi phản hồi...'
                            : isNarrowScreen
                              ? 'Nhắn tin...'
                              : 'Nhắn tin ôn thi... (Enter gửi)'
                        }
                        className="block max-h-28 min-h-[38px] w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[13px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-[40px] sm:text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-500 dark:focus:bg-slate-950 love:border-pink-200 love:bg-white love:text-rose-950 love:focus:border-pink-400 love:focus:bg-white sour:border-violet-300 sour:focus:border-violet-500 sour:focus:bg-white guts:border-purple-800/80 guts:bg-slate-950 guts:focus:bg-slate-950"
                      />
                      {messageText.length > 280 && (
                        <span className="pointer-events-none absolute right-2 bottom-1 text-[9px] font-semibold text-slate-400">
                          {messageText.length}/400
                        </span>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={
                        sending ||
                        activeConversation.sentLast24h ||
                        (!messageText.trim() && !attachedQuizId)
                      }
                      aria-label="Gửi"
                      className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50 sm:h-9 sm:w-9 love:bg-pink-500 love:hover:bg-pink-600 sour:bg-violet-600 sour:hover:bg-violet-700"
                    >
                      {sending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                    </button>
                  </form>
                </div>
              </>
            ) : (
              <div className="flex h-full flex-col items-center justify-center p-6 text-center">
                <MessageCircle className="mb-2 h-8 w-8 text-slate-300 dark:text-slate-700" />
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  Chọn một người bạn ở cột bên trái để bắt đầu trò chuyện
                </p>
              </div>
            )}
          </section>
          </div>
        </div>
      )}
    </div>
  );
};
