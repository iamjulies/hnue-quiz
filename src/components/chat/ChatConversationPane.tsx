import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCheck,
  Clock,
  Flame,
  Loader2,
  MessageCircle,
  Paperclip,
  Pencil,
  Plus,
  Reply,
  RotateCcw,
  Send,
  Smile,
  Sparkles,
  Sticker,
  X,
} from 'lucide-react';
import { getCourseColor } from '../../lib/courseColors';
import { formatPresenceLabel, type ActiveQuizActivity } from '../../lib/presence';
import {
  CHAT_STICKER_LABELS,
  getFriendMessageText,
  parseStickerId,
  type PresetMessageItem,
} from '../../lib/presetMessages';
import type { Course, FriendMessage, FriendMessageReaction } from '../../types/database';
import { SearchableCombobox } from '../SearchableCombobox';
import { UserAvatar } from '../UserAvatar';
import { ChatInternalLinkPreview, extractInternalLinks } from './ChatInternalLinkPreview';
import {
  CHAT_EMOJI_GROUPS,
  CHAT_STICKERS,
  REACTIONS,
  formatShortTime,
  type ConversationSummary,
  type QuizMiniMeta,
} from './chatHelpers';

export interface ChatConversationPaneProps {
  mobileView: 'list' | 'chat';
  onBackToList: () => void;
  onCloseModal: () => void;
  onNavigateTarget: (path: string) => void;
  userId: string;
  activeConversation: ConversationSummary | null;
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
  typingByFriend: Record<string, boolean>;
  loadingMessages: boolean;
  hasMoreByFriend: Record<string, boolean>;
  loadingMoreFriendId: string | null;
  onLoadMoreMessages: (friendId: string, before: string) => void;
  presetMessages: PresetMessageItem[];
  composerPresetMessages: PresetMessageItem[];
  quizMetaMap: Record<string, QuizMiniMeta>;
  courseById: Map<string, Course>;
  courses: Course[];
  activeReactionMsgId: string | null;
  onToggleReactionMenu: (msgId: string) => void;
  reactionEmojiPickerMsgId: string | null;
  onToggleReactionEmojiPicker: (msgId: string) => void;
  highlightedMsgId: string | null;
  messageRefsMap: React.MutableRefObject<Record<string, HTMLDivElement | null>>;
  chatEndRef: React.RefObject<HTMLDivElement | null>;
  composerTextareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onScrollToOriginalMessage: (msgId: string) => void;
  onReact: (msg: FriendMessage, emoji: FriendMessageReaction) => void;
  onStartReply: (msg: FriendMessage) => void;
  onStartEdit: (msg: FriendMessage) => void;
  onRecallMessage: (msg: FriendMessage) => void;
  showQuizPicker: boolean;
  onToggleQuizPicker: () => void;
  onCloseQuizPicker: () => void;
  quizSearch: string;
  onChangeQuizSearch: (val: string) => void;
  quizCourseFilter: string;
  onChangeQuizCourseFilter: (val: string) => void;
  quizGroupFilter: 'all' | 'mine' | 'saved' | 'recent';
  onChangeQuizGroupFilter: (val: 'all' | 'mine' | 'saved' | 'recent') => void;
  loadingQuizzes: boolean;
  filteredPickerQuizzes: QuizMiniMeta[];
  attachedQuizId: string | null;
  attachedQuiz: QuizMiniMeta | null;
  onSelectAttachedQuiz: (quizId: string | null) => void;
  editingMsg: FriendMessage | null;
  onCancelEdit: () => void;
  replyingToMsg: FriendMessage | null;
  onCancelReply: () => void;
  showComposerEmoji: boolean;
  onToggleComposerEmoji: () => void;
  onCloseComposerEmoji: () => void;
  onInsertEmoji: (emoji: string) => void;
  showStickerPicker: boolean;
  onToggleStickerPicker: () => void;
  onCloseStickerPicker: () => void;
  onSendSticker: (stickerId: string) => void;
  sendError: string;
  showQuickChips: boolean;
  onToggleQuickChips: () => void;
  messageText: string;
  onChangeMessageText: (val: string) => void;
  onTypingEmit: (isTyping: boolean) => void;
  onSubmitForm: (e: React.FormEvent) => void;
  onSubmitMessage: () => void;
  sending: boolean;
  isNarrowScreen: boolean;
}

export const ChatConversationPane: React.FC<ChatConversationPaneProps> = ({
  mobileView,
  onBackToList,
  onCloseModal,
  onNavigateTarget,
  userId,
  activeConversation,
  isUserOnline,
  canSeePresence,
  getUserActiveQuiz,
  typingByFriend,
  loadingMessages,
  hasMoreByFriend,
  loadingMoreFriendId,
  onLoadMoreMessages,
  presetMessages,
  composerPresetMessages,
  quizMetaMap,
  courseById,
  courses,
  activeReactionMsgId,
  onToggleReactionMenu,
  reactionEmojiPickerMsgId,
  onToggleReactionEmojiPicker,
  highlightedMsgId,
  messageRefsMap,
  chatEndRef,
  composerTextareaRef,
  onScrollToOriginalMessage,
  onReact,
  onStartReply,
  onStartEdit,
  onRecallMessage,
  showQuizPicker,
  onToggleQuizPicker,
  onCloseQuizPicker,
  quizSearch,
  onChangeQuizSearch,
  quizCourseFilter,
  onChangeQuizCourseFilter,
  quizGroupFilter,
  onChangeQuizGroupFilter,
  loadingQuizzes,
  filteredPickerQuizzes,
  attachedQuizId,
  attachedQuiz,
  onSelectAttachedQuiz,
  editingMsg,
  onCancelEdit,
  replyingToMsg,
  onCancelReply,
  showComposerEmoji,
  onToggleComposerEmoji,
  onCloseComposerEmoji,
  onInsertEmoji,
  showStickerPicker,
  onToggleStickerPicker,
  onCloseStickerPicker,
  onSendSticker,
  sendError,
  showQuickChips,
  onToggleQuickChips,
  messageText,
  onChangeMessageText,
  onTypingEmit,
  onSubmitForm,
  onSubmitMessage,
  sending,
  isNarrowScreen,
}) => {
  return (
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
                onClick={onBackToList}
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
                        onClick={onCloseModal}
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
                          onClick={onCloseModal}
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
              onClick={onCloseModal}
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
                          onLoadMoreMessages(activeConversation.friend.id, oldest.created_at);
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
                    if (!lastMineMsgId && m.sender_id === userId) {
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
                    const isMine = msg.sender_id === userId;
                    const isLastMine = isMine && msg.id === lastMineMsgId;
                    const isRecalled = Boolean(msg.recalled_at);
                    const stickerId =
                      !isRecalled && !msg.quiz_id ? parseStickerId(msg.custom_text) : null;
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
                              onClick={() => repliedMsg && onScrollToOriginalMessage(repliedMsg.id)}
                              disabled={!repliedMsg}
                              className={`mb-1 flex max-w-full items-center gap-1.5 rounded-xl border px-2.5 py-1 text-left text-[11px] transition ${
                                repliedMsg
                                  ? 'cursor-pointer hover:opacity-90'
                                  : 'cursor-default opacity-70'
                              } ${
                                isMine
                                  ? 'border-indigo-200/80 bg-indigo-50/70 text-indigo-900 dark:border-indigo-800/60 dark:bg-indigo-950/40 dark:text-indigo-200 love:border-pink-200 love:bg-pink-50/80 love:text-rose-900'
                                  : 'border-slate-200/90 bg-slate-50 text-slate-600 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-300 love:border-pink-200/80 love:bg-pink-50/60'
                              }`}
                            >
                              <Reply className="h-3 w-3 shrink-0 opacity-70" />
                              <span className="truncate font-semibold">
                                {repliedMsg
                                  ? repliedMsg.sender_id === userId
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
                                  if (!isMine) onToggleReactionMenu(msg.id);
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
                                      if (!isMine) onReact(msg, msg.reaction!);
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
                                  if (!isMine) onToggleReactionMenu(msg.id);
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
                                      onNavigate={(targetPath) => onNavigateTarget(targetPath)}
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
                                            isMine ? 'bg-white/25 text-white' : courseColor.badge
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
                                        onNavigateTarget(`/quiz/${msg.quiz_id}`);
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
                                      if (!isMine) onReact(msg, msg.reaction!);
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
                                  onClick={() => onStartReply(msg)}
                                  title="Trả lời tin nhắn này"
                                  aria-label="Trả lời"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-400 love:hover:text-pink-600"
                                >
                                  <Reply className="h-3.5 w-3.5" />
                                </button>
                                {!isMine && (
                                  <button
                                    type="button"
                                    onClick={() => onToggleReactionMenu(msg.id)}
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
                                    onClick={() => onStartEdit(msg)}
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
                                    onClick={() => onRecallMessage(msg)}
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
                                  onClick={() => onReact(msg, emoji)}
                                  className={`rounded-full px-1 text-sm transition hover:scale-125 ${
                                    msg.reaction === emoji ? 'bg-indigo-100 dark:bg-indigo-950' : ''
                                  }`}
                                >
                                  {emoji}
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() => onToggleReactionEmojiPicker(msg.id)}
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
                                            onClick={() => onReact(msg, em)}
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
                    onClick={onCloseQuizPicker}
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  <input
                    type="text"
                    value={quizSearch}
                    onChange={(e) => onChangeQuizSearch(e.target.value)}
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
                        onChangeQuizCourseFilter('');
                        return;
                      }
                      const found = courses.find((c) => `${c.code} — ${c.name}` === label);
                      if (found) onChangeQuizCourseFilter(found.id);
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
                      onClick={() => onChangeQuizGroupFilter(g.id)}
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
                            onSelectAttachedQuiz(q.id);
                            onCloseQuizPicker();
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
                  onClick={onCancelEdit}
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
                      {replyingToMsg.sender_id === userId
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
                  onClick={onCancelReply}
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
                    onClick={onCloseComposerEmoji}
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
                          onClick={() => onInsertEmoji(em)}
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
                    onClick={onCloseStickerPicker}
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
                      onClick={() => onSendSticker(st.id)}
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
                  onClick={() => onSelectAttachedQuiz(null)}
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
                        onChangeMessageText(m.label);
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

            <form onSubmit={onSubmitForm} className="flex flex-wrap items-end gap-1.5 sm:flex-nowrap">
              <div className="flex w-full items-center gap-1.5 sm:w-auto sm:shrink-0">
                <button
                  type="button"
                  onClick={onToggleQuizPicker}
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
                  onClick={onToggleQuickChips}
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
                  onClick={onToggleComposerEmoji}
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
                  onClick={onToggleStickerPicker}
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
                    onChangeMessageText(val);
                    if (val.trim().length > 0) {
                      onTypingEmit(true);
                    } else {
                      onTypingEmit(false);
                    }
                  }}
                  onBlur={() => onTypingEmit(false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      onSubmitMessage();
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
  );
};
