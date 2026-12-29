import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ArrowRight, Loader2, Lock, Swords } from 'lucide-react';
import type { ArenaRoomState } from '../../lib/cfDataApi';
import { formatMmSs } from './arenaHelpers';

export const ArenaRoomLoadingView: React.FC<{ roomCodeParam: string }> = ({ roomCodeParam }) => (
  <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-4">
    <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
    <p className="text-sm font-semibold text-slate-500 dark:text-slate-400">
      Đang vào phòng Đấu Trường #{roomCodeParam}...
    </p>
  </div>
);

export const ArenaRoomNotFoundView: React.FC<{ roomCodeParam: string }> = ({ roomCodeParam }) => (
  <div className="mx-auto max-w-lg px-4 py-16 text-center">
    <div className="hnue-glass-surface rounded-3xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <Swords className="mx-auto mb-3 h-10 w-10 text-slate-400" />
      <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
        Phòng #{roomCodeParam} không tồn tại hoặc đã hết hạn
      </h1>
      <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        Mỗi phòng Đấu Trường Live tự động dọn dẹp sau 2 giờ kể từ khi tạo hoặc kết thúc.
      </p>
      <Link
        to="/arena"
        className="hnue-spring-btn mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-indigo-700"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Về Sảnh Đấu Trường
      </Link>
    </div>
  </div>
);

export const ArenaGuestDisallowedView: React.FC<{ roomCodeParam: string }> = ({
  roomCodeParam,
}) => (
  <div className="mx-auto max-w-lg px-4 py-16 text-center">
    <div className="hnue-glass-surface rounded-3xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <Lock className="mx-auto mb-3 h-10 w-10 text-amber-500" />
      <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
        Phòng #{roomCodeParam} yêu cầu đăng nhập
      </h1>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        Chủ phòng đã tắt chế độ khách. Đăng nhập tài khoản HNUE Quiz để tham gia ngay!
      </p>
      <Link
        to={`/login?redirect=${encodeURIComponent(`/arena/${roomCodeParam}`)}`}
        className="hnue-spring-btn mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-indigo-700"
      >
        Đăng nhập tham gia <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  </div>
);

export const ArenaLateJoinBlockView: React.FC<{ roomCodeParam: string }> = ({ roomCodeParam }) => (
  <div className="mx-auto max-w-lg px-4 py-16 text-center">
    <div className="hnue-glass-surface rounded-3xl border border-rose-200/80 bg-white p-8 shadow-sm dark:border-rose-900/60 dark:bg-slate-900">
      <Lock className="mx-auto mb-3 h-10 w-10 text-rose-500" />
      <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
        Phòng #{roomCodeParam} đã đóng nhận thêm người
      </h1>
      <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
        Phòng đã bắt đầu và chủ phòng không cho phép vào muộn.
      </p>
      <Link
        to="/arena"
        className="hnue-spring-btn mt-5 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-indigo-700"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Về Sảnh Đấu Trường
      </Link>
    </div>
  </div>
);

export const ArenaLateJoinConfirmModal: React.FC<{
  roomState: ArenaRoomState;
  serverOffsetMs: number;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ roomState, serverOffsetMs, onCancel, onConfirm }) => {
  const raceRemLabel =
    roomState.mode === 'race' && roomState.raceEndsAtMs > 0
      ? formatMmSs(Math.max(0, roomState.raceEndsAtMs - (Date.now() + serverOffsetMs)))
      : '--:--';
  return (
    <div className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="hnue-liquid-modal w-full max-w-md rounded-3xl border p-6">
        <div className="mb-3 flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              Cảnh báo vào trận muộn
            </h2>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              Phòng #{roomState.roomCode} • {roomState.quizTitle}
            </p>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          {roomState.mode === 'kahoot' ? (
            <>
              Trận đấu đã bắt đầu (hiện đang ở câu{' '}
              <strong>
                {(roomState.currentIndex ?? 0) + 1}/{roomState.questionCount}
              </strong>
              ). Bạn sẽ bỏ lỡ các câu trước đó và không thể gỡ điểm những câu đã qua.
            </>
          ) : (
            <>
              Trận Đua cả đề đã bắt đầu! Bạn vẫn làm đủ{' '}
              <strong>{roomState.questionCount} câu</strong> nhưng chỉ còn{' '}
              <strong>{raceRemLabel}</strong> (giới hạn thời gian hơn các bạn vào từ đầu). Bạn có
              chắc chắn muốn vào đua?
            </>
          )}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Hủy / Về sảnh
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="hnue-spring-btn hnue-cta-gloss rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-indigo-700"
          >
            Vẫn tham gia ngay
          </button>
        </div>
      </div>
    </div>
  );
};

export const ArenaGuestNicknameGate: React.FC<{
  roomState: ArenaRoomState;
  guestNameInput: string;
  onChangeGuestName: (val: string) => void;
  onSubmit: (e: React.FormEvent) => void;
}> = ({ roomState, guestNameInput, onChangeGuestName, onSubmit }) => (
  <div className="mx-auto max-w-md px-4 py-16">
    <div className="hnue-glass-surface rounded-3xl border border-slate-200 bg-white p-6 shadow-md sm:p-8 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 text-center">
        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-3 py-1 font-mono text-xs font-extrabold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
          Phòng #{roomState.roomCode}
        </span>
        <h1 className="mt-2 text-lg font-extrabold text-slate-900 dark:text-white">
          {roomState.quizTitle}
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Chủ phòng: {roomState.hostName} • {roomState.players.length} người đang chờ
        </p>
      </div>
      <form onSubmit={onSubmit} className="space-y-3">
        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
          Nhập tên hiển thị của bạn để vào đấu:
        </label>
        <input
          type="text"
          maxLength={32}
          autoFocus
          value={guestNameInput}
          onChange={(e) => onChangeGuestName(e.target.value)}
          placeholder="VD: Minh Anh K73..."
          className="w-full rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        />
        <button
          type="submit"
          disabled={guestNameInput.trim().length < 2}
          className="hnue-spring-btn hnue-cta-gloss inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-extrabold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          Vào Đấu Trường ngay <ArrowRight className="h-4 w-4" />
        </button>
      </form>
    </div>
  </div>
);
