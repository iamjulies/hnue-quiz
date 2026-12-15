import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  Bookmark,
  BookOpen,
  CheckCircle2,
  EyeOff,
  RotateCcw,
  Sparkles,
  Trophy,
  XCircle,
} from 'lucide-react';
import {
  evaluateQuestionResult,
  formatPoints,
  formatShortAnswerKey,
  getNormalizedTrueFalseAnswers,
  getTrueFalseSubLabel,
  isShortAnswerQuestion,
  isTrueFalseQuestion,
  normalizeTrueFalseSelection,
  type SessionScoreSummary,
} from '../../lib/scoring';
import type { Quiz, QuizMode, QuizRating, TrueFalseSelectionTuple } from '../../types/database';
import { MathChemRenderer } from '../MathChemRenderer';
import { QuizRatingSection } from '../QuizRatingSection';
import { DonateModal } from '../DonateModal';
import { QuestionReportModal } from './QuestionReportModal';
import {
  DifficultyBadge,
  formatDuration,
  formatPassageScope,
  getPassageRangeAtIndex,
  type PreparedQuestion,
} from './quizUtils';

interface QuizResultViewProps {
  quiz: Quiz;
  userId?: string;
  mode: QuizMode;
  isCambridgeExam: boolean;
  isEducationPsychQuiz: boolean;
  scoreOutOf10: number;
  correctCount: number;
  elapsedSeconds: number;
  tabSwitchCount: number;
  scoreSummary: SessionScoreSummary;
  sessionPartPoints: {
    part1Points: number;
    part2Points: number;
    part3Points: number;
  };
  saveSyncWarning: string | null;
  hasUserAttempted: boolean;
  submitting: boolean;
  ratings: QuizRating[];
  onRatingsChange: (ratings: QuizRating[]) => void;
  sessionQuestions: PreparedQuestion[];
  answers: Record<string, number>;
  tfAnswers: Record<string, TrueFalseSelectionTuple>;
  shortAnswers: Record<string, string>;
  reportingId: string | null;
  reportReason: string;
  reportSent: Record<string, boolean>;
  onToggleReport: (questionId: string) => void;
  onChangeReportReason: (value: string) => void;
  onSubmitReport: (questionId: string) => void;
  onRetry: () => void;
  onPracticeWrong: (wrongOnes: PreparedQuestion[]) => void;
  onBackToLobby: () => void;
  bookmarkedQuestionIds?: Set<string>;
  onToggleBookmarkQuestion?: (questionId: string) => void;
}

export const QuizResultView: React.FC<QuizResultViewProps> = ({
  quiz,
  userId,
  mode,
  isCambridgeExam,
  isEducationPsychQuiz,
  scoreOutOf10,
  correctCount,
  elapsedSeconds,
  tabSwitchCount,
  scoreSummary,
  sessionPartPoints,
  saveSyncWarning,
  hasUserAttempted,
  submitting,
  ratings,
  onRatingsChange,
  sessionQuestions,
  answers,
  tfAnswers,
  shortAnswers,
  reportingId,
  reportReason,
  reportSent,
  onToggleReport,
  onChangeReportReason,
  onSubmitReport,
  onRetry,
  onPracticeWrong,
  onBackToLobby,
  bookmarkedQuestionIds,
  onToggleBookmarkQuestion,
}) => {
  const [onlyWrong, setOnlyWrong] = useState(false);
  const [donateOpen, setDonateOpen] = useState(false);

  const wrongIdSet = new Set(
    sessionQuestions
      .filter(
        (q) =>
          !evaluateQuestionResult(
            q,
            {
              selectedIndex: answers[q.id] ?? null,
              tfSelected: tfAnswers[q.id] ?? null,
              shortAnswerText: shortAnswers[q.id] ?? null,
            },
            { isEducationPsych: isEducationPsychQuiz },
          ).isFullyCorrect,
      )
      .map((q) => q.id),
  );
  const wrongOnes = sessionQuestions.filter((q) => wrongIdSet.has(q.id));
  const displayedReviewItems = sessionQuestions
    .map((q, idx) => ({ q, idx }))
    .filter(({ q }) => (!onlyWrong ? true : wrongIdSet.has(q.id)));
  const isHighScore = scoreOutOf10 >= 8.5;

  return (
    <div
      className={`mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 ${isCambridgeExam ? 'cambridge-exam' : ''}`}
    >
      <div className="rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div
          className={`mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg ${
            isHighScore
              ? 'bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 shadow-amber-500/30'
              : 'bg-gradient-to-br from-indigo-600 to-emerald-500'
          }`}
        >
          {isHighScore ? <Trophy className="h-7 w-7" /> : <Award className="h-7 w-7" />}
        </div>
        <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
          Kết Quả Bài Làm
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{quiz.title}</p>

        {isHighScore && (
          <div className="mx-auto mt-4 inline-flex items-center gap-2 rounded-full border border-amber-300 bg-gradient-to-r from-amber-50 via-yellow-50 to-orange-50 px-4 py-1.5 text-xs font-extrabold text-amber-700 shadow-xs dark:border-amber-700/60 dark:from-amber-950/50 dark:via-yellow-950/40 dark:to-orange-950/40 dark:text-amber-300">
            <Sparkles className="h-4 w-4 shrink-0 text-amber-500" />
            {scoreOutOf10 === 10
              ? 'Tuyệt đối 10/10! Xuất sắc vượt trội — giữ vững phong độ nhé!'
              : scoreOutOf10 >= 9
                ? 'Thành tích xuất sắc! Bạn đã nắm rất chắc kiến thức phần này!'
                : 'Chúc mừng bạn đạt điểm Giỏi! Tiếp tục phát huy nhé!'}
          </div>
        )}

        <div className="mx-auto mt-6 grid max-w-lg grid-cols-3 gap-3">
          <div className="rounded-2xl bg-indigo-50 p-4 dark:bg-indigo-950/40">
            <div className="text-2xl font-black text-indigo-600 dark:text-indigo-400">
              {scoreOutOf10}
            </div>
            <div className="text-xs font-medium text-slate-500">Điểm hệ 10</div>
          </div>
          <div className="rounded-2xl bg-emerald-50 p-4 dark:bg-emerald-950/40">
            <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
              {correctCount}/{sessionQuestions.length}
            </div>
            <div className="text-xs font-medium text-slate-500">
              {scoreSummary.hasTrueFalse ? 'Câu đúng trọn vẹn' : 'Câu đúng'}
            </div>
          </div>
          <div className="rounded-2xl bg-slate-100 p-4 dark:bg-slate-800">
            <div className="text-2xl font-black text-slate-800 dark:text-white">
              {formatDuration(elapsedSeconds)}
            </div>
            <div className="text-xs font-medium text-slate-500">Thời gian</div>
          </div>
        </div>

        {(scoreSummary.hasTrueFalse || scoreSummary.hasShortAnswer) && (
          <p className="mt-3 text-xs font-medium text-slate-500 dark:text-slate-400">
            Tổng trọng số đạt{' '}
            <strong className="text-slate-800 dark:text-slate-200">
              {scoreSummary.totalEarnedWeight}/{scoreSummary.totalMaxWeight}
            </strong>
            {scoreSummary.mcqCount > 0 && (
              <>
                {' '}
                • Phần I ({formatPoints(sessionPartPoints.part1Points)} điểm):{' '}
                {scoreSummary.mcqCorrectCount}/{scoreSummary.mcqCount} câu MCQ
              </>
            )}
            {scoreSummary.tfCount > 0 && (
              <>
                {' '}
                •{' '}
                {scoreSummary.mcqCount > 0 || scoreSummary.shortAnswerCount > 0
                  ? `Phần II (${formatPoints(sessionPartPoints.part2Points)} điểm)`
                  : `Phần Đúng/Sai (${formatPoints(sessionPartPoints.part2Points)} điểm)`}
                : {scoreSummary.tfMatchedSubCount}/{scoreSummary.tfTotalSubCount} ý Đúng/Sai
              </>
            )}
            {scoreSummary.shortAnswerCount > 0 && (
              <>
                {' '}
                •{' '}
                {scoreSummary.mcqCount > 0 || scoreSummary.tfCount > 0
                  ? `Phần III (${formatPoints(sessionPartPoints.part3Points)} điểm)`
                  : `Trả lời ngắn (${formatPoints(sessionPartPoints.part3Points)} điểm)`}
                : {scoreSummary.shortAnswerCorrectCount}/{scoreSummary.shortAnswerCount} câu
              </>
            )}
          </p>
        )}

        {mode === 'exam' && (
          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
            <EyeOff className="h-3.5 w-3.5 text-slate-400" />
            Số lần chuyển tab trong lúc thi:{' '}
            <span
              className={
                tabSwitchCount > 0
                  ? 'font-bold text-amber-600 dark:text-amber-400'
                  : 'font-bold text-emerald-600 dark:text-emerald-400'
              }
            >
              {tabSwitchCount} lần
            </span>
          </div>
        )}

        {saveSyncWarning && (
          <div className="mx-auto mt-4 max-w-lg rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
            {saveSyncWarning}
          </div>
        )}

        {!userId && (
          <p className="mt-4 text-xs text-amber-600 dark:text-amber-400">
            Bạn đang làm bài ở chế độ khách.{' '}
            <Link to="/login" className="font-bold underline">
              Đăng nhập
            </Link>{' '}
            ở lần tới để lưu bảng xếp hạng và ngân hàng câu sai nhé!
          </p>
        )}

        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700"
          >
            <RotateCcw className="h-4 w-4" /> Làm lại đề này
          </button>
          {wrongOnes.length > 0 && (
            <button
              type="button"
              onClick={() => onPracticeWrong(wrongOnes)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-white hover:bg-amber-600"
            >
              <Sparkles className="h-4 w-4" /> Làm lại ngay {wrongOnes.length} câu vừa sai
            </button>
          )}
          <button
            type="button"
            onClick={onBackToLobby}
            className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            Xem Bảng xếp hạng
          </button>
        </div>
      </div>

      {/* Subtle Donate Banner */}
      <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-amber-200/80 bg-gradient-to-r from-amber-50/70 via-orange-50/50 to-rose-50/60 px-5 py-3.5 text-xs sm:flex-row dark:border-amber-900/50 dark:from-amber-950/25 dark:via-slate-900 dark:to-slate-900 love:border-pink-200 love:from-pink-50/70 love:to-rose-50/60">
        <p className="text-center font-medium text-slate-700 sm:text-left dark:text-slate-300">
          {scoreOutOf10 >= 8
            ? 'Làm bài mượt quá! Nếu HNUE Quiz giúp bạn tự tin hơn trước giờ thi, mời Hạo một gói mì tiếp sức nhé 🍜'
            : 'Sai ở đây để vào phòng thi không sai nữa! Thấy web hữu ích thì mời dev gói mì giữ server chạy mượt nha 🍜'}
        </p>
        <button
          type="button"
          onClick={() => setDonateOpen(true)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3.5 py-1.5 text-xs font-extrabold text-amber-800 shadow-2xs transition hover:bg-amber-50 dark:border-amber-700/70 dark:bg-slate-900 dark:text-amber-300 dark:hover:bg-amber-950/50 love:border-pink-300 love:text-pink-700 love:hover:bg-pink-50"
        >
          🍜 Mời gói mì
        </button>
      </div>

      <DonateModal open={donateOpen} onClose={() => setDonateOpen(false)} />

      {/* Rating prompt on result */}
      <QuizRatingSection
        quizId={quiz.id}
        userId={userId}
        hasAttempted={hasUserAttempted}
        submittingAttempt={submitting}
        ratings={ratings}
        onRatingsChange={onRatingsChange}
      />

      {/* Detailed Answer Review */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
            Chi tiết đáp án &amp; giải thích
          </h2>
          {wrongOnes.length > 0 && (
            <button
              type="button"
              onClick={() => setOnlyWrong((v) => !v)}
              aria-pressed={onlyWrong}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                onlyWrong
                  ? 'border-rose-500 bg-rose-600 text-white shadow-xs'
                  : 'border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300'
              }`}
            >
              <XCircle className="h-3.5 w-3.5 shrink-0" />
              Chỉ xem câu sai / chưa đúng ({wrongOnes.length})
            </button>
          )}
        </div>
        {displayedReviewItems.map(({ q, idx }, dispIdx) => {
          const isTf = isTrueFalseQuestion(q);
          const isShort = isShortAnswerQuestion(q);
          const selectedOrig = answers[q.id];
          const tfPicked = normalizeTrueFalseSelection(tfAnswers[q.id], q.options.length);
          const tfExpected = getNormalizedTrueFalseAnswers(q);
          const shortEntered = shortAnswers[q.id] ?? '';
          const evalRes = evaluateQuestionResult(
            q,
            {
              selectedIndex: selectedOrig ?? null,
              tfSelected: tfPicked,
              shortAnswerText: shortEntered,
            },
            { isEducationPsych: isEducationPsychQuiz },
          );
          const isCorrect = evalRes.isFullyCorrect;
          const trimmedPassage = q.passage?.trim() || '';
          const prevPassage =
            dispIdx > 0 ? displayedReviewItems[dispIdx - 1].q.passage?.trim() || '' : '';
          const showGroupPassage = Boolean(trimmedPassage) && trimmedPassage !== prevPassage;
          const passageRange = showGroupPassage
            ? getPassageRangeAtIndex(sessionQuestions, idx, trimmedPassage)
            : null;

          return (
            <React.Fragment key={q.id}>
              {showGroupPassage && passageRange && (
                <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-5 dark:border-indigo-900/60 dark:bg-indigo-950/20">
                  <div className="cambridge-label mb-2 flex flex-wrap items-center gap-1.5 text-xs font-extrabold tracking-wide text-indigo-700 dark:text-indigo-300">
                    <BookOpen className="h-4 w-4" />
                    <span className="uppercase">Đoạn văn đọc hiểu</span>
                    <span className="font-semibold">
                      (
                      {formatPassageScope(
                        passageRange.startNum,
                        passageRange.endNum,
                        isCambridgeExam,
                      )}
                      )
                    </span>
                  </div>
                  <div className="cambridge-reading text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                    <MathChemRenderer content={trimmedPassage} />
                  </div>
                </div>
              )}
              <div
                className={`rounded-2xl border bg-white p-5 dark:bg-slate-900 ${
                  isCorrect
                    ? 'border-emerald-200 dark:border-emerald-900/60'
                    : isTf && evalRes.matchedSubCount > 0
                      ? 'border-amber-200 dark:border-amber-900/60'
                      : 'border-rose-200 dark:border-rose-900/60'
                }`}
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="cambridge-label inline-flex items-center gap-1.5 text-xs font-bold">
                      {isCorrect ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-500" />
                      )}
                      Câu {idx + 1}
                    </span>
                    {isTf && (
                      <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                        Đúng/Sai ({evalRes.totalSubCount} ý)
                      </span>
                    )}
                    {isShort && (
                      <span className="rounded-lg bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700 dark:bg-sky-950/50 dark:text-sky-300">
                        Trả lời ngắn
                      </span>
                    )}
                    <DifficultyBadge difficulty={q.difficulty} compact />
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                        isCorrect
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : isTf && evalRes.matchedSubCount > 0
                            ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                      }`}
                    >
                      {isTf
                        ? `Đúng ${evalRes.matchedSubCount}/${evalRes.totalSubCount} ý • ${evalRes.earnedWeight}/${evalRes.maxWeight} trọng số (${Math.round(evalRes.earnedRatio * 100)}%)`
                        : isCorrect
                          ? 'Chính xác'
                          : isShort
                            ? shortEntered.trim()
                              ? 'Chưa đúng'
                              : 'Bỏ trống'
                            : selectedOrig === undefined
                              ? 'Bỏ trống'
                              : 'Chưa đúng'}
                    </span>
                    {onToggleBookmarkQuestion && (() => {
                      const savedQ = Boolean(bookmarkedQuestionIds?.has(q.id));
                      return (
                        <button
                          type="button"
                          onClick={() => onToggleBookmarkQuestion(q.id)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                            savedQ
                              ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                              : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800'
                          }`}
                          title={savedQ ? 'Bỏ lưu câu hỏi học thuộc' : 'Lưu câu hỏi để học thuộc'}
                        >
                          <Bookmark className={`h-3 w-3 ${savedQ ? 'fill-current' : ''}`} />
                          {savedQ ? 'Đã lưu' : 'Lưu câu'}
                        </button>
                      );
                    })()}
                    {userId && (
                      <button
                        type="button"
                        onClick={() => onToggleReport(q.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800"
                        title="Báo lỗi câu hỏi cho người tạo đề"
                      >
                        <AlertTriangle className="h-3 w-3" /> Báo lỗi
                      </button>
                    )}
                  </div>
                </div>

                <QuestionReportModal
                  isOpen={reportingId === q.id}
                  isSent={Boolean(reportSent[q.id])}
                  reason={reportReason}
                  onChangeReason={onChangeReportReason}
                  onSubmit={() => onSubmitReport(q.id)}
                />

                <div className="cambridge-question-text mb-3 text-sm font-semibold text-slate-900 dark:text-white">
                  <MathChemRenderer content={q.content} />
                </div>

                {isShort ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div
                      className={`rounded-xl border p-3.5 text-sm ${
                        isCorrect
                          ? 'border-emerald-400 bg-emerald-50/80 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/35 dark:text-emerald-100'
                          : 'border-rose-300 bg-rose-50/70 text-rose-950 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-100'
                      }`}
                    >
                      <div className="text-[11px] font-bold uppercase tracking-wide opacity-75">
                        Bạn đã nhập
                      </div>
                      <div className="mt-1 font-mono text-base font-extrabold tabular-nums">
                        {shortEntered.trim() || 'Bỏ trống'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-emerald-400 bg-emerald-50/80 p-3.5 text-sm text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/35 dark:text-emerald-100">
                      <div className="text-[11px] font-bold uppercase tracking-wide opacity-75">
                        Đáp án chuẩn
                      </div>
                      <div className="mt-1 font-mono text-base font-extrabold tabular-nums">
                        {formatShortAnswerKey(q, true)}
                      </div>
                    </div>
                  </div>
                ) : isTf ? (
                  <div className="space-y-2">
                    {q.options.map((opt, subIdx) => {
                      const expectedVal = tfExpected[subIdx];
                      const userVal = tfPicked[subIdx];
                      const subCorrect = userVal !== null && userVal === expectedVal;
                      const subMissed = userVal === null;
                      return (
                        <div
                          key={subIdx}
                          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm ${
                            subCorrect
                              ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800/70 dark:bg-emerald-950/30'
                              : 'border-rose-300 bg-rose-50/60 dark:border-rose-800/70 dark:bg-rose-950/30'
                          }`}
                        >
                          <div className="min-w-0 flex-1 leading-relaxed">
                            <strong className="mr-1.5">{getTrueFalseSubLabel(subIdx)})</strong>
                            <MathChemRenderer content={opt} inline />
                          </div>
                          <div className="flex shrink-0 items-center gap-2 text-xs font-bold">
                            <span
                              className={`rounded-lg px-2 py-0.5 ${
                                subCorrect
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200'
                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200'
                              }`}
                            >
                              Bạn chọn: {subMissed ? 'Bỏ trống' : userVal ? 'Đúng' : 'Sai'}
                            </span>
                            {!subCorrect && (
                              <span className="rounded-lg bg-emerald-600 px-2 py-0.5 text-white">
                                Đáp án: {expectedVal ? 'Đúng' : 'Sai'}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {q.optionOrder.map((origIdx, dispIdx) => {
                      const isRightOpt = origIdx === q.correct_index;
                      const isPicked = origIdx === selectedOrig;
                      let cls =
                        'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/50';
                      if (isRightOpt) {
                        cls =
                          'border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100';
                      } else if (isPicked) {
                        cls =
                          'border-rose-500 bg-rose-50 text-rose-950 dark:bg-rose-950/40 dark:text-rose-100';
                      }

                      return (
                        <div
                          key={dispIdx}
                          className={`cambridge-option min-w-0 rounded-xl border p-3.5 text-sm leading-relaxed ${cls}`}
                        >
                          <strong className="mr-1.5">{String.fromCharCode(65 + dispIdx)}.</strong>
                          <MathChemRenderer content={q.options[origIdx]} inline />
                        </div>
                      );
                    })}
                  </div>
                )}

                {q.explanation && (
                  <div className="cambridge-explanation mt-3 rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                    <strong className="cambridge-label text-indigo-600 dark:text-indigo-400">
                      Giải thích:{' '}
                    </strong>
                    <MathChemRenderer content={q.explanation} />
                  </div>
                )}
              </div>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
