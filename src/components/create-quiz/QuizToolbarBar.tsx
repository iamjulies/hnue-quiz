import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Download,
  Eye,
  FolderInput,
  Headphones,
  Loader2,
  Lock,
  Mic,
  Palette,
  Plus,
  Redo2,
  Save,
  ShieldAlert,
  Shuffle,
  Undo2,
  X,
} from 'lucide-react';
import { AI_IMAGE_ENGINE_OPTIONS, type AiImageEngine } from '../../lib/cfDataApi';
import type { ModerationIssue } from '../../lib/quizModeration';
import type { DraftQuestion, QuestionType } from '../../types/database';
import type { QuizQuestionSummary } from './quizTroubleshootHelpers';

interface QuizToolbarBarProps {
  questions: DraftQuestion[];
  questionSummary: QuizQuestionSummary;
  isEditing: boolean;
  isEnglishCourse: boolean;
  totalRequestedQuestions: number;
  jumpToInput: string;
  setJumpToInput: (val: string) => void;
  showJumpGrid: boolean;
  setShowJumpGrid: React.Dispatch<React.SetStateAction<boolean>>;
  setCollapsedIds: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  allCollapsed: boolean;
  onToggleCollapseAll: () => void;
  onBalanceMcqAnswers: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOpenSmartPaste: () => void;
  onOpenImportFromQuiz: () => void;
  onRunQuizLint: () => void;
  onOpenQuizPreview: () => void;
  saving: boolean;
  onSaveQuiz: () => void;
  onAddBlankQuestion: (type: QuestionType) => void;
  showBulkJsonEditor: boolean;
  onToggleBulkJsonEditor: () => void;
  onExportJson: () => void;
  moderationBanner: {
    reason: string;
    issues: ModerationIssue[];
    savedQuizId?: string;
  } | null;
  onDismissModerationBanner: () => void;
  pendingListeningCount?: number;
  generatingListeningBatch?: boolean;
  listeningBatchProgress?: string | null;
  onGenerateAllPendingListening?: (accent: 'en-US' | 'en-GB') => void;
  pendingPart1ImageCount?: number;
  generatingPart1ImagesBatch?: boolean;
  part1ImageBatchProgress?: string | null;
  onGenerateAllPart1Images?: () => void;
  imageEngine?: AiImageEngine;
  onChangeImageEngine?: (engine: AiImageEngine) => void;
  canUsePremiumAi?: boolean;
}

export const QuizToolbarBar: React.FC<QuizToolbarBarProps> = ({
  questions,
  questionSummary,
  isEditing,
  isEnglishCourse,
  totalRequestedQuestions,
  jumpToInput,
  setJumpToInput,
  showJumpGrid,
  setShowJumpGrid,
  setCollapsedIds,
  allCollapsed,
  onToggleCollapseAll,
  onBalanceMcqAnswers,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onOpenSmartPaste,
  onOpenImportFromQuiz,
  onRunQuizLint,
  onOpenQuizPreview,
  saving,
  onSaveQuiz,
  onAddBlankQuestion,
  showBulkJsonEditor,
  onToggleBulkJsonEditor,
  onExportJson,
  moderationBanner,
  onDismissModerationBanner,
  pendingListeningCount = 0,
  generatingListeningBatch = false,
  listeningBatchProgress = null,
  onGenerateAllPendingListening,
  pendingPart1ImageCount = 0,
  generatingPart1ImagesBatch = false,
  part1ImageBatchProgress = null,
  onGenerateAllPart1Images,
  imageEngine = 'cf-workers-ai',
  onChangeImageEngine,
  canUsePremiumAi = false,
}) => {
  const [batchAccent, setBatchAccent] = useState<'en-US' | 'en-GB'>(
    isEnglishCourse ? 'en-GB' : 'en-US',
  );
  const scrollToQuestionNum = (num: number) => {
    const target = questions[num - 1];
    if (!target) return;
    setCollapsedIds((prev) => ({ ...prev, [target.tempId]: false }));
    setShowJumpGrid(false);
    setTimeout(() => {
      document.getElementById(`draft-q-${target.tempId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 60);
  };

  return (
    <>
      <div
        id="quiz-question-toolbar"
        className="sticky top-16 z-20 space-y-2.5 rounded-2xl border border-slate-200/90 bg-white/95 p-3.5 shadow-sm backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              Danh sách câu hỏi ({questionSummary.total} câu)
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>
                {questionSummary.mcq} MCQ • {questionSummary.multiSelect} Chọn nhiều •{' '}
                {questionSummary.tf} Đ/S • {questionSummary.short} TLN • {questionSummary.dropdown}{' '}
                Dropdown • Tổng trọng số:{' '}
                <strong className="text-indigo-600 dark:text-indigo-400">
                  {questionSummary.totalWeight}
                </strong>
              </span>
              {!isEditing &&
                !isEnglishCourse &&
                totalRequestedQuestions > 0 &&
                questions.length > 0 &&
                questions.length !== totalRequestedQuestions && (
                  <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    Lệch cấu hình: {questions.length}/{totalRequestedQuestions} câu
                  </span>
                )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {questions.length > 0 && (
              <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-950">
                <input
                  type="number"
                  min={1}
                  max={questions.length}
                  value={jumpToInput}
                  onChange={(e) => setJumpToInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const num = Math.trunc(Number(jumpToInput));
                      if (!Number.isFinite(num) || num < 1 || num > questions.length) return;
                      scrollToQuestionNum(num);
                    }
                  }}
                  placeholder={`Câu 1–${questions.length}`}
                  title="Nhập số thứ tự câu và nhấn Enter để nhảy tới"
                  className="w-24 rounded-lg bg-white px-2 py-1 text-xs font-bold text-slate-800 outline-none focus:ring-1 focus:ring-indigo-500 sm:w-28 dark:bg-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    const num = Math.trunc(Number(jumpToInput));
                    if (!Number.isFinite(num) || num < 1 || num > questions.length) {
                      setShowJumpGrid((v) => !v);
                      return;
                    }
                    scrollToQuestionNum(num);
                  }}
                  className="rounded-lg bg-indigo-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-indigo-700"
                  title="Nhảy tới câu chỉ định"
                >
                  Tới
                </button>
                <button
                  type="button"
                  onClick={() => setShowJumpGrid((v) => !v)}
                  className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                    showJumpGrid
                      ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                      : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                  title="Mở bảng số câu 1..N"
                >
                  #{questions.length}
                </button>
              </div>
            )}
            <button
              type="button"
              disabled={questions.length === 0}
              onClick={onToggleCollapseAll}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              {allCollapsed ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5" />
              )}
              {allCollapsed ? 'Mở rộng tất cả' : 'Thu gọn tất cả'}
            </button>
            <button
              type="button"
              disabled={questionSummary.mcq === 0}
              onClick={onBalanceMcqAnswers}
              title="Xáo trộn 4 lựa chọn để tỷ lệ đáp án A, B, C, D đồng đều"
              className="inline-flex items-center gap-1 rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-700 hover:bg-violet-100 disabled:opacity-50 dark:border-violet-800/70 dark:bg-violet-950/40 dark:text-violet-300"
            >
              <Shuffle className="h-3.5 w-3.5" /> Đảo đều A/B/C/D
            </button>
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title="Hoàn tác thao tác vừa rồi (Ctrl+Z)"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40"
            >
              <Undo2 className="h-3.5 w-3.5" />
              <span>Hoàn tác</span>
              <span className="hidden text-[10px] font-semibold text-slate-400 sm:inline">
                (Ctrl+Z)
              </span>
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              title="Làm lại thao tác vừa hoàn tác (Ctrl+Y / Ctrl+Shift+Z)"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            {isEditing && (
              <>
                <button
                  type="button"
                  onClick={onOpenSmartPaste}
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" /> Dán đề thô
                </button>
                <button
                  type="button"
                  onClick={onOpenImportFromQuiz}
                  className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-700 transition hover:bg-sky-100 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-300"
                >
                  <FolderInput className="h-3.5 w-3.5" /> Lấy từ đề cũ
                </button>
              </>
            )}
            <button
              type="button"
              disabled={questions.length === 0}
              onClick={onRunQuizLint}
              className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300"
            >
              <ShieldAlert className="h-3.5 w-3.5" /> Kiểm tra lỗi
            </button>
            <button
              type="button"
              disabled={questions.length === 0}
              onClick={onOpenQuizPreview}
              className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100 disabled:opacity-50 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-300"
            >
              <Eye className="h-3.5 w-3.5" /> Xem trước đề
            </button>
            <button
              type="button"
              disabled={saving || questions.length === 0}
              onClick={onSaveQuiz}
              className="hnue-cta-gloss hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white shadow-md hover:bg-indigo-700 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Đang lưu...' : isEditing ? 'Cập nhật bộ đề' : 'Lưu / Xuất bản'}
            </button>
          </div>
        </div>

        {showJumpGrid && questions.length > 0 && (
          <div className="max-h-40 overflow-y-auto rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-2.5 dark:border-indigo-900/60 dark:bg-indigo-950/30">
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-indigo-800 dark:text-indigo-200">
              <span>Chọn nhanh câu hỏi (1–{questions.length})</span>
              <button
                type="button"
                onClick={() => setShowJumpGrid(false)}
                className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-white/70 dark:hover:bg-slate-900"
              >
                Đóng
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {questions.map((qItem, idx) => (
                <button
                  key={qItem.tempId}
                  type="button"
                  onClick={() => {
                    setJumpToInput(String(idx + 1));
                    scrollToQuestionNum(idx + 1);
                  }}
                  className="min-w-[2rem] rounded-lg border border-indigo-200 bg-white px-2 py-1 text-center text-[11px] font-bold text-slate-700 transition hover:border-indigo-500 hover:bg-indigo-600 hover:text-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {idx + 1}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
          <button
            type="button"
            onClick={() => onAddBlankQuestion('mcq')}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Plus className="h-3.5 w-3.5" /> Câu 4 lựa chọn
          </button>
          <button
            type="button"
            onClick={() => onAddBlankQuestion('multi_select')}
            className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
          >
            <Plus className="h-3.5 w-3.5" /> Câu Chọn nhiều
          </button>
          <button
            type="button"
            onClick={() => onAddBlankQuestion('true_false')}
            className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
          >
            <Plus className="h-3.5 w-3.5" /> Câu Đúng/Sai
          </button>
          <button
            type="button"
            onClick={() => onAddBlankQuestion('short_answer')}
            className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
          >
            <Plus className="h-3.5 w-3.5" /> Câu Trả lời ngắn
          </button>
          <button
            type="button"
            onClick={() => onAddBlankQuestion('dropdown_match')}
            className="inline-flex items-center gap-1 rounded-xl border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-bold text-violet-700 hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-300"
          >
            <Plus className="h-3.5 w-3.5" /> Câu Dropdown
          </button>
          {isEnglishCourse && (
            <button
              type="button"
              onClick={() => onAddBlankQuestion('writing')}
              className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-700 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300"
            >
              <Plus className="h-3.5 w-3.5" /> Bài Writing
            </button>
          )}
          <button
            type="button"
            onClick={onToggleBulkJsonEditor}
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition ${
              showBulkJsonEditor
                ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            <span className="font-mono font-extrabold">{'{ }'}</span> Sửa JSON toàn bộ
          </button>
          <button
            type="button"
            disabled={questions.length === 0}
            onClick={onExportJson}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" /> Tải .json
          </button>
        </div>

        {pendingListeningCount > 0 && onGenerateAllPendingListening && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/85 px-3 py-2 text-xs dark:border-teal-800/60 dark:bg-teal-950/35">
            <div className="flex items-center gap-2 font-bold text-teal-900 dark:text-teal-200">
              <Headphones className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
              <span>
                {listeningBatchProgress ||
                  `Có ${pendingListeningCount} đoạn hội thoại Listening chưa tạo file .mp3`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex rounded-lg border border-teal-200 bg-white p-0.5 dark:border-teal-700 dark:bg-slate-900">
                {(
                  [
                    { id: 'en-US', label: '🇺🇸 Anh-Mỹ' },
                    { id: 'en-GB', label: '🇬🇧 Anh-Anh' },
                  ] as const
                ).map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    disabled={generatingListeningBatch}
                    onClick={() => setBatchAccent(acc.id)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition ${
                      batchAccent === acc.id
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {acc.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={generatingListeningBatch}
                onClick={() => onGenerateAllPendingListening(batchAccent)}
                className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-xs hover:from-teal-700 hover:to-emerald-700 disabled:opacity-60"
              >
                {generatingListeningBatch ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Mic className="h-3.5 w-3.5" />
                )}
                {generatingListeningBatch
                  ? 'Đang tạo Audio...'
                  : '🎙️ Tạo toàn bộ Audio Azure AI (1 chạm)'}
              </button>
            </div>
          </div>
        )}

        {(pendingPart1ImageCount > 0 || generatingPart1ImagesBatch) && onGenerateAllPart1Images && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-fuchsia-200 bg-fuchsia-50/85 px-3 py-2 text-xs dark:border-fuchsia-800/60 dark:bg-fuchsia-950/35">
            <div className="flex items-center gap-2 font-bold text-fuchsia-900 dark:text-fuchsia-200">
              <Palette className="h-4 w-4 shrink-0 text-fuchsia-600 dark:text-fuchsia-400" />
              <span>
                {part1ImageBatchProgress ||
                  `Có ${pendingPart1ImageCount} câu PET Part 1 có mô tả tranh chưa vẽ AI`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {onChangeImageEngine && (
                <div className="flex flex-wrap items-center gap-1 rounded-xl border border-fuchsia-200/80 bg-white/80 p-0.5 dark:border-fuchsia-800/60 dark:bg-slate-900/75">
                  {AI_IMAGE_ENGINE_OPTIONS.map((opt) => {
                    const isLocked = opt.tier === 'vip' && !canUsePremiumAi;
                    const isSelected = imageEngine === opt.id && !isLocked;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isLocked || generatingPart1ImagesBatch}
                        onClick={() => {
                          if (!isLocked) onChangeImageEngine(opt.id);
                        }}
                        title={
                          isLocked
                            ? `${opt.label} chỉ dành cho tài khoản VIP / Admin`
                            : opt.label
                        }
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold transition ${
                          isLocked
                            ? 'cursor-not-allowed text-slate-400 opacity-75 dark:text-slate-500'
                            : isSelected
                              ? 'bg-fuchsia-600 text-white shadow-2xs'
                              : 'text-slate-700 hover:bg-fuchsia-50 dark:text-slate-200 dark:hover:bg-fuchsia-950/50'
                        }`}
                      >
                        {isLocked && <Lock className="h-2.5 w-2.5 shrink-0" />}
                        <span>{opt.label}</span>
                        {opt.tier === 'vip' && (
                          <span
                            className={`rounded px-1 py-0.2 text-[9px] font-extrabold ${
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
              <button
                type="button"
                disabled={generatingPart1ImagesBatch}
                onClick={onGenerateAllPart1Images}
                className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-fuchsia-600 to-indigo-600 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-xs hover:from-fuchsia-700 hover:to-indigo-700 disabled:opacity-60"
              >
                {generatingPart1ImagesBatch ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Palette className="h-3.5 w-3.5" />
                )}
                {generatingPart1ImagesBatch
                  ? 'Đang vẽ tranh AI...'
                  : '🎨 Vẽ tất cả tranh Part 1'}
              </button>
            </div>
          </div>
        )}
      </div>

      {moderationBanner && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-950 shadow-xs dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div>
                <div className="font-extrabold">
                  Đã lưu an toàn ở chế độ Riêng tư (chưa công khai)
                </div>
                <p className="mt-0.5 text-amber-800 dark:text-amber-300">
                  {moderationBanner.reason}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {moderationBanner.savedQuizId && (
                <Link
                  to={`/quiz/${moderationBanner.savedQuizId}`}
                  className="rounded-lg bg-amber-600 px-3 py-1 font-bold text-white hover:bg-amber-700"
                >
                  Xem đề Riêng tư →
                </Link>
              )}
              <button
                type="button"
                onClick={onDismissModerationBanner}
                className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10"
                aria-label="Đóng thông báo kiểm duyệt"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          {moderationBanner.issues.length > 0 && (
            <ul className="mt-2.5 max-h-48 space-y-1.5 overflow-y-auto">
              {moderationBanner.issues.map((issue, i) => (
                <li key={`${issue.category}-${issue.questionNumber ?? 'q'}-${i}`}>
                  <button
                    type="button"
                    onClick={() => {
                      if (issue.tempId) {
                        document.getElementById(`draft-q-${issue.tempId}`)?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'center',
                        });
                      }
                    }}
                    className="w-full rounded-xl border border-amber-200/80 bg-white/80 px-3 py-1.5 text-left font-medium text-amber-900 transition hover:bg-white dark:border-amber-800/60 dark:bg-slate-900/80 dark:text-amber-200"
                  >
                    {issue.message}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
};
