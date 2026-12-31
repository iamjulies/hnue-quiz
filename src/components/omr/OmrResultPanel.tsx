import React from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RotateCcw,
  Save,
  ScanLine,
  Sparkles,
  Trash2,
  Trophy,
  UserPlus,
  XCircle,
} from 'lucide-react';
import type { OmrScanResult } from '../../lib/omrScanner';
import {
  evaluateQuestionResult,
  formatShortAnswerKey,
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
  getOptionImageUrl,
  getTrueFalseSubLabel,
  hasVisualInQuestionOptions,
  isDropdownMatchQuestion,
  isMultiSelectQuestion,
  isShortAnswerQuestion,
  isTrueFalseQuestion,
  normalizeTrueFalseSelection,
  shouldLockOptionShuffle,
  type summarizeSessionResults,
} from '../../lib/scoring';
import type { Question, Quiz, TrueFalseSelectionTuple } from '../../types/database';
import { GuestNoticeBanner } from '../GuestNoticeBanner';
import { MathChemRenderer } from '../MathChemRenderer';
import { OptionVisualContent } from '../quiz/OptionVisualContent';
import {
  formatPassageScope,
  formatTfSelectionBadge,
  getPassageRangeAtIndex,
  type OmrSessionResultRow,
} from './omrImageHelpers';

export interface OmrResultPanelProps {
  selectedQuiz: Quiz;
  userId?: string | null;
  scanResult: OmrScanResult | null;
  gradedQuestions: Question[];
  gradingSummary: ReturnType<typeof summarizeSessionResults> & {
    total: number;
    correct: number;
    wrong: number;
    blank: number;
    scoreOutOf10: number;
  };
  isCambridgeExam: boolean;
  isEducationPsychQuiz: boolean;
  savingAttempt: boolean;
  attemptSaved: boolean;
  attemptUpdated: boolean;
  attemptMerged: boolean;
  duplicateSkipped: boolean;
  mergeTargetAttemptId: string | null;
  saveError: string;
  onRetrySaveAttempt: () => void;
  onForceSaveNewAttempt: () => void;
  onMergeIntoPreviousAttempt: () => void;
  onEditBubbles: () => void;
  onDownloadScannedJpg: () => void;
  onScanNextSheetSameQuiz: () => void;
  onSwitchQuiz: () => void;
  studentNameInput: string;
  onChangeStudentNameInput: (val: string) => void;
  addedCurrentToSession: boolean;
  onAddCurrentToSession: () => void;
  sessionResults: OmrSessionResultRow[];
  onExportSessionCsv: () => void;
  onClearSessionResults: () => void;
  onRemoveSessionRow: (id: string) => void;
  gradeFilter: 'all' | 'wrong';
  onChangeGradeFilter: (filter: 'all' | 'wrong') => void;
  answersByQuestionNumber: Record<number, number | null>;
  tfAnswersByQuestionNumber: Record<number, TrueFalseSelectionTuple>;
  shortAnswersByQuestionNumber: Record<number, string>;
  multiAnswersByQuestionNumber: Record<number, number[]>;
  resolveDropdownAnswersMap: (q: Question, qNum: number) => Record<string, string>;
  reportingId: string | null;
  onToggleReport: (qId: string) => void;
  reportReason: string;
  onChangeReportReason: (val: string) => void;
  reportSent: Record<string, boolean>;
  onSubmitReport: (qId: string) => void;
}

export const OmrResultPanel: React.FC<OmrResultPanelProps> = ({
  selectedQuiz,
  userId,
  scanResult,
  gradedQuestions,
  gradingSummary,
  isCambridgeExam,
  isEducationPsychQuiz,
  savingAttempt,
  attemptSaved,
  attemptUpdated,
  attemptMerged,
  duplicateSkipped,
  mergeTargetAttemptId,
  saveError,
  onRetrySaveAttempt,
  onForceSaveNewAttempt,
  onMergeIntoPreviousAttempt,
  onEditBubbles,
  onDownloadScannedJpg,
  onScanNextSheetSameQuiz,
  onSwitchQuiz,
  studentNameInput,
  onChangeStudentNameInput,
  addedCurrentToSession,
  onAddCurrentToSession,
  sessionResults,
  onExportSessionCsv,
  onClearSessionResults,
  onRemoveSessionRow,
  gradeFilter,
  onChangeGradeFilter,
  answersByQuestionNumber,
  tfAnswersByQuestionNumber,
  shortAnswersByQuestionNumber,
  multiAnswersByQuestionNumber,
  resolveDropdownAnswersMap,
  reportingId,
  onToggleReport,
  reportReason,
  onChangeReportReason,
  reportSent,
  onSubmitReport,
}) => (
  <div className={`space-y-6 ${isCambridgeExam ? 'cambridge-exam' : ''}`}>
    <div className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 text-center shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900/95">
      <div
        className={`mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg ${
          gradingSummary.scoreOutOf10 >= 8.5
            ? 'bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 shadow-amber-500/30'
            : 'bg-gradient-to-br from-indigo-600 to-emerald-500'
        }`}
      >
        {gradingSummary.scoreOutOf10 >= 8.5 ? (
          <Trophy className="h-7 w-7" />
        ) : (
          <Award className="h-7 w-7" />
        )}
      </div>

      <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white">
        Kết Quả Chấm Phiếu OMR
      </h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{selectedQuiz.title}</p>

      {gradingSummary.scoreOutOf10 >= 8.5 && (
        <div className="mx-auto mt-3 inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-4 py-1 text-xs font-extrabold text-amber-700 dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300">
          <Sparkles className="h-4 w-4 text-amber-500" />
          Xuất sắc! Đạt điểm cao từ bài làm trên giấy!
        </div>
      )}

      <div className="mx-auto mt-6 grid max-w-2xl grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl bg-indigo-50 p-4 dark:bg-indigo-950/40">
          <div className="text-2xl font-black text-indigo-600 dark:text-indigo-400">
            {gradingSummary.scoreOutOf10}
          </div>
          <div className="text-xs font-medium text-slate-500">Điểm hệ 10</div>
        </div>
        <div className="rounded-2xl bg-emerald-50 p-4 dark:bg-emerald-950/40">
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
            {gradingSummary.correct}/{gradingSummary.total}
          </div>
          <div className="text-xs font-medium text-slate-500">Câu đúng</div>
        </div>
        <div className="rounded-2xl bg-rose-50 p-4 dark:bg-rose-950/40">
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400">
            {gradingSummary.wrong}
          </div>
          <div className="text-xs font-medium text-slate-500">Câu sai</div>
        </div>
        <div className="rounded-2xl bg-slate-100 p-4 dark:bg-slate-800">
          <div className="text-2xl font-black text-slate-800 dark:text-white">
            {gradingSummary.blank}
          </div>
          <div className="text-xs font-medium text-slate-500">Bỏ trống</div>
        </div>
      </div>

      {(gradingSummary.hasTrueFalse || gradingSummary.hasShortAnswer) && (
        <p className="mt-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
          {gradingSummary.usesLinearTrueFalse ? 'Quy đổi tuyến tính: ' : 'Quy đổi GDPT 2025: '}
          <strong>
            {gradingSummary.totalEarnedWeight}/{gradingSummary.totalMaxWeight}
          </strong>{' '}
          trọng số
          {gradingSummary.mcqCount > 0 && (
            <>
              {' '}
              • Phần I đúng{' '}
              <strong>
                {gradingSummary.mcqCorrectCount}/{gradingSummary.mcqCount}
              </strong>{' '}
              câu
            </>
          )}
          {gradingSummary.hasTrueFalse && (
            <>
              {' '}
              • Phần II đúng{' '}
              <strong>
                {gradingSummary.tfMatchedSubCount}/{gradingSummary.tfTotalSubCount}
              </strong>{' '}
              ý Đ/S
            </>
          )}
          {gradingSummary.hasShortAnswer && (
            <>
              {' '}
              • Phần III đúng{' '}
              <strong>
                {gradingSummary.shortAnswerCorrectCount}/{gradingSummary.shortAnswerCount}
              </strong>{' '}
              câu trả lời ngắn
            </>
          )}
        </p>
      )}

      {!userId && (
        <div className="mx-auto mt-4 max-w-xl">
          <GuestNoticeBanner message="Bạn đang chấm ở chế độ khách. Đăng nhập để lưu kết quả OMR lên Cloud & đồng bộ Ngân hàng câu sai." />
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        {savingAttempt ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3.5 py-1.5 text-xs font-bold text-indigo-700 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Đang lưu vào Lịch sử &amp; Ngân hàng câu sai...
          </span>
        ) : attemptSaved ? (
          <>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
              <Check className="h-3.5 w-3.5" />
              {userId
                ? attemptMerged
                  ? 'Đã ghi đè lên lượt chấm OMR trước đó'
                  : attemptUpdated
                    ? 'Đã tự động cập nhật kết quả & Ngân hàng câu sai'
                    : 'Đã tự động lưu vào Lịch sử & Ngân hàng câu sai'
                : attemptMerged
                  ? 'Đã ghi đè lên lượt chấm OMR trước đó (lưu tạm)'
                  : attemptUpdated
                    ? 'Đã cập nhật tạm trong Lịch sử trình duyệt'
                    : 'Đã tự động lưu tạm vào Lịch sử trình duyệt'}
            </span>
            {mergeTargetAttemptId && (
              <button
                type="button"
                disabled={savingAttempt}
                onClick={onMergeIntoPreviousAttempt}
                className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/50"
              >
                Ghi đè lên lượt vừa chấm trước đó
              </button>
            )}
          </>
        ) : duplicateSkipped ? (
          <div className="mx-auto flex max-w-xl flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
            <span className="font-medium">
              Tờ phiếu này có cùng bộ đáp án vừa lưu gần đây — đã bỏ qua ghi trùng vào lịch sử.
            </span>
            <button
              type="button"
              disabled={savingAttempt}
              onClick={onForceSaveNewAttempt}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-bold text-amber-800 shadow-xs transition hover:bg-amber-100 disabled:opacity-60 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-900/40"
            >
              Vẫn lưu thành lượt mới
            </button>
          </div>
        ) : null}

        {saveError && (
          <p className="w-full text-xs font-semibold text-rose-600 dark:text-rose-400">
            {saveError}
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-wrap justify-center gap-3">
        {saveError && !attemptSaved && (
          <button
            type="button"
            disabled={savingAttempt}
            onClick={onRetrySaveAttempt}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-60"
          >
            {savingAttempt ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Thử lưu lại
          </button>
        )}

        <button
          type="button"
          onClick={onEditBubbles}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
        >
          Chỉnh sửa lại bài tô
        </button>

        {scanResult?.orientedCanvas && (
          <button
            type="button"
            onClick={onDownloadScannedJpg}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Download className="h-4 w-4" /> Tải ảnh phiếu (.jpg)
          </button>
        )}

        <button
          type="button"
          onClick={onScanNextSheetSameQuiz}
          className="hnue-cta-gloss hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-emerald-700"
        >
          <ScanLine className="h-4 w-4" /> Quét tờ tiếp theo (giữ nguyên mã đề)
        </button>

        <button
          type="button"
          onClick={onSwitchQuiz}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
        >
          <RotateCcw className="h-4 w-4" /> Đổi bộ đề khác
        </button>
      </div>

      {/* Lưu vào bảng tổng hợp phiên chấm nhiều tờ */}
      <div className="mx-auto mt-5 flex max-w-2xl flex-col gap-2 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-950/60">
        <input
          type="text"
          value={studentNameInput}
          onChange={(e) => onChangeStudentNameInput(e.target.value)}
          placeholder="Tên / Mã thí sinh (tùy chọn, VD: Nguyễn Văn A - 725101)"
          className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
        <button
          type="button"
          disabled={addedCurrentToSession}
          onClick={onAddCurrentToSession}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700 disabled:bg-emerald-600 disabled:opacity-90"
        >
          {addedCurrentToSession ? (
            <>
              <Check className="h-3.5 w-3.5" /> Đã lưu vào bảng phiên
            </>
          ) : (
            <>
              <UserPlus className="h-3.5 w-3.5" /> Lưu vào bảng phiên
            </>
          )}
        </button>
      </div>
    </div>

    {sessionResults.length > 0 && (
      <div className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              Bảng điểm phiên chấm ({sessionResults.length} tờ)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Gom nhiều tờ liên tiếp để xuất file Excel (.csv UTF-8).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onExportSessionCsv}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
            >
              <Download className="h-3.5 w-3.5" /> Xuất bảng điểm (.csv)
            </button>
            <button
              type="button"
              onClick={onClearSessionResults}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-400"
            >
              Xóa bảng
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                <th className="px-3 py-2 font-bold">#</th>
                <th className="px-3 py-2 font-bold">Thí sinh / Mã SV</th>
                <th className="px-3 py-2 font-bold">Bộ đề</th>
                <th className="px-3 py-2 font-bold">Điểm (10)</th>
                <th className="px-3 py-2 font-bold">Đúng / Sai / Trống</th>
                <th className="px-3 py-2 font-bold">Giờ chấm</th>
                <th className="px-3 py-2 text-right font-bold">Xóa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {sessionResults.map((row, idx) => (
                <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-3 py-2 font-mono text-slate-400">{idx + 1}</td>
                  <td className="px-3 py-2 font-bold text-slate-900 dark:text-white">
                    {row.studentName}
                  </td>
                  <td className="max-w-[200px] truncate px-3 py-2 text-slate-600 dark:text-slate-300">
                    {row.quizTitle}
                  </td>
                  <td className="px-3 py-2 font-mono font-extrabold text-indigo-600 dark:text-indigo-400">
                    {row.score10}
                  </td>
                  <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                    <span className="font-semibold text-emerald-600">{row.correct}</span> /{' '}
                    <span className="font-semibold text-rose-600">{row.wrong}</span> /{' '}
                    <span className="text-slate-400">{row.blank}</span>
                  </td>
                  <td className="px-3 py-2 font-mono text-slate-400">{row.timestamp}</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => onRemoveSessionRow(row.id)}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                      title="Xóa dòng này"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )}

    {/* Detailed Answer & Explanation Review */}
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
          Chi tiết đáp án &amp; giải thích ({gradedQuestions.length} câu)
        </h3>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeGradeFilter('all')}
            className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
              gradeFilter === 'all'
                ? 'bg-indigo-600 text-white'
                : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            Tất cả ({gradedQuestions.length})
          </button>
          <button
            type="button"
            onClick={() => onChangeGradeFilter('wrong')}
            className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
              gradeFilter === 'wrong'
                ? 'bg-rose-600 text-white'
                : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            Câu sai &amp; bỏ trống ({gradingSummary.wrong + gradingSummary.blank})
          </button>
        </div>
      </div>

      {gradedQuestions.map((q, idx) => {
        const qNum = idx + 1;
        const isTf = isTrueFalseQuestion(q);
        const isShort = isShortAnswerQuestion(q);
        const isMulti = isMultiSelectQuestion(q);
        const isDropdown = isDropdownMatchQuestion(q);
        const picked = answersByQuestionNumber[qNum] ?? null;
        const tfPicked = normalizeTrueFalseSelection(
          tfAnswersByQuestionNumber[qNum],
          q.options.length,
        );
        const saPicked = (shortAnswersByQuestionNumber[qNum] ?? '').trim();
        const multiPicked = multiAnswersByQuestionNumber[qNum] ?? [];
        const multiExpected = isMulti ? getNormalizedCorrectIndices(q) : [];
        const dropdownPickedMap = isDropdown ? resolveDropdownAnswersMap(q, qNum) : {};
        const dropdownItems = isDropdown ? getNormalizedMatchItems(q) : [];
        const evalResult = isTf
          ? evaluateQuestionResult(
              q,
              { tfSelected: tfPicked },
              { isEducationPsych: isEducationPsychQuiz },
            )
          : isShort
            ? evaluateQuestionResult(
                q,
                { shortAnswerText: saPicked || null },
                { isEducationPsych: isEducationPsychQuiz },
              )
            : isMulti
              ? evaluateQuestionResult(q, { selectedIndices: multiPicked })
              : isDropdown
                ? evaluateQuestionResult(q, { matchAnswers: dropdownPickedMap })
                : evaluateQuestionResult(q, { selectedIndex: picked });
        const isCorrect = evalResult.isFullyCorrect;
        const isPartialTf = isTf && !isCorrect && evalResult.matchedSubCount > 0;
        if (gradeFilter === 'wrong' && isCorrect) return null;

        const trimmedPassage = q.passage?.trim() || '';
        const prevPassage = idx > 0 ? gradedQuestions[idx - 1].passage?.trim() || '' : '';
        const showGroupPassage = Boolean(trimmedPassage) && trimmedPassage !== prevPassage;
        const passageRange = showGroupPassage
          ? getPassageRangeAtIndex(gradedQuestions, idx, trimmedPassage)
          : null;
        const tfExpected = isTf ? getNormalizedTrueFalseAnswers(q) : null;
        const saAccepted = isShort ? getNormalizedShortAnswers(q) : [];

        return (
          <React.Fragment key={q.id}>
            {showGroupPassage && passageRange && (
              <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-5 dark:border-indigo-900/60 dark:bg-indigo-950/20">
                <div className="cambridge-label mb-2 flex flex-wrap items-center gap-1.5 text-xs font-extrabold tracking-wide text-indigo-700 dark:text-indigo-300">
                  <BookOpen className="h-4 w-4" />
                  <span className="uppercase">Đoạn văn đọc hiểu</span>
                  <span className="font-semibold">
                    ({formatPassageScope(passageRange.startNum, passageRange.endNum, isCambridgeExam)})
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
                  : isPartialTf
                    ? 'border-amber-200 dark:border-amber-900/60'
                    : 'border-rose-200 dark:border-rose-900/60'
              }`}
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="cambridge-label inline-flex items-center gap-1.5 text-xs font-bold">
                    {isCorrect ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    ) : isPartialTf ? (
                      <AlertTriangle className="h-4 w-4 text-amber-500" />
                    ) : (
                      <XCircle className="h-4 w-4 text-rose-500" />
                    )}
                    Câu {qNum}
                  </span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {isTf
                      ? `Tô: ${formatTfSelectionBadge(tfPicked, isCambridgeExam, q.options.length)}`
                      : isShort
                        ? `Tô: ${saPicked || 'Bỏ trống'}`
                        : `Tô: ${picked !== null ? String.fromCharCode(65 + picked) : 'Bỏ trống'}`}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                      isCorrect
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : isPartialTf
                          ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                          : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                    }`}
                  >
                    {isTf
                      ? `Đúng ${evalResult.matchedSubCount}/${evalResult.totalSubCount} ý (+${evalResult.earnedWeight}/${evalResult.maxWeight}đ)`
                      : isShort
                        ? isCorrect
                          ? 'Chính xác'
                          : !saPicked
                            ? 'Bỏ trống'
                            : 'Chưa đúng'
                        : isCorrect
                          ? 'Chính xác'
                          : picked === null
                            ? 'Bỏ trống'
                            : 'Chưa đúng'}
                  </span>
                  {userId && (
                    <button
                      type="button"
                      onClick={() => onToggleReport(q.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800"
                    >
                      <AlertTriangle className="h-3 w-3" /> Báo lỗi
                    </button>
                  )}
                </div>
              </div>

              {reportingId === q.id && (
                <div className="mb-4 flex gap-2 rounded-xl bg-amber-50 p-3 dark:bg-amber-950/30">
                  <input
                    type="text"
                    value={reportReason}
                    onChange={(e) => onChangeReportReason(e.target.value)}
                    placeholder="Mô tả lỗi câu hỏi..."
                    className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => onSubmitReport(q.id)}
                    className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    Gửi
                  </button>
                </div>
              )}
              {reportSent[q.id] && (
                <div className="mb-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                  Đã gửi góp ý tới tác giả bộ đề!
                </div>
              )}

              <div className="cambridge-question-text mb-3 text-sm font-semibold text-slate-900 dark:text-white">
                <MathChemRenderer content={q.content} />
              </div>

              {isDropdown ? (
                <div className="space-y-2">
                  {dropdownItems.map((mItem, mIdx) => {
                    const userChoice = (dropdownPickedMap[String(mIdx)] ?? '').trim();
                    const itemRight = userChoice === mItem.answer;
                    return (
                      <div
                        key={mIdx}
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm ${
                          itemRight
                            ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800/70 dark:bg-emerald-950/30'
                            : 'border-rose-300 bg-rose-50/70 dark:border-rose-800/70 dark:bg-rose-950/30'
                        }`}
                      >
                        <div className="min-w-0 flex-1 font-medium text-slate-800 dark:text-slate-200">
                          <MathChemRenderer content={mItem.label} inline />
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5 text-xs font-bold">
                          <span
                            className={`rounded-md px-2 py-0.5 ${
                              itemRight ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                            }`}
                          >
                            {userChoice ? `Tô: ${userChoice}` : 'Bỏ trống'}
                          </span>
                          {!itemRight && (
                            <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-200">
                              Đáp án: {mItem.answer}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : isMulti ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {q.options.map((opt, optIdx) => {
                    const isRightOpt = multiExpected.includes(optIdx);
                    const isPicked = multiPicked.includes(optIdx);
                    let optCls =
                      'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400';
                    if (isRightOpt && isPicked) {
                      optCls =
                        'border-emerald-500 bg-emerald-50 font-semibold text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100';
                    } else if (isRightOpt && !isPicked) {
                      optCls =
                        'border-emerald-400 border-dashed bg-emerald-50/40 font-semibold text-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-200';
                    } else if (isPicked) {
                      optCls =
                        'border-rose-500 bg-rose-50 font-semibold text-rose-950 dark:bg-rose-950/40 dark:text-rose-100';
                    }
                    return (
                      <div
                        key={optIdx}
                        className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${optCls}`}
                      >
                        <span className="mt-0.5 font-mono text-xs font-extrabold">
                          {isPicked ? '☑' : '☐'}
                        </span>
                        <div className="min-w-0 flex-1">
                          <strong className="mr-1.5">{String.fromCharCode(65 + optIdx)}.</strong>
                          <MathChemRenderer content={opt} inline />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : isTf && tfExpected ? (
                <div className="space-y-2">
                  {q.options.map((opt, subIdx) => {
                    const userChoice = tfPicked[subIdx] ?? null;
                    const correctVal = tfExpected[subIdx];
                    const subRight = userChoice === correctVal;
                    const trueLabel = isCambridgeExam ? 'True' : 'Đúng';
                    const falseLabel = isCambridgeExam ? 'False' : 'Sai';

                    return (
                      <div
                        key={subIdx}
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm ${
                          subRight
                            ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800/70 dark:bg-emerald-950/30'
                            : 'border-rose-300 bg-rose-50/70 dark:border-rose-800/70 dark:bg-rose-950/30'
                        }`}
                      >
                        <div className="min-w-0 flex-1 leading-relaxed text-slate-800 dark:text-slate-200">
                          <strong className="mr-1.5">{getTrueFalseSubLabel(subIdx)})</strong>
                          <MathChemRenderer content={opt} inline />
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5 text-xs font-bold">
                          <span
                            className={`rounded-md px-2 py-0.5 ${
                              subRight ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                            }`}
                          >
                            {userChoice === null
                              ? 'Bỏ trống'
                              : `Tô: ${userChoice ? trueLabel : falseLabel}`}
                          </span>
                          {!subRight && (
                            <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-200">
                              Đáp án: {correctVal ? trueLabel : falseLabel}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : isShort ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  <div
                    className={`rounded-xl border p-3.5 text-sm ${
                      isCorrect
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100'
                        : 'border-rose-400 bg-rose-50 text-rose-950 dark:bg-rose-950/40 dark:text-rose-100'
                    }`}
                  >
                    <div className="text-[11px] font-bold uppercase opacity-75">
                      Đáp án đọc từ phiếu
                    </div>
                    <div className="mt-1 font-mono text-base font-extrabold">
                      {saPicked || 'Bỏ trống'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-emerald-400 bg-emerald-50/70 p-3.5 text-sm text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100">
                    <div className="text-[11px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                      Đáp án chuẩn
                    </div>
                    <div className="mt-1 font-mono text-base font-extrabold">
                      {formatShortAnswerKey(q, true)}
                    </div>
                    {saAccepted.length > 1 && (
                      <div className="mt-1 text-[11px] opacity-80">
                        Chấp nhận: {saAccepted.join(' | ')}
                      </div>
                    )}
                  </div>
                </div>
              ) : (() => {
                const optionsHaveVisual = hasVisualInQuestionOptions(q);
                const useThreeColGrid =
                  (optionsHaveVisual && q.options.length === 3) ||
                  (shouldLockOptionShuffle(q) && q.options.length === 3);
                return (
                <div className={`grid grid-cols-1 gap-2 ${useThreeColGrid ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                  {q.options.map((opt, optIdx) => {
                    const optImgUrl = getOptionImageUrl(q, optIdx);
                    const isRightOpt = optIdx === q.correct_index;
                    const isPicked = optIdx === picked;
                    let cls =
                      'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/50';
                    if (isRightOpt) {
                      cls =
                        'border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100';
                    } else if (isPicked) {
                      cls =
                        'border-rose-500 bg-rose-50 text-rose-950 dark:bg-rose-950/40 dark:text-rose-100';
                    }

                    if (optionsHaveVisual) {
                      return (
                        <div
                          key={optIdx}
                          className={`cambridge-option flex min-w-0 flex-col gap-1.5 rounded-xl border p-3 text-sm leading-relaxed ${cls}`}
                        >
                          <div>
                            <strong>{String.fromCharCode(65 + optIdx)}.</strong>
                          </div>
                          <div className="flex w-full flex-1 items-center justify-center">
                            <OptionVisualContent
                              content={opt}
                              imageUrl={optImgUrl}
                              alt={`Lựa chọn ${String.fromCharCode(65 + optIdx)}`}
                            />
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={optIdx}
                        className={`cambridge-option min-w-0 rounded-xl border p-3.5 text-sm leading-relaxed ${cls}`}
                      >
                        <strong className="mr-1.5">{String.fromCharCode(65 + optIdx)}.</strong>
                        <MathChemRenderer content={opt} inline />
                      </div>
                    );
                  })}
                </div>
                );
              })()}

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
