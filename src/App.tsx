import { Suspense, lazy, useEffect, type ComponentType } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from './lib/theme';
import { AuthProvider } from './lib/auth';
import { QuizSessionProvider } from './lib/quizSession';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { HomePage } from './pages/HomePage';
import { CoursesPage } from './pages/CoursesPage';
import { AuthPage } from './pages/AuthPage';

function lazyPage<T extends Record<string, unknown>, K extends keyof T>(
  loader: () => Promise<T>,
  exportName: K,
) {
  return lazy(async () => {
    const mod = await loader();
    return { default: mod[exportName] as ComponentType };
  });
}

const NotesPage = lazyPage(() => import('./pages/NotesPage'), 'NotesPage');
const CreateQuizPage = lazyPage(() => import('./pages/CreateQuizPage'), 'CreateQuizPage');
const QuizPage = lazyPage(() => import('./pages/QuizPage'), 'QuizPage');
const OmrScanPage = lazyPage(() => import('./pages/OmrScanPage'), 'OmrScanPage');
const DashboardPage = lazyPage(() => import('./pages/DashboardPage'), 'DashboardPage');
const PublicProfilePage = lazyPage(() => import('./pages/PublicProfilePage'), 'PublicProfilePage');
const LeaderboardPage = lazyPage(() => import('./pages/LeaderboardPage'), 'LeaderboardPage');
const DisclaimerPage = lazyPage(() => import('./pages/DisclaimerPage'), 'DisclaimerPage');

function PageFallback() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <div className="space-y-4">
        <div className="h-8 w-56 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
        <div className="h-44 animate-pulse rounded-3xl bg-slate-200/80 dark:bg-slate-800/70" />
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

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <QuizSessionProvider>
          <HashRouter>
            <ScrollToTop />
            <div className="flex min-h-screen flex-col overflow-x-clip bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
              <Navbar />
              <main className="flex-1">
                <Suspense fallback={<PageFallback />}>
                  <Routes>
                    <Route path="/" element={<HomePage />} />
                    <Route path="/homepage" element={<HomePage />} />
                    <Route path="/courses" element={<CoursesPage />} />
                    <Route path="/courses/:courseId" element={<CoursesPage />} />
                    <Route path="/notes" element={<NotesPage />} />
                    <Route path="/create" element={<CreateQuizPage />} />
                    <Route path="/edit/:quizId" element={<CreateQuizPage />} />
                    <Route path="/quiz/:quizId" element={<QuizPage />} />
                    <Route path="/omr" element={<OmrScanPage />} />
                    <Route path="/omr/:quizId" element={<OmrScanPage />} />
                    <Route path="/dashboard" element={<DashboardPage />} />
                    <Route path="/user/profile" element={<DashboardPage />} />
                    <Route path="/user/:userId" element={<PublicProfilePage />} />
                    <Route path="/leaderboard" element={<LeaderboardPage />} />
                    <Route path="/login" element={<AuthPage />} />
                    <Route path="/disclaimer" element={<DisclaimerPage />} />
                    <Route path="*" element={<Navigate to="/homepage" replace />} />
                  </Routes>
                </Suspense>
              </main>
              <Footer />
            </div>
          </HashRouter>
        </QuizSessionProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
