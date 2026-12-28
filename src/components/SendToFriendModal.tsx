import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Send, Sparkles, Users, X } from 'lucide-react';
import { sendFriendPing, usePresetMessages } from '../lib/presetMessages';
import { formatPresenceLabel, usePresence } from '../lib/presence';
import { supabase } from '../lib/supabase';
import { cfFollows, isCfPrimaryActive } from '../lib/cfDataApi';
import { fetchPublicProfilesWithFallback } from '../lib/profile';
import type { Profile } from '../types/database';
import { UserAvatar } from './UserAvatar';

interface SendToFriendModalProps {
  open: boolean;
  onClose: () => void;
  currentUserId: string;
  quizId?: string | null;
  quizTitle?: string | null;
  preselectedFriendId?: string | null;
}

export const SendToFriendModal: React.FC<SendToFriendModalProps> = ({
  open,
  onClose,
  currentUserId,
  quizId = null,
  quizTitle = null,
  preselectedFriendId = null,
}) => {
  const presetMessages = usePresetMessages();
  const { canSeePresence, isUserOnline } = usePresence();
  const categoryFilter = quizId ? 'quiz' : 'quick';
  const filteredMessages = useMemo(() => {
    const list = presetMessages.filter((m) => m.category === categoryFilter);
    return list.length > 0 ? list : presetMessages;
  }, [presetMessages, categoryFilter]);

  const [friends, setFriends] = useState<
    Array<Pick<Profile, 'id' | 'full_name' | 'avatar_url' | 'last_seen_at' | 'show_active_status'>>
  >([]);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [selectedFriendId, setSelectedFriendId] = useState<string>(preselectedFriendId || '');
  const [customText, setCustomText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [customText, open]);

  useEffect(() => {
    if (!open) return;
    setError('');
    setSent(false);
    setCustomText('');
    if (preselectedFriendId) setSelectedFriendId(preselectedFriendId);

    let active = true;
    setLoadingFriends(true);
    const loadMutual = isCfPrimaryActive()
      ? cfFollows.getIds(currentUserId).then(async ({ followingIds, followerIds }) => {
          if (!active) return;
          const followingSet = new Set(followingIds);
          const mutualIds = followerIds.filter((id) => followingSet.has(id));
          if (mutualIds.length === 0) {
            setFriends([]);
            setLoadingFriends(false);
            return;
          }
          const profMap = await fetchPublicProfilesWithFallback(mutualIds);
          if (!active) return;
          const list = mutualIds
            .map((id) => profMap.get(id))
            .filter((p): p is NonNullable<typeof p> => Boolean(p))
            .map((p) => ({
              id: p.id,
              full_name: p.full_name || 'Thành viên',
              avatar_url: p.avatar_url || '',
              last_seen_at: null,
              show_active_status: true,
            }));
          setFriends(list);
          if (!preselectedFriendId && list.length > 0) {
            setSelectedFriendId((prev) => prev || list[0].id);
          }
          setLoadingFriends(false);
        })
      : Promise.all([
          supabase.from('user_follows').select('following_id').eq('follower_id', currentUserId),
          supabase.from('user_follows').select('follower_id').eq('following_id', currentUserId),
        ]).then(async ([followingRes, followersRes]) => {
          if (!active) return;
          const followingSet = new Set(
            ((followingRes.data as Array<{ following_id: string }>) ?? []).map(
              (r) => r.following_id,
            ),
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
            .select('id, full_name, avatar_url, last_seen_at, show_active_status')
            .in('id', mutualIds);
          if (!active) return;
          const list =
            (profs as Array<
              Pick<
                Profile,
                'id' | 'full_name' | 'avatar_url' | 'last_seen_at' | 'show_active_status'
              >
            >) ?? [];
          setFriends(list);
          if (!preselectedFriendId && list.length > 0) {
            setSelectedFriendId((prev) => prev || list[0].id);
          }
          setLoadingFriends(false);
        });

    loadMutual.catch(() => {
      if (active) setLoadingFriends(false);
    });

    return () => {
      active = false;
    };
  }, [open, currentUserId, preselectedFriendId]);

  if (!open) return null;

  const submitMessage = async () => {
    const trimmed = customText.trim();
    if (!selectedFriendId || sending || !trimmed) return;
    if (trimmed.length > 400) {
      setError('Tin nhắn tối đa 400 ký tự.');
      return;
    }
    setError('');
    setSending(true);
    try {
      const matchedPreset = filteredMessages.find((m) => m.label === trimmed);
      await sendFriendPing({
        targetUserId: selectedFriendId,
        msgCode: matchedPreset ? matchedPreset.code : null,
        customText: matchedPreset ? null : trimmed,
        quizId,
      });
      setSent(true);
      setCustomText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể gửi tin nhắn lúc này.');
    } finally {
      setSending(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitMessage();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <form
        onSubmit={handleSend}
        className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
            <Send className="h-4 w-4 text-indigo-500 love:text-pink-500" />
            Rủ bạn bè ôn thi
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {quizTitle && (
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-3 py-2 text-xs font-semibold text-indigo-800 dark:border-indigo-900/50 dark:bg-indigo-950/30 dark:text-indigo-200">
            Đề đính kèm: {quizTitle}
          </div>
        )}

        <div>
          <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
            <Users className="h-3.5 w-3.5" /> Chọn bạn bè (theo dõi chéo)
          </label>
          {loadingFriends ? (
            <div className="flex items-center gap-2 py-2 text-xs text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Đang tải danh sách bạn bè...
            </div>
          ) : friends.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500 dark:bg-slate-950 dark:text-slate-400">
              Bạn chưa có bạn bè theo dõi chéo nào. Hãy theo dõi lại nhau trên trang cá nhân để mở khóa tính năng này.
            </p>
          ) : (
            <div className="flex max-h-36 flex-col gap-1.5 overflow-y-auto pr-1">
              {friends.map((f) => {
                const active = selectedFriendId === f.id;
                const name = f.full_name?.trim() || 'Thành viên';
                const online = isUserOnline(f.id, f.show_active_status, f.last_seen_at);
                const presence = formatPresenceLabel(
                  online,
                  f.last_seen_at,
                  canSeePresence && f.show_active_status !== false,
                );
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSelectedFriendId(f.id)}
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-900 dark:border-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-200 love:border-pink-400 love:bg-pink-50'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                    }`}
                  >
                    <UserAvatar
                      src={f.avatar_url}
                      name={name}
                      size="xs"
                      isOnline={online}
                      offlineBadge={presence?.shortBadge ?? null}
                    />
                    <span className="truncate">{name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-1 text-xs font-bold text-slate-700 dark:text-slate-300">
              <Sparkles className="h-3.5 w-3.5 text-indigo-500 love:text-pink-500 sour:text-violet-600" />
              Gợi ý nhanh
            </label>
            <span className="text-[11px] font-medium text-slate-400">
              {customText.length}/400
            </span>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {filteredMessages.map((m) => {
              const active = customText.trim() === m.label;
              return (
                <button
                  key={m.code}
                  type="button"
                  onClick={() => {
                    setCustomText(m.label);
                    setSent(false);
                    textareaRef.current?.focus();
                  }}
                  className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'border-indigo-500 bg-indigo-50 font-bold text-indigo-800 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200 love:border-pink-400 love:bg-pink-50 love:text-pink-800 sour:border-violet-500 sour:bg-violet-50 sour:text-violet-800'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
          <textarea
            ref={textareaRef}
            rows={2}
            maxLength={400}
            value={customText}
            onChange={(e) => {
              setCustomText(e.target.value);
              if (sent) setSent(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void submitMessage();
              }
            }}
            placeholder="Nhập tin nhắn tự do (tối đa 400 ký tự, Enter để gửi, Shift+Enter xuống dòng)..."
            className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-500 dark:focus:bg-slate-950 love:focus:border-pink-400 love:focus:bg-white sour:focus:border-violet-500 sour:focus:bg-white"
          />
        </div>

        {error && (
          <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </p>
        )}

        {sent && (
          <p className="flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4" /> Đã gửi lời nhắc thành công!
          </p>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
          >
            Đóng
          </button>
          <button
            type="submit"
            disabled={sending || !selectedFriendId || friends.length === 0 || !customText.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50 love:bg-pink-500 love:hover:bg-pink-600 sour:bg-violet-600 sour:hover:bg-violet-700"
          >
            {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Gửi tin nhắn
          </button>
        </div>
      </form>
    </div>
  );
};
