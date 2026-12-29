import React from 'react';
import { Link } from 'react-router-dom';
import { Wand2 } from 'lucide-react';

export const CreateQuizAuthGate: React.FC = () => {
  return (
    <div className="mx-auto max-w-xl px-4 py-16 text-center">
      <div className="rounded-3xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
        <Wand2 className="mx-auto mb-3 h-10 w-10 text-indigo-500" />
        <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
          Đăng nhập để tạo & lưu bộ đề online
        </h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          Tạo bộ đề từ PDF/Word/Text và nhận ngay link chia sẻ cho bạn bè cùng lớp làm
          chung.
        </p>
        <Link
          to="/login"
          state={{ from: '/create' }}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-indigo-700"
        >
          Đăng nhập ngay
        </Link>
      </div>
    </div>
  );
};
