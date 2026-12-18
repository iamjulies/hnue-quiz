import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardCopy,
  FileJson,
  FileText,
  FileUp,
  Loader2,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  DIFFICULTY_OPTIONS,
  ENGLISH_PART_CONFIGS,
  findMatchingCourseExamPreset,
  QUIZ_PURPOSE_OPTIONS,
  resolveDifficultyDistribution,
  type DifficultyRatios,
  type EnglishPartKey,
  type EnglishPartsSelection,
  type PromptDifficulty,
  type QuizBatchPlan,
  type QuizPurpose,
  type TrueFalseSubItemOption,
} from '../../lib/ai';
import { getTrueFalseSubLabel } from '../../lib/scoring';
import { CustomSelect } from '../CustomSelect';
import {
  QuizDifficultyBadge,
  inferQuizDifficultyFromPromptMatrix,
} from '../QuizDifficultyBadge';
import type { Difficulty, QuizFormat, QuizLanguage } from '../../types/database';
import {
  formatBytes,
  MAX_FILES,
  type UploadedFileItem,
} from './quizDraftHelpers';
import { ClampedNumberInput } from '../ClampedNumberInput';

interface AiGeneratorPanelProps {
  activeTab: 'ai' | 'prompt' | 'manual';
  setActiveTab: (tab: 'ai' | 'prompt' | 'manual') => void;
  topic: string;
  setTopic: (val: string) => void;
  topicHistory: string[];
  renderHistoryChips: (items: string[], onPick: (val: string) => void) => React.ReactNode;
  isEnglishCourse: boolean;
  isEducationPsychCourse: boolean;
  isPhilosophyCourse?: boolean;
  courseName?: string;
  courseCode?: string;
  timeLimit: number;
  setTimeLimit: (val: number) => void;
  englishParts: EnglishPartsSelection;
  activeEnglishPartsCount: number;
  englishTotalQuestions: number;
  onToggleEnglishPart: (key: EnglishPartKey) => void;
  onChangeEnglishPartCount: (key: EnglishPartKey, rawValue: number) => void;
  quizFormat: QuizFormat;
  setQuizFormat: (fmt: QuizFormat) => void;
  questionCount: number;
  setQuestionCount: (val: number) => void;
  mcqPartCount: number;
  setMcqPartCount: (val: number) => void;
  tfQuestionCount: number;
  setTfQuestionCount: (val: number) => void;
  shortAnswerPartCount: number;
  setShortAnswerPartCount: (val: number) => void;
  multiSelectPartCount: number;
  setMultiSelectPartCount: (val: number) => void;
  dropdownMatchPartCount: number;
  setDropdownMatchPartCount: (val: number) => void;
  tfSubItemCount: TrueFalseSubItemOption;
  setTfSubItemCount: (val: TrueFalseSubItemOption) => void;
  difficulty: PromptDifficulty;
  setDifficulty: (val: PromptDifficulty) => void;
  customDifficultyRatios: DifficultyRatios;
  setCustomDifficultyRatios: (val: DifficultyRatios) => void;
  setQuizDifficulty: (val: Difficulty) => void;
  purpose: QuizPurpose;
  setPurpose: (val: QuizPurpose) => void;
  language?: QuizLanguage;
  uploadedFiles: UploadedFileItem[];
  totalUploadedSize: number;
  totalBinarySize: number;
  exceedsEdgeLimit: boolean;
  binaryFiles: UploadedFileItem[];
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveFile: (id: string) => void;
  sourceText: string;
  setSourceText: (val: string) => void;
  totalRequestedQuestions: number;
  generating: boolean;
  elapsedSeconds: number;
  aiBatchProgress?: { current: number; total: number; label: string } | null;
  onGenerateAI: () => void;
  promptText: string;
  promptBatches?: QuizBatchPlan[];
  batchPrompts?: string[];
  copiedPrompt: boolean;
  onCopyPrompt: () => void;
  onCopyBatchPrompt?: (text: string) => void;
  rawJsonInput: string;
  setRawJsonInput: (val: string) => void;
  importingJson: boolean;
  onImportJson: () => void;
  onJsonFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

export const AiGeneratorPanel: React.FC<AiGeneratorPanelProps> = ({
  activeTab,
  setActiveTab,
  topic,
  setTopic,
  topicHistory,
  renderHistoryChips,
  isEnglishCourse,
  isEducationPsychCourse,
  courseName,
  courseCode,
  timeLimit,
  setTimeLimit,
  englishParts,
  activeEnglishPartsCount,
  englishTotalQuestions,
  onToggleEnglishPart,
  onChangeEnglishPartCount,
  quizFormat,
  setQuizFormat,
  questionCount,
  setQuestionCount,
  mcqPartCount,
  setMcqPartCount,
  tfQuestionCount,
  setTfQuestionCount,
  shortAnswerPartCount,
  setShortAnswerPartCount,
  multiSelectPartCount,
  setMultiSelectPartCount,
  dropdownMatchPartCount,
  setDropdownMatchPartCount,
  tfSubItemCount,
  setTfSubItemCount,
  difficulty,
  setDifficulty,
  customDifficultyRatios,
  setCustomDifficultyRatios,
  setQuizDifficulty,
  purpose,
  setPurpose,
  language = 'vi',
  uploadedFiles,
  totalUploadedSize,
  totalBinarySize,
  exceedsEdgeLimit,
  binaryFiles,
  onFileUpload,
  onRemoveFile,
  sourceText,
  setSourceText,
  totalRequestedQuestions,
  generating,
  elapsedSeconds,
  aiBatchProgress = null,
  onGenerateAI,
  promptText,
  promptBatches = [],
  batchPrompts = [],
  copiedPrompt,
  onCopyPrompt,
  onCopyBatchPrompt,
  rawJsonInput,
  setRawJsonInput,
  importingJson,
  onImportJson,
  onJsonFileUpload,
}) => {
  const [useBatchedPrompt, setUseBatchedPrompt] = useState(true);
  const [activeBatchIdx, setActiveBatchIdx] = useState(0);
  const [copiedBatchIdx, setCopiedBatchIdx] = useState<number | null>(null);

  const hasBatches = promptBatches.length > 1 && batchPrompts.length === promptBatches.length;
  const safeBatchIdx = hasBatches ? Math.min(activeBatchIdx, promptBatches.length - 1) : 0;
  const displayedPrompt =
    hasBatches && useBatchedPrompt ? batchPrompts[safeBatchIdx] : promptText;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-5 flex flex-wrap gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setActiveTab('ai')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
            activeTab === 'ai'
              ? 'bg-indigo-600 text-white'
              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          <Sparkles className="h-4 w-4" /> 1. Up tài liệu & AI tạo đề
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('prompt')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
            activeTab === 'prompt'
              ? 'bg-indigo-600 text-white'
              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          <ClipboardCopy className="h-4 w-4" /> 2. Copy Prompt (Free vô hạn)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('manual')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
            activeTab === 'manual'
              ? 'bg-indigo-600 text-white'
              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
          }`}
        >
          <FileText className="h-4 w-4" /> 3. Tự soạn thủ công
        </button>
      </div>

      {(activeTab === 'ai' || activeTab === 'prompt') && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="min-w-0 sm:col-span-2">
              <input
                type="text"
                list="hnue-topic-history"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder={
                  isEnglishCourse
                    ? 'Chủ đề / Unit (VD: Unit 4 - Travel, Cambridge B1 PET)'
                    : 'Chủ đề trọng tâm (VD: Cân bằng phức chất)'
                }
                className="w-full min-w-0 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
              />
              {renderHistoryChips(topicHistory, setTopic)}
            </div>
            {isEnglishCourse ? (
              <div className="inline-flex min-w-0 items-center justify-center self-start rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-sm font-bold text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200">
                Tổng: {englishTotalQuestions} câu
              </div>
            ) : quizFormat === 'mcq_only' ? (
              <div className="relative flex min-w-0 items-center self-start">
                <ClampedNumberInput
                  value={questionCount}
                  onChangeValue={setQuestionCount}
                  min={10}
                  max={100}
                  aria-label="Số câu 4 lựa chọn (10–100)"
                  className="w-full min-w-0 rounded-xl border border-slate-300 bg-slate-50 py-2 pr-24 pl-3 text-sm font-semibold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                />
                <span className="pointer-events-none absolute right-3 text-[11px] font-semibold text-slate-400">
                  câu (10–100)
                </span>
              </div>
            ) : quizFormat === 'true_false_only' ? (
              <div className="min-w-0 self-start">
                <CustomSelect
                  value={String(tfQuestionCount)}
                  onChange={(val) => setTfQuestionCount(Number(val))}
                  options={[2, 4, 6, 8, 10, 12, 16, 20].map((n) => ({
                    value: String(n),
                    label: isEducationPsychCourse
                      ? `${n} câu Đúng/Sai (${
                          tfSubItemCount === 'auto_4_10' ? '4–10' : tfSubItemCount
                        } ý/câu)`
                      : `${n} câu Đúng/Sai (${n * 4} ý)`,
                  }))}
                  triggerClassName="rounded-xl border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-sm font-semibold text-emerald-900 focus:border-emerald-500 focus:bg-white dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200 dark:focus:bg-slate-950 love:border-pink-200 love:bg-white love:text-rose-950"
                />
              </div>
            ) : quizFormat === 'short_answer_only' ? (
              <div className="min-w-0 self-start">
                <CustomSelect
                  value={String(shortAnswerPartCount)}
                  onChange={(val) => setShortAnswerPartCount(Number(val))}
                  options={[2, 4, 6, 8, 10, 12, 16, 20].map((n) => ({
                    value: String(n),
                    label: `${n} câu Trả lời ngắn`,
                  }))}
                  triggerClassName="rounded-xl border border-sky-300 bg-sky-50/70 px-3 py-2 text-sm font-semibold text-sky-900 focus:border-sky-500 focus:bg-white dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200 dark:focus:bg-slate-950 love:border-pink-200 love:bg-white love:text-rose-950"
                />
              </div>
            ) : (
              <div className="inline-flex min-w-0 flex-wrap items-center justify-center gap-1 self-start rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-extrabold text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200">
                {[
                  mcqPartCount > 0 ? `${mcqPartCount} MCQ` : '',
                  multiSelectPartCount > 0 ? `${multiSelectPartCount} Chọn nhiều` : '',
                  tfQuestionCount > 0 ? `${tfQuestionCount} Đ/S` : '',
                  shortAnswerPartCount > 0 ? `${shortAnswerPartCount} TLN` : '',
                  dropdownMatchPartCount > 0 ? `${dropdownMatchPartCount} Dropdown` : '',
                ]
                  .filter(Boolean)
                  .join(' + ')}
              </div>
            )}
            <div className="min-w-0 self-start">
              <CustomSelect<PromptDifficulty>
                value={difficulty}
                onChange={(nextDiff) => {
                  setDifficulty(nextDiff);
                  setQuizDifficulty(
                    inferQuizDifficultyFromPromptMatrix(nextDiff, customDifficultyRatios),
                  );
                }}
                options={[
                  ...DIFFICULTY_OPTIONS.map((opt) => ({
                    value: opt.value as PromptDifficulty,
                    label: opt.selectLabel,
                  })),
                  {
                    value: 'custom' as PromptDifficulty,
                    label: 'Tùy chỉnh tỉ lệ / số câu...',
                  },
                ]}
                triggerClassName="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:bg-white love:text-rose-950"
              />
            </div>
          </div>

          {difficulty === 'custom' && (() => {
            const dist = resolveDifficultyDistribution(
              'custom',
              totalRequestedQuestions,
              customDifficultyRatios,
            );
            const predictedQuizDiff = inferQuizDifficultyFromPromptMatrix(
              'custom',
              customDifficultyRatios,
            );
            const updateRatio = (field: keyof DifficultyRatios, rawVal: number) => {
              const clamped = Math.max(0, Math.min(100, Math.round(rawVal)));
              const remaining = 100 - clamped;
              const otherKeys = (['easy', 'medium', 'hard'] as const).filter((k) => k !== field);
              const [k1, k2] = otherKeys;
              const prevOtherSum = customDifficultyRatios[k1] + customDifficultyRatios[k2];
              let nextK1 = 0;
              let nextK2 = 0;
              if (prevOtherSum > 0) {
                nextK1 = Math.round((customDifficultyRatios[k1] / prevOtherSum) * remaining);
                nextK2 = Math.max(0, remaining - nextK1);
              } else {
                nextK1 = remaining;
                nextK2 = 0;
              }
              const nextRatios: DifficultyRatios = {
                ...customDifficultyRatios,
                [field]: clamped,
                [k1]: nextK1,
                [k2]: nextK2,
              };
              setCustomDifficultyRatios(nextRatios);
              setQuizDifficulty(inferQuizDifficultyFromPromptMatrix('custom', nextRatios));
            };

            return (
              <div className="space-y-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-3.5 dark:border-indigo-900/50 dark:bg-indigo-950/20 love:border-pink-200 love:bg-pink-50/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                      Tùy chỉnh tỉ lệ Dễ / Trung bình / Khó
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Dự kiến bộ đề:
                      <QuizDifficultyBadge difficulty={predictedQuizDiff} compact />
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { label: '80% Dễ • 20% TB', ratios: { easy: 80, medium: 20, hard: 0 } },
                      { label: '50% TB • 50% Khó', ratios: { easy: 0, medium: 50, hard: 50 } },
                      { label: '100% Khó', ratios: { easy: 0, medium: 0, hard: 100 } },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setCustomDifficultyRatios(preset.ratios);
                          setQuizDifficulty(
                            inferQuizDifficultyFromPromptMatrix('custom', preset.ratios),
                          );
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-600 transition hover:border-indigo-300 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-3">
                  {(
                    [
                      {
                        key: 'easy' as const,
                        label: 'Dễ (Easy)',
                        count: dist.easyCount,
                        accentCls: 'accent-emerald-600',
                        badgeCls: 'text-emerald-700 dark:text-emerald-300',
                      },
                      {
                        key: 'medium' as const,
                        label: 'Trung bình',
                        count: dist.mediumCount,
                        accentCls: 'accent-indigo-600',
                        badgeCls: 'text-indigo-700 dark:text-indigo-300',
                      },
                      {
                        key: 'hard' as const,
                        label: 'Khó (Hard)',
                        count: dist.hardCount,
                        accentCls: 'accent-rose-600',
                        badgeCls: 'text-rose-700 dark:text-rose-300',
                      },
                    ] as const
                  ).map((item) => (
                    <div
                      key={item.key}
                      className="rounded-xl border border-slate-200/80 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className={`text-xs font-extrabold ${item.badgeCls}`}>
                          {item.label}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {item.count} câu
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={customDifficultyRatios[item.key]}
                          onChange={(e) => updateRatio(item.key, Number(e.target.value))}
                          aria-label={`Tỉ lệ ${item.label}`}
                          className={`h-1.5 flex-1 cursor-pointer ${item.accentCls}`}
                        />
                        <div className="relative w-16 shrink-0">
                          <ClampedNumberInput
                            value={customDifficultyRatios[item.key]}
                            onChangeValue={(v) => updateRatio(item.key, v)}
                            min={0}
                            max={100}
                            aria-label={`Phần trăm ${item.label}`}
                            className="w-full rounded-lg border border-slate-300 bg-slate-50 py-1 pr-5 pl-2 text-right text-xs font-bold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                          <span className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-[11px] font-bold text-slate-400">
                            %
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 love:border-pink-200 love:bg-pink-50/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                  Mục đích bộ đề
                </span>
                {language === 'en' && (
                  <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                    🌐 Đang soạn bằng Tiếng Anh học thuật
                  </span>
                )}
              </div>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {QUIZ_PURPOSE_OPTIONS.find((opt) => opt.value === purpose)?.hint}
              </span>
            </div>
            <div
              className="grid gap-1.5 sm:grid-cols-2"
              role="radiogroup"
              aria-label="Mục đích bộ đề"
            >
              {QUIZ_PURPOSE_OPTIONS.map((opt) => {
                const isActive = purpose === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    onClick={() => setPurpose(opt.value)}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                      isActive
                        ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <span>{opt.icon}</span>
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
            {purpose === 'learn_new' && difficulty === 'hard' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-[11px] text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                <span>
                  Đang chọn mức <strong>Khó</strong> cho chế độ <strong>Học bài mới</strong> — bạn có muốn chuyển sang phân bổ nhẹ hơn (ưu tiên hiểu khái niệm nền) không?
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setDifficulty('easy');
                      setQuizDifficulty('easy');
                    }}
                    className="rounded-lg bg-emerald-600 px-2.5 py-1 font-bold text-white transition hover:bg-emerald-700"
                  >
                    Chuyển sang Dễ
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDifficulty('mixed');
                      setQuizDifficulty('medium');
                    }}
                    className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 font-bold text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-700 dark:bg-slate-900 dark:text-emerald-200"
                  >
                    Ma trận chuẩn
                  </button>
                </div>
              </div>
            )}
          </div>

          {!isEnglishCourse && (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                  {isEducationPsychCourse
                    ? 'Cấu trúc đề Tâm lí học giáo dục (mỗi ý Đ/S = 1 trọng số)'
                    : 'Cấu trúc dạng câu hỏi (chuẩn GDPT 2025 • trọng số 4 : 1)'}
                </span>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {isEducationPsychCourse
                    ? 'Câu Đúng/Sai 4–10 ý (mỗi ý đúng = 1 điểm trọng số)'
                    : '1 câu Đúng/Sai = 4× trọng số 1 câu 4 lựa chọn'}
                </span>
              </div>

              {(() => {
                const matchedPreset = findMatchingCourseExamPreset({ courseCode, courseName });
                if (!matchedPreset) return null;

                const isPresetActive =
                  timeLimit === matchedPreset.durationMinutes &&
                  quizFormat === matchedPreset.formatMode &&
                  (matchedPreset.formatMode === 'mcq_only'
                    ? questionCount === matchedPreset.mcq
                    : matchedPreset.formatMode === 'mixed_gdpt_2025'
                      ? mcqPartCount === matchedPreset.mcq &&
                        tfQuestionCount === matchedPreset.tf &&
                        shortAnswerPartCount === matchedPreset.short &&
                        (matchedPreset.tfSubItemCount === undefined ||
                          tfSubItemCount === matchedPreset.tfSubItemCount)
                      : matchedPreset.formatMode === 'true_false_only'
                        ? tfQuestionCount === matchedPreset.tf
                        : shortAnswerPartCount === matchedPreset.short);

                const applyPreset = () => {
                  setQuizFormat(matchedPreset.formatMode);
                  if (matchedPreset.formatMode === 'mcq_only') {
                    setQuestionCount(matchedPreset.mcq);
                  } else if (matchedPreset.formatMode === 'mixed_gdpt_2025') {
                    setMcqPartCount(matchedPreset.mcq);
                    setTfQuestionCount(matchedPreset.tf);
                    setShortAnswerPartCount(matchedPreset.short);
                    if (matchedPreset.tfSubItemCount !== undefined) {
                      setTfSubItemCount(matchedPreset.tfSubItemCount);
                    }
                  } else if (matchedPreset.formatMode === 'true_false_only') {
                    setTfQuestionCount(matchedPreset.tf);
                  } else if (matchedPreset.formatMode === 'short_answer_only') {
                    setShortAnswerPartCount(matchedPreset.short);
                  }
                  setTimeLimit(matchedPreset.durationMinutes);
                };

                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 dark:border-amber-900/50 dark:bg-amber-950/30">
                    <span className="text-[11px] font-bold text-amber-900 dark:text-amber-200">
                      Gợi ý chuẩn môn {matchedPreset.courseLabel}:
                    </span>
                    <button
                      type="button"
                      onClick={applyPreset}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                        isPresetActive
                          ? 'border-amber-500 bg-amber-500 text-white shadow-xs'
                          : 'border-amber-300 bg-white text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-950/60'
                      }`}
                    >
                      {matchedPreset.buttonLabel}
                    </button>
                  </div>
                );
              })()}

              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {(
                  [
                    {
                      value: 'mcq_only',
                      label: 'Chỉ 4 phương án (Phần I)',
                      sub: 'Trắc nghiệm A, B, C, D truyền thống',
                    },
                    {
                      value: 'true_false_only',
                      label: isEducationPsychCourse
                        ? 'Chỉ Đúng/Sai (4–10 ý)'
                        : 'Chỉ Đúng/Sai 4 ý (Phần II)',
                      sub: isEducationPsychCourse
                        ? 'Chấm tuyến tính đều theo từng ý'
                        : 'Chấm bậc thang 0.4 / 1.0 / 2.0 / 4.0',
                    },
                    {
                      value: 'short_answer_only',
                      label: 'Chỉ Trả lời ngắn (Phần III)',
                      sub: 'Đáp số nguyên / thập phân THPT (1×)',
                    },
                    {
                      value: 'mixed_gdpt_2025',
                      label: 'Kết hợp GDPT 2025',
                      sub: 'Tùy chọn Phần I + Phần II + Phần III',
                    },
                  ] as const
                ).map((opt) => {
                  const active = quizFormat === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setQuizFormat(opt.value)}
                      className={`rounded-xl border px-3 py-2 text-left transition ${
                        active
                          ? 'border-indigo-500 bg-white ring-2 ring-indigo-500/20 dark:border-indigo-500 dark:bg-slate-900'
                          : 'border-slate-200 bg-white/60 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/50 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {opt.label}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {opt.sub}
                      </div>
                    </button>
                  );
                })}
              </div>

              {isEducationPsychCourse && quizFormat !== 'mcq_only' && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3 py-2 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                  <span className="text-[11px] font-bold text-emerald-900 dark:text-emerald-200">
                    Số ý mỗi câu Đúng/Sai (PSYC101 • 4–10 ý):
                  </span>
                  <div className="w-full min-w-0 sm:w-64">
                    <CustomSelect
                      value={String(tfSubItemCount)}
                      onChange={(rawVal) => {
                        setTfSubItemCount(
                          rawVal === 'auto_4_10'
                            ? 'auto_4_10'
                            : (Number(rawVal) as TrueFalseSubItemOption),
                        );
                      }}
                      size="sm"
                      align="right"
                      options={[
                        { value: 'auto_4_10', label: 'Linh hoạt 4–10 ý/câu (AI tự chọn)' },
                        ...[4, 5, 6, 7, 8, 9, 10].map((cnt) => ({
                          value: String(cnt),
                          label: `Cố định ${cnt} ý/câu (a–${getTrueFalseSubLabel(cnt - 1)})`,
                        })),
                      ]}
                      triggerClassName="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-bold text-emerald-900 focus:border-emerald-500 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-200 love:border-pink-200 love:bg-white love:text-rose-950"
                    />
                  </div>
                </div>
              )}

              {quizFormat === 'mixed_gdpt_2025' && (
                <div className="space-y-2.5 rounded-xl border border-indigo-200/80 bg-white p-3 dark:border-indigo-900/50 dark:bg-slate-900">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                        Phần I — 4 phương án (0–80 câu • 1×)
                      </label>
                      <ClampedNumberInput
                        min={0}
                        max={80}
                        value={mcqPartCount}
                        onChangeValue={(clamped) => {
                          if (
                            clamped === 0 &&
                            tfQuestionCount === 0 &&
                            shortAnswerPartCount === 0 &&
                            multiSelectPartCount === 0 &&
                            dropdownMatchPartCount === 0
                          ) {
                            setMcqPartCount(1);
                            return;
                          }
                          setMcqPartCount(clamped);
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                      />
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {[12, 20, 24, 50, 64].map((presetMcq) => (
                          <button
                            key={presetMcq}
                            type="button"
                            onClick={() => setMcqPartCount(presetMcq)}
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold transition ${
                              mcqPartCount === presetMcq
                                ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300'
                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {presetMcq} câu
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                        {isEducationPsychCourse
                          ? `Phần II — Đúng/Sai ${
                              tfSubItemCount === 'auto_4_10' ? '4–10' : tfSubItemCount
                            } ý (0–20)`
                          : 'Phần II — Đúng/Sai 4 ý (0–20 câu • 4×)'}
                      </label>
                      <ClampedNumberInput
                        min={0}
                        max={20}
                        value={tfQuestionCount}
                        onChangeValue={(clamped) => {
                          if (
                            clamped === 0 &&
                            mcqPartCount === 0 &&
                            shortAnswerPartCount === 0 &&
                            multiSelectPartCount === 0 &&
                            dropdownMatchPartCount === 0
                          ) {
                            setTfQuestionCount(1);
                            return;
                          }
                          setTfQuestionCount(clamped);
                        }}
                        className="w-full rounded-lg border border-emerald-300 bg-emerald-50/40 px-3 py-1.5 text-sm font-bold text-emerald-900 outline-none focus:border-emerald-500 focus:bg-white dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200 dark:focus:bg-emerald-950/40"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-sky-800 dark:text-sky-300">
                        Phần III — Trả lời ngắn (0–20 câu • 1×)
                      </label>
                      <ClampedNumberInput
                        min={0}
                        max={20}
                        value={shortAnswerPartCount}
                        onChangeValue={(clamped) => {
                          if (
                            clamped === 0 &&
                            mcqPartCount === 0 &&
                            tfQuestionCount === 0 &&
                            multiSelectPartCount === 0 &&
                            dropdownMatchPartCount === 0
                          ) {
                            setShortAnswerPartCount(1);
                            return;
                          }
                          setShortAnswerPartCount(clamped);
                        }}
                        className="w-full rounded-lg border border-sky-300 bg-sky-50/40 px-3 py-1.5 text-sm font-bold text-sky-900 outline-none focus:border-sky-500 focus:bg-white dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-200 dark:focus:bg-sky-950/40"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-amber-800 dark:text-amber-300">
                        Chọn nhiều đáp án đúng (0–20 câu • 1×)
                      </label>
                      <ClampedNumberInput
                        min={0}
                        max={20}
                        value={multiSelectPartCount}
                        onChangeValue={(clamped) => {
                          if (
                            clamped === 0 &&
                            mcqPartCount === 0 &&
                            tfQuestionCount === 0 &&
                            shortAnswerPartCount === 0 &&
                            dropdownMatchPartCount === 0
                          ) {
                            setMultiSelectPartCount(1);
                            return;
                          }
                          setMultiSelectPartCount(clamped);
                        }}
                        className="w-full rounded-lg border border-amber-300 bg-amber-50/40 px-3 py-1.5 text-sm font-bold text-amber-900 outline-none focus:border-amber-500 focus:bg-white dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200 dark:focus:bg-amber-950/40"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-violet-800 dark:text-violet-300">
                        Ghép nối Dropdown (0–20 câu • 1×)
                      </label>
                      <ClampedNumberInput
                        min={0}
                        max={20}
                        value={dropdownMatchPartCount}
                        onChangeValue={(clamped) => {
                          if (
                            clamped === 0 &&
                            mcqPartCount === 0 &&
                            tfQuestionCount === 0 &&
                            shortAnswerPartCount === 0 &&
                            multiSelectPartCount === 0
                          ) {
                            setDropdownMatchPartCount(1);
                            return;
                          }
                          setDropdownMatchPartCount(clamped);
                        }}
                        className="w-full rounded-lg border border-violet-300 bg-violet-50/40 px-3 py-1.5 text-sm font-bold text-violet-900 outline-none focus:border-violet-500 focus:bg-white dark:border-violet-800 dark:bg-violet-950/30 dark:text-violet-200 dark:focus:bg-violet-950/40"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Gợi ý nhanh:
                      </span>
                      {isEducationPsychCourse && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setQuizFormat('mixed_gdpt_2025');
                              setMcqPartCount(64);
                              setTfQuestionCount(4);
                              setShortAnswerPartCount(0);
                              setTfSubItemCount(4);
                            }}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                              mcqPartCount === 64 &&
                              tfQuestionCount === 4 &&
                              shortAnswerPartCount === 0 &&
                              tfSubItemCount === 4
                                ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:border-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'border-emerald-200 bg-emerald-50/60 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300'
                            }`}
                          >
                            TLGD 68 câu (64 ABCD + 4 Đ/S 4 ý • 0,125đ/ý)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setQuizFormat('mixed_gdpt_2025');
                              setMcqPartCount(20);
                              setTfQuestionCount(4);
                              setShortAnswerPartCount(0);
                              setTfSubItemCount('auto_4_10');
                            }}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                              mcqPartCount === 20 &&
                              tfQuestionCount === 4 &&
                              shortAnswerPartCount === 0 &&
                              tfSubItemCount === 'auto_4_10'
                                ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:border-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'border-emerald-200 bg-emerald-50/60 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300'
                            }`}
                          >
                            Chuẩn TLGD HNUE (20 MCQ + 4 Đ/S, mỗi câu 4–10 ý)
                          </button>
                        </>
                      )}
                      {[
                        { mcq: 12, tf: 4, short: 6, label: 'Chuẩn THPT 2025 (12 ABCD + 4 Đ/S + 6 TLN)' },
                        { mcq: 24, tf: 4, short: 0, label: '24 MCQ + 4 Đ/S (0.25đ / 1.0đ)' },
                        { mcq: 16, tf: 6, short: 0, label: '16 MCQ + 6 Đ/S' },
                        { mcq: 12, tf: 2, short: 4, label: '12 MCQ + 2 Đ/S + 4 TLN' },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setMcqPartCount(preset.mcq);
                            setTfQuestionCount(preset.tf);
                            setShortAnswerPartCount(preset.short);
                          }}
                          className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                            mcqPartCount === preset.mcq &&
                            tfQuestionCount === preset.tf &&
                            shortAnswerPartCount === preset.short
                              ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                      Tổng:{' '}
                      {mcqPartCount +
                        tfQuestionCount +
                        shortAnswerPartCount +
                        multiSelectPartCount +
                        dropdownMatchPartCount}{' '}
                      câu •{' '}
                      {isEducationPsychCourse && tfQuestionCount > 0 && tfSubItemCount === 'auto_4_10'
                        ? `${mcqPartCount + shortAnswerPartCount + multiSelectPartCount + dropdownMatchPartCount + tfQuestionCount * 4}–${mcqPartCount + shortAnswerPartCount + multiSelectPartCount + dropdownMatchPartCount + tfQuestionCount * 10} trọng số`
                        : `${
                            mcqPartCount +
                            shortAnswerPartCount +
                            multiSelectPartCount +
                            dropdownMatchPartCount +
                            tfQuestionCount *
                              (isEducationPsychCourse && typeof tfSubItemCount === 'number'
                                ? tfSubItemCount
                                : 4)
                          } trọng số`}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {isEnglishCourse && (
            <div className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/70 p-4 dark:border-sky-900/60 dark:bg-sky-950/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-sky-800 dark:text-sky-200">
                  <Sparkles className="h-3.5 w-3.5" />
                  Chế độ soạn đề Tiếng Anh chuẩn Cambridge B1 Preliminary (PET)
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                    Tổng: {englishTotalQuestions} câu
                  </span>
                  <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-700 dark:bg-sky-900/60 dark:text-sky-300">
                    CEFR A2–B1 • Giải thích Tiếng Việt
                  </span>
                </div>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {ENGLISH_PART_CONFIGS.map((cfg) => {
                  const rawCount = Number(englishParts[cfg.key]);
                  const isEnabled = Number.isFinite(rawCount) && rawCount > 0;
                  const isLastActive = isEnabled && activeEnglishPartsCount <= 1;

                  return (
                    <div
                      key={cfg.key}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if (!isLastActive) onToggleEnglishPart(cfg.key);
                      }}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ' ') && !isLastActive) {
                          e.preventDefault();
                          onToggleEnglishPart(cfg.key);
                        }
                      }}
                      title={isLastActive ? 'Cần chọn ít nhất 1 dạng bài' : undefined}
                      className={`flex cursor-pointer flex-col justify-between gap-2 rounded-xl border p-3 transition ${
                        isEnabled
                          ? 'border-sky-400 bg-white shadow-xs dark:border-sky-600 dark:bg-slate-900'
                          : 'border-slate-200/90 bg-white/50 opacity-75 hover:opacity-100 dark:border-slate-800 dark:bg-slate-950/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border text-[11px] transition ${
                              isEnabled
                                ? 'border-sky-600 bg-sky-600 text-white'
                                : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'
                            }`}
                          >
                            {isEnabled && <Check className="h-3 w-3 stroke-[3]" />}
                          </span>
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                            {cfg.shortTitle}
                          </span>
                        </div>

                        {isEnabled && (
                          <div
                            className="flex items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="number"
                              min={1}
                              max={cfg.maxCount}
                              value={rawCount}
                              onChange={(e) =>
                                onChangeEnglishPartCount(cfg.key, Number(e.target.value))
                              }
                              aria-label={`Số câu ${cfg.shortTitle}`}
                              className="w-14 rounded-lg border border-sky-300 bg-sky-50 px-2 py-1 text-center text-xs font-bold text-slate-900 outline-none focus:border-sky-500 focus:bg-white dark:border-sky-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                            />
                            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              câu
                            </span>
                          </div>
                        )}
                      </div>

                      <p className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                        {cfg.hint}
                      </p>
                    </div>
                  );
                })}
              </div>

              <p className="text-[11px] font-medium text-sky-800/85 dark:text-sky-300/85">
                Tick chọn một hoặc nhiều Part và điều chỉnh số câu từng phần (luôn giữ tối thiểu 1 mục).
              </p>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Tải lên tài liệu (PDF slide, DOCX, TXT, hoặc ảnh đề thi)
                </label>
                <span className="text-[11px] font-semibold text-slate-400">
                  {uploadedFiles.length}/{MAX_FILES} tệp • {formatBytes(totalUploadedSize)}/15 MB
                </span>
              </div>
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-5 text-center transition hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950">
                <FileUp className="mb-2 h-7 w-7 text-indigo-500" />
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Bấm chọn nhiều tệp PDF / DOCX / TXT / Ảnh cùng lúc
                </span>
                <span className="mt-1 text-[11px] text-slate-400">
                  Tối đa {MAX_FILES} tệp • 8MB/tệp • Tổng 15MB (AI chung khuyến nghị ≤ 6MB)
                </span>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.docx,.txt,.md,image/*"
                  onChange={onFileUpload}
                  className="hidden"
                />
              </label>

              {uploadedFiles.length > 0 && (
                <div className="space-y-1.5">
                  {uploadedFiles.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                        <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                          {f.name}
                        </span>
                        <span className="shrink-0 text-[11px] text-slate-400">
                          ({formatBytes(f.size)})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveFile(f.id)}
                        title="Xóa tệp này"
                        className="ml-2 rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {exceedsEdgeLimit && (
                <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Tổng tệp PDF/Ảnh đang là <strong>{formatBytes(totalBinarySize)}</strong> (vượt
                    ngưỡng ~6MB của Edge Function chung). Hãy xóa bớt tệp, nhập Key cá nhân trong
                    Cài đặt (hỗ trợ tới 15MB) hoặc dùng tab Copy Prompt.
                  </span>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Hoặc dán nội dung giáo trình / đề cương vào đây
              </label>
              <textarea
                rows={5}
                value={sourceText}
                onChange={(e) => setSourceText(e.target.value)}
                placeholder="Dán đoạn lý thuyết, phương trình phản ứng hoặc nội dung bài giảng..."
                className="w-full rounded-2xl border border-slate-300 bg-slate-50 p-3 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          {totalRequestedQuestions >= 50 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/70 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  Đề dài <strong>{totalRequestedQuestions} câu</strong> có thể mất nhiều thời gian xử lý hoặc bị cắt JSON khi tạo trực tiếp. Nếu tạo bị gián đoạn, khuyến khích dùng tab{' '}
                  <strong>Copy Prompt</strong> (dán vào Gemini / ChatGPT web) để nhận trọn vẹn bộ đề ổn định nhất.
                </span>
              </div>
              {activeTab === 'ai' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('prompt')}
                  className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-amber-700"
                >
                  Chuyển sang Copy Prompt
                </button>
              )}
            </div>
          )}

          {activeTab === 'ai' ? (
            <div className="space-y-3">
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={generating}
                  onClick={onGenerateAI}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-md transition hover:opacity-95 disabled:opacity-70"
                >
                  {generating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Wand2 className="h-4 w-4" />
                  )}
                  {generating
                    ? aiBatchProgress
                      ? `Đang tạo lượt ${aiBatchProgress.current}/${aiBatchProgress.total} (${aiBatchProgress.label})... (${elapsedSeconds}s)`
                      : `Đang phân tích tài liệu & soạn đề... (${elapsedSeconds}s)`
                    : totalRequestedQuestions > 25
                      ? `Tạo ${totalRequestedQuestions} câu (chia ${Math.max(2, promptBatches.length)} lượt)`
                      : 'Tạo câu hỏi bằng Gemini AI'}
                </button>
              </div>

              {generating && (
                <div className="flex items-start gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200">
                  <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-indigo-600 dark:text-indigo-400" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="font-bold">
                      {aiBatchProgress
                        ? `Đang tạo lượt ${aiBatchProgress.current}/${aiBatchProgress.total}: ${aiBatchProgress.label} (${elapsedSeconds}s)...`
                        : `AI đang xử lý tài liệu (${elapsedSeconds}s)...`}
                    </div>
                    {aiBatchProgress && (
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-indigo-200/80 dark:bg-indigo-900/60">
                        <div
                          className="h-full rounded-full bg-indigo-600 transition-all duration-300 dark:bg-indigo-400"
                          style={{
                            width: `${Math.round((aiBatchProgress.current / aiBatchProgress.total) * 100)}%`,
                          }}
                        />
                      </div>
                    )}
                    <p className="text-indigo-700/90 dark:text-indigo-300/90">
                      Tài liệu PDF hoặc nhiều trang có thể mất 20–60 giây mỗi lượt. Vui lòng không đóng tab này.
                    </p>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              {binaryFiles.length > 0 && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-300/70 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Bạn đang đính kèm <strong>{binaryFiles.length} tệp PDF/Ảnh</strong> (
                    {binaryFiles.map((f) => f.name).join(', ')}). Khi dán Prompt sang Gemini /
                    ChatGPT web, nhớ <strong>kéo thả các tệp này</strong> vào khung chat để AI đọc
                    đúng tài liệu nhé!
                  </span>
                </div>
              )}
              {hasBatches && (
                <div className="space-y-2 rounded-xl border border-indigo-200/80 bg-indigo-50/60 p-3 dark:border-indigo-900/60 dark:bg-indigo-950/25">
                  <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-bold text-indigo-900 dark:text-indigo-200">
                    <span>
                      Chia theo lượt (~20 câu/lượt — khuyên dùng cho đề &gt; 25 câu để tránh bị cắt JSON)
                    </span>
                    <input
                      type="checkbox"
                      checked={useBatchedPrompt}
                      onChange={(e) => setUseBatchedPrompt(e.target.checked)}
                      className="h-4 w-4 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  </label>
                  {useBatchedPrompt && (
                    <div className="flex flex-wrap gap-1.5">
                      {promptBatches.map((b, idx) => {
                        const active = idx === safeBatchIdx;
                        const wasCopied = copiedBatchIdx === idx;
                        return (
                          <button
                            key={b.index}
                            type="button"
                            onClick={() => setActiveBatchIdx(idx)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                              active
                                ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs'
                                : wasCopied
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                            }`}
                          >
                            {wasCopied && !active && <Check className="h-3 w-3" />}
                            Lượt {idx + 1}/{promptBatches.length}: {b.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {hasBatches && useBatchedPrompt
                    ? `Bước 1: Copy Prompt Lượt ${safeBatchIdx + 1}/${promptBatches.length} (${promptBatches[safeBatchIdx]?.label})`
                    : 'Bước 1: Copy Prompt này ném vào Gemini / ChatGPT web miễn phí'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (hasBatches && useBatchedPrompt && onCopyBatchPrompt) {
                      onCopyBatchPrompt(displayedPrompt);
                      setCopiedBatchIdx(safeBatchIdx);
                      window.setTimeout(() => setCopiedBatchIdx(null), 2000);
                    } else {
                      onCopyPrompt();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  {(hasBatches && useBatchedPrompt ? copiedBatchIdx === safeBatchIdx : copiedPrompt) ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <ClipboardCopy className="h-3.5 w-3.5" />
                  )}
                  {hasBatches && useBatchedPrompt
                    ? copiedBatchIdx === safeBatchIdx
                      ? `Đã copy Lượt ${safeBatchIdx + 1}`
                      : `Copy Prompt Lượt ${safeBatchIdx + 1}/${promptBatches.length}`
                    : copiedPrompt
                      ? 'Đã copy Prompt'
                      : 'Copy Prompt'}
                </button>
              </div>
              <pre className="max-h-32 overflow-auto rounded-xl bg-white p-3 text-[11px] text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                {displayedPrompt}
              </pre>

              <div className="space-y-2 pt-2">
                <span className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                  Bước 2: Dán đoạn JSON kết quả AI trả về hoặc chọn tệp .json từ máy
                </span>
                <textarea
                  rows={4}
                  value={rawJsonInput}
                  onChange={(e) => setRawJsonInput(e.target.value)}
                  placeholder='[{"content": "...", "options": ["...", "...", "...", "..."], "correct_index": 0, "explanation": "..."}]'
                  className="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={importingJson}
                    onClick={onImportJson}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {importingJson && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {importingJson
                      ? 'Đang xử lý JSON...'
                      : hasBatches && useBatchedPrompt
                        ? 'Dán & Nối thêm vào đề (không ghi đè)'
                        : 'Nhập danh sách câu hỏi từ JSON'}
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                    <FileJson className="h-3.5 w-3.5 text-indigo-500" />
                    Chọn file .json
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={onJsonFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'manual' && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Bấm <strong>"+ Thêm câu hỏi"</strong> bên dưới để tự soạn câu hỏi kèm công thức Hóa học{' '}
          <code>$\ce&#123;...&#125;$</code> và xem trước trực tiếp.
        </p>
      )}
    </div>
  );
};
