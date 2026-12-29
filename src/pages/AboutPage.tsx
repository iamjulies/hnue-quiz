import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  Camera,
  CheckCircle2,
  GraduationCap,
  HelpCircle,
  Heart,
  Sparkles,
  Swords,
} from 'lucide-react';
import { useTheme } from '../lib/theme';
import { useStudyTrack } from '../lib/studyTrack';
import { usePageMeta } from '../lib/pageMeta';
import { DonateModal } from '../components/DonateModal';
import { InfoPagesNav } from '../components/InfoPagesNav';

function getCoreTools(isThpt: boolean, isEnglish: boolean, brandName: string) {
  return [
    {
      icon: GraduationCap,
      title: isEnglish
        ? 'Kho chứng chỉ Tiếng Anh Quốc tế & Đề chuẩn Form'
        : isThpt
          ? 'Kho môn học GDPT 2018, Tuyển tập & Tính điểm Tốt nghiệp'
          : 'Kho học phần, Tuyển tập & 5 dạng câu hỏi chuẩn',
      desc: isEnglish
        ? 'Hỗ trợ luyện Reading & Use of English chuẩn Cambridge PET (B1), TOEIC (Part 5–7), VSTEP (B1–C1), IELTS Reading và Ngữ pháp nâng cao kèm giải thích song ngữ chi tiết, lưu nháp và Tuyển tập có học thử miễn phí.'
        : isThpt
          ? 'Hỗ trợ Trắc nghiệm 1 lựa chọn, Chọn nhiều đáp án, Đúng/Sai 4 ý và Trả lời ngắn chuẩn Bộ GD&ĐT (Form 2025–2026) kèm công thức Toán (LaTeX) & Hóa học, Tính điểm Tốt nghiệp 50/50 + Tổ hợp ĐH, In đề PDF và Tuyển tập có học thử miễn phí.'
          : 'Hỗ trợ Trắc nghiệm 1 lựa chọn, Chọn nhiều đáp án, Đúng/Sai 2–10 ý, Trả lời ngắn và Ghép nối Dropdown kèm công thức Toán (LaTeX) & Hóa học, In kết quả PDF và Tuyển tập có học thử miễn phí.',
      color: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400',
    },
    {
      icon: Swords,
      title: 'Đấu Trường Live thi đấu trực tiếp',
      desc: 'Phòng thi đấu thời gian thực với 2 chế độ: Đấu từng câu (kiểu Kahoot — tính thưởng tốc độ, trừ điểm câu sai, tự động đảo đáp án theo từng người, mở đáp án đồng thuận/hết 12 giây) và Đua cả đề (kiểu Quizizz) đồng bộ qua máy chủ đám mây Cloudflare.',
      color: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400',
    },
    {
      icon: Bot,
      title: 'AI & Tìm kiếm thông minh theo ngữ nghĩa',
      desc: 'Tạo đề tự động từ PDF/Word/Text; tìm kiếm câu hỏi, video bài giảng & lý thuyết thông minh theo ngữ nghĩa (hỗ trợ đầy đủ công thức Toán/Hóa) và nghe Tóm tắt lý thuyết bằng giọng AI mượt mà.',
      color: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400',
    },
    {
      icon: Camera,
      title: 'Chấm phiếu OMR, Direct Ôn Thi & 10 Themes + Wrapped',
      desc: `Quét phiếu tô A4 mã QR ngay trên trình duyệt; nhắn tin Direct Ôn Thi, báo lỗi/phản hồi và chấm xanh Online tức thì, cùng thông báo đẩy, BXH Tuần/${isEnglish ? 'Chứng chỉ' : isThpt ? 'Môn học' : 'Học phần'} và ${brandName} Wrapped.`,
      color: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400',
    },
  ];
}

function getFaqs(isThpt: boolean, isEnglish: boolean, brandName: string) {
  return [
    {
      q: `${brandName} có miễn phí không?`,
      a: `Kho ôn luyện cốt lõi hoàn toàn miễn phí 100%. Đây là nền tảng ôn tập cộng đồng độc lập do @iamjulies xây dựng nhằm phục vụ ${isEnglish ? 'người học luyện thi chứng chỉ Tiếng Anh (PET, TOEIC, VSTEP, IELTS)' : isThpt ? 'học sinh ôn thi THPT Quốc gia (GDPT 2018)' : 'sinh viên HNUE'} và người tự học, kết hợp tùy chọn ủng hộ ("Mời dev gói mì") và một số Tuyển tập bộ đề biên soạn trả phí để duy trì hạ tầng.`,
    },
  {
    q: 'Đấu Trường Live có cần đăng nhập để vào phòng không?',
    a: 'Chủ phòng tạo trận cần đăng nhập tài khoản để mở phòng. Còn người tham gia (bạn bè nhận link hoặc mã phòng) có thể nhập tên ở chế độ Khách nếu chủ phòng bật cho phép khách, hoặc đăng nhập để hiển thị đầy đủ hồ sơ và khung hạng.',
  },
  {
    q: 'Tuyển tập bộ đề trả phí & học thử miễn phí hoạt động thế nào?',
    a: 'Các Tuyển tập trả phí đều mở sẵn những đề đầu tiên cho bạn học thử miễn phí. Nếu thấy phù hợp, bạn có thể quét mã VietQR kèm mã đối soát giao dịch để mở khóa vĩnh viễn toàn bộ các đề còn lại gắn với tài khoản của mình.',
  },
  {
    q: 'Không đăng nhập tài khoản có làm bài được không?',
    a: 'Có. Bạn có thể làm đề ở chế độ Khách (tiến độ và câu sai lưu tạm trên trình duyệt). Khi đăng nhập, bạn sẽ được đồng bộ nháp làm dở, câu hỏi đã lưu, mục tiêu tuần xuyên thiết bị và ghi danh lên Bảng xếp hạng.',
  },
  {
    q: 'Tính năng chấm phiếu OMR có gửi ảnh của tôi lên máy chủ không?',
    a: 'Ảnh chụp phiếu tô OMR được xử lý trực tiếp ngay trên trình duyệt của bạn. Ảnh chỉ được tải lên bộ nhớ đám mây riêng tư khi bạn đã đăng nhập và chủ động bấm lưu kết quả vào lịch sử tài khoản.',
  },
  {
    q: 'Làm sao để báo lỗi câu hỏi sai hoặc đóng góp đề thi mới?',
    a: 'Bạn bấm nút "Báo lỗi" ngay trong bài thi hoặc màn hình xem lại đáp án; tác giả hoặc ban quản trị sau khi rà soát có thể sửa và gửi tin nhắn phản hồi giải thích trực tiếp tới chuông thông báo của bạn. Bạn cũng có thể tự soạn đề hoặc gửi qua trang Liên hệ / GitHub Issues.',
  },
  ];
}

export const AboutPage: React.FC = () => {
  const { theme } = useTheme();
  const { isThpt, isEnglish, brand } = useStudyTrack();
  const isLoveTheme = theme === 'girl_in_love';
  const [donateOpen, setDonateOpen] = useState(false);
  const coreTools = getCoreTools(isThpt, isEnglish, brand.name);
  const faqs = getFaqs(isThpt, isEnglish, brand.name);

  usePageMeta(
    `Giới thiệu ${brand.name} | ${brand.subtitle}`,
    isEnglish
      ? 'Giới thiệu Eng Quiz — nền tảng luyện thi Tiếng Anh Quốc tế (PET B1, TOEIC Reading, VSTEP, IELTS Reading & Ngữ pháp) miễn phí.'
      : isThpt
        ? 'Giới thiệu THPT Quiz — nền tảng ôn thi Tốt nghiệp THPT 2025+ miễn phí, 11 môn GDPT 2018 (Lớp 10, 11, 12 & THPTQG), tính điểm Tốt nghiệp và Đấu Trường Live.'
        : undefined,
  );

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
          Về {brand.name}
        </h1>
        <p
          className={`mt-2 max-w-2xl text-xs leading-relaxed sm:text-sm ${
            isLoveTheme ? 'text-[#6d4c64]' : 'text-blue-100'
          }`}
        >
          <strong>{brand.name}</strong> là nền tảng ôn tập cộng đồng độc lập do{' '}
          <strong>@iamjulies</strong> xây dựng và duy trì, giữ{' '}
          <strong>kho ôn luyện cốt lõi 100% miễn phí</strong>{' '}
          {isEnglish
            ? 'cho người học luyện thi chứng chỉ Tiếng Anh Quốc tế (Cambridge PET, TOEIC, VSTEP, IELTS)'
            : isThpt
              ? 'cho học sinh THPT ôn thi Tốt nghiệp THPT Quốc gia 2025+ theo Chương trình GDPT 2018 (Lớp 10, 11, 12 & tổng ôn)'
              : 'cho sinh viên Đại học Sư phạm Hà Nội (HNUE) và cộng đồng tự học'}
          , kết hợp tùy chọn ủng hộ (&quot;Mời dev gói mì&quot;) và một số Tuyển tập bộ đề biên
          soạn trả phí (có học thử miễn phí các đề đầu).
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
            những câu hỏi hay sai trước mỗi kỳ thi{isEnglish ? ' chứng chỉ quốc tế' : isThpt ? ' THPT Quốc gia' : ' học phần'}, {brand.name} kết hợp quy trình học tập
            khép kín: <strong>Đọc tóm tắt lý thuyết → Luyện đề hoặc thi thử → Xem giải thích chi tiết → Ôn lại câu sai & Flashcard</strong>.
          </p>
          <p>
            Toàn bộ hệ thống được thiết kế nhẹ, ưu tiên trải nghiệm trên cả điện thoại và máy tính,
            hỗ trợ cài đặt như ứng dụng và đồng bộ tiến độ xuyên suốt các thiết bị.
          </p>
        </div>
      </section>

      {/* Core Tools */}
      <section className="space-y-3">
        <h2 className="px-1 text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
          Các công cụ cốt lõi
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {coreTools.map((tool, idx) => {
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
          {faqs.map((item) => (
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
          Đồng hành duy trì {brand.name} 100% Free — Mời dev gói mì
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
