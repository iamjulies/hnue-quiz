import React from 'react';
import { CheckCircle2, Clock, Droplets, Eraser, Hammer, Snowflake, Trophy } from 'lucide-react';
import type { ArenaAttackEffect, ArenaPlayer, ArenaQuestion, ArenaRoomState } from '../../lib/cfDataApi';
import { MathChemRenderer } from '../MathChemRenderer';
import { QuizReferenceNoteBanner } from '../quiz/QuizReferenceNoteBanner';
import { UserAvatar } from '../UserAvatar';
import { ArenaQuestionInteractive } from './ArenaQuestionInteractive';
import { ArenaQuestionPassage } from './ArenaQuestionPassage';
import { formatCountdown, isArenaInputAnswered, type ArenaQuestionInputState } from './arenaHelpers';

export const ArenaRaceView: React.FC<{
  roomState: ArenaRoomState;
  orderedQuestions?: ArenaQuestion[];
  myPid: string;
  mePlayer: ArenaPlayer | null;
  isHost: boolean;
  syncedNow: number;
  raceCursor: number;
  answersByIdx: Record<number, ArenaQuestionInputState>;
  eliminatedByQIdx: Record<number, number[]>;
  inkRemMs: number;
  inkEffect: ArenaAttackEffect | null;
  inkTapCount: number;
  freezeRemMs: number;
  freezeEffect: ArenaAttackEffect | null;
  freezeTapCount: number;
  onChangeCursor: (idx: number) => void;
  onChangeAnswer: (qIdx: number, nextVal: ArenaQuestionInputState) => void;
  onSubmitRace: () => void;
  onOpenConfirmEnd: () => void;
  onTapInk: () => void;
  onTapFreeze: () => void;
  referenceNote?: string;
  refNoteExpanded?: boolean;
  onToggleRefNote?: () => void;
  isEnglishQuiz?: boolean;
}> = ({
  roomState,
  orderedQuestions,
  myPid,
  mePlayer,
  isHost,
  syncedNow,
  raceCursor,
  answersByIdx,
  eliminatedByQIdx,
  inkRemMs,
  inkEffect,
  inkTapCount,
  freezeRemMs,
  freezeEffect,
  freezeTapCount,
  onChangeCursor,
  onChangeAnswer,
  onSubmitRace,
  onOpenConfirmEnd,
  onTapInk,
  onTapFreeze,
  referenceNote = '',
  refNoteExpanded = false,
  onToggleRefNote,
  isEnglishQuiz = false,
}) => {
  const raceQuestions =
    orderedQuestions && orderedQuestions.length > 0
      ? orderedQuestions
      : (roomState.raceQuestions ?? []);
  const activeQ = raceQuestions[raceCursor] ?? null;
  const activeOrigIdx = activeQ?.index ?? raceCursor;
  const remainingMs = Math.max(0, roomState.raceEndsAtMs - syncedNow);
  const isFinishedMe = Boolean(mePlayer?.finishedAtMs);
  const hideRaceScores = roomState.status === 'racing' || Boolean(mePlayer?.scoreHidden);
  const myAnsweredCount = Object.values(answersByIdx).filter(isArenaInputAnswered).length;

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      <div className="min-w-0 max-w-full space-y-4 lg:col-span-8">
        <div className="hnue-glass-surface flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/90 bg-white/95 px-4 py-3 dark:border-white/10 dark:bg-slate-900/90">
          <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
            Đã trả lời: <strong>{myAnsweredCount}</strong> / {roomState.questionCount} câu
          </span>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-xl px-3 py-1 font-mono text-xs font-black ${
                remainingMs <= 60_000
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                  : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
              }`}
            >
              <Clock className="h-3.5 w-3.5" /> {formatCountdown(remainingMs)}
            </span>
            {!isFinishedMe && (
              <button
                type="button"
                onClick={onSubmitRace}
                className="hnue-spring-btn rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-700"
              >
                Nộp bài 🏁
              </button>
            )}
          </div>
        </div>

        {referenceNote && !isFinishedMe && (
          <QuizReferenceNoteBanner
            referenceNote={referenceNote}
            expanded={refNoteExpanded}
            onToggle={onToggleRefNote}
          />
        )}

        {isFinishedMe ? (
          <div className="hnue-glass-surface rounded-3xl border border-emerald-300 bg-emerald-50/70 p-8 text-center dark:border-emerald-800/70 dark:bg-emerald-950/40">
            <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
              Bạn đã hoàn thành bài đua!
            </h2>
            {hideRaceScores ? (
              <p className="mt-1 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                Đã nộp {mePlayer?.answeredCount ?? myAnsweredCount}/{roomState.questionCount} câu • Đang chờ chốt bảng điểm
              </p>
            ) : (
              <p className="mt-1 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                Điểm hiện tại: {mePlayer?.score.toLocaleString('vi-VN')}đ • Đúng{' '}
                {mePlayer?.correctCount}/{roomState.questionCount} câu
              </p>
            )}
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Theo dõi tiến độ ở bảng đua bên cạnh hoặc chờ mọi người hoàn tất để công bố điểm &amp;
              lời giải chi tiết.
            </p>
          </div>
        ) : activeQ ? (
          <div className="hnue-glass-surface rounded-3xl border border-slate-200/90 bg-white/95 p-5 shadow-sm sm:p-6 dark:border-white/10 dark:bg-slate-900/90">
            <div className="mb-3 flex items-center justify-between text-xs font-bold text-indigo-600 dark:text-indigo-400">
              <span>
                Câu {raceCursor + 1} / {raceQuestions.length}
              </span>
            </div>

            <div className="relative overflow-hidden rounded-2xl">
              <div className={inkRemMs > 0 ? 'pointer-events-none blur-[8px] select-none' : ''}>
                <ArenaQuestionPassage
                  passage={activeQ.passage}
                  isEnglishQuiz={isEnglishQuiz}
                  trackKeyPrefix={`arena-race-${activeOrigIdx}`}
                  maxScrollClass="max-h-44 overflow-y-auto"
                />

                <div className="mb-4 text-base leading-relaxed font-bold text-slate-900 dark:text-white">
                  <MathChemRenderer content={activeQ.content} />
                </div>

                {activeQ.image_url && (
                  <div className="mb-4 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800">
                    <img
                      src={activeQ.image_url}
                      alt="Hình minh họa"
                      className="mx-auto max-h-64 object-contain"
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
                question={activeQ}
                value={answersByIdx[activeOrigIdx] ?? {}}
                locked={freezeRemMs > 0}
                revealMode={false}
                eliminatedIndices={eliminatedByQIdx[activeOrigIdx]}
                onChange={(nextVal) => onChangeAnswer(activeOrigIdx, nextVal)}
              />

              {freezeRemMs > 0 && (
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

            <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="button"
                disabled={raceCursor <= 0}
                onClick={() => onChangeCursor(Math.max(0, raceCursor - 1))}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                ← Câu trước
              </button>
              <button
                type="button"
                disabled={raceCursor >= raceQuestions.length - 1}
                onClick={() => onChangeCursor(Math.min(raceQuestions.length - 1, raceCursor + 1))}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                Câu tiếp →
              </button>
            </div>
          </div>
        ) : null}

        {/* Quick Question Palette */}
        {!isFinishedMe && raceQuestions.length > 0 && (
          <div className="hnue-glass-surface rounded-2xl border border-slate-200/90 bg-white/95 p-4 dark:border-white/10 dark:bg-slate-900/90">
            <div className="mb-2 text-xs font-bold text-slate-500 dark:text-slate-400">
              Chuyển câu nhanh
            </div>
            <div className="flex flex-wrap gap-1.5">
              {raceQuestions.map((qItem, i) => {
                const origIdx = qItem.index ?? i;
                const answered = isArenaInputAnswered(answersByIdx[origIdx]);
                const current = i === raceCursor;
                return (
                  <button
                    key={qItem.id || i}
                    type="button"
                    onClick={() => onChangeCursor(i)}
                    className={`h-8 w-8 rounded-lg text-xs font-bold transition ${
                      current
                        ? 'bg-indigo-600 text-white ring-2 ring-indigo-300'
                        : answered
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Live Race Leaderboard */}
      <div className="min-w-0 max-w-full space-y-3 lg:col-span-4">
        <div className="hnue-glass-surface sticky top-24 rounded-3xl border border-slate-200/90 bg-white/95 p-4 shadow-xs dark:border-white/10 dark:bg-slate-900/90">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white">
              <Trophy className="h-4 w-4 text-amber-500" /> Bảng Đua Live
            </h2>
            {isHost && (
              <button
                type="button"
                onClick={onOpenConfirmEnd}
                className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
              >
                Kết thúc ngay
              </button>
            )}
          </div>

          <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
            {roomState.players.map((p, idx) => {
              const pct = Math.min(
                100,
                Math.round((p.answeredCount / Math.max(1, roomState.questionCount)) * 100),
              );
              return (
                <div
                  key={p.id}
                  className={`rounded-2xl border p-2.5 text-xs ${
                    p.id === myPid
                      ? 'border-indigo-400 bg-indigo-50/75 dark:border-indigo-600 dark:bg-indigo-950/50'
                      : 'border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="w-4 font-black text-slate-400">#{idx + 1}</span>
                      <UserAvatar src={p.avatarUrl} name={p.name} size="xs" />
                      <span className="truncate font-bold text-slate-900 dark:text-white">
                        {p.name}
                      </span>
                    </div>
                    {roomState.status === 'racing' || p.scoreHidden ? (
                      p.finishedAtMs ? (
                        <span className="shrink-0 rounded-lg bg-emerald-500/15 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
                          ✓ Đã nộp bài
                        </span>
                      ) : (
                        <span className="shrink-0 font-mono text-[11px] font-extrabold text-indigo-600 dark:text-indigo-400">
                          {p.answeredCount}/{roomState.questionCount}
                        </span>
                      )
                    ) : (
                      <div className="flex shrink-0 items-center gap-1.5">
                        {p.finishedAtMs && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">
                            ✓ Xong
                          </span>
                        )}
                        <span className="font-mono font-black text-indigo-600 dark:text-indigo-400">
                          {p.score.toLocaleString('vi-VN')}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-10 text-right text-[10px] font-bold text-slate-500">
                      {p.answeredCount}/{roomState.questionCount}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
