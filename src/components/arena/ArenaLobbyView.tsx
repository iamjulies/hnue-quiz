import React from 'react';
import { Check, Copy, Crown, Loader2, Play, Settings, Users, X } from 'lucide-react';
import type { ArenaRoomState, CfFollowMember } from '../../lib/cfDataApi';
import { UserAvatar } from '../UserAvatar';
import { ArenaSettingsControls } from './ArenaSettingsControls';

export const ArenaLobbyView: React.FC<{
  roomState: ArenaRoomState;
  myPid: string;
  isHost: boolean;
  wsConnected: boolean;
  copiedType: 'code' | 'link' | null;
  lobbySettingsOpen: boolean;
  onToggleLobbySettings: () => void;
  onCopyCode: () => void;
  onUpdateSettings: (patch: Record<string, unknown>) => void;
  onStartMatch: () => void;
}> = ({
  roomState,
  myPid,
  isHost,
  wsConnected,
  copiedType,
  lobbySettingsOpen,
  onToggleLobbySettings,
  onCopyCode,
  onUpdateSettings,
  onStartMatch,
}) => (
  <div className="grid gap-5 lg:grid-cols-12">
    <div className="hnue-glass-surface min-w-0 max-w-full rounded-3xl border border-slate-200/90 bg-white/90 p-5 shadow-xs sm:p-6 lg:col-span-5 dark:border-white/10 dark:bg-slate-900/85">
      <div className="rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-700 p-5 text-center text-white shadow-md">
        <p className="text-xs font-semibold text-indigo-100">MÃ PHÒNG ĐẤU TRƯỜNG</p>
        <div className="mt-1.5 flex items-center justify-center gap-2">
          <span className="font-mono text-2xl font-black tracking-[0.16em] sm:text-4xl sm:tracking-[0.22em]">
            {roomState.roomCode}
          </span>
          <button
            type="button"
            onClick={onCopyCode}
            title="Sao chép mã phòng"
            className="rounded-xl bg-white/20 p-2 hover:bg-white/30"
          >
            {copiedType === 'code' ? (
              <Check className="h-4 w-4 text-emerald-300" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
          </button>
        </div>
        <p className="mt-2 text-xs font-medium text-indigo-100">
          {roomState.questionCount} câu •{' '}
          {roomState.mode === 'kahoot'
            ? `Đấu từng câu • ${roomState.timePerQuestionSec}s/câu`
            : `Đua cả đề • ${roomState.raceMinutes} phút`}
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-bold">
          <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-white">
            {roomState.visibility === 'public' ? '🌍 Công khai' : '🔒 Riêng tư'}
          </span>
          <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-white">
            {roomState.allowLateJoin !== false ? '🚪 Cho vào muộn' : '⛔ Chặn vào muộn'}
          </span>
          <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-white">
            {roomState.enablePowerUps !== false ? '🃏 Kỹ năng Bật' : '🚫 Không kỹ năng'}
          </span>
        </div>
        {isHost && (
          <button
            type="button"
            onClick={onToggleLobbySettings}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3 py-1 text-[11px] font-bold text-white backdrop-blur-xs transition hover:bg-white/25"
          >
            <Settings className="h-3.5 w-3.5" />
            {lobbySettingsOpen ? 'Thu gọn cài đặt' : '⚙️ Đổi cài đặt'}
          </button>
        )}
      </div>

      {isHost ? (
        <div className="mt-4 space-y-4">
          {lobbySettingsOpen && (
            <div className="hnue-pop-in">
              <ArenaSettingsControls
                showModeSwitch
                showVisibilitySwitch
                mode={roomState.mode}
                visibility={roomState.visibility ?? 'private'}
                timePerQuestionSec={roomState.timePerQuestionSec}
                raceMinutes={roomState.raceMinutes}
                questionLimit={Number(roomState.questionLimit ?? 0)}
                totalQuestions={Number(roomState.totalQuestionCount ?? roomState.questionCount)}
                guestAllowed={roomState.guestAllowed}
                allowLateJoin={roomState.allowLateJoin !== false}
                enablePowerUps={roomState.enablePowerUps !== false}
                onChange={onUpdateSettings}
              />
            </div>
          )}

          <button
            type="button"
            disabled={!wsConnected}
            onClick={onStartMatch}
            className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 px-6 py-4 text-base font-black text-white shadow-lg hover:from-emerald-400 hover:to-teal-500 disabled:opacity-50"
          >
            <Play className="h-5 w-5 fill-current" /> Bắt đầu trận đấu ngay!
          </button>
        </div>
      ) : (
        <div className="mt-5 rounded-2xl border border-indigo-200/80 bg-indigo-50/70 p-4 text-center dark:border-indigo-900/60 dark:bg-indigo-950/40">
          <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-indigo-600 dark:text-indigo-400" />
          <p className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
            Đang chờ chủ phòng ({roomState.hostName}) bấm Bắt đầu...
          </p>
        </div>
      )}
    </div>

    {/* Lobby Participants */}
    <div className="hnue-glass-surface min-w-0 max-w-full rounded-3xl border border-slate-200/90 bg-white/90 p-5 shadow-xs sm:p-6 lg:col-span-7 dark:border-white/10 dark:bg-slate-900/85">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
          <Users className="h-5 w-5 text-indigo-500" />
          Người chơi trong phòng ({roomState.players.length})
        </h2>
        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
          {roomState.players.filter((p) => p.connected).length} đang trực tuyến
        </span>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-3">
        {roomState.players.map((p) => (
          <div
            key={p.id}
            className="hnue-pop-in flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/70"
          >
            <UserAvatar src={p.avatarUrl} name={p.name} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <span className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                  {p.name}
                </span>
                {p.isHost && (
                  <span title="Chủ phòng" className="inline-flex shrink-0">
                    <Crown className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    p.connected ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
                <span>{p.id === myPid ? 'Bạn' : p.connected ? 'Sẵn sàng' : 'Tạm rời'}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  </div>
);

export const ArenaInviteFriendsModal: React.FC<{
  open: boolean;
  roomCode: string;
  loadingFriends: boolean;
  friendsList: CfFollowMember[];
  invitedUserIds: Set<string>;
  invitingUid: string | null;
  onClose: () => void;
  onSendInvite: (friendId: string) => void;
}> = ({
  open,
  roomCode,
  loadingFriends,
  friendsList,
  invitedUserIds,
  invitingUid,
  onClose,
  onSendInvite,
}) => {
  if (!open) return null;
  return (
    <div
      className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="hnue-liquid-modal w-full max-w-md rounded-3xl border p-5"
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
            Mời bạn bè vào phòng #{roomCode}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {loadingFriends ? (
          <div className="flex items-center justify-center py-8 text-xs text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Đang tải danh sách bạn bè...
          </div>
        ) : friendsList.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Bạn chưa theo dõi ai. Hãy bấm <strong>Chép link mời</strong> rồi gửi cho lớp nhé!
          </div>
        ) : (
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {friendsList.map((f) => {
              const invited = invitedUserIds.has(f.id);
              return (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <UserAvatar src={f.avatar_url} name={f.full_name} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                        {f.full_name}
                      </p>
                      {f.student_class && (
                        <p className="truncate text-[11px] text-slate-500">{f.student_class}</p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={invited || invitingUid === f.id}
                    onClick={() => onSendInvite(f.id)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                      invited
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50'
                    }`}
                  >
                    {invited ? 'Đã mời ✓' : invitingUid === f.id ? 'Đang gửi...' : 'Mời'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
