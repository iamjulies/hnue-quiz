import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './lib/theme';
import { AuthProvider } from './lib/auth';
import { QuizSessionProvider } from './lib/quizSession';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { HomePage } from './pages/HomePage';
import { CoursesPage } from './pages/CoursesPage';
import { NotesPage } from './pages/NotesPage';
import { CreateQuizPage } from './pages/CreateQuizPage';
import { QuizPage } from './pages/QuizPage';
import { DashboardPage } from './pages/DashboardPage';
import { PublicProfilePage } from './pages/PublicProfilePage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { AuthPage } from './pages/AuthPage';
import { DisclaimerPage } from './pages/DisclaimerPage';

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <QuizSessionProvider>
          <HashRouter>
            <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
              <Navbar />
              <main className="flex-1">
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/homepage" element={<HomePage />} />
                  <Route path="/courses" element={<CoursesPage />} />
                  <Route path="/courses/:courseId" element={<CoursesPage />} />
                  <Route path="/notes" element={<NotesPage />} />
                  <Route path="/create" element={<CreateQuizPage />} />
                  <Route path="/edit/:quizId" element={<CreateQuizPage />} />
                  <Route path="/quiz/:quizId" element={<QuizPage />} />
                  <Route path="/dashboard" element={<DashboardPage />} />
                  <Route path="/user/profile" element={<DashboardPage />} />
                  <Route path="/user/:userId" element={<PublicProfilePage />} />
                  <Route path="/leaderboard" element={<LeaderboardPage />} />
                  <Route path="/login" element={<AuthPage />} />
                  <Route path="/disclaimer" element={<DisclaimerPage />} />
                  <Route path="*" element={<Navigate to="/homepage" replace />} />
                </Routes>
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
