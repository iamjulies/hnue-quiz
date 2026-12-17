import React, { useEffect, useState } from 'react';
import { Maximize2, X } from 'lucide-react';

interface QuestionImageViewerProps {
  src: string;
  alt?: string;
  className?: string;
}

export const QuestionImageViewer: React.FC<QuestionImageViewerProps> = ({
  src,
  alt = 'Hình minh họa câu hỏi',
  className = '',
}) => {
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(() => {
    if (!lightboxOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxOpen]);

  if (!src) return null;

  return (
    <>
      <div className={`mt-3 ${className}`}>
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          title="Bấm để phóng to hình minh họa"
          className="group relative inline-flex max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white p-2 shadow-xs transition hover:border-indigo-400 hover:shadow-md dark:border-slate-700"
        >
          <img
            src={src}
            alt={alt}
            loading="lazy"
            className="max-h-72 w-auto max-w-full rounded-lg object-contain"
          />
          <span className="pointer-events-none absolute right-3 bottom-3 inline-flex items-center gap-1 rounded-full bg-slate-900/75 px-2.5 py-1 text-[11px] font-semibold text-white opacity-90 shadow-sm transition group-hover:bg-indigo-600 sm:opacity-0 sm:group-hover:opacity-100">
            <Maximize2 className="h-3 w-3" />
            Phóng to
          </span>
        </button>
      </div>

      {lightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xem ảnh minh họa phóng to"
          onClick={() => setLightboxOpen(false)}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            aria-label="Đóng ảnh phóng to"
            className="absolute top-4 right-4 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-[95vw] overflow-auto rounded-2xl bg-white p-3 shadow-2xl"
          >
            <img
              src={src}
              alt={alt}
              className="max-h-[84vh] w-auto max-w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </>
  );
};
