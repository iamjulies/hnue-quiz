import React from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Eye,
  Wand2,
  X,
} from 'lucide-react';
import type { QuizTroubleshootIssue } from '../../lib/editorTroubleshoot';

interface QuizTroubleshootPanelProps {
  lintIssues: QuizTroubleshootIssue[];
  lintFilter: 'all' | 'error' | 'warning' | 'latex' | 'missing_image';
  setLintFilter: (filter: 'all' | 'error' | 'warning' | 'latex' | 'missing_image') => void;
  inspectIssuesMode: boolean;
  onToggleInspectMode: () => void;
  onAutoFixSafe: (targetTempId?: string) => void;
  onRemoveDuplicate: (issue: QuizTroubleshootIssue) => void;
  onJumpAndFocus: (issue: QuizTroubleshootIssue) => void;
  onCopyIssueForAI: (issue: QuizTroubleshootIssue) => void;
  copiedIssuePromptId: string | null;
  onClose: () => void;
}

export const QuizTroubleshootPanel: React.FC<QuizTroubleshootPanelProps> = ({
  lintIssues,
  lintFilter,
  setLintFilter,
  inspectIssuesMode,
  onToggleInspectMode,
  onAutoFixSafe,
  onRemoveDuplicate,
  onJumpAndFocus,
  onCopyIssueForAI,
  copiedIssuePromptId,
  onClose,
}) => {
  const errCount = lintIssues.filter((it) => it.severity === 'error').length;
  const warnCount = lintIssues.filter((it) => it.severity === 'warning').length;
  const latexCount = lintIssues.filter((it) => it.kind === 'latex').length;
  const missingImageIssues = lintIssues.filter((it) => it.kind === 'missing_image');
  const autoFixableCount = lintIssues.filter((it) => it.autoFixable).length;
  const visibleIssues = lintIssues.filter((it) => {
    if (lintFilter === 'error') return it.severity === 'error';
    if (lintFilter === 'warning') return it.severity === 'warning';
    if (lintFilter === 'latex') return it.kind === 'latex';
    if (lintFilter === 'missing_image') return it.kind === 'missing_image';
    return true;
  });

  return (
    <div
      className={`rounded-2xl border p-4 text-xs ${
        lintIssues.length === 0
          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
          : errCount > 0
            ? 'border-rose-300 bg-rose-50/85 text-rose-950 dark:border-rose-900/70 dark:bg-rose-950/35 dark:text-rose-100'
            : 'border-amber-300 bg-amber-50/90 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 font-extrabold">
          {lintIssues.length === 0 ? (
            <>
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>Không phát hiện lỗi KaTeX/mhchem, trùng lặp câu hay sai cấu trúc nào!</span>
            </>
          ) : (
            <>
              <AlertTriangle
                className={`h-4 w-4 shrink-0 ${
                  errCount > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              />
              <span>
                {errCount} Lỗi nghiêm trọng • {warnCount} Cảnh báo (bấm để nhảy &amp; focus ô lỗi)
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {autoFixableCount > 0 && (
            <button
              type="button"
              onClick={() => onAutoFixSafe()}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-xs transition hover:bg-emerald-700"
            >
              <Wand2 className="h-3.5 w-3.5" />
              Sửa nhanh an toàn ({autoFixableCount})
            </button>
          )}
          {lintIssues.length > 0 && (
            <button
              type="button"
              onClick={onToggleInspectMode}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                inspectIssuesMode
                  ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs'
                  : 'border-slate-300 bg-white/85 text-slate-800 hover:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              {inspectIssuesMode ? 'Đang bật Mode soi lỗi' : 'Mode soi lỗi'}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Đóng kết quả kiểm tra"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {lintIssues.length > 0 && (
        <>
          {missingImageIssues.length > 0 && (
            <div className="mt-2.5 rounded-xl border border-amber-300/90 bg-amber-100/70 px-3 py-2 text-amber-950 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">
                  📷 Có {missingImageIssues.length} câu cần bổ sung hình ảnh từ đề gốc (bấm để nhảy tới &amp; dán Ctrl+V):
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {missingImageIssues.map((imgIssue) => (
                  <button
                    key={imgIssue.id}
                    type="button"
                    onClick={() => onJumpAndFocus(imgIssue)}
                    title={imgIssue.excerpt || imgIssue.message}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-400/80 bg-white px-2 py-0.5 text-[11px] font-bold text-amber-900 shadow-2xs transition hover:bg-amber-50 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-950/70"
                  >
                    Câu {imgIssue.qIndex + 1}
                    {imgIssue.excerpt ? (
                      <span className="max-w-[160px] truncate font-normal opacity-80">
                        • {imgIssue.excerpt}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all' as const, label: `Tất cả (${lintIssues.length})` },
                { id: 'error' as const, label: `Chỉ Lỗi đỏ (${errCount})` },
                { id: 'warning' as const, label: `Cảnh báo (${warnCount})` },
                { id: 'latex' as const, label: `LaTeX (${latexCount})` },
                ...(missingImageIssues.length > 0
                  ? [
                      {
                        id: 'missing_image' as const,
                        label: `Thiếu ảnh (${missingImageIssues.length})`,
                      },
                    ]
                  : []),
              ] as const
            ).map((fOpt) => (
              <button
                key={fOpt.id}
                type="button"
                onClick={() => setLintFilter(fOpt.id)}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition ${
                  lintFilter === fOpt.id
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-slate-300/80 bg-white/80 text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {fOpt.label}
              </button>
            ))}
          </div>

          <ul className="mt-2.5 max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
            {visibleIssues.map((issue) => (
              <li
                key={issue.id}
                className={`flex flex-col gap-2 rounded-xl border px-3 py-2 sm:flex-row sm:items-center sm:justify-between ${
                  issue.severity === 'error'
                    ? 'border-rose-200/90 bg-white/90 text-rose-900 dark:border-rose-900/60 dark:bg-slate-900/85 dark:text-rose-200'
                    : 'border-amber-200/90 bg-white/90 text-amber-900 dark:border-amber-800/60 dark:bg-slate-900/85 dark:text-amber-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onJumpAndFocus(issue)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-start gap-2">
                    <span
                      className={`mt-0.5 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                        issue.severity === 'error'
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                      }`}
                    >
                      {issue.severity === 'error' ? 'Lỗi' : 'Cảnh báo'}
                    </span>
                    <div className="min-w-0">
                      <div className="font-semibold hover:underline">{issue.message}</div>
                      {issue.excerpt && (
                        <code className="mt-0.5 block truncate rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {issue.excerpt}
                        </code>
                      )}
                    </div>
                  </div>
                </button>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {issue.autoFixable && issue.tempId !== 'quiz' && (
                    <button
                      type="button"
                      onClick={() => onAutoFixSafe(issue.tempId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                    >
                      <Wand2 className="h-3 w-3" /> Sửa nhanh
                    </button>
                  )}
                  {issue.autoFixType === 'remove_duplicate_question' && (
                    <button
                      type="button"
                      onClick={() => onRemoveDuplicate(issue)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                    >
                      Xóa câu trùng
                    </button>
                  )}
                  {issue.tempId !== 'quiz' && (
                    <button
                      type="button"
                      onClick={() => onCopyIssueForAI(issue)}
                      title="Chép lỗi kèm JSON câu hỏi này để gửi AI sửa nhanh"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {copiedIssuePromptId === issue.id ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-500" /> Đã chép
                        </>
                      ) : (
                        <>
                          <ClipboardCopy className="h-3 w-3" /> Chép lỗi hỏi AI
                        </>
                      )}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
};
