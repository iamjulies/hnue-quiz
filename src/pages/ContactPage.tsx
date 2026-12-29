import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Bug,
  Check,
  Copy,
  ExternalLink,
  FilePlus2,
  Heart,
  Mail,
  MessageCircle,
  QrCode,
  Send,
  Star,
} from 'lucide-react';
import { useTheme } from '../lib/theme';
import { useStudyTrack } from '../lib/studyTrack';
import { usePageMeta } from '../lib/pageMeta';
import { DonateModal } from '../components/DonateModal';
import { InfoPagesNav } from '../components/InfoPagesNav';

const PRIMARY_EMAIL = 'duwchao@gmail.com';
const HNUE_EMAIL = 'stu765211004@hnue.edu.vn';

export const ContactPage: React.FC = () => {
  const { theme } = useTheme();
  const { isThpt, isEnglish, brand } = useStudyTrack();
  const isLoveTheme = theme === 'girl_in_love';
  const [copiedEmail, setCopiedEmail] = useState<'primary' | 'hnue' | null>(null);
  const [donateOpen, setDonateOpen] = useState(false);

  usePageMeta(
    `Liên Hệ & Góp Ý | ${brand.name}`,
    `Liên hệ hỗ trợ, báo lỗi câu hỏi, đóng góp đề thi và đối soát VietQR trên ${brand.name}.`,
  );

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const handleCopyEmail = async (email: string, key: 'primary' | 'hnue') => {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedEmail(key);
      window.setTimeout(() => setCopiedEmail(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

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
            : 'border-slate-200 bg-gradient-to-br from-indigo-600 via-blue-700 to-cyan-600 text-white dark:border-slate-800'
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
            <Send className="h-3.5 w-3.5 text-amber-300" />
          )}
          Kết nối & Hỗ trợ cộng đồng
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
          Liên Hệ & Góp Ý
        </h1>
        <p
          className={`mt-2 max-w-2xl text-xs leading-relaxed sm:text-sm ${
            isLoveTheme ? 'text-[#6d4c64]' : 'text-blue-100'
          }`}
        >
          Mọi phản hồi về lỗi đề thi, đề xuất tính năng mới hoặc nhu cầu đóng góp học liệu đều giúp{' '}
          <strong>{brand.name}</strong> hoàn thiện hơn mỗi ngày.
        </p>
      </section>

      {/* Official Channels */}
      <div className="grid gap-4 sm:grid-cols-3">
        {/* Email */}
        <div className="hnue-glass-card hnue-spotlight-card flex flex-col justify-between rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div>
            <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Mail className="h-5 w-5" />
            </div>
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              Email hỗ trợ
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Phù hợp cho yêu cầu bản quyền, gỡ học liệu, hỗ trợ tài khoản hoặc hợp tác.
            </p>
            <div className="mt-3 space-y-2">
              <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="text-[10px] font-bold tracking-wide text-slate-400 uppercase">
                  Email chính
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-1.5">
                  <a
                    href={`mailto:${PRIMARY_EMAIL}?subject=${encodeURIComponent(`[${brand.name}] Góp ý / Hỗ trợ`)}`}
                    className="truncate font-mono text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    {PRIMARY_EMAIL}
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyEmail(PRIMARY_EMAIL, 'primary')}
                    title="Sao chép email chính"
                    className="shrink-0 rounded-lg p-1 text-slate-500 transition hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800"
                  >
                    {copiedEmail === 'primary' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
              <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-2 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="text-[10px] font-bold tracking-wide text-slate-400 uppercase">
                  {isEnglish || isThpt
                    ? 'Email quản trị / Đóng góp học liệu'
                    : 'Email học vụ / SV HNUE'}
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-1.5">
                  <a
                    href={`mailto:${HNUE_EMAIL}?subject=${encodeURIComponent(`[${brand.name}] Đóng góp học liệu / Hỗ trợ`)}`}
                    className="truncate font-mono text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    {HNUE_EMAIL}
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyEmail(HNUE_EMAIL, 'hnue')}
                    title="Sao chép email HNUE"
                    className="shrink-0 rounded-lg p-1 text-slate-500 transition hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800"
                  >
                    {copiedEmail === 'hnue' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
          <a
            href={`mailto:${PRIMARY_EMAIL}?subject=${encodeURIComponent(`[${brand.name}] Góp ý / Hỗ trợ`)}`}
            className="hnue-cta-gloss hnue-spring-btn mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700"
          >
            Gửi Email ngay
          </a>
        </div>

        {/* Facebook */}
        <div className="hnue-glass-card hnue-spotlight-card flex flex-col justify-between rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div>
            <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
              <MessageCircle className="h-5 w-5" />
            </div>
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              Facebook (@iamjulies.artist)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Kênh nhắn tin trực tiếp nhanh nhất để báo lỗi hiển thị, góp ý giao diện hoặc gửi đề.
            </p>
          </div>
          <a
            href="https://www.facebook.com/iamjulies.artist"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/80 px-3 py-2 text-xs font-bold text-blue-700 transition hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300"
          >
            Nhắn qua Facebook <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        {/* GitHub Issues */}
        <div className="hnue-glass-card hnue-spotlight-card flex flex-col justify-between rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div>
            <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              <Bug className="h-5 w-5" />
            </div>
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              GitHub Issues
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Báo cáo lỗi kỹ thuật, theo dõi tiến độ sửa lỗi hoặc đề xuất nâng cấp mã nguồn mở.
            </p>
          </div>
          <a
            href="https://github.com/iamjulies/hnue-quiz/issues"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Mở GitHub Issue <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Guides */}
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
              <Bug className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              Cách báo lỗi câu hỏi sai
            </h2>
          </div>
          <ol className="list-decimal space-y-2 pl-5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            <li>
              Trong lúc làm bài hoặc ở màn hình xem lại đáp án, bấm vào nút{' '}
              <strong>Báo lỗi</strong> ngay góc câu hỏi.
            </li>
            <li>
              Chọn lý do (sai đáp án, lỗi công thức LaTeX, thiếu dữ kiện...) và mô tả ngắn gọn để
              tác giả bộ đề nhận thông báo xử lý ngay. Khi tác giả hoặc Admin đánh dấu đã sửa, bạn
              sẽ nhận <strong>tin nhắn phản hồi giải thích trực tiếp</strong> qua chuông thông báo
              của web.
            </li>
            <li>
              Nếu phát hiện lỗi hệ thống chung, hãy chụp màn hình và gửi qua Facebook hoặc GitHub
              Issues kèm đường dẫn trang bị lỗi.
            </li>
          </ol>
        </section>

        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <FilePlus2 className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              Đóng góp đề thi & Tài liệu mới
            </h2>
          </div>
          <div className="space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              Bạn có thể đăng nhập và dùng trực tiếp trang{' '}
              <Link to="/create" className="font-bold text-indigo-600 hover:underline dark:text-indigo-400">
                Soạn đề
              </Link>{' '}
              để tạo bộ đề mới từ file PDF/Word hoặc dán đề thô, sau đó bật chế độ{' '}
              <strong>Công khai</strong> để chia sẻ cho cả lớp.
            </p>
            <p>
              Nếu muốn đề xuất thêm{' '}
              {isEnglish
                ? 'chứng chỉ / chủ đề tiếng Anh mới'
                : isThpt
                  ? 'chủ đề / môn học mới'
                  : 'mã học phần mới'}{' '}
              hoặc gửi file tài liệu tổng hợp nhờ đưa lên hệ thống, hãy nhắn qua Facebook hoặc Email ở trên.
            </p>
          </div>
        </section>

        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-400">
              <QrCode className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              Hỗ trợ giao dịch VietQR / Tuyển tập
            </h2>
          </div>
          <div className="space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              Thông thường quyền mở khóa Tuyển tập được kích hoạt ngay sau khi đối soát chuyển khoản.
              Nếu hệ thống kích hoạt chậm hoặc cần đối soát lại, bạn hãy gửi kèm{' '}
              <strong className="text-slate-900 dark:text-white">mã đối soát MUA-XXXX</strong> cùng
              ảnh biên lai chuyển khoản qua{' '}
              <a
                href="https://www.facebook.com/iamjulies.artist"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Facebook
              </a>{' '}
              hoặc Email để Admin kiểm tra và kích hoạt nhanh.
            </p>
          </div>
        </section>

        <section className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pink-50 text-pink-600 dark:bg-pink-950/60 dark:text-pink-400">
              <Star className="h-5 w-5" />
            </div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              Đánh giá &amp; Góp ý ngay trong ứng dụng
            </h2>
          </div>
          <div className="space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              Ngoài email và mạng xã hội, bạn có thể gửi đánh giá sao và nhận xét nhanh ngay tại mục{' '}
              <strong>Đánh giá Web</strong> ở cuối{' '}
              <Link to="/homepage" className="font-bold text-indigo-600 hover:underline dark:text-indigo-400">
                Trang chủ
              </Link>
              , thanh Footer hoặc trong Chuông thông báo để góp ý cho phiên bản mới.
            </p>
          </div>
        </section>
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

      <InfoPagesNav currentPath="/contact" />

      <DonateModal open={donateOpen} onClose={() => setDonateOpen(false)} />
    </div>
  );
};
