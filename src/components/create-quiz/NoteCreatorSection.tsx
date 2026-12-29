import React from 'react';
import { KeyRound } from 'lucide-react';
import type { Course } from '../../types/database';
import { LiquidSegmentedTabs } from '../LiquidSegmentedTabs';
import { StudyNoteEditorPanel } from '../notes/StudyNoteEditorPanel';
import type { CreatorMode } from './VideoCreatorPanel';

interface NoteCreatorSectionProps {
  creatorMode: CreatorMode;
  onSwitchCreatorMode: (nextMode: CreatorMode) => void;
  urlNoteId: string | null;
  urlCourseId: string;
  fallbackCourseId: string;
  personalKeyPresent: boolean;
  courses: Course[];
  recentCourses: Course[];
  customCoursesCount: number;
  onRecordRecentCourse: (cid: string) => void;
  onCourseCreated: (created: Course) => void;
  onBusyChange: (busy: boolean) => void;
  onDetectedVideoNote?: () => void;
}

export const NoteCreatorSection: React.FC<NoteCreatorSectionProps> = ({
  creatorMode,
  onSwitchCreatorMode,
  urlNoteId,
  urlCourseId,
  fallbackCourseId,
  personalKeyPresent,
  courses,
  recentCourses,
  customCoursesCount,
  onRecordRecentCourse,
  onCourseCreated,
  onBusyChange,
  onDetectedVideoNote,
}) => {
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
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

      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
            {urlNoteId ? 'Chỉnh Sửa Tài Liệu Lý Thuyết' : 'Chia Sẻ & AI Tóm Tắt Lý Thuyết'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Tạo 1 lần từ giáo trình/slide hoặc prompt → Lưu lên Kho Lý thuyết để cả lớp ôn nhanh
          </p>
        </div>
        <div className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs sm:self-auto dark:border-slate-800 dark:bg-slate-900">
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

      <StudyNoteEditorPanel
        noteId={urlNoteId}
        courses={courses}
        allCourses={courses}
        recentCourses={recentCourses}
        customCoursesCount={customCoursesCount}
        onRecordRecentCourse={onRecordRecentCourse}
        onCourseCreated={onCourseCreated}
        initialCourseId={urlCourseId || fallbackCourseId}
        onBusyChange={onBusyChange}
        onDetectedVideoNote={onDetectedVideoNote}
      />
    </div>
  );
};
