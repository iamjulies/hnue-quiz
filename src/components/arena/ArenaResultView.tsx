import React from 'react';
import { Link } from 'react-router-dom';
import { Crown, Medal, Swords, Trophy } from 'lucide-react';
import type { ArenaRoomState } from '../../lib/cfDataApi';
import { MathChemRenderer } from '../MathChemRenderer';
import { UserAvatar } from '../UserAvatar';
import { ArenaQuestionInteractive } from './ArenaQuestionInteractive';
import { ArenaQuestionPassage } from './ArenaQuestionPassage';
import type { ArenaQuestionInputState } from './arenaHelpers';

export const ArenaResultView: React.FC<{
  roomState: ArenaRoomState;
  myPid: string;
  answersByIdx: Record<number, ArenaQuestionInputState>;
  showReviewInFinished: boolean;
  onToggleReview: () => void;
  isEnglishQuiz?: boolean;
}> = ({
  roomState,
  myPid,
  answersByIdx,
  showReviewInFinished,
  onToggleReview,
  isEnglishQuiz = false,
}) => (
  <div className="space-y-6">
    <div className="hnue-glass-surface rounded-3xl border border-amber-200/80 bg-gradient-to-b from-amber-50/70 via-white/95 to-white p-6 text-center shadow-lg sm:p-8 dark:border-amber-900/50 dark:from-amber-950/30 dark:via-slate-900 dark:to-slate-900">
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3.5 py-1 text-xs font-extrabold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
        <Trophy className="h-3.5 w-3.5 text-amber-500" /> Kết thúc Đấu Trường #{roomState.roomCode}
      </span>
      <h2 className="mt-2 font-editorial text-2xl font-black text-slate-900 sm:text-3xl dark:text-white">
        Bảng Vàng Chung Cuộc
      </h2>

      {/* Podium Top 3 */}
      <div className="mx-auto mt-8 grid max-w-2xl grid-cols-3 items-end gap-3 sm:gap-5">
        {[1, 0, 2].map((rankIdx) => {
          const p = roomState.players[rankIdx];
          if (!p) {
            return <div key={rankIdx} className="h-24" />;
          }
          const isFirst = rankIdx === 0;
          const isSecond = rankIdx === 1;
          const barCls = isFirst
            ? 'h-36 bg-gradient-to-t from-amber-500 to-yellow-400 text-slate-950 shadow-xl'
            : isSecond
              ? 'h-28 bg-gradient-to-t from-slate-400 to-slate-300 text-slate-950 shadow-md'
              : 'h-22 bg-gradient-to-t from-amber-700 to-orange-500 text-white shadow-md';

          return (
            <div key={p.id} className="hnue-pop-in flex flex-col items-center">
              <div className="relative mb-2">
                {isFirst && (
                  <Crown className="mx-auto mb-1 h-7 w-7 fill-amber-400 text-amber-500 drop-shadow-sm" />
                )}
                <UserAvatar src={p.avatarUrl} name={p.name} size={isFirst ? 'lg' : 'md'} />
              </div>
              <p className="max-w-full truncate text-xs font-extrabold text-slate-900 sm:text-sm dark:text-white">
                {p.name}
              </p>
              <p className="mb-2 font-mono text-xs font-black text-indigo-600 dark:text-indigo-400">
                {p.score.toLocaleString('vi-VN')}đ
              </p>
              <div
                className={`flex w-full flex-col items-center justify-center rounded-t-2xl px-2 font-black ${barCls}`}
              >
                <span className="text-xl sm:text-2xl">#{rankIdx + 1}</span>
                <span className="text-[11px] font-bold opacity-85">
                  {p.correctCount}/{roomState.questionCount} đúng
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-8 flex flex-wrap justify-center gap-3">
        {Array.isArray(roomState.reviewQuestions) && roomState.reviewQuestions.length > 0 && (
          <button
            type="button"
            onClick={onToggleReview}
            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-4 py-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
          >
            {showReviewInFinished ? 'Ẩn lời giải chi tiết' : 'Xem lại đáp án & giải thích'}
          </button>
        )}
        <Link
          to={`/arena?createQuizId=${roomState.quizId}`}
          className="hnue-spring-btn hnue-cta-gloss inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-700"
        >
          <Swords className="h-3.5 w-3.5" /> Chơi lại / Mở phòng mới
        </Link>
        <Link
          to={`/quiz/${roomState.quizId}`}
          className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          Tự ôn lại bộ đề này
        </Link>
      </div>
    </div>

    {/* Full Ranking List */}
    <div className="hnue-glass-surface rounded-3xl border border-slate-200/90 bg-white/95 p-5 shadow-xs dark:border-white/10 dark:bg-slate-900/90">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
        <Medal className="h-4 w-4 text-indigo-500" /> Bảng xếp hạng đầy đủ (
        {roomState.players.length})
      </h3>
      <div className="space-y-1.5">
        {roomState.players.map((p, idx) => (
          <div
            key={p.id}
            className={`flex items-center justify-between rounded-xl px-3.5 py-2 text-xs ${
              p.id === myPid
                ? 'border border-indigo-300 bg-indigo-50 font-bold text-indigo-950 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-100'
                : 'bg-slate-50/75 text-slate-700 dark:bg-slate-950/60 dark:text-slate-200'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="w-6 font-black text-slate-400">#{idx + 1}</span>
              <UserAvatar src={p.avatarUrl} name={p.name} size="xs" />
              <span className="truncate font-bold">{p.name}</span>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <span className="text-slate-500 dark:text-slate-400">
                {p.correctCount}/{roomState.questionCount} đúng
              </span>
              <span className="font-mono font-black text-indigo-600 dark:text-indigo-400">
                {p.score.toLocaleString('vi-VN')}đ
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>

    {/* Review All Questions & Explanations */}
    {showReviewInFinished && Array.isArray(roomState.reviewQuestions) && (
      <div className="space-y-4">
        {roomState.reviewQuestions.map((rq, idx) => (
          <div
            key={rq.id}
            className="hnue-glass-surface rounded-3xl border border-slate-200/90 bg-white/95 p-5 shadow-xs dark:border-white/10 dark:bg-slate-900/90"
          >
            <div className="mb-2 text-xs font-extrabold text-indigo-600 dark:text-indigo-400">
              Câu {idx + 1}
            </div>
            <ArenaQuestionPassage
              passage={rq.passage}
              isEnglishQuiz={isEnglishQuiz}
              trackKeyPrefix={`arena-review-${idx}`}
            />
            <div className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
              <MathChemRenderer content={rq.content} />
            </div>
            <ArenaQuestionInteractive
              question={rq}
              value={answersByIdx[idx] ?? {}}
              locked
              revealMode
              onChange={() => {}}
            />
            {rq.explanation && (
              <div className="mt-3 rounded-2xl border border-sky-200/80 bg-sky-50/70 p-3.5 text-xs leading-relaxed text-slate-800 dark:border-sky-900/60 dark:bg-sky-950/35 dark:text-slate-200">
                <strong className="text-sky-800 dark:text-sky-300">Giải thích: </strong>
                <MathChemRenderer content={rq.explanation} inline />
              </div>
            )}
          </div>
        ))}
      </div>
    )}
  </div>
);
