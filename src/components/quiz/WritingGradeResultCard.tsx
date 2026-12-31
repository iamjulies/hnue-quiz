import React, { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  PenLine,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  countEnglishWords,
  getWritingWordLengthStatus,
  parseWritingResponse,
  type WritingGradeResult,
} from '../../lib/writingTasks';
import type { Question } from '../../types/database';

interface WritingGradeResultCardProps {
  question: Question;
  rawResponse?: string | null;
  grade?: WritingGradeResult | null;
  grading?: boolean;
  gradeError?: string | null;
  onRetryGrade?: () => void;
}

const CRITERIA_LIST: Array<{
  key: keyof WritingGradeResult['criteria'];
  label: string;
  sub: string;
}> = [
  { key: 'content', label: '1. Content', sub: 'Đủ ý / notes / đúng trọng tâm' },
  {
    key: 'communicativeAchievement',
    label: '2. Communicative Achievement',
    sub: 'Định dạng Email / Article / Story & văn phong',
  },
  { key: 'organisation', label: '3. Organisation', sub: 'Chia đoạn & từ nối B1' },
  { key: 'language', label: '4. Language', sub: 'Từ vựng B1 & độ chuẩn ngữ pháp' },
];

function getCriterionTone(score: number): string {
  if (score >= 1.0) {
    return 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/35 dark:text-emerald-200';
  }
  if (score >= 0.75) {
    return 'border-sky-200 bg-sky-50/70 text-sky-900 dark:border-sky-800/70 dark:bg-sky-950/35 dark:text-sky-200';
  }
  if (score >= 0.5) {
    return 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200';
  }
  return 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-800/70 dark:bg-rose-950/35 dark:text-rose-200';
}

export const WritingGradeResultCard: React.FC<WritingGradeResultCardProps> = ({
  question,
  rawResponse,
  grade,
  grading = false,
  gradeError = null,
  onRetryGrade,
}) => {
  const [showEssay, setShowEssay] = useState(true);
  const [showModel, setShowModel] = useState(false);

  const parsedResp = parseWritingResponse(rawResponse);
  const essayText = parsedResp.text.trim();
  const wordCount = grade?.wordCount ?? countEnglishWords(essayText);
  const wordStatus = getWritingWordLengthStatus(wordCount);
  const fallbackModel = (question.explanation || '').trim();
  const displayModel = grade?.modelAnswer || fallbackModel;

  const taskBadge =
    grade?.taskKind === 'part1_email'
      ? 'Part 1 • Email'
      : grade?.chosenOption === 'story' || grade?.taskKind === 'part2_story'
        ? 'Part 2 • Story'
        : grade?.chosenOption === 'article' || grade?.taskKind === 'part2_article'
          ? 'Part 2 • Article'
          : parsedResp.selectedOption === 'story'
            ? 'Part 2 • Story'
            : parsedResp.selectedOption === 'article'
              ? 'Part 2 • Article'
              : 'PET Writing';

  return (
    <div className="space-y-4">
      {/* Top Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-teal-200/80 bg-teal-50/60 px-4 py-3 dark:border-teal-900/60 dark:bg-teal-950/30">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-2.5 py-1 text-xs font-extrabold text-white">
            <PenLine className="h-3.5 w-3.5" />
            {taskBadge}
          </span>
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${wordStatus.toneClass}`}
          >
            {wordStatus.badgeText}
          </span>
          {grade && (
            <span className="rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-800 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-200">
              {grade.cefrBandLabel}
            </span>
          )}
        </div>

        {grade && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-xl bg-white px-3 py-1 text-sm font-black text-teal-800 shadow-2xs dark:bg-slate-900 dark:text-teal-200">
              {grade.totalScore.toFixed(2)} / 5.00đ
            </span>
            <span className="rounded-xl bg-indigo-600 px-3 py-1 text-xs font-extrabold text-white shadow-2xs">
              PET: {grade.petScaleScore}/20
            </span>
          </div>
        )}
      </div>

      {/* Grading Pending / Error */}
      {grading && (
        <div className="flex items-center gap-3 rounded-2xl border border-teal-200 bg-teal-50/70 p-4 text-xs font-semibold text-teal-900 dark:border-teal-900/60 dark:bg-teal-950/35 dark:text-teal-200">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-teal-600 dark:text-teal-400" />
          <span>AI Giám khảo Cambridge B1 đang chấm bài theo 4 tiêu chí Rubric...</span>
        </div>
      )}

      {!grading && !grade && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-xs dark:border-amber-900/60 dark:bg-amber-950/35">
          <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">
                {gradeError || 'Bài viết này chưa được chấm điểm chi tiết bằng AI.'}
              </p>
              <p className="mt-0.5 opacity-85">
                Cần đăng nhập tài khoản (dùng GPT-5.4 Nano miễn phí) hoặc nhập Gemini API Key cá nhân trong Cài đặt.
              </p>
            </div>
          </div>
          {onRetryGrade && (
            <button
              type="button"
              onClick={onRetryGrade}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-teal-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Chấm bài bằng AI ngay
            </button>
          )}
        </div>
      )}

      {/* Rubric 4 Criteria Breakdown */}
      {grade && (
        <>
          {grade.criteria.content.score === 0 && (
            <div className="flex items-start gap-2 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>Quy tắc cứng Cambridge PET:</strong> Tiêu chí <strong>Content = 0.00</strong> (lạc đề hoặc chưa đạt ngưỡng tối thiểu) → tổng điểm bài viết này tự động bằng <strong>0.00/5.00</strong>.
              </span>
            </div>
          )}

          <div className="grid gap-2.5 sm:grid-cols-2">
            {CRITERIA_LIST.map((item) => {
              const crit = grade.criteria[item.key];
              const pct = Math.min(100, Math.round((crit.score / 1.25) * 100));
              return (
                <div
                  key={item.key}
                  className={`rounded-2xl border p-3.5 ${getCriterionTone(crit.score)}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-extrabold">{item.label}</div>
                      <div className="text-[10px] opacity-80">{item.sub}</div>
                    </div>
                    <span className="shrink-0 rounded-lg bg-white/90 px-2 py-0.5 text-xs font-black text-slate-900 dark:bg-slate-900/90 dark:text-white">
                      {crit.score.toFixed(2)} / 1.25
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                    <div
                      className="h-full rounded-full bg-current transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="mt-2 text-xs leading-relaxed opacity-95">{crit.feedbackVi}</p>
                </div>
              );
            })}
          </div>

          {grade.overallFeedbackVi && (
            <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/55 px-4 py-3 text-xs leading-relaxed text-indigo-950 dark:border-indigo-900/50 dark:bg-indigo-950/30 dark:text-indigo-100">
              <strong className="font-extrabold">Nhận xét tổng quát: </strong>
              {grade.overallFeedbackVi}
            </div>
          )}

          {/* Checklist Passed vs Missing */}
          {(grade.checklistPassed.length > 0 || grade.checklistMissing.length > 0) && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/45 p-3.5 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/20">
                <div className="mb-1.5 flex items-center gap-1.5 font-extrabold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" /> Ý đã đạt tốt
                </div>
                {grade.checklistPassed.length === 0 ? (
                  <p className="italic text-slate-500">Chưa ghi nhận tiêu chí đạt.</p>
                ) : (
                  <ul className="space-y-1 text-emerald-950 dark:text-emerald-100">
                    {grade.checklistPassed.map((line, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="font-bold text-emerald-600">✓</span>
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-2xl border border-amber-200/80 bg-amber-50/45 p-3.5 text-xs dark:border-amber-900/50 dark:bg-amber-950/20">
                <div className="mb-1.5 flex items-center gap-1.5 font-extrabold text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4" /> Ý còn thiếu / Cần cải thiện
                </div>
                {grade.checklistMissing.length === 0 ? (
                  <p className="italic text-emerald-700 dark:text-emerald-300">
                    Không thiếu yêu cầu bắt buộc nào!
                  </p>
                ) : (
                  <ul className="space-y-1 text-amber-950 dark:text-amber-100">
                    {grade.checklistMissing.map((line, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="font-bold text-amber-600">•</span>
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* Specific Errors & Corrections */}
          {grade.errors.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-rose-200/80 bg-rose-50/40 p-3.5 dark:border-rose-900/50 dark:bg-rose-950/20">
              <div className="text-xs font-extrabold text-rose-900 dark:text-rose-200">
                Lỗi cần sửa &amp; Gợi ý nâng cấp B1+ ({grade.errors.length} điểm):
              </div>
              <div className="space-y-2">
                {grade.errors.map((err, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-rose-200/70 bg-white/90 p-3 text-xs dark:border-rose-900/50 dark:bg-slate-900/85"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      {err.category && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {err.category}
                        </span>
                      )}
                      {err.wrong && (
                        <span className="rounded bg-rose-100 px-2 py-0.5 font-mono text-rose-800 line-through dark:bg-rose-950/60 dark:text-rose-300">
                          {err.wrong}
                        </span>
                      )}
                      <span className="font-bold text-slate-400">→</span>
                      {err.suggestion && (
                        <span className="rounded bg-emerald-100 px-2 py-0.5 font-mono font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                          {err.suggestion}
                        </span>
                      )}
                    </div>
                    {err.explanationVi && (
                      <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                        {err.explanationVi}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* User's Submitted Essay */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60">
        <button
          type="button"
          onClick={() => setShowEssay((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-extrabold text-slate-700 dark:text-slate-200"
        >
          <span>Bài viết bạn đã nộp ({wordCount} từ)</span>
          {showEssay ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {showEssay && (
          <div className="border-t border-slate-200/80 px-4 py-3 text-sm leading-relaxed whitespace-pre-line text-slate-800 dark:border-slate-800 dark:text-slate-100">
            {essayText || <span className="italic text-slate-400">(Không có nội dung)</span>}
          </div>
        )}
      </div>

      {/* Model Answer (~100 words B1+) */}
      {displayModel && (
        <div className="rounded-2xl border border-teal-200/80 bg-teal-50/40 dark:border-teal-900/50 dark:bg-teal-950/20">
          <button
            type="button"
            onClick={() => setShowModel((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-extrabold text-teal-800 dark:text-teal-200"
          >
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" />
              Bài mẫu tham khảo (~100 từ • B1+ / Xuất sắc)
            </span>
            {showModel ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {showModel && (
            <div className="border-t border-teal-200/70 px-4 py-3 text-sm leading-relaxed whitespace-pre-line text-slate-800 dark:border-teal-900/50 dark:text-slate-100">
              {displayModel}
            </div>
          )}
        </div>
      )}

      {grade?.gradedByModel && (
        <div className="flex items-center justify-between text-[10px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <BookOpen className="h-3 w-3" /> Chấm theo Cambridge B1 Preliminary Writing Rubric
          </span>
          <span>Model: {grade.gradedByModel}</span>
        </div>
      )}
    </div>
  );
};
