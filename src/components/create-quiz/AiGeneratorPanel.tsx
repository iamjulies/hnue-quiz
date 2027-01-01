import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ClipboardCopy,
  ClipboardPaste,
  FileJson,
  FileText,
  FileUp,
  FolderInput,
  Headphones,
  Loader2,
  Lock,
  Mic,
  PenLine,
  PlayCircle,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  AZURE_TEXT_MODEL_OPTIONS,
  DEFAULT_ENGLISH_PARTS,
  DEFAULT_PET_WRITING_PARTS,
  DEFAULT_THPT_ENGLISH_PARTS,
  DIFFICULTY_OPTIONS,
  findMatchingCourseExamPreset,
  GEMINI_TEXT_MODEL_OPTIONS,
  getEnglishCertificateConfigs,
  getEnglishCertificateLabel,
  hasThptEnglishParts,
  QUIZ_PURPOSE_OPTIONS,
  resolveDifficultyDistribution,
  resolveEnglishCertificateId,
  THPT_ENGLISH_PART_CONFIGS,
  THPT_STANDARD_PRESETS,
  type AiProviderMode,
  type ConvertImportAuditReport,
  type DifficultyRatios,
  type EnglishPartKey,
  type EnglishPartsSelection,
  type EnglishSkillId,
  type PromptDifficulty,
  type QuizBatchPlan,
  type QuizPurpose,
  type TrueFalseSubItemOption,
} from '../../lib/ai';
import { getTrueFalseSubLabel, isMatrixTheoryCourseContext } from '../../lib/scoring';
import { CustomSelect } from '../CustomSelect';
import { LiquidSegmentedTabs } from '../LiquidSegmentedTabs';
import {
  QuizDifficultyBadge,
  inferQuizDifficultyFromPromptMatrix,
} from '../QuizDifficultyBadge';
import type { Difficulty, QuizFormat, QuizLanguage } from '../../types/database';
import {
  formatBytes,
  isAudioUploadedItem,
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
  isThptCourse?: boolean;
  courseName?: string;
  courseCode?: string;
  timeLimit: number;
  setTimeLimit: (val: number) => void;
  englishParts: EnglishPartsSelection;
  activeEnglishPartsCount: number;
  englishTotalQuestions: number;
  onToggleEnglishPart: (key: EnglishPartKey) => void;
  onToggleEnglishSkill?: (skill: EnglishSkillId) => void;
  onChangeEnglishPartCount: (key: EnglishPartKey, rawValue: number) => void;
  onApplyThptEnglishPreset?: () => void;
  onApplyPetReadingPreset?: () => void;
  onApplyPetWritingPreset?: () => void;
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
  aiProvider?: AiProviderMode;
  setAiProvider?: (val: AiProviderMode) => void;
  azureModel?: string;
  setAzureModel?: (val: string) => void;
  geminiModel?: string;
  setGeminiModel?: (val: string) => void;
  personalKeyPresent?: boolean;
  isAdmin?: boolean;
  promptText: string;
  promptBatches?: QuizBatchPlan[];
  aiBatchCount?: number;
  batchPrompts?: string[];
  copiedPrompt: boolean;
  onCopyPrompt: () => void;
  onCopyBatchPrompt?: (text: string) => void;
  rawJsonInput: string;
  setRawJsonInput: (val: string) => void;
  importingJson: boolean;
  onImportJson: () => void;
  onJsonFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  promptMode?: 'generate' | 'convert';
  setPromptMode?: (val: 'generate' | 'convert') => void;
  convertHasAnswers?: boolean;
  setConvertHasAnswers?: (val: boolean) => void;
  convertExplanationMode?: 'generate' | 'keep_existing';
  setConvertExplanationMode?: (val: 'generate' | 'keep_existing') => void;
  convertInstruction?: string;
  setConvertInstruction?: (val: string) => void;
  convertImportReport?: ConvertImportAuditReport | null;
  convertPromptText?: string;
  onJumpToQuestionIndex?: (idx: number) => void;
  onOpenVideoGuide?: () => void;
  onOpenSmartPaste?: () => void;
  onOpenImportFromQuiz?: () => void;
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
  isThptCourse = false,
  courseName,
  courseCode,
  timeLimit,
  setTimeLimit,
  englishParts,
  activeEnglishPartsCount,
  englishTotalQuestions,
  onToggleEnglishPart,
  onToggleEnglishSkill,
  onChangeEnglishPartCount,
  onApplyThptEnglishPreset,
  onApplyPetReadingPreset,
  onApplyPetWritingPreset,
  quizFormat,
  setQuizFormat,
  questionCount: _questionCount,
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
  aiProvider = 'azure',
  setAiProvider,
  azureModel = 'gpt-5.4-nano',
  setAzureModel,
  geminiModel = 'auto',
  setGeminiModel,
  personalKeyPresent = false,
  isAdmin = false,
  promptText,
  promptBatches = [],
  aiBatchCount = 1,
  batchPrompts = [],
  copiedPrompt,
  onCopyPrompt,
  onCopyBatchPrompt,
  rawJsonInput,
  setRawJsonInput,
  importingJson,
  onImportJson,
  onJsonFileUpload,
  promptMode = 'generate',
  setPromptMode,
  convertHasAnswers = true,
  setConvertHasAnswers,
  convertExplanationMode = 'generate',
  setConvertExplanationMode,
  convertInstruction = '',
  setConvertInstruction,
  convertImportReport = null,
  convertPromptText = '',
  onJumpToQuestionIndex,
  onOpenVideoGuide,
  onOpenSmartPaste,
  onOpenImportFromQuiz,
}) => {
  const [useBatchedPrompt, setUseBatchedPrompt] = useState(true);
  const [activeBatchIdx, setActiveBatchIdx] = useState(0);
  const [copiedBatchIdx, setCopiedBatchIdx] = useState<number | null>(null);
  const [expandedPromptPreview, setExpandedPromptPreview] = useState(false);

  const activeCertId = resolveEnglishCertificateId({ courseCode, courseName });
  const activeCertLabel = getEnglishCertificateLabel(activeCertId);

  const [enabledSkills, setEnabledSkills] = useState<EnglishSkillId[]>(() => {
    const configs = getEnglishCertificateConfigs(activeCertId);
    const active = (['listening', 'reading', 'writing'] as EnglishSkillId[]).filter((sk) =>
      configs.some((c) => c.skill === sk && Number(englishParts[c.key]) > 0),
    );
    return active.length > 0 ? active : ['reading'];
  });

  useEffect(() => {
    const configs = getEnglishCertificateConfigs(activeCertId);
    const activeFromParts = (['listening', 'reading', 'writing'] as EnglishSkillId[]).filter(
      (sk) => configs.some((c) => c.skill === sk && Number(englishParts[c.key]) > 0),
    );
    if (activeFromParts.length > 0) {
      setEnabledSkills(activeFromParts);
    } else {
      setEnabledSkills(['reading']);
    }
  }, [activeCertId]);

  useEffect(() => {
    const configs = getEnglishCertificateConfigs(activeCertId);
    const activeFromParts = (['listening', 'reading', 'writing'] as EnglishSkillId[]).filter(
      (sk) => configs.some((c) => c.skill === sk && Number(englishParts[c.key]) > 0),
    );
    if (activeFromParts.length > 0) {
      setEnabledSkills((prev) => {
        const prevSet = new Set(prev);
        const changed =
          activeFromParts.length !== prev.length || activeFromParts.some((sk) => !prevSet.has(sk));
        return changed ? activeFromParts : prev;
      });
    }
  }, [activeCertId, englishParts]);

  const isMatrixTheoryCourse = isMatrixTheoryCourseContext({ courseCode, courseName });
  const isConvertMode = (activeTab === 'prompt' || activeTab === 'ai') && promptMode === 'convert';
  const hasBatches =
    !isConvertMode && promptBatches.length > 1 && batchPrompts.length === promptBatches.length;
  const safeBatchIdx = hasBatches ? Math.min(activeBatchIdx, promptBatches.length - 1) : 0;
  const displayedPrompt = isConvertMode
    ? convertPromptText
    : hasBatches && useBatchedPrompt
      ? batchPrompts[safeBatchIdx]
      : promptText;

  return (
    <div className="hnue-glass-surface rounded-2xl border border-slate-200 bg-white/95 p-5 dark:border-slate-800 dark:bg-slate-900/95">
      <div className="mb-5 flex justify-center border-b border-slate-100 pb-3 dark:border-slate-800">
        <LiquidSegmentedTabs<'prompt' | 'ai' | 'manual' | 'smart_paste' | 'import_quiz'>
          value={activeTab}
          onChange={(nextId) => {
            if (nextId === 'smart_paste') {
              onOpenSmartPaste?.();
              return;
            }
            if (nextId === 'import_quiz') {
              onOpenImportFromQuiz?.();
              return;
            }
            setActiveTab(nextId);
          }}
          wrap
          justify="center"
          ariaLabel="Chế độ & công cụ soạn bộ đề"
          itemClassName="text-xs px-3 py-2"
          items={[
            {
              id: 'prompt',
              label: 'Copy Prompt (Free vô hạn)',
              icon: <ClipboardCopy className="h-3.5 w-3.5" />,
            },
            {
              id: 'ai',
              label: 'AI từ tài liệu (API)',
              icon: <Sparkles className="h-3.5 w-3.5" />,
            },
            {
              id: 'manual',
              label: 'Tự soạn thủ công',
              icon: <FileText className="h-3.5 w-3.5" />,
            },
            ...(onOpenSmartPaste
              ? [
                  {
                    id: 'smart_paste' as const,
                    label: 'Dán đề thô',
                    icon: <ClipboardPaste className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />,
                  },
                ]
              : []),
            ...(onOpenImportFromQuiz
              ? [
                  {
                    id: 'import_quiz' as const,
                    label: 'Lấy từ đề cũ',
                    icon: <FolderInput className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />,
                  },
                ]
              : []),
          ]}
        />
      </div>

      {(activeTab === 'ai' || activeTab === 'prompt') && (
        <div className="space-y-4">
          {setPromptMode && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50/90 p-2.5 dark:border-slate-800 dark:bg-slate-950/70">
              <LiquidSegmentedTabs
                value={promptMode}
                onChange={setPromptMode}
                variant="compact"
                ariaLabel="Loại prompt"
                items={[
                  {
                    id: 'generate',
                    label: '✨ Tạo đề mới từ tài liệu',
                  },
                  {
                    id: 'convert',
                    label: '🔄 Chuyển đề có sẵn → JSON',
                  },
                ]}
              />
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {isConvertMode
                  ? 'Giữ nguyên 100% câu hỏi từ đề gốc & chuẩn hóa công thức'
                  : 'Tạo câu hỏi mới theo ma trận & độ khó đã chọn'}
              </span>
            </div>
          )}

          {isConvertMode ? (
            <div className="space-y-4 rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/20">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-extrabold text-slate-900 sm:text-sm dark:text-white">
                    Chuyển đổi đề thô có sẵn sang JSON chuẩn HNUE Quiz
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    AI sẽ tự phân loại đủ 6 dạng (MCQ 3/4/8 lựa chọn, Nhiều Đ/A, Đúng/Sai, Trả lời ngắn, Dropdown, PET Writing) &amp; cấu trúc PET Reading / Listening Audio.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                  <span className="rounded-lg bg-white px-2.5 py-1 text-indigo-700 shadow-2xs dark:bg-slate-900 dark:text-indigo-300">
                    {courseCode ? `${courseCode} — ` : ''}
                    {courseName || 'Học phần đại học'}
                  </span>
                  <span className="rounded-lg bg-white px-2.5 py-1 text-slate-700 shadow-2xs dark:bg-slate-900 dark:text-slate-200">
                    {language === 'en' ? '🌐 EN' : '🇻🇳 VI'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1.5 rounded-xl border border-slate-200/90 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    1. Trạng thái đề gốc
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setConvertHasAnswers?.(true)}
                      className={`rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${
                        convertHasAnswers
                          ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      ✅ Đã có sẵn đáp án
                    </button>
                    <button
                      type="button"
                      onClick={() => setConvertHasAnswers?.(false)}
                      className={`rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${
                        !convertHasAnswers
                          ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      🧠 Chưa có đáp án (AI tự giải)
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5 rounded-xl border border-slate-200/90 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    2. Giải thích (explanation)
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setConvertExplanationMode?.('generate')}
                      className={`rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${
                        convertExplanationMode === 'generate'
                          ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      ✍️ Tự viết giải thích ngắn gọn
                    </button>
                    <button
                      type="button"
                      onClick={() => setConvertExplanationMode?.('keep_existing')}
                      className={`rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${
                        convertExplanationMode === 'keep_existing'
                          ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      📌 Chỉ giữ giải thích có sẵn
                    </button>
                  </div>
                </div>
              </div>

              {setConvertInstruction && (
                <div className="space-y-2 rounded-xl border border-indigo-200/90 bg-white p-3.5 dark:border-indigo-900/60 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-extrabold text-indigo-900 dark:text-indigo-200">
                      🎯 Chỉ thị trích xuất của người ra đề (Ưu tiên cao nhất)
                    </label>
                    {convertInstruction.trim() && (
                      <button
                        type="button"
                        onClick={() => setConvertInstruction('')}
                        className="text-[11px] font-semibold text-slate-400 hover:text-rose-600"
                      >
                        Xóa chỉ thị
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    value={convertInstruction}
                    onChange={(e) => setConvertInstruction(e.target.value)}
                    placeholder="Ví dụ: Chỉ lấy Test 2 phần Listening (Part 1–4), bỏ qua Reading/Writing; đáp án và transcript ở cuối file..."
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Gợi ý nhanh:
                    </span>
                    {[
                      'Chỉ lấy phần Reading',
                      'Chỉ lấy phần Listening',
                      'Chỉ lấy phần Writing',
                      'Đối chiếu đáp án cuối file',
                    ].map((chip) => {
                      const active = convertInstruction
                        .toLowerCase()
                        .includes(chip.toLowerCase());
                      return (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => {
                            if (active) return;
                            const cur = convertInstruction.trim();
                            setConvertInstruction(cur ? `${cur}; ${chip}` : chip);
                          }}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                            active
                              ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-300 hover:bg-indigo-50/60 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                          }`}
                        >
                          + {chip}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeTab === 'prompt' && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3.5 py-2.5 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/25">
                  <span className="font-medium text-emerald-900 dark:text-emerald-200">
                    Muốn AI xử lý trực tiếp ngay trong app (không cần copy sang tab ngoài)?
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('ai')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-emerald-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-xs hover:opacity-95"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    ✨ Chuyển ngay bằng AI trong app
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* LEFT COLUMN: Topic, Difficulty, Purpose */}
            <div className="min-w-0 space-y-4 lg:col-span-5">
              <div>
                <label className="mb-1.5 block text-xs font-extrabold text-slate-800 dark:text-slate-200">
                  {isEnglishCourse ? 'Chủ đề / Unit' : 'Chủ đề trọng tâm'}
                </label>
                <textarea
                  rows={3}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder={
                    isEnglishCourse
                      ? 'VD: Unit 4 - Travel, Cambridge B1 PET'
                      : 'VD: Cân bằng phức chất'
                  }
                  className="min-h-[84px] w-full min-w-0 resize-y rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm leading-relaxed text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                />
                {renderHistoryChips(topicHistory, setTopic)}
              </div>

              <div className="space-y-2.5">
                <label className="block text-xs font-extrabold text-slate-800 dark:text-slate-200">
                  Độ khó / Chuẩn kiểm tra
                </label>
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
                    const otherKeys = (['easy', 'medium', 'hard'] as const).filter(
                      (k) => k !== field,
                    );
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
                            Dự kiến:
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

                      <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-1">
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
              </div>

              <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 love:border-pink-200 love:bg-pink-50/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                    Mục đích bộ đề
                  </span>
                  {language === 'en' && (
                    <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                      🌐 Đang soạn Tiếng Anh
                    </span>
                  )}
                </div>
                <div
                  className="grid grid-cols-2 gap-1.5"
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
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {QUIZ_PURPOSE_OPTIONS.find((opt) => opt.value === purpose)?.hint}
                </p>
                {purpose === 'learn_new' && difficulty === 'hard' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-[11px] text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                    <span>
                      Đang chọn mức <strong>Khó</strong> cho chế độ <strong>Học bài mới</strong> — chuyển sang phân bổ nhẹ hơn?
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setExpandedPromptPreview((v) => !v)}
                        className="inline-flex shrink-0 items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        {expandedPromptPreview ? 'Thu gọn' : 'Mở rộng xem đủ'}
                      </button>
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
                        onClick={() => setExpandedPromptPreview((v) => !v)}
                        className="inline-flex shrink-0 items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        {expandedPromptPreview ? 'Thu gọn' : 'Mở rộng xem đủ'}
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
            </div>

            {/* RIGHT COLUMN: 5 Question Types (Phần I -> V) + Quick Presets + Total */}
            <div className="min-w-0 lg:col-span-7">
              {!isEnglishCourse && (
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 sm:p-4 dark:border-slate-800 dark:bg-slate-950/60">
                  <div>
                    <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 sm:text-sm">
                      {isEducationPsychCourse
                        ? 'Cấu trúc đề Tâm lí học giáo dục (mỗi ý Đ/S = 1 trọng số)'
                        : 'Cấu trúc dạng câu hỏi (theo từng phần)'}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {isEducationPsychCourse
                        ? 'Câu Đúng/Sai 2–10 ý (mỗi ý đúng = 1 điểm trọng số)'
                        : 'Câu Đúng/Sai 2–10 ý (trọng số tính theo số ý của câu)'}
                    </div>
                  </div>

                  {(() => {
                    if (isThptCourse) {
                      const recommendedThpt = findMatchingCourseExamPreset({ courseCode, courseName });
                      const thptButtons = [
                        {
                          preset: THPT_STANDARD_PRESETS[0],
                          label: 'Toán THPT (12 ABCD + 4 Đ/S + 6 TLN • 90p)',
                        },
                        {
                          preset: THPT_STANDARD_PRESETS[1],
                          label: 'Lí / Hóa / Sinh / Tin / CN (18 ABCD + 4 Đ/S + 6 TLN • 50p)',
                        },
                        {
                          preset: THPT_STANDARD_PRESETS[2],
                          label: 'Sử / Địa / GDKT&PL (24 ABCD + 4 Đ/S • 50p)',
                        },
                      ];

                      return (
                        <div className="space-y-2 rounded-xl border border-amber-200/90 bg-gradient-to-br from-amber-50/85 to-orange-50/60 px-3 py-2.5 dark:border-amber-800/60 dark:from-amber-950/35 dark:to-orange-950/25">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-[11px] font-extrabold text-amber-950 dark:text-amber-200">
                              🎯 Gợi ý nhanh Chuẩn Đề Minh Họa THPT 2025–2026 (Bộ GD&amp;ĐT)
                            </span>
                            {recommendedThpt && (
                              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-900 dark:text-amber-200">
                                Khuyên dùng: {recommendedThpt.courseLabel}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {thptButtons.map(({ preset, label }) => {
                              if (!preset) return null;
                              const isActive =
                                quizFormat === 'mixed_gdpt_2025' &&
                                timeLimit === preset.durationMinutes &&
                                mcqPartCount === preset.mcq &&
                                tfQuestionCount === preset.tf &&
                                shortAnswerPartCount === preset.short &&
                                multiSelectPartCount === 0 &&
                                dropdownMatchPartCount === 0;
                              const isRecommended = recommendedThpt?.id === preset.id;
                              return (
                                <button
                                  key={preset.id}
                                  type="button"
                                  onClick={() => {
                                    setQuizFormat('mixed_gdpt_2025');
                                    setMcqPartCount(preset.mcq);
                                    setTfQuestionCount(preset.tf);
                                    setShortAnswerPartCount(preset.short);
                                    setMultiSelectPartCount(0);
                                    setDropdownMatchPartCount(0);
                                    setTfSubItemCount(4);
                                    setTimeLimit(preset.durationMinutes);
                                  }}
                                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                                    isActive
                                      ? 'border-amber-500 bg-amber-500 text-white shadow-xs'
                                      : isRecommended
                                        ? 'border-amber-400 bg-white text-amber-900 ring-1 ring-amber-300 hover:bg-amber-100 dark:border-amber-600 dark:bg-slate-900 dark:text-amber-200'
                                        : 'border-amber-200 bg-white/80 text-slate-700 hover:bg-white dark:border-amber-800/60 dark:bg-slate-900/75 dark:text-slate-200'
                                  }`}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }

                    const matchedPreset = findMatchingCourseExamPreset({ courseCode, courseName });
                    if (!matchedPreset) return null;

                    const isPresetActive =
                      timeLimit === matchedPreset.durationMinutes &&
                      quizFormat === matchedPreset.formatMode &&
                      (matchedPreset.formatMode === 'mcq_only'
                        ? mcqPartCount === matchedPreset.mcq &&
                          tfQuestionCount === 0 &&
                          shortAnswerPartCount === 0 &&
                          multiSelectPartCount === 0 &&
                          dropdownMatchPartCount === 0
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
                      setQuizFormat('mixed_gdpt_2025');
                      setMultiSelectPartCount(0);
                      setDropdownMatchPartCount(0);
                      if (matchedPreset.formatMode === 'mcq_only') {
                        setMcqPartCount(matchedPreset.mcq);
                        setTfQuestionCount(0);
                        setShortAnswerPartCount(0);
                      } else if (matchedPreset.formatMode === 'mixed_gdpt_2025') {
                        setMcqPartCount(matchedPreset.mcq);
                        setTfQuestionCount(matchedPreset.tf);
                        setShortAnswerPartCount(matchedPreset.short);
                        if (matchedPreset.tfSubItemCount !== undefined) {
                          setTfSubItemCount(matchedPreset.tfSubItemCount);
                        }
                      } else if (matchedPreset.formatMode === 'true_false_only') {
                        setMcqPartCount(0);
                        setTfQuestionCount(matchedPreset.tf);
                        setShortAnswerPartCount(0);
                      } else if (matchedPreset.formatMode === 'short_answer_only') {
                        setMcqPartCount(0);
                        setTfQuestionCount(0);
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

                  {isEducationPsychCourse && tfQuestionCount > 0 && (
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

                  {/* 5 Question Type Stepper Cards (Phần I -> Phần V) */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {(
                      [
                        {
                          key: 'mcq',
                          title: 'Phần I — 4 phương án',
                          sub: '(0–80 câu • 1×)',
                          min: 0,
                          max: 80,
                          value: mcqPartCount,
                          otherSum:
                            multiSelectPartCount +
                            tfQuestionCount +
                            shortAnswerPartCount +
                            dropdownMatchPartCount,
                          onChange: (val: number) => {
                            setQuizFormat('mixed_gdpt_2025');
                            setMcqPartCount(val);
                            setQuestionCount(Math.max(10, val));
                          },
                          cardCls:
                            'border-indigo-200 bg-indigo-50/50 dark:border-indigo-800/70 dark:bg-indigo-950/35',
                          titleCls: 'text-indigo-900 dark:text-indigo-100',
                        },
                        {
                          key: 'multi',
                          title: 'Phần II — Chọn nhiều đáp án đúng',
                          sub: '(0–20 câu • 1×)',
                          min: 0,
                          max: 20,
                          value: multiSelectPartCount,
                          otherSum:
                            mcqPartCount +
                            tfQuestionCount +
                            shortAnswerPartCount +
                            dropdownMatchPartCount,
                          onChange: (val: number) => {
                            setQuizFormat('mixed_gdpt_2025');
                            setMultiSelectPartCount(val);
                          },
                          cardCls:
                            'border-amber-200 bg-amber-50/50 dark:border-amber-800/70 dark:bg-amber-950/30',
                          titleCls: 'text-amber-900 dark:text-amber-200',
                        },
                        {
                          key: 'tf',
                          title:
                            isEducationPsychCourse && typeof tfSubItemCount === 'number'
                              ? `Phần III — Đúng/Sai ${tfSubItemCount} ý`
                              : 'Phần III — Đúng/Sai 2–10 ý',
                          sub: '(0–20 câu • theo số ý)',
                          min: 0,
                          max: 20,
                          value: tfQuestionCount,
                          otherSum:
                            mcqPartCount +
                            multiSelectPartCount +
                            shortAnswerPartCount +
                            dropdownMatchPartCount,
                          onChange: (val: number) => {
                            setQuizFormat('mixed_gdpt_2025');
                            setTfQuestionCount(val);
                          },
                          cardCls:
                            'border-emerald-200 bg-emerald-50/50 dark:border-emerald-800/70 dark:bg-emerald-950/30',
                          titleCls: 'text-emerald-900 dark:text-emerald-200',
                        },
                        {
                          key: 'short',
                          title: 'Phần IV — Trả lời ngắn',
                          sub: isMatrixTheoryCourse
                            ? '(0–20 câu • 2× • 0,5đ)'
                            : '(0–20 câu • 1×)',
                          min: 0,
                          max: 20,
                          value: shortAnswerPartCount,
                          otherSum:
                            mcqPartCount +
                            multiSelectPartCount +
                            tfQuestionCount +
                            dropdownMatchPartCount,
                          onChange: (val: number) => {
                            setQuizFormat('mixed_gdpt_2025');
                            setShortAnswerPartCount(val);
                          },
                          cardCls:
                            'border-sky-200 bg-sky-50/50 dark:border-sky-800/70 dark:bg-sky-950/30',
                          titleCls: 'text-sky-900 dark:text-sky-200',
                        },
                        {
                          key: 'dropdown',
                          title: 'Phần V — Ghép nối Dropdown',
                          sub: '(0–20 câu • 1×)',
                          min: 0,
                          max: 20,
                          value: dropdownMatchPartCount,
                          otherSum:
                            mcqPartCount +
                            multiSelectPartCount +
                            tfQuestionCount +
                            shortAnswerPartCount,
                          onChange: (val: number) => {
                            setQuizFormat('mixed_gdpt_2025');
                            setDropdownMatchPartCount(val);
                          },
                          cardCls:
                            'border-violet-200 bg-violet-50/50 dark:border-violet-800/70 dark:bg-violet-950/30',
                          titleCls: 'text-violet-900 dark:text-violet-200',
                        },
                      ] as const
                    ).map((part) => (
                      <div
                        key={part.key}
                        className={`rounded-xl border p-2.5 ${part.cardCls}`}
                      >
                        <div className={`text-[11px] font-extrabold ${part.titleCls}`}>
                          {part.title}
                        </div>
                        <div className="mb-2 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          {part.sub}
                        </div>
                        <div className="flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white/80 p-1 dark:border-slate-700/70 dark:bg-slate-900/75">
                          <button
                            type="button"
                            onClick={() => {
                              const next = Math.max(part.min, part.value - 1);
                              if (next === 0 && part.otherSum === 0) return;
                              part.onChange(next);
                            }}
                            disabled={part.value <= part.min || (part.value === 1 && part.otherSum === 0)}
                            aria-label={`Giảm ${part.title}`}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-sm font-black text-slate-600 transition hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            −
                          </button>
                          <ClampedNumberInput
                            min={part.min}
                            max={part.max}
                            value={part.value}
                            onChangeValue={(clamped) => {
                              if (clamped === 0 && part.otherSum === 0) {
                                part.onChange(1);
                                return;
                              }
                              part.onChange(clamped);
                            }}
                            aria-label={part.title}
                            className="w-full min-w-0 bg-transparent text-center text-sm font-extrabold text-slate-900 outline-none dark:text-white"
                          />
                          <button
                            type="button"
                            onClick={() => part.onChange(Math.min(part.max, part.value + 1))}
                            disabled={part.value >= part.max}
                            aria-label={`Tăng ${part.title}`}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-sm font-black text-slate-600 transition hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Quick Presets + Quick MCQ Counts */}
                  <div className="space-y-2 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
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
                              setMultiSelectPartCount(0);
                              setDropdownMatchPartCount(0);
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
                              setMultiSelectPartCount(0);
                              setDropdownMatchPartCount(0);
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
                        { mcq: 24, tf: 0, short: 8, duration: 60, label: '24 MCQ + 8 TLN (MATH160)' },
                        { mcq: 12, tf: 4, short: 6, label: 'Chuẩn THPT 2025 (12 ABCD + 4 Đ/S + 6 TLN)' },
                        { mcq: 24, tf: 4, short: 0, label: '24 MCQ + 4 Đ/S (0.25đ / 1.0đ)' },
                        { mcq: 16, tf: 6, short: 0, label: '16 MCQ + 6 Đ/S' },
                        { mcq: 12, tf: 2, short: 4, label: '12 MCQ + 2 Đ/S + 4 TLN' },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setQuizFormat('mixed_gdpt_2025');
                            setMcqPartCount(preset.mcq);
                            setTfQuestionCount(preset.tf);
                            setShortAnswerPartCount(preset.short);
                            setMultiSelectPartCount(0);
                            setDropdownMatchPartCount(0);
                            if (preset.duration) {
                              setTimeLimit(preset.duration);
                            }
                          }}
                          className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                            mcqPartCount === preset.mcq &&
                            tfQuestionCount === preset.tf &&
                            shortAnswerPartCount === preset.short &&
                            multiSelectPartCount === 0 &&
                            dropdownMatchPartCount === 0
                              ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Số câu nhanh:
                        </span>
                        {[12, 20, 24, 40, 50, 64, 80].map((presetMcq) => (
                          <button
                            key={presetMcq}
                            type="button"
                            onClick={() => {
                              setQuizFormat('mixed_gdpt_2025');
                              setMcqPartCount(presetMcq);
                            }}
                            className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold transition ${
                              mcqPartCount === presetMcq
                                ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {presetMcq} câu
                          </button>
                        ))}
                      </div>

                      <div className="ml-auto text-right text-base font-black tracking-tight text-emerald-600 sm:text-lg dark:text-emerald-400">
                        Tổng:{' '}
                        {mcqPartCount +
                          tfQuestionCount +
                          shortAnswerPartCount +
                          multiSelectPartCount +
                          dropdownMatchPartCount}{' '}
                        câu •{' '}
                        {isEducationPsychCourse && tfQuestionCount > 0 && tfSubItemCount === 'auto_4_10'
                          ? `${mcqPartCount + shortAnswerPartCount * (isMatrixTheoryCourse ? 2 : 1) + multiSelectPartCount + dropdownMatchPartCount + tfQuestionCount * 4}–${mcqPartCount + shortAnswerPartCount * (isMatrixTheoryCourse ? 2 : 1) + multiSelectPartCount + dropdownMatchPartCount + tfQuestionCount * 10} trọng số`
                          : `${
                              mcqPartCount +
                              shortAnswerPartCount * (isMatrixTheoryCourse ? 2 : 1) +
                              multiSelectPartCount +
                              dropdownMatchPartCount +
                              tfQuestionCount *
                                (isEducationPsychCourse && typeof tfSubItemCount === 'number'
                                  ? tfSubItemCount
                                  : 4)
                            } trọng số`}
                      </div>
                    </div>
                  </div>
                </div>
              )}

          {isEnglishCourse && (() => {
            const useThptEnglishUi = isThptCourse || hasThptEnglishParts(englishParts);
            const certConfigs = useThptEnglishUi
              ? THPT_ENGLISH_PART_CONFIGS
              : getEnglishCertificateConfigs(activeCertId);
            const isGrammarOnlyCert = !useThptEnglishUi && activeCertId === 'grammar';
            const displayedConfigs =
              useThptEnglishUi || isGrammarOnlyCert
                ? certConfigs
                : certConfigs.filter((cfg) => !cfg.skill || enabledSkills.includes(cfg.skill));
            const hasCourseCodeSelected = Boolean(courseCode?.trim());
            const isThpt40Active =
              useThptEnglishUi &&
              timeLimit === 50 &&
              THPT_ENGLISH_PART_CONFIGS.every(
                (cfg) =>
                  Number(englishParts[cfg.key] || 0) ===
                  DEFAULT_THPT_ENGLISH_PARTS[cfg.key as keyof typeof DEFAULT_THPT_ENGLISH_PARTS],
              );

            const skillDefinitions: Array<{
              id: EnglishSkillId;
              label: string;
              icon: React.ReactNode;
              supported: boolean;
              count: number;
              lockedNote?: string;
            }> = [
              {
                id: 'listening',
                label: 'Listening',
                icon: <Headphones className="h-3.5 w-3.5" />,
                supported: certConfigs.some((c) => c.skill === 'listening'),
                count: certConfigs.reduce(
                  (sum, c) =>
                    c.skill === 'listening' && Number(englishParts[c.key]) > 0
                      ? sum + Math.round(Number(englishParts[c.key]))
                      : sum,
                  0,
                ),
                lockedNote: 'Sắp mở',
              },
              {
                id: 'reading',
                label: 'Reading',
                icon: <BookOpen className="h-3.5 w-3.5" />,
                supported: certConfigs.some((c) => c.skill === 'reading'),
                count: certConfigs.reduce(
                  (sum, c) =>
                    c.skill === 'reading' && Number(englishParts[c.key]) > 0
                      ? sum + Math.round(Number(englishParts[c.key]))
                      : sum,
                  0,
                ),
              },
              {
                id: 'writing',
                label: 'Writing',
                icon: <PenLine className="h-3.5 w-3.5" />,
                supported: certConfigs.some((c) => c.skill === 'writing'),
                count: certConfigs.reduce(
                  (sum, c) =>
                    c.skill === 'writing' && Number(englishParts[c.key]) > 0
                      ? sum + Math.round(Number(englishParts[c.key]))
                      : sum,
                  0,
                ),
                lockedNote: 'Sắp mở',
              },
              {
                id: 'speaking',
                label: 'Speaking',
                icon: <Mic className="h-3.5 w-3.5" />,
                supported: false,
                count: 0,
                lockedNote: 'Sắp mở',
              },
            ];

            const activeSupportedSkillsCount = skillDefinitions.filter(
              (s) => s.supported && enabledSkills.includes(s.id),
            ).length;

            const handleToggleSkill = (skill: EnglishSkillId) => {
              const isSelected = enabledSkills.includes(skill);
              if (isSelected && activeSupportedSkillsCount <= 1) return;
              onToggleEnglishSkill?.(skill);
            };

            return (
              <div className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/70 p-4 dark:border-sky-900/60 dark:bg-sky-950/25">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-sky-800 dark:text-sky-200">
                    <Sparkles className="h-3.5 w-3.5" />
                    {useThptEnglishUi
                      ? 'Chế độ soạn đề Tiếng Anh chuẩn Đề Minh Họa THPT 2025–2026 (Bộ GD&ĐT)'
                      : `Chế độ soạn đề Tiếng Anh • ${activeCertLabel}`}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                      Tổng: {englishTotalQuestions} câu
                    </span>
                    <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-700 dark:bg-sky-900/60 dark:text-sky-300">
                      {useThptEnglishUi
                        ? 'CEFR B1–B2 • Giải thích Tiếng Việt'
                        : language === 'en'
                          ? 'CEFR A2–C1 • 100% English'
                          : 'CEFR A2–C1 • Giải thích Tiếng Việt'}
                    </span>
                  </div>
                </div>

                {!useThptEnglishUi && !hasCourseCodeSelected && (
                  <p className="rounded-xl border border-sky-200/80 bg-white/75 px-3 py-1.5 text-[11px] font-medium text-sky-800 dark:border-sky-800/60 dark:bg-slate-900/70 dark:text-sky-200">
                    Hãy chọn <strong>Chứng chỉ / Học phần</strong> phía trên để tự động lọc đúng kỹ năng &amp; dạng bài (đang hiển thị mặc định theo <strong>Cambridge B1 PET</strong>).
                  </p>
                )}

                {!useThptEnglishUi && !isGrammarOnlyCert && (
                  <div className="space-y-2 rounded-xl border border-teal-200/80 bg-teal-50/75 px-3 py-2.5 dark:border-teal-800/60 dark:bg-teal-950/30">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold text-teal-900 dark:text-teal-200">
                        Chọn kỹ năng ({activeCertLabel}):
                      </span>
                      <span className="text-[10px] font-semibold text-teal-800/80 dark:text-teal-300/80">
                        Có thể tích chọn 1 hoặc kết hợp nhiều kỹ năng
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {skillDefinitions.map((skill) => {
                        const isChecked = skill.supported && enabledSkills.includes(skill.id);
                        const isLastChecked = isChecked && activeSupportedSkillsCount <= 1;

                        if (!skill.supported) {
                          return (
                            <button
                              key={skill.id}
                              type="button"
                              disabled
                              title="Kỹ năng này đang được hoàn thiện"
                              className="flex min-w-[144px] flex-1 basis-[calc(50%-0.25rem)] cursor-not-allowed items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-100/80 px-3 py-2 text-left text-xs font-bold text-slate-400 opacity-75 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-500"
                            >
                              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                {skill.icon}
                                <span>{skill.label}</span>
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[9px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                <Lock className="h-2.5 w-2.5" />
                                {skill.lockedNote || 'Sắp mở'}
                              </span>
                            </button>
                          );
                        }

                        return (
                          <button
                            key={skill.id}
                            type="button"
                            onClick={() => handleToggleSkill(skill.id)}
                            aria-pressed={isChecked}
                            title={
                              isLastChecked
                                ? 'Cần giữ ít nhất 1 kỹ năng được chọn'
                                : isChecked
                                  ? `Bỏ chọn kỹ năng ${skill.label}`
                                  : `Thêm kỹ năng ${skill.label}`
                            }
                            className={`flex min-w-[144px] flex-1 basis-[calc(50%-0.25rem)] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${
                              isChecked
                                ? 'border-teal-600 bg-teal-600 text-white shadow-xs'
                                : 'border-teal-300/90 bg-white text-teal-900 hover:bg-teal-100/80 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-200 dark:hover:bg-teal-950/60'
                            }`}
                          >
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                              <span
                                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] ${
                                  isChecked
                                    ? 'border-white/80 bg-white text-teal-700'
                                    : 'border-teal-400 bg-white dark:border-teal-700 dark:bg-slate-950'
                                }`}
                              >
                                {isChecked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                              </span>
                              {skill.icon}
                              <span>{skill.label}</span>
                            </span>
                            {isChecked && skill.count > 0 && (
                              <span className="shrink-0 rounded-md bg-white/20 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                                {skill.count}c
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {activeCertId === 'ielts' && (
                      <p className="text-[11px] font-medium text-teal-800/85 dark:text-teal-300/85">
                        IELTS hiện mở kỹ năng <strong>Reading</strong> (Academic / General); Listening, Writing và Speaking sẽ sớm cập nhật.
                      </p>
                    )}
                  </div>
                )}

                {isGrammarOnlyCert && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-3 py-2 text-[11px] font-semibold text-indigo-900 dark:border-indigo-800/60 dark:bg-indigo-950/35 dark:text-indigo-200">
                    <span className="inline-flex items-center gap-1.5">
                      <BookOpen className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-300" />
                      Chuyên đề Từ vựng &amp; Ngữ pháp tổng hợp (Use of English B1–C1)
                    </span>
                    <span className="text-[10px] opacity-80">Chỉnh số câu trực tiếp bên dưới</span>
                  </div>
                )}

                {!useThptEnglishUi && activeCertId === 'pet' && (onApplyPetReadingPreset || onApplyPetWritingPreset) && (() => {
                  const isPet32Active =
                    timeLimit === 45 &&
                    Number(englishParts.pet_part1 || 0) === DEFAULT_ENGLISH_PARTS.pet_part1 &&
                    Number(englishParts.pet_part2 || 0) === DEFAULT_ENGLISH_PARTS.pet_part2 &&
                    Number(englishParts.pet_part3 || 0) === DEFAULT_ENGLISH_PARTS.pet_part3 &&
                    Number(englishParts.pet_part4 || 0) === DEFAULT_ENGLISH_PARTS.pet_part4 &&
                    Number(englishParts.pet_part5 || 0) === DEFAULT_ENGLISH_PARTS.pet_part5 &&
                    Number(englishParts.pet_part6 || 0) === DEFAULT_ENGLISH_PARTS.pet_part6 &&
                    !englishParts.pet_listening_part1 &&
                    !englishParts.pet_listening_part2 &&
                    !englishParts.pet_listening_part3 &&
                    !englishParts.pet_listening_part4 &&
                    !englishParts.pet_writing_part1 &&
                    !englishParts.pet_writing_part2_choice;
                  const isPetWritingActive =
                    timeLimit === 45 &&
                    Number(englishParts.pet_writing_part1 || 0) ===
                      DEFAULT_PET_WRITING_PARTS.pet_writing_part1 &&
                    Number(englishParts.pet_writing_part2_choice || 0) ===
                      DEFAULT_PET_WRITING_PARTS.pet_writing_part2_choice &&
                    !englishParts.pet_part1 &&
                    !englishParts.pet_listening_part1;
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200/80 bg-white/75 px-3 py-2 dark:border-teal-800/60 dark:bg-slate-900/65">
                      <span className="text-[11px] font-bold text-teal-900 dark:text-teal-200">
                        🎯 Mẫu đề chuẩn Cambridge B1 PET:
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {onApplyPetReadingPreset && (
                          <button
                            type="button"
                            onClick={onApplyPetReadingPreset}
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                              isPet32Active
                                ? 'border-teal-600 bg-teal-600 text-white shadow-xs'
                                : 'border-teal-300 bg-teal-50 text-teal-900 hover:bg-teal-100 dark:border-teal-700 dark:bg-slate-950 dark:text-teal-200'
                            }`}
                          >
                            PET Reading (6 Part • 32 câu • 45p)
                          </button>
                        )}
                        {onApplyPetWritingPreset && (
                          <button
                            type="button"
                            onClick={onApplyPetWritingPreset}
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                              isPetWritingActive
                                ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                                : 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-slate-950 dark:text-emerald-200'
                            }`}
                          >
                            ✍️ PET Writing (2 Part • 10đ • 45p)
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {useThptEnglishUi && onApplyThptEnglishPreset && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 dark:border-amber-800/60 dark:bg-amber-950/35">
                    <span className="text-[11px] font-extrabold text-amber-950 dark:text-amber-200">
                      🎯 Gợi ý nhanh Chuẩn Đề Minh Họa THPT 2025–2026 (Bộ GD&amp;ĐT):
                    </span>
                    <button
                      type="button"
                      onClick={onApplyThptEnglishPreset}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                        isThpt40Active
                          ? 'border-amber-500 bg-amber-500 text-white shadow-xs'
                          : 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200'
                      }`}
                    >
                      Form THPT Tiếng Anh 2025 (40 câu • 50p)
                    </button>
                  </div>
                )}

                <div className="grid gap-2.5 sm:grid-cols-2">
                  {displayedConfigs.map((cfg) => {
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
                  Tick chọn một hoặc nhiều phần và điều chỉnh số câu từng phần (luôn giữ tối thiểu 1 mục).
                </p>
              </div>
            );
          })()}
            </div>
          </div>
          </>
          )}

          {(!isConvertMode || activeTab === 'ai') && (
          <div className={`grid gap-4 ${activeTab === 'ai' ? 'lg:grid-cols-2' : ''}`}>
            {activeTab === 'ai' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Tải lên tài liệu / Audio (PDF, DOCX, TXT, Ảnh hoặc MP3/WAV/M4A)
                </label>
                <span className="text-[11px] font-semibold text-slate-400">
                  {uploadedFiles.length}/{MAX_FILES} tệp • {formatBytes(totalUploadedSize)}/25 MB
                </span>
              </div>
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-5 text-center transition hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950">
                <FileUp className="mb-2 h-7 w-7 text-indigo-500" />
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Bấm chọn tệp PDF / DOCX / TXT / Ảnh / Audio (.mp3, .wav, .m4a)
                </span>
                <span className="mt-1 text-[11px] text-slate-400">
                  Tối đa {MAX_FILES} tệp • 8MB/tệp tài liệu, 25MB/Audio (Gemini inline tối ưu ≤ 14.5MB)
                </span>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.docx,.txt,.md,.mp3,.wav,.m4a,.ogg,.webm,image/*,audio/*"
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
                        {isAudioUploadedItem(f) ? (
                          <Headphones className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                        ) : (
                          <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                        )}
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
                    Tổng tệp đính kèm đang là <strong>{formatBytes(totalBinarySize)}</strong> (vượt
                    ngưỡng ~6MB của Edge Function chung). Hãy xóa bớt tệp, nhập Key cá nhân trong
                    Cài đặt (hỗ trợ tới 14.5MB inline) hoặc dùng tab Copy Prompt.
                  </span>
                </div>
              )}
            </div>
            )}

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  {activeTab === 'ai'
                    ? isConvertMode
                      ? 'Dán toàn bộ nội dung đề có sẵn / Transcript muốn chuyển đổi'
                      : 'Hoặc dán nội dung giáo trình / đề cương vào đây'
                    : 'Dán nội dung giáo trình / đề cương để nhúng thẳng vào Prompt (tùy chọn)'}
                </label>
                <textarea
                  rows={5}
                  value={sourceText}
                  onChange={(e) => setSourceText(e.target.value)}
                  placeholder={
                    isConvertMode
                      ? 'Dán nguyên văn đề thi, bài đọc/nghe/viết có sẵn và đáp án (nếu có)...'
                      : 'Dán đoạn lý thuyết, phương trình phản ứng hoặc nội dung bài giảng...'
                  }
                  className="w-full rounded-2xl border border-slate-300 bg-slate-50 p-3 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
          )}

          {!isConvertMode && totalRequestedQuestions >= 50 && (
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
              {setAiProvider && (
                <div className="flex flex-col gap-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/55 p-3.5 text-xs dark:border-indigo-900/50 dark:bg-indigo-950/25 love:border-pink-200/80 love:bg-pink-50/45">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      Nguồn xử lý AI
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAiProvider('azure')}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold transition ${
                          aiProvider === 'azure'
                            ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                            : 'border-slate-200 bg-white/90 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Azure AI (Server - Không cần Key)
                      </button>
                      <button
                        type="button"
                        onClick={() => setAiProvider('gemini')}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold transition ${
                          aiProvider === 'gemini'
                            ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                            : 'border-slate-200 bg-white/90 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        Gemini API (Key cá nhân)
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                            personalKeyPresent
                              ? aiProvider === 'gemini'
                                ? 'bg-white/20 text-white'
                                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : aiProvider === 'gemini'
                                ? 'bg-white/20 text-white'
                                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {personalKeyPresent ? 'Đã có Key' : 'Chưa nhập'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {aiProvider === 'azure' ? (
                    <div className="space-y-2 border-t border-indigo-200/60 pt-2.5 dark:border-indigo-900/40">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          Chọn Model Azure AI:
                        </span>
                        <span>
                          Hỗ trợ văn bản dán, <strong>.docx / .txt / .md</strong>
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {AZURE_TEXT_MODEL_OPTIONS.map((m) => {
                          const isLocked = m.tier === 'vip' && !isAdmin;
                          const isSelected = azureModel === m.id && !isLocked;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              disabled={isLocked}
                              onClick={() => {
                                if (!isLocked) setAzureModel?.(m.id);
                              }}
                              title={
                                isLocked
                                  ? 'Model cao cấp chỉ dành cho tài khoản VIP / Admin'
                                  : m.description
                              }
                              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                                isLocked
                                  ? 'cursor-not-allowed border-slate-200/80 bg-slate-100/80 text-slate-400 opacity-80 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-500'
                                  : isSelected
                                    ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs love:border-pink-500 love:bg-pink-500'
                                    : 'border-slate-200 bg-white/90 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/70 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 font-bold">
                                  {isLocked && <Lock className="h-3 w-3 shrink-0" />}
                                  <span>{m.label}</span>
                                </div>
                                <div
                                  className={`text-[10px] ${
                                    isSelected
                                      ? 'text-white/85'
                                      : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {m.description}
                                </div>
                              </div>
                              <span
                                className={`inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                                  m.tier === 'free'
                                    ? isSelected
                                      ? 'bg-white/20 text-white'
                                      : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : isLocked
                                      ? 'bg-amber-100/80 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                      : isSelected
                                        ? 'bg-white/20 text-white'
                                        : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                }`}
                              >
                                {m.tier === 'free' ? 'Miễn phí' : 'VIP'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-indigo-200/60 pt-2.5 text-[11px] text-slate-600 dark:border-indigo-900/40 dark:text-slate-300">
                      <span>
                        {personalKeyPresent
                          ? 'Đang dùng Gemini API Key cá nhân (hỗ trợ đọc PDF, Ảnh & Audio .mp3/.wav tới 14.5MB inline).'
                          : 'Chưa có Gemini Key cá nhân. Hãy nhập trong Hồ sơ / Cài đặt, hoặc chuyển sang Azure AI.'}
                      </span>
                      {setGeminiModel && (
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-slate-700 dark:text-slate-200">
                            Model Gemini:
                          </span>
                          <select
                            value={geminiModel}
                            onChange={(e) => setGeminiModel(e.target.value)}
                            className="rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 outline-none dark:border-indigo-800 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {GEMINI_TEXT_MODEL_OPTIONS.map((gm) => (
                              <option key={gm.id} value={gm.id}>
                                {gm.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )}

                  {aiProvider === 'azure' && binaryFiles.length > 0 && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>
                        Bạn đang đính kèm tệp PDF / Ảnh / Audio ({binaryFiles.map((f) => f.name).join(', ')}). Azure AI chỉ đọc văn bản (.docx/.txt/.md/text dán); hãy chọn <strong>Gemini API (Key cá nhân)</strong> hoặc <strong>Copy Prompt</strong> để xử lý trực tiếp file.
                      </span>
                    </div>
                  )}
                </div>
              )}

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
                      : isConvertMode
                        ? `Đang phân tích & chuyển đổi đề... (${elapsedSeconds}s)`
                        : `Đang phân tích tài liệu & soạn đề... (${elapsedSeconds}s)`
                    : isConvertMode
                      ? '✨ Tự động chuyển sang JSON chuẩn'
                      : aiProvider === 'azure' && aiBatchCount > 1
                        ? `Tạo ${totalRequestedQuestions} câu bằng Azure AI (chia ${aiBatchCount} lượt)`
                        : totalRequestedQuestions > 25
                          ? `Tạo ${totalRequestedQuestions} câu (chia ${Math.max(2, promptBatches.length)} lượt)`
                          : aiProvider === 'azure'
                            ? 'Tạo câu hỏi bằng Azure AI'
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
                    Bạn đang đính kèm <strong>{binaryFiles.length} tệp (PDF / Ảnh / Audio)</strong> (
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
                      Chia theo lượt (~40 câu/lượt — khuyên dùng cho đề &gt; 40 câu để tránh bị cắt JSON)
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

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="flex min-w-0 flex-col space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      {hasBatches && useBatchedPrompt
                        ? `Bước 1: Copy Prompt Lượt ${safeBatchIdx + 1}/${promptBatches.length} (${promptBatches[safeBatchIdx]?.label})`
                        : 'Bước 1: Copy Prompt này ném vào Gemini / ChatGPT web'}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onOpenVideoGuide && (
                        <button
                          type="button"
                          onClick={onOpenVideoGuide}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-900/50"
                          title="Xem video hướng dẫn Copy Prompt & nhập JSON"
                        >
                          <PlayCircle className="h-3.5 w-3.5" />
                          Video hướng dẫn
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setExpandedPromptPreview((v) => !v)}
                        className="inline-flex shrink-0 items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        {expandedPromptPreview ? 'Thu gọn' : 'Mở rộng xem đủ'}
                      </button>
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
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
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
                  </div>
                  <pre
                    className={`overflow-auto rounded-xl border border-slate-200 bg-white p-3 text-[11px] whitespace-pre-wrap break-words text-slate-600 transition-all dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 ${
                      expandedPromptPreview ? 'min-h-[18rem] max-h-[600px]' : 'h-72 max-h-72'
                    }`}
                  >
                    {displayedPrompt}
                  </pre>
                </div>

                <div className="flex min-w-0 flex-col space-y-2">
                  <span className="flex min-h-[28px] items-center text-xs font-bold text-slate-700 dark:text-slate-200">
                    Bước 2: Dán đoạn JSON kết quả AI trả về hoặc chọn tệp .json
                  </span>
                  <textarea
                    rows={7}
                    value={rawJsonInput}
                    onChange={(e) => setRawJsonInput(e.target.value)}
                    placeholder='[{"question_type": "mcq", "difficulty": "medium", "content": "...", "options": ["...", "...", "...", "..."], "correct_index": 0, "explanation": "..."}]'
                    className="h-72 max-h-72 w-full resize-y overflow-y-auto rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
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
            </div>
          )}
        </div>
      )}

      {convertImportReport &&
        (convertImportReport.repairs.length > 0 ||
          convertImportReport.missingImageIndices.length > 0 ||
          convertImportReport.missingAudioIndices.length > 0 ||
          convertImportReport.missingOptionImageIndices.length > 0 ||
          convertImportReport.suspectAnswerIndices.length > 0) && (
          <div className="mt-4 space-y-2.5 rounded-2xl border border-amber-200/90 bg-amber-50/60 p-4 text-xs dark:border-amber-900/60 dark:bg-amber-950/25">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-extrabold text-slate-900 dark:text-white">
                🛠️ Auto-Repair &amp; Nhắc bổ sung sau chuyển đổi ({convertImportReport.importedCount} câu)
              </span>
            </div>

            {convertImportReport.repairs.length > 0 && (
              <ul className="space-y-1 text-emerald-800 dark:text-emerald-300">
                {convertImportReport.repairs.map((msg, rIdx) => (
                  <li key={rIdx} className="font-semibold">
                    ✓ {msg}
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-col gap-2">
              {convertImportReport.missingImageIndices.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-amber-800 dark:text-amber-300">
                    📷 Thiếu hình minh họa ({convertImportReport.missingImageIndices.length}):
                  </span>
                  {convertImportReport.missingImageIndices.map((idx) => (
                    <button
                      key={`img-${idx}`}
                      type="button"
                      onClick={() => onJumpToQuestionIndex?.(idx)}
                      className="rounded-lg border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
                    >
                      Câu {idx + 1}
                    </button>
                  ))}
                </div>
              )}

              {convertImportReport.missingAudioIndices.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-teal-800 dark:text-teal-300">
                    🎧 Chưa gắn link Audio ({convertImportReport.missingAudioIndices.length}):
                  </span>
                  {convertImportReport.missingAudioIndices.map((idx) => (
                    <button
                      key={`aud-${idx}`}
                      type="button"
                      onClick={() => onJumpToQuestionIndex?.(idx)}
                      className="rounded-lg border border-teal-300 bg-white px-2 py-0.5 text-[11px] font-bold text-teal-900 hover:bg-teal-100 dark:border-teal-700 dark:bg-slate-900 dark:text-teal-200"
                    >
                      Câu {idx + 1}
                    </button>
                  ))}
                </div>
              )}

              {convertImportReport.missingOptionImageIndices.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-fuchsia-800 dark:text-fuchsia-300">
                    🎨 Chưa vẽ tranh A/B/C ({convertImportReport.missingOptionImageIndices.length}):
                  </span>
                  {convertImportReport.missingOptionImageIndices.map((idx) => (
                    <button
                      key={`optimg-${idx}`}
                      type="button"
                      onClick={() => onJumpToQuestionIndex?.(idx)}
                      className="rounded-lg border border-fuchsia-300 bg-white px-2 py-0.5 text-[11px] font-bold text-fuchsia-900 hover:bg-fuchsia-100 dark:border-fuchsia-700 dark:bg-slate-900 dark:text-fuchsia-200"
                    >
                      Câu {idx + 1}
                    </button>
                  ))}
                </div>
              )}

              {convertImportReport.suspectAnswerIndices.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-rose-700 dark:text-rose-300">
                    ⚠️ Cần kiểm tra đáp án ({convertImportReport.suspectAnswerIndices.length}):
                  </span>
                  {convertImportReport.suspectAnswerIndices.map((idx) => (
                    <button
                      key={`ans-${idx}`}
                      type="button"
                      onClick={() => onJumpToQuestionIndex?.(idx)}
                      className="rounded-lg border border-rose-300 bg-white px-2 py-0.5 text-[11px] font-bold text-rose-900 hover:bg-rose-100 dark:border-rose-700 dark:bg-slate-900 dark:text-rose-200"
                    >
                      Câu {idx + 1}
                    </button>
                  ))}
                </div>
              )}
            </div>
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
