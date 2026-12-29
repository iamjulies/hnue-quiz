import React from 'react';
import { Crosshair, Gift, Heart, Shield, Sparkles, X, Zap } from 'lucide-react';
import type {
  ArenaMode,
  ArenaPowerUpCard,
  ArenaPrivatePowerUpState,
  ArenaRoomState,
} from '../../lib/cfDataApi';
import { playPop, playTap } from '../../lib/sfx';
import { UserAvatar } from '../UserAvatar';
import { POWERUP_META } from './arenaHelpers';

export const ArenaPowerupBar: React.FC<{
  mode: ArenaMode;
  status: ArenaRoomState['status'];
  myPowerUps: ArenaPrivatePowerUpState;
  shieldRemMs: number;
  onOpenMysteryBox: () => void;
  onActivateCard: (card: ArenaPowerUpCard) => void;
}> = ({ mode, status, myPowerUps, shieldRemMs, onOpenMysteryBox, onActivateCard }) => (
  <div
    className={`hnue-glass-surface rounded-2xl border p-3 transition-all ${
      shieldRemMs > 0
        ? 'border-emerald-400 bg-emerald-50/60 ring-2 ring-emerald-400/50 dark:border-emerald-500/80 dark:bg-emerald-950/35'
        : 'border-slate-200/90 bg-white/95 dark:border-white/10 dark:bg-slate-900/90'
    }`}
  >
    <div className="flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {myPowerUps.mysteryBoxes > 0 && (
          <button
            type="button"
            onClick={onOpenMysteryBox}
            className="hnue-box-shake inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 px-3.5 py-2 text-xs font-black text-white shadow-md hover:brightness-105"
          >
            <Gift className="h-4 w-4" />
            Mở Túi Bí Ẩn! ({myPowerUps.mysteryBoxes})
          </button>
        )}

        {myPowerUps.powerUps.map((card) => {
          const metaUi = POWERUP_META[card.type];
          const isFiftyLocked =
            card.type === 'fifty_fifty' && mode === 'kahoot' && status !== 'question';
          return (
            <button
              key={card.id}
              type="button"
              disabled={isFiftyLocked}
              title={metaUi.desc}
              onClick={() => onActivateCard(card)}
              className={`hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-extrabold shadow-xs transition disabled:opacity-45 ${metaUi.cardCls}`}
            >
              <span className="text-sm">{metaUi.emoji}</span>
              <span>{metaUi.shortTitle}</span>
              <span className="rounded-md bg-black/10 px-1.5 py-0.5 text-[10px] font-black dark:bg-white/15">
                {card.kind === 'attack' ? 'Chọn địch' : 'Dùng'}
              </span>
            </button>
          );
        })}

        {myPowerUps.mysteryBoxes === 0 &&
          myPowerUps.powerUps.length === 0 &&
          !myPowerUps.doubleNextActive &&
          !myPowerUps.streakSaverActive &&
          shieldRemMs <= 0 && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              {mode === 'kahoot'
                ? 'Trả lời đúng 2 câu liên tiếp để mở Túi Bí Ẩn nhận Thẻ Kỹ Năng!'
                : 'Cứ mỗi 2 câu trả lời đúng sẽ nhận 1 Túi Bí Ẩn mở Thẻ Kỹ Năng!'}
            </span>
          )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {shieldRemMs > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/80 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-black text-emerald-800 dark:text-emerald-200">
            <Shield className="h-3.5 w-3.5" />
            Khiên phản đòn • {Math.ceil(shieldRemMs / 1000)}s
          </span>
        )}
        {myPowerUps.doubleNextActive && (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/80 bg-amber-400/20 px-2.5 py-1 text-[11px] font-black text-amber-900 dark:text-amber-200">
            <Zap className="h-3.5 w-3.5" /> Đang bật x2 Điểm
          </span>
        )}
        {myPowerUps.streakSaverActive && (
          <span className="inline-flex items-center gap-1 rounded-full border border-rose-400/80 bg-rose-400/20 px-2.5 py-1 text-[11px] font-black text-rose-900 dark:text-rose-200">
            <Heart className="h-3.5 w-3.5 fill-current" /> Đang bảo vệ chuỗi
          </span>
        )}
      </div>
    </div>
  </div>
);

export const ArenaMysteryBoxModal: React.FC<{
  open: boolean;
  mysteryPickedBox: number | null;
  mysteryRevealedCard: ArenaPowerUpCard | null;
  onClose: () => void;
  onPickBox: (boxIdx: number) => void;
  onConfirmRevealed: () => void;
}> = ({
  open,
  mysteryPickedBox,
  mysteryRevealedCard,
  onClose,
  onPickBox,
  onConfirmRevealed,
}) => {
  if (!open) return null;
  return (
    <div
      className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4"
      onClick={() => {
        if (mysteryRevealedCard || mysteryPickedBox === null) {
          onClose();
        }
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="hnue-liquid-modal w-full max-w-md rounded-3xl border border-amber-200/80 p-6 text-center dark:border-amber-800/60"
      >
        {mysteryRevealedCard ? (
          <div className="hnue-pop-in space-y-4">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-rose-500 text-3xl shadow-lg">
              {POWERUP_META[mysteryRevealedCard.type].emoji}
            </div>
            <div>
              <span className="inline-block rounded-full bg-amber-100 px-3 py-0.5 text-[11px] font-black text-amber-800 dark:bg-amber-950/70 dark:text-amber-200">
                {mysteryRevealedCard.kind === 'attack' ? '⚔️ Thẻ Tấn Công' : '✨ Thẻ Bổ Trợ'}
              </span>
              <h3 className="mt-2 text-xl font-black text-slate-900 dark:text-white">
                {mysteryRevealedCard.label}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {POWERUP_META[mysteryRevealedCard.type].desc}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                playPop();
                onConfirmRevealed();
              }}
              className="hnue-spring-btn hnue-cta-gloss w-full rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-extrabold text-white hover:bg-indigo-700"
            >
              Tuyệt! Cất vào khay thẻ
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <h3 className="text-lg font-black text-slate-900 dark:text-white">
                🎁 Chọn 1 Túi Bí Ẩn!
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Bấm chọn 1 trong 3 túi bên dưới để rút ngẫu nhiên Thẻ Kỹ Năng.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3 py-2">
              {[0, 1, 2].map((boxIdx) => {
                const isSpinning = mysteryPickedBox === boxIdx;
                return (
                  <button
                    key={boxIdx}
                    type="button"
                    disabled={mysteryPickedBox !== null}
                    onClick={() => {
                      playTap();
                      onPickBox(boxIdx);
                    }}
                    className={`hnue-spring-btn flex flex-col items-center justify-center gap-2 rounded-2xl border p-4 transition ${
                      isSpinning
                        ? 'scale-105 border-amber-500 bg-amber-100 ring-2 ring-amber-400 dark:bg-amber-950/60'
                        : 'border-amber-300/80 bg-gradient-to-b from-amber-50 to-orange-100/80 hover:-translate-y-1 hover:border-amber-500 dark:border-amber-700/70 dark:from-amber-950/50 dark:to-orange-950/40'
                    }`}
                  >
                    <span className={`text-3xl ${isSpinning ? 'animate-bounce' : ''}`}>🎁</span>
                    <span className="text-[11px] font-black text-amber-900 dark:text-amber-200">
                      Túi #{boxIdx + 1}
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-xs font-bold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
            >
              Đóng lại để mở sau
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export const ArenaTargetPickerModal: React.FC<{
  targetPickerCard: ArenaPowerUpCard | null;
  roomState: ArenaRoomState;
  myPid: string;
  myRank: number;
  onClose: () => void;
  onAttackTarget: (cardId: string, targetPid: string) => void;
}> = ({ targetPickerCard, roomState, myPid, myRank, onClose, onAttackTarget }) => {
  if (!targetPickerCard) return null;
  return (
    <div
      className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="hnue-liquid-modal w-full max-w-md rounded-3xl border border-violet-200/80 p-5 dark:border-violet-800/60"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crosshair className="h-5 w-5 text-rose-500" />
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                Chọn mục tiêu tung {POWERUP_META[targetPickerCard.type].emoji}{' '}
                {targetPickerCard.label}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {POWERUP_META[targetPickerCard.type].desc}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {roomState.players.filter((p) => p.id !== myPid).length === 0 ? (
            <p className="rounded-xl bg-slate-50 py-6 text-center text-xs font-semibold text-slate-500 dark:bg-slate-800/60">
              Hiện chưa có đối thủ nào khác trong phòng.
            </p>
          ) : (
            roomState.players
              .map((p, idx) => ({ p, rank: idx + 1 }))
              .filter(({ p }) => p.id !== myPid)
              .map(({ p, rank }) => {
                const isDoneRace = roomState.mode === 'race' && Boolean(p.finishedAtMs);
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={isDoneRace}
                    onClick={() => {
                      playPop();
                      onAttackTarget(targetPickerCard.id, p.id);
                    }}
                    className="hnue-spring-btn flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/85 bg-white/90 px-3.5 py-2.5 text-left transition hover:border-rose-400 hover:bg-rose-50/50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700/80 dark:bg-slate-900/80 dark:hover:border-rose-600 dark:hover:bg-rose-950/35"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`w-6 text-center text-xs font-black ${
                          rank === 1
                            ? 'text-amber-500'
                            : rank <= 3
                              ? 'text-indigo-500'
                              : 'text-slate-400'
                        }`}
                      >
                        #{rank}
                      </span>
                      <UserAvatar src={p.avatarUrl} name={p.name} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                          {p.name}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {p.score.toLocaleString('vi-VN')}đ
                          {rank < (myRank || 999) ? ' • Dẫn trước bạn' : ''}
                          {isDoneRace ? ' • Đã nộp bài' : ''}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-xl bg-rose-500 px-2.5 py-1 text-[11px] font-black text-white">
                      {isDoneRace ? 'Đã xong' : 'Tấn công!'}
                    </span>
                  </button>
                );
              })
          )}
        </div>
      </div>
    </div>
  );
};
