import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Bot,
  Database,
  FileWarning,
  GraduationCap,
  Heart,
  Info,
  Receipt,
  Scale,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useTheme } from '../lib/theme';
import { useStudyTrack } from '../lib/studyTrack';
import { usePageMeta } from '../lib/pageMeta';
import { InfoPagesNav } from '../components/InfoPagesNav';

export const DisclaimerPage: React.FC = () => {
  const { theme } = useTheme();
  const { isThpt, isEnglish, brand } = useStudyTrack();
  const isLoveTheme = theme === 'girl_in_love';

  usePageMeta(
    `Miễn Trừ Trách Nhiệm | ${brand.name}`,
    `Thông tin minh bạch, phạm vi sử dụng học liệu và điều khoản miễn trừ trách nhiệm của nền tảng ${brand.name}.`,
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
            <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
          )}{' '}
          Thông tin minh bạch &amp; Pháp lý dự án
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
          Miễn Trừ Trách Nhiệm
        </h1>
        <p
          className={`mt-2 max-w-2xl text-xs leading-relaxed sm:text-sm ${
            isLoveTheme ? 'text-[#6d4c64]' : 'text-blue-100'
          }`}
        >
          Tài liệu giải thích rõ phạm vi hoạt động, nguồn gốc học liệu, trách nhiệm sử dụng, giao
          dịch mở khóa tuyển tập và cách vận hành dữ liệu của nền tảng ôn tập cộng đồng độc lập{' '}
          <strong>{brand.name}</strong> (phát triển bởi <strong>@iamjulies</strong> — giữ kho ôn
          luyện cốt lõi miễn phí, có tùy chọn ủng hộ duy trì hạ tầng và một số Tuyển tập bộ đề
          biên soạn trả phí).
        </p>
      </section>

      {/* General Legal Notice Callout */}
      <div className="flex items-center gap-2.5 rounded-2xl border border-sky-200/90 bg-sky-50/80 px-4 py-3 text-xs font-semibold text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200">
        <Info className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
        <span>Thông tin chung, không cấu thành tư vấn pháp lý.</span>
      </div>

      {/* Main Content Sections */}
      <div className="space-y-5">
        {/* Section I */}
        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              I. Phạm vi &amp; Bản chất nền tảng
            </h2>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              <strong>{brand.name}</strong> là nền tảng ôn tập cộng đồng độc lập và mã nguồn mở do cá
              nhân <strong>@iamjulies</strong> xây dựng phục vụ cộng đồng{' '}
              {isEnglish
                ? 'người học Tiếng Anh tự ôn luyện'
                : isThpt
                  ? 'học sinh THPT tự ôn luyện'
                  : 'sinh viên tự ôn luyện'}{' '}
              trắc nghiệm. Nền
              tảng duy trì kho ôn luyện cốt lõi miễn phí, kết hợp tùy chọn ủng hộ duy trì hạ tầng và
              một số Tuyển tập bộ đề biên soạn trả phí.
            </p>
            <p>
              Nền tảng này <strong>không phải</strong> cổng thông tin, hệ thống khảo thí hay dịch vụ
              chính thức của{' '}
              {isEnglish ? (
                <>
                  <strong>Cambridge Assessment English, ETS (TOEIC), IELTS Partners</strong>
                </>
              ) : isThpt ? (
                <>
                  <strong>Bộ Giáo dục &amp; Đào tạo</strong>, Sở GD&amp;ĐT
                </>
              ) : (
                <strong>Trường Đại học Sư phạm Hà Nội (HNUE)</strong>
              )}{' '}
              hoặc bất kỳ khoa, trường hay cơ sở giáo dục nào. {brand.name} không đại diện phát ngôn
              và không cấp văn bằng, chứng chỉ hay xác nhận kết quả học tập có giá trị pháp lý.
            </p>
          </div>
        </section>

        {/* Section II */}
        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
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
              lý thuyết trên {brand.name} chỉ phục vụ mục đích tham khảo, tự kiểm tra kiến thức trong
              quá trình học tập.
            </p>
            <p>
              Các nội dung này <strong>không thay thế</strong>{' '}
              {isEnglish
                ? 'giáo trình, đề thi hay tài liệu chính thức do các hội đồng thi quốc tế (Cambridge, ETS, IDP/British Council, VSTEP) ban hành'
                : isThpt
                  ? 'chương trình GDPT 2018, đề minh họa hay tài liệu ôn tập chính thức do Bộ GD&ĐT và nhà trường ban hành'
                  : 'giáo trình, bài giảng, slide hay đề cương học phần chính thức do giảng viên và nhà trường ban hành'}
              . Nếu phát sinh bất kỳ khác biệt nào về khái niệm, số liệu, quy ước hoặc phương án
              trả lời,{' '}
              <strong>
                {isEnglish
                  ? 'tài liệu và đáp án chính thức của hội đồng khảo thí là căn cứ duy nhất'
                  : isThpt
                    ? 'tài liệu và đáp án chính thức của Bộ GD&ĐT / nhà trường là căn cứ duy nhất'
                    : 'tài liệu chính thống của giảng viên và nhà trường là căn cứ duy nhất'}
              </strong>
              .
            </p>
          </div>
        </section>

        {/* Section III */}
        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
              <GraduationCap className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              III. Không bảo đảm kết quả học tập
            </h2>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              Điểm số thử nghiệm, tỷ lệ hoàn thành, chuỗi ngày học tập hay thứ hạng trên Bảng xếp
              hạng của {brand.name} chỉ phản ánh quá trình tự luyện tập trên nền tảng.
            </p>
            <p>
              {brand.name} <strong>không cam kết hoặc bảo đảm</strong> mức điểm số thực tế, khả năng
              {isEnglish
                ? ' đạt chứng chỉ, điểm quy đổi hay kết quả tại bất kỳ kỳ thi ngoại ngữ chính thức nào.'
                : isThpt
                  ? ' đỗ tốt nghiệp / xét tuyển đại học, tỷ lệ trùng đề hay kết quả tại bất kỳ kỳ thi chính thức nào.'
                  : ' qua môn, tỷ lệ trùng đề hay việc công nhận tín chỉ, kết quả học phần tại bất kỳ trường đại học hoặc kỳ thi chính thức nào.'}
            </p>
          </div>
        </section>

        {/* Section IV */}
        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-4 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
              <FileWarning className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              IV. Nguồn gốc nội dung (Người dùng &amp; AI)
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
                Nội dung &amp; Công cụ AI (Google Gemini &amp; Cloudflare Workers AI)
              </div>
              <p className="text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
                Các công cụ AI trên nền tảng — gồm <strong>Google Gemini</strong> và{' '}
                <strong>công cụ AI &amp; tìm kiếm thông minh của Cloudflare</strong> (tạo bộ đề, tóm
                tắt lý thuyết, tìm kiếm theo ngữ nghĩa, giọng đọc lý thuyết) — có thể phát sinh sai
                sót học thuật hoặc nhầm lẫn chi tiết. Người học cần chủ động đối chiếu lại với giáo
                trình gốc và bấm nút <strong>Báo lỗi</strong> ngay trong bài thi để tác giả rà soát,
                chỉnh sửa kịp thời.
              </p>
            </div>
          </div>
        </section>

        {/* Section V */}
        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400">
              <Scale className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              V. Quyền kiểm duyệt &amp; Sở hữu trí tuệ
            </h2>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              <strong>Kiểm duyệt &amp; xử lý vi phạm:</strong> Quản trị viên {brand.name} có quyền ẩn,
              tạm khóa hoặc xóa bỏ bất kỳ bộ đề, bài lý thuyết, nhận xét hay tài liệu nào bị báo
              cáo vi phạm bản quyền, quy chế thi cử hoặc chứa nội dung không phù hợp; đồng thời có
              quyền hạn chế quyền truy cập hoặc khóa tài khoản có hành vi phá hoại, spam hay lạm
              dụng tài nguyên hệ thống.
            </p>
            <p>
              <strong>Bảo vệ nội dung &amp; Tuyển tập trả phí:</strong> Nghiêm cấm các hành vi tự
              động thu thập dữ liệu, sao chép hàng loạt, trích xuất trái phép hoặc mua bán, chia sẻ
              lại các Tuyển tập bộ đề trả phí ra bên ngoài dưới mọi hình thức khi chưa có sự đồng ý
              của tác giả/quản trị viên.
            </p>
          </div>
        </section>

        {/* Section VI */}
        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-400">
              <Receipt className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              VI. Giao dịch mở khóa Tuyển tập &amp; Ủng hộ
            </h2>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              Các khoản ủng hộ tự nguyện (tiếp sức hạ tầng) và khoản phí mở khóa Tuyển tập bộ đề
              được dùng để chi trả cho công sức biên soạn, rà soát chuyên môn và duy trì/nâng cấp
              máy chủ vận hành nền tảng.
            </p>
            <p>
              Sau khi giao dịch được đối soát thành công, quyền mở khóa Tuyển tập sẽ được{' '}
              <strong>kích hoạt vĩnh viễn gắn với tài khoản đã mua</strong>. Do đặc thù học liệu số
              được cấp quyền truy cập ngay lập tức, mọi giao dịch đã mở khóa thành công{' '}
              <strong>không hỗ trợ hoàn tiền</strong> (trừ trường hợp phát sinh lỗi kỹ thuật xác
              thực từ hệ thống hoặc chuyển khoản trùng lặp được đối soát).
            </p>
          </div>
        </section>

        {/* Section VII */}
        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <Database className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 sm:text-lg dark:text-white">
              VII. Dữ liệu, Tính sẵn sàng &amp; An toàn hệ thống
            </h2>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              <strong>Bảo mật Google Gemini API Key cá nhân:</strong> Khi người dùng nhập API Key
              cá nhân trong mục Cài đặt để chạy trực tiếp với <strong>Google Gemini</strong>, khóa
              này chỉ được lưu cục bộ trên trình duyệt của chính bạn và hoàn toàn không được lưu trữ
              vào cơ sở dữ liệu máy chủ.
            </p>
            <p>
              <strong>Tính sẵn sàng, Đấu Trường Live &amp; Vận hành hệ thống:</strong> Hệ thống được
              triển khai trên hạ tầng máy chủ đám mây <strong>Cloudflare</strong> kết hợp{' '}
              <strong>Supabase Auth</strong> (và có thể hiển thị quảng cáo từ{' '}
              <strong>Google AdSense</strong> để duy trì chi phí vận hành). Nền tảng{' '}
              <strong>không bảo đảm vận hành liên tục, không gián đoạn 100%</strong>; ban quản trị
              có quyền bảo trì, nâng cấp hoặc tạm ngưng một phần hay toàn bộ hệ thống khi cần xử lý
              sự cố kỹ thuật, bảo mật hoặc chịu ảnh hưởng gián đoạn/giới hạn hạn mức từ nhà cung
              cấp hạ tầng bên thứ ba. Ngoài ra, các <strong>phòng Đấu Trường Live tạm thời</strong>{' '}
              chỉ mang tính luyện tập nhanh theo trận và dữ liệu phòng sẽ tự động bị xóa sau{' '}
              <strong>~2 giờ</strong> kể từ khi kết thúc.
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
          <div className="flex shrink-0 flex-wrap items-center gap-2">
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
