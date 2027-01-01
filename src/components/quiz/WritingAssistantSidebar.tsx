import React, { useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  NotebookPen,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  countEnglishWords,
  doesStoryStartWithOpeningSentence,
  parseWritingResponse,
  parseWritingTask,
  type WritingChoiceOption,
} from '../../lib/writingTasks';
import type { QuizMode } from '../../types/database';
import type { PreparedQuestion } from './quizUtils';

type ActiveWritingFormat = 'email' | 'article' | 'story';

interface ChecklistItemDef {
  id: string;
  label: string;
}

interface LinkerTipDef {
  phrase: string;
  usageVi: string;
}

const FORMAT_META: Record<
  ActiveWritingFormat,
  {
    badgeLabel: string;
    badgeClass: string;
    scratchpadPlaceholder: string;
    checklist: ChecklistItemDef[];
    linkers: LinkerTipDef[];
  }
> = {
  email: {
    badgeLabel: 'Email Part 1',
    badgeClass:
      'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-300',
    scratchpadPlaceholder:
      'Phác nhanh 4 ý trả lời Notes 1–4, lời gợi ý (How about...) và câu kết thư...',
    checklist: [
      { id: 'notes_4_4', label: 'Đủ 4/4 notes đề bài' },
      { id: 'greeting_closing', label: 'Có lời chào & lời kết' },
      { id: 'informal_tone', label: 'Giọng văn thân mật/tự nhiên' },
      {
        id: 'suggestion_structures',
        label: "Đúng cấu trúc gợi ý (How about + V-ing, Why don't we...)",
      },
    ],
    linkers: [
      { phrase: "How about + V-ing? / Why don't we...?", usageVi: 'Đưa ra gợi ý' },
      { phrase: "I'm glad / sorry to hear that...", usageVi: 'Phản hồi tin tức' },
      { phrase: 'Actually, ... / Personally, I think...', usageVi: 'Nêu lựa chọn & lý do' },
      { phrase: 'Besides, ... / What is more, ...', usageVi: 'Bổ sung thêm ý' },
      { phrase: 'However, ... / Although...', usageVi: 'Nêu ý trái chiều / nhượng bộ' },
      { phrase: 'Hope to see you soon! / Write back soon!', usageVi: 'Kết thư tự nhiên' },
    ],
  },
  article: {
    badgeLabel: 'Article Part 2',
    badgeClass:
      'border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-800/70 dark:bg-teal-950/50 dark:text-teal-300',
    scratchpadPlaceholder:
      'Title dự kiến + Ý chính cho từng câu hỏi gợi ý + câu hỏi tương tác độc giả...',
    checklist: [
      { id: 'engaging_title', label: 'Có tiêu đề (Title) hấp dẫn' },
      { id: 'guiding_questions', label: 'Trả lời đủ câu hỏi gợi ý' },
      { id: 'no_dear_opening', label: 'Không mở đầu kiểu Dear...' },
      { id: 'reader_interaction', label: 'Có tương tác với độc giả' },
    ],
    linkers: [
      { phrase: 'Have you ever wondered...?', usageVi: 'Mở bài hỏi thẳng độc giả' },
      { phrase: 'In my opinion, ... / Personally, ...', usageVi: 'Nêu quan điểm cá nhân' },
      { phrase: 'Besides, ... / Moreover, ...', usageVi: 'Mở rộng luận điểm' },
      { phrase: 'However, ... / Although...', usageVi: 'Đối lập / nhượng bộ B1' },
      { phrase: 'For example, ... / Such as...', usageVi: 'Minh họa cụ thể' },
      { phrase: 'So why not give it a try?', usageVi: 'Kết bài kêu gọi độc giả' },
    ],
  },
  story: {
    badgeLabel: 'Story Part 2',
    badgeClass:
      'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300',
    scratchpadPlaceholder:
      'Phác cốt truyện: Bối cảnh (ai/ở đâu) → Cao trào (sự cố) → Kết thúc & cảm xúc...',
    checklist: [
      { id: 'exact_opening', label: 'Giữ nguyên văn câu mở đầu' },
      { id: 'plot_arc', label: 'Đủ Bối cảnh → Cao trào → Kết' },
      { id: 'past_tense', label: 'Nhất quán thì quá khứ' },
      { id: 'feeling_words', label: 'Có từ miêu tả cảm xúc' },
    ],
    linkers: [
      { phrase: 'At first, ... / While I was + V-ing, ...', usageVi: 'Dẫn bối cảnh quá khứ' },
      { phrase: 'Suddenly, ... / All of a sudden, ...', usageVi: 'Tạo bước ngoặt cao trào' },
      { phrase: 'Meanwhile, ... / Immediately, ...', usageVi: 'Chuyển cảnh song song' },
      { phrase: 'However, ... / Although...', usageVi: 'Tình huống bất ngờ' },
      { phrase: 'Luckily, ... / Fortunately, ...', usageVi: 'Chuyển hướng giải quyết' },
      { phrase: 'In the end, ... / Finally, I felt relieved!', usageVi: 'Kết thúc & cảm xúc' },
    ],
  },
};

function loadChecklistMap(storageKey: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'boolean') out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

interface WritingAssistantSidebarProps {
  quizId: string;
  question: PreparedQuestion;
  value: string;
  mode: QuizMode;
  scratchpadText: string;
  onChangeScratchpad: (val: string) => void;
}

export const WritingAssistantSidebar: React.FC<WritingAssistantSidebarProps> = ({
  quizId,
  question,
  value,
  mode,
  scratchpadText,
  onChangeScratchpad,
}) => {
  const checklistStorageKey = `hnue:writing-checklist:${quizId}`;

  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() =>
    loadChecklistMap(checklistStorageKey),
  );
  const [isLinkersOpen, setIsLinkersOpen] = useState<boolean>(() => mode === 'study');

  useEffect(() => {
    setCheckedMap(loadChecklistMap(checklistStorageKey));
  }, [checklistStorageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(checklistStorageKey, JSON.stringify(checkedMap));
    } catch {
      // ignore storage errors
    }
  }, [checklistStorageKey, checkedMap]);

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
    task.kind === 'part2_choice' ? (parsedResp.selectedOption ?? 'article') : defaultChoice;

  const activeFormat: ActiveWritingFormat =
    task.kind === 'part1_email'
      ? 'email'
      : task.kind === 'part2_story' || activeChoice === 'story'
        ? 'story'
        : 'article';

  const meta = FORMAT_META[activeFormat];
  const wordCount = useMemo(() => countEnglishWords(parsedResp.text), [parsedResp.text]);
  const isWordCountOptimal = wordCount >= 90 && wordCount <= 120;

  const storyOpening = task.story?.openingSentence?.trim() || '';
  const storyOpeningMatched = useMemo(() => {
    if (activeFormat !== 'story' || !storyOpening) return null;
    return doesStoryStartWithOpeningSentence(parsedResp.text, storyOpening).matchesLoose;
  }, [activeFormat, storyOpening, parsedResp.text]);

  const itemKey = (id: string) => `${question.id}:${activeFormat}:${id}`;

  const toggleCheck = (id: string) => {
    const key = itemKey(id);
    setCheckedMap((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const resetCurrentChecklist = () => {
    setCheckedMap((prev) => {
      const next = { ...prev };
      for (const item of meta.checklist) {
        delete next[itemKey(item.id)];
      }
      return next;
    });
  };

  const manualCheckedCount = meta.checklist.filter((item) => Boolean(checkedMap[itemKey(item.id)])).length;
  const totalCount = meta.checklist.length + 1;
  const achievedCount = manualCheckedCount + (isWordCountOptimal ? 1 : 0);

  const wordStatusLabel =
    wordCount <= 0
      ? '0 từ (cần 90–120)'
      : isWordCountOptimal
        ? `Đạt • ${wordCount} từ`
        : wordCount < 90
          ? `${wordCount} từ • thiếu ${90 - wordCount}`
          : `${wordCount} từ • vượt ${wordCount - 120}`;

  const showStudyHelpers = mode === 'study' || mode === 'mistakes';

  return (
    <div className="space-y-4">
      {/* 1. Interactive Self-Check Checklist (study / mistakes only) */}
      {showStudyHelpers && (
      <div className="hnue-glass-surface rounded-3xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckSquare className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              Checklist tự soát bài
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${meta.badgeClass}`}
            >
              {meta.badgeLabel}
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 tabular-nums dark:bg-slate-800 dark:text-slate-300">
              {achievedCount}/{totalCount}
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          {meta.checklist.map((item) => {
            const isChecked = Boolean(checkedMap[itemKey(item.id)]);
            const showOpeningHint =
              item.id === 'exact_opening' && storyOpeningMatched === true && !isChecked;
            return (
              <button
                key={item.id}
                type="button"
                role="checkbox"
                aria-checked={isChecked}
                onClick={() => toggleCheck(item.id)}
                className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left text-xs transition ${
                  isChecked
                    ? 'border-emerald-300/90 bg-emerald-50/75 text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/35 dark:text-emerald-100'
                    : 'border-slate-200/90 bg-slate-50/75 text-slate-700 hover:border-teal-300 hover:bg-teal-50/40 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200 dark:hover:border-teal-800'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                    isChecked
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'
                  }`}
                >
                  {isChecked && <Check className="h-3 w-3 stroke-[3]" />}
                </span>
                <span className="flex-1 leading-snug font-medium">
                  {item.label}
                  {showOpeningHint && (
                    <span className="ml-1.5 inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
                      Đã khớp đầu truyện
                    </span>
                  )}
                </span>
              </button>
            );
          })}

          {/* Auto-evaluated Realtime Word Length Criterion */}
          <div
            aria-live="polite"
            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
              isWordCountOptimal
                ? 'border-emerald-300 bg-emerald-50/85 text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-100'
                : wordCount > 120
                  ? 'border-rose-200 bg-rose-50/75 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
                  : 'border-amber-200/90 bg-amber-50/65 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/25 dark:text-amber-200'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                  isWordCountOptimal
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-amber-400 bg-white/80 text-amber-600 dark:border-amber-700 dark:bg-slate-900'
                }`}
              >
                {isWordCountOptimal ? (
                  <Check className="h-3 w-3 stroke-[3]" />
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                )}
              </span>
              <span className="truncate font-semibold">Độ dài chuẩn (90–120 từ)</span>
            </div>
            <span className="shrink-0 rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums dark:bg-slate-900/80">
              {wordStatusLabel}
            </span>
          </div>
        </div>

        {manualCheckedCount > 0 && (
          <div className="mt-2.5 flex justify-end">
            <button
              type="button"
              onClick={resetCurrentChecklist}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <RotateCcw className="h-3 w-3" />
              Bỏ tick
            </button>
          </div>
        )}
      </div>
      )}

      {/* 2. Quick Outline / Scratchpad (always visible, including exam mode) */}
      <div className="hnue-glass-surface rounded-3xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <NotebookPen className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              Dàn ý / Nháp nhanh
            </h3>
          </div>
          {scratchpadText.trim().length > 0 && (
            <button
              type="button"
              onClick={() => onChangeScratchpad('')}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
            >
              <Trash2 className="h-3 w-3" />
              Xóa
            </button>
          )}
        </div>
        <textarea
          value={scratchpadText}
          onChange={(e) => onChangeScratchpad(e.target.value)}
          rows={4}
          spellCheck={false}
          placeholder={meta.scratchpadPlaceholder}
          className="min-h-[96px] w-full resize-y rounded-2xl border border-amber-200/90 bg-amber-50/45 p-3 text-xs leading-relaxed text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-amber-400 focus:bg-white focus:ring-2 focus:ring-amber-400/20 dark:border-amber-900/60 dark:bg-slate-950/80 dark:text-slate-100 dark:focus:border-amber-600 dark:focus:bg-slate-950"
        />
      </div>

      {/* 3. Collapsible B1 Linkers & Structures Reminder (study / mistakes only) */}
      {showStudyHelpers && (
      <div className="hnue-glass-surface rounded-3xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setIsLinkersOpen((v) => !v)}
          aria-expanded={isLinkersOpen}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <div className="flex items-center gap-2">
            <BookMarked className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              Từ nối &amp; Cấu trúc B1 gợi nhớ
            </h3>
          </div>
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {isLinkersOpen ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </span>
        </button>

        {isLinkersOpen && (
          <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
            {meta.linkers.map((tip) => (
              <div
                key={tip.phrase}
                className="rounded-xl border border-slate-100 bg-slate-50/80 px-2.5 py-1.5 text-xs dark:border-slate-800/80 dark:bg-slate-950/60"
              >
                <div className="font-bold text-indigo-700 dark:text-indigo-300">{tip.phrase}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{tip.usageVi}</div>
              </div>
            ))}
          </div>
        )}
      </div>
      )}
    </div>
  );
};
