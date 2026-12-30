import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Music2, Pause, Play, SkipBack, SkipForward, Star } from 'lucide-react';
import { useTheme } from '../lib/theme';
import { useStudyTrack } from '../lib/studyTrack';
import { InstallPwaButton } from './InstallPwaButton';
import { DonateModal } from './DonateModal';
import { AppReviewsModal } from './AppReviewsModal';
import {
  GutsChalkDoodles,
  GutsSafetyPin,
  GutsTornPaperEdge,
  GutsWashiTape,
} from './GutsDecor';
import {
  PetalBudDivider,
  PetalColumnWatermark,
} from './PetalDecor';
import {
  TetCoinCloudWatermark,
  TetEnvelopeIcon,
  TetMinimalBlossomBranch,
  TetMinimalLantern,
} from './TetDecor';
import { TetFortuneModal } from './TetFortuneModal';

const OTHER_PROJECTS = [
  { name: 'VirtualLab', url: 'https://iamjulies.github.io/virtuallab/' },
  { name: 'VocaFlow', url: 'https://iamjulies.github.io/VocaFlow/' },
  { name: 'GuitarGuider', url: 'https://iamjulies.github.io/GuitarGuider/' },
] as const;

const CHRISTMAS_LED_COLORS = ['#fbbf24', '#fb7185', '#34d399', '#7dd3fc'] as const;

const CHRISTMAS_LED_POINTS = Array.from({ length: 24 }, (_, idx) => {
  const x = 25 + idx * 50;
  const phase = (idx % 6) / 6;
  const y = Math.round(10 + Math.sin(phase * Math.PI) * 16);
  return {
    x,
    y,
    color: CHRISTMAS_LED_COLORS[idx % CHRISTMAS_LED_COLORS.length],
    delay: `${((idx * 0.27) % 2.1).toFixed(2)}s`,
  };
});

export const Footer: React.FC = () => {
  const [donateOpen, setDonateOpen] = useState(false);
  const [reviewsOpen, setReviewsOpen] = useState(false);
  const [tetFortuneOpen, setTetFortuneOpen] = useState(false);
  const [isDiscPlaying, setIsDiscPlaying] = useState(true);
  const { theme } = useTheme();
  const { isThpt, isEnglish, brand } = useStudyTrack();
  const isChristmas = theme === 'christmas';
  const isTet = theme === 'tet';
  const isGuts = theme === 'guts';
  const isPetal = theme === 'petal';
  const isGirlInLove = theme === 'girl_in_love';

  return (
    <footer
      className={
        isGuts
          ? 'guts-footer-stage relative overflow-hidden border-t-0 text-slate-200 print:hidden'
          : isChristmas
            ? 'relative overflow-hidden border-t border-amber-300/25 text-slate-200 print:hidden'
            : isTet
              ? 'relative overflow-hidden border-t border-amber-300/28 text-slate-100 print:hidden'
              : isPetal
              ? 'petal-footer-paper relative overflow-hidden border-t-0 text-[#241d21] print:hidden'
              : isGirlInLove
                ? 'relative overflow-hidden border-t-0 text-[#4a2b3f] print:hidden'
                : 'border-t border-slate-200/80 bg-white text-slate-600 print:hidden dark:border-slate-800/80 dark:bg-slate-950 dark:text-slate-400'
      }
      style={
        isChristmas
          ? {
              background:
                'linear-gradient(180deg, #091a24 0%, #0b202d 56%, #0f2938 100%)',
            }
          : isTet
            ? {
                background:
                  'linear-gradient(180deg, #1c070b 0%, #26090f 56%, #330b14 100%)',
              }
            : isPetal
            ? {
                background:
                  'linear-gradient(180deg, #fcf9fa 0%, #f4eaee 56%, #ecdfe5 100%)',
              }
            : isGirlInLove
              ? {
                  background:
                    'linear-gradient(180deg, #fdf2f7 0%, #fce7f3 52%, #f5ebfa 100%)',
                }
              : undefined
      }
    >
      {isChristmas && (
        <>
          {/* Dải lá thông viền trên */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-16 select-none bg-repeat-x bg-top opacity-90 sm:h-20 md:h-24"
            style={{
              backgroundImage: `url(${import.meta.env.BASE_URL}christmas/footer-garland-top.webp)`,
              backgroundSize: 'auto 100%',
              WebkitMaskImage:
                'linear-gradient(to bottom, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.6) 65%, transparent 100%)',
              maskImage:
                'linear-gradient(to bottom, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.6) 65%, transparent 100%)',
              mixBlendMode: 'lighten',
            }}
          />

          {/* Dây đèn LED nhấp nháy lệch pha dọc viền trên */}
          <svg
            aria-hidden="true"
            viewBox="0 0 1200 44"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-x-0 top-0 h-10 w-full select-none sm:h-11"
          >
            <path
              d="M0,10 Q150,32 300,10 T600,10 T900,10 T1200,10"
              fill="none"
              stroke="rgba(15, 23, 42, 0.75)"
              strokeWidth="1.8"
            />
            {CHRISTMAS_LED_POINTS.map((bulb, i) => (
              <g key={i}>
                <circle
                  cx={bulb.x}
                  cy={bulb.y}
                  r="6.5"
                  fill={bulb.color}
                  opacity="0.22"
                  className="christmas-svg-bulb"
                  style={{ animationDelay: bulb.delay }}
                />
                <circle
                  cx={bulb.x}
                  cy={bulb.y}
                  r="2.8"
                  fill={bulb.color}
                  className="christmas-svg-bulb"
                  style={{ animationDelay: bulb.delay }}
                />
              </g>
            ))}
          </svg>

          {/* Bóng xe tuần lộc mờ ở giữa bầu trời */}
          <svg
            aria-hidden="true"
            viewBox="0 0 360 80"
            className="pointer-events-none absolute left-1/2 top-14 hidden h-20 w-80 -translate-x-1/2 select-none text-sky-200/20 md:block"
          >
            <path
              d="M12,60 Q110,48 210,36"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeDasharray="3 5"
              opacity="0.5"
            />
            {/* Xe trượt tuyết */}
            <path
              d="M42,56 L78,56 C84,56 88,52 90,47 L84,47 C82,50 79,52 75,52 L48,52 C44,52 42,48 42,44 L36,44 L36,52 C36,54 38,56 42,56 Z M46,44 L72,44 L76,34 L66,34 L63,40 L52,40 L49,33 L42,33 Z"
              fill="currentColor"
            />
            {/* Dây cương */}
            <path
              d="M84,44 L235,28"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.9"
              opacity="0.7"
            />
            {/* 3 chú tuần lộc */}
            {[118, 172, 226].map((rx, idx) => (
              <g
                key={rx}
                transform={`translate(${rx}, ${32 - idx * 4}) scale(0.85)`}
              >
                <path
                  d="M4,18 L18,16 L22,8 L27,6 L29,9 L24,12 L25,20 L21,26 L18,26 L19,19 L10,20 L7,27 L4,27 L6,20 L2,22 Z"
                  fill="currentColor"
                />
                <path
                  d="M25,6 L24,1 M25,6 L29,2 M27,6 L31,4"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                />
              </g>
            ))}
          </svg>

          {/* Cụm minh họa góc trái */}
          <img
            src={`${import.meta.env.BASE_URL}christmas/footer-left.webp`}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="pointer-events-none absolute bottom-0 left-0 w-44 select-none opacity-40 sm:w-64 sm:opacity-75 md:w-72 lg:w-[340px] lg:opacity-95"
            style={{
              WebkitMaskImage:
                'radial-gradient(ellipse at 18% 88%, black 46%, rgba(0,0,0,0.72) 68%, transparent 94%)',
              maskImage:
                'radial-gradient(ellipse at 18% 88%, black 46%, rgba(0,0,0,0.72) 68%, transparent 94%)',
              mixBlendMode: 'lighten',
            }}
          />

          {/* Cụm minh họa góc phải */}
          <img
            src={`${import.meta.env.BASE_URL}christmas/footer-right.webp`}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="pointer-events-none absolute bottom-0 right-0 w-44 select-none opacity-40 sm:w-64 sm:opacity-75 md:w-72 lg:w-[360px] lg:opacity-95"
            style={{
              WebkitMaskImage:
                'radial-gradient(ellipse at 82% 88%, black 46%, rgba(0,0,0,0.72) 68%, transparent 94%)',
              maskImage:
                'radial-gradient(ellipse at 82% 88%, black 46%, rgba(0,0,0,0.72) 68%, transparent 94%)',
              mixBlendMode: 'lighten',
            }}
          />

          {/* Lớp tuyết phủ mềm chân footer */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-sky-100/20 via-sky-100/5 to-transparent"
          />
        </>
      )}

      {isTet && (
        <>
          {/* Viền chỉ vàng kim mảnh đầu footer */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-300/45 to-transparent"
          />

          {/* 2 chiếc đèn lồng tối giản nét mảnh đung đưa rất chậm */}
          <TetMinimalLantern
            className="absolute top-0 left-6 hidden h-16 w-10 opacity-55 sm:block"
            swayDelay="0s"
          />
          <TetMinimalLantern
            className="absolute top-0 right-6 hidden h-16 w-10 opacity-55 sm:block"
            swayDelay="2.4s"
          />

          {/* Nhánh mai / đào nét mảnh vàng kim mờ ở 2 góc */}
          <TetMinimalBlossomBranch
            side="left"
            variant="dao"
            className="absolute bottom-0 left-0 h-28 w-44 opacity-[0.18] sm:h-36 sm:w-56 sm:opacity-[0.24]"
          />
          <TetMinimalBlossomBranch
            side="right"
            variant="mai"
            className="absolute right-0 bottom-0 h-28 w-44 opacity-[0.18] sm:h-36 sm:w-56 sm:opacity-[0.24]"
          />

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-amber-400/10 via-amber-400/3 to-transparent"
          />
        </>
      )}

      {isGuts && (
        <>
          {/* Đường giấy xé rách suốt mép trên Footer */}
          <GutsTornPaperEdge
            flip
            className="absolute inset-x-0 top-0 z-10 h-5 w-full sm:h-7"
          />

          {/* Vết sơn tím-đỏ nhỏ giọt 2 bên góc trên (mask mượt, không vệt cạnh sắc) */}
          <img
            src={`${import.meta.env.BASE_URL}themes/guts/guts-paint-drips.webp`}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="pointer-events-none absolute top-2 left-0 z-0 w-44 select-none opacity-85 sm:w-64 lg:w-80"
            style={{
              WebkitMaskImage:
                'linear-gradient(to bottom, rgba(0,0,0,0.95) 58%, transparent 100%), linear-gradient(to right, black 72%, transparent 100%)',
              WebkitMaskComposite: 'source-in',
              maskImage:
                'linear-gradient(to bottom, rgba(0,0,0,0.95) 58%, transparent 100%), linear-gradient(to right, black 72%, transparent 100%)',
              maskComposite: 'intersect',
            }}
          />
          <img
            src={`${import.meta.env.BASE_URL}themes/guts/guts-paint-drips.webp`}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="pointer-events-none absolute top-2 right-0 z-0 w-44 -scale-x-100 select-none opacity-85 sm:w-64 lg:w-80"
            style={{
              WebkitMaskImage:
                'linear-gradient(to bottom, rgba(0,0,0,0.95) 58%, transparent 100%), linear-gradient(to right, black 72%, transparent 100%)',
              WebkitMaskComposite: 'source-in',
              maskImage:
                'linear-gradient(to bottom, rgba(0,0,0,0.95) 58%, transparent 100%), linear-gradient(to right, black 72%, transparent 100%)',
              maskComposite: 'intersect',
            }}
          />

          {/* Băng dính & kim băng dán trên mép xé */}
          <GutsWashiTape className="absolute top-3 left-6 z-10 h-5 w-16 -rotate-6 sm:left-16 sm:w-20" />
          <GutsWashiTape className="absolute top-3 right-8 z-10 hidden h-5 w-20 rotate-6 sm:block sm:right-20" />
          <GutsSafetyPin className="absolute top-2.5 left-1/3 z-10 hidden h-5 w-12 rotate-12 md:block" />
          <GutsSafetyPin className="absolute top-2.5 right-1/4 z-10 hidden h-5 w-12 -rotate-12 md:block" />

          {/* Nét vẽ phấn mờ (sao/vòng tròn) ở cột giữa */}
          <GutsChalkDoodles className="absolute top-14 left-1/2 z-0 hidden h-56 w-56 -translate-x-1/2 text-purple-200/30 md:block" />

          {/* Cụm collage góc trái dưới Footer */}
          <img
            src={`${import.meta.env.BASE_URL}themes/guts/guts-footer-left.webp`}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="pointer-events-none absolute bottom-0 left-0 z-0 w-36 select-none opacity-35 drop-shadow-[0_10px_22px_rgba(0,0,0,0.65)] sm:w-52 sm:opacity-75 md:w-64 lg:w-72 lg:opacity-95"
          />

          {/* Cụm collage góc phải dưới Footer */}
          <img
            src={`${import.meta.env.BASE_URL}themes/guts/guts-footer-right.webp`}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="pointer-events-none absolute bottom-0 right-0 z-0 w-36 select-none opacity-35 drop-shadow-[0_10px_22px_rgba(0,0,0,0.65)] sm:w-52 sm:opacity-75 md:w-64 lg:w-72 lg:opacity-95"
          />
        </>
      )}

      {isPetal && (
        <>
          {/* Viền trên full-bleed ảnh dây hoa & hoa hồng nhụy giữa */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center overflow-hidden select-none">
            <img
              src={`${import.meta.env.BASE_URL}petal/footer-garland-top.webp`}
              alt=""
              aria-hidden="true"
              loading="lazy"
              className="h-14 w-full max-w-[1200px] object-contain object-top opacity-90 sm:h-20 md:h-24"
            />
          </div>

          {/* Cụm hoa ép hai lề ngoài */}
          <div className="petal-bg-layer pointer-events-none absolute inset-0 overflow-hidden">
            <img
              src={`${import.meta.env.BASE_URL}petal/footer-left.webp`}
              alt=""
              aria-hidden="true"
              loading="lazy"
              className="pointer-events-none absolute bottom-0 left-0 w-40 select-none opacity-45 sm:w-56 sm:opacity-75 md:w-64 lg:w-72 lg:opacity-90"
            />
            <img
              src={`${import.meta.env.BASE_URL}petal/footer-right.webp`}
              alt=""
              aria-hidden="true"
              loading="lazy"
              className="pointer-events-none absolute right-0 bottom-0 w-40 select-none opacity-45 sm:w-56 sm:opacity-75 md:w-64 lg:w-72 lg:opacity-90"
            />
          </div>
        </>
      )}

      {isGirlInLove && (
        <>
          {/* Dải ren trắng kem/hồng phấn full-bleed ở viền trên */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 z-10 h-11 bg-repeat-x bg-top opacity-95 select-none sm:h-14"
            style={{
              backgroundImage: `url(${import.meta.env.BASE_URL}girl-in-love/footer-lace-top.webp)`,
              backgroundSize: 'auto 100%',
            }}
          />

          {/* Dải ruy-băng uốn cong căn giữa trên đỉnh */}
          <div className="pointer-events-none absolute inset-x-0 top-2 z-20 flex justify-center px-4 select-none">
            <div className="inline-flex items-center gap-2 rounded-full border border-pink-300/80 bg-gradient-to-r from-[#fff5f9] via-[#ffe4f0] to-[#f8e8ff] px-4 py-1 shadow-sm">
              <span aria-hidden="true" className="text-xs text-sky-400">🦋</span>
              <span className="love-diary-note text-[11px] font-semibold text-[#7b2e55] sm:text-xs">
                you seem pretty sad for a girl so in love • olivia rodrigo
              </span>
              <span aria-hidden="true" className="text-xs text-pink-400">🦋</span>
            </div>
          </div>

          {/* Cụm hoa góc trên trái & phải */}
          <img
            src={`${import.meta.env.BASE_URL}girl-in-love/footer-corner-left.webp`}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="pointer-events-none absolute top-2 left-0 z-0 w-32 select-none opacity-65 sm:w-44 sm:opacity-85 lg:w-56 lg:opacity-95"
          />
          <img
            src={`${import.meta.env.BASE_URL}girl-in-love/footer-corner-right.webp`}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="pointer-events-none absolute top-2 right-0 z-0 w-32 select-none opacity-65 sm:w-44 sm:opacity-85 lg:w-56 lg:opacity-95"
          />

          {/* Băng cassette hồng góc trái dưới */}
          <img
            src={`${import.meta.env.BASE_URL}girl-in-love/cassette-pink.webp`}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="pointer-events-none absolute bottom-6 left-2 z-0 hidden w-28 -rotate-6 select-none opacity-85 drop-shadow-sm sm:block lg:left-6 lg:w-36"
          />

          {/* Stickers scrapbook nhẹ: pisces & gemini, the cure, nơ hồng, sao lấp lánh */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 overflow-hidden select-none"
          >
            <span className="love-diary-note absolute bottom-20 left-[22%] hidden -rotate-6 rounded-full border border-pink-200 bg-white/80 px-2.5 py-0.5 text-[10px] font-semibold text-pink-700 shadow-2xs xl:inline-block">
              pisces &amp; gemini
            </span>
            <span className="love-diary-note absolute bottom-10 left-[25%] hidden rotate-3 rounded-lg border border-rose-200 bg-[#fff6f9]/85 px-2 py-0.5 text-[10px] font-semibold text-rose-700 shadow-2xs xl:inline-block">
              the cure
            </span>
            <span className="absolute top-16 left-[34%] hidden text-sm opacity-65 md:inline">🎀</span>
            <span className="absolute top-24 right-[30%] hidden text-xs opacity-60 md:inline">🦋</span>
            <span className="absolute top-14 left-[18%] text-xs text-pink-300">✦</span>
            <span className="absolute bottom-28 right-[18%] text-xs text-purple-300">✦</span>
          </div>
        </>
      )}

      <div
        className={`relative z-10 mx-auto max-w-7xl px-4 sm:px-6 ${
          isChristmas || isTet || isGuts || isPetal || isGirlInLove
            ? 'pb-12 pt-14 sm:pb-10 sm:pt-16'
            : 'py-10'
        }`}
      >
        <div className={`grid gap-8 ${isGirlInLove ? 'md:grid-cols-2 lg:grid-cols-12' : 'md:grid-cols-3'}`}>
          {/* Cột 1 — Giới thiệu */}
          <div className={`space-y-3 ${isGirlInLove ? 'lg:col-span-4' : ''}`}>
            <Link to="/homepage" className="inline-flex items-center gap-2.5">
              <div className="h-9 w-9 overflow-hidden rounded-xl shadow-sm ring-1 ring-slate-200/70 dark:ring-slate-800">
                <img
                  src={`${import.meta.env.BASE_URL}${brand.logoFile}`}
                  alt={brand.name}
                  className="h-full w-full object-cover"
                />
              </div>
              <span className="text-base font-extrabold text-slate-900 dark:text-white">
                {brand.name}
              </span>
            </Link>
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              {brand.name} -{' '}
              {isEnglish
                ? 'Nền tảng ôn thi Tiếng Anh Quốc tế (PET, TOEIC, VSTEP, IELTS) miễn phí'
                : isThpt
                  ? 'Nền tảng ôn thi Tốt nghiệp THPT 2025+ miễn phí'
                  : 'Nền tảng ôn thi trắc nghiệm online miễn phí'}
            </p>
            <p
              className={`text-xs leading-relaxed ${
                isChristmas || isTet || isGuts
                  ? 'text-slate-200/90'
                  : isPetal
                    ? 'text-[#3c3137]'
                    : isGirlInLove
                      ? 'text-[#5b384e]'
                      : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {isEnglish
                ? 'Công cụ hỗ trợ luyện thi chứng chỉ tiếng Anh quốc tế (Cambridge PET B1, TOEIC Reading, VSTEP B1–C1, IELTS Reading và Ngữ pháp nâng cao), giải thích song ngữ chi tiết và theo dõi tiến độ ôn tập hằng ngày.'
                : isThpt
                  ? 'Công cụ hỗ trợ học sinh THPT ôn luyện 11 môn GDPT 2018 (Lớp 10, 11, 12 & THPTQG), biên soạn đề minh họa 3 phần, hiển thị chuẩn công thức Toán – Hóa LaTeX và tính điểm Tốt nghiệp 50/50.'
                  : 'Công cụ hỗ trợ sinh viên tự ôn luyện, tải tài liệu để AI biên soạn đề thi thử, hiển thị chuẩn công thức Toán học (LaTeX) & Hóa học (phương trình, công thức hóa học). Các bộ đề và giải thích trên hệ thống chỉ mang tính chất tham khảo phục vụ học tập.'}
            </p>
            <Link
              to="/disclaimer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 transition hover:underline dark:text-indigo-400"
            >
              Xem miễn trừ trách nhiệm →
            </Link>
          </div>

          {/* Khối Polaroid & Music Player (chỉ hiện ở theme a girl so in love) */}
          {isGirlInLove && (
            <div className="flex flex-col items-center justify-center gap-3 lg:col-span-3">
              {/* Polaroid frame */}
              <div className="w-44 -rotate-2 rounded-sm border border-pink-200/90 bg-white p-2 pb-3.5 shadow-md transition duration-300 hover:rotate-0">
                <div className="aspect-square w-full overflow-hidden bg-purple-50">
                  <img
                    src={`${import.meta.env.BASE_URL}girl-in-love/swing-polaroid.webp`}
                    alt="hanging upside down on a swing"
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </div>
                <p className="love-diary-note mt-2 text-center text-[11px] font-semibold text-[#6b3454]">
                  hanging upside down on a swing
                </p>
              </div>

              {/* Frosted NOW PLAYING widget */}
              <div className="w-full max-w-[230px] rounded-2xl border border-pink-200/80 bg-white/75 p-2.5 shadow-sm backdrop-blur-md">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-pink-300 bg-gradient-to-br from-pink-200 via-rose-300 to-purple-200 shadow-inner ${
                      isDiscPlaying ? 'animate-[spin_7s_linear_infinite]' : ''
                    }`}
                  >
                    <div className="h-3 w-3 rounded-full border border-pink-300 bg-white" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1 text-[9px] font-extrabold tracking-wider text-pink-500 uppercase">
                      <Music2 className="h-2.5 w-2.5" />
                      <span>Now Playing</span>
                    </div>
                    <p className="truncate text-xs font-extrabold text-[#3b1d36]">drop dead</p>
                    <p className="truncate text-[10px] text-[#7a4b67]">Olivia Rodrigo</p>
                  </div>
                </div>
                <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-pink-100">
                  <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-pink-400 to-rose-400" />
                </div>
                <div className="mt-1.5 flex items-center justify-center gap-3 text-[#6b3454]">
                  <button
                    type="button"
                    aria-label="Bài trước"
                    className="rounded p-0.5 transition hover:bg-pink-100/70"
                  >
                    <SkipBack className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsDiscPlaying((v) => !v)}
                    aria-label={isDiscPlaying ? 'Tạm dừng' : 'Phát'}
                    className="flex h-6 w-6 items-center justify-center rounded-full bg-pink-500 text-white shadow-xs transition hover:bg-pink-600"
                  >
                    {isDiscPlaying ? (
                      <Pause className="h-3 w-3" />
                    ) : (
                      <Play className="h-3 w-3 translate-x-[0.5px]" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="Bài tiếp"
                    className="rounded p-0.5 transition hover:bg-pink-100/70"
                  >
                    <SkipForward className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Cột 2 — Liên kết nhanh */}
          <div className={`relative space-y-3 ${isGirlInLove ? 'lg:col-span-2' : ''}`}>
            {isPetal && (
              <PetalColumnWatermark className="pointer-events-none absolute top-4 left-1/2 -z-10 h-56 w-52 -translate-x-1/2 opacity-[0.06]" />
            )}
            {isTet && (
              <TetCoinCloudWatermark className="pointer-events-none absolute top-6 left-1/2 -z-10 h-32 w-64 -translate-x-1/2 opacity-[0.055]" />
            )}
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
          <div className={`min-w-0 space-y-3 ${isGirlInLove ? 'lg:col-span-3' : ''}`}>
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
                  className={
                    isPetal
                      ? 'inline-flex items-center gap-1.5 rounded-xl border border-[#d8cfd3] bg-[#fffdfb]/85 px-3 py-1.5 font-semibold text-[#241d21] backdrop-blur-md transition hover:border-[#c97b91] hover:bg-white'
                      : isGirlInLove
                        ? 'inline-flex items-center gap-1.5 rounded-xl border border-pink-200/90 bg-white/80 px-3 py-1.5 font-semibold text-[#4a2b3f] backdrop-blur-md transition hover:border-pink-300 hover:bg-white'
                        : 'inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40 dark:hover:text-indigo-300'
                  }
                >
                  GitHub <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <a
                  href="https://www.facebook.com/iamjulies.artist"
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Liên hệ góp ý / báo lỗi nhanh qua Facebook"
                  className={
                    isPetal
                      ? 'inline-flex items-center gap-1.5 rounded-xl border border-[#c4d1de] bg-[#eaf0f6]/85 px-3 py-1.5 font-semibold text-[#2d3e50] backdrop-blur-md transition hover:bg-[#dfe8f1]'
                      : isGirlInLove
                        ? 'inline-flex items-center gap-1.5 rounded-xl border border-sky-200/90 bg-sky-50/80 px-3 py-1.5 font-semibold text-sky-800 backdrop-blur-md transition hover:bg-sky-100/90'
                        : 'inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-1.5 font-semibold text-blue-700 transition hover:bg-blue-100/80 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-950/70'
                  }
                >
                  Facebook (Góp ý / Báo lỗi) <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => setReviewsOpen(true)}
                  className={
                    isPetal
                      ? 'inline-flex items-center gap-1.5 rounded-xl border border-[#e3d2b4] bg-[#fbf5e9]/85 px-3 py-1.5 font-semibold text-[#6b4f1d] backdrop-blur-md transition hover:bg-[#f6ecd7]'
                      : isGirlInLove
                        ? 'inline-flex items-center gap-1.5 rounded-xl border border-amber-200/90 bg-amber-50/80 px-3 py-1.5 font-semibold text-amber-800 backdrop-blur-md transition hover:bg-amber-100/90'
                        : 'inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/75 px-3 py-1.5 font-semibold text-indigo-700 transition hover:bg-indigo-100/80 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70 love:border-pink-200 love:bg-pink-50/80 love:text-pink-700'
                  }
                >
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                  Đánh giá Web
                </button>
                <button
                  type="button"
                  onClick={() => setDonateOpen(true)}
                  className={
                    isPetal
                      ? 'inline-flex items-center gap-1.5 rounded-xl border border-[#d8b8c0] bg-[#f7e6ea]/85 px-3 py-1.5 font-semibold text-[#7a3349] backdrop-blur-md transition hover:bg-[#f2dae0]'
                      : isGirlInLove
                        ? 'inline-flex items-center gap-1.5 rounded-xl border border-pink-300/80 bg-pink-100/75 px-3 py-1.5 font-semibold text-pink-800 backdrop-blur-md transition hover:bg-pink-100'
                        : 'inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-1.5 font-semibold text-amber-800 transition hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/70 love:border-pink-200 love:bg-pink-50 love:text-pink-700'
                  }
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
                      className={
                        isPetal
                          ? 'inline-flex items-center gap-1 rounded-full border border-[#d8cfd3] bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-[#241d21] backdrop-blur-md transition hover:border-[#c97b91] hover:bg-[#fdf2f6]'
                          : isGirlInLove
                            ? 'inline-flex items-center gap-1 rounded-full border border-pink-200/90 bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-[#4a2b3f] backdrop-blur-md transition hover:border-pink-300 hover:bg-pink-50'
                            : 'inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-800 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300'
                      }
                    >
                      {proj.name}
                      <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                    </a>
                  ))}
                </div>
              </div>

              <p
                className={
                  isChristmas || isTet || isGuts
                    ? 'text-slate-200/90'
                    : isPetal
                      ? 'text-[#3c3137]'
                      : isGirlInLove
                        ? 'text-[#5b384e]'
                        : 'text-slate-500 dark:text-slate-400'
                }
              >
                Hỗ trợ khách làm bài thi thử và ôn tập miễn phí ngay mà không cần đăng nhập. Đăng
                nhập tài khoản để lưu lịch sử điểm số, ngân hàng câu sai và ghi danh bảng xếp hạng.
              </p>
            </div>
          </div>
        </div>

        {isPetal ? (
          <div className="mt-8 text-center text-xs text-[#4a3942]">
            <div className="mb-4 flex items-center justify-center gap-3">
              <div className="h-px flex-1 bg-[#d8b8c0]/60" />
              <PetalBudDivider className="h-5 w-7 shrink-0" />
              <div className="h-px flex-1 bg-[#d8b8c0]/60" />
            </div>
            <p className="mb-1.5 font-serif text-[13px] italic text-[#9e4764]">
              a petal in the pavement • kiên cường nở hoa giữa mùa thi
            </p>
            Copyright © 2026 {brand.name} • Phát triển bởi @iamjulies. All rights reserved. • build.{__BUILD_NUMBER__}
          </div>
        ) : isGirlInLove ? (
          <div className="mt-8 text-center text-xs text-[#6b3454]">
            <div className="mb-4 flex items-center justify-center gap-3">
              <span aria-hidden="true" className="text-sm">🎀</span>
              <div className="h-px flex-1 bg-pink-300/70" />
              <span aria-hidden="true" className="text-sm">🎀</span>
            </div>
            <p className="love-diary-note mb-1.5 text-[13px] text-pink-600/90">
              pink moon • midnight study session — hanging upside down on a swing 🌙
            </p>
            Copyright © 2026 {brand.name} • Phát triển bởi @iamjulies. All rights reserved. • build.{__BUILD_NUMBER__}
          </div>
        ) : (
        <div
          className={`mt-8 border-t pt-5 text-center text-xs ${
            isGuts
              ? 'border-purple-300/20 text-purple-100/85'
              : isChristmas || isTet
                ? 'border-amber-200/20 text-slate-200/90'
                : 'border-slate-200/80 text-slate-500 dark:border-slate-800/80 dark:text-slate-400'
          }`}
        >
          {theme === 'sour' && (
            <p className="sour-diary-note mb-1.5 text-[13px] text-violet-700/85">
              {new Date().getMinutes() % 2 === 0
                ? 'golden years • do you have the guts to pass this exam?'
                : 'enjoy your youth • nhưng nhớ ôn đề nhé'}
            </p>
          )}
          {theme === 'guts' && (
            <p className="guts-diary-note mb-1.5 text-[13px] text-rose-300/95">
              ♥ bad idea right? – đi ngủ khi chưa làm xong đề! ♥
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
              ... --- ... • vượt sóng đề thi cùng {brand.name}
            </p>
          )}
          {theme === 'christmas' && (
            <p className="mb-1.5 text-[12px] font-medium text-amber-200/95">
              ❄️ Giáng Sinh an lành • Chúc bạn ôn thi thật ấm áp và bứt phá mọi {isEnglish ? 'kỳ thi chứng chỉ' : isThpt ? 'kỳ thi' : 'KTHP'} thật rực rỡ!
            </p>
          )}
          {theme === 'tet' && (
            <div className="mb-2 flex flex-wrap items-center justify-center gap-2">
              <p className="text-[12px] font-medium text-amber-200/95">
                🏮 Chúc Mừng Năm Mới Đinh Mùi 2027 • Vạn Sự Như Ý, bứt phá mọi {isEnglish ? 'kỳ thi chứng chỉ' : isThpt ? 'kỳ thi' : 'KTHP'} thật rực rỡ!
              </p>
              <button
                type="button"
                onClick={() => setTetFortuneOpen(true)}
                className="hnue-spring-btn inline-flex items-center gap-1 rounded-full border border-amber-300/35 bg-amber-400/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-200 transition hover:bg-amber-400/25"
              >
                <TetEnvelopeIcon className="h-3.5 w-3.5" />
                Mở lì xì đầu năm
              </button>
            </div>
          )}
          Copyright © 2026 {brand.name} • Phát triển bởi @iamjulies. All rights reserved. • build.{__BUILD_NUMBER__}
        </div>
        )}
      </div>

      <DonateModal open={donateOpen} onClose={() => setDonateOpen(false)} />
      <AppReviewsModal open={reviewsOpen} onClose={() => setReviewsOpen(false)} />
      <TetFortuneModal open={tetFortuneOpen} onClose={() => setTetFortuneOpen(false)} />
    </footer>
  );
};
