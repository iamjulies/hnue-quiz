import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, Loader2, RefreshCw, ShieldCheck, Sparkles, Wrench } from 'lucide-react';
import {
  DEFAULT_MAINTENANCE_MESSAGE,
  type SiteStatusPayload,
} from '../lib/siteStatus';

interface MaintenanceScreenProps {
  siteStatus: SiteStatusPayload;
  onRecheck: () => Promise<boolean>;
}

export const MaintenanceScreen: React.FC<MaintenanceScreenProps> = ({
  siteStatus,
  onRecheck,
}) => {
  const [checking, setChecking] = useState(false);
  const [lastCheckNote, setLastCheckNote] = useState<string>('');

  const displayMessage =
    siteStatus.maintenanceMessage?.trim() || DEFAULT_MAINTENANCE_MESSAGE;
  const estMinutes =
    typeof siteStatus.estimatedMinutes === 'number' && siteStatus.estimatedMinutes > 0
      ? siteStatus.estimatedMinutes
      : null;

  const formattedUpdatedAt = siteStatus.updatedAt
    ? new Date(siteStatus.updatedAt).toLocaleString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
      })
    : '';

  const handleRecheck = async () => {
    if (checking) return;
    setChecking(true);
    setLastCheckNote('');
    try {
      const stillMaintenance = await onRecheck();
      if (stillMaintenance) {
        setLastCheckNote('Hệ thống vẫn đang nâng cấp. Bạn thử lại sau ít phút nhé!');
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-10 sm:px-6">
      <div className="hnue-glass-surface hnue-pop-in relative w-full max-w-xl rounded-3xl border border-slate-200/80 bg-white/85 p-6 text-center shadow-2xl dark:border-slate-800/80 dark:bg-slate-900/80 sm:p-10">
        <div className="mx-auto mb-3 inline-flex flex-wrap items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/80 bg-amber-50 px-3 py-1 text-xs font-extrabold text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/60 dark:text-amber-300">
            <Wrench className="h-3.5 w-3.5" />
            Đang bảo trì & nâng cấp
          </span>
          {estMinutes !== null && (
            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200/80 bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700 dark:border-indigo-800/60 dark:bg-indigo-950/60 dark:text-indigo-300">
              <Clock className="h-3.5 w-3.5" />
              Dự kiến ~{estMinutes} phút
            </span>
          )}
        </div>

        <div className="mx-auto my-3 flex h-32 w-32 items-center justify-center sm:h-36 sm:w-36">
          <img
            src={`${import.meta.env.BASE_URL}cute/mascot-study.webp`}
            alt="Mèo HNUE Quiz đang nâng cấp hệ thống"
            className="h-full w-full object-contain drop-shadow-lg"
          />
        </div>

        <h1 className="text-xl font-black tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          HNUE Quiz đang nâng cấp máy chủ tốc độ cao
        </h1>

        <p className="mx-auto mt-3 max-w-md rounded-2xl border border-slate-200/80 bg-slate-50/80 px-4 py-3 text-sm font-medium leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-200">
          {displayMessage}
        </p>

        <div className="mx-auto mt-4 flex max-w-md items-start gap-2.5 rounded-2xl border border-emerald-200/80 bg-emerald-50/80 px-4 py-3 text-left text-xs font-semibold leading-relaxed text-emerald-900 dark:border-emerald-800/50 dark:bg-emerald-950/40 dark:text-emerald-200">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>
            Dữ liệu tài khoản, điểm số và nháp bài làm trên máy của bạn được giữ nguyên 100%.
          </span>
        </div>

        <div className="mt-6 flex flex-col items-center gap-3">
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleRecheck()}
            className="hnue-cta-gloss hnue-spring-btn inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 px-6 py-3 text-sm font-extrabold text-white shadow-lg shadow-indigo-500/25 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60"
          >
            {checking ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            {checking ? 'Đang kiểm tra trạng thái...' : 'Kiểm tra lại'}
          </button>

          {lastCheckNote && (
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
              <Sparkles className="h-3.5 w-3.5" />
              {lastCheckNote}
            </p>
          )}
        </div>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-slate-200/70 pt-4 text-[11px] text-slate-400 dark:border-slate-800/70 dark:text-slate-500">
          {formattedUpdatedAt && <span>Cập nhật lúc {formattedUpdatedAt} (giờ VN)</span>}
          <Link
            to="/login"
            className="font-semibold text-slate-400 underline-offset-2 transition hover:text-indigo-600 hover:underline dark:text-slate-500 dark:hover:text-indigo-400"
          >
            Đăng nhập Admin
          </Link>
        </div>
      </div>
    </div>
  );
};
