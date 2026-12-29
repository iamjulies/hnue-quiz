import React from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MessageCircle,
  Search,
  X,
} from 'lucide-react';
import { formatPresenceLabel, type ActiveQuizActivity } from '../../lib/presence';
import { getFriendMessageText, type PresetMessageItem } from '../../lib/presetMessages';
import type { PublicProfileSearchItem } from '../../lib/profile';
import { UserAvatar } from '../UserAvatar';
import {
  STUDY_NOTES,
  formatShortTime,
  type ConversationSummary,
  type FriendProfileSummary,
} from './chatHelpers';

export interface ChatFriendsDrawerProps {
  mobileView: 'list' | 'chat';
  onCloseModal: () => void;
  friendSearch: string;
  onChangeFriendSearch: (value: string) => void;
  notesStripRef: React.RefObject<HTMLDivElement | null>;
  notesCanScrollLeft: boolean;
  notesCanScrollRight: boolean;
  onUpdateNotesScrollState: () => void;
  myAvatarUrl?: string | null;
  myName: string;
  myStudyNote: { code: number; short: string; full: string } | null;
  myStudyNoteCode?: number | null;
  showNotePicker: boolean;
  onToggleNotePicker: () => void;
  onSaveStudyNote: (code: number | null) => void;
  friends: FriendProfileSummary[];
  chatListTab: 'friends' | 'strangers';
  onChangeChatListTab: (tab: 'friends' | 'strangers') => void;
  friendConversations: ConversationSummary[];
  strangerConversations: ConversationSummary[];
  strangerPendingCount: number;
  filteredConversations: ConversationSummary[];
  loadingFriends: boolean;
  selectedFriendId: string;
  userId: string;
  searchingRemoteUsers: boolean;
  filteredRemoteUsers: PublicProfileSearchItem[];
  isUserOnline: (
    userId?: string | null,
    targetShowStatus?: boolean | null,
    targetLastSeenAt?: string | null,
  ) => boolean;
  canSeePresence: boolean;
  getUserActiveQuiz: (
    userId?: string | null,
    targetShowStatus?: boolean | null,
  ) => ActiveQuizActivity | null;
  presetMessages: PresetMessageItem[];
  onSelectConversation: (friendId: string) => void;
  onOpenDirectWithRemoteUser: (member: PublicProfileSearchItem) => void;
}

export const ChatFriendsDrawer: React.FC<ChatFriendsDrawerProps> = ({
  mobileView,
  onCloseModal,
  friendSearch,
  onChangeFriendSearch,
  notesStripRef,
  notesCanScrollLeft,
  notesCanScrollRight,
  onUpdateNotesScrollState,
  myAvatarUrl,
  myName,
  myStudyNote,
  myStudyNoteCode,
  showNotePicker,
  onToggleNotePicker,
  onSaveStudyNote,
  friends,
  chatListTab,
  onChangeChatListTab,
  friendConversations,
  strangerConversations,
  strangerPendingCount,
  filteredConversations,
  loadingFriends,
  selectedFriendId,
  userId,
  searchingRemoteUsers,
  filteredRemoteUsers,
  isUserOnline,
  canSeePresence,
  getUserActiveQuiz,
  presetMessages,
  onSelectConversation,
  onOpenDirectWithRemoteUser,
}) => {
  return (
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
          onClick={onCloseModal}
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
            onChange={(e) => onChangeFriendSearch(e.target.value)}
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
          onScroll={onUpdateNotesScrollState}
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
            onClick={onToggleNotePicker}
            className="group relative flex shrink-0 flex-col items-center gap-1"
            title="Cập nhật trạng thái học tập của bạn"
          >
            <span className="absolute -top-3.5 left-1/2 z-10 -translate-x-1/2 rounded-full border border-slate-200 bg-white px-1.5 py-0.5 text-[9px] font-bold whitespace-nowrap text-slate-700 shadow-2xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 love:border-pink-200">
              {myStudyNote ? myStudyNote.short : '+ Ghi chú'}
            </span>
            <div className="rounded-full ring-2 ring-indigo-500/40 ring-offset-1 dark:ring-offset-slate-900 love:ring-pink-400/50">
              <UserAvatar src={myAvatarUrl} name={myName} size="sm" />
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
                onClick={() => onSelectConversation(f.id)}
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
              {myStudyNoteCode && (
                <button
                  type="button"
                  onClick={() => onSaveStudyNote(null)}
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
                  onClick={() => onSaveStudyNote(n.code)}
                  className={`rounded-full px-2 py-1 text-[10px] font-bold transition ${
                    myStudyNoteCode === n.code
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
          onClick={() => onChangeChatListTab('friends')}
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
          onClick={() => onChangeChatListTab('strangers')}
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
              onClick={onCloseModal}
              className="font-bold text-indigo-600 hover:underline dark:text-indigo-400 love:text-pink-600"
            >
              Bảng xếp hạng
            </Link>{' '}
            để nhắn tin ôn thi!
          </div>
        ) : filteredConversations.length === 0 &&
          !(friendSearch.trim().length >= 2 && (searchingRemoteUsers || filteredRemoteUsers.length > 0)) ? (
          <p className="py-6 text-center text-xs text-slate-400">
            Không tìm thấy cuộc trò chuyện phù hợp.
          </p>
        ) : (
          filteredConversations.map(({ friend, lastMsg, unread, streak, isPendingOutgoing }) => {
            const isActive = friend.id === selectedFriendId;
            const lastText = lastMsg
              ? `${lastMsg.sender_id === userId ? 'Bạn: ' : ''}${getFriendMessageText(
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
                onClick={() => onSelectConversation(friend.id)}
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
                    {lastMsg && lastMsg.sender_id === userId && (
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
                        onCloseModal();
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
                      <UserAvatar src={member.avatar_url} name={member.full_name} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                          {member.full_name}
                        </p>
                        {sub && <p className="truncate text-[10px] text-slate-400">{sub}</p>}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Link
                          to={`/user/${member.id}`}
                          onClick={onCloseModal}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          Hồ sơ
                        </Link>
                        <button
                          type="button"
                          onClick={() => onOpenDirectWithRemoteUser(member)}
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
  );
};
