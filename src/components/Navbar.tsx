import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Check,
  Flame,
  FlaskConical,
  Flower2,
  Heart,
  Keyboard,
  Leaf,
  Lock,
  LogIn,
  LogOut,
  Moon,
  MoreHorizontal,
  PlusCircle,
  ScanLine,
  Settings,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Sun,
  Swords,
  Trophy,
  User,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { getThemePreviewDots, THEME_DEFINITIONS, useTheme } from '../lib/theme';
import { playTap, useSfxEnabled } from '../lib/sfx';
import { useAuth } from '../lib/auth';
import { usePresence } from '../lib/presence';
import { useQuizSession } from '../lib/quizSession';
import { getPrefetchHandlers } from '../lib/routePrefetch';
import { HNUE_STREAK_UPDATED_EVENT, readCachedUserStreak } from '../lib/streakStorage';
import { useStudyTrack } from '../lib/studyTrack';
import { NotificationBell } from './NotificationBell';
import { GirlInLoveDaisy } from './GirlInLoveDecor';
import { TetLanternIcon } from './TetOverlay';
import { AmbienceButton } from './AmbienceButton';
import { SettingsModal } from './SettingsModal';
import { StudyTrackSwitch } from './StudyTrackSwitch';
import { UserAvatar } from './UserAvatar';
import { useLeaderboardRewards } from '../lib/leaderboardRewards';

export const Navbar: React.FC = () => {
  const { theme, setTheme } = useTheme();
  const [sfxEnabled, setSfxEnabled] = useSfxEnabled();
  const { user, profile, signOut } = useAuth();
  const { isUserOnline } = usePresence();
  const { studyTrack, isThpt, isEnglish, brand } = useStudyTrack(profile?.school);
  const rewards = useLeaderboardRewards(Boolean(user));
  const myRankFrame = user ? rewards?.rewardsByUser[user.id]?.frame ?? null : null;
  const { session, isExamFocus, editorDirty } = useQuizSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [desktopMoreOpen, setDesktopMoreOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [canHoverPointer, setCanHoverPointer] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(hover: hover) and (pointer: fine)').matches
      : false,
  );
  const [loveLockToast, setLoveLockToast] = useState(false);
  const [cachedStreak, setCachedStreak] = useState<number>(() => readCachedUserStreak(user?.id));
  const themeMenuRef = useRef<HTMLDivElement | null>(null);
  const desktopNavRef = useRef<HTMLElement | null>(null);
  const desktopMoreCloseTimerRef = useRef<number | null>(null);
  const mobileMoreRef = useRef<HTMLDivElement | null>(null);
  const mobileMoreCloseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setCachedStreak(readCachedUserStreak(user?.id));
    if (!user?.id) return;
    const onStreakUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ userId?: string; streak?: number }> | undefined)?.detail;
      if (!detail || detail.userId === user.id) {
        setCachedStreak(typeof detail?.streak === 'number' ? detail.streak : readCachedUserStreak(user.id));
      }
    };
    window.addEventListener(HNUE_STREAK_UPDATED_EVENT, onStreakUpdate);
    return () => window.removeEventListener(HNUE_STREAK_UPDATED_EVENT, onStreakUpdate);
  }, [user?.id]);

  useEffect(() => {
    if (!themeMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setThemeMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [themeMenuOpen]);

  useEffect(() => {
    setMobileMoreOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!desktopMoreOpen && !mobileMoreOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (desktopMoreOpen && !desktopNavRef.current?.contains(target)) {
        setDesktopMoreOpen(false);
      }
      if (mobileMoreOpen && mobileMoreRef.current && !mobileMoreRef.current.contains(target)) {
        setMobileMoreOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDesktopMoreOpen(false);
        setMobileMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [desktopMoreOpen, mobileMoreOpen]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const onChange = (e: MediaQueryListEvent) => setCanHoverPointer(e.matches);
    setCanHoverPointer(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    return () => {
      if (desktopMoreCloseTimerRef.current !== null) {
        window.clearTimeout(desktopMoreCloseTimerRef.current);
      }
      if (mobileMoreCloseTimerRef.current !== null) {
        window.clearTimeout(mobileMoreCloseTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!loveLockToast) return;
    const t = window.setTimeout(() => setLoveLockToast(false), 5000);
    return () => window.clearTimeout(t);
  }, [loveLockToast]);

  const confirmLeaveOnSignOut = (): boolean => {
    if (session.active) {
      return window.confirm('Bài thi đang chạy (đã lưu nháp tiến độ). Bạn muốn đăng xuất và rời khỏi bài thi?');
    }
    if (editorDirty) {
      return window.confirm('Bạn đang có thay đổi chưa lưu ở trang soạn/chỉnh sửa đề. Bạn chắc chắn muốn đăng xuất?');
    }
    return true;
  };

  const primaryNavItems = [
    { to: '/homepage', label: 'Trang chủ', icon: FlaskConical, isLive: false },
    { to: '/courses', label: isEnglish ? 'Chứng chỉ' : isThpt ? 'Môn học' : 'Học phần', icon: BookOpen, isLive: false },
    { to: '/create', label: 'Soạn đề', icon: PlusCircle, isLive: false },
    { to: '/arena', label: 'Thi đấu', icon: Swords, isLive: true },
    { to: '/user/profile', label: 'Cá nhân', icon: User, isLive: false },
  ];

  const moreNavItems = [
    {
      to: '/omr',
      label: 'Chấm OMR',
      desc: 'Quét phiếu tô bằng camera',
      icon: ScanLine,
      iconCls: 'text-emerald-500',
    },
    {
      to: '/leaderboard',
      label: 'Xếp hạng',
      desc: 'BXH XP tuần & ủng hộ gói mì',
      icon: Trophy,
      iconCls: 'text-amber-500',
    },
  ];

  const isMoreRouteActive =
    location.pathname.startsWith('/omr') || location.pathname.startsWith('/leaderboard');
  const desktopMoreExpanded = isMoreRouteActive || desktopMoreOpen;

  const openDesktopMore = () => {
    if (desktopMoreCloseTimerRef.current !== null) {
      window.clearTimeout(desktopMoreCloseTimerRef.current);
      desktopMoreCloseTimerRef.current = null;
    }
    setDesktopMoreOpen(true);
  };

  const scheduleCloseDesktopMore = () => {
    if (desktopMoreCloseTimerRef.current !== null) {
      window.clearTimeout(desktopMoreCloseTimerRef.current);
    }
    desktopMoreCloseTimerRef.current = window.setTimeout(() => {
      setDesktopMoreOpen(false);
      desktopMoreCloseTimerRef.current = null;
    }, 180);
  };

  const openMobileMore = () => {
    if (mobileMoreCloseTimerRef.current !== null) {
      window.clearTimeout(mobileMoreCloseTimerRef.current);
      mobileMoreCloseTimerRef.current = null;
    }
    setMobileMoreOpen(true);
  };

  const scheduleCloseMobileMore = () => {
    if (mobileMoreCloseTimerRef.current !== null) {
      window.clearTimeout(mobileMoreCloseTimerRef.current);
    }
    mobileMoreCloseTimerRef.current = window.setTimeout(() => {
      setMobileMoreOpen(false);
      mobileMoreCloseTimerRef.current = null;
    }, 150);
  };

  const displayName = profile?.full_name?.trim() || user?.email?.split('@')[0] || 'Thành viên';

  return (
    <>
      <svg className="sr-only" aria-hidden="true" focusable="false" width="0" height="0">
        <defs>
          <filter id="hnue-liquid-goo">
            <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur" />
            <feColorMatrix
              in="blur"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"
              result="goo"
            />
            <feComposite in="SourceGraphic" in2="goo" operator="atop" />
          </filter>
        </defs>
      </svg>

      <header
        className={`${
          session.active ? 'relative' : 'sticky top-0 md:top-2.5'
        } z-40 border-b border-slate-200/80 bg-white/88 backdrop-blur-xl saturate-150 transition-shadow print:hidden md:mx-4 md:rounded-2xl md:border md:border-white/70 md:bg-white/75 md:shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_12px_32px_-12px_rgba(15,23,42,0.14)] xl:mx-auto xl:max-w-7xl dark:border-slate-800/80 dark:bg-slate-950/88 dark:md:border-white/12 dark:md:bg-slate-900/75 dark:md:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_14px_34px_-12px_rgba(2,6,23,0.55)]`}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-1.5 px-3 py-2 sm:gap-2 sm:px-5">
          <div className="flex min-w-0 items-center gap-2 sm:shrink-0 sm:gap-3">
          <Link
            to="/homepage"
            className="flex min-w-0 items-center gap-2 sm:shrink-0 sm:gap-2.5"
          >
            <div className="relative h-8 w-8 shrink-0 sm:h-10 sm:w-10">
              <div className="h-full w-full overflow-hidden rounded-xl shadow-md shadow-indigo-500/20 ring-1 ring-slate-200/70 dark:ring-slate-800">
                <img
                  src={`${import.meta.env.BASE_URL}${brand.logoFile}`}
                  alt={brand.name}
                  className="h-full w-full object-cover"
                />
              </div>
              {theme === 'christmas' && (
                <svg
                  viewBox="0 0 28 24"
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-2.5 -right-2 h-5 w-5 rotate-12 drop-shadow-sm sm:h-6 sm:w-6"
                >
                  <path d="M4,18 L14,3 L24,18 Z" fill="#e11d48" />
                  <path d="M14,3 C17,2 21,5 22,9" fill="none" stroke="#be123c" strokeWidth="1.5" />
                  <rect x="2.5" y="16.5" width="23" height="4.5" rx="2.2" fill="#f8fafc" />
                  <circle cx="22.5" cy="9" r="2.6" fill="#f8fafc" />
                </svg>
              )}
              {theme === 'tet' && (
                <TetLanternIcon className="pointer-events-none absolute -top-2.5 -right-2.5 h-5 w-5 rotate-12 drop-shadow-sm sm:h-6 sm:w-6" />
              )}
            </div>
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-extrabold tracking-tight text-slate-900 sm:text-base dark:text-white">
                  {brand.name}
                </span>
                <span
                  className={`hidden rounded-md px-1.5 py-0.5 text-[10px] font-bold sm:inline-block ${
                    isEnglish
                      ? 'border border-amber-400/45 bg-emerald-100/90 text-emerald-900 dark:border-amber-300/35 dark:bg-emerald-950/75 dark:text-amber-200'
                      : isThpt
                        ? 'border border-amber-400/40 bg-amber-100/80 text-amber-800 dark:border-amber-300/35 dark:bg-amber-400/15 dark:text-amber-200'
                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                  }`}
                >
                  {brand.shortBadge}
                </span>
                {theme === 'sour' && (
                  <span className="sour-sticker hidden items-center gap-0.5 sm:inline-flex" aria-label="SOUR">
                    <span className="inline-block -rotate-6 rounded-[3px] border border-violet-900 bg-violet-200 px-1 py-0.5 font-mono text-[10px] leading-none font-black text-violet-950 shadow-[1px_1px_0px_#2e1065]">
                      S
                    </span>
                    <span className="inline-block rotate-3 rounded-[3px] border border-violet-900 bg-yellow-200 px-1 py-0.5 font-serif text-[10px] leading-none font-black text-violet-950 shadow-[1px_1px_0px_#2e1065]">
                      O
                    </span>
                    <span className="inline-block -rotate-3 rounded-[3px] border border-violet-900 bg-sky-200 px-1 py-0.5 font-sans text-[10px] leading-none font-black text-violet-950 shadow-[1px_1px_0px_#2e1065]">
                      U
                    </span>
                    <span className="inline-block rotate-6 rounded-[3px] border border-violet-900 bg-fuchsia-200 px-1 py-0.5 font-mono text-[10px] leading-none font-black text-violet-950 shadow-[1px_1px_0px_#2e1065]">
                      R
                    </span>
                    <span aria-hidden="true" className="ml-0.5 text-[11px] leading-none text-amber-400 drop-shadow-[0_1px_0_rgba(46,16,101,0.75)]">
                      ★
                    </span>
                  </span>
                )}
                {theme === 'guts' && (
                  <span className="guts-tagline hidden items-center gap-1 sm:inline-flex" aria-label="GUTS spilled">
                    <span className="inline-flex items-center -space-x-0.5">
                      {(['G', 'U', 'T', 'S'] as const).map((letter, idx) => (
                        <span
                          key={letter}
                          className={`inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-200/80 bg-gradient-to-b from-slate-100 via-slate-300 to-slate-400 text-[9px] font-black text-[#120721] shadow-[0_1px_3px_rgba(0,0,0,0.65)] ${
                            idx % 2 === 0 ? '-rotate-3' : 'rotate-3'
                          }`}
                        >
                          {letter}
                        </span>
                      ))}
                    </span>
                    <span className="-rotate-3 rounded bg-rose-600/90 px-1.5 py-0.5 text-[9px] font-bold tracking-tight text-white shadow-[0_0_8px_rgba(225,29,72,0.45)]">
                      (spilled)
                    </span>
                  </span>
                )}
                {theme === 'girl_in_love' && (
                  <span className="love-tagline love-swing hidden items-center gap-1 rounded-full border border-pink-200 bg-pink-50 px-2 py-0.5 text-[10px] font-bold text-pink-600 sm:inline-flex">
                    <GirlInLoveDaisy className="h-3 w-3 shrink-0" />
                    <Heart className="h-2.5 w-2.5 fill-pink-500 text-pink-500" />
                    <span className="font-serif italic">a girl so in love</span>
                    <span aria-hidden="true" className="text-[10px] leading-none">🌙</span>
                  </span>
                )}
                {theme === 'christmas' && (
                  <span className="hidden items-center gap-1 rounded-full border border-amber-300/40 bg-emerald-950/80 px-2 py-0.5 text-[10px] font-bold text-amber-200 shadow-xs sm:inline-flex">
                    <span aria-hidden="true" className="text-[10px] leading-none">❄️</span>
                    <span>Noel &apos;26</span>
                  </span>
                )}
                {theme === 'tet' && (
                  <span className="hidden items-center gap-1 rounded-full border border-amber-300/45 bg-[#3b0b15]/90 px-2 py-0.5 text-[10px] font-bold text-amber-200 shadow-xs sm:inline-flex">
                    <span aria-hidden="true" className="text-[10px] leading-none">🏮</span>
                    <span>Tết &apos;27</span>
                  </span>
                )}
                {theme === 'z' && (
                  <span className="hidden items-center gap-1 rounded-full border border-[#9d4e63]/30 bg-[#f3eaec] px-2 py-0.5 text-[10px] font-bold text-[#7a2e43] sm:inline-flex">
                    <Leaf className="h-2.5 w-2.5 text-[#9d4e63]" />
                    <span className="font-serif italic">Z · &apos;14</span>
                  </span>
                )}
                {theme === 'ctrl' && (
                  <span className="ctrl-keycap hidden items-center gap-1 rounded-md bg-[#fbfaf4] px-2 py-0.5 text-[10px] font-extrabold text-[#15803d] sm:inline-flex">
                    <Keyboard className="h-2.5 w-2.5" />
                    <span>Ctrl</span>
                  </span>
                )}
                {theme === 'sos' && (
                  <span className="sos-morse-badge hidden items-center gap-1 rounded-full border border-sky-400/35 bg-[#0f2342] px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider text-sky-300 sm:inline-flex">
                    <Waves className="h-2.5 w-2.5 text-sky-400" />
                    <span>... --- ...</span>
                  </span>
                )}
                {theme === 'petal' && (
                  <span className="hidden items-center gap-1 rounded-full border border-[#d4d4d8] bg-[#111113] px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[#f8f8fa] sm:inline-flex">
                    <Flower2 className="h-2.5 w-2.5 text-[#d93870]" />
                    <span>petal</span>
                  </span>
                )}
              </div>
              <p className="hidden text-[11px] font-medium text-slate-500 sm:block xl:hidden 2xl:block dark:text-slate-400">
                {brand.subtitle}
              </p>
            </div>
          </Link>
          </div>

          {isExamFocus ? (
            <div className="hidden items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50/90 px-4 py-1.5 text-xs font-semibold text-indigo-700 xl:inline-flex dark:border-indigo-900/70 dark:bg-indigo-950/60 dark:text-indigo-300">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Chế độ tập trung • Đang làm bài thi thử</span>
            </div>
          ) : (
            <nav
              ref={desktopNavRef}
              onMouseEnter={openDesktopMore}
              onMouseLeave={scheduleCloseDesktopMore}
              className="hidden items-center gap-0.5 rounded-2xl border border-slate-900/10 bg-slate-900/5 p-1 backdrop-blur-md xl:flex 2xl:gap-1 dark:border-white/15 dark:bg-white/[0.04]"
            >
              {primaryNavItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    {...getPrefetchHandlers(item.to)}
                    className={({ isActive }) =>
                      `hnue-spring-btn inline-flex min-w-[68px] flex-col items-center justify-center gap-0.5 rounded-xl px-2.5 py-1.5 text-[11px] leading-tight font-semibold 2xl:min-w-[74px] ${
                        isActive
                          ? 'hnue-dock-active-pill text-white'
                          : 'text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white'
                      }`
                    }
                  >
                    <span className="relative inline-flex items-center justify-center">
                      <Icon className="h-4 w-4 shrink-0" />
                      {item.isLive && (
                        <span
                          title="Đấu Trường Live"
                          className="absolute -top-0.5 -right-1.5 h-2 w-2 animate-pulse rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900"
                        />
                      )}
                    </span>
                    <span className="whitespace-nowrap">{item.label}</span>
                  </NavLink>
                );
              })}

              <div
                data-expanded={desktopMoreExpanded ? 'true' : 'false'}
                className="hnue-liquid-more-slot"
              >
                <div aria-hidden="true" className="hnue-liquid-goo-tint">
                  <div className="hnue-liquid-goo-stage">
                    <div className="hnue-liquid-goo-track">
                      <span className="hnue-liquid-drop hnue-liquid-drop-main" />
                      <span className="hnue-liquid-drop hnue-liquid-drop-left" />
                      <span className="hnue-liquid-drop hnue-liquid-drop-right" />
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setDesktopMoreOpen((v) => !v)}
                  aria-expanded={desktopMoreExpanded}
                  aria-label="Mở rộng Chấm OMR và Xếp hạng"
                  className="hnue-liquid-more-trigger hnue-spring-btn relative z-10 inline-flex w-full flex-col items-center justify-center gap-0.5 rounded-xl px-2.5 py-1.5 text-[11px] leading-tight font-semibold text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
                >
                  <MoreHorizontal className="h-4 w-4 shrink-0" />
                  <span className="whitespace-nowrap">Thêm</span>
                </button>

                <div className="hnue-liquid-more-items">
                  {moreNavItems.map((m, idx) => {
                    const MIcon = m.icon;
                    const itemMotionClass = idx === 0 ? 'hnue-liquid-item-left' : 'hnue-liquid-item-right';
                    const slotWidthClass =
                      idx === 0 ? 'w-[76px] 2xl:w-[78px]' : 'w-[74px] 2xl:w-[78px]';
                    return (
                      <NavLink
                        key={m.to}
                        to={m.to}
                        tabIndex={desktopMoreExpanded ? 0 : -1}
                        {...getPrefetchHandlers(m.to)}
                        className={({ isActive }) =>
                          `${itemMotionClass} ${slotWidthClass} hnue-spring-btn inline-flex shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1.5 text-[11px] leading-tight font-semibold ${
                            isActive
                              ? 'hnue-dock-active-pill text-white'
                              : 'text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white'
                          }`
                        }
                      >
                        <MIcon className="h-4 w-4 shrink-0" />
                        <span className="whitespace-nowrap">{m.label}</span>
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            </nav>
          )}

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <AmbienceButton compact={isExamFocus} />
            <div className="relative" ref={themeMenuRef}>
              <button
                type="button"
                onClick={() => setThemeMenuOpen((v) => !v)}
                aria-expanded={themeMenuOpen}
                title="Đổi giao diện (Sáng / Tối / Olivia & SZA Eras)"
                aria-label="Đổi giao diện"
                className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:bg-slate-100 sm:p-2 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {theme === 'dark' ? (
                  <Sun className="h-4 w-4 text-amber-400" />
                ) : theme === 'sour' ? (
                  <Sparkles className="h-4 w-4 text-violet-600" />
                ) : theme === 'guts' ? (
                  <Flame className="h-4 w-4 text-rose-500" />
                ) : theme === 'girl_in_love' ? (
                  <Heart className="h-4 w-4 fill-pink-500 text-pink-500" />
                ) : theme === 'z' ? (
                  <Leaf className="h-4 w-4 text-[#9d4e63]" />
                ) : theme === 'ctrl' ? (
                  <Keyboard className="h-4 w-4 text-[#16a34a]" />
                ) : theme === 'sos' ? (
                  <Waves className="h-4 w-4 text-sky-400" />
                ) : theme === 'petal' ? (
                  <Flower2 className="h-4 w-4 text-[#c4637c]" />
                ) : theme === 'christmas' ? (
                  <Snowflake className="h-4 w-4 text-emerald-400" />
                ) : theme === 'tet' ? (
                  <TetLanternIcon className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </button>

              {themeMenuOpen && (
                <div className="hnue-pop-in hnue-liquid-popover absolute right-0 z-50 mt-2 w-64 rounded-2xl border p-2">
                  {(
                    [
                      { key: 'standard' as const, heading: 'Cơ bản' },
                      { key: 'olivia' as const, heading: 'Olivia Eras' },
                      { key: 'sza' as const, heading: 'SZA Eras' },
                      { key: 'ariana' as const, heading: 'Ariana Era' },
                      { key: 'festive' as const, heading: 'Lễ hội / Đặc biệt' },
                    ]
                  ).map((section, idx) => (
                    <div
                      key={section.key}
                      className={idx > 0 ? 'mt-1.5 border-t border-slate-100 pt-1.5 dark:border-slate-800' : ''}
                    >
                      <div className="px-2.5 py-1 text-[10px] font-bold tracking-wider text-slate-400 uppercase dark:text-slate-500">
                        {section.heading}
                      </div>
                      <div className="space-y-0.5">
                        {THEME_DEFINITIONS.filter((opt) => opt.group === section.key).map((opt) => {
                          const active = theme === opt.id;
                          const locked = opt.membersOnly && !user;
                          const Icon =
                            opt.id === 'light'
                              ? Sun
                              : opt.id === 'dark'
                                ? Moon
                                : opt.id === 'sour'
                                  ? Sparkles
                                  : opt.id === 'guts'
                                    ? Flame
                                    : opt.id === 'girl_in_love'
                                      ? Heart
                                      : opt.id === 'z'
                                        ? Leaf
                                        : opt.id === 'ctrl'
                                          ? Keyboard
                                          : opt.id === 'petal'
                                            ? Flower2
                                            : opt.id === 'christmas'
                                              ? Snowflake
                                              : opt.id === 'tet'
                                                ? TetLanternIcon
                                                : Waves;
                          const iconCls =
                            opt.id === 'light'
                              ? 'text-amber-500'
                              : opt.id === 'dark'
                                ? 'text-indigo-400'
                                : opt.id === 'sour'
                                  ? 'text-violet-600 dark:text-violet-400'
                                  : opt.id === 'guts'
                                    ? 'text-rose-500'
                                    : opt.id === 'girl_in_love'
                                      ? 'fill-pink-500 text-pink-500'
                                      : opt.id === 'z'
                                        ? 'text-[#9d4e63]'
                                        : opt.id === 'ctrl'
                                          ? 'text-[#16a34a]'
                                          : opt.id === 'petal'
                                            ? 'text-[#c4637c]'
                                            : opt.id === 'christmas'
                                              ? 'text-emerald-400'
                                              : opt.id === 'tet'
                                                ? 'text-amber-400'
                                                : 'text-sky-400';
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                const ok = setTheme(opt.id);
                                setThemeMenuOpen(false);
                                if (!ok) {
                                  setLoveLockToast(true);
                                }
                              }}
                              className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition ${
                                active
                                  ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200'
                                  : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <Icon className={`h-3.5 w-3.5 shrink-0 ${iconCls}`} />
                                <span className="truncate">{opt.label}</span>
                                {locked && (
                                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-pink-50 px-1.5 py-0.5 text-[9px] font-bold text-pink-600 dark:bg-pink-950/60 dark:text-pink-300">
                                    <Lock className="h-2.5 w-2.5" />
                                    Thành viên
                                  </span>
                                )}
                              </span>
                              <span className="flex shrink-0 items-center gap-1">
                                {(() => {
                                  const [dot0, dot1] = getThemePreviewDots(opt, studyTrack);
                                  return (
                                    <>
                                      <span
                                        className="h-2.5 w-2.5 rounded-full border border-slate-300 dark:border-slate-600"
                                        style={{ backgroundColor: dot0 }}
                                      />
                                      <span
                                        className="h-2.5 w-2.5 rounded-full border border-slate-300 dark:border-slate-600"
                                        style={{ backgroundColor: dot1 }}
                                      />
                                    </>
                                  );
                                })()}
                                {active && <Check className="ml-0.5 h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  <div className="mt-1.5 border-t border-slate-100 pt-1.5 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        const next = !sfxEnabled;
                        setSfxEnabled(next);
                        if (next) playTap();
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <span className="flex items-center gap-2">
                        {sfxEnabled ? (
                          <Volume2 className="h-3.5 w-3.5 text-indigo-500" />
                        ) : (
                          <VolumeX className="h-3.5 w-3.5 text-slate-400" />
                        )}
                        <span>Âm thanh làm bài (SFX)</span>
                      </span>
                      <span
                        className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                          sfxEnabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`h-3 w-3 rounded-full bg-white shadow-2xs transition-transform ${
                            sfxEnabled ? 'translate-x-3' : 'translate-x-0'
                          }`}
                        />
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {loveLockToast && !user && (
                <div className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-pink-200 bg-white p-3 text-xs shadow-xl dark:border-pink-900/60 dark:bg-slate-900">
                  <div className="flex items-start gap-2">
                    <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-pink-500" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <p className="font-semibold text-slate-800 dark:text-slate-100">
                        Đăng nhập để mở khóa bộ sưu tập giao diện <strong>Olivia &amp; SZA Eras</strong> ✨
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setLoveLockToast(false);
                            navigate('/login', { state: { from: location.pathname } });
                          }}
                          className="rounded-lg bg-pink-500 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-pink-600"
                        >
                          Đăng nhập ngay
                        </button>
                        <button
                          type="button"
                          onClick={() => setLoveLockToast(false)}
                          className="rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Đóng
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {user && !isExamFocus && cachedStreak > 0 && (
              <Link
                to="/user/profile?tab=stats"
                title={`Chuỗi học tập hiện tại: ${cachedStreak} ngày liên tiếp`}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200/80 bg-amber-50/90 px-2 py-1 text-xs font-extrabold text-amber-700 tabular-nums transition hover:bg-amber-100 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300"
              >
                <img
                  src={`${import.meta.env.BASE_URL}cute/streak-flame.webp`}
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  className="h-4 w-4 shrink-0 object-contain drop-shadow-[0_2px_4px_rgba(245,158,11,0.35)]"
                />
                <span>{cachedStreak}</span>
              </Link>
            )}

            {user && !isExamFocus && <NotificationBell userId={user.id} />}

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="Cài đặt hồ sơ & Gemini API Key"
              className="hidden rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-100 sm:inline-flex dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Settings className="h-4 w-4" />
            </button>

            {user ? (
              <>
                <Link
                  to="/user/profile"
                  {...getPrefetchHandlers('/user/profile')}
                  title="Hồ sơ & Thống kê"
                  aria-label="Hồ sơ cá nhân"
                  className="inline-flex shrink-0 items-center justify-center rounded-full ring-2 ring-indigo-500/20 transition hover:ring-indigo-500/50 sm:hidden"
                >
                  <UserAvatar
                    src={profile?.avatar_url}
                    name={displayName}
                    size="sm"
                    rankFrame={myRankFrame}
                    isOnline={isUserOnline(user.id, profile?.show_active_status, profile?.last_seen_at)}
                  />
                </Link>
                <div className="hidden items-center gap-1.5 sm:flex">
                  <Link
                    to="/user/profile"
                    {...getPrefetchHandlers('/user/profile')}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50 py-1 pr-3 pl-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <UserAvatar
                      src={profile?.avatar_url}
                      name={displayName}
                      size="sm"
                      rankFrame={myRankFrame}
                      isOnline={isUserOnline(user.id, profile?.show_active_status, profile?.last_seen_at)}
                    />
                    <span className="max-w-[96px] truncate 2xl:max-w-[120px]">{displayName}</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      if (!confirmLeaveOnSignOut()) return;
                      signOut();
                    }}
                    title="Đăng xuất"
                    className="rounded-xl p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
                </div>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  title="Đăng nhập"
                  aria-label="Đăng nhập"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm transition hover:bg-indigo-700 sm:hidden"
                >
                  <LogIn className="h-4 w-4" />
                </Link>
                <Link
                  to="/login"
                  className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 sm:inline-flex"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Đăng nhập
                </Link>
              </>
            )}

            {isExamFocus && (
              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 xl:hidden dark:border-indigo-900/70 dark:bg-indigo-950/60 dark:text-indigo-300">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                Đang thi
              </span>
            )}
          </div>
        </div>
        {theme === 'girl_in_love' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -bottom-2 z-20 h-3 bg-repeat-x bg-top opacity-90 select-none"
            style={{
              backgroundImage: `url(${import.meta.env.BASE_URL}girl-in-love/footer-lace-top.webp)`,
              backgroundSize: 'auto 100%',
            }}
          />
        )}
      </header>

      {!isExamFocus && (
        <nav
          aria-label="Thanh điều hướng nhanh"
          style={{ paddingBottom: 'calc(0.625rem + env(safe-area-inset-bottom, 0px))' }}
          className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pt-1 sm:px-4 xl:hidden print:hidden"
        >
          <div
            ref={mobileMoreRef}
            className="hnue-mobile-liquid-dock pointer-events-auto relative mx-auto grid max-w-xl grid-cols-6 gap-0.5 rounded-2xl border p-1"
          >
            {primaryNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  {...getPrefetchHandlers(item.to)}
                  className={({ isActive }) =>
                    `hnue-spring-btn flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] leading-tight font-semibold sm:text-[11px] ${
                      isActive
                        ? 'hnue-dock-active-pill text-white'
                        : 'text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white'
                    }`
                  }
                >
                  <span className="relative inline-flex items-center justify-center">
                    <Icon className="h-4 w-4 shrink-0" />
                    {item.isLive && (
                      <span
                        title="Đấu Trường Live"
                        className="absolute -top-0.5 -right-1.5 h-2 w-2 animate-pulse rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900"
                      />
                    )}
                  </span>
                  <span className="max-w-full truncate whitespace-nowrap">{item.label}</span>
                </NavLink>
              );
            })}

            <div
              className="relative min-w-0"
              onMouseEnter={canHoverPointer ? openMobileMore : undefined}
              onMouseLeave={canHoverPointer ? scheduleCloseMobileMore : undefined}
            >
              {mobileMoreOpen && (
                <div
                  role="menu"
                  className="hnue-mobile-more-pop absolute right-0 bottom-full z-50 pb-2"
                >
                  <div className="hnue-liquid-popover w-64 rounded-2xl border p-1.5">
                    <div className="mb-1.5 border-b border-slate-200/70 px-2 pb-2 pt-1 dark:border-slate-700/70">
                      <div className="mb-1 text-[10px] font-bold tracking-wide text-slate-400 uppercase">
                        Không gian học tập
                      </div>
                      <StudyTrackSwitch variant="compact" />
                    </div>
                    {moreNavItems.map((m) => {
                      const MIcon = m.icon;
                      return (
                        <NavLink
                          key={m.to}
                          to={m.to}
                          role="menuitem"
                          {...getPrefetchHandlers(m.to)}
                          onClick={() => setMobileMoreOpen(false)}
                          className={({ isActive }) =>
                            `flex items-start gap-2.5 rounded-xl px-3 py-2.5 transition ${
                              isActive
                                ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200'
                                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                            }`
                          }
                        >
                          <MIcon className={`mt-0.5 h-4 w-4 shrink-0 ${m.iconCls}`} />
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold">{m.label}</div>
                            <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                              {m.desc}
                            </div>
                          </div>
                        </NavLink>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setMobileMoreOpen((v) => !v)}
                aria-expanded={mobileMoreOpen}
                aria-haspopup="menu"
                className={`hnue-spring-btn flex w-full min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] leading-tight font-semibold sm:text-[11px] ${
                  isMoreRouteActive || mobileMoreOpen
                    ? isMoreRouteActive
                      ? 'hnue-dock-active-pill text-white'
                      : 'bg-white/70 text-slate-900 dark:bg-white/12 dark:text-white'
                    : 'text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white'
                }`}
              >
                <MoreHorizontal className="h-4 w-4 shrink-0" />
                <span className="max-w-full truncate whitespace-nowrap">Thêm</span>
              </button>
            </div>
          </div>
        </nav>
      )}

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  );
};
