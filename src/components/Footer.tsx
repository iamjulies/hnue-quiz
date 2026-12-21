import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { useTheme } from '../lib/theme';
import { InstallPwaButton } from './InstallPwaButton';
import { DonateModal } from './DonateModal';

const OTHER_PROJECTS = [
  { name: 'VirtualLab', url: 'https://iamjulies.github.io/virtuallab/' },
  { name: 'VocaFlow', url: 'https://iamjulies.github.io/VocaFlow/' },
  { name: 'GuitarGuider', url: 'https://iamjulies.github.io/GuitarGuider/' },
] as const;

export const Footer: React.FC = () => {
  const [donateOpen, setDonateOpen] = useState(false);
  const { theme } = useTheme();

  return (
    <footer className="border-t border-slate-200/80 bg-white text-slate-600 print:hidden dark:border-slate-800/80 dark:bg-slate-950 dark:text-slate-400">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <div className="grid gap-8 md:grid-cols-3">
          {/* Cột 1 — Giới thiệu */}
          <div className="space-y-3">
            <Link to="/homepage" className="inline-flex items-center gap-2.5">
              <div className="h-9 w-9 overflow-hidden rounded-xl shadow-sm ring-1 ring-slate-200/70 dark:ring-slate-800">
                <img
                  src={`${import.meta.env.BASE_URL}logo.jpg`}
                  alt="HNUE Quiz"
                  className="h-full w-full object-cover"
                />
              </div>
              <span className="text-base font-extrabold text-slate-900 dark:text-white">
                HNUE Quiz
              </span>
            </Link>
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              HNUE Quiz - Nền tảng ôn thi trắc nghiệm online miễn phí
            </p>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Công cụ hỗ trợ sinh viên tự ôn luyện, tải tài liệu để AI biên soạn đề thi thử, hiển
              thị chuẩn công thức Toán học (LaTeX) &amp; Hóa học (phương trình, công thức hóa học).
              Các bộ đề và giải thích trên hệ thống chỉ mang tính chất tham khảo phục vụ học tập.
            </p>
            <Link
              to="/disclaimer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 transition hover:underline dark:text-indigo-400"
            >
              Xem miễn trừ trách nhiệm →
            </Link>
          </div>

          {/* Cột 2 — Liên kết nhanh */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold tracking-wider text-slate-900 uppercase dark:text-white">
              Liên kết nhanh
            </h3>
            <ul className="space-y-2 text-xs">
              <li>
                <Link to="/homepage" className="hover:text-indigo-600 dark:hover:text-indigo-400">
                  Trang chủ
                </Link>
              </li>
              <li>
                <Link to="/courses" className="hover:text-indigo-600 dark:hover:text-indigo-400">
                  Kho đề thi & Học phần
                </Link>
              </li>
              <li>
                <Link to="/notes" className="hover:text-indigo-600 dark:hover:text-indigo-400">
                  Tóm tắt lý thuyết
                </Link>
              </li>
              <li>
                <Link to="/create" className="hover:text-indigo-600 dark:hover:text-indigo-400">
                  Soạn đề
                </Link>
              </li>
              <li>
                <Link to="/leaderboard" className="hover:text-indigo-600 dark:hover:text-indigo-400">
                  Bảng xếp hạng
                </Link>
              </li>
              <li>
                <Link to="/user/profile" className="hover:text-indigo-600 dark:hover:text-indigo-400">
                  Hồ sơ & Thống kê
                </Link>
              </li>
              <li>
                <Link to="/gpa" className="hover:text-indigo-600 dark:hover:text-indigo-400">
                  Tính điểm GPA (HNUE)
                </Link>
              </li>
              <li>
                <Link to="/about" className="hover:text-indigo-600 dark:hover:text-indigo-400">
                  Giới thiệu nền tảng
                </Link>
              </li>
              <li>
                <Link to="/privacy" className="hover:text-indigo-600 dark:hover:text-indigo-400">
                  Chính sách bảo mật
                </Link>
              </li>
              <li>
                <Link to="/contact" className="hover:text-indigo-600 dark:hover:text-indigo-400">
                  Liên hệ & Góp ý
                </Link>
              </li>
              <li>
                <Link to="/changelog" className="hover:text-indigo-600 dark:hover:text-indigo-400">
                  Nhật ký cập nhật
                </Link>
              </li>
              <li>
                <Link to="/disclaimer" className="hover:text-indigo-600 dark:hover:text-indigo-400">
                  Miễn trừ trách nhiệm
                </Link>
              </li>
            </ul>
          </div>

          {/* Cột 3 — Dự án & Cộng đồng */}
          <div className="min-w-0 space-y-3">
            <h3 className="text-xs font-bold tracking-wider text-slate-900 uppercase dark:text-white">
              Dự án & Cộng đồng
            </h3>
            <div className="space-y-3 text-xs leading-relaxed">
              <p>
                Mã nguồn mở được phát triển bởi{' '}
                <strong className="text-slate-800 dark:text-slate-200">@iamjulies</strong>.
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <InstallPwaButton variant="footer" />
                <a
                  href="https://github.com/iamjulies/hnue-quiz"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40 dark:hover:text-indigo-300"
                >
                  GitHub <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <a
                  href="https://www.facebook.com/iamjulies.artist"
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Liên hệ góp ý / báo lỗi nhanh qua Facebook"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-1.5 font-semibold text-blue-700 transition hover:bg-blue-100/80 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-950/70"
                >
                  Facebook (Góp ý / Báo lỗi) <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => setDonateOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-1.5 font-semibold text-amber-800 transition hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/70 love:border-pink-200 love:bg-pink-50 love:text-pink-700"
                >
                  🍜 Ủng hộ gói mì
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  Sản phẩm khác của @iamjulies
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {OTHER_PROJECTS.map((proj) => (
                    <a
                      key={proj.name}
                      href={proj.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-800 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300"
                    >
                      {proj.name}
                      <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                    </a>
                  ))}
                </div>
              </div>

              <p className="text-slate-500 dark:text-slate-400">
                Hỗ trợ khách làm bài thi thử và ôn tập miễn phí ngay mà không cần đăng nhập. Đăng
                nhập tài khoản để lưu lịch sử điểm số, ngân hàng câu sai và ghi danh bảng xếp hạng.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-8 border-t border-slate-200/80 pt-5 text-center text-xs text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
          {theme === 'sour' && (
            <p className="sour-diary-note mb-1.5 text-[13px] text-violet-700/85">
              {new Date().getMinutes() % 2 === 0
                ? 'golden years • do you have the guts to pass this exam?'
                : 'enjoy your youth • nhưng nhớ ôn đề nhé'}
            </p>
          )}
          {theme === 'guts' && (
            <p className="guts-diary-note mb-1.5 text-[13px] text-rose-300/90">
              {new Date().getMinutes() % 2 === 0
                ? 'you only come out at night • cú đêm hệ GUTS'
                : 'bad idea right? — đi ngủ khi chưa làm xong đề!'}
            </p>
          )}
          {theme === 'girl_in_love' && (
            <p className="love-diary-note mb-1.5 text-[13px] text-pink-600/85">
              pink moon • midnight study session — hanging upside down on a swing
            </p>
          )}
          {theme === 'z' && (
            <p className="mb-1.5 font-serif text-[13px] italic text-[#9d4e63]">
              Z · &apos;14 — sweet november • cứ thong thả ôn từng chương nhé
            </p>
          )}
          {theme === 'ctrl' && (
            <p className="mb-1.5 font-mono text-[12px] text-[#15803d]">
              Ctrl — 20 something • take control of your finals
            </p>
          )}
          {theme === 'sos' && (
            <p className="mb-1.5 font-mono text-[12px] text-sky-300/90">
              ... --- ... • vượt sóng đề thi cùng HNUE Quiz
            </p>
          )}
          {theme === 'christmas' && (
            <p className="mb-1.5 text-[12px] font-medium text-amber-200/95">
              ❄️ Giáng Sinh an lành • Chúc bạn ôn thi thật ấm áp và bứt phá mọi KTHP thật rực rỡ!
            </p>
          )}
          Copyright © 2026 HNUE Quiz • Phát triển bởi @iamjulies. All rights reserved. • build.{__BUILD_NUMBER__}
        </div>
      </div>

      <DonateModal open={donateOpen} onClose={() => setDonateOpen(false)} />
    </footer>
  );
};
