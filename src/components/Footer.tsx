import React from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';

export const Footer: React.FC = () => {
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
              thị chuẩn công thức Toán học (LaTeX) & Hóa học (<code className="text-indigo-600 dark:text-indigo-400">\ce&#123;...&#125;</code>).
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
                <Link to="/disclaimer" className="hover:text-indigo-600 dark:hover:text-indigo-400">
                  Miễn trừ trách nhiệm
                </Link>
              </li>
            </ul>
          </div>

          {/* Cột 3 — Dự án & Cộng đồng */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold tracking-wider text-slate-900 uppercase dark:text-white">
              Dự án & Cộng đồng
            </h3>
            <div className="space-y-2 text-xs leading-relaxed">
              <p>
                Mã nguồn mở được phát triển bởi{' '}
                <strong className="text-slate-800 dark:text-slate-200">@iamjulies</strong>.
              </p>
              <a
                href="https://github.com/iamjulies/hnue-quiz"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                github.com/iamjulies/hnue-quiz <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <p className="text-slate-500 dark:text-slate-400">
                Hỗ trợ khách làm bài thi thử và ôn tập miễn phí ngay mà không cần đăng nhập. Đăng
                nhập tài khoản để lưu lịch sử điểm số, ngân hàng câu sai và ghi danh bảng xếp hạng.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-8 border-t border-slate-200/80 pt-5 text-center text-xs text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
          Copyright © 2026 HNUE Quiz • Phát triển bởi @iamjulies. All rights reserved. • build.{__BUILD_NUMBER__}
        </div>
      </div>
    </footer>
  );
};
