import React, { useMemo, useState } from 'react';
import { BookOpen, Clock, Eye, EyeOff, FileCheck2, Headphones, X } from 'lucide-react';
import {
  extractFirstAudioBlockFromPassage,
  hasAudioBlockInPassage,
  removeAudioBlockFromPassage,
} from '../../lib/listeningAudio';
import { buildEnglishExamPartLayout } from '../../lib/petParts';
import {
  computePartScalePointsFromQuestions,
  formatPoints,
  getNormalizedCorrectIndices,
  getNormalizedMatchItems,
  getNormalizedShortAnswers,
  getNormalizedTrueFalseAnswers,
  getOptionImageUrl,
  getTrueFalseSubLabel,
  hasVisualInQuestionOptions,
  orderQuestionsByPartAndShuffle,
  shouldLockOptionShuffle,
} from '../../lib/scoring';
import { isCourseBridgedToEnglish, isCourseEnglish } from '../../lib/studyTrack';
import { parseWritingTask } from '../../lib/writingTasks';
import type { DraftQuestion } from '../../types/database';
import { MathChemRenderer } from '../MathChemRenderer';
import { QuestionImageViewer } from '../QuestionImageViewer';
import { ListeningAudioPlayer, ListeningPlaybackProvider } from '../quiz/ListeningAudioPlayer';
import { OptionVisualContent } from '../quiz/OptionVisualContent';
import { detectPetPart1CardVariant, PetPart1CardFrame } from '../quiz/PetPassageShell';

interface QuizPreviewModalProps {
  open: boolean;
  title: string;
  courseCode?: string;
  courseName?: string;
  isEnglishCourse?: boolean;
  timeLimit: number;
  questions: DraftQuestion[];
  isEducationPsychCourse?: boolean;
  shortAnswerWeight?: number;
  onClose: () => void;
}

export const QuizPreviewModal: React.FC<QuizPreviewModalProps> = ({
  open,
  title,
  courseCode,
  courseName,
  isEnglishCourse,
  timeLimit,
  questions,
  isEducationPsychCourse,
  shortAnswerWeight,
  onClose,
}) => {
  const [showAnswers, setShowAnswers] = useState(true);

  const isEnglishExam = useMemo(
    () =>
      Boolean(
        isEnglishCourse ||
          isCourseEnglish({ code: courseCode }) ||
          isCourseBridgedToEnglish({ code: courseCode }) ||
          questions.some((q) => q.question_type === 'writing'),
      ),
    [isEnglishCourse, courseCode, questions],
  );

  const orderedQuestions = useMemo(
    () =>
      orderQuestionsByPartAndShuffle(questions, false, {
        isEnglish: isEnglishExam,
      }),
    [questions, isEnglishExam],
  );

  const partPoints = useMemo(
    () => computePartScalePointsFromQuestions(orderedQuestions, { shortAnswerWeight }),
    [orderedQuestions, shortAnswerWeight],
  );

  const englishPartGroups = useMemo(() => {
    if (!isEnglishExam || orderedQuestions.length === 0) return [];
    const layout = buildEnglishExamPartLayout(
      orderedQuestions.map((q, idx) => ({
        id: q.tempId || `preview-${idx}`,
        quiz_id: 'preview',
        question_type: q.question_type,
        passage: q.passage || '',
        content: q.content,
        options: q.options,
        option_images: q.option_images ?? null,
        correct_index: q.correct_index,
        correct_indices: q.correct_indices ?? null,
        tf_answers: q.tf_answers ?? null,
        short_answers: q.short_answers ?? null,
        match_items: q.match_items ?? null,
        explanation: q.explanation || '',
        difficulty: q.difficulty,
        image_url: q.image_url ?? null,
        order_index: idx,
        created_at: '',
      })),
    );
    const groups: Array<{
      meta: (typeof layout.byIndex)[number];
      items: Array<{ q: DraftQuestion; globalNum: number }>;
    }> = [];
    orderedQuestions.forEach((q, idx) => {
      const meta = layout.byIndex[idx];
      if (!meta) return;
      if (layout.isPartStart[idx] || groups.length === 0) {
        groups.push({ meta, items: [{ q, globalNum: idx + 1 }] });
      } else {
        groups[groups.length - 1].items.push({ q, globalNum: idx + 1 });
      }
    });
    return groups;
  }, [isEnglishExam, orderedQuestions]);

  const mcqQuestions = useMemo(
    () =>
      orderedQuestions.filter(
        (q) =>
          q.question_type !== 'multi_select' &&
          q.question_type !== 'true_false' &&
          q.question_type !== 'short_answer' &&
          q.question_type !== 'dropdown_match' &&
          q.question_type !== 'writing',
      ),
    [orderedQuestions],
  );
  const multiSelectQuestions = useMemo(
    () => orderedQuestions.filter((q) => q.question_type === 'multi_select'),
    [orderedQuestions],
  );
  const tfQuestions = useMemo(
    () => orderedQuestions.filter((q) => q.question_type === 'true_false'),
    [orderedQuestions],
  );
  const shortQuestions = useMemo(
    () => orderedQuestions.filter((q) => q.question_type === 'short_answer'),
    [orderedQuestions],
  );
  const dropdownQuestions = useMemo(
    () => orderedQuestions.filter((q) => q.question_type === 'dropdown_match'),
    [orderedQuestions],
  );
  const writingQuestions = useMemo(
    () => orderedQuestions.filter((q) => q.question_type === 'writing'),
    [orderedQuestions],
  );

  if (!open) return null;

  const renderSingleQuestionCard = (q: DraftQuestion, qNum: number, hidePassage?: boolean) => {
    const isTf = q.question_type === 'true_false';
    const isShort = q.question_type === 'short_answer';
    const isMulti = q.question_type === 'multi_select';
    const isDropdown = q.question_type === 'dropdown_match';
    const isWriting = q.question_type === 'writing';
    const tfAns = getNormalizedTrueFalseAnswers({
      tf_answers: q.tf_answers,
      options: q.options,
    });
    const shortAns = getNormalizedShortAnswers({
      short_answers: q.short_answers,
    });
    const multiAns = new Set(
      getNormalizedCorrectIndices({
        correct_indices: q.correct_indices,
        options: q.options,
      }),
    );
    const matchItems = getNormalizedMatchItems({
      match_items: q.match_items,
    });

    const trimmedPassage = !isWriting && !hidePassage ? q.passage?.trim() || '' : '';
    const ownAudio =
      trimmedPassage && hasAudioBlockInPassage(trimmedPassage)
        ? extractFirstAudioBlockFromPassage(trimmedPassage)
        : null;
    const readingText = ownAudio
      ? removeAudioBlockFromPassage(trimmedPassage).trim()
      : trimmedPassage;
    const petPart1Variant = readingText
      ? detectPetPart1CardVariant(readingText, {
          isEnglish: isEnglishExam,
          isSingleQuestion: true,
        })
      : null;

    return (
      <div
        key={q.tempId}
        className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
      >
        {ownAudio && (
          <ListeningAudioPlayer key={`preview-audio-${q.tempId}`} data={ownAudio} />
        )}

        {readingText && (
          petPart1Variant ? (
            <PetPart1CardFrame variant={petPart1Variant}>
              <MathChemRenderer content={readingText} />
            </PetPart1CardFrame>
          ) : (
            <div className="rounded-xl border border-indigo-200/70 bg-indigo-50/40 p-3 text-xs leading-relaxed text-slate-700 dark:border-indigo-900/50 dark:bg-indigo-950/20 dark:text-slate-200">
              <MathChemRenderer content={readingText} />
            </div>
          )
        )}

        <div className="text-sm leading-relaxed font-semibold text-slate-900 dark:text-white">
          <span className="mr-1.5 font-extrabold text-indigo-600 dark:text-indigo-400">
            Câu {qNum}.
          </span>
          <MathChemRenderer
            content={
              q.content?.trim() ||
              (isWriting ? `Writing Task ${qNum}` : '(Chưa nhập nội dung)')
            }
            inline
          />
        </div>

        {q.image_url && (
          <QuestionImageViewer
            src={q.image_url}
            alt={`Ảnh minh họa câu ${qNum}`}
            className="mt-2"
          />
        )}

        {isWriting ? (() => {
          const parsedWriting = parseWritingTask(q);
          return (
            <div className="space-y-3">
              {parsedWriting.kind === 'part1_email' && parsedWriting.email && (
                <div className="space-y-2.5 rounded-xl border border-sky-200 bg-sky-50/35 p-3.5 text-xs dark:border-sky-800/70 dark:bg-sky-950/25">
                  <div className="border-b border-sky-200/80 pb-2 text-[11px] font-bold text-sky-900 dark:border-sky-900/60 dark:text-sky-200">
                    <div>From: {parsedWriting.email.from}</div>
                    {parsedWriting.email.subject && <div>Subject: {parsedWriting.email.subject}</div>}
                  </div>
                  <div className="whitespace-pre-line leading-relaxed text-slate-800 dark:text-slate-100">
                    {parsedWriting.email.body}
                  </div>
                  {parsedWriting.email.notes.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/85 p-2.5 dark:border-amber-800/60 dark:bg-amber-950/30">
                      <div className="mb-1 text-[10px] font-extrabold text-amber-900 uppercase dark:text-amber-200">
                        4 Ghi chú bắt buộc (Notes):
                      </div>
                      <ul className="list-decimal space-y-0.5 pl-4 text-xs font-medium text-amber-950 dark:text-amber-100">
                        {parsedWriting.email.notes.map((n, nIdx) => (
                          <li key={nIdx}>{n}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {parsedWriting.kind === 'part2_choice' && (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {parsedWriting.article && (
                    <div className="rounded-xl border border-teal-200 bg-teal-50/30 p-3 text-xs dark:border-teal-800/70 dark:bg-teal-950/20">
                      <div className="mb-1 font-extrabold text-teal-800 dark:text-teal-200">
                        Option 1: Article — {parsedWriting.article.title}
                      </div>
                      <div className="whitespace-pre-line leading-relaxed text-slate-700 dark:text-slate-200">
                        {parsedWriting.article.noticeBody}
                      </div>
                    </div>
                  )}
                  {parsedWriting.story && (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/30 p-3 text-xs dark:border-indigo-800/70 dark:bg-indigo-950/20">
                      <div className="mb-1 font-extrabold text-indigo-800 dark:text-indigo-200">
                        Option 2: Story
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">
                        {parsedWriting.story.instruction}
                      </p>
                      {parsedWriting.story.openingSentence && (
                        <blockquote className="mt-2 rounded-lg border-l-2 border-indigo-500 bg-white/80 px-2.5 py-1.5 font-semibold italic text-indigo-950 dark:bg-slate-900 dark:text-indigo-100">
                          “{parsedWriting.story.openingSentence}”
                        </blockquote>
                      )}
                    </div>
                  )}
                </div>
              )}

              {parsedWriting.kind === 'part2_article' && parsedWriting.article && (
                <div className="rounded-xl border border-teal-200 bg-teal-50/30 p-3.5 text-xs dark:border-teal-800/70 dark:bg-teal-950/20">
                  <div className="mb-1 font-extrabold text-teal-800 dark:text-teal-200">
                    {parsedWriting.article.announcementHeader}: {parsedWriting.article.title}
                  </div>
                  <div className="whitespace-pre-line leading-relaxed text-slate-700 dark:text-slate-200">
                    {parsedWriting.article.noticeBody}
                  </div>
                </div>
              )}

              {parsedWriting.kind === 'part2_story' && parsedWriting.story && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/30 p-3.5 text-xs dark:border-indigo-800/70 dark:bg-indigo-950/20">
                  <p className="text-slate-700 dark:text-slate-200">
                    {parsedWriting.story.instruction}
                  </p>
                  {parsedWriting.story.openingSentence && (
                    <blockquote className="mt-2 rounded-lg border-l-2 border-indigo-500 bg-white/80 px-2.5 py-1.5 font-semibold italic text-indigo-950 dark:bg-slate-900 dark:text-indigo-100">
                      “{parsedWriting.story.openingSentence}”
                    </blockquote>
                  )}
                </div>
              )}

              <div className="rounded-xl border border-teal-200/80 bg-teal-50/40 px-3 py-2 text-xs font-semibold text-teal-900 dark:border-teal-900/50 dark:bg-teal-950/20 dark:text-teal-200">
                ✍️ Bài tự luận PET Writing (5.00 điểm • Khung soạn ~90–120 từ &amp; AI chấm 4 tiêu chí khi nộp bài).
              </div>
            </div>
          );
        })() : isDropdown ? (
          <div className="space-y-2 rounded-xl border border-violet-200/80 bg-violet-50/40 p-3 dark:border-violet-900/50 dark:bg-violet-950/20">
            <div className="text-[11px] font-bold text-violet-700 dark:text-violet-300">
              Chọn từ danh sách (đúng 100% tất cả mục mới được điểm):
            </div>
            <div className="space-y-2">
              {matchItems.map((item, mIdx) => (
                <div
                  key={mIdx}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="min-w-0 flex-1 font-semibold text-slate-800 dark:text-slate-100">
                    <MathChemRenderer content={item.label || `Mục ${mIdx + 1}`} inline />
                  </div>
                  <div className="shrink-0 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
                    {showAnswers ? (
                      <span className="text-emerald-700 dark:text-emerald-300">
                        ✓{' '}
                        {item.answer ? (
                          <MathChemRenderer content={item.answer} inline />
                        ) : (
                          '(chưa chọn)'
                        )}
                      </span>
                    ) : (
                      <span className="text-slate-400">▾ Chọn đáp án ({item.choices.length})</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : isMulti ? (
          <div className="space-y-2">
            <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
              Chọn tất cả các đáp án đúng:
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {q.options.map((opt, oIdx) => {
                const isCorrect = showAnswers && multiAns.has(oIdx);
                return (
                  <div
                    key={oIdx}
                    className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                      isCorrect
                        ? 'border-emerald-500 bg-emerald-50/70 font-semibold text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-100'
                        : 'border-slate-200 bg-slate-50/50 text-slate-700 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-200'
                    }`}
                  >
                    <span
                      className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-extrabold ${
                        isCorrect
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-300 bg-white text-transparent dark:border-slate-600 dark:bg-slate-900'
                      }`}
                    >
                      ✓
                    </span>
                    <div className="min-w-0 flex-1">
                      <strong className="mr-1.5">{String.fromCharCode(65 + oIdx)}.</strong>
                      <MathChemRenderer content={opt} inline />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : isShort ? (
          <div className="rounded-xl border border-sky-200 bg-sky-50/60 px-3.5 py-2.5 text-xs dark:border-sky-800/60 dark:bg-sky-950/30">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              Ô điền đáp án:{' '}
            </span>
            <span className="font-mono font-extrabold text-sky-700 dark:text-sky-300">
              {showAnswers
                ? shortAns.filter(Boolean).join(' • ') || '(chưa nhập đáp án)'
                : '[ ____ ]'}
            </span>
          </div>
        ) : isTf ? (
          <div className="space-y-1.5">
            {q.options.map((opt, oIdx) => {
              const isTrue = tfAns[oIdx];
              return (
                <div
                  key={oIdx}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="min-w-0 flex-1 leading-relaxed">
                    <strong className="mr-1.5">{getTrueFalseSubLabel(oIdx)})</strong>
                    <MathChemRenderer content={opt} inline />
                  </div>
                  {showAnswers && (
                    <span
                      className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-extrabold ${
                        isTrue
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                      }`}
                    >
                      {isTrue ? 'Đúng' : 'Sai'}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : (() => {
          const optionsHaveVisual = hasVisualInQuestionOptions(q);
          const useThreeColGrid =
            (optionsHaveVisual && q.options.length === 3) ||
            (shouldLockOptionShuffle(q) && q.options.length === 3);
          return (
            <div
              className={`grid grid-cols-1 gap-2 ${useThreeColGrid ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}
            >
              {q.options.map((opt, oIdx) => {
                const optImgUrl = getOptionImageUrl(q, oIdx);
                const isCorrect = showAnswers && q.correct_index === oIdx;
                const optCls = isCorrect
                  ? 'border-emerald-500 bg-emerald-50/70 font-semibold text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-100'
                  : 'border-slate-200 bg-slate-50/50 text-slate-700 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-200';
                if (optionsHaveVisual) {
                  return (
                    <div
                      key={oIdx}
                      className={`flex flex-col gap-1.5 rounded-xl border p-2.5 text-xs leading-relaxed ${optCls}`}
                    >
                      <div>
                        <strong>{String.fromCharCode(65 + oIdx)}.</strong>
                      </div>
                      <div className="flex w-full flex-1 items-center justify-center">
                        <OptionVisualContent
                          content={opt}
                          imageUrl={optImgUrl}
                          alt={`Lựa chọn ${String.fromCharCode(65 + oIdx)}`}
                        />
                      </div>
                    </div>
                  );
                }
                return (
                  <div
                    key={oIdx}
                    className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${optCls}`}
                  >
                    <strong className="mr-1.5">{String.fromCharCode(65 + oIdx)}.</strong>
                    <MathChemRenderer content={opt} inline />
                  </div>
                );
              })}
            </div>
          );
        })()}

        {showAnswers && q.explanation?.trim() && (
          <div className="border-t border-slate-100 pt-2 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300">
            <strong className="text-slate-800 dark:text-slate-200">
              {isWriting ? 'Bài mẫu tham khảo: ' : 'Giải thích: '}
            </strong>
            <MathChemRenderer content={q.explanation} inline={!isWriting} />
          </div>
        )}
      </div>
    );
  };

  const renderQuestionList = (list: DraftQuestion[], startNumber: number) =>
    list.map((q, idx) => renderSingleQuestionCard(q, startNumber + idx));

  return (
    <ListeningPlaybackProvider mode="study" isSubmitted={false} quizId="quiz-preview">
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs">
        <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-slate-50 shadow-2xl dark:border-slate-800 dark:bg-slate-950">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <FileCheck2 className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                <h3 className="truncate text-base font-extrabold text-slate-900 dark:text-white">
                  {title.trim() || 'Xem trước bộ đề hoàn chỉnh'}
                </h3>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                {courseName && <span>{courseName}</span>}
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" /> {timeLimit} phút
                </span>
                <span>Tổng {orderedQuestions.length} câu</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAnswers((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {showAnswers ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {showAnswers ? 'Ẩn đáp án' : 'Hiện đáp án'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-6 overflow-y-auto p-5">
            {orderedQuestions.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-400">
                Chưa có câu hỏi nào để xem trước.
              </p>
            ) : isEnglishExam && englishPartGroups.length > 0 ? (
              englishPartGroups.map((group, gIdx) => {
                const sharedAudio = group.meta.sharedPartAudio;
                const sharedPassageRaw =
                  group.items.length > 1 &&
                  group.items.every(
                    (it) =>
                      it.q.question_type !== 'writing' &&
                      (it.q.passage?.trim() || '') === (group.items[0].q.passage?.trim() || ''),
                  )
                    ? group.items[0].q.passage?.trim() || ''
                    : '';
                const sharedReadingText = sharedPassageRaw
                  ? removeAudioBlockFromPassage(sharedPassageRaw).trim()
                  : '';

                return (
                  <section key={`${group.meta.key}-${gIdx}`} className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-teal-50 px-3.5 py-2.5 text-xs font-extrabold text-teal-900 dark:bg-teal-950/50 dark:text-teal-200">
                      <div className="min-w-0">
                        <div>{group.meta.partHeaderTitle}</div>
                        <div className="mt-0.5 text-[11px] font-medium text-teal-800/80 dark:text-teal-300/80">
                          {group.meta.description}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-lg bg-white/85 px-2.5 py-0.5 text-[11px] font-bold text-teal-800 dark:bg-slate-900 dark:text-teal-200">
                        {formatPoints(group.meta.points)} điểm
                      </span>
                    </div>

                    {sharedAudio && (
                      <div className="rounded-2xl border border-teal-200/80 bg-white p-3.5 dark:border-teal-900/60 dark:bg-slate-900">
                        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold text-teal-700 uppercase dark:text-teal-300">
                          <Headphones className="h-3.5 w-3.5" /> File nghe liền mạch cả Part
                        </div>
                        <ListeningAudioPlayer key={`preview-part-audio-${gIdx}`} data={sharedAudio.audio} />
                      </div>
                    )}

                    {sharedReadingText && (
                      <div className="rounded-2xl border border-indigo-200/80 bg-white p-4 text-xs leading-relaxed text-slate-700 dark:border-indigo-900/60 dark:bg-slate-900 dark:text-slate-200">
                        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold text-indigo-700 uppercase dark:text-indigo-300">
                          <BookOpen className="h-3.5 w-3.5" /> Đoạn văn chung ({group.meta.startNum}–{group.meta.endNum})
                        </div>
                        <MathChemRenderer content={sharedReadingText} />
                      </div>
                    )}

                    <div className="space-y-3">
                      {group.items.map(({ q, globalNum }) =>
                        renderSingleQuestionCard(
                          q,
                          globalNum,
                          Boolean(sharedPassageRaw || sharedAudio?.isContinuousPartTrack),
                        ),
                      )}
                    </div>
                  </section>
                );
              })
            ) : (
              <>
                {mcqQuestions.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50 px-3.5 py-2 text-xs font-extrabold text-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200">
                      <span>PHẦN I. Câu trắc nghiệm 4 phương án ({mcqQuestions.length} câu)</span>
                      <span>{formatPoints(partPoints.part1Points)} điểm</span>
                    </div>
                    <div className="space-y-3">{renderQuestionList(mcqQuestions, 1)}</div>
                  </section>
                )}

                {multiSelectQuestions.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3.5 py-2 text-xs font-extrabold text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                      <span>
                        PHẦN II. Câu trắc nghiệm chọn nhiều đáp án đúng ({multiSelectQuestions.length} câu)
                      </span>
                    </div>
                    <div className="space-y-3">
                      {renderQuestionList(multiSelectQuestions, mcqQuestions.length + 1)}
                    </div>
                  </section>
                )}

                {tfQuestions.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3.5 py-2 text-xs font-extrabold text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
                      <span>
                        PHẦN III. Câu trắc nghiệm Đúng/Sai ({tfQuestions.length} câu
                        {isEducationPsychCourse ? ' • chấm tuyến tính theo từng ý' : ''})
                      </span>
                      <span>{formatPoints(partPoints.part2Points)} điểm</span>
                    </div>
                    <div className="space-y-3">
                      {renderQuestionList(
                        tfQuestions,
                        mcqQuestions.length + multiSelectQuestions.length + 1,
                      )}
                    </div>
                  </section>
                )}

                {shortQuestions.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-50 px-3.5 py-2 text-xs font-extrabold text-sky-900 dark:bg-sky-950/50 dark:text-sky-200">
                      <span>PHẦN IV. Câu trả lời ngắn ({shortQuestions.length} câu)</span>
                      <span>{formatPoints(partPoints.part3Points)} điểm</span>
                    </div>
                    <div className="space-y-3">
                      {renderQuestionList(
                        shortQuestions,
                        mcqQuestions.length + multiSelectQuestions.length + tfQuestions.length + 1,
                      )}
                    </div>
                  </section>
                )}

                {dropdownQuestions.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-violet-50 px-3.5 py-2 text-xs font-extrabold text-violet-900 dark:bg-violet-950/50 dark:text-violet-200">
                      <span>PHẦN V. Câu ghép nối Dropdown ({dropdownQuestions.length} câu)</span>
                    </div>
                    <div className="space-y-3">
                      {renderQuestionList(
                        dropdownQuestions,
                        mcqQuestions.length +
                          multiSelectQuestions.length +
                          tfQuestions.length +
                          shortQuestions.length +
                          1,
                      )}
                    </div>
                  </section>
                )}

                {writingQuestions.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-teal-50 px-3.5 py-2 text-xs font-extrabold text-teal-900 dark:bg-teal-950/50 dark:text-teal-200">
                      <span>Writing • Tự luận ({writingQuestions.length} bài)</span>
                    </div>
                    <div className="space-y-3">
                      {renderQuestionList(
                        writingQuestions,
                        mcqQuestions.length +
                          multiSelectQuestions.length +
                          tfQuestions.length +
                          shortQuestions.length +
                          dropdownQuestions.length +
                          1,
                      )}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </ListeningPlaybackProvider>
  );
};
