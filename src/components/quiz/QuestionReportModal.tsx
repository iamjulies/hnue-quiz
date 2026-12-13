import React from 'react';

interface QuestionReportModalProps {
  isOpen: boolean;
  isSent: boolean;
  reason: string;
  onChangeReason: (value: string) => void;
  onSubmit: () => void;
}

/**
 * Inline report form & confirmation banner for flagging a question to the quiz author.
 */
export const QuestionReportModal: React.FC<QuestionReportModalProps> = ({
  isOpen,
  isSent,
  reason,
  onChangeReason,
  onSubmit,
}) => {
  return (
    <>
      {isOpen && (
        <div className="mb-4 flex gap-2 rounded-xl bg-amber-50 p-3 dark:bg-amber-950/30">
          <input
            type="text"
            value={reason}
            onChange={(e) => onChangeReason(e.target.value)}
            placeholder="Mô tả lỗi (VD: sai hệ số cân bằng hoặc đáp án đúng phải là B)..."
            className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={onSubmit}
            className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white"
          >
            Gửi
          </button>
        </div>
      )}
      {isSent && (
        <div className="mb-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
          Đã gửi góp ý tới tác giả bộ đề!
        </div>
      )}
    </>
  );
};
