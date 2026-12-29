import React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  Bookmark,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Edit3,
  Flame,
  FlaskConical,
  Loader2,
  Play,
  Printer,
  QrCode,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Trophy,
} from 'lucide-react';
import { getCourseColor } from '../../lib/courseColors';
import { formatProfileAffiliation } from '../../lib/profile';
import { canQuizBeHyped } from '../../lib/quizHype';
import type { UserQuizProgress } from '../../lib/userQuizProgress';
import { QuizAttemptedBadge } from '../QuizAttemptedBadge';
import {
  OMR_MAX_QUESTIONS,
  OMR_MAX_SHORT_QUESTIONS,
  OMR_MAX_TF_QUESTIONS,
} from '../../lib/omrSpec';
import type { Attempt, Quiz, QuizRating } from '../../types/database';
import { parseQuizDescription } from '../../lib/quizReferenceNote';
import { MathChemRenderer } from '../MathChemRenderer';
import { QuizReferenceNoteBanner } from './QuizReferenceNoteBanner';
import { QuizDifficultyBadge } from '../QuizDifficultyBadge';
import { QuizArchivedBadge } from '../QuizArchivedBadge';
import { UserAvatar } from '../UserAvatar';
import { EquippedBadgePill } from '../EquippedBadgePill';
import { useLeaderboardRewards } from '../../lib/leaderboardRewards';
import { formatPresenceLabel, usePresence } from '../../lib/presence';
import { isAdminEmail } from '../../lib/admin';
import { useAuth } from '../../lib/auth';
import { GuestNoticeBanner } from '../GuestNoticeBanner';
import { QuizRatingSection } from '../QuizRatingSection';
import { formatDuration, type QuizDraft } from './quizUtils';

export interface OmrShortWarning {
  questionNumber: number;
  canonicalAnswer: string;
}

interface QuizIntroViewProps {
  quiz: Quiz;
  rawQuestionCount: number;
  userId?: string;
  userProgress?: UserQuizProgress | null;
  pendingDraft: QuizDraft | null;
  onDiscardDraft: () => void;
  onRestoreDraft: () => void;
  bookmarked: boolean;
  bookmarkBusy: boolean;
  onToggleBookmark: () => void;
  onToggleHype?: () => void;
  togglingHype?: boolean;
  onDeleteQuiz?: () => void;
  deletingQuiz?: boolean;
  printMenuRef: React.RefObject<HTMLDivElement | null>;
  showPrintMenu: boolean;
  onTogglePrintMenu: () => void;
  preparingPrint: boolean;
  printIncludeOmr: boolean;
  onChangePrintIncludeOmr: (checked: boolean) => void;
  onPrintExam: (withAnswers: boolean, omrOnly: boolean) => void;
  omrMcqCount: number;
  omrTfCount: number;
  omrShortCount: number;
  omrShortWarnings: OmrShortWarning[];
  copiedLink: boolean;
  onCopyShareLink: () => void;
  onOpenQrModal: () => void;
  openReportsCount: number;
  saveSyncWarning: string | null;
  onRequestStartMode: (mode: 'exam' | 'study') => void;
  onStartMistakes: () => void;
  wrongQuestionCount: number;
  ratings: QuizRating[];
  ratingAvg: number;
  hasUserAttempted: boolean;
  onRatingsChange: (ratings: QuizRating[]) => void;
  leaderboard: Attempt[];
}

export const QuizIntroView: React.FC<QuizIntroViewProps> = ({
  quiz,
  rawQuestionCount,
  userId,
  userProgress = null,
  pendingDraft,
  onDiscardDraft,
  onRestoreDraft,
  bookmarked,
  bookmarkBusy,
  onToggleBookmark,
  onToggleHype,
  togglingHype = false,
  onDeleteQuiz,
  deletingQuiz = false,
  printMenuRef,
  showPrintMenu,
  onTogglePrintMenu,
  preparingPrint,
  printIncludeOmr,
  onChangePrintIncludeOmr,
  onPrintExam,
  omrMcqCount,
  omrTfCount,
  omrShortCount,
  omrShortWarnings,
  copiedLink,
  onCopyShareLink,
  onOpenQrModal,
  openReportsCount,
  saveSyncWarning,
  onRequestStartMode,
  onStartMistakes,
  wrongQuestionCount,
  ratings,
  ratingAvg,
  hasUserAttempted,
  onRatingsChange,
  leaderboard,
}) => {
  const { user } = useAuth();
  const isAdmin = isAdminEmail(user?.email);
  const canAdminEdit = isAdmin && userId !== quiz.author_id;
  const rewards = useLeaderboardRewards(leaderboard.length > 0);
  const { canSeePresence, isUserOnline } = usePresence();
  const draftAnswered = pendingDraft
    ? new Set([
        ...Object.keys(pendingDraft.answers || {}),
        ...Object.entries(pendingDraft.tfAnswers || {})
          .filter(([, vals]) => Array.isArray(vals) && vals.some((v) => v !== null))
          .map(([id]) => id),
        ...Object.entries(pendingDraft.shortAnswers || {})
          .filter(([, val]) => Boolean(String(val ?? '').trim()))
          .map(([id]) => id),
        ...Object.entries(pendingDraft.multiSelectAnswers || {})
          .filter(([, vals]) => Array.isArray(vals) && vals.length > 0)
          .map(([id]) => id),
        ...Object.entries(pendingDraft.dropdownMatchAnswers || {})
          .filter(([, vals]) => Array.isArray(vals) && vals.some((v) => Boolean(String(v ?? '').trim())))
          .map(([id]) => id),
      ]).size
    : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 print:hidden sm:px-6">
      {pendingDraft && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="space-y-0.5">
            <div className="font-bold">
              Phát hiện bài làm dở chưa nộp (
              {pendingDraft.mode === 'exam'
                ? 'Thi thử'
                : pendingDraft.mode === 'study'
                  ? 'Ôn tập'
                  : 'Ôn câu sai'}
              )
            </div>
            <p className="text-xs text-amber-800 dark:text-amber-300">
              Đã chọn {draftAnswered}/{pendingDraft.questionOrders.length} câu
              {pendingDraft.mode === 'exam' ? ` • Còn ${formatDuration(pendingDraft.secondsLeft)}` : ''}.
              Lưu tự động lúc {new Date(pendingDraft.savedAt).toLocaleTimeString('vi-VN')}.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onDiscardDraft}
              className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
            >
              Xóa nháp
            </button>
            <button
              type="button"
              onClick={onRestoreDraft}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-white hover:bg-amber-600"
            >
              <Play className="h-3.5 w-3.5" /> Khôi phục làm tiếp
            </button>
          </div>
        </div>
      )}

      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {quiz.course && (
                <span
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                    getCourseColor(quiz.course.code, quiz.course.category).badge
                  }`}
                >
                  {quiz.course.code} — {quiz.course.name}
                </span>
              )}
              <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                Mã chia sẻ: {quiz.share_code}
              </span>
              <QuizDifficultyBadge difficulty={quiz.difficulty} />
              <span
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold ${
                  quiz.purpose === 'learn_new'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300'
                }`}
              >
                {quiz.purpose === 'learn_new' ? '🌱 Học bài mới' : '📝 Kiểm tra'}
              </span>
              {quiz.language === 'en' && (
                <span
                  title="Bộ đề Tiếng Anh học thuật (hệ K / EMI)"
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300"
                >
                  🌐 EN • Tiếng Anh
                </span>
              )}
              <QuizArchivedBadge isArchived={quiz.is_archived} />
              {userProgress && userProgress.userAttempts > 0 ? (
                <span className="inline-flex items-center gap-1.5">
                  <QuizAttemptedBadge progress={userProgress} />
                  <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {userProgress.userAttempts} lượt của bạn
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-400">
                  Chưa làm lần nào
                </span>
              )}
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white sm:text-3xl">
              {quiz.title}
            </h1>
            {quiz.is_archived && (
              <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-300/80 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                <Archive className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  Bộ đề này biên soạn theo cấu trúc/form cũ, phù hợp để ôn luyện kiến thức tham khảo.
                </span>
              </div>
            )}
            {(() => {
              const { cleanDescription, referenceNote } = parseQuizDescription(quiz.description);
              return (
                <>
                  {cleanDescription && (
                    <div className="text-sm text-slate-600 dark:text-slate-300">
                      <MathChemRenderer content={cleanDescription} />
                    </div>
                  )}
                  {referenceNote && (
                    <QuizReferenceNoteBanner
                      referenceNote={referenceNote}
                      collapsible={false}
                      className="mt-2"
                    />
                  )}
                </>
              );
            })()}
            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Số câu: <strong className="text-slate-800 dark:text-slate-200">{rawQuestionCount}</strong>
              </span>
              <span>
                Thời gian: <strong className="text-slate-800 dark:text-slate-200">{quiz.time_limit_minutes} phút</strong>
              </span>
              <span>
                Lượt làm: <strong className="text-slate-800 dark:text-slate-200">{(quiz.attempt_count ?? 0).toLocaleString('vi-VN')}</strong>
              </span>
              <span>
                Biên soạn:{' '}
                {quiz.is_official ? (
                  <strong className="text-slate-800 dark:text-slate-200">Khoa Hóa học HNUE</strong>
                ) : quiz.author_id ? (
                  (() => {
                    const authorOnline = isUserOnline(
                      quiz.author_id,
                      quiz.author?.show_active_status,
                      quiz.author?.last_seen_at,
                    );
                    const authorPresence = formatPresenceLabel(
                      authorOnline,
                      quiz.author?.last_seen_at,
                      canSeePresence && quiz.author?.show_active_status !== false,
                    );
                    return (
                      <Link
                        to={`/user/${quiz.author_id}`}
                        className="inline-flex items-center gap-1.5 align-middle font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        <UserAvatar
                          src={quiz.author?.avatar_url}
                          name={quiz.author?.full_name || 'Thành viên'}
                          size="xs"
                          isOnline={authorOnline}
                          offlineBadge={authorPresence?.shortBadge ?? null}
                        />
                        <span>{quiz.author?.full_name || 'Thành viên'}</span>
                      </Link>
                    );
                  })()
                ) : (
                  <strong className="text-slate-800 dark:text-slate-200">Thành viên</strong>
                )}
              </span>
              {ratings.length > 0 && (
                <span className="inline-flex items-center gap-1 font-bold text-amber-600 dark:text-amber-400">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                  {ratingAvg.toFixed(1)} ({ratings.length})
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={bookmarkBusy}
              onClick={onToggleBookmark}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition disabled:opacity-60 ${
                bookmarked
                  ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <Bookmark className={`h-4 w-4 ${bookmarked ? 'fill-amber-500 text-amber-500' : ''}`} />
              {bookmarked ? 'Đã lưu' : 'Lưu đề'}
            </button>

            <div className="relative" ref={printMenuRef}>
              <button
                type="button"
                disabled={rawQuestionCount === 0 || preparingPrint}
                onClick={onTogglePrintMenu}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {preparingPrint ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Printer className="h-4 w-4" />
                )}
                {preparingPrint ? 'Đang tải font in...' : 'In / Xuất PDF'}
                {!preparingPrint && <ChevronDown className="h-3.5 w-3.5 opacity-70" />}
              </button>

              {showPrintMenu && (
                <div className="absolute right-0 z-30 mt-2 w-76 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                  <label className="mb-1.5 flex cursor-pointer items-center gap-2 rounded-xl border border-indigo-200/70 bg-indigo-50/60 px-3 py-2 text-xs font-semibold text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200">
                    <input
                      type="checkbox"
                      checked={printIncludeOmr}
                      onChange={(e) => onChangePrintIncludeOmr(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-indigo-400 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>In kèm Phiếu tô OMR (trang riêng)</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => onPrintExam(false, false)}
                    className="flex w-full flex-col rounded-xl px-3 py-2 text-left transition hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                  >
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      Chỉ đề thi {printIncludeOmr ? '+ Phiếu OMR' : ''}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Form đề chuẩn giấy A4 để tự làm hoặc phát cho lớp
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onPrintExam(true, false)}
                    className="mt-1 flex w-full flex-col rounded-xl px-3 py-2 text-left transition hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                  >
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      Đề kèm đáp án &amp; giải thích {printIncludeOmr ? '+ OMR' : ''}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Ngắt trang riêng bảng đáp án và lời giải ở cuối
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onPrintExam(false, true)}
                    className="mt-1 flex w-full flex-col rounded-xl border border-emerald-200/70 bg-emerald-50/50 px-3 py-2 text-left transition hover:bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:hover:bg-emerald-950/40"
                  >
                    <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                      Chỉ 1 tờ Phiếu tô OMR (Times New Roman)
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      In riêng phiếu tô trắc nghiệm gắn QR đề để quét chấm điểm
                      {omrMcqCount + omrTfCount + omrShortCount < rawQuestionCount
                        ? ` (tối đa ${OMR_MAX_QUESTIONS} MCQ + ${OMR_MAX_TF_QUESTIONS} Đ/S + ${OMR_MAX_SHORT_QUESTIONS} TLN)`
                        : ''}
                    </span>
                  </button>
                  {omrShortWarnings.length > 0 && (
                    <div className="mt-2 rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-2 text-[10.5px] leading-relaxed text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                      <strong className="inline-flex items-center gap-1">
                        <AlertTriangle className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
                        Lưu ý Phần III OMR ({omrShortWarnings.length} câu):
                      </strong>{' '}
                      {omrShortWarnings
                        .slice(0, 3)
                        .map((w) => `Câu ${w.questionNumber} (${w.canonicalAnswer})`)
                        .join(', ')}
                      {omrShortWarnings.length > 3 ? '…' : ''} vượt quá 4 ký tự hoặc chứa ký tự ngoài {'{0..9, -, ,}'}.
                    </div>
                  )}
                  <div className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-[10px] leading-relaxed text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                    Mẹo: Bỏ chọn <strong>Headers and footers</strong> trong hộp thoại in trình duyệt để PDF không dính link URL.
                  </div>
                </div>
              )}
            </div>

            <Link
              to={`/omr/${quiz.id}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70"
            >
              <ScanLine className="h-4 w-4" />
              Quét phiếu OMR
            </Link>

            <button
              type="button"
              onClick={onCopyShareLink}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:hover:bg-slate-800"
            >
              {copiedLink ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
              {copiedLink ? 'Đã copy link đề!' : 'Chia sẻ cho lớp'}
            </button>
            <button
              type="button"
              onClick={onOpenQrModal}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <QrCode className="h-4 w-4" />
              QR Code
            </button>
            <Link
              to={`/create?clone=${quiz.id}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Copy className="h-4 w-4" />
              Nhân bản đề
            </Link>
            {(userId === quiz.author_id || isAdmin) && canQuizBeHyped(quiz) && onToggleHype && (
              <button
                type="button"
                disabled={togglingHype}
                onClick={onToggleHype}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition disabled:opacity-60 ${
                  quiz.is_author_featured
                    ? 'border-orange-400 bg-gradient-to-r from-amber-50 to-orange-100 text-orange-700 hover:from-amber-100 hover:to-orange-200 dark:border-orange-700 dark:from-amber-950/70 dark:to-orange-950/70 dark:text-orange-300'
                    : 'border-slate-300 bg-white text-slate-700 hover:border-orange-300 hover:bg-orange-50/70 hover:text-orange-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:border-orange-800 dark:hover:bg-orange-950/40 dark:hover:text-orange-300'
                }`}
              >
                {togglingHype ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Flame
                    className={`h-4 w-4 ${quiz.is_author_featured ? 'fill-orange-500 text-orange-500' : ''}`}
                  />
                )}
                {quiz.is_author_featured ? 'Đang Hype ✓' : 'Hype / Tâm đắc'}
              </button>
            )}
            {(userId === quiz.author_id || canAdminEdit) && (
              <>
                <Link
                  to={`/edit/${quiz.id}`}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                    canAdminEdit
                      ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200'
                      : 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-300'
                  }`}
                >
                  {canAdminEdit ? (
                    <ShieldCheck className="h-4 w-4" />
                  ) : (
                    <Edit3 className="h-4 w-4" />
                  )}
                  {canAdminEdit ? 'Sửa (Admin)' : 'Sửa đề'}{' '}
                  {openReportsCount > 0 ? `(${openReportsCount} góp ý)` : ''}
                </Link>
                {onDeleteQuiz && (
                  <button
                    type="button"
                    disabled={deletingQuiz}
                    onClick={onDeleteQuiz}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-60 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70"
                  >
                    {deletingQuiz ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                    {canAdminEdit ? 'Xóa (Admin)' : 'Xóa đề'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {saveSyncWarning && (
          <div className="mx-auto mt-4 max-w-lg rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
            {saveSyncWarning}
          </div>
        )}

        {!userId && (
          <div className="mt-5">
            <GuestNoticeBanner message="Khách có thể bấm Thi thử hoặc Ôn luyện miễn phí ngay mà không cần tài khoản." />
          </div>
        )}

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <button
            type="button"
            disabled={rawQuestionCount === 0}
            onClick={() => onRequestStartMode('exam')}
            className="group flex flex-col justify-between rounded-2xl border-2 border-indigo-500/30 bg-indigo-50/50 p-5 text-left transition hover:border-indigo-500 hover:bg-indigo-50 dark:bg-indigo-950/20 dark:hover:bg-indigo-950/40"
          >
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl bg-indigo-600 p-2.5 text-white">
                  <Clock className="h-5 w-5" />
                </div>
                {pendingDraft?.mode === 'exam' && (
                  <span className="rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-300">
                    Có nháp {draftAnswered}/{pendingDraft.questionOrders.length} câu
                  </span>
                )}
              </div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Thi thử (Exam Mode)
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Đếm ngược {quiz.time_limit_minutes} phút, trộn câu hỏi & đáp án, nộp bài mới chấm
                điểm thang 10 và lưu bảng xếp hạng.
              </p>
            </div>
            <span className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-indigo-600 dark:text-indigo-400">
              <Play className="h-3.5 w-3.5" /> Bắt đầu thi thử
            </span>
          </button>

          <button
            type="button"
            disabled={rawQuestionCount === 0}
            onClick={() => onRequestStartMode('study')}
            className="group flex flex-col justify-between rounded-2xl border-2 border-emerald-500/30 bg-emerald-50/50 p-5 text-left transition hover:border-emerald-500 hover:bg-emerald-50 dark:bg-emerald-950/20 dark:hover:bg-emerald-950/40"
          >
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl bg-emerald-600 p-2.5 text-white">
                  <Sparkles className="h-5 w-5" />
                </div>
                {pendingDraft?.mode === 'study' && (
                  <span className="rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-300">
                    Có nháp {draftAnswered}/{pendingDraft.questionOrders.length} câu
                  </span>
                )}
              </div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Ôn luyện (Study Mode)
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Không giới hạn thời gian • Xem đáp án &amp; giải thích tức thì sau mỗi câu.
              </p>
            </div>
            <span className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
              <FlaskConical className="h-3.5 w-3.5" /> Vào ôn tập ngay
            </span>
          </button>

          <button
            type="button"
            disabled={wrongQuestionCount === 0}
            onClick={onStartMistakes}
            className="group flex flex-col justify-between rounded-2xl border-2 border-amber-500/30 bg-amber-50/50 p-5 text-left transition hover:border-amber-500 disabled:cursor-not-allowed disabled:opacity-55 dark:bg-amber-950/20"
          >
            <div>
              <div className="mb-3 inline-flex rounded-xl bg-amber-500 p-2.5 text-white">
                <RotateCcw className="h-5 w-5" />
              </div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Cày lại câu sai ({wrongQuestionCount} câu)
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {wrongQuestionCount > 0
                  ? userId
                    ? 'Lọc riêng những câu bạn từng làm sai trong đề này để ôn kỹ trước giờ thi.'
                    : 'Lọc riêng những câu bạn từng làm sai trên trình duyệt này (Đăng nhập để đồng bộ Cloud).'
                  : userId
                    ? 'Bạn chưa có câu sai nào tồn đọng trong bộ đề này!'
                    : 'Chưa có câu sai nào được lưu trên trình duyệt này.'}
              </p>
            </div>
            <span className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-amber-600 dark:text-amber-400">
              <Play className="h-3.5 w-3.5" /> Luyện câu sai
            </span>
          </button>
        </div>
      </div>

      {/* Quiz Ratings */}
      <QuizRatingSection
        quizId={quiz.id}
        userId={userId}
        hasAttempted={hasUserAttempted}
        ratings={ratings}
        onRatingsChange={onRatingsChange}
      />

      {/* Leaderboard */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900 dark:text-white">
            <Trophy className="h-5 w-5 text-amber-500" /> Bảng Xếp Hạng Lớp Học
          </h2>
          <span className="text-xs text-slate-400">
            Top 15 • Chỉ vinh danh lượt làm đạt từ 4.00 điểm trở lên
          </span>
        </div>

        {leaderboard.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            Chưa có lượt làm bài nào đạt từ 4.00 điểm trở lên. Hãy thử sức để ghi danh lên bảng vàng!
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
                  <th className="py-2.5 pr-3">#</th>
                  <th className="py-2.5 pr-3">Thành viên</th>
                  <th className="py-2.5 pr-3">Lớp / Trường</th>
                  <th className="py-2.5 pr-3">Điểm (hệ 10)</th>
                  <th className="py-2.5 pr-3">Số câu đúng</th>
                  <th className="py-2.5 pr-3">Thời gian</th>
                  <th className="py-2.5">Chuyển tab</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {leaderboard.map((row, idx) => {
                  const reward = rewards?.rewardsByUser[row.user_id];
                  return (
                  <tr key={row.id} className="text-xs sm:text-sm">
                    <td className="py-3 pr-3 font-bold">
                      {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : idx + 1}
                    </td>
                    <td className="py-3 pr-3 font-semibold text-slate-900 dark:text-white">
                      <Link
                        to={`/user/${row.profile?.id || row.user_id}`}
                        className="inline-flex flex-wrap items-center gap-2 hover:text-indigo-600 hover:underline dark:hover:text-indigo-400"
                      >
                        {(() => {
                          const rowUid = row.profile?.id || row.user_id;
                          const rowOnline = isUserOnline(
                            rowUid,
                            row.profile?.show_active_status,
                            row.profile?.last_seen_at,
                          );
                          const rowPresence = formatPresenceLabel(
                            rowOnline,
                            row.profile?.last_seen_at,
                            canSeePresence && row.profile?.show_active_status !== false,
                          );
                          return (
                            <UserAvatar
                              src={row.profile?.avatar_url}
                              name={row.profile?.full_name || 'Thành viên'}
                              size="xs"
                              rankFrame={reward?.frame ?? null}
                              isOnline={rowOnline}
                              offlineBadge={rowPresence?.shortBadge ?? null}
                            />
                          );
                        })()}
                        <span>{row.profile?.full_name || 'Thành viên'}</span>
                        {reward?.titleBadge && (
                          <span className="rounded-full border border-amber-300/80 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/50 dark:text-amber-300">
                            {reward.titleBadge}
                          </span>
                        )}
                        <EquippedBadgePill badgeId={row.profile?.equipped_badge_id} compact />
                      </Link>
                    </td>
                    <td className="py-3 pr-3 text-slate-500">
                      {formatProfileAffiliation(row.profile) || '—'}
                    </td>
                    <td className="py-3 pr-3 font-extrabold text-indigo-600 dark:text-indigo-400">
                      {Number(row.score).toFixed(2)}
                    </td>
                    <td className="py-3 pr-3 text-slate-600 dark:text-slate-300">
                      {row.correct_count}/{row.total_questions}
                    </td>
                    <td className="py-3 pr-3 text-slate-500">{formatDuration(row.duration_seconds)}</td>
                    <td className="py-3">
                      {row.mode !== 'exam' ? (
                        <span className="text-xs text-slate-400">—</span>
                      ) : (row.tab_switch_count ?? 0) > 0 ? (
                        <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                          {row.tab_switch_count} lần
                        </span>
                      ) : (
                        <span className="text-xs text-emerald-600 dark:text-emerald-400">0 lần</span>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
