import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Bot,
  Calendar,
  Camera,
  Cookie,
  Database,
  ExternalLink,
  Heart,
  Lock,
  Radio,
  Receipt,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useTheme } from '../lib/theme';
import { InfoPagesNav } from '../components/InfoPagesNav';

export const PrivacyPage: React.FC = () => {
  const { theme } = useTheme();
  const isLoveTheme = theme === 'girl_in_love';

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
            : 'border-slate-200 bg-gradient-to-br from-slate-900 via-indigo-900 to-blue-800 text-white dark:border-slate-800'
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
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
          )}
          Minh bạch dữ liệu & Quyền riêng tư
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
          Chính Sách Bảo Mật
        </h1>
        <p
          className={`mt-2 max-w-2xl text-xs leading-relaxed sm:text-sm ${
            isLoveTheme ? 'text-[#6d4c64]' : 'text-blue-100'
          }`}
        >
          HNUE Quiz tôn trọng quyền riêng tư của người học. Tài liệu này giải thích rõ những loại
          dữ liệu nào được thu thập, cách dữ liệu vận hành trên kiến trúc Cloudflare + Supabase
          Auth, lưu trữ cục bộ trình duyệt, xử lý ảnh OMR, Đấu Trường Live, tìm kiếm AI và giao
          dịch VietQR.
        </p>
        <div
          className={`mt-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold ${
            isLoveTheme
              ? 'border border-pink-200 bg-white/80 text-pink-700'
              : 'bg-white/10 text-blue-100'
          }`}
        >
          <Calendar className="h-3.5 w-3.5" />
          Cập nhật lần cuối: 28/12/2026
        </div>
      </section>

      <div className="space-y-5">
        {/* Section 1: Supabase Auth + Cloudflare */}
        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <UserCheck className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              1. Xác thực bằng Supabase Auth &amp; Dữ liệu học tập trên Cloudflare
            </h2>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              <strong>Supabase Auth</strong> chỉ đảm nhiệm khâu xác thực tài khoản và cấp phát
              token phiên (JWT) khi bạn đăng ký hoặc đăng nhập. Thông tin hồ sơ hiển thị công khai
              tối giản (<code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-800">profiles_public</code>
              : tên, lớp, trường, ảnh đại diện) được tách riêng khỏi thông tin tài khoản riêng tư (
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-800">profiles</code>
              , email).
            </p>
            <p>
              Toàn bộ dữ liệu học tập — gồm lịch sử làm bài, đáp án chi tiết, ngân hàng câu sai, bộ
              đề/câu hỏi đã lưu, bản nháp làm dở, tin nhắn Direct Ôn Thi và quyền mở khóa Tuyển tập
              — vận hành trực tiếp trên hạ tầng <strong>Cloudflare (D1, R2, KV, Durable Objects)</strong>{' '}
              với lớp kiểm tra JWT chính chủ nghiêm ngặt tại API Worker. Học liệu và tệp âm thanh
              công khai được phân phối qua <strong>Cloudflare R2 CDN</strong>. Chúng tôi tuyệt đối
              không bán hoặc chia sẻ email cá nhân cho bên thứ ba.
            </p>
          </div>
        </section>

        {/* Section 2: localStorage & sessionStorage */}
        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <Database className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              2. Dữ liệu lưu trên trình duyệt (localStorage &amp; sessionStorage)
            </h2>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              Để phản hồi nhanh và hỗ trợ dùng ngay cả khi chưa đăng nhập, trình duyệt lưu cục bộ
              một số trạng thái trong{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-800">
                localStorage
              </code>{' '}
              và{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-800">
                sessionStorage
              </code>
              :
            </p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                Tùy chọn giao diện trong bộ <strong>10 Themes</strong> (Light, Dark, SOUR, GUTS,{' '}
                <em>a girl so in love</em>, Z, Ctrl, SOS, Petal, Noel &apos;26) và trạng thái bật/tắt
                hiệu ứng âm thanh (micro-SFX).
              </li>
              <li>
                Bản nháp bài thi đang làm dở và lịch sử tạm ở chế độ Khách (sẽ tự động đồng bộ lên
                tài khoản khi bạn đăng nhập).
              </li>
              <li>
                <strong>Gemini API Key cá nhân</strong> (nếu bạn tự nhập trong Cài đặt): chỉ lưu
                duy nhất trên trình duyệt của bạn, tuyệt đối không lưu vào cơ sở dữ liệu máy chủ.
              </li>
              <li>
                <strong>Biệt danh và ID phiên tạm ở chế độ Khách</strong> khi tham gia phòng{' '}
                <strong>Đấu Trường Live</strong> (lưu ngắn hạn trong{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-800">
                  sessionStorage
                </code>
                ).
              </li>
            </ul>
          </div>
        </section>

        {/* Section 3: OMR Camera */}
        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
              <Camera className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              3. Cam kết xử lý ảnh chụp chấm phiếu OMR
            </h2>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              Khi sử dụng tính năng <strong>Quét &amp; Chấm phiếu OMR</strong>, toàn bộ quá trình nhận
              diện góc, đọc mã QR và phân tích ô tô được thực hiện{' '}
              <strong>100% trực tiếp trên thiết bị của bạn</strong> thông qua trình duyệt.
            </p>
            <p>
              Ảnh phiếu tô <strong>không tự động tải lên máy chủ</strong> trong lúc quét. Ảnh chỉ
              được lưu trữ vào bộ nhớ riêng tư trên <strong>Cloudflare R2</strong> khi bạn đã đăng
              nhập và chủ động bấm nút lưu kết quả bài làm vào lịch sử.
            </p>
          </div>
        </section>

        {/* Section 4: Realtime, Live Arena & Web Push */}
        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
              <Radio className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              4. Dữ liệu thời gian thực (Direct, Đấu Trường Live &amp; Web Push)
            </h2>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              Tin nhắn Direct Ôn Thi, thông báo chuông và trạng thái chấm xanh online được truyền
              tải tức thì qua kết nối WebSocket trên <strong>RealtimeHub</strong> (Cloudflare Durable
              Objects với cơ chế Hibernation).
            </p>
            <p>
              Các phòng thi <strong>Đấu Trường Live</strong> chạy trên{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-800">
                QuizRoomDO
              </code>{' '}
              chỉ lưu giữ dữ liệu tạm thời phục vụ trận đấu (tên hiển thị, điểm số, thứ tự câu hỏi)
              và <strong>tự động dọn dẹp sau khoảng 2 giờ kể từ khi trận kết thúc</strong>. Tính
              năng thông báo đẩy (<strong>Web Push</strong>) chỉ kích hoạt khi bạn chủ động bấm cho
              phép trong trình duyệt và có thể tắt bất kỳ lúc nào.
            </p>
          </div>
        </section>

        {/* Section 5: AI & Semantic Search */}
        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400">
              <Bot className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              5. Xử lý AI &amp; Tìm kiếm Ngữ nghĩa
            </h2>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              Tài liệu (PDF/Word/Text) bạn gửi để tạo bộ đề AI hoặc từ khóa bạn nhập vào công cụ{' '}
              <strong>Tìm kiếm Ngữ nghĩa AI (Cloudflare Workers AI + Vectorize)</strong> chỉ được sử
              dụng trực tiếp cho mục đích trích xuất câu hỏi, tạo tóm tắt, đọc giọng nói TTS và tìm
              kiếm học liệu liên quan. Chúng tôi không dùng dữ liệu riêng tư của bạn để bán hay
              chia sẻ cho bên quảng cáo.
            </p>
          </div>
        </section>

        {/* Section 6: VietQR Transactions */}
        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-400">
              <Receipt className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              6. Giao dịch VietQR (Mở khóa Tuyển tập &amp; Ủng hộ)
            </h2>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              Khi mua Tuyển tập bộ đề hoặc ủng hộ duy trì hạ tầng qua VietQR, hệ thống chỉ ghi nhận{' '}
              <strong>mã đối soát giao dịch</strong> (ví dụ{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-800">
                MUA-XXXX
              </code>
              ), số tiền, trạng thái đối soát và quyền mở khóa gắn với tài khoản của bạn. HNUE Quiz
              không yêu cầu, không thu thập và không lưu trữ số thẻ ngân hàng, mã CVV hay thông tin
              đăng nhập ngân hàng nhạy cảm.
            </p>
          </div>
        </section>

        {/* Section 7: AdSense & Cookies */}
        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
              <Cookie className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              7. Cookie, Lưu trữ cục bộ &amp; Quảng cáo bên thứ ba (Google AdSense)
            </h2>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              HNUE Quiz có thể sử dụng Cookie và công nghệ lưu trữ cục bộ để duy trì phiên đăng
              nhập, đo lường hiệu năng cơ bản và hiển thị quảng cáo từ các đối tác bên thứ ba (bao
              gồm <strong>Google AdSense</strong>) nhằm có kinh phí duy trì hạ tầng miễn phí.
            </p>
            <p>
              Google và các nhà cung cấp bên thứ ba có thể sử dụng cookie quảng cáo để phân phối
              quảng cáo phù hợp dựa trên các lượt truy cập trước đó của người dùng tại trang web
              này hoặc các trang web khác trên Internet.
            </p>
            <p className="flex items-start gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span>
                <strong>Quyền kiểm soát của bạn:</strong> Bạn có thể tắt quảng cáo được cá nhân hóa
                bất kỳ lúc nào tại{' '}
                <a
                  href="https://adssettings.google.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Cài đặt quảng cáo Google <ExternalLink className="h-3 w-3" />
                </a>{' '}
                hoặc chặn/xóa cookie trực tiếp trong phần cài đặt của trình duyệt.
              </span>
            </p>
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="space-y-1">
            <span className="block font-semibold text-slate-700 dark:text-slate-200">
              Có thắc mắc về dữ liệu hoặc yêu cầu xóa tài khoản?
            </span>
            <span className="block text-slate-500 dark:text-slate-400">
              Liên hệ:{' '}
              <a
                href="mailto:duwchao@gmail.com"
                className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                duwchao@gmail.com
              </a>{' '}
              • Học vụ HNUE:{' '}
              <a
                href="mailto:stu765211004@hnue.edu.vn"
                className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                stu765211004@hnue.edu.vn
              </a>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/disclaimer"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Miễn trừ trách nhiệm
            </Link>
            <Link
              to="/contact"
              className="rounded-xl bg-indigo-600 px-3.5 py-1.5 font-bold text-white transition hover:bg-indigo-700"
            >
              Liên hệ hỗ trợ
            </Link>
          </div>
        </div>
      </div>
      <InfoPagesNav currentPath="/privacy" />
    </div>
  );
};
