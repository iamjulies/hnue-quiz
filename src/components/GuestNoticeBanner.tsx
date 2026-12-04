import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { LogIn, Sparkles } from 'lucide-react';

interface GuestNoticeBannerProps {
  message?: string;
}

export const GuestNoticeBanner: React.FC<GuestNoticeBannerProps> = ({
  message = 'Bạn đang xem ở chế độ Khách — có thể ôn tập và làm bài thi thử các đề công khai miễn phí ngay.',
}) => {
  const location = useLocation();

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/70 px-4 py-2.5 text-xs text-indigo-950 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200">
      <div className="flex items-center gap-2">
        <Sparkles className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
        <span>
          {message}{' '}
          <span className="text-indigo-700/90 dark:text-indigo-300/90">
            Đăng nhập để lưu điểm lên Bảng xếp hạng và tự động gom các câu hay sai.
          </span>
        </span>
      </div>
      <Link
        to="/login"
        state={{ from: location.pathname }}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700"
      >
        <LogIn className="h-3.5 w-3.5" /> Đăng nhập
      </Link>
    </div>
  );
};
