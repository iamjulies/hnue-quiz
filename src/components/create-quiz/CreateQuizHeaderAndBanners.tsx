import React from 'react';
import { KeyRound, PlayCircle, ShieldCheck } from 'lucide-react';
import { DEFAULT_ADMIN_EDIT_NOTE } from '../../lib/admin';
import type { DraftQuestion, Visibility } from '../../types/database';
import { LiquidSegmentedTabs } from '../LiquidSegmentedTabs';
import type { CreatorMode } from './VideoCreatorPanel';

export interface PendingQuizPrefill {
  prefillTitle?: string;
  prefillCourseId?: string;
  prefillVisibility?: Visibility;
  prefillQuestions?: DraftQuestion[];
}

interface CreateQuizHeaderAndBannersProps {
  isEditing: boolean;
  creatorMode: CreatorMode;
  onSwitchCreatorMode: (mode: CreatorMode) => void;
  personalKeyPresent: boolean;
  onOpenVideoGuide: () => void;
  pendingPrefill: PendingQuizPrefill | null;
  currentQuestionsCount: number;
  onReplaceWithPrefill: () => void;
  onAppendPrefill: () => void;
  onDismissPrefill: () => void;
  isAdminEditingOther: boolean;
  adminEditNote: string;
  setAdminEditNote: (note: string) => void;
}

export const CreateQuizHeaderAndBanners: React.FC<CreateQuizHeaderAndBannersProps> = ({
  isEditing,
  creatorMode,
  onSwitchCreatorMode,
  personalKeyPresent,
  onOpenVideoGuide,
  pendingPrefill,
  currentQuestionsCount,
  onReplaceWithPrefill,
  onAppendPrefill,
  onDismissPrefill,
  isAdminEditingOther,
  adminEditNote,
  setAdminEditNote,
}) => {
  return (
    <>
      {!isEditing && (
        <div className="flex justify-center">
          <LiquidSegmentedTabs
            justify="center"
            value={creatorMode}
            onChange={onSwitchCreatorMode}
            items={[
              { id: 'quiz', label: '📝 Soạn Bộ đề thi' },
              { id: 'note', label: '📖 Chia sẻ Lý thuyết' },
              { id: 'video', label: '🎬 Thêm Video' },
            ]}
          />
        </div>
      )}

      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
            {isEditing ? 'Chỉnh Sửa Bộ Đề' : 'Soạn Bộ Đề Trắc Nghiệm Mới'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Tạo 1 lần từ tài liệu hoặc prompt → Lưu vĩnh viễn → Cả lớp thi thử & ôn câu sai miễn phí
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenVideoGuide}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-900/50"
          >
            <PlayCircle className="h-4 w-4 shrink-0" />
            Xem video hướng dẫn
          </button>
          <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
            <KeyRound
              className={`h-4 w-4 ${personalKeyPresent ? 'text-emerald-500' : 'text-indigo-500'}`}
            />
            <span>
              {personalKeyPresent
                ? 'Đang dùng Gemini Key cá nhân'
                : 'Đang dùng AI chung (hoặc nhập key riêng ở Cài đặt)'}
            </span>
          </div>
        </div>
      </div>

      {/* Conflict-safe banner when coming from Wrong Bank while local draft exists */}
      {pendingPrefill && pendingPrefill.prefillQuestions && (
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-indigo-300 bg-indigo-50/90 p-4 text-xs text-indigo-950 sm:flex-row sm:items-center dark:border-indigo-800/70 dark:bg-indigo-950/35 dark:text-indigo-100">
          <div className="space-y-0.5">
            <div className="font-extrabold">
              Phát hiện bản nháp cũ đang soạn dở ({currentQuestionsCount} câu)
            </div>
            <p className="text-indigo-800/90 dark:text-indigo-200/90">
              Bạn vừa chọn tạo bộ đề từ Ngân hàng câu sai ({pendingPrefill.prefillQuestions.length}{' '}
              câu). Chọn cách xử lý để không làm mất nháp cũ:
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onReplaceWithPrefill}
              className="rounded-xl bg-indigo-600 px-3 py-1.5 font-bold text-white transition hover:bg-indigo-700"
            >
              Thay thế nháp ({pendingPrefill.prefillQuestions.length} câu)
            </button>
            <button
              type="button"
              onClick={onAppendPrefill}
              className="rounded-xl border border-indigo-300 bg-white px-3 py-1.5 font-bold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-700 dark:bg-slate-900 dark:text-indigo-200"
            >
              Nối thêm vào nháp
            </button>
            <button
              type="button"
              onClick={onDismissPrefill}
              className="rounded-xl px-2.5 py-1.5 font-semibold text-slate-500 hover:bg-slate-200/60 dark:text-slate-400"
            >
              Bỏ qua
            </button>
          </div>
        </div>
      )}

      {/* Admin Editing Banner */}
      {isAdminEditingOther && (
        <div className="space-y-2.5 rounded-2xl border border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-100">
          <div className="flex items-center gap-2 font-extrabold">
            <ShieldCheck className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              Đang chỉnh sửa với quyền Admin — Chủ sở hữu gốc vẫn được giữ nguyên và sẽ nhận thông báo khi bạn lưu.
            </span>
          </div>
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
            <label className="shrink-0 font-bold text-amber-900 dark:text-amber-200">
              Lý do / Ghi chú gửi tác giả:
            </label>
            <input
              type="text"
              value={adminEditNote}
              onChange={(e) => setAdminEditNote(e.target.value)}
              placeholder={DEFAULT_ADMIN_EDIT_NOTE}
              maxLength={240}
              className="w-full rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-amber-500 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
      )}
    </>
  );
};
