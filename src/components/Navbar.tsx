import React, { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  FlaskConical,
  Hash,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Moon,
  PlusCircle,
  ScanLine,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Trophy,
  X,
} from 'lucide-react';
import { useTheme } from '../lib/theme';
import { useAuth } from '../lib/auth';
import { useQuizSession } from '../lib/quizSession';
import { supabase } from '../lib/supabase';
import { NotificationBell } from './NotificationBell';
import { SettingsModal } from './SettingsModal';
import { UserAvatar } from './UserAvatar';

export const Navbar: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const { user, profile, signOut } = useAuth();
  const { isExamFocus } = useQuizSession();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shareCode, setShareCode] = useState('');
  const [codeError, setCodeError] = useState('');

  useEffect(() => {
    if (isExamFocus) {
      setMobileOpen(false);
    }
  }, [isExamFocus]);

  const confirmLeaveExam = (): boolean => {
    if (!isExamFocus) return true;
    return window.confirm('Bài thi đang chạy (đã lưu nháp). Bạn muốn tạm rời khỏi bài thi?');
  };

  const handleGuardedLinkClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!confirmLeaveExam()) {
      e.preventDefault();
      return;
    }
    setMobileOpen(false);
  };

  const handleJoinCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = shareCode.trim().toUpperCase();
    if (!clean) return;
    setCodeError('');

    const { data } = await supabase
      .from('quizzes')
      .select('id')
      .eq('share_code', clean)
      .maybeSingle();

    if (data?.id) {
      setShareCode('');
      setMobileOpen(false);
      navigate(`/quiz/${data.id}`);
    } else {
      setCodeError('Không tìm thấy mã đề');
      setTimeout(() => setCodeError(''), 2500);
    }
  };

  const navItems = [
    { to: '/homepage', label: 'Trang chủ', icon: FlaskConical },
    { to: '/courses', label: 'Kho đề', icon: BookOpen },
    { to: '/notes', label: 'Lý thuyết', icon: Sparkles },
    { to: '/create', label: 'Soạn đề', icon: PlusCircle },
    { to: '/omr', label: 'Chấm OMR', icon: ScanLine },
    { to: '/leaderboard', label: 'Xếp hạng', icon: Trophy },
  ];

  const displayName = profile?.full_name?.trim() || user?.email?.split('@')[0] || 'Thành viên';

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-md print:hidden dark:border-slate-800/80 dark:bg-slate-950/90">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-6">
          <Link
            to="/homepage"
            onClick={handleGuardedLinkClick}
            className="flex min-w-0 items-center gap-2 sm:shrink-0 sm:gap-2.5"
          >
            <div className="h-8 w-8 shrink-0 overflow-hidden rounded-xl shadow-md shadow-indigo-500/20 ring-1 ring-slate-200/70 sm:h-10 sm:w-10 dark:ring-slate-800">
              <img
                src={`${import.meta.env.BASE_URL}logo.jpg`}
                alt="HNUE Quiz"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-extrabold tracking-tight text-slate-900 sm:text-base dark:text-white">
                  HNUE Quiz
                </span>
                <span className="hidden rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 sm:inline-block dark:bg-emerald-950 dark:text-emerald-300">
                  FREE
                </span>
              </div>
              <p className="hidden text-[11px] font-medium text-slate-500 sm:block dark:text-slate-400">
                Ôn thi trắc nghiệm • ĐHSP Hà Nội
              </p>
            </div>
          </Link>

          {isExamFocus ? (
            <div className="hidden items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50/90 px-4 py-1.5 text-xs font-semibold text-indigo-700 xl:inline-flex dark:border-indigo-900/70 dark:bg-indigo-950/60 dark:text-indigo-300">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Chế độ tập trung • Đang làm bài thi thử</span>
            </div>
          ) : (
            <nav className="hidden items-center gap-1 xl:flex">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      `inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-sm font-semibold transition ${
                        isActive
                          ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-900 dark:hover:text-white'
                      }`
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="whitespace-nowrap">{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
          )}

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            {!isExamFocus && (
              <form onSubmit={handleJoinCode} className="relative hidden xl:block">
                <Hash className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={shareCode}
                  onChange={(e) => setShareCode(e.target.value)}
                  placeholder="Mã đề..."
                  className="w-24 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-2.5 pl-7 text-xs font-medium text-slate-900 uppercase outline-none transition-all focus:w-32 focus:border-indigo-500 focus:bg-white dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:focus:bg-slate-950"
                />
                {codeError && (
                  <span className="absolute top-full right-0 mt-1 rounded-lg bg-rose-600 px-2 py-1 text-[11px] text-white shadow">
                    {codeError}
                  </span>
                )}
              </form>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
              className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:bg-slate-100 sm:p-2 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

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
              <div className="hidden items-center gap-1.5 sm:flex">
                <Link
                  to="/user/profile"
                  onClick={handleGuardedLinkClick}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50 py-1 pr-3 pl-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <UserAvatar src={profile?.avatar_url} name={displayName} size="sm" />
                  <span className="max-w-[115px] truncate">{displayName}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    if (!confirmLeaveExam()) return;
                    signOut();
                  }}
                  title="Đăng xuất"
                  className="rounded-xl p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <Link
                to="/login"
                onClick={handleGuardedLinkClick}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 sm:gap-1.5 sm:px-3.5 sm:py-2"
              >
                <LogIn className="h-3.5 w-3.5" />
                Đăng nhập
              </Link>
            )}

            {isExamFocus ? (
              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 xl:hidden dark:border-indigo-900/70 dark:bg-indigo-950/60 dark:text-indigo-300">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                Đang thi
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setMobileOpen((o) => !o)}
                className="rounded-xl border border-slate-200 p-1.5 text-slate-600 sm:p-2 xl:hidden dark:border-slate-800 dark:text-slate-300"
              >
                {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            )}
          </div>
        </div>

        {mobileOpen && !isExamFocus && (
          <div className="border-t border-slate-200 bg-white px-4 py-3 xl:hidden dark:border-slate-800 dark:bg-slate-950">
            {user && (
              <Link
                to="/user/profile"
                onClick={() => setMobileOpen(false)}
                className="mb-3 flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900"
              >
                <UserAvatar src={profile?.avatar_url} name={displayName} size="md" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-slate-900 dark:text-white">
                    {displayName}
                  </div>
                  <div className="truncate text-xs text-slate-500">{user.email}</div>
                </div>
              </Link>
            )}

            <form onSubmit={handleJoinCode} className="mb-3 flex gap-2">
              <input
                type="text"
                value={shareCode}
                onChange={(e) => setShareCode(e.target.value)}
                placeholder="Nhập mã đề (VD: CHEM01)"
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 uppercase outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="shrink-0 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
              >
                Vào thi
              </button>
            </form>
            <div className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium ${
                        isActive
                          ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                          : 'text-slate-700 dark:text-slate-300'
                      }`
                    }
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </NavLink>
                );
              })}
              <NavLink
                to="/user/profile"
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium ${
                    isActive
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'text-slate-700 dark:text-slate-300'
                  }`
                }
              >
                <LayoutDashboard className="h-4 w-4" />
                Hồ sơ & Thống kê
              </NavLink>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  setSettingsOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900"
              >
                <Settings className="h-4 w-4" />
                Cài đặt & Gemini API Key
              </button>
              {user && (
                <button
                  type="button"
                  onClick={() => {
                    signOut();
                    setMobileOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-rose-600 dark:text-rose-400"
                >
                  <LogOut className="h-4 w-4" />
                  Đăng xuất ({displayName})
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  );
};
