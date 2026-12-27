import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  Camera,
  CheckCircle2,
  FileText,
  GraduationCap,
  HelpCircle,
  Heart,
  Sparkles,
} from 'lucide-react';
import { useTheme } from '../lib/theme';
import { DonateModal } from '../components/DonateModal';
import { InfoPagesNav } from '../components/InfoPagesNav';

const CORE_TOOLS = [
  {
    icon: GraduationCap,
    title: 'Kho học phần, Tuyển tập & đề thi 5 dạng câu hỏi',
    desc: 'Hỗ trợ đầy đủ Trắc nghiệm 1 lựa chọn (MCQ), Chọn nhiều đáp án, Đúng/Sai 2–10 ý, Trả lời ngắn và Ghép nối Dropdown kèm công thức Toán (LaTeX) & Hóa học (mhchem), kèm In kết quả PDF chi tiết.',
    color: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400',
  },
  {
    icon: Bot,
    title: 'Tạo đề AI từ tài liệu PDF / Word / Text & R2 CDN',
    desc: 'Tải lên giáo trình hoặc đề cương để AI tự động trích xuất câu hỏi, đáp án và giải thích chi tiết; học liệu công khai được phân phối siêu tốc qua Cloudflare R2 CDN & D1.',
    color: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400',
  },
  {
    icon: Camera,
    title: 'Chấm phiếu tô OMR & Direct Ôn Thi',
    desc: 'In phiếu tô A4 có mã QR định danh, quét chấm điểm tự động bằng camera; đồng thời nhắn tin Direct Ôn Thi (hỗ trợ sửa/thu hồi tin nhắn, gửi sticker, chia sẻ đề & xem trước link trực tiếp).',
    color: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400',
  },
  {
    icon: FileText,
    title: 'Tóm tắt Lý thuyết, 10 Themes & HNUE Quiz Wrapped',
    desc: 'Kho tóm tắt lý thuyết chuẩn giáo trình, ghim học phần yêu thích, giao diện tùy biến với 10 Themes độc đáo, Bảng xếp hạng tuần/học phần và tổng kết cuối kỳ HNUE Quiz Wrapped.',
    color: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400',
  },
] as const;

const FAQS = [
  {
    q: 'HNUE Quiz có hoàn toàn miễn phí không?',
    a: 'Có. Đây là dự án cộng đồng phi lợi nhuận do @iamjulies phát triển nhằm hỗ trợ sinh viên Đại học Sư phạm Hà Nội và người tự học ôn thi trực tuyến miễn phí.',
  },
  {
    q: 'Không đăng nhập tài khoản có làm bài được không?',
    a: 'Có. Bạn có thể làm đề ở chế độ Khách (tiến độ và câu sai lưu tạm trên trình duyệt). Tuy nhiên, khi đăng nhập bạn sẽ được đồng bộ nháp làm dở, câu hỏi học thuộc, mục tiêu tuần xuyên thiết bị và ghi danh lên Bảng xếp hạng.',
  },
  {
    q: 'Tính năng chấm phiếu OMR có gửi ảnh của tôi lên máy chủ không?',
    a: 'Ảnh chụp phiếu tô OMR được xử lý trực tiếp ngay trên trình duyệt của bạn. Ảnh chỉ được tải lên lưu trữ khi bạn chủ động bấm nút lưu kết quả vào lịch sử tài khoản.',
  },
  {
    q: 'Làm sao để báo lỗi câu hỏi sai hoặc đóng góp đề thi mới?',
    a: 'Bạn có thể bấm nút "Báo lỗi câu hỏi" ngay trong màn hình làm bài hoặc xem lại kết quả, hoặc liên hệ trực tiếp qua trang Liên hệ / GitHub Issues.',
  },
] as const;

export const AboutPage: React.FC = () => {
  const { theme } = useTheme();
  const isLoveTheme = theme === 'girl_in_love';
  const [donateOpen, setDonateOpen] = useState(false);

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
      <section
        className={`rounded-3xl border p-6 shadow-lg sm:p-8 ${
          isLoveTheme
            ? 'border-pink-200 bg-gradient-to-br from-pink-100 via-rose-50 to-sky-100 text-[#3b1d36]'
            : 'border-slate-200 bg-gradient-to-br from-indigo-600 via-blue-700 to-emerald-600 text-white dark:border-slate-800'
        }`}
      >
        <div
          className={`mb-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
            isLoveTheme
              ? 'border border-pink-200 bg-white/85 text-pink-700'
              : 'bg-white/15 text-white backdrop-blur-xs'
          }`}
        >
          {isLoveTheme ? (
            <Heart className="h-3.5 w-3.5 fill-pink-500 text-pink-500" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 text-amber-300" />
          )}
          Giới thiệu nền tảng
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
          Về HNUE Quiz
        </h1>
        <p
          className={`mt-2 max-w-2xl text-xs leading-relaxed sm:text-sm ${
            isLoveTheme ? 'text-[#6d4c64]' : 'text-blue-100'
          }`}
        >
          <strong>HNUE Quiz</strong> là dự án cộng đồng phi lợi nhuận do{' '}
          <strong>@iamjulies</strong> xây dựng và duy trì, hướng tới mục tiêu giúp sinh viên
          Đại học Sư phạm Hà Nội (HNUE) và cộng đồng tự học có một không gian ôn tập trắc nghiệm
          hiện đại, trực quan và miễn phí.
        </p>
      </section>

      {/* Mission */}
      <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mb-3 flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
            <BookOpen className="h-5 w-5" />
          </div>
          <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
            Sứ mệnh & Định hướng phát triển
          </h2>
        </div>
        <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          <p>
            Xuất phát từ nhu cầu tổng hợp đề cương, luyện đề theo chuẩn cấu trúc mới và sửa nhanh
            những câu hỏi hay sai trước mỗi kỳ thi học phần, HNUE Quiz kết hợp quy trình học tập
            khép kín: <strong>Đọc tóm tắt lý thuyết → Luyện đề hoặc thi thử → Xem giải thích chi tiết → Ôn lại câu sai & Flashcard</strong>.
          </p>
          <p>
            Toàn bộ hệ thống được thiết kế nhẹ, ưu tiên trải nghiệm trên cả điện thoại và máy tính,
            hỗ trợ cài đặt như ứng dụng (PWA) và đồng bộ tiến độ xuyên suốt các thiết bị.
          </p>
        </div>
      </section>

      {/* Core Tools */}
      <section className="space-y-3">
        <h2 className="px-1 text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
          Các công cụ cốt lõi
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {CORE_TOOLS.map((tool, idx) => {
            const Icon = tool.icon;
            return (
              <div
                key={tool.title}
                style={{ '--stagger-i': idx } as React.CSSProperties}
                className="hnue-glass-card hnue-spotlight-card hnue-stagger-in rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/95"
              >
                <div className={`mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl ${tool.color}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {tool.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {tool.desc}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* FAQ */}
      <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mb-4 flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
            <HelpCircle className="h-5 w-5" />
          </div>
          <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
            Câu hỏi thường gặp (FAQ)
          </h2>
        </div>
        <div className="space-y-3">
          {FAQS.map((item) => (
            <div
              key={item.q}
              className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{item.q}</h3>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {item.a}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
        <span className="text-slate-600 dark:text-slate-300">
          Tìm hiểu thêm về quyền riêng tư hoặc gửi phản hồi cho nhóm phát triển:
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/privacy"
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Chính sách bảo mật
          </Link>
          <Link
            to="/contact"
            className="hnue-cta-gloss hnue-spring-btn rounded-xl bg-indigo-600 px-3.5 py-1.5 font-bold text-white hover:bg-indigo-700"
          >
            Liên hệ & Góp ý
          </Link>
        </div>
      </div>

      {/* Voluntary Support */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200/80 bg-amber-50/70 p-4 text-xs dark:border-amber-900/50 dark:bg-amber-950/25 love:border-pink-200 love:bg-pink-50/60">
        <span className="font-semibold text-amber-950 dark:text-amber-200 love:text-[#3b1d36]">
          Đồng hành duy trì HNUE Quiz 100% Free — Mời dev gói mì
        </span>
        <button
          type="button"
          onClick={() => setDonateOpen(true)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3.5 py-1.5 font-bold text-amber-800 transition hover:bg-amber-100/80 dark:border-amber-700/70 dark:bg-slate-900 dark:text-amber-300 love:border-pink-300 love:text-pink-700"
        >
          🍜 Mời dev gói mì
        </button>
      </div>

      <InfoPagesNav currentPath="/about" />

      <DonateModal open={donateOpen} onClose={() => setDonateOpen(false)} />
    </div>
  );
};
