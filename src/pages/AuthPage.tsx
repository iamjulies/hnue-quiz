import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Lock,
  Mail,
  User,
  BookOpen,
  GraduationCap,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { SchoolSelect } from '../components/SchoolSelect';
import { validateDisplayName } from '../lib/profile';
import { supabase } from '../lib/supabase';

function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'Email này đã được đăng ký trước đó. Hãy chuyển sang tab Đăng nhập.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Tài khoản chưa xác nhận email. Vui lòng kiểm tra hộp thư (kể cả Spam) để kích hoạt.';
  }
  if (lower.includes('password should be at least 6 characters')) {
    return 'Mật khẩu phải có ít nhất 6 ký tự.';
  }
  if (lower.includes('email rate limit exceeded') || lower.includes('rate limit')) {
    return 'Bạn thao tác quá nhanh hoặc vượt quá giới hạn gửi email. Vui lòng thử lại sau vài phút.';
  }
  if (lower.includes('invalid format') || lower.includes('unable to validate email')) {
    return 'Địa chỉ email không đúng định dạng.';
  }
  return message;
}

export const AuthPage: React.FC = () => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [fullNameError, setFullNameError] = useState('');
  const [school, setSchool] = useState('');
  const [faculty, setFaculty] = useState('');
  const [studentClass, setStudentClass] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = (location.state as { from?: string } | null)?.from || '/homepage';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setFullNameError('');

    if (mode === 'register') {
      const nameErr = validateDisplayName(fullName);
      if (nameErr) {
        setFullNameError(nameErr);
        return;
      }
    }

    setLoading(true);

    try {
      if (mode === 'login') {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInErr) throw signInErr;
        navigate(redirectTo, { replace: true });
      } else {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim() || email.split('@')[0] || 'Thành viên',
              school: school.trim(),
              faculty: faculty.trim(),
              student_class: studentClass.trim(),
            },
            emailRedirectTo: `${window.location.origin}/hnue-quiz/#/homepage`,
          },
        });
        if (signUpErr) throw signUpErr;

        if (data.session) {
          navigate(redirectTo, { replace: true });
        } else {
          setNotice(
            'Đăng ký thành công! Vui lòng kiểm tra hộp thư email để xác nhận tài khoản rồi đăng nhập.',
          );
          setMode('login');
        }
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Có lỗi xảy ra khi xác thực.';
      setError(translateAuthError(rawMsg));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-140px)] max-w-md items-center px-4 py-10">
      <div className="w-full rounded-3xl border border-slate-200 bg-white p-7 shadow-xl shadow-slate-200/40 dark:border-slate-800 dark:bg-slate-900 dark:shadow-none">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 h-12 w-12 overflow-hidden rounded-2xl shadow-lg shadow-indigo-500/20 ring-1 ring-slate-200/70 dark:ring-slate-800">
            <img
              src={`${import.meta.env.BASE_URL}logo.jpg`}
              alt="HNUE Quiz"
              className="h-full w-full object-cover"
            />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
            {mode === 'login' ? 'Đăng nhập HNUE Quiz' : 'Tạo tài khoản mới'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Lưu tiến độ thi thử, thống kê kết quả & chia sẻ bộ đề cùng bạn bè
          </p>
        </div>

        <div className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
              setFullNameError('');
            }}
            className={`rounded-lg py-2 text-sm font-semibold transition ${
              mode === 'login'
                ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-950 dark:text-indigo-400'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
              setFullNameError('');
            }}
            className={`rounded-lg py-2 text-sm font-semibold transition ${
              mode === 'register'
                ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-950 dark:text-indigo-400'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Đăng ký mới
          </button>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="mb-4 flex items-start gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Họ và tên
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (fullNameError) setFullNameError('');
                    }}
                    placeholder="Nguyễn Văn A"
                    className={`w-full rounded-xl border bg-slate-50 py-2.5 pr-3 pl-9 text-sm text-slate-900 outline-none focus:bg-white dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 ${
                      fullNameError
                        ? 'border-rose-400 focus:border-rose-500 dark:border-rose-500'
                        : 'border-slate-300 focus:border-indigo-500 dark:border-slate-700'
                    }`}
                  />
                </div>
                {fullNameError && (
                  <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                    {fullNameError}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Trường / Đơn vị (tùy chọn)
                </label>
                <SchoolSelect value={school} onChange={setSchool} showLeadingIcon />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Khoa / Ngành (tùy chọn)
                </label>
                <div className="relative">
                  <BookOpen className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={faculty}
                    onChange={(e) => setFaculty(e.target.value)}
                    placeholder="VD: Khoa Hóa học"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Lớp / Khóa (tùy chọn)
                </label>
                <div className="relative">
                  <GraduationCap className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={studentClass}
                    onChange={(e) => setStudentClass(e.target.value)}
                    placeholder="VD: K76K"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                  />
                </div>
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@example.com"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Mật khẩu (tối thiểu 6 ký tự)
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-10 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-slate-400 transition hover:text-slate-700 dark:hover:text-slate-200"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-bold text-white shadow-md shadow-indigo-500/20 transition hover:bg-indigo-700 disabled:opacity-60"
          >
            {loading
              ? 'Đang xử lý...'
              : mode === 'login'
                ? 'Đăng nhập ngay'
                : 'Đăng ký tài khoản'}
          </button>
        </form>
      </div>
    </div>
  );
};
