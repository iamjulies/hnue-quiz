import React from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  RotateCcw,
} from 'lucide-react';

interface JsonBatchModalProps {
  questionCount: number;
  bulkJsonText: string;
  setBulkJsonText: (val: string) => void;
  bulkJsonError: string;
  clearBulkJsonError: () => void;
  copiedBulkJson: boolean;
  onCopyBulkJson: () => void;
  onReloadFromForm: () => void;
  onCancel: () => void;
  onApply: () => void;
}

export const JsonBatchModal: React.FC<JsonBatchModalProps> = ({
  questionCount,
  bulkJsonText,
  setBulkJsonText,
  bulkJsonError,
  clearBulkJsonError,
  copiedBulkJson,
  onCopyBulkJson,
  onReloadFromForm,
  onCancel,
  onApply,
}) => {
  return (
    <div className="min-w-0 space-y-3 rounded-2xl border border-indigo-200 bg-white p-4 shadow-xs sm:p-5 dark:border-indigo-900/60 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
            Chỉnh sửa JSON toàn bộ bộ đề ({questionCount} câu hiện tại)
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Hỗ trợ <code className="font-mono">mcq</code> (4 lựa chọn),{' '}
            <code className="font-mono">true_false</code> (2–10 ý kèm{' '}
            <code className="font-mono">tf_answers</code>) và{' '}
            <code className="font-mono">short_answer</code> (kèm{' '}
            <code className="font-mono">short_answers</code>). Dữ liệu cũ sẽ được giữ nguyên nếu JSON bị lỗi.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onCopyBulkJson}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {copiedBulkJson ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <ClipboardCopy className="h-3.5 w-3.5" />
            )}
            {copiedBulkJson ? 'Đã copy JSON' : 'Copy JSON'}
          </button>
          <button
            type="button"
            onClick={onReloadFromForm}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Nạp lại từ form
          </button>
        </div>
      </div>

      <textarea
        rows={14}
        value={bulkJsonText}
        onChange={(e) => {
          setBulkJsonText(e.target.value);
          if (bulkJsonError) clearBulkJsonError();
        }}
        spellCheck={false}
        placeholder='{"questions": [{"question_type": "mcq", "passage": "", "content": "...", "options": ["A", "B", "C", "D"], "correct_index": 0, "explanation": "...", "difficulty": "medium"}]} // Hỗ trợ: mcq, true_false, short_answer, multi_select (correct_indices), dropdown_match (match_items)'
        className="w-full min-w-0 rounded-xl border border-slate-300 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
      />

      {bulkJsonError && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{bulkJsonError}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          Hủy
        </button>
        <button
          type="button"
          onClick={onApply}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          Áp dụng vào danh sách câu
        </button>
      </div>
    </div>
  );
};
