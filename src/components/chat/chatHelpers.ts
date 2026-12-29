import { fetchBookmarkIds } from '../../lib/bookmarks';
import {
  cfAttempts,
  cfContent,
  cfFollows,
  cfMessages,
  isCfPrimaryActive,
} from '../../lib/cfDataApi';
import { CHAT_STICKER_LABELS } from '../../lib/presetMessages';
import { fetchPublicProfilesWithFallback } from '../../lib/profile';
import {
  fetchFromR2Cdn,
  queryPublicWithFallback,
  supabase,
} from '../../lib/supabase';
import type {
  FriendMessage,
  FriendMessageReaction,
  Profile,
} from '../../types/database';

export interface FriendProfileSummary {
  id: string;
  full_name: string;
  avatar_url: string;
  study_note_code?: number | null;
  last_seen_at?: string | null;
  show_active_status?: boolean;
}

export interface QuizMiniMeta {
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

export interface ConversationSummary {
  friend: FriendProfileSummary;
  thread: FriendMessage[];
  lastMsg: FriendMessage | null;
  unread: number;
  streak: number;
  isMutual: boolean;
  isIncomingStranger: boolean;
  isPendingOutgoing: boolean;
  sentLast24h: boolean;
}

export const REACTIONS: FriendMessageReaction[] = ['❤️', '😂', '😮', '😢', '🔥', '👏'];

export const CHAT_EMOJI_GROUPS: Array<{ label: string; emojis: string[] }> = [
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

export const CHAT_STICKERS: Array<{ id: string; label: string; src: string }> = Object.entries(
  CHAT_STICKER_LABELS,
).map(([id, label]) => ({
  id,
  label,
  src: `${import.meta.env.BASE_URL}stickers/${id}.webp`,
}));

export const STUDY_NOTES: Array<{ code: number; short: string; full: string }> = [
  { code: 1, short: '📚 Cày đề', full: '📚 Đang cày đề' },
  { code: 2, short: '🔥 Giữ Streak', full: '🔥 Đang giữ Streak' },
  { code: 3, short: '🎯 Chuẩn bị thi', full: '🎯 Chuẩn bị thi' },
  { code: 4, short: '☕ Giải lao', full: '☕ Nghỉ giải lao' },
  { code: 5, short: '💪 Thách đấu', full: '💪 Sẵn sàng thách đấu' },
];

export const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
export const CONVERSATION_PAGE_SIZE = 60;

export function toVnDateKey(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const vn = new Date(ts + VN_OFFSET_MS);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vn.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computePairStreak(messages: FriendMessage[]): number {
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

export function formatShortTime(iso: string): string {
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

export function mergeMessagesList(
  existing: FriendMessage[],
  incoming: FriendMessage[],
): FriendMessage[] {
  const map = new Map<string, FriendMessage>();
  for (const msg of existing) map.set(msg.id, msg);
  for (const msg of incoming) map.set(msg.id, msg);
  return Array.from(map.values()).sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );
}

export function buildConversationsSummary(params: {
  userId?: string | null;
  friends: FriendProfileSummary[];
  messages: FriendMessage[];
  followingIdsSet: Set<string>;
  followerIdsSet: Set<string>;
}): ConversationSummary[] {
  const { userId, friends, messages, followingIdsSet, followerIdsSet } = params;
  if (!userId) return [];
  const byFriend = new Map<string, FriendMessage[]>();
  for (const m of messages) {
    const otherId = m.sender_id === userId ? m.recipient_id : m.sender_id;
    const arr = byFriend.get(otherId) ?? [];
    arr.push(m);
    byFriend.set(otherId, arr);
  }

  const nowMs = Date.now();
  return friends
    .map((f) => {
      const thread = byFriend.get(f.id) ?? [];
      const lastMsg = thread.length > 0 ? thread[thread.length - 1] : null;
      const unread = thread.filter((m) => m.recipient_id === userId && !m.is_read).length;
      const streak = computePairStreak(thread);
      const isMutual = followingIdsSet.has(f.id) && followerIdsSet.has(f.id);
      const iSent = thread.some((m) => m.sender_id === userId);
      const theySent = thread.some((m) => m.sender_id === f.id);
      const isIncomingStranger = !isMutual && theySent && !iSent;
      const isPendingOutgoing = !isMutual && !theySent;
      const sentLast24h =
        isPendingOutgoing &&
        thread.some(
          (m) =>
            m.sender_id === userId &&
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
}

export async function fetchQuizMetaMapByIds(
  ids: string[],
): Promise<Map<string, QuizMiniMeta>> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  const foundMap = new Map<string, QuizMiniMeta>();
  if (unique.length === 0) return foundMap;

  if (isCfPrimaryActive()) {
    const idSet = new Set(unique);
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
    return foundMap;
  }

  const { data, error } = await supabase
    .from('quizzes')
    .select('id, title, share_code, course_id, author_id, time_limit_minutes, questions(count)')
    .in('id', unique);
  if (error || !data) return foundMap;

  for (const row of data as Array<{
    id: string;
    title: string;
    share_code: string | null;
    course_id: string | null;
    author_id: string | null;
    time_limit_minutes: number;
    questions?: Array<{ count: number }>;
  }>) {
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
  return foundMap;
}

export async function fetchAllFriendMessagesList(
  userId: string,
): Promise<FriendMessage[] | null> {
  if (isCfPrimaryActive()) {
    const cfRows = await cfMessages.list({ limit: 120 });
    return cfRows.slice().reverse();
  }

  const { data, error } = await supabase
    .from('friend_messages')
    .select(
      'id, sender_id, recipient_id, msg_code, custom_text, quiz_id, reply_to_id, reaction, is_read, created_at, edited_at, recalled_at',
    )
    .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
    .order('created_at', { ascending: false })
    .limit(120);

  if (error || !data) return null;
  return (data as FriendMessage[]).slice().reverse();
}

export async function fetchConversationMessagesPage(
  userId: string,
  friendId: string,
  before?: string,
): Promise<{ hasMore: boolean; messages: FriendMessage[] } | null> {
  if (isCfPrimaryActive()) {
    const cfRows = await cfMessages.list({
      friendId,
      before,
      limit: CONVERSATION_PAGE_SIZE + 1,
    });
    const hasMore = cfRows.length > CONVERSATION_PAGE_SIZE;
    const sliced = hasMore ? cfRows.slice(0, CONVERSATION_PAGE_SIZE) : cfRows;
    return { hasMore, messages: sliced };
  }

  let query = supabase
    .from('friend_messages')
    .select(
      'id, sender_id, recipient_id, msg_code, custom_text, quiz_id, reply_to_id, reaction, is_read, created_at, edited_at, recalled_at',
    )
    .or(
      `and(sender_id.eq.${userId},recipient_id.eq.${friendId}),and(sender_id.eq.${friendId},recipient_id.eq.${userId})`,
    )
    .order('created_at', { ascending: false })
    .limit(CONVERSATION_PAGE_SIZE + 1);

  if (before) {
    query = query.lt('created_at', before);
  }

  const { data, error } = await query;
  if (error || !data) return null;
  const hasMore = data.length > CONVERSATION_PAGE_SIZE;
  const sliced = (
    hasMore ? data.slice(0, CONVERSATION_PAGE_SIZE) : data
  ) as FriendMessage[];
  return { hasMore, messages: sliced };
}

export async function loadFriendChatDirectory(
  userId: string,
  messages: FriendMessage[],
): Promise<{
  followingSet: Set<string>;
  followerSet: Set<string>;
  friends: FriendProfileSummary[];
}> {
  if (isCfPrimaryActive()) {
    const { followers, following } = await cfFollows.getFull(userId);
    const followingSet = new Set(following.map((f) => f.id));
    const followerSet = new Set(followers.map((f) => f.id));
    const friends: FriendProfileSummary[] = following.map((p) => ({
      id: p.id,
      full_name: p.full_name || 'Thành viên',
      avatar_url: p.avatar_url || '',
      study_note_code: null,
      last_seen_at: p.last_seen_at ?? null,
      show_active_status: p.show_active_status !== false,
    }));
    return { followingSet, followerSet, friends };
  }

  const [followingRes, followersRes] = await Promise.all([
    supabase.from('user_follows').select('following_id').eq('follower_id', userId),
    supabase.from('user_follows').select('follower_id').eq('following_id', userId),
  ]);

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

  const contactIds = new Set<string>(followingSet);
  for (const m of messages) {
    const otherId = m.sender_id === userId ? m.recipient_id : m.sender_id;
    if (otherId && otherId !== userId) contactIds.add(otherId);
  }

  if (contactIds.size === 0) {
    return { followingSet, followerSet, friends: [] };
  }

  const { data: profs } = await supabase
    .from('profiles')
    .select('id, full_name, avatar_url, study_note_code, last_seen_at, show_active_status')
    .in('id', Array.from(contactIds));

  const friends: FriendProfileSummary[] = ((profs as Profile[]) ?? []).map((p) => ({
    id: p.id,
    full_name: p.full_name || 'Thành viên',
    avatar_url: p.avatar_url || '',
    study_note_code: p.study_note_code ?? null,
    last_seen_at: p.last_seen_at ?? null,
    show_active_status: p.show_active_status !== false,
  }));

  return { followingSet, followerSet, friends };
}

export async function loadChatPickerQuizzes(userId: string): Promise<QuizMiniMeta[]> {
  const [bookmarkedIds, recentAttemptsRes, quizzesRes] = await Promise.all([
    fetchBookmarkIds(userId),
    isCfPrimaryActive()
      ? cfAttempts.list({ limit: 30 }).then((data) => ({ data }))
      : supabase
          .from('attempts')
          .select('quiz_id')
          .eq('user_id', userId)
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
          .or(`visibility.eq.public,author_id.eq.${userId}`)
          .eq('is_archived', false)
          .order('created_at', { ascending: false })
          .limit(80),
  ]);

  const bookmarkSet = new Set(bookmarkedIds);
  const recentSet = new Set(
    ((recentAttemptsRes.data as Array<{ quiz_id: string }>) ?? []).map((a) => a.quiz_id),
  );
  return (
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
}

export async function resolveIncomingToastDetails(
  row: FriendMessage,
  friendsList: FriendProfileSummary[],
  quizMetaMap: Record<string, QuizMiniMeta>,
): Promise<{
  senderName: string;
  senderAvatar: string;
  quizTitle: string | null;
}> {
  let sender = friendsList.find((f) => f.id === row.sender_id);
  if (!sender) {
    if (isCfPrimaryActive()) {
      const pMap = await fetchPublicProfilesWithFallback([row.sender_id]);
      const prof = pMap.get(row.sender_id);
      if (prof) {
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
      if (prof) {
        sender = {
          id: prof.id,
          full_name: prof.full_name || 'Bạn bè',
          avatar_url: prof.avatar_url || '',
        };
      }
    }
  }

  let quizTitle: string | null = row.quiz_id ? quizMetaMap[row.quiz_id]?.title ?? null : null;
  if (row.quiz_id && !quizTitle) {
    const { data: qData } = isCfPrimaryActive()
      ? await queryPublicWithFallback((db) =>
          db.from('quizzes').select('title').eq('id', row.quiz_id!).maybeSingle(),
        )
      : await supabase.from('quizzes').select('title').eq('id', row.quiz_id).maybeSingle();
    if (qData?.title) quizTitle = qData.title;
  }

  return {
    senderName: sender?.full_name || 'Một người bạn',
    senderAvatar: sender?.avatar_url || '',
    quizTitle,
  };
}
