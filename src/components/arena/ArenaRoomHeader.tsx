import React from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, Flame, LogOut, Power, Send, Trophy } from 'lucide-react';
import type { ArenaPlayer, ArenaRoomState } from '../../lib/cfDataApi';

export const ArenaRoomHeader: React.FC<{
  roomState: ArenaRoomState;
  mePlayer: ArenaPlayer | null;
  myRank: number;
  wsConnected: boolean;
  wsError: string;
  isHost: boolean;
  userId?: string | null;
  copiedType: 'code' | 'link' | null;
  battleFeed: Array<{ id: string; text: string; reflected?: boolean }>;
  powerNotice: string;
  onCopyLink: () => void;
  onOpenInviteFriends: () => void;
  onOpenConfirmEnd: () => void;
}> = ({
  roomState,
  mePlayer,
  myRank,
  wsConnected,
  wsError,
  isHost,
  userId,
  copiedType,
  battleFeed,
  powerNotice,
  onCopyLink,
  onOpenInviteFriends,
  onOpenConfirmEnd,
}) => (
  <>
    {/* Floating Live Battle Feed & Personal Power-Up Notices */}
    {(battleFeed.length > 0 || powerNotice) && (
      <div className="pointer-events-none fixed top-20 right-4 z-40 flex max-w-xs flex-col gap-2 sm:max-w-sm">
        {powerNotice && (
          <div className="hnue-toast-slide rounded-2xl border border-amber-300/90 bg-amber-50/95 px-3.5 py-2.5 text-xs font-extrabold text-amber-950 shadow-lg backdrop-blur-md dark:border-amber-700/80 dark:bg-amber-950/90 dark:text-amber-100">
            {powerNotice}
          </div>
        )}
        {battleFeed.map((item) => (
          <div
            key={item.id}
            className={`hnue-toast-slide rounded-2xl border px-3.5 py-2.5 text-xs font-extrabold shadow-lg backdrop-blur-md ${
              item.reflected
                ? 'border-emerald-400 bg-gradient-to-r from-emerald-500/95 to-teal-600/95 text-white'
                : 'border-white/25 bg-slate-900/90 text-white dark:border-white/15 dark:bg-slate-950/90'
            }`}
          >
            {item.text}
          </div>
        ))}
      </div>
    )}

    {/* Top Room Header Bar */}
    <div className="hnue-glass-surface flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white/90 px-4 py-3 shadow-2xs dark:border-white/10 dark:bg-slate-900/85">
      <div className="flex min-w-0 items-center gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-lg bg-indigo-600 px-2 py-0.5 font-mono text-xs font-black text-white">
              #{roomState.roomCode}
            </span>
            <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {roomState.mode === 'race' ? '🏃 Đua cả đề' : '⚡ Đấu từng câu'}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                wsConnected
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  wsConnected ? 'animate-pulse bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              {wsConnected ? 'Đã kết nối Live' : 'Đang kết nối lại...'}
            </span>
          </div>
          <h1 className="mt-0.5 break-words text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
            {roomState.quizTitle}
          </h1>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {mePlayer &&
          roomState.status !== 'lobby' &&
          (roomState.mode === 'race' && roomState.status === 'racing' ? (
            <div className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-extrabold text-indigo-900 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-200">
              <span>
                🏃 Đang đua • {mePlayer.answeredCount}/{roomState.questionCount}
              </span>
              {mePlayer.finishedAtMs && (
                <span className="rounded-md bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-black text-emerald-700 dark:text-emerald-300">
                  Đã nộp bài
                </span>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-extrabold text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
              <Trophy className="h-3.5 w-3.5 text-amber-500" />
              <span>{mePlayer.score.toLocaleString('vi-VN')}đ</span>
              {myRank > 0 && <span className="opacity-75">• Hạng #{myRank}</span>}
              {mePlayer.streak >= 2 && (
                <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400">
                  <Flame className="h-3.5 w-3.5 fill-current" />
                  {mePlayer.streak}
                </span>
              )}
            </div>
          ))}

        <button
          type="button"
          onClick={onCopyLink}
          className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          {copiedType === 'link' ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-500" /> Đã chép link mời
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" /> Chép link mời
            </>
          )}
        </button>

        {userId && roomState.status === 'lobby' && (
          <button
            type="button"
            onClick={onOpenInviteFriends}
            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
          >
            <Send className="h-3.5 w-3.5" /> Mời bạn qua Chat
          </button>
        )}

        <Link
          to="/arena"
          title="Chỉ rời phòng của bạn, phòng vẫn chạy cho những người khác"
          className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <LogOut className="h-3.5 w-3.5" /> Rời phòng
        </Link>

        {isHost && roomState.status !== 'finished' && (
          <button
            type="button"
            onClick={onOpenConfirmEnd}
            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800/80 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/50"
          >
            <Power className="h-3.5 w-3.5" /> Kết thúc ngay
          </button>
        )}
      </div>
    </div>

    {wsError && (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
        {wsError}
      </div>
    )}
  </>
);

export const ArenaConfirmEndModal: React.FC<{
  open: boolean;
  roomCode: string;
  onClose: () => void;
  onConfirmEnd: () => void;
}> = ({ open, roomCode, onClose, onConfirmEnd }) => {
  if (!open) return null;
  return (
    <div
      className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="hnue-liquid-modal w-full max-w-md rounded-3xl border border-rose-200/80 p-6 dark:border-rose-900/60"
      >
        <div className="mb-3 flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
            <Power className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              Kết thúc Đấu Trường ngay?
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Phòng #{roomCode}</p>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          Bạn có chắc chắn muốn kết thúc trận đấu ngay cho <strong>TẤT CẢ</strong> mọi người không?
          Nếu chỉ muốn thoát riêng bạn mà vẫn để lớp thi tiếp, hãy chọn <strong>Rời phòng</strong>.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={onConfirmEnd}
            className="hnue-spring-btn rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-rose-700"
          >
            Xác nhận kết thúc ngay
          </button>
        </div>
      </div>
    </div>
  );
};
