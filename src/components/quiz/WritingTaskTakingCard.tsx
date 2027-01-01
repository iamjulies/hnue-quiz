import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eraser,
  FileText,
  Flag,
  Highlighter,
  Mail,
  PenLine,
  Sparkles,
} from 'lucide-react';
import {
  countEnglishWords,
  doesStoryStartWithOpeningSentence,
  getWritingWordLengthStatus,
  parseWritingResponse,
  parseWritingTask,
  serializeWritingResponse,
  type WritingChoiceOption,
} from '../../lib/writingTasks';
import type { QuizMode } from '../../types/database';
import {
  HIGHLIGHT_COLOR_OPTIONS,
  HighlightableContent,
  type HighlightColor,
  type TextHighlight,
} from '../HighlightableContent';
import { DifficultyBadge, type PreparedQuestion } from './quizUtils';

interface WritingTaskTakingCardProps {
  question: PreparedQuestion;
  currentIndex: number;
  totalQuestions: number;
  mode: QuizMode;
  englishPartBadge?: string | null;
  value: string;
  onChange: (nextSerializedValue: string) => void;
  highlightsByKey?: Record<string, TextHighlight[]>;
  activeHighlightColor?: HighlightColor;
  onChangeHighlightColor?: (color: HighlightColor) => void;
  onClearQuestionHighlights?: (questionId: string) => void;
  onAddHighlight?: (targetKey: string, hl: TextHighlight) => void;
  onRequestRemoveHighlight?: (targetKey: string, hlId: string) => void;
  showHighlightToolbar?: boolean;
  hideFooterNav?: boolean;
  cardId?: string;
  isHighlightedCard?: boolean;
  onActivateCard?: () => void;
  isFlagged: boolean;
  onToggleFlag: (questionId: string) => void;
  isBookmarked?: boolean;
  onToggleBookmark?: (questionId: string) => void;
  onPrev: () => void;
  onNext: () => void;
  onRequestSubmit: () => void;
}

export const WritingTaskTakingCard: React.FC<WritingTaskTakingCardProps> = ({
  question,
  currentIndex,
  totalQuestions,
  mode,
  englishPartBadge,
  value,
  onChange,
  highlightsByKey = {},
  activeHighlightColor = 'yellow',
  onChangeHighlightColor,
  onClearQuestionHighlights,
  onAddHighlight,
  onRequestRemoveHighlight,
  showHighlightToolbar = true,
  hideFooterNav = false,
  cardId,
  isHighlightedCard = false,
  onActivateCard,
  isFlagged,
  onToggleFlag,
  isBookmarked = false,
  onToggleBookmark,
  onPrev,
  onNext,
  onRequestSubmit,
}) => {
  const [showStudyModel, setShowStudyModel] = useState(false);
  const [clipboardNotice, setClipboardNotice] = useState<string | null>(null);
  const clipboardTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (clipboardTimerRef.current) {
        window.clearTimeout(clipboardTimerRef.current);
      }
    };
  }, []);

  const handleGuardEssayClipboard = (e: React.SyntheticEvent) => {
    e.preventDefault();
    setClipboardNotice('Không hỗ trợ sao chép/dán trong khung viết bài chính.');
    if (clipboardTimerRef.current) {
      window.clearTimeout(clipboardTimerRef.current);
    }
    clipboardTimerRef.current = window.setTimeout(() => {
      setClipboardNotice(null);
      clipboardTimerRef.current = null;
    }, 2800);
  };

  const questionHighlightPrefix = `question:${question.id}:`;
  const questionHighlightsCount = useMemo(
    () =>
      Object.entries(highlightsByKey).reduce((sum, [k, list]) => {
        if (k === `question:${question.id}` || k.startsWith(questionHighlightPrefix)) {
          return sum + (Array.isArray(list) ? list.length : 0);
        }
        return sum;
      }, 0),
    [highlightsByKey, question.id, questionHighlightPrefix],
  );

  const renderHighlightable = (subKey: string, text: string) => {
    const targetKey = `question:${question.id}:${subKey}`;
    if (!onAddHighlight || !onRequestRemoveHighlight) {
      return <>{text}</>;
    }
    return (
      <HighlightableContent
        targetKey={targetKey}
        content={text}
        highlights={highlightsByKey[targetKey] ?? []}
        activeColor={activeHighlightColor}
        onAddHighlight={(hl) => onAddHighlight(targetKey, hl)}
        onRequestRemove={(hlId) => onRequestRemoveHighlight(targetKey, hlId)}
        clearSelectionAfterHighlight={true}
      />
    );
  };

  const task = useMemo(() => parseWritingTask(question), [question]);
  const defaultChoice: WritingChoiceOption | undefined =
    task.kind === 'part2_choice'
      ? 'article'
      : task.kind === 'part2_article'
        ? 'article'
        : task.kind === 'part2_story'
          ? 'story'
          : undefined;

  const parsedResp = useMemo(
    () => parseWritingResponse(value, defaultChoice),
    [value, defaultChoice],
  );
  const activeChoice: WritingChoiceOption | undefined =
    task.kind === 'part2_choice' ? parsedResp.selectedOption ?? 'article' : defaultChoice;
  const essayText = parsedResp.text;

  const wordCount = useMemo(() => countEnglishWords(essayText), [essayText]);
  const wordStatus = useMemo(() => getWritingWordLengthStatus(wordCount), [wordCount]);

  const isStoryActive =
    task.kind === 'part2_story' || (task.kind === 'part2_choice' && activeChoice === 'story');
  const storyOpening = task.story?.openingSentence?.trim() || '';
  const storyOpeningStatus = useMemo(
    () =>
      isStoryActive && storyOpening
        ? doesStoryStartWithOpeningSentence(essayText, storyOpening)
        : null,
    [isStoryActive, storyOpening, essayText],
  );

  const handleSelectChoice = (nextOption: WritingChoiceOption) => {
    onChange(
      serializeWritingResponse({
        selectedOption: nextOption,
        text: essayText,
      }),
    );
  };

  const handleEssayChange = (nextText: string) => {
    onChange(
      serializeWritingResponse({
        selectedOption: task.kind === 'part2_choice' ? activeChoice : undefined,
        text: nextText,
      }),
    );
  };

  const handleInsertOpeningSentence = () => {
    if (!storyOpening) return;
    const trimmed = essayText.trimStart();
    const nextText = trimmed ? `${storyOpening} ${trimmed}` : `${storyOpening} `;
    handleEssayChange(nextText);
  };

  const headerTypeLabel =
    task.kind === 'part1_email'
      ? 'Part 1 • Email (5.00 điểm)'
      : task.kind === 'part2_choice'
        ? 'Part 2 • Tự chọn Article / Story (5.00 điểm)'
        : task.kind === 'part2_article'
          ? 'Part 2 • Article (5.00 điểm)'
          : 'Part 2 • Story (5.00 điểm)';

  return (
    <div
      id={cardId}
      onPointerDown={onActivateCard}
      className={`hnue-glass-surface rounded-3xl border bg-white p-5 shadow-xs sm:p-6 dark:bg-slate-900 ${
        isHighlightedCard
          ? 'border-teal-400 ring-2 ring-teal-400/30 dark:border-teal-500'
          : 'border-slate-200 dark:border-slate-800'
      }`}
    >
      {/* Top Question Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3 py-1 text-xs font-extrabold text-white shadow-2xs">
            <PenLine className="h-3.5 w-3.5" />
            {`Bài viết ${currentIndex + 1}/${totalQuestions}`}
          </span>
          <span className="rounded-xl border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-800 dark:border-teal-800/70 dark:bg-teal-950/40 dark:text-teal-200">
            {englishPartBadge || headerTypeLabel}
          </span>
          <DifficultyBadge difficulty={question.difficulty} />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onToggleBookmark && (
            <button
              type="button"
              onClick={() => onToggleBookmark(question.id)}
              title={isBookmarked ? 'Bỏ lưu bài' : 'Lưu bài viết'}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                isBookmarked
                  ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Bookmark className={`h-3.5 w-3.5 ${isBookmarked ? 'fill-current' : ''}`} />
              <span className="hidden sm:inline">{isBookmarked ? 'Đã lưu' : 'Lưu'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onToggleFlag(question.id)}
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
              isFlagged
                ? 'border-amber-400 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Flag className={`h-3.5 w-3.5 ${isFlagged ? 'fill-current' : ''}`} />
            <span className="hidden sm:inline">{isFlagged ? 'Đã gắn cờ' : 'Gắn cờ'}</span>
          </button>
        </div>
      </div>

      {/* Bút nhớ Toolbar (ẩn trong chế độ Cả đề để dùng thanh chung phía trên) */}
      {showHighlightToolbar && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800/80 dark:bg-slate-950/50">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <Highlighter className="h-3.5 w-3.5 text-amber-500" />
              Bút nhớ đề bài:
            </span>
            <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Chọn màu bút nhớ">
              {HIGHLIGHT_COLOR_OPTIONS.map((opt) => {
                const isActive = activeHighlightColor === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeHighlightColor?.(opt.id)}
                    title={`Bút nhớ màu ${opt.label}`}
                    aria-label={`Bút nhớ màu ${opt.label}`}
                    aria-checked={isActive}
                    role="radio"
                    className={`h-5 w-5 rounded-full border transition ${opt.dotClass} ${
                      isActive
                        ? 'scale-110 ring-2 ring-indigo-500 ring-offset-1 dark:ring-offset-slate-900'
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  />
                );
              })}
            </div>
          </div>
          {questionHighlightsCount > 0 && onClearQuestionHighlights && (
            <button
              type="button"
              onClick={() => onClearQuestionHighlights(question.id)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
            >
              <Eraser className="h-3 w-3" />
              Xóa highlight ({questionHighlightsCount})
            </button>
          )}
        </div>
      )}

      {/* 2-Column Workspace: Prompt Left + Essay Composer Right */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Prompt / Stimulus */}
        <div className="space-y-3 lg:col-span-5">
          {task.kind === 'part2_choice' && (
            <div className="rounded-2xl border border-teal-200/80 bg-teal-50/55 p-2 dark:border-teal-900/60 dark:bg-teal-950/30">
              <div className="mb-1.5 px-1 text-[11px] font-bold text-teal-900 dark:text-teal-200">
                Chọn 1 trong 2 đề để viết bài (~100 từ):
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSelectChoice('article')}
                  className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                    activeChoice === 'article'
                      ? 'bg-teal-600 text-white shadow-xs'
                      : 'bg-white text-slate-700 hover:bg-teal-100/70 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-teal-950/50'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  Option 1: Article
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectChoice('story')}
                  className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                    activeChoice === 'story'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-white text-slate-700 hover:bg-indigo-50 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-indigo-950/50'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Option 2: Story
                </button>
              </div>
            </div>
          )}

          {task.kind === 'part1_email' && task.email && (
            <div className="space-y-3">
              <div className="text-xs font-semibold leading-relaxed text-slate-600 dark:text-slate-300">
                {renderHighlightable('email-inst', task.email.instruction)}
              </div>

              {/* Email Frame */}
              <div className="overflow-hidden rounded-2xl border border-sky-200 bg-white shadow-2xs dark:border-sky-800/70 dark:bg-slate-950/80">
                <div className="space-y-1 border-b border-sky-100 bg-sky-50/90 px-4 py-2.5 text-xs dark:border-sky-900/60 dark:bg-sky-950/50">
                  <div className="flex items-center gap-2 font-bold text-sky-900 dark:text-sky-200">
                    <Mail className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                    <span>From:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      {task.email.from}
                    </span>
                  </div>
                  {task.email.subject && (
                    <div className="pl-5.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      Subject: <span className="font-bold">{task.email.subject}</span>
                    </div>
                  )}
                </div>
                <div className="cambridge-reading whitespace-pre-line p-4 text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                  {renderHighlightable('email-body', task.email.body)}
                </div>
              </div>

              {/* 4 Required Notes */}
              {task.email.notes.length > 0 && (
                <div className="rounded-2xl border border-amber-300/85 bg-amber-50/80 p-3.5 dark:border-amber-800/70 dark:bg-amber-950/30">
                  <div className="mb-2 text-[11px] font-extrabold tracking-wide text-amber-900 uppercase dark:text-amber-200">
                    4 Ghi chú bắt buộc phải trả lời (Notes):
                  </div>
                  <div className="space-y-1.5">
                    {task.email.notes.map((note, nIdx) => (
                      <div
                        key={nIdx}
                        className="flex items-start gap-2 rounded-xl border border-amber-200/80 bg-white/90 px-3 py-2 text-xs font-semibold text-amber-950 shadow-2xs dark:border-amber-900/60 dark:bg-slate-900/85 dark:text-amber-100"
                      >
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500 text-[11px] font-extrabold text-white">
                          {nIdx + 1}
                        </span>
                        <div className="min-w-0 flex-1 leading-snug">
                          {renderHighlightable(`email-note-${nIdx}`, note)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                {renderHighlightable('task-inst', task.instruction)}
              </div>
            </div>
          )}

          {(task.kind === 'part2_article' ||
            (task.kind === 'part2_choice' && activeChoice === 'article')) &&
            task.article && (
              <div className="space-y-3">
                <div className="overflow-hidden rounded-2xl border-2 border-teal-200 bg-white shadow-2xs dark:border-teal-800/70 dark:bg-slate-950/80">
                  <div className="border-b border-teal-100 bg-teal-50/90 px-4 py-2.5 text-center dark:border-teal-900/60 dark:bg-teal-950/50">
                    <div className="text-[11px] font-extrabold tracking-widest text-teal-700 uppercase dark:text-teal-300">
                      {task.article.announcementHeader}
                    </div>
                    <div className="mt-0.5 text-sm font-extrabold text-slate-900 dark:text-white">
                      {renderHighlightable('article-title', task.article.title)}
                    </div>
                  </div>
                  <div className="cambridge-reading whitespace-pre-line p-4 text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                    {renderHighlightable('article-body', task.article.noticeBody)}
                  </div>
                </div>

                {task.article.guidingQuestions.length > 0 && (
                  <div className="rounded-2xl border border-sky-200/80 bg-sky-50/65 p-3.5 text-xs dark:border-sky-900/60 dark:bg-sky-950/25">
                    <div className="mb-1.5 font-extrabold text-sky-900 dark:text-sky-200">
                      Lưu ý trình bày Article chuẩn PET:
                    </div>
                    <ul className="list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                      <li>Đặt 1 tiêu đề (Title) ngắn gọn, thu hút ở dòng đầu tiên.</li>
                      <li>Trả lời đủ các câu hỏi gợi mở bên trên (~100 từ).</li>
                      <li>Giao lưu tự nhiên với độc giả; KHÔNG mở đầu kiểu thư &ldquo;Dear...&rdquo;.</li>
                    </ul>
                  </div>
                )}
              </div>
            )}

          {isStoryActive && task.story && (
            <div className="space-y-3">
              <div className="overflow-hidden rounded-2xl border border-indigo-200 bg-white shadow-2xs dark:border-indigo-800/70 dark:bg-slate-950/80">
                <div className="border-b border-indigo-100 bg-indigo-50/90 px-4 py-2.5 text-xs font-extrabold tracking-wide text-indigo-800 uppercase dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-200">
                  Story Prompt (~100 words)
                </div>
                <div className="cambridge-reading space-y-3 p-4 text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                  <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    {renderHighlightable('story-inst', task.story.instruction)}
                  </div>
                  {storyOpening && (
                    <blockquote className="rounded-xl border-l-4 border-indigo-500 bg-indigo-50/75 px-3.5 py-2.5 font-semibold italic text-indigo-950 dark:border-indigo-400 dark:bg-indigo-950/40 dark:text-indigo-100">
                      {renderHighlightable('story-opening', `“${storyOpening}”`)}
                    </blockquote>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-indigo-200/70 bg-indigo-50/45 p-3 text-xs leading-relaxed text-slate-700 dark:border-indigo-900/50 dark:bg-indigo-950/20 dark:text-slate-300">
                <strong className="text-indigo-800 dark:text-indigo-300">Mẹo đạt điểm cao Story:</strong>{' '}
                Giữ nguyên 100% câu mở đầu đề cho, chia đoạn có mở đầu – cao trào – kết thúc rõ ràng, dùng nhất quán thì quá khứ (Past Simple / Continuous).
              </div>
            </div>
          )}
        </div>

        {/* Right: Writing Workspace & Realtime Word Counter */}
        <div className="flex flex-col space-y-3 lg:col-span-7">
          {/* Word Count & Length Band Pill */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50/90 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/70">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold ${wordStatus.toneClass}`}
              >
                {wordStatus.badgeText}
              </span>
            </div>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {wordStatus.hint}
            </span>
          </div>

          {/* Story Opening Sentence Reminder + Quick Insert */}
          {isStoryActive && storyOpening && storyOpeningStatus && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-xs ${
                storyOpeningStatus.matchesLoose
                  ? 'border-emerald-300 bg-emerald-50/75 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/35 dark:text-emerald-200'
                  : 'border-amber-300 bg-amber-50/80 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {storyOpeningStatus.matchesLoose ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>Đã giữ nguyên văn câu mở đầu ở đầu truyện.</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>Câu chuyện phải bắt đầu bằng nguyên văn câu mở đầu đề cho.</span>
                  </>
                )}
              </div>
              {!storyOpeningStatus.matchesLoose && (
                <button
                  type="button"
                  onClick={handleInsertOpeningSentence}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-indigo-700"
                >
                  <Copy className="h-3 w-3" />
                  Chèn câu mở đầu
                </button>
              )}
            </div>
          )}

          {/* Essay Textarea (Anti copy/paste/cut/drop) */}
          <textarea
            value={essayText}
            onChange={(e) => handleEssayChange(e.target.value)}
            onCopy={handleGuardEssayClipboard}
            onPaste={handleGuardEssayClipboard}
            onCut={handleGuardEssayClipboard}
            onDrop={(e) => {
              if (e.dataTransfer?.types?.length) {
                handleGuardEssayClipboard(e);
              }
            }}
            rows={13}
            spellCheck={false}
            autoCapitalize="sentences"
            placeholder={
              task.kind === 'part1_email'
                ? 'Hi Alex,\n\nThanks for your email! ...\n\nWrite your reply (~90–120 words)...'
                : isStoryActive
                  ? `${storyOpening || 'Start your story with the exact opening sentence...'}\n\nContinue your story (~90–120 words)...`
                  : 'Write an engaging Title on the first line...\n\nThen write your article (~90–120 words)...'
            }
            className="writing-essay-textarea min-h-[270px] w-full flex-1 resize-y rounded-2xl border border-slate-300 bg-white p-4 text-sm leading-relaxed text-slate-900 outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />

          {clipboardNotice && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50/90 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{clipboardNotice}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>Bài viết tự động lưu nháp liên tục trên trình duyệt &amp; tài khoản.</span>
            <span>Nộp bài xong AI sẽ chấm ngay theo Ma trận 4 tiêu chí Cambridge PET.</span>
          </div>

          {mode === 'study' && question.explanation?.trim() && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowStudyModel((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-800 transition hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-200"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {showStudyModel ? 'Ẩn bài mẫu gợi ý' : 'Xem bài mẫu tham khảo (Chế độ Ôn tập)'}
              </button>
              {showStudyModel && (
                <div className="mt-2 whitespace-pre-line rounded-2xl border border-teal-200 bg-teal-50/50 p-3.5 text-xs leading-relaxed text-slate-800 dark:border-teal-900/60 dark:bg-teal-950/25 dark:text-slate-200">
                  {question.explanation}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Footer Nav in Single View */}
      {!hideFooterNav && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <button
            type="button"
            disabled={currentIndex === 0}
            onClick={onPrev}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-900"
          >
            <ChevronLeft className="h-4 w-4" />
            Bài trước
          </button>

          {currentIndex < totalQuestions - 1 ? (
            <button
              type="button"
              onClick={onNext}
              className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-teal-700"
            >
              Bài tiếp theo
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onRequestSubmit}
              className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
            >
              <CheckCircle2 className="h-4 w-4" />
              Hoàn thành &amp; Chấm điểm AI
            </button>
          )}
        </div>
      )}
    </div>
  );
};
