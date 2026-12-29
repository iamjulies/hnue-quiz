import React from 'react';
import {
  CheckCircle2,
  Droplets,
  Eraser,
  Hammer,
  Loader2,
  Snowflake,
  Timer,
  Trophy,
  Zap,
} from 'lucide-react';
import type { ArenaAttackEffect, ArenaPlayer, ArenaRoomState } from '../../lib/cfDataApi';
import { MathChemRenderer } from '../MathChemRenderer';
import { QuizReferenceNoteBanner } from '../quiz/QuizReferenceNoteBanner';
import { UserAvatar } from '../UserAvatar';
import { ArenaQuestionInteractive } from './ArenaQuestionInteractive';
import { formatCountdown, type ArenaQuestionInputState } from './arenaHelpers';

export const ArenaKahootView: React.FC<{
  roomState: ArenaRoomState;
  myPid: string;
  mePlayer: ArenaPlayer | null;
  syncedNow: number;
  answersByIdx: Record<number, ArenaQuestionInputState>;
  eliminatedByQIdx: Record<number, number[]>;
  inkRemMs: number;
  inkEffect: ArenaAttackEffect | null;
  inkTapCount: number;
  freezeRemMs: number;
  freezeEffect: ArenaAttackEffect | null;
  freezeTapCount: number;
  onChangeAnswer: (qIdx: number, nextVal: ArenaQuestionInputState) => void;
  onQuickSubmitMcq: (qIdx: number, selectedIndex: number) => void;
  onSubmitComplex: (qIdx: number) => void;
  onTapInk: () => void;
  onTapFreeze: () => void;
  onReadyNext: () => void;
  referenceNote?: string;
  refNoteExpanded?: boolean;
  onToggleRefNote?: () => void;
}> = ({
  roomState,
  myPid,
  mePlayer,
  syncedNow,
  answersByIdx,
  eliminatedByQIdx,
  inkRemMs,
  inkEffect,
  inkTapCount,
  freezeRemMs,
  freezeEffect,
  freezeTapCount,
  onChangeAnswer,
  onQuickSubmitMcq,
  onSubmitComplex,
  onTapInk,
  onTapFreeze,
  onReadyNext,
  referenceNote = '',
  refNoteExpanded = false,
  onToggleRefNote,
}) => {
  const qIdx = roomState.currentIndex;
  const q = roomState.currentQuestion;
  if (!q) return null;

  const durationMs = Math.max(1000, roomState.questionEndsAtMs - roomState.questionStartedAtMs);
  const remainingMs =
    roomState.status === 'question' ? Math.max(0, roomState.questionEndsAtMs - syncedNow) : 0;
  const timePct =
    roomState.status === 'question'
      ? Math.min(100, Math.max(0, Math.round((remainingMs / durationMs) * 100)))
      : 0;
  const hasLocked = roomState.lockedPlayerIds.includes(myPid);
  const isReveal = roomState.status === 'reveal';

  const onlinePlayers = roomState.players.filter((p) => p.connected);
  const onlineCount = Math.max(1, onlinePlayers.length || roomState.players.length);
  const onlinePidSet = new Set(
    (onlinePlayers.length > 0 ? onlinePlayers : roomState.players).map((p) => p.id),
  );
  const readyIds = Array.isArray(roomState.readyPlayerIds) ? roomState.readyPlayerIds : [];
  const readyOnlineCount = readyIds.filter((id) => onlinePidSet.has(id)).length;
  const isReadyMe = readyIds.includes(myPid);
  const revealLeftMs = Math.max(0, (roomState.revealEndsAtMs || 0) - syncedNow);
  const revealPct = Math.min(100, Math.max(0, Math.round((revealLeftMs / 12_000) * 100)));

  return (
    <div className="space-y-4">
      {/* Progress & Timer */}
      <div className="hnue-glass-surface rounded-2xl border border-slate-200/90 bg-white/95 p-4 dark:border-white/10 dark:bg-slate-900/90">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
          <span className="inline-flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400">
            <Zap className="h-4 w-4" />
            Câu {qIdx + 1} / {roomState.questionCount}
          </span>
          <div className="flex items-center gap-3">
            <span className="text-slate-500 dark:text-slate-400">
              Đã trả lời:{' '}
              <strong>
                {roomState.lockedPlayerIds.length}/{roomState.players.length}
              </strong>
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 font-mono text-sm font-black ${
                remainingMs <= 5000 && roomState.status === 'question'
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                  : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
              }`}
            >
              <Timer className="h-3.5 w-3.5" />
              {isReveal ? 'Hết giờ' : formatCountdown(remainingMs)}
            </span>
          </div>
        </div>
        <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
          <div
            className={`h-full rounded-full transition-all duration-150 ${
              remainingMs <= 5000 ? 'bg-rose-500' : 'bg-indigo-600'
            }`}
            style={{ width: `${timePct}%` }}
          />
        </div>
      </div>

      {referenceNote && (
        <QuizReferenceNoteBanner
          referenceNote={referenceNote}
          expanded={refNoteExpanded}
          onToggle={onToggleRefNote}
        />
      )}

      {/* Question Card */}
      <div className="hnue-glass-surface rounded-3xl border border-slate-200/90 bg-white/95 p-5 shadow-sm sm:p-6 dark:border-white/10 dark:bg-slate-900/90">
        <div className="relative overflow-hidden rounded-2xl">
          <div className={inkRemMs > 0 ? 'pointer-events-none blur-[8px] select-none' : ''}>
            {q.passage && (
              <div className="mb-4 max-h-48 overflow-y-auto rounded-2xl border border-indigo-200/70 bg-indigo-50/50 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-slate-200">
                <MathChemRenderer content={q.passage} />
              </div>
            )}

            <div className="mb-4 text-base leading-relaxed font-bold text-slate-900 sm:text-lg dark:text-white">
              <MathChemRenderer content={q.content} />
            </div>

            {q.image_url && (
              <div className="mb-4 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800">
                <img
                  src={q.image_url}
                  alt="Hình minh họa câu hỏi"
                  className="mx-auto max-h-72 object-contain"
                />
              </div>
            )}
          </div>

          {inkRemMs > 0 && (
            <div className="hnue-arena-ink-overlay absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 rounded-2xl p-4 text-center text-white">
              <div className="flex items-center gap-2 text-sm font-black">
                <Droplets className="h-5 w-5 text-violet-300" />
                <span>
                  {inkEffect?.reflected
                    ? `Bị phản đòn Mực mù! (${Math.ceil(inkRemMs / 1000)}s)`
                    : `${inkEffect?.fromName || 'Đối thủ'} thả Mực mù! (${Math.ceil(inkRemMs / 1000)}s)`}
                </span>
              </div>
              <button
                type="button"
                onClick={onTapInk}
                className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-black text-slate-900 shadow-lg hover:bg-slate-100"
              >
                <Eraser className="h-3.5 w-3.5 text-violet-600" />
                Lau sạch màn hình ({inkTapCount}/3)
              </button>
            </div>
          )}
        </div>

        <div className="relative rounded-2xl">
          <ArenaQuestionInteractive
            question={q}
            value={answersByIdx[qIdx] ?? {}}
            locked={hasLocked || isReveal || freezeRemMs > 0}
            revealMode={isReveal}
            roundDistribution={roomState.roundDistribution}
            eliminatedIndices={eliminatedByQIdx[qIdx]}
            kahootCards
            onChange={(nextVal) => onChangeAnswer(qIdx, nextVal)}
            onQuickSubmitMcq={(selectedIndex) => onQuickSubmitMcq(qIdx, selectedIndex)}
            onSubmitComplex={() => onSubmitComplex(qIdx)}
          />

          {freezeRemMs > 0 && !isReveal && (
            <div className="hnue-arena-ice-overlay absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 rounded-2xl p-4 text-center">
              <div className="flex items-center gap-2 text-sm font-black text-sky-950 dark:text-sky-100">
                <Snowflake className="h-5 w-5 animate-spin text-sky-600 dark:text-sky-300" />
                <span>
                  {freezeEffect?.reflected
                    ? `Bị phản đòn Đóng băng! (${Math.ceil(freezeRemMs / 1000)}s)`
                    : `${freezeEffect?.fromName || 'Đối thủ'} đóng băng bạn! (${Math.ceil(freezeRemMs / 1000)}s)`}
                </span>
              </div>
              <button
                type="button"
                onClick={onTapFreeze}
                className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-black text-white shadow-lg hover:bg-sky-500"
              >
                <Hammer className="h-3.5 w-3.5" />
                Gõ nhanh để phá băng ({freezeTapCount}/4)
              </button>
            </div>
          )}
        </div>

        {hasLocked && !isReveal && (
          <div className="mt-4 flex items-center justify-center gap-2 rounded-2xl border border-indigo-200 bg-indigo-50/80 py-3 text-xs font-bold text-indigo-800 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-200">
            <Loader2 className="h-4 w-4 animate-spin" />
            Đã chốt đáp án! Chờ những bạn khác hoặc hết giờ để mở kết quả...
          </div>
        )}

        {isReveal && (
          <div className="mt-5 space-y-4 border-t border-slate-200/80 pt-4 dark:border-slate-800">
            {mePlayer && (
              <div
                className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-sm font-extrabold ${
                  mePlayer.lastDeltaPoints > 0
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                    : mePlayer.lastDeltaPoints < 0
                      ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200'
                      : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200'
                }`}
              >
                <span>
                  {mePlayer.lastDeltaPoints > 0
                    ? '🎉 Chính xác! Tuyệt vời!'
                    : mePlayer.lastDeltaPoints < 0
                      ? '💡 Sai rồi — bị trừ điểm! Xem giải thích nhé'
                      : '⏱️ Bạn chưa chọn đáp án'}
                </span>
                <span>
                  {mePlayer.lastDeltaPoints > 0
                    ? `+${mePlayer.lastDeltaPoints.toLocaleString('vi-VN')} điểm`
                    : mePlayer.lastDeltaPoints < 0
                      ? `${mePlayer.lastDeltaPoints.toLocaleString('vi-VN')} điểm`
                      : '+0 điểm'}
                </span>
              </div>
            )}

            {q.explanation && (
              <div className="rounded-2xl border border-sky-200/80 bg-sky-50/70 p-4 text-xs leading-relaxed text-slate-800 dark:border-sky-900/60 dark:bg-sky-950/35 dark:text-slate-200">
                <span className="mb-1 block font-extrabold text-sky-800 dark:text-sky-300">
                  Giải thích:
                </span>
                <MathChemRenderer content={q.explanation} />
              </div>
            )}

            {/* Top 5 Round Leaderboard */}
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="mb-2 text-xs font-extrabold text-slate-700 dark:text-slate-200">
                Top 5 tạm dẫn đầu
              </div>
              <div className="space-y-1.5">
                {roomState.players.slice(0, 5).map((p, idx) => (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between rounded-xl px-3 py-1.5 text-xs ${
                      p.id === myPid
                        ? 'bg-indigo-100/90 font-extrabold text-indigo-950 dark:bg-indigo-950/70 dark:text-indigo-100'
                        : 'bg-white/80 font-semibold text-slate-700 dark:bg-slate-900/70 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="w-5 font-black text-slate-400">#{idx + 1}</span>
                      <UserAvatar src={p.avatarUrl} name={p.name} size="xs" />
                      <span className="truncate">{p.name}</span>
                    </div>
                    <span className="font-mono font-extrabold text-indigo-600 dark:text-indigo-400">
                      {p.score.toLocaleString('vi-VN')}đ
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Fair Consensus Next Question Bar (for ALL online players) */}
            <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/70 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/35">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 text-xs">
                  <div className="font-extrabold text-indigo-950 dark:text-indigo-100">
                    {qIdx + 1 >= roomState.questionCount
                      ? `Tự động mở Podium sau ${Math.ceil(revealLeftMs / 1000)}s`
                      : `Tự động sang câu tiếp sau ${Math.ceil(revealLeftMs / 1000)}s`}
                  </div>
                  <div className="text-[11px] font-semibold text-indigo-700/90 dark:text-indigo-300">
                    Đã sẵn sàng: <strong>{readyOnlineCount}/{onlineCount}</strong> người đang online
                    (đủ 100% sẽ chuyển ngay)
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isReadyMe}
                  onClick={onReadyNext}
                  className={`hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                    isReadyMe
                      ? 'border border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-200'
                      : 'hnue-cta-gloss bg-indigo-600 text-white shadow-sm hover:bg-indigo-700'
                  }`}
                >
                  {isReadyMe ? (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      Đã sẵn sàng ({readyOnlineCount}/{onlineCount})
                    </>
                  ) : qIdx + 1 >= roomState.questionCount ? (
                    <>
                      <Trophy className="h-4 w-4" />
                      Sẵn sàng xem Podium ({readyOnlineCount}/{onlineCount})
                    </>
                  ) : (
                    <>
                      <Zap className="h-4 w-4" />
                      Sẵn sàng câu tiếp ({readyOnlineCount}/{onlineCount})
                    </>
                  )}
                </button>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-indigo-200/70 dark:bg-indigo-900/50">
                <div
                  className="h-full rounded-full bg-indigo-600 transition-all duration-150 dark:bg-indigo-400"
                  style={{ width: `${revealPct}%` }}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
