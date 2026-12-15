import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Inbox,
  Loader2,
  MessageCircle,
  Send,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { fetchBookmarkIds } from '../lib/bookmarks';
import { getPresetMessageLabel, sendFriendPing, usePresetMessages } from '../lib/presetMessages';
import { supabase } from '../lib/supabase';
import type { NotificationItem, Profile } from '../types/database';
import { UserAvatar } from './UserAvatar';

interface FloatingFriendChatProps {
  isExamFocus: boolean;
}

interface QuickQuizOption {
  id: string;
  title: string;
  share_code: string | null;
  author_id: string | null;
  isBookmarked?: boolean;
}

function formatRelativeTime(isoDate: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}p trước`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h trước`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} ngày trước`;
  return new Date(isoDate).toLocaleDateString('vi-VN');
}

export const FloatingFriendChat: React.FC<FloatingFriendChatProps> = ({ isExamFocus }) => {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const presetMessages = usePresetMessages();

  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'compose' | 'inbox'>('compose');
  const [friends, setFriends] = useState<Array<Pick<Profile, 'id' | 'full_name' | 'avatar_url'>>>([]);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [selectedFriendId, setSelectedFriendId] = useState('');

  const [sendMode, setSendMode] = useState<'quick' | 'quiz'>('quick');
  const [quizOptions, setQuizOptions] = useState<QuickQuizOption[]>([]);
  const [loadingQuizzes, setLoadingQuizzes] = useState(false);
  const [quizSearch, setQuizSearch] = useState('');
  const [selectedQuizId, setSelectedQuizId] = useState('');

  const [selectedMsgCode, setSelectedMsgCode] = useState<number>(6);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [sendSuccess, setSendSuccess] = useState('');

  const [pings, setPings] = useState<NotificationItem[]>([]);
  const [loadingPings, setLoadingPings] = useState(false);
  const [quickReplyingKey, setQuickReplyingKey] = useState<string | null>(null);
  const [quickRepliedIds, setQuickRepliedIds] = useState<Set<string>>(new Set());

  const containerRef = useRef<HTMLDivElement | null>(null);

  const shouldHide = !user || isExamFocus || pathname.startsWith('/quiz');

  const filteredPresetMessages = useMemo(() => {
    const list = presetMessages.filter((m) => m.category === sendMode);
    return list.length > 0 ? list : presetMessages;
  }, [presetMessages, sendMode]);

  useEffect(() => {
    if (
      filteredPresetMessages.length > 0 &&
      !filteredPresetMessages.some((m) => m.code === selectedMsgCode)
    ) {
      setSelectedMsgCode(filteredPresetMessages[0].code);
    }
  }, [filteredPresetMessages, selectedMsgCode]);

  const unreadCount = useMemo(
    () => pings.filter((p) => !p.is_read).length,
    [pings],
  );

  const fetchPings = useCallback(async () => {
    if (!user?.id) return;
    setLoadingPings(true);
    try {
      const { data, error } = await supabase
        .from('notifications')
        .select(
          'id, user_id, actor_id, type, quiz_id, metadata, is_read, created_at, actor:profiles!notifications_actor_id_fkey(id, full_name, avatar_url)',
        )
        .eq('user_id', user.id)
        .in('type', ['friend_ping', 'quiz_ping'])
        .order('created_at', { ascending: false })
        .limit(30);

      if (!error && data) {
        setPings(data as unknown as NotificationItem[]);
      }
    } finally {
      setLoadingPings(false);
    }
  }, [user?.id]);

  const markPingsAsRead = useCallback(async () => {
    if (!user?.id) return;
    const hasUnread = pings.some((p) => !p.is_read);
    if (!hasUnread) return;
    setPings((prev) => prev.map((p) => ({ ...p, is_read: true })));
    await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', user.id)
      .in('type', ['friend_ping', 'quiz_ping'])
      .eq('is_read', false);
  }, [pings, user?.id]);

  useEffect(() => {
    if (!user?.id || shouldHide) return;
    void fetchPings();
  }, [fetchPings, shouldHide, user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    const channel = supabase
      .channel(`floating-friend-chat:${user.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${user.id}`,
        },
        async (payload) => {
          const inserted = payload.new as NotificationItem | undefined;
          if (!inserted?.id || !active) return;
          if (inserted.type !== 'friend_ping' && (inserted.type as string) !== 'quiz_ping') {
            return;
          }

          let enriched: NotificationItem = {
            ...inserted,
            metadata: inserted.metadata ?? {},
          };

          if (inserted.actor_id) {
            const { data: actorProfile } = await supabase
              .from('profiles')
              .select('id, full_name, avatar_url')
              .eq('id', inserted.actor_id)
              .maybeSingle();
            if (!active) return;
            if (actorProfile) {
              enriched = { ...enriched, actor: actorProfile };
            }
          }

          setPings((prev) => {
            if (prev.some((x) => x.id === enriched.id)) return prev;
            return [enriched, ...prev].slice(0, 30);
          });
        },
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  // Mark inbox items as read when opening inbox tab
  useEffect(() => {
    if (open && activeTab === 'inbox') {
      void markPingsAsRead();
    }
  }, [activeTab, markPingsAsRead, open]);

  // Close on click outside
  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  // Load mutual friends & quick quizzes when popup opens
  useEffect(() => {
    if (!open || !user?.id) return;
    let active = true;

    setLoadingFriends(true);
    Promise.all([
      supabase.from('user_follows').select('following_id').eq('follower_id', user.id),
      supabase.from('user_follows').select('follower_id').eq('following_id', user.id),
    ])
      .then(async ([followingRes, followersRes]) => {
        if (!active) return;
        const followingSet = new Set(
          ((followingRes.data as Array<{ following_id: string }>) ?? []).map((r) => r.following_id),
        );
        const mutualIds = ((followersRes.data as Array<{ follower_id: string }>) ?? [])
          .map((r) => r.follower_id)
          .filter((id) => followingSet.has(id));

        if (mutualIds.length === 0) {
          setFriends([]);
          setLoadingFriends(false);
          return;
        }

        const { data: profs } = await supabase
          .from('profiles')
          .select('id, full_name, avatar_url')
          .in('id', mutualIds);
        if (!active) return;
        const list = (profs as Array<Pick<Profile, 'id' | 'full_name' | 'avatar_url'>>) ?? [];
        setFriends(list);
        if (list.length > 0) {
          setSelectedFriendId((prev) => (prev && list.some((f) => f.id === prev) ? prev : list[0].id));
        }
        setLoadingFriends(false);
      })
      .catch(() => {
        if (active) setLoadingFriends(false);
      });

    setLoadingQuizzes(true);
    Promise.all([
      fetchBookmarkIds(user.id),
      supabase
        .from('quizzes')
        .select('id, title, share_code, author_id, visibility')
        .or(`visibility.eq.public,author_id.eq.${user.id}`)
        .eq('is_archived', false)
        .order('created_at', { ascending: false })
        .limit(50),
    ])
      .then(([bookmarkedIds, quizzesRes]) => {
        if (!active) return;
        const bookmarkSet = new Set(bookmarkedIds);
        const rows = ((quizzesRes.data as QuickQuizOption[]) ?? []).map((q) => ({
          ...q,
          isBookmarked: bookmarkSet.has(q.id),
        }));
        rows.sort((a, b) => {
          const aPriority = (a.isBookmarked ? 2 : 0) + (a.author_id === user.id ? 1 : 0);
          const bPriority = (b.isBookmarked ? 2 : 0) + (b.author_id === user.id ? 1 : 0);
          return bPriority - aPriority;
        });
        setQuizOptions(rows);
        if (rows.length > 0) {
          setSelectedQuizId((prev) => (prev && rows.some((q) => q.id === prev) ? prev : rows[0].id));
        }
        setLoadingQuizzes(false);
      })
      .catch(() => {
        if (active) setLoadingQuizzes(false);
      });

    return () => {
      active = false;
    };
  }, [open, user?.id]);

  const filteredQuizOptions = useMemo(() => {
    const q = quizSearch.trim().toLowerCase();
    if (!q) return quizOptions;
    return quizOptions.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.share_code && item.share_code.toLowerCase().includes(q)),
    );
  }, [quizOptions, quizSearch]);

  if (shouldHide) return null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFriendId || sending) return;
    if (sendMode === 'quiz' && !selectedQuizId) {
      setSendError('Vui lòng chọn một bộ đề để đính kèm.');
      return;
    }
    setSendError('');
    setSendSuccess('');
    setSending(true);
    try {
      await sendFriendPing({
        targetUserId: selectedFriendId,
        msgCode: selectedMsgCode,
        quizId: sendMode === 'quiz' ? selectedQuizId : null,
      });
      setSendSuccess('Đã gửi lời nhắn cho bạn bè!');
      window.setTimeout(() => setSendSuccess(''), 3000);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Không thể gửi lời nhắn lúc này.');
    } finally {
      setSending(false);
    }
  };

  const handleQuickReply = async (pingItem: NotificationItem, msgCode: 7 | 8) => {
    if (!pingItem.actor_id || quickReplyingKey) return;
    const key = `${pingItem.id}:${msgCode}`;
    setQuickReplyingKey(key);
    try {
      await sendFriendPing({
        targetUserId: pingItem.actor_id,
        msgCode,
        quizId: null,
      });
      setQuickRepliedIds((prev) => new Set(prev).add(pingItem.id));
    } catch {
      // ignore silent error on quick reply
    } finally {
      setQuickReplyingKey(null);
    }
  };

  return (
    <div ref={containerRef} className="print:hidden">
      {/* Floating Chat Bubble */}
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open && unreadCount > 0) {
            setActiveTab('inbox');
          }
        }}
        aria-label="Nhắn tin nhanh bạn bè"
        title="Nhắn tin nhanh bạn bè"
        className="fixed bottom-20 left-4 z-40 inline-flex h-12 w-12 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg shadow-indigo-500/30 transition hover:scale-105 hover:bg-indigo-700 xl:bottom-6 xl:left-6 dark:bg-indigo-500 dark:hover:bg-indigo-400 love:bg-pink-500 love:shadow-pink-500/30 love:hover:bg-pink-600"
      >
        {open ? <X className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 inline-flex min-w-5 items-center justify-center rounded-full border-2 border-white bg-rose-500 px-1 text-[10px] font-black leading-tight text-white shadow-xs dark:border-slate-950 love:border-[#fff5f8]">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* Mini Messenger Popup */}
      {open && (
        <div className="fixed bottom-36 left-4 z-50 flex max-h-[min(74vh,520px)] w-[min(calc(100vw-2rem),380px)] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl xl:bottom-20 xl:left-6 dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]">
          {/* Popup Header */}
          <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-indigo-600 to-blue-600 px-4 py-3 text-white dark:border-slate-800 love:from-pink-500 love:to-rose-500">
            <div className="flex items-center gap-2">
              <MessageCircle className="h-4 w-4" />
              <span className="text-sm font-extrabold">Nhắn nhanh bạn bè</span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1 text-white/80 transition hover:bg-white/15 hover:text-white"
              aria-label="Đóng"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Tabs */}
          <div className="grid grid-cols-2 gap-1 border-b border-slate-100 bg-slate-50/80 p-1.5 dark:border-slate-800 dark:bg-slate-950/60 love:border-pink-100 love:bg-pink-50/40">
            <button
              type="button"
              onClick={() => setActiveTab('compose')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                activeTab === 'compose'
                  ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400 love:text-pink-600'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Send className="h-3.5 w-3.5" /> Nhắn nhanh
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('inbox')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                activeTab === 'inbox'
                  ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-900 dark:text-indigo-400 love:text-pink-600'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Inbox className="h-3.5 w-3.5" />
              <span>Hộp thư ({pings.length})</span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-rose-500 px-1.5 py-0.2 text-[10px] font-black text-white">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-4">
            {activeTab === 'compose' ? (
              <form onSubmit={handleSend} className="space-y-3.5">
                {/* Friend selector */}
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                    <Users className="h-3.5 w-3.5" /> Chọn bạn bè (theo dõi chéo)
                  </label>
                  {loadingFriends ? (
                    <div className="flex items-center gap-2 py-2 text-xs text-slate-400">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Đang tải bạn bè...
                    </div>
                  ) : friends.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      Bạn chưa có bạn bè theo dõi chéo nào. Hãy theo dõi lại nhau trên{' '}
                      <Link
                        to="/leaderboard"
                        onClick={() => setOpen(false)}
                        className="font-bold text-indigo-600 hover:underline dark:text-indigo-400 love:text-pink-600"
                      >
                        Bảng xếp hạng
                      </Link>{' '}
                      để nhắn nhanh nhé!
                    </div>
                  ) : (
                    <div className="flex gap-1.5 overflow-x-auto pb-1">
                      {friends.map((f) => {
                        const active = selectedFriendId === f.id;
                        const name = f.full_name?.trim() || 'Thành viên';
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setSelectedFriendId(f.id)}
                            className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                              active
                                ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-200 love:border-pink-400 love:bg-pink-50 love:text-pink-700'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                            }`}
                          >
                            <UserAvatar src={f.avatar_url} name={name} size="xs" />
                            <span className="max-w-[110px] truncate">{name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Mode selector */}
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Chế độ gửi
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSendMode('quick')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-bold transition ${
                        sendMode === 'quick'
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-200 love:border-pink-400 love:bg-pink-50 love:text-pink-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                      Lời chúc / Streak
                    </button>
                    <button
                      type="button"
                      onClick={() => setSendMode('quiz')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-bold transition ${
                        sendMode === 'quiz'
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-200 love:border-pink-400 love:bg-pink-50 love:text-pink-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      <BookOpen className="h-3.5 w-3.5 shrink-0" />
                      Kèm bộ đề
                    </button>
                  </div>
                </div>

                {/* Quiz picker if mode === 'quiz' */}
                {sendMode === 'quiz' && (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      value={quizSearch}
                      onChange={(e) => setQuizSearch(e.target.value)}
                      placeholder="Tìm nhanh tên đề hoặc #mã đề..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
                    />
                    {loadingQuizzes ? (
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                        <Loader2 className="h-3 w-3 animate-spin" /> Đang tải bộ đề...
                      </div>
                    ) : (
                      <select
                        value={selectedQuizId}
                        onChange={(e) => setSelectedQuizId(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
                      >
                        {filteredQuizOptions.length === 0 ? (
                          <option value="">Không tìm thấy bộ đề phù hợp</option>
                        ) : (
                          filteredQuizOptions.map((q) => (
                            <option key={q.id} value={q.id}>
                              {q.isBookmarked ? '★ ' : ''}
                              {q.title}
                              {q.share_code ? ` (#${q.share_code})` : ''}
                            </option>
                          ))
                        )}
                      </select>
                    )}
                  </div>
                )}

                {/* Preset message picker */}
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Chọn mẫu câu nhắn
                  </label>
                  <div className="space-y-1.5">
                    {filteredPresetMessages.map((msg) => {
                      const active = selectedMsgCode === msg.code;
                      return (
                        <button
                          key={msg.code}
                          type="button"
                          onClick={() => setSelectedMsgCode(msg.code)}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                            active
                              ? 'border-indigo-500 bg-indigo-50/90 font-bold text-indigo-800 dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-200 love:border-pink-400 love:bg-pink-50 love:text-pink-800'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                          }`}
                        >
                          <span>{msg.label}</span>
                          {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {sendError && (
                  <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-600 dark:bg-rose-950/50 dark:text-rose-300">
                    {sendError}
                  </p>
                )}

                {sendSuccess && (
                  <p className="flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    {sendSuccess}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={sending || friends.length === 0 || !selectedFriendId}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 love:bg-pink-500 love:hover:bg-pink-600"
                >
                  {sending ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Đang gửi...
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" /> Gửi lời nhắn
                    </>
                  )}
                </button>
              </form>
            ) : (
              <div className="space-y-2.5">
                {loadingPings ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-400">
                    <Loader2 className="h-4 w-4 animate-spin" /> Đang tải hộp thư...
                  </div>
                ) : pings.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                    Chưa có lời nhắn nào từ bạn bè. Hãy thử gửi lời nhắc ôn thi cho một người bạn nhé!
                  </div>
                ) : (
                  pings.map((item) => {
                    const actorName = item.actor?.full_name?.trim() || 'Một người bạn';
                    const msgText = getPresetMessageLabel(item.metadata?.msg_code, presetMessages);
                    const quizTitle = item.metadata?.quiz_title;
                    const replied = quickRepliedIds.has(item.id);

                    return (
                      <div
                        key={item.id}
                        className="space-y-2 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 love:border-pink-100 love:bg-pink-50/30"
                      >
                        <div className="flex items-start gap-2.5">
                          <UserAvatar
                            src={item.actor?.avatar_url}
                            name={actorName}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                                {actorName}
                              </span>
                              <span className="shrink-0 text-[10px] text-slate-400">
                                {formatRelativeTime(item.created_at)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                              “{msgText}”
                            </p>
                            {quizTitle && (
                              <p className="mt-1 truncate text-[11px] font-bold text-indigo-600 dark:text-indigo-400 love:text-pink-600">
                                📝 {quizTitle}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
                          <div className="flex flex-wrap items-center gap-1">
                            {replied ? (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                                <Check className="h-3 w-3" /> Đã trả lời
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={!item.actor_id || quickReplyingKey !== null}
                                  onClick={() => void handleQuickReply(item, 7)}
                                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-600 transition hover:border-indigo-400 hover:text-indigo-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                  title={getPresetMessageLabel(7, presetMessages)}
                                >
                                  🔥 Nhắc Streak
                                </button>
                                <button
                                  type="button"
                                  disabled={!item.actor_id || quickReplyingKey !== null}
                                  onClick={() => void handleQuickReply(item, 8)}
                                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-slate-600 transition hover:border-indigo-400 hover:text-indigo-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                  title={getPresetMessageLabel(8, presetMessages)}
                                >
                                  🍀 Chúc thi tốt
                                </button>
                              </>
                            )}
                          </div>

                          {item.quiz_id && (
                            <button
                              type="button"
                              onClick={() => {
                                setOpen(false);
                                navigate(`/quiz/${item.quiz_id}`);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-indigo-700 love:bg-pink-500 love:hover:bg-pink-600"
                            >
                              Làm ngay <ArrowRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
