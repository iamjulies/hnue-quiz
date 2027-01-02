import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Copy,
  Eye,
  FolderOpen,
  Headphones,
  ImagePlus,
  Loader2,
  Lock,
  Mic,
  Palette,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { hasPremiumAiAccess } from '../../lib/admin';
import { useAuth } from '../../lib/auth';
import {
  AI_IMAGE_ENGINE_OPTIONS,
  cfAiImage,
  type AiImageEngine,
} from '../../lib/cfDataApi';
import { uploadQuestionImage } from '../../lib/imageCompression';
import {
  extractFirstAudioBlockFromPassage,
  hasAudioBlockInPassage,
} from '../../lib/listeningAudio';
import {
  getNormalizedCorrectIndices,
  getNormalizedTrueFalseAnswers,
  getOptionImageUrl,
  getTrueFalseSubLabel,
  hasOptionImages,
  hasSvgMarkup,
  hasVisualInQuestionOptions,
  shouldLockOptionShuffle,
  TRUE_FALSE_MAX_SUB_ITEMS,
  TRUE_FALSE_MIN_SUB_ITEMS,
  WRITING_QUESTION_WEIGHT,
} from '../../lib/scoring';
import {
  buildWritingPassageTemplate,
  parseWritingTask,
  type WritingTaskKind,
} from '../../lib/writingTasks';
import { CustomSelect } from '../CustomSelect';
import type {
  Difficulty,
  DraftQuestion,
  DropdownMatchItem,
  QuestionType,
} from '../../types/database';
import { MathChemRenderer } from '../MathChemRenderer';
import { QuestionImageViewer } from '../QuestionImageViewer';
import { OptionVisualContent } from '../quiz/OptionVisualContent';
import { ListeningAudioComposerModal } from './ListeningAudioComposerModal';
import { R2ImagePickerModal } from './R2ImagePickerModal';

interface QuestionEditorCardProps {
  q: DraftQuestion;
  qIdx: number;
  totalQuestionsCount?: number;
  contiguousPassageRange?: { startIdx: number; endIdx: number };
  prevPassage?: string;
  courseCode?: string;
  courseName?: string;
  imageEngine?: AiImageEngine;
  onChangeImageEngine?: (engine: AiImageEngine) => void;
  canUsePremiumAi?: boolean;
  isPreview: boolean;
  isCollapsed?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  isEditingSingleJson: boolean;
  singleJsonDraft: string;
  singleJsonError?: string;
  isCopiedSingleJson: boolean;
  isLintFlagged?: boolean;
  lintOptionWarnings?: Record<number, string>;
  onSwitchType: (qIdx: number, nextType: QuestionType) => void;
  onUpdateQuestion: (qIdx: number, patch: Partial<DraftQuestion>) => void;
  onUpdatePassageRange?: (startIdx: number, endIdx: number, nextPassage: string) => void;
  onUpdateOption: (qIdx: number, oIdx: number, val: string) => void;
  onUpdateTrueFalseAnswer: (qIdx: number, subIdx: number, val: boolean) => void;
  onAddTrueFalseSubItem: (qIdx: number) => void;
  onRemoveTrueFalseSubItem: (qIdx: number, subIdx: number) => void;
  onUpdateShortAnswerItem: (qIdx: number, ansIdx: number, val: string) => void;
  onAddShortAnswerVariant: (qIdx: number) => void;
  onRemoveShortAnswerVariant: (qIdx: number, ansIdx: number) => void;
  onTogglePreview: (tempId: string) => void;
  onToggleCollapse?: (tempId: string) => void;
  onMoveUp?: (qIdx: number) => void;
  onMoveDown?: (qIdx: number) => void;
  onDuplicate: (qIdx: number) => void;
  onDelete: (qIdx: number) => void;
  onToggleSingleJson: (q: DraftQuestion) => void;
  onChangeSingleJsonDraft: (tempId: string, val: string) => void;
  onCopySingleJson: (tempId: string) => void;
  onApplySingleJson: (qIdx: number, tempId: string) => void;
}

const QUICK_MATH_SNIPPETS: { label: string; insert: string; cursorOffset?: number; title: string }[] = [
  { label: '$...$', insert: '$$', cursorOffset: 1, title: 'Cặp dấu toán học inline $...$' },
  { label: '\\frac{}{}', insert: '\\frac{}{}', cursorOffset: 6, title: 'Phân số' },
  { label: '\\ce{}', insert: '\\ce{}', cursorOffset: 4, title: 'Công thức hóa học' },
  { label: '^{}', insert: '^{}', cursorOffset: 2, title: 'Số mũ / điện tích' },
  { label: '_{}', insert: '_{}', cursorOffset: 2, title: 'Chỉ số dưới' },
  { label: '\\sqrt{}', insert: '\\sqrt{}', cursorOffset: 6, title: 'Căn bậc hai' },
  { label: '\\rightarrow', insert: '\\rightarrow ', cursorOffset: 12, title: 'Mũi tên phản ứng / suy ra' },
  { label: '^{\\circ}', insert: '^{\\circ}', cursorOffset: 8, title: 'Độ (°)' },
];

type FocusedField =
  | { kind: 'passage'; el: HTMLTextAreaElement }
  | { kind: 'content'; el: HTMLTextAreaElement }
  | { kind: 'explanation'; el: HTMLTextAreaElement }
  | { kind: 'option'; index: number; el: HTMLInputElement | HTMLTextAreaElement }
  | { kind: 'short'; index: number; el: HTMLInputElement };

export const QuestionEditorCard: React.FC<QuestionEditorCardProps> = ({
  q,
  qIdx,
  totalQuestionsCount = 1,
  contiguousPassageRange,
  prevPassage,
  courseCode,
  courseName,
  imageEngine,
  onChangeImageEngine,
  canUsePremiumAi,
  isPreview,
  isCollapsed = false,
  canMoveUp = false,
  canMoveDown = false,
  isEditingSingleJson,
  singleJsonDraft,
  singleJsonError,
  isCopiedSingleJson,
  isLintFlagged = false,
  lintOptionWarnings,
  onSwitchType,
  onUpdateQuestion,
  onUpdatePassageRange,
  onUpdateOption,
  onUpdateTrueFalseAnswer,
  onAddTrueFalseSubItem,
  onRemoveTrueFalseSubItem,
  onUpdateShortAnswerItem,
  onAddShortAnswerVariant,
  onRemoveShortAnswerVariant,
  onTogglePreview,
  onToggleCollapse,
  onMoveUp,
  onMoveDown,
  onDuplicate,
  onDelete,
  onToggleSingleJson,
  onChangeSingleJsonDraft,
  onCopySingleJson,
  onApplySingleJson,
}) => {
  const { user } = useAuth();
  const [localImageEngine, setLocalImageEngine] = useState<AiImageEngine>('cf-workers-ai');
  const effectiveCanUsePremiumAi = canUsePremiumAi ?? hasPremiumAiAccess(user?.email);
  const effectiveImageEngine = imageEngine ?? localImageEngine;
  const handleSelectImageEngine = (next: AiImageEngine) => {
    if (onChangeImageEngine) {
      onChangeImageEngine(next);
    } else {
      setLocalImageEngine(next);
    }
  };
  const cardRef = useRef<HTMLDivElement | null>(null);
  const activeFieldRef = useRef<FocusedField | null>(null);
  const contentTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageUploadError, setImageUploadError] = useState<string | null>(null);
  const [drawingAiImages, setDrawingAiImages] = useState(false);
  const [drawingProgressText, setDrawingProgressText] = useState<string | null>(null);
  const [drawingOptionIdx, setDrawingOptionIdx] = useState<number | null>(null);
  const [aiImageError, setAiImageError] = useState<string | null>(null);
  const [sharedChoicesInput, setSharedChoicesInput] = useState('');
  const [showPassage, setShowPassage] = useState(() => Boolean(q.passage?.trim()));
  const [showListeningModal, setShowListeningModal] = useState(false);
  const [r2ImagePickerTarget, setR2ImagePickerTarget] = useState<
    { kind: 'question' } | { kind: 'option'; index: number } | null
  >(null);
  const [isFieldFocused, setIsFieldFocused] = useState(false);

  const passageHasAudio = hasAudioBlockInPassage(q.passage);
  const parsedPassageAudio = passageHasAudio ? extractFirstAudioBlockFromPassage(q.passage) : null;
  const isPassageAudioPending = Boolean(
    parsedPassageAudio && !parsedPassageAudio.url && parsedPassageAudio.transcript.trim(),
  );
  const hasPromptedOptionImages =
    Array.isArray(q.option_image_prompts) && q.option_image_prompts.some((p) => p?.trim());
  const hasGeneratedOptionImages = hasOptionImages(q.option_images);

  const handleDrawAiOptionImages = async (targetIdx?: number) => {
    if (drawingAiImages) return;
    const prompts = Array.isArray(q.option_image_prompts) ? q.option_image_prompts : [];
    const currentImages: (string | null)[] = q.options.map((_, i) => q.option_images?.[i] ?? null);

    let indicesToDraw: number[] = [];
    if (typeof targetIdx === 'number') {
      if (prompts[targetIdx]?.trim()) {
        indicesToDraw = [targetIdx];
      }
    } else {
      const missingIndices = q.options
        .map((_, i) => i)
        .filter((i) => Boolean(prompts[i]?.trim()) && !currentImages[i]?.trim());
      indicesToDraw =
        missingIndices.length > 0
          ? missingIndices
          : q.options.map((_, i) => i).filter((i) => Boolean(prompts[i]?.trim()));
    }

    if (indicesToDraw.length === 0) return;

    setAiImageError(null);
    setDrawingAiImages(true);
    let succeeded = 0;
    const blockedLetters: string[] = [];
    const failedNotes: string[] = [];
    try {
      const workingImages = [...currentImages];
      for (let step = 0; step < indicesToDraw.length; step += 1) {
        const optIdx = indicesToDraw[step];
        const promptText = (prompts[optIdx] || '').trim();
        if (!promptText) continue;
        const letter = String.fromCharCode(65 + optIdx);
        setDrawingOptionIdx(optIdx);
        setDrawingProgressText(
          indicesToDraw.length > 1
            ? `Đang vẽ ${letter} (${step + 1}/${indicesToDraw.length})...`
            : `Đang vẽ ${letter}...`,
        );
        try {
          const res = await cfAiImage.generate({
            prompt: promptText,
            engine: effectiveImageEngine,
          });
          workingImages[optIdx] = res.url;
          succeeded += 1;
          const allOptsHaveImg =
            workingImages.length >= q.options.length &&
            workingImages.every((img) => Boolean(img?.trim()));
          onUpdateQuestion(qIdx, {
            option_images: [...workingImages],
            ...(allOptsHaveImg ? { needs_image: false } : {}),
          });
        } catch (imgErr) {
          const cfErr = imgErr as Error & { code?: string; status?: number };
          if (cfErr.status === 401 || cfErr.status === 429) {
            throw cfErr;
          }
          const msg = cfErr.message || '';
          if (cfErr.code === 'NSFW_FILTERED' || cfErr.status === 422 || /8007|nsfw/i.test(msg)) {
            blockedLetters.push(letter);
          } else {
            failedNotes.push(`${letter}: ${msg || 'lỗi không xác định'}`);
          }
        }
      }

      if (blockedLetters.length > 0 || failedNotes.length > 0) {
        const details: string[] = [];
        if (blockedLetters.length > 0) {
          details.push(
            `tranh ${blockedLetters.join(', ')} bị bộ lọc an toàn chặn (giữ SVG fallback — hãy sửa mô tả trung tính hơn để vẽ lại)`,
          );
        }
        if (failedNotes.length > 0) {
          details.push(failedNotes.join('; '));
        }
        setAiImageError(
          `Đã vẽ ${succeeded}/${indicesToDraw.length} tranh; ${details.join('; ')}.`,
        );
      }
    } catch (err) {
      setAiImageError(
        err instanceof Error && err.message
          ? err.message
          : 'Không thể vẽ tranh AI lúc này. Vui lòng thử lại.',
      );
    } finally {
      setDrawingAiImages(false);
      setDrawingProgressText(null);
      setDrawingOptionIdx(null);
    }
  };

  const normalizedCourseCode = (courseCode || '').toUpperCase();
  const normalizedCourseName = (courseName || '').toLowerCase();
  const isChemCourse =
    normalizedCourseCode.startsWith('CHEM') || normalizedCourseName.includes('hóa');
  const isMatrixCourse =
    normalizedCourseCode === 'MATH160' || normalizedCourseName.includes('ma trận');
  const isDoubleShortWeight =
    isMatrixCourse ||
    normalizedCourseCode === 'THPT-TOAN' ||
    (normalizedCourseCode.startsWith('THPT-') && /\bto[aá]n\b/i.test(normalizedCourseName));

  const quickSnippets = [
    ...QUICK_MATH_SNIPPETS,
    ...(isChemCourse
      ? [
          {
            label: '\\rightleftharpoons',
            insert: '\\rightleftharpoons ',
            cursorOffset: 19,
            title: 'Mũi tên thuận nghịch (Hóa học)',
          },
          {
            label: '\\Delta',
            insert: '\\Delta ',
            cursorOffset: 7,
            title: 'Biến thiên / nhiệt độ (Δ)',
          },
        ]
      : []),
    ...(isMatrixCourse
      ? [
          {
            label: 'Ma trận 2×2',
            insert: '\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}',
            cursorOffset: 16,
            title: 'Mẫu ma trận 2×2 (MATH160)',
          },
        ]
      : []),
  ];

  const handleFieldFocus = (field: FocusedField) => {
    activeFieldRef.current = field;
    setIsFieldFocused(true);
  };

  const handleFieldBlur = () => {
    window.setTimeout(() => {
      if (!cardRef.current?.contains(document.activeElement)) {
        setIsFieldFocused(false);
      }
    }, 120);
  };

  const handleImageUpload = async (file: File | Blob) => {
    if (!user?.id) {
      setImageUploadError('Vui lòng đăng nhập để tải ảnh minh họa.');
      return;
    }
    setImageUploadError(null);
    setUploadingImage(true);
    try {
      const publicUrl = await uploadQuestionImage(file, user.id);
      onUpdateQuestion(qIdx, { image_url: publicUrl });
    } catch (err) {
      setImageUploadError(
        err instanceof Error ? err.message : 'Không thể nén và tải ảnh lên.',
      );
    } finally {
      setUploadingImage(false);
    }
  };

  const handleContentPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleImageUpload(file);
          return;
        }
      }
    }
  };
  const isTf = q.question_type === 'true_false';
  const isShort = q.question_type === 'short_answer';
  const isMulti = q.question_type === 'multi_select';
  const isDropdown = q.question_type === 'dropdown_match';
  const isWriting = q.question_type === 'writing';
  const tfAns = getNormalizedTrueFalseAnswers({
    tf_answers: q.tf_answers,
    options: q.options,
  });
  const shortAnsList =
    Array.isArray(q.short_answers) && q.short_answers.length > 0 ? q.short_answers : [''];
  const multiCorrectSet = new Set(
    getNormalizedCorrectIndices({
      correct_indices: q.correct_indices,
      options: q.options,
    }),
  );
  const matchItemsList: DropdownMatchItem[] =
    Array.isArray(q.match_items) && q.match_items.length > 0
      ? q.match_items
      : [
          { label: 'Mục 1', choices: ['Lựa chọn 1', 'Lựa chọn 2'], answer: 'Lựa chọn 1' },
          { label: 'Mục 2', choices: ['Lựa chọn 1', 'Lựa chọn 2'], answer: 'Lựa chọn 1' },
        ];

  const parseChoicesText = (raw: string): string[] => {
    const sep = raw.includes('|') ? '|' : ',';
    return raw
      .split(sep)
      .map((s) => s.trim())
      .filter(Boolean);
  };

  const difficultyLabel =
    q.difficulty === 'easy' ? 'Dễ' : q.difficulty === 'hard' ? 'Khó' : 'TB';
  const typeShortLabel = isWriting
    ? `Writing (${WRITING_QUESTION_WEIGHT}×)`
    : isTf
      ? `Đúng/Sai ${q.options.length} ý`
      : isShort
        ? 'Trả lời ngắn'
        : isMulti
          ? `Chọn nhiều (${q.options.length})`
          : isDropdown
            ? `Dropdown (${matchItemsList.length} mục)`
            : 'MCQ';

  const handleInsertSnippet = (insert: string, cursorOffset?: number) => {
    const target =
      activeFieldRef.current ??
      (contentTextareaRef.current
        ? { kind: 'content' as const, el: contentTextareaRef.current }
        : null);
    if (!target) return;

    const { el } = target;
    const currentValue = el.value ?? '';
    const start = el.selectionStart ?? currentValue.length;
    const end = el.selectionEnd ?? start;
    const nextValue = currentValue.slice(0, start) + insert + currentValue.slice(end);
    const nextCursor = start + (cursorOffset ?? insert.length);

    if (target.kind === 'passage') {
      onUpdateQuestion(qIdx, { passage: nextValue });
    } else if (target.kind === 'content') {
      onUpdateQuestion(qIdx, { content: nextValue });
    } else if (target.kind === 'explanation') {
      onUpdateQuestion(qIdx, { explanation: nextValue });
    } else if (target.kind === 'option') {
      onUpdateOption(qIdx, target.index, nextValue);
    } else if (target.kind === 'short') {
      onUpdateShortAnswerItem(qIdx, target.index, nextValue);
    }

    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const lintCardClass = isLintFlagged
    ? 'border-indigo-500 ring-2 ring-indigo-500/45 shadow-[0_0_24px_-6px_rgba(99,102,241,0.45)] dark:border-indigo-400 dark:ring-indigo-400/35 love:border-pink-500 love:ring-pink-400/45 sour:border-violet-600 sour:ring-violet-500/45 guts:border-rose-500 guts:ring-rose-500/45 christmas:border-amber-400 christmas:ring-amber-400/45 tet:border-amber-400 tet:ring-amber-400/45'
    : 'border-slate-200 dark:border-slate-800';

  if (isCollapsed && !isEditingSingleJson) {
    return (
      <div
        id={`draft-q-${q.tempId}`}
        className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-white px-4 py-3 transition hover:border-indigo-300 dark:bg-slate-900 dark:hover:border-indigo-800 ${lintCardClass}`}
      >
        <button
          type="button"
          onClick={() => onToggleCollapse?.(q.tempId)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span className="shrink-0 rounded-lg bg-indigo-50 px-2 py-0.5 text-xs font-extrabold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
            Câu {qIdx + 1}
          </span>
          <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {typeShortLabel} • {difficultyLabel}
          </span>
          {q.needs_image && !q.image_url?.trim() && !hasVisualInQuestionOptions(q) && (
            <span
              title={q.image_hint || 'Cần bổ sung hình ảnh từ đề gốc'}
              className="shrink-0 rounded-md border border-amber-300/80 bg-amber-50 px-1.5 py-0.5 text-[11px] font-bold text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-200"
            >
              📷 Thiếu ảnh
            </span>
          )}
          <div className="min-w-0 flex-1 overflow-hidden">
            {q.content?.trim() ? (
              <div className="line-clamp-1 max-h-7 overflow-hidden text-xs font-medium text-slate-700 dark:text-slate-200 [&_.katex-display]:my-0 [&_.katex-display]:inline-block">
                <MathChemRenderer content={q.content.trim()} inline />
              </div>
            ) : (
              <span className="block truncate text-xs font-medium text-slate-400">
                (Chưa nhập nội dung câu hỏi)
              </span>
            )}
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {onMoveUp && (
            <button
              type="button"
              disabled={!canMoveUp}
              onClick={() => onMoveUp(qIdx)}
              title="Di chuyển lên"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
          )}
          {onMoveDown && (
            <button
              type="button"
              disabled={!canMoveDown}
              onClick={() => onMoveDown(qIdx)}
              title="Di chuyển xuống"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
          )}
          {onToggleCollapse && (
            <button
              type="button"
              onClick={() => onToggleCollapse(q.tempId)}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
            >
              <ChevronDown className="h-3.5 w-3.5" /> Mở sửa
            </button>
          )}
          <button
            type="button"
            onClick={() => onDuplicate(qIdx)}
            title="Nhân bản câu này xuống dưới"
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(qIdx)}
            title="Xóa câu này"
            className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={cardRef}
      id={`draft-q-${q.tempId}`}
      className={`space-y-3 rounded-2xl border bg-white p-5 dark:bg-slate-900 ${lintCardClass}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
            Câu {qIdx + 1}
          </span>
          <div className="inline-flex flex-wrap overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-bold dark:border-slate-700 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => onSwitchType(qIdx, 'mcq')}
              className={`px-2 py-1 transition ${
                !isTf && !isShort && !isMulti && !isDropdown && !isWriting
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {!isTf && !isShort && !isMulti && !isDropdown && !isWriting && q.options.length !== 4
                ? `${q.options.length} lựa chọn (1×)`
                : '4 lựa chọn (1×)'}
            </button>
            <button
              type="button"
              onClick={() => onSwitchType(qIdx, 'multi_select')}
              className={`px-2 py-1 transition ${
                isMulti
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              Chọn nhiều (1×)
            </button>
            <button
              type="button"
              onClick={() => onSwitchType(qIdx, 'true_false')}
              className={`px-2 py-1 transition ${
                isTf
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              Đúng/Sai {isTf ? `${q.options.length} ý` : '4–10 ý'} (4×)
            </button>
            <button
              type="button"
              onClick={() => onSwitchType(qIdx, 'short_answer')}
              className={`px-2 py-1 transition ${
                isShort
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              Trả lời ngắn ({isDoubleShortWeight ? '2×' : '1×'})
            </button>
            <button
              type="button"
              onClick={() => onSwitchType(qIdx, 'dropdown_match')}
              className={`px-2 py-1 transition ${
                isDropdown
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              Dropdown (1×)
            </button>
            <button
              type="button"
              onClick={() => onSwitchType(qIdx, 'writing')}
              className={`px-2 py-1 transition ${
                isWriting
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              Writing ({WRITING_QUESTION_WEIGHT}×)
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-28">
            <CustomSelect<Difficulty>
              value={q.difficulty}
              onChange={(val) => onUpdateQuestion(qIdx, { difficulty: val })}
              size="sm"
              ariaLabel="Mức độ câu hỏi"
              options={[
                { value: 'easy', label: 'Dễ' },
                { value: 'medium', label: 'Trung bình' },
                { value: 'hard', label: 'Khó' },
              ]}
              triggerClassName="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 love:border-pink-200 love:bg-white love:text-rose-950"
            />
          </div>
          <button
            type="button"
            onClick={() => onToggleSingleJson(q)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
              isEditingSingleJson
                ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                : 'border-slate-200 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800'
            }`}
          >
            <span className="font-mono font-bold">{'{ }'}</span> JSON
          </button>
          <button
            type="button"
            onClick={() => onTogglePreview(q.tempId)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Eye className="h-3.5 w-3.5" />
            {isPreview ? 'Sửa text' : 'Xem LaTeX'}
          </button>
          {onMoveUp && (
            <button
              type="button"
              disabled={!canMoveUp}
              onClick={() => onMoveUp(qIdx)}
              title="Di chuyển lên"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
          )}
          {onMoveDown && (
            <button
              type="button"
              disabled={!canMoveDown}
              onClick={() => onMoveDown(qIdx)}
              title="Di chuyển xuống"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
          )}
          {onToggleCollapse && (
            <button
              type="button"
              onClick={() => onToggleCollapse(q.tempId)}
              title="Thu gọn câu này"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ChevronUp className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Thu gọn</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onDuplicate(qIdx)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            title="Nhân bản câu này xuống dưới"
          >
            <Copy className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Nhân bản</span>
          </button>
          <button
            type="button"
            onClick={() => onDelete(qIdx)}
            className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
            title="Xóa câu này"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {isEditingSingleJson ? (
        <div className="min-w-0 space-y-2.5 rounded-xl border border-indigo-200/80 bg-slate-50 p-3.5 dark:border-indigo-900/60 dark:bg-slate-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
              Sửa trực tiếp JSON Câu {qIdx + 1}
            </span>
            <button
              type="button"
              onClick={() => onCopySingleJson(q.tempId)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {isCopiedSingleJson ? (
                <Check className="h-3 w-3 text-emerald-500" />
              ) : (
                <ClipboardCopy className="h-3 w-3" />
              )}
              {isCopiedSingleJson ? 'Đã copy' : 'Copy'}
            </button>
          </div>

          <textarea
            rows={11}
            value={singleJsonDraft}
            onChange={(e) => onChangeSingleJsonDraft(q.tempId, e.target.value)}
            spellCheck={false}
            className="w-full min-w-0 rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs leading-relaxed text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />

          {singleJsonError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 break-words">{singleJsonError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => onToggleSingleJson(q)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={() => onApplySingleJson(qIdx, q.tempId)}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-700"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Áp dụng
            </button>
          </div>
        </div>
      ) : isPreview ? (
        <div className="space-y-3 rounded-xl bg-slate-50 p-4 dark:bg-slate-950">
          {!isWriting && q.passage?.trim() && (
            <div className="rounded-xl border border-indigo-200/80 bg-white p-3.5 text-sm leading-relaxed text-slate-700 dark:border-indigo-900/60 dark:bg-slate-900 dark:text-slate-200">
              <div className="mb-1 text-[11px] font-bold tracking-wide text-indigo-600 uppercase dark:text-indigo-400">
                Đoạn văn dùng chung
              </div>
              <MathChemRenderer content={q.passage} />
            </div>
          )}
          {q.content?.trim() && (
            <div className="text-sm font-semibold">
              <MathChemRenderer content={q.content} />
            </div>
          )}
          {q.image_url && <QuestionImageViewer src={q.image_url} />}
          {isWriting ? (() => {
            const parsedWriting = parseWritingTask(q);
            return (
              <div className="space-y-3 rounded-xl border border-teal-200/80 bg-teal-50/45 p-3.5 dark:border-teal-900/60 dark:bg-teal-950/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-teal-900 dark:text-teal-200">
                    ✍️ Writing •{' '}
                    {parsedWriting.kind === 'part1_email'
                      ? 'Part 1 (Email)'
                      : parsedWriting.kind === 'part2_choice'
                        ? 'Part 2 (Article / Story)'
                        : parsedWriting.kind === 'part2_article'
                          ? 'Part 2 (Article)'
                          : 'Part 2 (Story)'}
                  </span>
                  <span className="rounded-lg bg-white/85 px-2 py-0.5 text-[11px] font-bold text-teal-700 dark:bg-slate-900 dark:text-teal-300">
                    5.00 điểm
                  </span>
                </div>

                {parsedWriting.kind === 'part1_email' && parsedWriting.email && (
                  <div className="space-y-2.5 rounded-xl border border-sky-200 bg-white p-3.5 text-xs dark:border-sky-800/70 dark:bg-slate-900">
                    <div className="border-b border-sky-100 pb-2 text-[11px] font-bold text-sky-900 dark:border-sky-900/60 dark:text-sky-200">
                      <div>From: {parsedWriting.email.from}</div>
                      {parsedWriting.email.subject && <div>Subject: {parsedWriting.email.subject}</div>}
                    </div>
                    <div className="whitespace-pre-line leading-relaxed text-slate-800 dark:text-slate-100">
                      {parsedWriting.email.body}
                    </div>
                    {parsedWriting.email.notes.length > 0 && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50/80 p-2.5 dark:border-amber-800/60 dark:bg-amber-950/30">
                        <div className="mb-1 text-[10px] font-extrabold text-amber-900 uppercase dark:text-amber-200">
                          Notes ({parsedWriting.email.notes.length}/4):
                        </div>
                        <ul className="list-decimal space-y-0.5 pl-4 text-xs text-amber-950 dark:text-amber-100">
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
                      <div className="rounded-xl border border-teal-200 bg-white p-3 text-xs dark:border-teal-800/70 dark:bg-slate-900">
                        <div className="mb-1 font-extrabold text-teal-800 dark:text-teal-200">
                          Option 1: Article — {parsedWriting.article.title}
                        </div>
                        <div className="whitespace-pre-line leading-relaxed text-slate-700 dark:text-slate-200">
                          {parsedWriting.article.noticeBody}
                        </div>
                      </div>
                    )}
                    {parsedWriting.story && (
                      <div className="rounded-xl border border-indigo-200 bg-white p-3 text-xs dark:border-indigo-800/70 dark:bg-slate-900">
                        <div className="mb-1 font-extrabold text-indigo-800 dark:text-indigo-200">
                          Option 2: Story
                        </div>
                        <p className="text-slate-600 dark:text-slate-300">{parsedWriting.story.instruction}</p>
                        {parsedWriting.story.openingSentence && (
                          <blockquote className="mt-2 rounded-lg border-l-2 border-indigo-500 bg-indigo-50/70 px-2.5 py-1.5 font-semibold italic text-indigo-950 dark:bg-indigo-950/40 dark:text-indigo-100">
                            “{parsedWriting.story.openingSentence}”
                          </blockquote>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {parsedWriting.kind === 'part2_article' && parsedWriting.article && (
                  <div className="rounded-xl border border-teal-200 bg-white p-3.5 text-xs dark:border-teal-800/70 dark:bg-slate-900">
                    <div className="mb-1 font-extrabold text-teal-800 dark:text-teal-200">
                      {parsedWriting.article.announcementHeader}: {parsedWriting.article.title}
                    </div>
                    <div className="whitespace-pre-line leading-relaxed text-slate-700 dark:text-slate-200">
                      {parsedWriting.article.noticeBody}
                    </div>
                  </div>
                )}

                {parsedWriting.kind === 'part2_story' && parsedWriting.story && (
                  <div className="rounded-xl border border-indigo-200 bg-white p-3.5 text-xs dark:border-indigo-800/70 dark:bg-slate-900">
                    <p className="text-slate-700 dark:text-slate-200">{parsedWriting.story.instruction}</p>
                    {parsedWriting.story.openingSentence && (
                      <blockquote className="mt-2 rounded-lg border-l-2 border-indigo-500 bg-indigo-50/70 px-2.5 py-1.5 font-semibold italic text-indigo-950 dark:bg-indigo-950/40 dark:text-indigo-100">
                        “{parsedWriting.story.openingSentence}”
                      </blockquote>
                    )}
                  </div>
                )}
              </div>
            );
          })() : isDropdown ? (
            <div className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/40 p-3 dark:border-violet-800/60 dark:bg-violet-950/20">
              <div className="text-xs font-bold text-violet-700 dark:text-violet-300">
                Chọn đáp án từ Dropdown ({matchItemsList.length} mục):
              </div>
              {matchItemsList.map((item, mIdx) => (
                <div
                  key={mIdx}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="min-w-0 flex-1 font-medium">
                    <MathChemRenderer content={item.label || `Mục ${mIdx + 1}`} inline />
                  </div>
                  <span className="shrink-0 rounded-lg bg-emerald-100 px-2.5 py-0.5 text-xs font-extrabold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                    ✓{' '}
                    {item.answer ? (
                      <MathChemRenderer content={item.answer} inline />
                    ) : (
                      'Chưa chọn'
                    )}
                  </span>
                </div>
              ))}
            </div>
          ) : isMulti ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {q.options.map((opt, oIdx) => (
                <div
                  key={oIdx}
                  className={`flex items-start gap-2 rounded-xl border p-3 text-sm leading-relaxed ${
                    multiCorrectSet.has(oIdx)
                      ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <span
                    className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-extrabold ${
                      multiCorrectSet.has(oIdx)
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-slate-300 text-transparent dark:border-slate-600'
                    }`}
                  >
                    ✓
                  </span>
                  <div className="min-w-0 flex-1">
                    <strong className="mr-1.5">{String.fromCharCode(65 + oIdx)}.</strong>
                    <MathChemRenderer content={opt} inline />
                  </div>
                </div>
              ))}
            </div>
          ) : isShort ? (
            <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3 text-sm dark:border-sky-800/60 dark:bg-sky-950/30">
              <span className="text-xs font-bold text-sky-700 dark:text-sky-300">
                Đáp án chuẩn (Trả lời ngắn):{' '}
              </span>
              <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                {shortAnsList.filter((s) => s.trim()).join(' • ') || 'Chưa nhập đáp án'}
              </span>
            </div>
          ) : isTf ? (
            <div className="space-y-2">
              {q.options.map((opt, oIdx) => {
                const isTrue = tfAns[oIdx];
                return (
                  <div
                    key={oIdx}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="min-w-0 flex-1 leading-relaxed">
                      <strong className="mr-1.5">{getTrueFalseSubLabel(oIdx)})</strong>
                      <MathChemRenderer content={opt} inline />
                    </div>
                    <span
                      className={`shrink-0 rounded-lg px-2.5 py-0.5 text-xs font-extrabold ${
                        isTrue
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                      }`}
                    >
                      {isTrue ? 'Đúng' : 'Sai'}
                    </span>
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
              <div className={`grid grid-cols-1 gap-2 ${useThreeColGrid ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                {q.options.map((opt, oIdx) => {
                  const optImgUrl = getOptionImageUrl(q, oIdx);
                  const optCls =
                    q.correct_index === oIdx
                      ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900';
                  if (optionsHaveVisual) {
                    return (
                      <div
                        key={oIdx}
                        className={`flex flex-col gap-1.5 rounded-xl border p-3 text-sm leading-relaxed ${optCls}`}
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
                      className={`rounded-xl border p-3 text-sm leading-relaxed ${optCls}`}
                    >
                      <strong className="mr-1.5">{String.fromCharCode(65 + oIdx)}.</strong>
                      <MathChemRenderer content={opt} inline />
                    </div>
                  );
                })}
              </div>
            );
          })()}
          {q.explanation && (
            <div className="border-t border-slate-200 pt-2.5 text-sm leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300">
              <strong>Giải thích: </strong>
              <MathChemRenderer content={q.explanation} />
            </div>
          )}
        </div>
      ) : (
        <>
          {isFieldFocused && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/80 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-950/70">
              <span className="mr-1 text-[10px] font-bold tracking-wide text-slate-400 uppercase">
                Chèn nhanh:
              </span>
              {quickSnippets.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  title={item.title}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInsertSnippet(item.insert, item.cursorOffset)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/60"
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}

          {showPassage || q.passage?.trim() ? (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Đoạn văn dùng chung (tùy chọn — Reading / Cloze / Audio Listening)
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowListeningModal(true)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                      passageHasAudio
                        ? 'bg-teal-100 text-teal-800 hover:bg-teal-200 dark:bg-teal-950/70 dark:text-teal-300'
                        : 'bg-teal-50 text-teal-700 hover:bg-teal-100 dark:bg-teal-950/50 dark:text-teal-300'
                    }`}
                  >
                    <Headphones className="h-3 w-3" />
                    {passageHasAudio ? 'Sửa / Tạo Audio Listening' : 'Thêm Audio Listening'}
                  </button>
                  {qIdx > 0 && prevPassage?.trim() && (
                    <button
                      type="button"
                      onClick={() => onUpdateQuestion(qIdx, { passage: prevPassage || '' })}
                      className="rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                    >
                      Dùng lại đoạn văn câu trước
                    </button>
                  )}
                  {!q.passage?.trim() && (
                    <button
                      type="button"
                      onClick={() => setShowPassage(false)}
                      className="rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      Thu gọn
                    </button>
                  )}
                </div>
              </div>
              {isPassageAudioPending && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/80 bg-amber-50/90 px-3 py-2 text-[11px] font-semibold text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                  <span>
                    🎙️ Đoạn này đã có Transcript Listening nhưng chưa tạo file <code>.mp3</code>.
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowListeningModal(true)}
                    className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1 text-[11px] font-extrabold text-white hover:bg-teal-700"
                  >
                    <Mic className="h-3 w-3" /> Tạo Audio Azure AI ngay
                  </button>
                </div>
              )}
              <textarea
                data-field="passage"
                rows={q.passage?.trim() ? 4 : 2}
                value={q.passage || ''}
                onFocus={(e) => handleFieldFocus({ kind: 'passage', el: e.currentTarget })}
                onBlur={handleFieldBlur}
                onChange={(e) => onUpdateQuestion(qIdx, { passage: e.target.value })}
                placeholder="Dán đoạn văn đọc hiểu, bài điền từ (1), (2)... hoặc block ```audio ... ``` cho bài nghe Listening..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
              />
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPassage(true)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-indigo-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
              >
                + Thêm đoạn văn dùng chung
              </button>
              <button
                type="button"
                onClick={() => setShowListeningModal(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-700 transition hover:bg-teal-100 dark:bg-teal-950/50 dark:text-teal-300 dark:hover:bg-teal-900/60"
              >
                <Headphones className="h-3.5 w-3.5" /> Thêm Audio Listening
              </button>
              {qIdx > 0 && prevPassage?.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateQuestion(qIdx, { passage: prevPassage || '' });
                    setShowPassage(true);
                  }}
                  className="rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                >
                  Dùng lại đoạn văn câu trước
                </button>
              )}
            </div>
          )}

          {q.needs_image && !q.image_url?.trim() && !hasVisualInQuestionOptions(q) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/80 bg-amber-50/90 px-3 py-2 text-xs font-medium text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
              <button
                type="button"
                onClick={() => contentTextareaRef.current?.focus()}
                className="min-w-0 flex-1 text-left transition hover:opacity-85"
              >
                📷 Câu này cần hình minh họa (
                <span className="font-semibold">{q.image_hint || 'theo tài liệu gốc'}</span>) —
                Bấm vào đây rồi{' '}
                <kbd className="rounded border border-amber-300 bg-white px-1 py-0.5 font-mono text-[10px] font-bold dark:border-amber-700 dark:bg-slate-900">
                  Ctrl + V
                </kbd>{' '}
                để dán ảnh
              </button>
              <button
                type="button"
                disabled={uploadingImage}
                onClick={() => imageInputRef.current?.click()}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-400/80 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 shadow-2xs transition hover:bg-amber-100 disabled:opacity-60 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-950/70"
              >
                <ImagePlus className="h-3.5 w-3.5 text-amber-600 dark:text-amber-300" />
                Tải ảnh lên
              </button>
            </div>
          )}

          <textarea
            ref={contentTextareaRef}
            data-field="content"
            rows={hasSvgMarkup(q.content) ? 6 : 2}
            value={q.content}
            onFocus={(e) => handleFieldFocus({ kind: 'content', el: e.currentTarget })}
            onBlur={handleFieldBlur}
            onPaste={handleContentPaste}
            onChange={(e) => onUpdateQuestion(qIdx, { content: e.target.value })}
            placeholder="Nội dung câu hỏi (VD: Cho $\ce{H2SO4}$ tác dụng với... hoặc Ctrl+V dán ảnh trực tiếp)"
            className={`w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 ${
              hasSvgMarkup(q.content) ? 'font-mono text-xs' : 'text-sm'
            }`}
          />

          {hasSvgMarkup(q.content) && (
            <div className="space-y-2 rounded-xl border border-teal-200/80 bg-teal-50/40 p-3 dark:border-teal-800/60 dark:bg-teal-950/20">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-teal-800 dark:text-teal-200">
                  Xem nhanh hình SVG trong nội dung câu hỏi
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const stripped = q.content
                      .replace(/```svg\b[\s\S]*?```/gi, '')
                      .replace(/<svg\b[\s\S]*?<\/svg>/gi, '')
                      .trim();
                    onUpdateQuestion(qIdx, { content: stripped });
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/50 dark:bg-slate-900 dark:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" />
                  Gỡ SVG khỏi nội dung
                </button>
              </div>
              <div className="rounded-lg bg-white/80 p-2 dark:bg-slate-950/60">
                <MathChemRenderer content={q.content} />
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={imageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleImageUpload(file);
                }}
              />
              <button
                type="button"
                disabled={uploadingImage}
                onClick={() => imageInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/50"
              >
                {uploadingImage ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
                    Đang nén &amp; tải ảnh...
                  </>
                ) : (
                  <>
                    <ImagePlus className="h-3.5 w-3.5 text-indigo-500" />
                    {q.image_url ? 'Đổi ảnh minh họa' : '+ Thêm ảnh minh họa'}
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setR2ImagePickerTarget({ kind: 'question' })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50/75 px-2.5 py-1.5 text-xs font-semibold text-sky-800 transition hover:border-sky-300 hover:bg-sky-100 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-200 dark:hover:bg-sky-950/70"
              >
                <FolderOpen className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                🖼️ Chọn từ kho ảnh R2
              </button>
              {!hasSvgMarkup(q.content) && !isTf && !isShort && !isDropdown && (
                <button
                  type="button"
                  onClick={() => {
                    const tpl =
                      '```svg\n<svg viewBox="0 0 660 190" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">\n  <rect x="10" y="28" width="200" height="148" rx="10"/>\n  <text x="110" y="20" text-anchor="middle" fill="currentColor" stroke="none" font-size="14" font-weight="bold">A</text>\n  <rect x="230" y="28" width="200" height="148" rx="10"/>\n  <text x="330" y="20" text-anchor="middle" fill="currentColor" stroke="none" font-size="14" font-weight="bold">B</text>\n  <rect x="450" y="28" width="200" height="148" rx="10"/>\n  <text x="550" y="20" text-anchor="middle" fill="currentColor" stroke="none" font-size="14" font-weight="bold">C</text>\n</svg>\n```';
                    const nextContent = q.content.trim()
                      ? `${q.content.trim()}\n\n${tpl}`
                      : tpl;
                    onUpdateQuestion(qIdx, { content: nextContent });
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1.5 text-xs font-semibold text-teal-800 transition hover:bg-teal-100 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-200"
                >
                  + Chèn khung SVG A | B | C
                </button>
              )}
              <span
                title="Hỗ trợ Ctrl+V dán ảnh trực tiếp vào ô nội dung (tự nén WebP ≤ 1200px)"
                className="cursor-help text-[11px] text-slate-400 dark:text-slate-500"
              >
                Dán ảnh bằng Ctrl+V
              </span>
            </div>

            {imageUploadError && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                {imageUploadError}
              </p>
            )}

            {q.image_url && (
              <div className="inline-flex max-w-full flex-wrap items-start gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-xs dark:border-slate-700">
                <QuestionImageViewer
                  src={q.image_url}
                  alt={`Ảnh minh họa câu ${qIdx + 1}`}
                  className="mt-0"
                />
                <button
                  type="button"
                  onClick={() => onUpdateQuestion(qIdx, { image_url: null })}
                  title="Xóa ảnh minh họa"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/60 dark:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" />
                  Xóa ảnh
                </button>
              </div>
            )}
          </div>

          {isWriting ? (() => {
            const parsedWriting = parseWritingTask(q);
            const applyWritingTemplate = (kind: WritingTaskKind) => {
              const nextPassage = buildWritingPassageTemplate(kind);
              const nextContent =
                kind === 'part1_email'
                  ? 'Write an email to Alex using all the notes (about 100 words).'
                  : kind === 'part2_article'
                    ? 'Write an article answering the questions (about 100 words).'
                    : kind === 'part2_story'
                      ? 'Your story must begin with the given sentence. Write about 100 words.'
                      : 'Choose ONE of these questions (Option 1: Article or Option 2: Story). Write your answer in about 100 words.';
              onUpdateQuestion(qIdx, { passage: nextPassage, content: nextContent });
            };
            return (
              <div className="space-y-3 rounded-xl border border-teal-200/80 bg-teal-50/45 p-3.5 dark:border-teal-900/60 dark:bg-teal-950/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-teal-900 dark:text-teal-200">
                    ✍️ Bài thi tự luận PET Writing (5.00 điểm • Chấm AI theo 4 tiêu chí Cambridge)
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'part1_email', label: 'Mẫu Part 1: Email' },
                        { id: 'part2_choice', label: 'Mẫu Part 2: Tự chọn' },
                        { id: 'part2_article', label: 'Mẫu Article' },
                        { id: 'part2_story', label: 'Mẫu Story' },
                      ] as const
                    ).map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyWritingTemplate(tpl.id)}
                        className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                          parsedWriting.kind === tpl.id
                            ? 'border-teal-600 bg-teal-600 text-white'
                            : 'border-teal-300 bg-white text-teal-800 hover:bg-teal-50 dark:border-teal-700 dark:bg-slate-900 dark:text-teal-200'
                        }`}
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="rounded-xl border border-teal-200/70 bg-white/85 px-3 py-2 text-[11px] leading-relaxed text-slate-600 dark:border-teal-900/50 dark:bg-slate-900/75 dark:text-slate-300">
                  <div>
                    Nhận diện hiện tại:{' '}
                    <strong className="text-teal-700 dark:text-teal-300">
                      {parsedWriting.kind === 'part1_email'
                        ? `Part 1 Email (${parsedWriting.email?.notes.length ?? 0}/4 notes)`
                        : parsedWriting.kind === 'part2_choice'
                          ? 'Part 2 Tự chọn (Option 1: Article & Option 2: Story)'
                          : parsedWriting.kind === 'part2_article'
                            ? 'Part 2 Article'
                            : 'Part 2 Story'}
                    </strong>
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                    Đặt nội dung email/notes hoặc thông báo Article &amp; câu mở đầu Story vào ô <strong>Đoạn văn / Ngữ liệu</strong> phía trên; ghi bài mẫu (~100 từ) vào ô <strong>Giải thích chi tiết</strong> bên dưới.
                  </div>
                </div>
              </div>
            );
          })() : isDropdown ? (
            <div className="space-y-3 rounded-xl border border-violet-200/80 bg-violet-50/40 p-3 dark:border-violet-900/50 dark:bg-violet-950/20">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-violet-900 dark:text-violet-200">
                  Các dòng Dropdown (phải đúng 100% tất cả dòng mới được điểm):
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateQuestion(qIdx, {
                      match_items: [
                        ...matchItemsList,
                        {
                          label: `Mục ${matchItemsList.length + 1}`,
                          choices:
                            matchItemsList[0]?.choices?.length >= 2
                              ? [...matchItemsList[0].choices]
                              : ['Lựa chọn 1', 'Lựa chọn 2'],
                          answer: matchItemsList[0]?.choices?.[0] ?? 'Lựa chọn 1',
                        },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-violet-300 bg-white px-2.5 py-1 text-[11px] font-bold text-violet-700 hover:bg-violet-50 dark:border-violet-700 dark:bg-slate-900 dark:text-violet-300"
                >
                  <Plus className="h-3 w-3" /> Thêm dòng
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-violet-200/70 bg-white/80 p-2 dark:border-violet-800/50 dark:bg-slate-900/70">
                <input
                  type="text"
                  value={sharedChoicesInput}
                  onChange={(e) => setSharedChoicesInput(e.target.value)}
                  placeholder="Nhập lựa chọn chung (cách nhau bằng dấu , hoặc |)"
                  className="min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-violet-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:focus:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={() => {
                    const parsed = parseChoicesText(sharedChoicesInput);
                    if (parsed.length < 2) return;
                    onUpdateQuestion(qIdx, {
                      match_items: matchItemsList.map((item) => ({
                        ...item,
                        choices: [...parsed],
                        answer: parsed.includes(item.answer) ? item.answer : parsed[0],
                      })),
                    });
                  }}
                  className="shrink-0 rounded-lg bg-violet-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-violet-700"
                >
                  Áp dụng cho tất cả dòng
                </button>
              </div>
              <p className="text-[11px] text-violet-700/80 dark:text-violet-300/80">
                Mẹo: Trong đoạn văn hoặc nội dung câu hỏi, đánh dấu chỗ trống dạng <code>(1)</code>, <code>(2)</code>... khớp với từng mục bên dưới.
              </p>

              <div className="space-y-2">
                <div className="hidden gap-2 px-2.5 text-[10px] font-bold tracking-wide text-slate-400 uppercase sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_180px_28px]">
                  <span>Tên mục / Vị trí</span>
                  <span>Các lựa chọn</span>
                  <span>Đáp án đúng</span>
                  <span />
                </div>
                {matchItemsList.map((item, mIdx) => {
                  const rowChoices = item.choices.length > 0 ? item.choices : ['Lựa chọn 1', 'Lựa chọn 2'];
                  return (
                    <div
                      key={mIdx}
                      className="grid gap-2 rounded-xl border border-slate-200 bg-white p-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_180px_auto] sm:items-center dark:border-slate-800 dark:bg-slate-900"
                    >
                      <input
                        type="text"
                        value={item.label}
                        onChange={(e) => {
                          const next = [...matchItemsList];
                          next[mIdx] = { ...item, label: e.target.value };
                          onUpdateQuestion(qIdx, { match_items: next });
                        }}
                        placeholder={`Nhãn dòng ${mIdx + 1} (VD: a =)`}
                        className="min-w-0 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold outline-none focus:border-violet-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:focus:bg-slate-950"
                      />
                      <input
                        type="text"
                        defaultValue={item.choices.join(item.choices.some((c) => c.includes(',')) ? ' | ' : ', ')}
                        key={`${q.tempId}-${mIdx}-${item.choices.join('|')}`}
                        onBlur={(e) => {
                          const parsed = parseChoicesText(e.target.value);
                          const finalChoices = parsed.length >= 2 ? parsed : rowChoices;
                          const next = [...matchItemsList];
                          next[mIdx] = {
                            ...item,
                            choices: finalChoices,
                            answer: finalChoices.includes(item.answer) ? item.answer : finalChoices[0],
                          };
                          onUpdateQuestion(qIdx, { match_items: next });
                        }}
                        placeholder="Các lựa chọn (cách nhau bởi , hoặc |)"
                        className="min-w-0 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-violet-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:focus:bg-slate-950"
                      />
                      <CustomSelect<string>
                        value={rowChoices.includes(item.answer) ? item.answer : rowChoices[0]}
                        onChange={(val) => {
                          const next = [...matchItemsList];
                          next[mIdx] = { ...item, answer: val };
                          onUpdateQuestion(qIdx, { match_items: next });
                        }}
                        size="sm"
                        renderMath
                        ariaLabel={`Đáp án đúng dòng ${mIdx + 1}`}
                        options={rowChoices.map((c) => ({ value: c, label: `✓ ${c}` }))}
                        triggerClassName="rounded-lg border border-emerald-300 bg-emerald-50/60 px-2.5 py-1.5 text-xs font-bold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                      />
                      {matchItemsList.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateQuestion(qIdx, {
                              match_items: matchItemsList.filter((_, idx) => idx !== mIdx),
                            });
                          }}
                          title="Xóa dòng"
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <span className="hidden sm:block sm:w-7" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : isMulti ? (
            <div className="space-y-2.5 rounded-xl border border-amber-200/80 bg-amber-50/30 p-3 dark:border-amber-900/50 dark:bg-amber-950/15">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                  Tích chọn TẤT CẢ các đáp án đúng (2–6 phương án, đúng khít 100% mới có điểm):
                </span>
                {q.options.length < 6 && (
                  <button
                    type="button"
                    onClick={() => onUpdateQuestion(qIdx, { options: [...q.options, ''] })}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-700 hover:bg-amber-50 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-300"
                  >
                    <Plus className="h-3 w-3" /> Thêm phương án ({String.fromCharCode(65 + q.options.length)})
                  </button>
                )}
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {q.options.map((opt, oIdx) => {
                  const isChecked = multiCorrectSet.has(oIdx);
                  return (
                    <div key={oIdx} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {
                          const next = new Set(multiCorrectSet);
                          if (next.has(oIdx)) {
                            next.delete(oIdx);
                          } else {
                            next.add(oIdx);
                          }
                          const sorted = Array.from(next).sort((a, b) => a - b);
                          onUpdateQuestion(qIdx, {
                            correct_indices: sorted,
                            correct_index: sorted[0] ?? 0,
                          });
                        }}
                        title="Đánh dấu là một đáp án đúng"
                        className="h-4 w-4 rounded text-amber-600"
                      />
                      <span className="text-xs font-bold text-slate-500">
                        {String.fromCharCode(65 + oIdx)}.
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <input
                          type="text"
                          data-field={`option-${oIdx}`}
                          value={opt}
                          onFocus={(e) => {
                            activeFieldRef.current = { kind: 'option', index: oIdx, el: e.currentTarget };
                          }}
                          onChange={(e) => onUpdateOption(qIdx, oIdx, e.target.value)}
                          placeholder={`Phương án ${String.fromCharCode(65 + oIdx)}`}
                          className={`w-full min-w-0 rounded-xl border px-3 py-1.5 text-xs outline-none ${
                            lintOptionWarnings?.[oIdx]
                              ? 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-400/50 dark:border-amber-400 dark:bg-amber-950/30 dark:ring-amber-400/40'
                              : isChecked
                                ? 'border-emerald-400 bg-emerald-50/40 dark:border-emerald-700 dark:bg-emerald-950/20'
                                : 'border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-950'
                          }`}
                        />
                        {lintOptionWarnings?.[oIdx] && (
                          <p className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                            ⚠️ {lintOptionWarnings[oIdx]}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setR2ImagePickerTarget({ kind: 'option', index: oIdx })}
                        title={`Chọn ảnh từ kho R2 cho phương án ${String.fromCharCode(65 + oIdx)}`}
                        className="rounded-lg border border-slate-200 p-1 text-slate-400 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-600 dark:border-slate-700 dark:hover:border-sky-800 dark:hover:bg-sky-950/50 dark:hover:text-sky-300"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                      {q.options.length > 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextOpts = q.options.filter((_, idx) => idx !== oIdx);
                            const nextIndices = Array.from(multiCorrectSet)
                              .filter((idx) => idx !== oIdx)
                              .map((idx) => (idx > oIdx ? idx - 1 : idx));
                            onUpdateQuestion(qIdx, {
                              options: nextOpts,
                              correct_indices: nextIndices.length > 0 ? nextIndices : [0],
                              correct_index: nextIndices[0] ?? 0,
                            });
                          }}
                          title="Xóa phương án"
                          className="rounded-lg border border-slate-200 p-1 text-slate-400 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : isShort ? (
            <div className="space-y-2 rounded-xl border border-sky-200/80 bg-sky-50/40 p-3 dark:border-sky-900/50 dark:bg-sky-950/20">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <span className="block text-xs font-bold text-sky-900 dark:text-sky-200">
                    Đáp số chuẩn chấp nhận (chỉ ghi số nguyên/thập phân, không ghi đơn vị hay phân số):
                  </span>
                  <span className="block text-[11px] text-sky-700/80 dark:text-sky-300/80">
                    Hệ thống tự chuẩn hóa dấu phẩy (,) và dấu chấm (.) tương đương nhau.
                  </span>
                </div>
                {shortAnsList.length < 6 && (
                  <button
                    type="button"
                    onClick={() => onAddShortAnswerVariant(qIdx)}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-50 dark:border-sky-700 dark:bg-slate-900 dark:text-sky-300"
                  >
                    <Plus className="h-3 w-3" /> Thêm biến thể tương đương
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {shortAnsList.map((ansVal, ansIdx) => (
                  <div key={ansIdx} className="flex items-center gap-2">
                    <span className="shrink-0 text-[11px] font-bold text-slate-500">
                      {ansIdx === 0 ? 'Chính:' : `Phụ ${ansIdx}:`}
                    </span>
                    <input
                      type="text"
                      data-field={`short-${ansIdx}`}
                      value={ansVal}
                      onFocus={(e) => handleFieldFocus({ kind: 'short', index: ansIdx, el: e.currentTarget })}
                      onBlur={handleFieldBlur}
                      onChange={(e) => onUpdateShortAnswerItem(qIdx, ansIdx, e.target.value)}
                      placeholder={
                        ansIdx === 0
                          ? 'VD: -2,5 hoặc 0,25 hoặc 2025 (ưu tiên <= 4 ký tự)'
                          : 'Biến thể hợp lệ khác (nếu có)'
                      }
                      className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs font-bold text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    {shortAnsList.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onRemoveShortAnswerVariant(qIdx, ansIdx)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700"
                        title="Xóa đáp án phụ"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : isTf ? (
            <div className="space-y-2">
              {q.options.map((opt, oIdx) => {
                const isTrue = tfAns[oIdx];
                const subLbl = getTrueFalseSubLabel(oIdx);
                return (
                  <div key={oIdx} className="flex flex-wrap items-center gap-2">
                    <span className="w-6 text-xs font-extrabold text-slate-600 dark:text-slate-300">
                      {subLbl})
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <input
                        type="text"
                        data-field={`option-${oIdx}`}
                        value={opt}
                        onFocus={(e) => handleFieldFocus({ kind: 'option', index: oIdx, el: e.currentTarget })}
                        onBlur={handleFieldBlur}
                        onChange={(e) => onUpdateOption(qIdx, oIdx, e.target.value)}
                        placeholder={`Mệnh đề ${subLbl})...`}
                        className={`w-full min-w-0 rounded-xl border px-3 py-1.5 text-xs outline-none focus:bg-white dark:focus:bg-slate-950 ${
                          lintOptionWarnings?.[oIdx]
                            ? 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-400/50 dark:border-amber-400 dark:bg-amber-950/30 dark:ring-amber-400/40'
                            : 'border-slate-300 bg-slate-50 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950'
                        }`}
                      />
                      {lintOptionWarnings?.[oIdx] && (
                        <p className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                          ⚠️ {lintOptionWarnings[oIdx]}
                        </p>
                      )}
                    </div>
                    <div className="inline-flex shrink-0 overflow-hidden rounded-xl border border-slate-200 text-xs font-bold dark:border-slate-700">
                      <button
                        type="button"
                        onClick={() => onUpdateTrueFalseAnswer(qIdx, oIdx, true)}
                        className={`px-3 py-1.5 transition ${
                          isTrue
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-50 text-slate-500 hover:bg-slate-100 dark:bg-slate-950 dark:text-slate-400'
                        }`}
                      >
                        Đúng
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateTrueFalseAnswer(qIdx, oIdx, false)}
                        className={`px-3 py-1.5 transition ${
                          !isTrue
                            ? 'bg-rose-600 text-white'
                            : 'bg-slate-50 text-slate-500 hover:bg-slate-100 dark:bg-slate-950 dark:text-slate-400'
                        }`}
                      >
                        Sai
                      </button>
                    </div>
                    {q.options.length > TRUE_FALSE_MIN_SUB_ITEMS && (
                      <button
                        type="button"
                        onClick={() => onRemoveTrueFalseSubItem(qIdx, oIdx)}
                        title={`Xóa ý ${subLbl})`}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-400 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:hover:border-rose-800 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Hiện có {q.options.length}/{TRUE_FALSE_MAX_SUB_ITEMS} ý (hỗ trợ 2–10 ý a–j)
                </span>
                {q.options.length < TRUE_FALSE_MAX_SUB_ITEMS && (
                  <button
                    type="button"
                    onClick={() => onAddTrueFalseSubItem(qIdx)}
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/40"
                  >
                    <Plus className="h-3.5 w-3.5" /> Thêm ý ({getTrueFalseSubLabel(q.options.length)})
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {q.options.length === 3
                    ? 'Trắc nghiệm 3 lựa chọn (A–C • chuẩn PET Part 1 / Listening)'
                    : q.options.length === 8
                      ? 'Trắc nghiệm 8 lựa chọn (A–H • chuẩn PET Part 2 / Part 4)'
                      : `Trắc nghiệm ${q.options.length} lựa chọn (hỗ trợ 2–8 phương án)`}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {hasPromptedOptionImages && (
                    <div className="flex flex-wrap items-center gap-1 rounded-lg border border-fuchsia-200/80 bg-white/80 p-0.5 dark:border-fuchsia-800/60 dark:bg-slate-900/75">
                      {AI_IMAGE_ENGINE_OPTIONS.map((opt) => {
                        const isLocked = opt.tier === 'vip' && !effectiveCanUsePremiumAi;
                        const isSelected = effectiveImageEngine === opt.id && !isLocked;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={isLocked || drawingAiImages}
                            onClick={() => {
                              if (!isLocked) handleSelectImageEngine(opt.id);
                            }}
                            title={
                              isLocked
                                ? `${opt.label} chỉ dành cho tài khoản VIP / Admin`
                                : opt.label
                            }
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                              isLocked
                                ? 'cursor-not-allowed text-slate-400 opacity-75 dark:text-slate-500'
                                : isSelected
                                  ? 'bg-fuchsia-600 text-white shadow-2xs'
                                  : 'text-slate-700 hover:bg-fuchsia-50 dark:text-slate-200 dark:hover:bg-fuchsia-950/50'
                            }`}
                          >
                            {isLocked && <Lock className="h-2.5 w-2.5 shrink-0" />}
                            <span>{opt.shortLabel}</span>
                            {opt.tier === 'vip' && (
                              <span
                                className={`rounded px-1 text-[9px] font-extrabold ${
                                  isSelected
                                    ? 'bg-white/20 text-white'
                                    : 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300'
                                }`}
                              >
                                VIP
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {hasPromptedOptionImages && (
                    <button
                      type="button"
                      disabled={drawingAiImages}
                      onClick={() => void handleDrawAiOptionImages()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-fuchsia-300 bg-gradient-to-r from-fuchsia-50 to-indigo-50 px-2.5 py-1 text-[11px] font-extrabold text-fuchsia-800 shadow-2xs transition hover:from-fuchsia-100 hover:to-indigo-100 disabled:opacity-60 dark:border-fuchsia-800/70 dark:from-fuchsia-950/50 dark:to-indigo-950/50 dark:text-fuchsia-200"
                    >
                      {drawingAiImages ? (
                        <>
                          <Loader2 className="h-3 w-3 animate-spin" />
                          {drawingProgressText || 'Đang vẽ tranh AI...'}
                        </>
                      ) : (
                        <>
                          <Palette className="h-3 w-3" />
                          {hasGeneratedOptionImages &&
                          q.options.every((_, i) => !q.option_image_prompts?.[i]?.trim() || Boolean(q.option_images?.[i]?.trim()))
                            ? '🎨 Vẽ lại tranh AI (A/B/C)'
                            : '🎨 Vẽ tranh AI (A/B/C)'}
                        </>
                      )}
                    </button>
                  )}
                  {q.options.length < 8 && (
                    <button
                      type="button"
                      onClick={() => onUpdateQuestion(qIdx, { options: [...q.options, ''] })}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    >
                      <Plus className="h-3 w-3" /> Thêm phương án ({String.fromCharCode(65 + q.options.length)})
                    </button>
                  )}
                </div>
              </div>
              {aiImageError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                  {aiImageError}
                </div>
              )}
              <div className="grid gap-2.5 sm:grid-cols-2">
                {q.options.map((opt, oIdx) => {
                  const optImgUrl = getOptionImageUrl(q, oIdx);
                  const optPrompt = q.option_image_prompts?.[oIdx] ?? '';
                  const hasPromptBox =
                    Boolean(optPrompt.trim()) ||
                    hasPromptedOptionImages ||
                    Boolean(optImgUrl);
                  const optIsSvg = hasSvgMarkup(opt) || opt.includes('\n');
                  const hasVisualSplit = optIsSvg || Boolean(optImgUrl);
                  const isWideCard = hasVisualSplit || hasPromptBox;
                  const optionLetter = String.fromCharCode(65 + oIdx);

                  if (hasVisualSplit) {
                    return (
                      <div
                        key={oIdx}
                        className="sm:col-span-2 space-y-2.5 rounded-xl border border-slate-200/80 bg-white/75 p-3 dark:border-slate-800 dark:bg-slate-900/65"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label className="inline-flex cursor-pointer items-center gap-2">
                            <input
                              type="radio"
                              name={`correct-${q.tempId}`}
                              checked={q.correct_index === oIdx}
                              onChange={() => onUpdateQuestion(qIdx, { correct_index: oIdx })}
                              title="Đánh dấu là đáp án đúng"
                              className="h-4 w-4 text-emerald-600"
                            />
                            <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                              Phương án {optionLetter}.
                            </span>
                            {q.correct_index === oIdx && (
                              <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                Đáp án đúng
                              </span>
                            )}
                          </label>
                          <button
                        type="button"
                        onClick={() => setR2ImagePickerTarget({ kind: 'option', index: oIdx })}
                        title={`Chọn ảnh từ kho R2 cho phương án ${optionLetter}`}
                        className="rounded-lg border border-slate-200 p-1 text-slate-400 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-600 dark:border-slate-700 dark:hover:border-sky-800 dark:hover:bg-sky-950/50 dark:hover:text-sky-300"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                      {q.options.length > 2 && (
                            <button
                              type="button"
                              onClick={() => {
                                const nextOpts = q.options.filter((_, idx) => idx !== oIdx);
                                const nextImages = Array.isArray(q.option_images)
                                  ? q.option_images.filter((_, idx) => idx !== oIdx)
                                  : undefined;
                                const nextPrompts = Array.isArray(q.option_image_prompts)
                                  ? q.option_image_prompts.filter((_, idx) => idx !== oIdx)
                                  : undefined;
                                const nextCorrect =
                                  q.correct_index === oIdx
                                    ? 0
                                    : q.correct_index > oIdx
                                      ? q.correct_index - 1
                                      : q.correct_index;
                                onUpdateQuestion(qIdx, {
                                  options: nextOpts,
                                  ...(nextImages ? { option_images: nextImages } : {}),
                                  ...(nextPrompts ? { option_image_prompts: nextPrompts } : {}),
                                  correct_index: Math.max(0, Math.min(nextOpts.length - 1, nextCorrect)),
                                });
                              }}
                              title="Xóa phương án"
                              className="rounded-lg border border-slate-200 p-1 text-slate-400 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:items-stretch">
                          {/* Left: SVG code / Option text + AI prompt */}
                          <div className="flex min-w-0 flex-col gap-2">
                            {optIsSvg ? (
                              <textarea
                                data-field={`option-${oIdx}`}
                                rows={7}
                                value={opt}
                                onFocus={(e) => {
                                  activeFieldRef.current = {
                                    kind: 'option',
                                    index: oIdx,
                                    el: e.currentTarget,
                                  };
                                }}
                                onChange={(e) => onUpdateOption(qIdx, oIdx, e.target.value)}
                                placeholder={`Phương án ${optionLetter} (hỗ trợ SVG)`}
                                className={`min-h-[150px] w-full flex-1 resize-y rounded-xl border px-3 py-2 font-mono text-[11px] leading-relaxed outline-none ${
                                  lintOptionWarnings?.[oIdx]
                                    ? 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-400/50 dark:border-amber-400 dark:bg-amber-950/30 dark:ring-amber-400/40'
                                    : q.correct_index === oIdx
                                      ? 'border-emerald-400 bg-emerald-50/40 dark:border-emerald-700 dark:bg-emerald-950/20'
                                      : 'border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-950'
                                }`}
                              />
                            ) : (
                              <input
                                type="text"
                                data-field={`option-${oIdx}`}
                                value={opt}
                                onFocus={(e) => {
                                  activeFieldRef.current = {
                                    kind: 'option',
                                    index: oIdx,
                                    el: e.currentTarget,
                                  };
                                }}
                                onChange={(e) => onUpdateOption(qIdx, oIdx, e.target.value)}
                                placeholder={`Phương án ${optionLetter}`}
                                className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${
                                  lintOptionWarnings?.[oIdx]
                                    ? 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-400/50 dark:border-amber-400 dark:bg-amber-950/30 dark:ring-amber-400/40'
                                    : q.correct_index === oIdx
                                      ? 'border-emerald-400 bg-emerald-50/40 dark:border-emerald-700 dark:bg-emerald-950/20'
                                      : 'border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-950'
                                }`}
                              />
                            )}
                            {hasPromptBox && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <input
                                  type="text"
                                  value={optPrompt}
                                  onChange={(e) => {
                                    const nextPrompts = q.options.map((_, i) =>
                                      i === oIdx ? e.target.value : (q.option_image_prompts?.[i] ?? ''),
                                    );
                                    onUpdateQuestion(qIdx, { option_image_prompts: nextPrompts });
                                  }}
                                  placeholder={`Prompt tiếng Anh vẽ tranh ${optionLetter} (clean black-and-white line illustration...)`}
                                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700 outline-none focus:border-fuchsia-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                                />
                                {optPrompt.trim() && !optImgUrl && (
                                  <button
                                    type="button"
                                    disabled={drawingAiImages}
                                    onClick={() => void handleDrawAiOptionImages(oIdx)}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-fuchsia-200 bg-fuchsia-50 px-2 py-1 text-[11px] font-bold text-fuchsia-700 hover:bg-fuchsia-100 disabled:opacity-60 dark:border-fuchsia-800 dark:bg-fuchsia-950/50 dark:text-fuchsia-300"
                                  >
                                    {drawingOptionIdx === oIdx ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Palette className="h-3 w-3" />
                                    )}
                                    Vẽ {optionLetter}
                                  </button>
                                )}
                              </div>
                            )}
                            {lintOptionWarnings?.[oIdx] && (
                              <p className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                ⚠️ {lintOptionWarnings[oIdx]}
                              </p>
                            )}
                          </div>

                          {/* Right: Live SVG / AI Image Preview */}
                          <div className="flex min-w-0 flex-col items-center justify-center gap-2 rounded-xl border border-slate-200/80 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-950">
                            {optImgUrl ? (
                              <>
                                <img
                                  src={optImgUrl}
                                  alt={`Tranh AI phương án ${optionLetter}`}
                                  className="mx-auto max-h-44 w-full max-w-xs rounded-lg object-contain"
                                />
                                <div className="flex flex-wrap items-center justify-center gap-2">
                                  {optPrompt.trim() && (
                                    <button
                                      type="button"
                                      disabled={drawingAiImages}
                                      onClick={() => void handleDrawAiOptionImages(oIdx)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-fuchsia-200 bg-fuchsia-50 px-2 py-0.5 text-[11px] font-bold text-fuchsia-700 hover:bg-fuchsia-100 disabled:opacity-60 dark:border-fuchsia-800 dark:bg-fuchsia-950/50 dark:text-fuchsia-300"
                                    >
                                      {drawingOptionIdx === oIdx ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <RefreshCw className="h-3 w-3" />
                                      )}
                                      Vẽ lại tranh {optionLetter}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextImages = q.options.map((_, i) =>
                                        i === oIdx ? null : (q.option_images?.[i] ?? null),
                                      );
                                      onUpdateQuestion(qIdx, { option_images: nextImages });
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    Xóa ảnh AI (dùng SVG)
                                  </button>
                                </div>
                              </>
                            ) : hasSvgMarkup(opt) ? (
                              <MathChemRenderer content={opt} inline className="w-full" />
                            ) : (
                              <span className="text-[11px] font-medium text-slate-400">
                                Khung xem trước SVG / Hình ảnh
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setR2ImagePickerTarget({ kind: 'option', index: oIdx })}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50/80 px-2.5 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200"
                            >
                              <FolderOpen className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                              🖼️ Chọn từ kho ảnh R2
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  return (
                  <div key={oIdx} className={`space-y-1.5 ${isWideCard ? 'sm:col-span-2 rounded-xl border border-slate-200/80 bg-white/70 p-2.5 dark:border-slate-800 dark:bg-slate-900/60' : ''}`}>
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={`correct-${q.tempId}`}
                        checked={q.correct_index === oIdx}
                        onChange={() => onUpdateQuestion(qIdx, { correct_index: oIdx })}
                        title="Đánh dấu là đáp án đúng"
                        className="h-4 w-4 text-emerald-600"
                      />
                      <span className="text-xs font-bold text-slate-500">
                        {optionLetter}.
                      </span>
                      <input
                        type="text"
                        data-field={`option-${oIdx}`}
                        value={opt}
                        onFocus={(e) => {
                          activeFieldRef.current = { kind: 'option', index: oIdx, el: e.currentTarget };
                        }}
                        onChange={(e) => onUpdateOption(qIdx, oIdx, e.target.value)}
                        placeholder={`Phương án ${optionLetter}`}
                        className={`min-w-0 flex-1 rounded-xl border px-3 py-1.5 text-xs outline-none ${
                          lintOptionWarnings?.[oIdx]
                            ? 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-400/50 dark:border-amber-400 dark:bg-amber-950/30 dark:ring-amber-400/40'
                            : q.correct_index === oIdx
                              ? 'border-emerald-400 bg-emerald-50/40 dark:border-emerald-700 dark:bg-emerald-950/20'
                              : 'border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-950'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setR2ImagePickerTarget({ kind: 'option', index: oIdx })}
                        title={`Chọn ảnh từ kho R2 cho phương án ${optionLetter}`}
                        className="rounded-lg border border-slate-200 p-1 text-slate-400 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-600 dark:border-slate-700 dark:hover:border-sky-800 dark:hover:bg-sky-950/50 dark:hover:text-sky-300"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                      {q.options.length > 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextOpts = q.options.filter((_, idx) => idx !== oIdx);
                            const nextImages = Array.isArray(q.option_images)
                              ? q.option_images.filter((_, idx) => idx !== oIdx)
                              : undefined;
                            const nextPrompts = Array.isArray(q.option_image_prompts)
                              ? q.option_image_prompts.filter((_, idx) => idx !== oIdx)
                              : undefined;
                            const nextCorrect =
                              q.correct_index === oIdx
                                ? 0
                                : q.correct_index > oIdx
                                  ? q.correct_index - 1
                                  : q.correct_index;
                            onUpdateQuestion(qIdx, {
                              options: nextOpts,
                              ...(nextImages ? { option_images: nextImages } : {}),
                              ...(nextPrompts ? { option_image_prompts: nextPrompts } : {}),
                              correct_index: Math.max(0, Math.min(nextOpts.length - 1, nextCorrect)),
                            });
                          }}
                          title="Xóa phương án"
                          className="rounded-lg border border-slate-200 p-1 text-slate-400 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {hasPromptBox && (
                      <div className="flex flex-wrap items-center gap-1.5 pl-6">
                        <input
                          type="text"
                          value={optPrompt}
                          onChange={(e) => {
                            const nextPrompts = q.options.map((_, i) =>
                              i === oIdx ? e.target.value : (q.option_image_prompts?.[i] ?? ''),
                            );
                            onUpdateQuestion(qIdx, { option_image_prompts: nextPrompts });
                          }}
                          placeholder={`Prompt tiếng Anh vẽ tranh ${optionLetter} (clean black-and-white line illustration...)`}
                          className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700 outline-none focus:border-fuchsia-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                        />
                        {optPrompt.trim() && (
                          <button
                            type="button"
                            disabled={drawingAiImages}
                            onClick={() => void handleDrawAiOptionImages(oIdx)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-fuchsia-200 bg-fuchsia-50 px-2 py-1 text-[11px] font-bold text-fuchsia-700 hover:bg-fuchsia-100 disabled:opacity-60 dark:border-fuchsia-800 dark:bg-fuchsia-950/50 dark:text-fuchsia-300"
                          >
                            {drawingOptionIdx === oIdx ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Palette className="h-3 w-3" />
                            )}
                            Vẽ {optionLetter}
                          </button>
                        )}
                      </div>
                    )}
                    {lintOptionWarnings?.[oIdx] && (
                      <p className="pl-6 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                        ⚠️ {lintOptionWarnings[oIdx]}
                      </p>
                    )}
                  </div>
                  );
                })}
              </div>
            </div>
          )}

          <textarea
            data-field="explanation"
            rows={2}
            value={q.explanation}
            onFocus={(e) => handleFieldFocus({ kind: 'explanation', el: e.currentTarget })}
            onBlur={handleFieldBlur}
            onChange={(e) => onUpdateQuestion(qIdx, { explanation: e.target.value })}
            placeholder={
              isTf
                ? 'Giải thích chi tiết cho từng ý a), b), c), d) (hỗ trợ LaTeX & $\\ce{...}$)'
                : isShort
                  ? 'Giải thích từng bước và chỉ làm tròn ở bước cuối cùng (hỗ trợ LaTeX & $\\ce{...}$)'
                  : 'Giải thích chi tiết đáp án (hỗ trợ LaTeX & $\\ce{...}$)'
            }
            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs outline-none focus:border-indigo-500 dark:border-slate-800 dark:bg-slate-950"
          />
        </>
      )}

      <ListeningAudioComposerModal
        open={showListeningModal}
        questionIndex={qIdx}
        totalQuestions={totalQuestionsCount}
        groupStartIndex={contiguousPassageRange?.startIdx ?? qIdx}
        groupEndIndex={contiguousPassageRange?.endIdx ?? qIdx}
        initialPassage={q.passage || ''}
        userId={user?.id}
        onClose={() => setShowListeningModal(false)}
        onApply={(nextPassage, applyStartIdx, applyEndIdx) => {
          if (onUpdatePassageRange && applyEndIdx >= applyStartIdx) {
            onUpdatePassageRange(applyStartIdx, applyEndIdx, nextPassage);
          } else {
            onUpdateQuestion(qIdx, { passage: nextPassage });
          }
          if (nextPassage.trim()) {
            setShowPassage(true);
          }
        }}
      />
      <R2ImagePickerModal
        open={Boolean(r2ImagePickerTarget)}
        targetLabel={
          r2ImagePickerTarget?.kind === 'option'
            ? `Câu ${qIdx + 1} • Phương án ${String.fromCharCode(65 + r2ImagePickerTarget.index)}`
            : `Câu ${qIdx + 1} • Ảnh minh họa`
        }
        isAdmin={effectiveCanUsePremiumAi}
        onClose={() => setR2ImagePickerTarget(null)}
        onSelectUrl={(selectedUrl) => {
          if (!r2ImagePickerTarget) return;
          if (r2ImagePickerTarget.kind === 'question') {
            onUpdateQuestion(qIdx, { image_url: selectedUrl, needs_image: false });
          } else {
            const nextImages = q.options.map((_, i) =>
              i === r2ImagePickerTarget.index ? selectedUrl : (q.option_images?.[i] ?? null),
            );
            const allOptsHaveImg =
              nextImages.length >= q.options.length &&
              nextImages.every((img) => Boolean(img?.trim()));
            onUpdateQuestion(qIdx, {
              option_images: nextImages,
              ...(allOptsHaveImg ? { needs_image: false } : {}),
            });
          }
        }}
      />
    </div>
  );
};
