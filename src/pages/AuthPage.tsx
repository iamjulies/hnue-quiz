import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Lock,
  Mail,
  User,
  GraduationCap,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { FacultySelect } from '../components/FacultySelect';
import { LiquidSegmentedTabs } from '../components/LiquidSegmentedTabs';
import { SchoolSelect } from '../components/SchoolSelect';
import { useAuth } from '../lib/auth';
import { ENGLISH_SCHOOL_NAME, THPT_SCHOOL_NAME } from '../lib/courses';
import { validateDisplayName } from '../lib/profile';
import { setStudyTrack, useStudyTrack, type StudyTrack } from '../lib/studyTrack';
import { supabase } from '../lib/supabase';

const EMAIL_DOMAIN_TYPO_SUGGESTIONS: Record<string, string> = {
  'gamil.com': 'gmail.com',
  'gmial.com': 'gmail.com',
  'gnail.com': 'gmail.com',
  'gmai.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gmail.co': 'gmail.com',
  'yaho.com': 'yahoo.com',
  'hotmal.com': 'hotmail.com',
  'outlok.com': 'outlook.com',
  'hnue.edu.com': 'hnue.edu.vn',
};

const BLOCKED_TEST_EMAIL_DOMAINS = new Set([
  'test.com',
  'example.com',
  'mailinator.com',
  'tempmail.com',
  'yopmail.com',
]);

function validateOutboundEmail(rawEmail: string): {
  error: string | null;
  suggestedEmail?: string;
} {
  const trimmed = rawEmail.trim();
  const atParts = trimmed.split('@');
  if (atParts.length !== 2 || !atParts[0] || !atParts[1] || /\s/.test(trimmed)) {
    return { error: 'Địa chỉ email không đúng định dạng. Vui lòng kiểm tra lại.' };
  }
  const [localPart, rawDomain] = atParts;
  const domain = rawDomain.toLowerCase();
  if (!domain.includes('.') || domain.startsWith('.') || domain.endsWith('.')) {
    return { error: 'Tên miền email không hợp lệ. Vui lòng kiểm tra lại.' };
  }

  const suggestedDomain = EMAIL_DOMAIN_TYPO_SUGGESTIONS[domain];
  if (suggestedDomain) {
    return {
      error: `Email có vẻ sai chính tả, có phải bạn định nhập @${suggestedDomain}?`,
      suggestedEmail: `${localPart}@${suggestedDomain}`,
    };
  }

  if (BLOCKED_TEST_EMAIL_DOMAINS.has(domain)) {
    return {
      error:
        'Không hỗ trợ email thử nghiệm hoặc email ảo (tạm thời). Vui lòng dùng email thật hoặc Tiếp tục với Google.',
    };
  }

  return { error: null };
}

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
  if (lower.includes('provider is not enabled')) {
    return 'Đăng nhập Google chưa được kích hoạt trên hệ thống. Vui lòng thử lại sau hoặc dùng email.';
  }
  if (lower.includes('access_denied')) {
    return 'Bạn đã hủy hoặc từ chối cấp quyền đăng nhập Google.';
  }
  return message;
}

const GoogleIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
    />
  </svg>
);

interface AuthPageProps {
  initialMode?: 'login' | 'register' | 'forgot' | 'reset';
}

export const AuthPage: React.FC<AuthPageProps> = ({ initialMode = 'login' }) => {
  const { user, isPasswordRecovery, clearPasswordRecovery } = useAuth();
  const { brand } = useStudyTrack();
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [fullNameError, setFullNameError] = useState('');
  const [studyTrackChoice, setStudyTrackChoice] = useState<StudyTrack>('university');
  const [school, setSchool] = useState('');
  const [faculty, setFaculty] = useState('');
  const [studentClass, setStudentClass] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [suggestedEmail, setSuggestedEmail] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const isBusy = loading || googleLoading;

  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = (location.state as { from?: string } | null)?.from || '/homepage';

  useEffect(() => {
    if (initialMode === 'reset' || isPasswordRecovery) {
      setMode('reset');
      setError('');
      setSuggestedEmail(null);
    }
  }, [initialMode, isPasswordRecovery]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuggestedEmail(null);
    setNotice('');
    setFullNameError('');

    if (mode === 'register') {
      const nameErr = validateDisplayName(fullName);
      if (nameErr) {
        setFullNameError(nameErr);
        return;
      }
    }

    if (mode === 'register' || mode === 'forgot') {
      const emailCheck = validateOutboundEmail(email);
      if (emailCheck.error) {
        setError(emailCheck.error);
        setSuggestedEmail(emailCheck.suggestedEmail ?? null);
        return;
      }
    }

    setLoading(true);

    try {
      if (mode === 'forgot') {
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}reset-password`,
        });
        if (resetErr) throw resetErr;
        setNotice(
          'Đã gửi email khôi phục mật khẩu! Vui lòng kiểm tra hộp thư đến (kể cả mục Spam / Thư rác) và bấm vào liên kết để đặt lại mật khẩu mới.',
        );
      } else if (mode === 'reset') {
        if (password.length < 6) {
          setError('Mật khẩu mới phải có ít nhất 6 ký tự.');
          setLoading(false);
          return;
        }
        if (password !== confirmPassword) {
          setError('Xác nhận mật khẩu mới chưa khớp. Vui lòng kiểm tra lại.');
          setLoading(false);
          return;
        }
        const { error: updateErr } = await supabase.auth.updateUser({ password });
        if (updateErr) throw updateErr;
        clearPasswordRecovery();
        setNotice('Đặt lại mật khẩu thành công! Đang chuyển hướng...');
        window.setTimeout(() => {
          navigate(user ? '/homepage' : '/login', { replace: true });
        }, 1200);
      } else if (mode === 'login') {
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
            emailRedirectTo: `${window.location.origin}${import.meta.env.BASE_URL}homepage`,
          },
        });
        if (signUpErr) throw signUpErr;
        setStudyTrack(studyTrackChoice);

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

  const handleGoogleAuth = async () => {
    setError('');
    setNotice('');
    setGoogleLoading(true);
    try {
      const normalizedPath = redirectTo.startsWith('/') ? redirectTo.slice(1) : redirectTo;
      const oauthRedirectTo = `${window.location.origin}${import.meta.env.BASE_URL}${normalizedPath}`;
      const { error: oauthErr } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: oauthRedirectTo,
        },
      });
      if (oauthErr) throw oauthErr;
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Không thể kết nối đăng nhập Google.';
      setError(translateAuthError(rawMsg));
      setGoogleLoading(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-140px)] max-w-md items-center px-4 py-10">
      <div className="hnue-glass-surface hnue-spotlight-card w-full rounded-3xl border border-slate-200 bg-white/95 p-7 shadow-xl shadow-slate-200/40 dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-none">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 h-12 w-12 overflow-hidden rounded-2xl shadow-lg shadow-indigo-500/20 ring-1 ring-slate-200/70 dark:ring-slate-800">
            <img
              src={`${import.meta.env.BASE_URL}${brand.logoFile}`}
              alt={brand.name}
              className="h-full w-full object-cover"
            />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
            {mode === 'login'
              ? `Đăng nhập ${brand.name}`
              : mode === 'register'
                ? 'Tạo tài khoản mới'
                : mode === 'forgot'
                  ? 'Khôi phục mật khẩu'
                  : 'Đặt lại mật khẩu mới'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {mode === 'forgot'
              ? 'Nhập email tài khoản để nhận liên kết đặt lại mật khẩu'
              : mode === 'reset'
                ? `Nhập mật khẩu mới cho tài khoản ${brand.name} của bạn`
                : 'Lưu tiến độ thi thử, thống kê kết quả & chia sẻ bộ đề cùng bạn bè'}
          </p>
        </div>

        {(mode === 'login' || mode === 'register') && (
          <div className="mb-5">
            <div className="rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/75 via-white to-emerald-50/50 p-3 dark:border-indigo-900/60 dark:from-indigo-950/35 dark:via-slate-900 dark:to-emerald-950/20 love:border-pink-200 love:from-pink-50/80 love:via-white love:to-rose-50/60">
              <button
                type="button"
                onClick={handleGoogleAuth}
                disabled={isBusy}
                className="hnue-spring-btn flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 shadow-sm hover:border-indigo-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800/90 love:border-pink-200 love:bg-white love:text-rose-950 love:hover:bg-pink-50/70"
              >
                <GoogleIcon className="h-4 w-4 shrink-0" />
                <span>{googleLoading ? 'Đang chuyển hướng tới Google...' : 'Tiếp tục với Google'}</span>
              </button>
              <p className="mt-2 text-center text-[11px] font-medium text-emerald-700 dark:text-emerald-300 love:text-pink-700">
                Khuyên dùng — đăng nhập 1 chạm không cần xác minh email
              </p>
            </div>

            <div className="relative my-4 flex items-center">
              <div className="flex-1 border-t border-slate-200 dark:border-slate-800 love:border-pink-200/80" />
              <span className="px-3 text-xs font-medium text-slate-400 dark:text-slate-500 love:text-rose-400">
                Hoặc dùng email &amp; mật khẩu
              </span>
              <div className="flex-1 border-t border-slate-200 dark:border-slate-800 love:border-pink-200/80" />
            </div>

            <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setSuggestedEmail(null);
                  setNotice('');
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
                  setSuggestedEmail(null);
                  setNotice('');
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
          </div>
        )}

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <span className="block">{error}</span>
              {suggestedEmail && (
                <button
                  type="button"
                  onClick={() => {
                    setEmail(suggestedEmail);
                    setError('');
                    setSuggestedEmail(null);
                  }}
                  className="inline-flex items-center rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-indigo-700 shadow-2xs ring-1 ring-indigo-200 hover:bg-indigo-50 dark:bg-slate-900 dark:text-indigo-300 dark:ring-indigo-800"
                >
                  Đổi nhanh thành {suggestedEmail}
                </button>
              )}
            </div>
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
                <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Bạn đang ôn thi hệ nào?
                </label>
                <LiquidSegmentedTabs<StudyTrack>
                  variant="compact"
                  wrap
                  ariaLabel="Chọn hệ ôn thi khi đăng ký"
                  value={studyTrackChoice}
                  onChange={(next) => {
                    setStudyTrackChoice(next);
                    setStudyTrack(next);
                    if (next === 'thpt' && (!school.trim() || school === ENGLISH_SCHOOL_NAME)) {
                      setSchool(THPT_SCHOOL_NAME);
                    } else if (next === 'english' && (!school.trim() || school === THPT_SCHOOL_NAME)) {
                      setSchool(ENGLISH_SCHOOL_NAME);
                    } else if (next === 'university' && (school === THPT_SCHOOL_NAME || school === ENGLISH_SCHOOL_NAME)) {
                      setSchool('');
                    }
                  }}
                  items={[
                    { id: 'university', label: '🎓 Đại học / HNUE' },
                    {
                      id: 'thpt',
                      label: '🎒 Ôn thi THPTQG',
                      capsuleClassName:
                        'bg-gradient-to-r from-emerald-500 to-teal-500 shadow-emerald-500/20',
                    },
                    {
                      id: 'english',
                      label: '🌐 Tiếng Anh QT',
                      capsuleClassName:
                        'bg-gradient-to-r from-[#065F46] to-[#0F766E] shadow-emerald-600/20',
                    },
                  ]}
                />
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
                <FacultySelect
                  value={faculty}
                  onChange={setFaculty}
                  school={school}
                  showLeadingIcon
                />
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

          {mode !== 'reset' && (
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
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (suggestedEmail) setSuggestedEmail(null);
                  }}
                  placeholder="name@gmail.com hoặc sv@hnue.edu.vn"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                />
              </div>
            </div>
          )}

          {mode !== 'forgot' && (
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
                  {mode === 'reset' ? 'Mật khẩu mới (tối thiểu 6 ký tự)' : 'Mật khẩu (tối thiểu 6 ký tự)'}
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setError('');
                      setNotice('');
                    }}
                    className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Quên mật khẩu?
                  </button>
                )}
              </div>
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
          )}

          {mode === 'reset' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Xác nhận mật khẩu mới
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-10 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  aria-label={showConfirmPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  title={showConfirmPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-slate-400 transition hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isBusy}
            className="hnue-cta-gloss hnue-spring-btn w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-bold text-white shadow-md shadow-indigo-500/20 hover:bg-indigo-700 disabled:opacity-60"
          >
            {loading
              ? 'Đang xử lý...'
              : mode === 'login'
                ? 'Đăng nhập ngay'
                : mode === 'register'
                  ? 'Đăng ký tài khoản'
                  : mode === 'forgot'
                    ? 'Gửi link đặt lại mật khẩu'
                    : 'Cập nhật mật khẩu mới'}
          </button>

          {(mode === 'forgot' || mode === 'reset') && (
            <button
              type="button"
              onClick={() => {
                clearPasswordRecovery();
                setMode('login');
                setError('');
                setNotice('');
                if (location.pathname === '/reset-password') {
                  navigate('/login', { replace: true });
                }
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold text-slate-500 transition hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Quay lại đăng nhập
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
