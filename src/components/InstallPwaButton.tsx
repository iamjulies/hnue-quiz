import React, { useEffect, useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { useQuizSession } from '../lib/quizSession';
import { useTheme } from '../lib/theme';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let cachedDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<(ev: BeforeInstallPromptEvent | null) => void>();

function notifyPromptListeners() {
  for (const listener of promptListeners) {
    listener(cachedDeferredPrompt);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    cachedDeferredPrompt = event as BeforeInstallPromptEvent;
    notifyPromptListeners();
  });

  window.addEventListener('appinstalled', () => {
    cachedDeferredPrompt = null;
    notifyPromptListeners();
  });
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mediaStandalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  const iosStandalone =
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
  return mediaStandalone || iosStandalone;
}

function checkIsIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const hasMsStream = typeof window !== 'undefined' && 'MSStream' in window;
  if (hasMsStream) return false;
  const classicIos = /iphone|ipad|ipod/i.test(ua);
  const ipadOsDesktopUa = /macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
  return classicIos || ipadOsDesktopUa;
}

export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => cachedDeferredPrompt,
  );
  const [isStandalone, setIsStandalone] = useState<boolean>(() => checkIsStandalone());
  const isIos = checkIsIosDevice();

  useEffect(() => {
    const syncPrompt = (ev: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(ev);
    };
    promptListeners.add(syncPrompt);
    setDeferredPrompt(cachedDeferredPrompt);

    const mediaQuery = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayChange = () => setIsStandalone(checkIsStandalone());
    mediaQuery?.addEventListener?.('change', handleDisplayChange);

    const handleInstalled = () => {
      cachedDeferredPrompt = null;
      setDeferredPrompt(null);
      setIsStandalone(true);
    };
    window.addEventListener('appinstalled', handleInstalled);

    return () => {
      promptListeners.delete(syncPrompt);
      mediaQuery?.removeEventListener?.('change', handleDisplayChange);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const promptNativeInstall = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const ev = deferredPrompt ?? cachedDeferredPrompt;
    if (!ev) return 'unavailable';
    await ev.prompt();
    const { outcome } = await ev.userChoice;
    if (outcome === 'accepted') {
      cachedDeferredPrompt = null;
      setDeferredPrompt(null);
    }
    return outcome;
  };

  return {
    isStandalone,
    isIos,
    canPromptNative: Boolean(deferredPrompt),
    promptNativeInstall,
  };
}

interface InstallPwaButtonProps {
  variant?: 'footer' | 'welcome' | 'hero';
  onlyWhenDirectlyInstallable?: boolean;
}

export const InstallPwaButton: React.FC<InstallPwaButtonProps> = ({
  variant = 'footer',
  onlyWhenDirectlyInstallable = false,
}) => {
  const { isExamFocus } = useQuizSession();
  const { theme } = useTheme();
  const isLoveTheme = theme === 'girl_in_love';
  const isLightEraHero =
    isLoveTheme || theme === 'sour' || theme === 'z' || theme === 'ctrl';
  const { isStandalone, isIos, canPromptNative, promptNativeInstall } = usePwaInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    if (!guideOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGuideOpen(false);
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [guideOpen]);

  if (isStandalone || isExamFocus) return null;
  if (onlyWhenDirectlyInstallable && !canPromptNative && !isIos) return null;

  const handleClick = async () => {
    if (canPromptNative) {
      const outcome = await promptNativeInstall();
      if (outcome !== 'unavailable') return;
    }
    setGuideOpen(true);
  };

  const buttonClass =
    variant === 'hero'
      ? isLightEraHero
        ? 'hnue-spring-btn hnue-wiggle-trigger inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/75 bg-emerald-50/90 px-3.5 py-2 text-xs font-bold text-emerald-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)] hover:bg-emerald-100 sm:text-sm'
        : 'hnue-spring-btn hnue-wiggle-trigger inline-flex items-center gap-1.5 rounded-xl border border-emerald-300/60 bg-emerald-500/28 px-3.5 py-2 text-xs font-bold text-emerald-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-xs hover:bg-emerald-500/40 sm:text-sm'
      : variant === 'welcome'
        ? isLoveTheme
          ? 'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border border-pink-200 bg-white/85 px-3.5 py-1 text-xs font-semibold text-pink-700 shadow-xs transition hover:bg-white'
          : 'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3.5 py-1 text-xs font-semibold text-white backdrop-blur-xs transition hover:bg-white/25'
        : 'inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-1.5 font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70 petal:border-[#b7cbbd] petal:bg-[#e8f0eb]/90 petal:text-[#2c4a34] petal:backdrop-blur-md petal:hover:bg-[#dce8e0] love:border-emerald-200/90 love:bg-emerald-50/80 love:text-emerald-700 love:backdrop-blur-md love:hover:bg-emerald-100/90';

  return (
    <>
      <button type="button" onClick={() => void handleClick()} className={buttonClass}>
        <span className={variant === 'hero' ? 'hnue-icon-wiggle' : undefined}>
          <Download className="h-3.5 w-3.5 shrink-0" />
        </span>
        <span>Cài đặt App</span>
      </button>

      {guideOpen && (
        <div
          className="hnue-liquid-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 print:hidden"
          onClick={() => setGuideOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Hướng dẫn cài đặt ứng dụng HNUE Quiz"
            onClick={(e) => e.stopPropagation()}
            className="hnue-liquid-modal w-full max-w-md min-w-0 overflow-hidden rounded-3xl border p-5 sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Cài đặt HNUE Quiz như App
                  </h3>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {isIos ? 'Hướng dẫn cho Safari trên iPhone / iPad' : 'Hướng dẫn cài nhanh trên trình duyệt'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Đóng hướng dẫn"
                className="shrink-0 rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIos ? (
              <div className="mt-4 space-y-2.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-extrabold text-white">
                    1
                  </span>
                  <p className="min-w-0 pt-0.5">
                    Bấm biểu tượng <strong className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400"><Share className="h-3.5 w-3.5" /> Chia sẻ</strong> ở thanh dưới (hoặc góc trên phải) của Safari.
                  </p>
                </div>
                <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-extrabold text-white">
                    2
                  </span>
                  <p className="min-w-0 pt-0.5">
                    Cuộn xuống chọn <strong className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400"><PlusSquare className="h-3.5 w-3.5" /> Thêm vào Màn hình chính</strong> (<em>Add to Home Screen</em>), sau đó bấm <strong>Thêm</strong>.
                  </p>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-2.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-extrabold text-white">
                    1
                  </span>
                  <p className="min-w-0 pt-0.5">
                    Mở bằng <strong>Chrome</strong> hoặc <strong>Edge</strong>, bấm biểu tượng cài đặt trên thanh địa chỉ hoặc menu trình duyệt (<strong>⋮</strong>).
                  </p>
                </div>
                <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-extrabold text-white">
                    2
                  </span>
                  <p className="min-w-0 pt-0.5">
                    Chọn <strong>&ldquo;Cài đặt HNUE Quiz...&rdquo;</strong> / <strong>&ldquo;Thêm vào Màn hình chính&rdquo;</strong> để mở ứng dụng toàn màn hình.
                  </p>
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-indigo-700"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
