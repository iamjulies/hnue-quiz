import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { LiquidSegmentedTabs } from './LiquidSegmentedTabs';

export interface InfoPageItem {
  path: string;
  label: string;
}

export const INFO_PAGES_ORDER: InfoPageItem[] = [
  { path: '/about', label: 'Giới thiệu nền tảng' },
  { path: '/privacy', label: 'Chính sách bảo mật' },
  { path: '/contact', label: 'Liên hệ & Góp ý' },
  { path: '/changelog', label: 'Nhật ký cập nhật' },
  { path: '/disclaimer', label: 'Miễn trừ trách nhiệm' },
];

interface InfoPagesNavProps {
  currentPath: string;
}

export const InfoPagesNav: React.FC<InfoPagesNavProps> = ({ currentPath }) => {
  const idx = INFO_PAGES_ORDER.findIndex((p) => p.path === currentPath);
  const safeIdx = idx >= 0 ? idx : 0;
  const currentId = INFO_PAGES_ORDER[safeIdx]?.path ?? INFO_PAGES_ORDER[0].path;
  const prevPage =
    INFO_PAGES_ORDER[(safeIdx - 1 + INFO_PAGES_ORDER.length) % INFO_PAGES_ORDER.length];
  const nextPage = INFO_PAGES_ORDER[(safeIdx + 1) % INFO_PAGES_ORDER.length];

  return (
    <nav
      aria-label="Điều hướng các trang thông tin"
      className="hnue-glass-surface space-y-3 rounded-2xl border border-slate-200 bg-white/90 p-4 print:hidden dark:border-slate-800 dark:bg-slate-900/90"
    >
      <div className="flex justify-center">
        <LiquidSegmentedTabs
          value={currentId}
          variant="compact"
          wrap
          pillRoundedClass="rounded-full"
          ariaLabel="Chuyển nhanh trang thông tin"
          itemClassName="text-[11px] px-3 py-1"
          items={INFO_PAGES_ORDER.map((item) => ({
            id: item.path,
            label: item.label,
            to: item.path,
          }))}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
        <Link
          to={prevPage.path}
          className="group flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-left transition hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-indigo-700"
        >
          <ArrowLeft className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:-translate-x-0.5 group-hover:text-indigo-600 dark:group-hover:text-indigo-400" />
          <div className="min-w-0">
            <div className="text-[10px] font-semibold text-slate-400 uppercase">Trang trước</div>
            <div className="truncate text-xs font-extrabold text-slate-800 group-hover:text-indigo-600 dark:text-slate-100 dark:group-hover:text-indigo-400">
              {prevPage.label}
            </div>
          </div>
        </Link>

        <Link
          to={nextPage.path}
          className="group flex items-center justify-end gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-right transition hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-indigo-700"
        >
          <div className="min-w-0">
            <div className="text-[10px] font-semibold text-slate-400 uppercase">Trang tiếp</div>
            <div className="truncate text-xs font-extrabold text-slate-800 group-hover:text-indigo-600 dark:text-slate-100 dark:group-hover:text-indigo-400">
              {nextPage.label}
            </div>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-indigo-600 dark:group-hover:text-indigo-400" />
        </Link>
      </div>
    </nav>
  );
};
