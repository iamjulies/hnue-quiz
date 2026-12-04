import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './lib/theme';
import { AuthProvider } from './lib/auth';
import { Navbar } from './components/Navbar';
import { HomePage } from './pages/HomePage';
import { CoursesPage } from './pages/CoursesPage';
import { NotesPage } from './pages/NotesPage';
import { CreateQuizPage } from './pages/CreateQuizPage';
import { QuizPage } from './pages/QuizPage';
import { DashboardPage } from './pages/DashboardPage';
import { AuthPage } from './pages/AuthPage';

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter basename="/hnue-quiz">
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
                <Route path="/login" element={<AuthPage />} />
                <Route path="*" element={<Navigate to="/homepage" replace />} />
              </Routes>
            </main>
            <footer className="border-t border-slate-200/80 bg-white py-6 text-center text-xs text-slate-500 dark:border-slate-800/80 dark:bg-slate-950 dark:text-slate-400">
              HNUE ChemQuiz — Nền tảng ôn thi miễn phí dành cho sinh viên Khoa Hóa học, Trường Đại học
              Sư phạm Hà Nội
            </footer>
          </div>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
