import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import {
  Atom,
  Bookmark,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  Flame,
  FlaskConical,
  Loader2,
  Lock,
  MoreHorizontal,
  Printer,
  QrCode,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Star,
  Swords,
  Tag,
  Trash2,
  Users,
} from 'lucide-react';
import { getCourseColor } from '../lib/courseColors';
import { isAdminEmail } from '../lib/admin';
import { useAuth } from '../lib/auth';
import { cfArena } from '../lib/cfDataApi';
import { formatShortSchoolName } from '../lib/courses';
import { formatVnd } from '../lib/donations';
import { canQuizBeHyped } from '../lib/quizHype';
import { playPop } from '../lib/sfx';
import { formatGradeLevelLabel } from '../lib/studyTrack';
import { parseQuizDescription } from '../lib/quizReferenceNote';
import type { UserQuizProgress } from '../lib/userQuizProgress';
import type { Quiz } from '../types/database';
import { CourseArtwork } from './CourseArtwork';
import { GlassCardSkeleton } from './GlassCardSkeleton';
import { MathChemRenderer } from './MathChemRenderer';
import { QuizArchivedBadge } from './QuizArchivedBadge';
import { UserAvatar } from './UserAvatar';
import { QuizAttemptedBadge } from './QuizAttemptedBadge';
import { QuizDifficultyBadge } from './QuizDifficultyBadge';

export interface QuizCardItem extends Quiz {
  total_weight?: number;
}

export interface PaidCollectionCardInfo {
  id: string;
  title: string;
  price_vnd: number;
  isPreview: boolean;
  isUnlocked: boolean;
  ownerCount?: number;
}

interface QuizCardProps {
  quiz: QuizCardItem;
  progress?: UserQuizProgress;
  isBookmarked: boolean;
  onToggleBookmark: (quizId: string) => void;
  isAuthor?: boolean;
  isCopied?: boolean;
  onCopyShareLink?: (quiz: Quiz) => void;
  onOpenQr?: (quiz: Quiz) => void;
  onDelete?: (quizId: string) => void;
  onToggleHype?: (quiz: Quiz) => void;
  togglingHype?: boolean;
  showOfficialAuthor?: boolean;
  paidCollectionInfo?: PaidCollectionCardInfo;
  onOpenUnlockCollection?: (collectionId: string) => void;
  liveLearnerCount?: number;
  staggerIndex?: number;
}

export const QuizCard: React.FC<QuizCardProps> = ({
  quiz,
  progress,
  isBookmarked,
  onToggleBookmark,
  isAuthor = false,
  isCopied = false,
  onCopyShareLink,
  onOpenQr,
  onDelete,
  onToggleHype,
  togglingHype = false,
  showOfficialAuthor = true,
  paidCollectionInfo,
  onOpenUnlockCollection,
  liveLearnerCount,
  staggerIndex,
}) => {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const isAdmin = isAdminEmail(user?.email);
  const isOwnQuiz = isAuthor || (Boolean(user?.id) && quiz.author_id === user?.id);
  const canAdminEdit = isAdmin && !isOwnQuiz;
  const hasDoneQuiz = Boolean(progress?.userAttempts);
  const shortSchool = formatShortSchoolName(quiz.course?.school);
  const gradeLabel = formatGradeLevelLabel(quiz.grade_level, true);
  const { cleanDescription } = parseQuizDescription(quiz.description);
  const isFeatured = Boolean(quiz.is_author_featured && !quiz.is_archived);
  const canHype = canQuizBeHyped(quiz);
  const hasPaidCollection = Boolean(paidCollectionInfo && paidCollectionInfo.price_vnd > 0);
  const isPaidLocked = Boolean(
    hasPaidCollection &&
      !paidCollectionInfo!.isUnlocked &&
      !paidCollectionInfo!.isPreview &&
      !isAdmin &&
      !isOwnQuiz,
  );

  const [copiedCode, setCopiedCode] = useState(false);
  const [hypePulsing, setHypePulsing] = useState(false);
  const [startingArena, setStartingArena] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  const hasSecondaryActions = Boolean(
    onCopyShareLink || onOpenQr || onDelete || true,
  );

  useEffect(() => {
    if (!moreOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        (moreBtnRef.current && moreBtnRef.current.contains(target)) ||
        (moreMenuRef.current && moreMenuRef.current.contains(target))
      ) {
        return;
      }
      setMoreOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    const handleScrollOrResize = () => setMoreOpen(false);
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [moreOpen]);

  const handleToggleMoreMenu = () => {
    playPop();
    if (moreOpen) {
      setMoreOpen(false);
      return;
    }
    const btn = moreBtnRef.current;
    if (btn) {
      const rect = btn.getBoundingClientRect();
      const estimatedMenuHeight = 200;
      const menuWidth = 192;
      const openUp = rect.bottom + estimatedMenuHeight > window.innerHeight - 16;
      const top = openUp ? rect.top - 8 : rect.bottom + 8;
      const left = Math.max(
        12,
        Math.min(rect.left, window.innerWidth - menuWidth - 12),
      );
      setMenuPos({ top, left, openUp });
    }
    setMoreOpen(true);
  };

  const canStartArena =
    !isPaidLocked &&
    !quiz.is_archived &&
    quiz.visibility === 'public' &&
    Number(quiz.question_count ?? 0) >= 3;

  const handleCreateArenaFromCard = async () => {
    if (startingArena) return;
    setMoreOpen(false);
    if (!user?.id) {
      navigate(`/login?redirect=${encodeURIComponent(`/arena?createQuizId=${quiz.id}`)}`);
      return;
    }
    setStartingArena(true);
    try {
      const res = await cfArena.createRoom({ quizId: quiz.id, mode: 'kahoot' });
      navigate(`/arena/${res.roomCode}`);
    } catch {
      navigate(`/arena?createQuizId=${quiz.id}`);
    } finally {
      setStartingArena(false);
    }
  };

  const ambientGlowStyle =
    hasPaidCollection || isFeatured
      ? {
          backgroundImage:
            'radial-gradient(circle at 92% 8%, rgba(245, 158, 11, 0.14), transparent 56%)',
        }
      : hasDoneQuiz
        ? {
            backgroundImage:
              'radial-gradient(circle at 92% 8%, rgba(16, 185, 129, 0.14), transparent 56%)',
          }
        : {
            backgroundImage:
              'radial-gradient(circle at 92% 8%, rgba(99, 102, 241, 0.1), transparent 56%)',
          };

  const staggerStyle =
    staggerIndex !== undefined
      ? ({ '--stagger-i': staggerIndex } as React.CSSProperties)
      : undefined;

  const handleCopyShareCode = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!quiz.share_code) return;
    void navigator.clipboard?.writeText(quiz.share_code).then(() => {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1500);
    });
  };

  return (
    <div
      style={staggerStyle}
      className={`hnue-glass-card hnue-spotlight-card ${staggerIndex !== undefined ? 'hnue-stagger-in' : ''} flex h-full min-w-0 flex-col justify-between rounded-2xl border p-5 ${
        isFeatured
          ? 'border-rose-400/90 bg-gradient-to-b from-rose-50/60 via-white/90 to-white/85 ring-2 ring-rose-300/75 dark:border-orange-500/80 dark:bg-slate-900/85 dark:bg-none dark:ring-orange-700/50 love:border-pink-500 love:ring-pink-300/80'
          : hasDoneQuiz
            ? 'border-emerald-300/85 bg-gradient-to-b from-emerald-50/50 via-white/90 to-white/85 dark:border-emerald-800/70 dark:bg-slate-900/85 dark:bg-none'
            : 'border-slate-200/85 bg-white/85 dark:border-white/10 dark:bg-slate-900/80'
      }`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-2xl"
        style={ambientGlowStyle}
      />
      <div className="relative z-10 flex-1">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span
              className={`rounded-lg px-2.5 py-0.5 text-[11px] font-semibold ${
                getCourseColor(quiz.course?.code, quiz.course?.category).badge
              }`}
            >
              {quiz.course?.name || 'Học phần chung'}
            </span>
            {shortSchool && (
              <span className="max-w-[140px] truncate rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-300">
                {shortSchool}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {isFeatured && (
              <span
                title="Đề tâm đắc do tác giả Hype trong học phần này"
                className="inline-flex items-center gap-0.5 rounded-lg border border-orange-300/80 bg-gradient-to-r from-amber-50 to-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-700 dark:border-orange-700/70 dark:from-amber-950/60 dark:to-orange-950/60 dark:text-orange-300 love:border-pink-300 love:from-pink-50 love:to-amber-50 love:text-pink-700"
              >
                🔥 Tâm đắc
              </span>
            )}
            <button
              type="button"
              onClick={handleCopyShareCode}
              title={copiedCode ? 'Đã sao chép mã đề!' : 'Bấm để sao chép mã đề'}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums transition ${
                copiedCode
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                  : 'border-slate-200/80 bg-slate-100/70 text-slate-600 hover:bg-slate-200/75 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'
              }`}
            >
              {copiedCode ? (
                <>
                  <Check className="h-3 w-3 shrink-0" />
                  <span>Đã chép</span>
                </>
              ) : (
                <span>{quiz.share_code}</span>
              )}
            </button>
            <QuizDifficultyBadge difficulty={quiz.difficulty} />
            <span className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200/80 bg-slate-100/65 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
              {quiz.purpose === 'learn_new' ? '🌱 Học bài mới' : '📝 Kiểm tra'}
            </span>
            {quiz.language === 'en' && (
              <span
                title="Bộ đề Tiếng Anh học thuật (hệ K / EMI)"
                className="inline-flex items-center gap-0.5 rounded-lg border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300"
              >
                🌐 EN
              </span>
            )}
            {gradeLabel && (
              <span
                title="Khối lớp / Phạm vi chương trình GDPT 2018"
                className="inline-flex items-center rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300"
              >
                {gradeLabel}
              </span>
            )}
            <QuizArchivedBadge isArchived={quiz.is_archived} />
            {quiz.visibility === 'private' && (
              <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                Riêng tư
              </span>
            )}
            {hasPaidCollection && paidCollectionInfo && (
              isPaidLocked ? (
                <span
                  title={`Thuộc tuyển tập trả phí: ${paidCollectionInfo.title}`}
                  className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-amber-500 to-rose-500 px-2.5 py-0.5 text-[11px] font-black text-white shadow-sm"
                >
                  <Tag className="h-3 w-3 shrink-0" />
                  Tuyển tập • {formatVnd(paidCollectionInfo.price_vnd)}
                </span>
              ) : paidCollectionInfo.isUnlocked ? (
                <span
                  title={`Đã mở khóa trọn bộ tuyển tập: ${paidCollectionInfo.title}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300"
                >
                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                  Đã mở khóa
                </span>
              ) : paidCollectionInfo.isPreview ? (
                <span
                  title={`Đề xem thử miễn phí trong tuyển tập: ${paidCollectionInfo.title}`}
                  className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-amber-500/90 to-rose-500/90 px-2.5 py-0.5 text-[11px] font-black text-white shadow-xs"
                >
                  <Sparkles className="h-3 w-3 shrink-0" />
                  Làm thử • Trọn bộ {formatVnd(paidCollectionInfo.price_vnd)}
                </span>
              ) : null
            )}
          </div>
        </div>

        <div className="flex items-start gap-3">
          <CourseArtwork
            code={quiz.course?.code}
            category={quiz.course?.category}
            name={quiz.course?.name}
            size="sm"
            className="mt-0.5"
          />
          <div className="min-w-0 flex-1">
            {isPaidLocked && paidCollectionInfo ? (
              <button
                type="button"
                onClick={() => {
                  playPop();
                  if (onOpenUnlockCollection) {
                    onOpenUnlockCollection(paidCollectionInfo.id);
                  } else {
                    navigate(`/courses?tab=collections&collection=${paidCollectionInfo.id}`);
                  }
                }}
                className="block w-full text-left"
              >
                <h3 className="text-base font-bold leading-snug text-slate-900 transition-colors hover:text-indigo-600 dark:text-white dark:hover:text-indigo-400">
                  {quiz.title}
                </h3>
              </button>
            ) : (
              <Link to={`/quiz/${quiz.id}`} className="block">
                <h3 className="text-base font-bold leading-snug text-slate-900 transition-colors hover:text-indigo-600 dark:text-white dark:hover:text-indigo-400">
                  {quiz.title}
                </h3>
              </Link>
            )}
            {cleanDescription && (
              <div className="mt-1.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                <MathChemRenderer content={cleanDescription} />
              </div>
            )}
          </div>
        </div>

        {(showOfficialAuthor || (!quiz.is_official && quiz.author_id)) && (
          <div className="mt-3 flex min-w-0 items-center gap-1.5 text-[11px] text-slate-400">
            {(() => {
              const isSelfAuthor = Boolean(user?.id && quiz.author_id === user.id);
              const officialName = 'Khoa Hóa học HNUE';
              const authorName = quiz.is_official
                ? officialName
                : quiz.author?.full_name?.trim() || 'Thành viên';
              const avatarSrc =
                quiz.author?.avatar_url || (isSelfAuthor ? profile?.avatar_url : null);
              return (
                <>
                  <UserAvatar src={avatarSrc} name={authorName} size="xs" />
                  {quiz.is_official ? (
                    <span className="truncate font-semibold text-slate-600 dark:text-slate-300">
                      {officialName}
                    </span>
                  ) : quiz.author_id ? (
                    <Link
                      to={`/user/${quiz.author_id}`}
                      className="truncate font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      {authorName}
                    </Link>
                  ) : (
                    <span className="truncate font-medium text-slate-600 dark:text-slate-300">
                      Thành viên
                    </span>
                  )}
                </>
              );
            })()}
          </div>
        )}
      </div>

      <div className="relative z-10 mt-4 space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <Atom className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
            {quiz.question_count ?? 0} câu
            {typeof quiz.total_weight === 'number' &&
              quiz.total_weight > (quiz.question_count ?? 0) && (
                <span className="text-[11px] text-slate-400">
                  ({quiz.total_weight} trọng số)
                </span>
              )}
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <Clock className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
            {quiz.time_limit_minutes}p
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <Users className="h-3.5 w-3.5 shrink-0 text-sky-500" />
            {(quiz.attempt_count ?? 0).toLocaleString('vi-VN')} lượt làm
          </span>
          {typeof liveLearnerCount === 'number' && liveLearnerCount > 0 && (
            <span
              title={`${liveLearnerCount} người đang làm đề này ngay lúc này`}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-2 py-0.5 text-[11px] font-bold whitespace-nowrap text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300"
            >
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
              {liveLearnerCount} đang ôn
            </span>
          )}
          {hasPaidCollection && typeof paidCollectionInfo?.ownerCount === 'number' && (
            <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 font-bold whitespace-nowrap text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
              👥 Đã sở hữu: {paidCollectionInfo.ownerCount.toLocaleString('vi-VN')}
            </span>
          )}
          {(quiz.rating_count ?? 0) > 0 ? (
            <span className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-amber-600 dark:text-amber-400">
              <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />
              {Number(quiz.rating_avg).toFixed(1)} ({quiz.rating_count})
            </span>
          ) : (
            <span
              title="Bộ đề chưa có đánh giá từ người học"
              className="inline-flex items-center gap-1 whitespace-nowrap text-slate-400 dark:text-slate-500"
            >
              <Star className="h-3.5 w-3.5 shrink-0" />
              Chưa có đánh giá
            </span>
          )}
          {quiz.created_at && (
            <span
              title={`Ngày tạo: ${new Date(quiz.created_at).toLocaleString('vi-VN')}`}
              className="inline-flex items-center gap-1 whitespace-nowrap text-slate-400 dark:text-slate-500"
            >
              <Calendar className="h-3.5 w-3.5 shrink-0" />
              {new Date(quiz.created_at).toLocaleDateString('vi-VN', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
              })}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                playPop();
                onToggleBookmark(quiz.id);
              }}
              title={isBookmarked ? 'Bỏ lưu đề' : 'Lưu đề yêu thích'}
              aria-label={isBookmarked ? 'Bỏ lưu đề' : 'Lưu đề yêu thích'}
              className={`rounded-lg border p-1.5 transition ${
                isBookmarked
                  ? 'border-amber-300 bg-amber-50/90 text-amber-500 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-400'
                  : 'border-slate-200/75 bg-white/60 text-slate-400 hover:border-indigo-300/80 hover:bg-indigo-50/80 hover:text-indigo-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-400 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300'
              }`}
            >
              <Bookmark
                className={`h-3.5 w-3.5 ${
                  isBookmarked ? 'fill-amber-500 dark:fill-amber-400' : ''
                }`}
              />
            </button>
            {isOwnQuiz && onToggleHype && (
              <button
                type="button"
                onClick={() => {
                  playPop();
                  setHypePulsing(true);
                  window.setTimeout(() => setHypePulsing(false), 360);
                  onToggleHype(quiz);
                }}
                disabled={togglingHype || (!isFeatured && !canHype)}
                title={
                  isFeatured
                    ? 'Đang Hype bộ đề này trong học phần — bấm để bỏ Hype'
                    : canHype
                      ? 'Hype bộ đề lên vị trí nổi bật trong học phần (tối đa 1 đề / môn)'
                      : 'Chỉ có thể Hype đề Công khai, chưa lưu trữ và có từ 10 câu trở lên'
                }
                className={`hnue-spring-btn hnue-wiggle-trigger inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold disabled:cursor-not-allowed disabled:opacity-50 ${
                  isFeatured
                    ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-300'
                    : 'border-slate-200 text-slate-600 hover:border-amber-300 hover:bg-amber-50/70 hover:text-amber-700 dark:border-slate-700 dark:text-slate-300 dark:hover:border-amber-500/40 dark:hover:bg-amber-950/30 dark:hover:text-amber-300'
                }`}
              >
                {togglingHype ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <span
                    className={`hnue-icon-wiggle transition-transform duration-200 ${
                      hypePulsing ? 'scale-125' : ''
                    }`}
                  >
                    <Flame className="h-3 w-3" />
                  </span>
                )}
                <span>{isFeatured ? 'Đang Hype ✓' : 'Hype'}</span>
              </button>
            )}
            {isAuthor && (
              <Link
                to={`/edit/${quiz.id}`}
                title="Chỉnh sửa bộ đề"
                className="hnue-wiggle-trigger rounded-lg border border-slate-200 p-1.5 text-slate-500 transition hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-800"
              >
                <span className="hnue-icon-wiggle">
                  <Edit3 className="h-3.5 w-3.5" />
                </span>
              </Link>
            )}
            {canAdminEdit && (
              <Link
                to={`/edit/${quiz.id}`}
                title="Sửa bộ đề với quyền Admin"
                className="hnue-spring-btn hnue-wiggle-trigger inline-flex items-center gap-1 rounded-lg border border-violet-300 bg-violet-50 px-2 py-1 text-[11px] font-bold text-violet-700 hover:bg-violet-100 dark:border-violet-700/70 dark:bg-violet-950/50 dark:text-violet-300"
              >
                <span className="hnue-icon-wiggle">
                  <ShieldCheck className="h-3 w-3" />
                </span>
                Sửa (Admin)
              </Link>
            )}
            {hasSecondaryActions && (
              <button
                ref={moreBtnRef}
                type="button"
                onClick={handleToggleMoreMenu}
                aria-expanded={moreOpen}
                aria-haspopup="menu"
                title="Tùy chọn khác (In đề, OMR, QR / Chia sẻ...)"
                className={`rounded-lg border p-1.5 transition ${
                  moreOpen
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-600 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                    : 'border-slate-200/75 bg-white/60 text-slate-400 hover:border-indigo-300/80 hover:bg-indigo-50/80 hover:text-indigo-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-400 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300'
                }`}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {moreOpen &&
            typeof document !== 'undefined' &&
            createPortal(
              <div
                ref={moreMenuRef}
                role="menu"
                style={{
                  top: menuPos.top,
                  left: menuPos.left,
                  transform: menuPos.openUp ? 'translateY(-100%)' : undefined,
                }}
                className="hnue-pop-in hnue-liquid-popover fixed z-50 w-48 rounded-2xl border p-1.5"
              >
                <Link
                  to={`/quiz/${quiz.id}?print=1`}
                  role="menuitem"
                  onClick={() => setMoreOpen(false)}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Printer className="h-3.5 w-3.5 text-slate-500" />
                  In đề / Xuất PDF
                </Link>
                <Link
                  to={`/omr?quizId=${quiz.id}`}
                  role="menuitem"
                  onClick={() => setMoreOpen(false)}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ScanLine className="h-3.5 w-3.5 text-emerald-500" />
                  Chấm / Tạo OMR
                </Link>
                {canStartArena && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={startingArena}
                    onClick={() => void handleCreateArenaFromCard()}
                    className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-bold text-amber-700 transition hover:bg-amber-50 disabled:opacity-60 dark:text-amber-300 dark:hover:bg-amber-950/40"
                  >
                    <Swords className="h-3.5 w-3.5 text-amber-500" />
                    {startingArena ? 'Đang mở phòng...' : '⚔️ Đấu Trường Live'}
                  </button>
                )}
                {onCopyShareLink && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onCopyShareLink(quiz);
                      setMoreOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {isCopied ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-indigo-500" />
                    )}
                    {isCopied ? 'Đã sao chép link' : 'Sao chép link'}
                  </button>
                )}
                {onOpenQr && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onOpenQr(quiz);
                      setMoreOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <QrCode className="h-3.5 w-3.5 text-violet-500" />
                    Chia sẻ mã QR
                  </button>
                )}
                {(isAuthor || canAdminEdit) && onDelete && (
                  <>
                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreOpen(false);
                        onDelete(quiz.id);
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {canAdminEdit ? 'Xóa bộ đề (Admin)' : 'Xóa bộ đề'}
                    </button>
                  </>
                )}
              </div>,
              document.body,
            )}

          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <QuizAttemptedBadge progress={progress} />
            {isPaidLocked && paidCollectionInfo ? (
              <button
                type="button"
                onClick={() => {
                  playPop();
                  if (onOpenUnlockCollection) {
                    onOpenUnlockCollection(paidCollectionInfo.id);
                  } else {
                    navigate(`/courses?tab=collections&collection=${paidCollectionInfo.id}`);
                  }
                }}
                className="hnue-spring-btn hnue-cta-gloss hnue-wiggle-trigger inline-flex shrink-0 items-center gap-1 rounded-xl bg-gradient-to-r from-rose-600 to-amber-600 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-white hover:from-rose-500 hover:to-amber-500"
              >
                <span className="hnue-icon-wiggle">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                </span>
                Mở khóa ({formatVnd(paidCollectionInfo.price_vnd)})
              </button>
            ) : (
              <Link
                to={`/quiz/${quiz.id}`}
                className="hnue-spring-btn hnue-cta-gloss hnue-wiggle-trigger inline-flex shrink-0 items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-white hover:bg-indigo-700"
              >
                {hasDoneQuiz ? (
                  <>
                    <span className="hnue-icon-wiggle">
                      <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                    </span>{' '}
                    Làm lại
                  </>
                ) : (
                  <>
                    <span className="hnue-icon-wiggle">
                      <FlaskConical className="h-3.5 w-3.5 shrink-0" />
                    </span>{' '}
                    Làm bài
                  </>
                )}
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const QuizCardSkeleton: React.FC = () => {
  return <GlassCardSkeleton variant="quiz" />;
};
