import React, { useEffect } from 'react';
import { ExternalLink, PlayCircle, X } from 'lucide-react';

interface QuizVideoGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export const QuizVideoGuideModal: React.FC<QuizVideoGuideModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Video hướng dẫn tạo bộ đề"
    >
      <div
        className="w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <PlayCircle className="h-4 w-4 text-rose-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Hướng dẫn tạo đề trên HNUE Quiz
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="https://www.youtube.com/watch?v=rgzSa4uZ7jI"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Mở trên YouTube
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <X className="h-3.5 w-3.5" />
              Đóng
            </button>
          </div>
        </div>
        <div className="aspect-video w-full bg-black">
          <iframe
            className="h-full w-full"
            src="https://www.youtube-nocookie.com/embed/rgzSa4uZ7jI?rel=0"
            title="Video hướng dẫn tạo đề trên HNUE Quiz"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
          />
        </div>
      </div>
    </div>
  );
};
