import React, { useMemo, useState } from 'react';
import { ClipboardPaste, FileText, Sparkles, X } from 'lucide-react';
import type { DraftQuestion } from '../../types/database';
import { parseRawQuizText } from './quizBalanceHelpers';

interface SmartPasteModalProps {
  open: boolean;
  existingCount: number;
  onClose: () => void;
  onImport: (parsedQuestions: DraftQuestion[], mode: 'append' | 'replace') => void;
  onOpenConvertPrompt?: () => void;
}

const SAMPLE_RAW_TEXT = `Câu 1: Chất nào sau đây là chất điện li mạnh?
A. CH3COOH
*B. NaCl
C. H2O
D. C2H5OH
Giải thích: NaCl là muối tan nên điện li hoàn toàn trong nước.

Câu 2: Xét tính đúng/sai của các nhận định sau về dao động điều hòa:
a) Chu kì dao động tỉ lệ nghịch với tần số.
b) Tại vị trí cân bằng, gia tốc có độ lớn cực đại.
c) Vận tốc sớm pha $\\pi/2$ so với li độ.
d) Thế năng đạt cực đại ở vị trí biên.
Đáp án: Đ - S - Đ - Đ

Câu 3: Tính giá trị pH của dung dịch HCl nồng độ 0,01M ở 25°C.
Đáp án: 2`;

export const SmartPasteModal: React.FC<SmartPasteModalProps> = ({
  open,
  existingCount,
  onClose,
  onImport,
  onOpenConvertPrompt,
}) => {
  const [rawText, setRawText] = useState('');
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');

  const parsedQuestions = useMemo(() => {
    if (!rawText.trim()) return [];
    return parseRawQuizText(rawText);
  }, [rawText]);

  const stats = useMemo(() => {
    let mcq = 0;
    let tf = 0;
    let shortAns = 0;
    parsedQuestions.forEach((q) => {
      if (q.question_type === 'true_false') tf += 1;
      else if (q.question_type === 'short_answer') shortAns += 1;
      else mcq += 1;
    });
    return { mcq, tf, shortAns };
  }, [parsedQuestions]);

  if (!open) return null;

  const handleConfirm = () => {
    if (parsedQuestions.length === 0) return;
    onImport(parsedQuestions, importMode);
    setRawText('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
              <ClipboardPaste className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              Dán đề thô không cần AI (Miễn phí)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Hỗ trợ <code className="font-mono">Câu 1: ... A. B. C. D.</code>, câu Đúng/Sai <code className="font-mono">a) b) c) d)</code>, câu Trả lời ngắn và bảng đáp án cuối đề.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200/80 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200">
            <span className="min-w-0">
              Mẹo: Đặt dấu <code className="font-mono font-bold">*</code> trước đáp án đúng (VD: <code className="font-mono font-bold">*B.</code>) hoặc ghi <code className="font-mono font-bold">Đáp án: B</code> / dán mục <code className="font-mono font-bold">ĐÁP ÁN: 1A 2C...</code> ở cuối.
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {onOpenConvertPrompt && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenConvertPrompt();
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-xs transition hover:bg-indigo-700"
                >
                  <Sparkles className="h-3 w-3" /> Copy Prompt chuyển đổi bằng AI
                </button>
              )}
              <button
                type="button"
                onClick={() => setRawText(SAMPLE_RAW_TEXT)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-indigo-700 shadow-xs hover:bg-indigo-100 dark:bg-slate-900 dark:text-indigo-300"
              >
                <Sparkles className="h-3 w-3" /> Chèn ví dụ mẫu
              </button>
            </div>
          </div>

          <textarea
            rows={10}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Dán nguyên văn đề thi từ Word, PDF hoặc ghi chú vào đây..."
            className="w-full min-w-0 rounded-2xl border border-slate-300 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
          />

          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                <FileText className="h-4 w-4 text-emerald-600" />
                {parsedQuestions.length > 0 ? (
                  <span>
                    Nhận diện được <span className="text-emerald-600 dark:text-emerald-400">{parsedQuestions.length} câu</span>
                    {' '}({stats.mcq} MCQ • {stats.tf} Đ/S • {stats.shortAns} TLN)
                  </span>
                ) : (
                  <span className="text-slate-500">Chưa nhận diện được câu hỏi nào</span>
                )}
              </div>

              {existingCount > 0 && (
                <div className="flex items-center gap-3 text-xs font-semibold">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="smart-paste-mode"
                      checked={importMode === 'append'}
                      onChange={() => setImportMode('append')}
                      className="text-indigo-600"
                    />
                    Thêm vào cuối ({existingCount} + {parsedQuestions.length})
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-rose-600 dark:text-rose-400">
                    <input
                      type="radio"
                      name="smart-paste-mode"
                      checked={importMode === 'replace'}
                      onChange={() => setImportMode('replace')}
                      className="text-rose-600"
                    />
                    Thay thế toàn bộ
                  </label>
                </div>
              )}
            </div>

            {parsedQuestions.length > 0 && (
              <div className="mt-3 max-h-44 space-y-1.5 overflow-y-auto pr-1">
                {parsedQuestions.map((q, idx) => {
                  const typeLabel =
                    q.question_type === 'true_false'
                      ? `Đ/S (${q.options.length} ý)`
                      : q.question_type === 'short_answer'
                        ? 'TLN'
                        : 'MCQ';
                  const ansPreview =
                    q.question_type === 'true_false'
                      ? (q.tf_answers || []).map((v) => (v ? 'Đ' : 'S')).join('-')
                      : q.question_type === 'short_answer'
                        ? q.short_answers?.[0] || '(chưa có đáp số)'
                        : String.fromCharCode(65 + (q.correct_index || 0));
                  return (
                    <div
                      key={q.tempId}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="min-w-0 flex-1 truncate">
                        <span className="mr-1.5 font-extrabold text-indigo-600 dark:text-indigo-400">
                          Câu {idx + 1}
                        </span>
                        <span className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {typeLabel}
                        </span>
                        <span className="text-slate-700 dark:text-slate-200">
                          {q.content || '(Trống)'}
                        </span>
                      </div>
                      <span className="shrink-0 rounded-lg bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                        ĐA: {ansPreview}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Đóng
          </button>
          <button
            type="button"
            disabled={parsedQuestions.length === 0}
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            Nạp {parsedQuestions.length} câu vào đề
          </button>
        </div>
      </div>
    </div>
  );
};
