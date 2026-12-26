import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Bot,
  Database,
  FileWarning,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { InfoPagesNav } from '../components/InfoPagesNav';

export const DisclaimerPage: React.FC = () => {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div>
        <Link
          to="/homepage"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Quay về trang chủ
        </Link>
      </div>

      {/* Header Banner */}
      <section className="rounded-3xl border border-slate-200 bg-gradient-to-br from-indigo-600 via-blue-700 to-emerald-600 p-6 text-white shadow-lg sm:p-8 dark:border-slate-800">
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold backdrop-blur-xs">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-300" /> Thông tin minh bạch & Pháp lý dự án
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
          Miễn Trừ Trách Nhiệm
        </h1>
        <p className="mt-2 max-w-2xl text-xs leading-relaxed text-blue-100 sm:text-sm">
          Tài liệu giải thích rõ phạm vi hoạt động, nguồn gốc học liệu, trách nhiệm sử dụng và cách
          vận hành dữ liệu của nền tảng cộng đồng phi lợi nhuận <strong>HNUE Quiz</strong> (phát
          triển bởi <strong>@iamjulies</strong>).
        </p>
      </section>

      {/* Main Content Sections */}
      <div className="space-y-5">
        {/* Section I */}
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              I. Phạm vi & Bản chất nền tảng
            </h2>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              <strong>HNUE Quiz</strong> là công cụ web hỗ trợ tự ôn luyện trắc nghiệm miễn phí,
              phi lợi nhuận và mã nguồn mở do cá nhân <strong>@iamjulies</strong> xây dựng phục vụ
              cộng đồng sinh viên học tập.
            </p>
            <p>
              Nền tảng này <strong>không phải</strong> cổng thông tin, hệ thống khảo thí hay dịch vụ
              chính thức của <strong>Trường Đại học Sư phạm Hà Nội (HNUE)</strong> hoặc bất kỳ khoa,
              viện hay cơ sở giáo dục nào. HNUE Quiz không đại diện phát ngôn và không cấp văn bằng,
              chứng chỉ hay xác nhận kết quả học tập có giá trị pháp lý.
            </p>
          </div>
        </section>

        {/* Section II */}
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
              <BookOpen className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              II. Nội dung chỉ mang tính tham khảo
            </h2>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              Toàn bộ ngân hàng câu hỏi, đáp án gợi ý, phần giải thích chi tiết và các bài tóm tắt
              lý thuyết trên HNUE Quiz chỉ phục vụ mục đích tham khảo, tự kiểm tra kiến thức trong
              quá trình học tập.
            </p>
            <p>
              Các nội dung này <strong>không thay thế</strong> giáo trình, bài giảng, slide hay đề
              cương học phần chính thức do giảng viên và nhà trường ban hành. Nếu phát sinh bất kỳ
              khác biệt nào về khái niệm, số liệu, quy ước hoặc phương án trả lời,{' '}
              <strong>tài liệu chính thống của giảng viên và nhà trường là căn cứ duy nhất</strong>.
            </p>
          </div>
        </section>

        {/* Section III */}
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
              <FileWarning className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              III. Nguồn gốc nội dung (Người dùng & AI)
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="mb-2 flex items-center gap-2 text-xs font-extrabold tracking-wide text-slate-900 uppercase dark:text-white">
                <Users className="h-4 w-4 text-indigo-500" />
                Nội dung do người dùng đăng
              </div>
              <p className="text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
                Người tạo bộ đề hoặc bài tóm tắt tự chịu trách nhiệm hoàn toàn về tính chính xác
                chuyên môn, quyền sử dụng / bản quyền tài liệu đính kèm và việc tuân thủ pháp luật.
                Nghiêm cấm đăng tải tài liệu mật, đề thi bảo mật chưa được phép công bố hoặc nội dung
                vi phạm quy định.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="mb-2 flex items-center gap-2 text-xs font-extrabold tracking-wide text-slate-900 uppercase dark:text-white">
                <Bot className="h-4 w-4 text-emerald-500" />
                Nội dung có hỗ trợ AI (Gemini)
              </div>
              <p className="text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
                Câu hỏi, phương án nhiễu, giải thích hoặc bản tóm tắt có sự hỗ trợ của AI tạo sinh
                có thể phát sinh sai sót học thuật hoặc nhầm lẫn chi tiết. Người học cần chủ động
                đối chiếu lại với giáo trình gốc và bấm nút <strong>Báo lỗi</strong> ngay trong bài
                thi để tác giả rà soát, chỉnh sửa kịp thời.
              </p>
            </div>
          </div>
        </section>

        {/* Section IV */}
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <Database className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              IV. Dữ liệu & Vận hành
            </h2>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              <strong>Bảo mật Gemini API Key cá nhân:</strong> Khi người dùng nhập API Key cá nhân
              trong mục Cài đặt để chạy trực tiếp với Google Gemini, khóa này chỉ được lưu cục bộ
              trên trình duyệt của chính bạn (<code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-800">localStorage</code>)
              và hoàn toàn không được lưu trữ vào cơ sở dữ liệu máy chủ.
            </p>
            <p>
              <strong>Hạ tầng vận hành miễn phí:</strong> Hệ thống được triển khai và duy trì miễn
              phí trên nền tảng tĩnh <strong>Cloudflare Pages</strong> kết hợp backend{' '}
              <strong>Supabase</strong>. Dự án không thu phí người dùng và không chịu trách nhiệm
              về các gián đoạn dịch vụ khách quan từ nhà cung cấp hạ tầng hoặc hạn mức API bên thứ
              ba.
            </p>
          </div>
        </section>

        {/* Notice Box */}
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950 sm:flex-row sm:items-center dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <p className="leading-relaxed">
              Phát hiện bộ đề có câu hỏi sai, nội dung vi phạm bản quyền hoặc cần gỡ bỏ học liệu?
              Hãy dùng tính năng <strong>Báo lỗi</strong> trong bài thi, gửi yêu cầu qua trang{' '}
              <strong>Liên hệ &amp; Góp ý</strong> hoặc mở Issue tại kho mã nguồn GitHub của dự án.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              to="/contact"
              className="inline-flex shrink-0 items-center justify-center rounded-xl border border-amber-300 bg-white px-3.5 py-2 font-bold text-amber-900 transition hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-950/60"
            >
              Liên hệ &amp; Góp ý
            </Link>
            <a
              href="https://github.com/iamjulies/hnue-quiz/issues"
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center justify-center rounded-xl bg-amber-600 px-3.5 py-2 font-bold text-white transition hover:bg-amber-700"
            >
              Gửi phản hồi GitHub
            </a>
          </div>
        </div>
      </div>
      <InfoPagesNav currentPath="/disclaimer" />
    </div>
  );
};
