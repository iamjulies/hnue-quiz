import { Component, Suspense, lazy, useEffect, useState, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import {
  Link,
  Navigate,
  Outlet,
  Route,
  RouterProvider,
  createBrowserRouter,
  createRoutesFromElements,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { AlertTriangle, ArrowUp, Home, Loader2, Megaphone, RotateCcw, X } from 'lucide-react';
import { ThemeProvider } from './lib/theme';
import { AuthProvider, useAuth } from './lib/auth';
import { isAdminEmail } from './lib/admin';
import {
  EMPTY_SITE_STATUS,
  SITE_STATUS_CHANGED_EVENT,
  fetchSiteStatus,
  updateSiteStatus,
  type SiteNoticeTone,
  type SiteStatusPayload,
} from './lib/siteStatus';
import { MaintenanceScreen } from './components/MaintenanceScreen';
import { PresenceProvider } from './lib/presence';
import { QuizSessionProvider, useQuizSession } from './lib/quizSession';
import { setPageMeta } from './lib/pageMeta';
import { routeLoaders, scheduleBackgroundPrefetch } from './lib/routePrefetch';
import { initGlobalSpotlight } from './lib/spotlight';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { FloatingFriendChat } from './components/FloatingFriendChat';
import { ChristmasOverlay } from './components/ChristmasOverlay';
import { PetalOverlay } from './components/PetalOverlay';
import { TetOverlay } from './components/TetOverlay';
import { HomePage } from './pages/HomePage';
import { CoursesPage } from './pages/CoursesPage';
import { AuthPage } from './pages/AuthPage';

const CHUNK_RELOAD_KEY = 'hnue-chunk-reloaded';

function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  return (
    name === 'ChunkLoadError' ||
    /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(
      msg,
    )
  );
}

function lazyPage<T extends Record<string, unknown>, K extends keyof T>(
  loader: () => Promise<T>,
  exportName: K,
) {
  return lazy(async () => {
    try {
      const mod = await loader();
      try {
        sessionStorage.removeItem(CHUNK_RELOAD_KEY);
      } catch {
        // ignore storage errors
      }
      return { default: mod[exportName] as ComponentType };
    } catch (err) {
      if (isChunkLoadError(err)) {
        let alreadyReloaded = false;
        try {
          alreadyReloaded = sessionStorage.getItem(CHUNK_RELOAD_KEY) === '1';
          if (!alreadyReloaded) {
            sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
          }
        } catch {
          // ignore storage errors in private mode
        }

        if (!alreadyReloaded) {
          window.location.reload();
          // Keep Suspense fallback visible while browser reloads
          return new Promise<never>(() => {});
        }
      }
      throw err;
    }
  });
}

interface RouteErrorBoundaryProps {
  resetKey: string;
  children: ReactNode;
}

interface RouteErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
}

class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, RouteErrorBoundaryState> {
  constructor(props: RouteErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, isChunkError: false };
  }

  static getDerivedStateFromError(error: unknown): RouteErrorBoundaryState {
    return {
      hasError: true,
      isChunkError: isChunkLoadError(error),
    };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[AppErrorBoundary] Lỗi tải trang hoặc runtime:', error, info);
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, isChunkError: false });
    }
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="mx-auto max-w-xl px-4 py-16 sm:px-6">
        <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
            {this.state.isChunkError
              ? 'Ứng dụng vừa có bản cập nhật mới'
              : 'Đã xảy ra sự cố khi hiển thị trang'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            {this.state.isChunkError
              ? 'Phiên bản cũ trong trình duyệt không còn khớp với bản build mới nhất. Hãy tải lại trang để cập nhật.'
              : 'Có lỗi ngoài ý muốn trong quá trình xử lý giao diện. Bạn có thể tải lại trang hoặc quay về trang chủ.'}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                try {
                  sessionStorage.removeItem(CHUNK_RELOAD_KEY);
                } catch {
                  // ignore
                }
                window.location.reload();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700"
            >
              <RotateCcw className="h-4 w-4" />
              Tải lại trang
            </button>
            <Link
              to="/"
              onClick={() => this.setState({ hasError: false, isChunkError: false })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Home className="h-4 w-4" />
              Về trang chủ
            </Link>
          </div>
        </div>
      </div>
    );
  }
}

const NotesPage = lazyPage(routeLoaders.notes, 'NotesPage');
const CreateQuizPage = lazyPage(routeLoaders.create, 'CreateQuizPage');
const QuizPage = lazyPage(routeLoaders.quiz, 'QuizPage');
const ArenaPage = lazyPage(routeLoaders.arena, 'ArenaPage');
const OmrScanPage = lazyPage(routeLoaders.omr, 'OmrScanPage');
const DashboardPage = lazyPage(routeLoaders.dashboard, 'DashboardPage');
const PublicProfilePage = lazyPage(routeLoaders.publicProfile, 'PublicProfilePage');
const LeaderboardPage = lazyPage(routeLoaders.leaderboard, 'LeaderboardPage');
const GpaCalculatorPage = lazyPage(routeLoaders.gpa, 'GpaCalculatorPage');
const DisclaimerPage = lazyPage(routeLoaders.disclaimer, 'DisclaimerPage');
const AboutPage = lazyPage(routeLoaders.about, 'AboutPage');
const PrivacyPage = lazyPage(routeLoaders.privacy, 'PrivacyPage');
const ContactPage = lazyPage(routeLoaders.contact, 'ContactPage');
const ChangelogPage = lazyPage(routeLoaders.changelog, 'ChangelogPage');
const AdminMetricsPage = lazy(() =>
  import('./pages/AdminMetricsPage').then((m) => ({ default: m.AdminMetricsPage })),
);
const AdminOrdersPage = lazy(() =>
  import('./pages/AdminOrdersPage').then((m) => ({ default: m.AdminOrdersPage })),
);

function AdminProtectedRoute({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <PageFallback />;
  if (!isAdminEmail(user?.email)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function PageFallback() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center px-4 py-16">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 shadow-xs dark:bg-indigo-950/60 dark:text-indigo-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
          Đang tải trang...
        </p>
      </div>
    </div>
  );
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [pathname]);
  return null;
}

function BackToTopButton({ isExamFocus }: { isExamFocus: boolean }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setVisible(window.scrollY > 400);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  if (!visible) return null;

  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      aria-label="Lên đầu trang"
      title="Lên đầu trang"
      className={`hnue-spring-btn hnue-pop-in fixed right-4 z-30 inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-slate-700 shadow-lg backdrop-blur-md hover:border-indigo-500 hover:bg-indigo-600 hover:text-white print:hidden dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-200 dark:hover:border-indigo-500 dark:hover:bg-indigo-600 ${
        !isExamFocus ? 'bottom-[5.25rem] xl:bottom-6' : 'bottom-6'
      }`}
    >
      <ArrowUp className="h-4 w-4" />
    </button>
  );
}

interface SiteNoticePayload {
  message: string;
  tone?: SiteNoticeTone;
  id?: string;
}

const DEFAULT_FALLBACK_NOTICE: SiteNoticePayload = {
  id: '2026-12-22',
  tone: 'emerald',
  message:
    'Web vừa chuyển sang máy chủ mới sau sự cố quá tải hôm qua — hiện mọi người vào học & làm đề lại bình thường rồi nha!',
};

const SITE_NOTICE_TONE_CLS: Record<
  SiteNoticeTone,
  { wrap: string; icon: string; close: string }
> = {
  emerald: {
    wrap: 'border-emerald-200/80 bg-emerald-50/90 text-emerald-950 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-100',
    icon: 'text-emerald-600 dark:text-emerald-400',
    close: 'text-emerald-700 hover:bg-emerald-200/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60',
  },
  amber: {
    wrap: 'border-amber-200/80 bg-amber-50/90 text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-100',
    icon: 'text-amber-600 dark:text-amber-400',
    close: 'text-amber-700 hover:bg-amber-200/60 dark:text-amber-300 dark:hover:bg-amber-900/60',
  },
  rose: {
    wrap: 'border-rose-200/80 bg-rose-50/90 text-rose-950 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-100',
    icon: 'text-rose-600 dark:text-rose-400',
    close: 'text-rose-700 hover:bg-rose-200/60 dark:text-rose-300 dark:hover:bg-rose-900/60',
  },
  indigo: {
    wrap: 'border-indigo-200/80 bg-indigo-50/90 text-indigo-950 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-100',
    icon: 'text-indigo-600 dark:text-indigo-400',
    close: 'text-indigo-700 hover:bg-indigo-200/60 dark:text-indigo-300 dark:hover:bg-indigo-900/60',
  },
};

function getNoticeStorageKey(notice: SiteNoticePayload): string {
  const raw = notice.id?.trim() || notice.message.trim();
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  return `hnue-notice-dismissed:${hash.toString(36)}`;
}

function SiteNoticeBanner({
  siteStatus,
  fetchFailed,
}: {
  siteStatus: SiteStatusPayload | null;
  fetchFailed: boolean;
}) {
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  let notice: SiteNoticePayload | null = null;
  if (fetchFailed) {
    notice = DEFAULT_FALLBACK_NOTICE;
  } else if (siteStatus && siteStatus.enabled && siteStatus.message.trim()) {
    notice = {
      message: siteStatus.message.trim(),
      tone:
        siteStatus.tone && siteStatus.tone in SITE_NOTICE_TONE_CLS
          ? siteStatus.tone
          : 'emerald',
      id: siteStatus.id,
    };
  }

  if (!notice) return null;

  const storageKey = getNoticeStorageKey(notice);
  let isAlreadyDismissed = dismissedKey === storageKey;
  if (!isAlreadyDismissed) {
    try {
      isAlreadyDismissed = window.localStorage.getItem(storageKey) === '1';
    } catch {
      // ignore storage errors
    }
  }
  if (isAlreadyDismissed) return null;

  const toneCls = SITE_NOTICE_TONE_CLS[notice.tone ?? 'emerald'];

  const handleDismiss = () => {
    setDismissedKey(storageKey);
    try {
      window.localStorage.setItem(storageKey, '1');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div className={`border-b px-3 py-2 text-xs sm:px-4 print:hidden ${toneCls.wrap}`}>
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Megaphone className={`h-3.5 w-3.5 shrink-0 ${toneCls.icon}`} />
          <p className="leading-relaxed">
            <span className="font-semibold">Thông báo:</span> {notice.message}
          </p>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Đóng thông báo"
          className={`shrink-0 rounded-md p-1 transition ${toneCls.close}`}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

function AppShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { isExamFocus } = useQuizSession();
  const { user, loading: authLoading, isPasswordRecovery } = useAuth();
  const [siteStatus, setSiteStatus] = useState<SiteStatusPayload | null>(null);
  const [siteStatusFetchFailed, setSiteStatusFetchFailed] = useState(false);
  const [togglingMaintenance, setTogglingMaintenance] = useState(false);

  const isAdmin = isAdminEmail(user?.email);
  const isLoginRoute = pathname === '/login' || pathname.startsWith('/reset-password');
  const isMaintenanceActive = Boolean(siteStatus?.maintenance);

  useEffect(() => {
    let active = true;
    void fetchSiteStatus().then(({ ok, status }) => {
      if (!active) return;
      setSiteStatusFetchFailed(!ok);
      setSiteStatus(ok ? status : { ...EMPTY_SITE_STATUS });
    });

    const handleStatusChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<SiteStatusPayload>).detail;
      if (detail) {
        setSiteStatusFetchFailed(false);
        setSiteStatus(detail);
      }
    };
    window.addEventListener(SITE_STATUS_CHANGED_EVENT, handleStatusChanged);
    return () => {
      active = false;
      window.removeEventListener(SITE_STATUS_CHANGED_EVENT, handleStatusChanged);
    };
  }, []);

  const handleRecheckSiteStatus = async (): Promise<boolean> => {
    const { ok, status } = await fetchSiteStatus({ bypassCache: true });
    setSiteStatusFetchFailed(!ok);
    setSiteStatus(ok ? status : { ...EMPTY_SITE_STATUS });
    return Boolean(ok && status.maintenance);
  };

  const handleAdminTurnOffMaintenance = async () => {
    if (togglingMaintenance) return;
    setTogglingMaintenance(true);
    try {
      await updateSiteStatus({ maintenance: false });
    } catch {
      // AdminMetricsPage provides detailed error modal if session expired
    } finally {
      setTogglingMaintenance(false);
    }
  };

  useEffect(() => {
    if (isPasswordRecovery && pathname !== '/reset-password') {
      navigate('/reset-password', { replace: true });
    }
  }, [isPasswordRecovery, navigate, pathname]);

  useEffect(() => {
    return scheduleBackgroundPrefetch();
  }, []);

  useEffect(() => {
    return initGlobalSpotlight();
  }, []);

  useEffect(() => {
    const ROUTE_META: Array<[string, string, string]> = [
      ['/courses', 'Kho học phần & Đề thi - HNUE Quiz', 'Khám phá kho học phần và đề thi trắc nghiệm 3 dạng chuẩn THPT 2025–2026 miễn phí trên HNUE Quiz.'],
      ['/notes', 'Tóm tắt Lý thuyết - HNUE Quiz', 'Kho tóm tắt lý thuyết học phần trình bày chuẩn công thức Toán LaTeX và Hóa học trên HNUE Quiz.'],
      ['/create', 'Soạn đề thi AI & Thủ công - HNUE Quiz', 'Tạo đề thi trắc nghiệm từ PDF, Word hoặc văn bản thô bằng AI và trình soạn JSON.'],
      ['/edit', 'Chỉnh sửa bộ đề - HNUE Quiz', 'Chỉnh sửa câu hỏi, đáp án và cấu hình bộ đề trên HNUE Quiz.'],
      ['/omr', 'Quét & Chấm phiếu OMR - HNUE Quiz', 'Chấm phiếu trả lời trắc nghiệm OMR trực tiếp bằng camera điện thoại hoặc ảnh chụp.'],
      ['/leaderboard', 'Bảng xếp hạng - HNUE Quiz', 'Bảng vàng vinh danh thành tích ôn thi trắc nghiệm trên HNUE Quiz.'],
      ['/dashboard', 'Hồ sơ & Thống kê học tập - HNUE Quiz', 'Theo dõi tiến độ, lịch sử làm bài, ngân hàng câu sai và câu hỏi học thuộc.'],
      ['/user/profile', 'Hồ sơ & Thống kê học tập - HNUE Quiz', 'Theo dõi tiến độ, lịch sử làm bài, ngân hàng câu sai và câu hỏi học thuộc.'],
      ['/about', 'Giới thiệu HNUE Quiz - Nền tảng ôn thi cộng đồng', 'Tìm hiểu về dự án phi lợi nhuận HNUE Quiz của @iamjulies, các công cụ học tập và câu hỏi thường gặp.'],
      ['/privacy', 'Chính sách bảo mật - HNUE Quiz', 'Thông tin minh bạch về bảo mật dữ liệu Supabase, localStorage, ảnh chụp OMR và quảng cáo Google AdSense.'],
      ['/contact', 'Liên hệ & Góp ý - HNUE Quiz', 'Kênh liên hệ hỗ trợ, báo lỗi câu hỏi và đóng góp đề thi cho cộng đồng HNUE Quiz.'],
      ['/changelog', 'Nhật ký cập nhật - HNUE Quiz', 'Theo dõi các tính năng mới, nâng cấp hiệu năng và cải tiến giao diện mới nhất trên HNUE Quiz.'],
      ['/disclaimer', 'Miễn trừ trách nhiệm - HNUE Quiz', 'Thông tin phạm vi hoạt động, nguồn gốc học liệu và miễn trừ trách nhiệm của HNUE Quiz.'],
      ['/login', 'Đăng nhập & Đăng ký - HNUE Quiz', 'Đăng nhập tài khoản HNUE Quiz để đồng bộ tiến độ ôn thi và ghi danh Bảng xếp hạng.'],
    ];
    const matched = ROUTE_META.find(([prefix]) => pathname.startsWith(prefix));
    if (matched) {
      setPageMeta(matched[1], matched[2], { pathname });
    } else {
      setPageMeta(undefined, undefined, { pathname });
    }
  }, [pathname]);

  if (isMaintenanceActive && !isLoginRoute && authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <PageFallback />
      </div>
    );
  }

  if (isMaintenanceActive && !isAdmin && !isLoginRoute) {
    return (
      <>
        <ScrollToTop />
        <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
          <MaintenanceScreen
            siteStatus={siteStatus ?? EMPTY_SITE_STATUS}
            onRecheck={handleRecheckSiteStatus}
          />
        </div>
      </>
    );
  }

  return (
    <>
      <ScrollToTop />
      <div
        className={`flex min-h-screen flex-col overflow-x-clip bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 ${
          !isExamFocus ? 'pb-24 xl:pb-0 print:pb-0' : ''
        }`}
      >
        {isMaintenanceActive && isAdmin && (
          <div className="sticky top-0 z-50 border-b border-amber-600/30 bg-gradient-to-r from-amber-500 via-amber-400 to-orange-400 px-3 py-2 text-xs font-bold text-slate-950 shadow-sm print:hidden sm:px-4">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>⚠️ Web đang ở chế độ BẢO TRÌ (chỉ Admin xem được)</span>
              </div>
              <div className="flex items-center gap-2">
                {pathname !== '/admin/metrics' && (
                  <Link
                    to="/admin/metrics"
                    className="rounded-lg bg-slate-950/15 px-2.5 py-1 text-[11px] font-extrabold text-slate-950 transition hover:bg-slate-950/25"
                  >
                    Về Metrics Admin
                  </Link>
                )}
                <button
                  type="button"
                  disabled={togglingMaintenance}
                  onClick={() => void handleAdminTurnOffMaintenance()}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-extrabold text-white shadow-xs transition hover:bg-emerald-800 disabled:opacity-60"
                >
                  {togglingMaintenance ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                  Tắt bảo trì ngay
                </button>
              </div>
            </div>
          </div>
        )}
        <Navbar />
        {!isExamFocus && (
          <SiteNoticeBanner siteStatus={siteStatus} fetchFailed={siteStatusFetchFailed} />
        )}
        <main className="flex-1">
          <RouteErrorBoundary resetKey={pathname}>
            <Suspense fallback={<PageFallback />}>
              <Outlet />
            </Suspense>
          </RouteErrorBoundary>
        </main>
        <Footer />
        <FloatingFriendChat isExamFocus={isExamFocus} />
        <ChristmasOverlay />
        <TetOverlay />
        <PetalOverlay />
        <BackToTopButton isExamFocus={isExamFocus} />
      </div>
    </>
  );
}

function RouterRootLayout() {
  return (
    <PresenceProvider>
      <AppShell />
    </PresenceProvider>
  );
}

const appRouter = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<RouterRootLayout />}>
      <Route path="/" element={<HomePage />} />
      <Route path="/homepage" element={<HomePage />} />
      <Route path="/courses" element={<CoursesPage />} />
      <Route path="/courses/:courseId" element={<CoursesPage />} />
      <Route path="/collection/:collectionId" element={<CoursesPage />} />
      <Route path="/notes" element={<Navigate to="/courses?tab=notes" replace />} />
      <Route path="/notes/:noteId" element={<NotesPage />} />
      <Route path="/create" element={<CreateQuizPage />} />
      <Route path="/edit/:quizId" element={<CreateQuizPage />} />
      <Route path="/quiz/:quizId" element={<QuizPage />} />
      <Route path="/arena" element={<ArenaPage />} />
      <Route path="/arena/:code" element={<ArenaPage />} />
      <Route path="/omr" element={<OmrScanPage />} />
      <Route path="/omr/:quizId" element={<OmrScanPage />} />
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/user/profile" element={<DashboardPage />} />
      <Route path="/user/:userId" element={<PublicProfilePage />} />
      <Route path="/leaderboard" element={<LeaderboardPage />} />
      <Route path="/gpa" element={<GpaCalculatorPage />} />
      <Route path="/login" element={<AuthPage />} />
      <Route path="/reset-password" element={<AuthPage initialMode="reset" />} />
      <Route path="/about" element={<AboutPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/contact" element={<ContactPage />} />
      <Route path="/changelog" element={<ChangelogPage />} />
      <Route path="/disclaimer" element={<DisclaimerPage />} />
      <Route
        path="/admin/metrics"
        element={
          <AdminProtectedRoute>
            <AdminMetricsPage />
          </AdminProtectedRoute>
        }
      />
      <Route
        path="/admin/orders"
        element={
          <AdminProtectedRoute>
            <AdminOrdersPage />
          </AdminProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/homepage" replace />} />
    </Route>,
  ),
  { basename: import.meta.env.BASE_URL },
);

export function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <QuizSessionProvider>
          <RouterProvider router={appRouter} />
        </QuizSessionProvider>
      </ThemeProvider>
    </AuthProvider>
  );
}

export default App;
