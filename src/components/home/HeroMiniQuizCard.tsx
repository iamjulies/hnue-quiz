import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Sparkles, XCircle } from 'lucide-react';
import type { DailyMiniQuestion } from '../../lib/dailyContent';
import { playCorrect, playTap, playWrong } from '../../lib/sfx';
import { MathChemRenderer } from '../MathChemRenderer';
import {
  GirlInLovePinkBow,
  GirlInLoveWashiTape,
} from '../GirlInLoveDecor';
import { GutsPaperclip } from '../GutsDecor';

const DEFAULT_MINI_QUESTIONS: DailyMiniQuestion[] = [
  {
    id: 'chem-redox',
    subject: 'Hóa học • Cân bằng oxi hóa - khử',
    prompt:
      'Trong phản ứng $\\ce{2KMnO4 + 16HCl -> 2KCl + 2MnCl2 + 5Cl2 ^ + 8H2O}$, có bao nhiêu phân tử $\\ce{HCl}$ đóng vai trò **chất khử**?',
    options: ['10', '6', '16', '8'],
    correctIndex: 0,
    trapHint:
      'Bẫy nhiễu cần tránh: Không chọn 16 (tổng hệ số HCl) hay 6 (phần HCl làm môi trường tạo KCl và MnCl₂). Chỉ có 10 Cl⁻ tăng số oxi hóa từ -1 lên 0 tạo 5Cl₂.',
  },
  {
    id: 'phil-consciousness',
    subject: 'Triết học Mác – Lênin',
    prompt:
      'Theo chủ nghĩa duy vật biện chứng, nhận định nào **CHÍNH XÁC** về nguồn gốc của ý thức?',
    options: [
      'Bộ óc tự sinh ra ý thức như gan tiết ra mật',
      'Lao động và ngôn ngữ quyết định trực tiếp sự hình thành ý thức',
      'Thế giới khách quan tự nó phản ánh thành ý thức',
      'Ý thức có trước và quyết định giới tự nhiên',
    ],
    correctIndex: 1,
    trapHint:
      'Bẫy nhiễu cần tránh: Đáp án A là duy vật tầm thường; D là duy tâm; C bỏ sót vai trò quyết định của hoạt động thực tiễn (lao động) và ngôn ngữ.',
  },
  {
    id: 'stat-variance',
    subject: 'Xác suất & Thống kê',
    prompt:
      'Cho biến ngẫu nhiên $X$ có phương sai $\\mathrm{Var}(X) = 4$. Giá trị của $\\mathrm{Var}(2X - 3)$ bằng bao nhiêu?',
    options: ['5', '8', '13', '16'],
    correctIndex: 3,
    trapHint:
      'Bẫy nhiễu cần tránh: Đừng nhân thẳng 2×4 = 8 hay trừ 3! Theo tính chất $\\mathrm{Var}(aX+b) = a^2\\mathrm{Var}(X)$, hằng số -3 triệt tiêu và hệ số 2 phải bình phương thành $2^2 \\times 4 = 16$.',
  },
];

const DEFAULT_THPT_MINI_QUESTIONS: DailyMiniQuestion[] = [
  {
    id: 'thpt-math-integral',
    subject: 'Toán 12 • Nguyên hàm & Tích phân',
    prompt:
      'Biết $\\int_{1}^{3} f(x)\\,\\mathrm{d}x = 5$. Giá trị của $\\int_{1}^{3} [2f(x) + 1]\\,\\mathrm{d}x$ bằng bao nhiêu?',
    options: ['11', '12', '10', '7'],
    correctIndex: 1,
    trapHint:
      'Bẫy nhiễu cần tránh: Đừng quên lấy nguyên hàm của hằng số 1 trên cận $[1, 3]$! Ta có $2\\int_{1}^{3} f(x)\\,\\mathrm{d}x + \\int_{1}^{3} 1\\,\\mathrm{d}x = 2\\cdot 5 + (3 - 1) = 12$.',
  },
  {
    id: 'thpt-chem-ester',
    subject: 'Hóa học 12 • Ester - Lipid',
    prompt:
      'Thủy phân hoàn toàn ester $\\ce{CH3COOC2H5}$ trong dung dịch $\\ce{NaOH}$ dư, đun nóng thu được muối có công thức là:',
    options: ['$\\ce{C2H5COONa}$', '$\\ce{CH3COONa}$', '$\\ce{HCOONa}$', '$\\ce{C2H5ONa}$'],
    correctIndex: 1,
    trapHint:
      'Bẫy nhiễu cần tránh: Phần axit đứng trước tạo muối ($\\ce{CH3COO-}$ $\\rightarrow$ $\\ce{CH3COONa}$), còn gốc phía sau tạo alcohol ($\\ce{C2H5OH}$), không phải muối $\\ce{C2H5ONa}$.',
  },
  {
    id: 'thpt-phys-wave',
    subject: 'Vật lí 12 • Dao động & Sóng',
    prompt:
      'Một sóng cơ truyền với tốc độ $v = 120\\text{ cm/s}$ và tần số $f = 20\\text{ Hz}$. Khoảng cách giữa hai điểm gần nhau nhất trên phương truyền dao động **ngược pha** là:',
    options: ['$6\\text{ cm}$', '$3\\text{ cm}$', '$12\\text{ cm}$', '$1{,}5\\text{ cm}$'],
    correctIndex: 1,
    trapHint:
      'Bẫy nhiễu cần tránh: Bước sóng $\\lambda = \\frac{v}{f} = \\frac{120}{20} = 6\\text{ cm}$ là khoảng cách giữa hai điểm *cùng pha* gần nhất; còn hai điểm *ngược pha* gần nhất cách nhau $\\frac{\\lambda}{2} = 3\\text{ cm}$.',
  },
];

const DEFAULT_ENGLISH_MINI_QUESTIONS: DailyMiniQuestion[] = [
  {
    id: 'eng-toeic-part5-despite',
    subject: 'TOEIC Part 5 • Conjunctions',
    prompt:
      '_______ the heavy rain, the outdoor graduation ceremony went ahead as scheduled.',
    options: ['Although', 'Despite', 'However', 'Because'],
    correctIndex: 1,
    trapHint:
      'Bẫy nhiễu cần tránh: Sau chỗ trống là cụm danh từ "the heavy rain" (không có động từ chia thì), nên phải dùng giới từ Despite / In spite of; Although và Because đòi hỏi một mệnh đề S + V.',
  },
  {
    id: 'eng-pet-subjunctive-suggest',
    subject: 'Cambridge PET B1 • Verb Patterns',
    prompt:
      'Our academic advisor suggested _______ the mock exam before Friday.',
    options: ['to take', 'taking', 'take', 'us to take'],
    correctIndex: 1,
    trapHint:
      'Bẫy nhiễu cần tránh: Động từ suggest KHÔNG đi với cấu trúc "suggest + O + to V" hay "suggest + to V"! Dùng suggest + V-ing hoặc suggest (that) + S + (should) + V nguyên mẫu.',
  },
  {
    id: 'eng-ielts-collocation-make',
    subject: 'IELTS / VSTEP • Academic Collocation',
    prompt:
      'Researchers need to _______ substantial progress before publishing the final report.',
    options: ['do', 'make', 'create', 'take'],
    correctIndex: 1,
    trapHint:
      'Bẫy nhiễu cần tránh: Danh từ "progress" luôn đi cố định với động từ "make" (make progress = đạt tiến bộ), không dùng "do progress" dù tiếng Việt đều dịch là "làm/tạo".',
  },
];

interface HeroMiniQuizCardProps {
  isLoveTheme: boolean;
  isGutsTheme: boolean;
  isSosTheme: boolean;
  isPetalTheme: boolean;
  isChristmasTheme: boolean;
  isTetTheme?: boolean;
  isThpt?: boolean;
  isEnglish?: boolean;
  dailyQuestions?: DailyMiniQuestion[] | null;
}

export const HeroMiniQuizCard: React.FC<HeroMiniQuizCardProps> = ({
  isLoveTheme,
  isGutsTheme,
  isSosTheme,
  isPetalTheme,
  isChristmasTheme,
  isTetTheme = false,
  isThpt = false,
  isEnglish = false,
  dailyQuestions,
}) => {
  const questions =
    dailyQuestions && dailyQuestions.length > 0
      ? dailyQuestions
      : isEnglish
        ? DEFAULT_ENGLISH_MINI_QUESTIONS
        : isThpt
          ? DEFAULT_THPT_MINI_QUESTIONS
          : DEFAULT_MINI_QUESTIONS;
  const questionSetKey = `${isEnglish ? 'eng' : isThpt ? 'thpt' : 'uni'}:${questions.map((q) => q.id).join('|')}`;
  const [activeIdx, setActiveIdx] = useState(0);
  const [selectedByIdx, setSelectedByIdx] = useState<Record<number, number>>({});

  useEffect(() => {
    setActiveIdx(0);
    setSelectedByIdx({});
  }, [questionSetKey]);

  const safeIdx = activeIdx < questions.length ? activeIdx : 0;
  const currentQ = questions[safeIdx];
  const selected = selectedByIdx[safeIdx];
  const isAnswered = selected !== undefined;
  const isCorrect = isAnswered && selected === currentQ.correctIndex;
  const isDarkCard = isGutsTheme || isSosTheme || isChristmasTheme || isTetTheme;

  const handleSelectOption = (optIdx: number) => {
    if (isAnswered) return;
    setSelectedByIdx((prev) => ({ ...prev, [safeIdx]: optIdx }));
    if (optIdx === currentQ.correctIndex) playCorrect();
    else playWrong();
  };

  const handleSwitchQuestion = (nextIdx: number) => {
    playTap();
    setActiveIdx(nextIdx);
  };

  return (
    <div className="relative z-10 hidden min-w-0 sm:block lg:col-span-5">
      {isGutsTheme && (
        <img
          src={`${import.meta.env.BASE_URL}themes/guts/guts-chain-charm.webp`}
          alt=""
          aria-hidden="true"
          className="guts-chain-sway pointer-events-none mx-auto -mb-1 hidden w-32 select-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.72)] lg:block xl:w-36"
        />
      )}
      {isLoveTheme && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-5 top-8 -z-10 hidden w-24 rotate-12 rounded-sm border border-pink-200 bg-white p-1 pb-2.5 shadow-md xl:block"
        >
          <img
            src={`${import.meta.env.BASE_URL}girl-in-love/swing-polaroid.webp`}
            alt=""
            className="aspect-square w-full object-cover"
          />
        </div>
      )}

      <div
        className={`relative rounded-2xl p-4 sm:p-5 ${
          isLoveTheme
            ? 'border-2 border-pink-200 bg-white pb-7 text-slate-900 shadow-[4px_4px_0px_rgba(244,114,182,0.22)] sm:rotate-1'
            : isGutsTheme
              ? 'border border-purple-300/30 bg-[#1a0930]/88 text-slate-100 shadow-2xl backdrop-blur-md'
              : isSosTheme
                ? 'border border-sky-300/20 bg-[#06182c]/78 text-slate-100 shadow-2xl backdrop-blur-md'
                : isPetalTheme
                  ? 'border border-zinc-300/70 bg-[#fdfcfd] text-slate-900 shadow-2xl'
                  : isChristmasTheme
                    ? 'border border-amber-200/20 bg-[#09171c]/80 text-slate-100 shadow-2xl backdrop-blur-xs'
                    : isTetTheme
                      ? 'border border-amber-300/25 bg-[#24070d]/84 text-slate-100 shadow-2xl backdrop-blur-xs'
                      : 'border border-white/20 bg-white/95 text-slate-900 shadow-2xl dark:bg-slate-900/95 dark:text-slate-100'
        }`}
      >
        {isLoveTheme && (
          <>
            <GirlInLoveWashiTape
              variant="gingham"
              className="absolute -top-2.5 left-4 z-20 h-4 w-14 -rotate-6"
            />
            <GirlInLoveWashiTape
              variant="sky"
              className="absolute -top-2.5 right-4 z-20 h-4 w-14 rotate-6"
            />
            <GirlInLovePinkBow className="absolute -top-3.5 left-1/2 z-20 h-6 w-9 -translate-x-1/2" />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute right-3 bottom-2 z-20 flex items-center gap-1 select-none"
            >
              <span className="love-diary-note rounded-md border border-rose-200 bg-[#fff5f9] px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 shadow-2xs">
                the cure
              </span>
              <span className="text-xs">💗</span>
            </div>
          </>
        )}
        {isGutsTheme && (
          <GutsPaperclip className="absolute -top-4 right-7 z-20 h-8 w-4 rotate-6" />
        )}

        {/* Header */}
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div
            className={`inline-flex items-center gap-1.5 text-xs font-bold ${
              isGutsTheme
                ? 'text-fuchsia-300'
                : isSosTheme
                  ? 'text-sky-300'
                  : isChristmasTheme || isTetTheme
                    ? 'text-amber-300'
                    : isPetalTheme
                      ? 'text-[#d93870]'
                      : isLoveTheme
                        ? 'text-pink-600'
                        : 'text-indigo-600 dark:text-indigo-400'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>Thử tài 3 câu nhanh</span>
          </div>

          <div className="flex items-center gap-1">
            {questions.map((q, idx) => {
              const qSel = selectedByIdx[idx];
              const qDone = qSel !== undefined;
              const qOk = qDone && qSel === q.correctIndex;
              const isActive = idx === safeIdx;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => handleSwitchQuestion(idx)}
                  className={`h-6 min-w-[24px] rounded-lg px-1.5 text-[11px] font-extrabold tabular-nums transition ${
                    isActive
                      ? isGutsTheme
                        ? 'bg-rose-500 text-white'
                        : isPetalTheme
                          ? 'bg-[#d93870] text-white'
                          : isLoveTheme
                            ? 'bg-pink-500 text-white'
                            : 'bg-indigo-600 text-white'
                      : qDone
                        ? qOk
                          ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300'
                          : 'bg-rose-500/20 text-rose-600 dark:text-rose-300'
                        : isDarkCard
                          ? 'bg-white/10 text-white/70 hover:bg-white/20'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        </div>

        <div
          className={`mb-2 text-[10.5px] font-bold tracking-wide uppercase ${
            isDarkCard ? 'text-white/60' : 'text-slate-400 dark:text-slate-500'
          }`}
        >
          {currentQ.subject}
        </div>

        {/* Question Prompt */}
        <div
          className={`mb-3 max-w-full overflow-x-auto rounded-xl px-3 py-2 text-xs leading-relaxed [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden ${
            isGutsTheme
              ? 'border border-purple-300/20 bg-[#120622]/90 text-slate-100'
              : isSosTheme
                ? 'border border-sky-300/15 bg-[#04101f]/85 text-slate-100'
                : isChristmasTheme
                  ? 'border border-amber-200/10 bg-[#0e2229]/85 text-slate-100'
                  : isTetTheme
                    ? 'border border-amber-200/15 bg-[#330b14]/88 text-slate-100'
                    : 'bg-slate-50 text-slate-800 dark:bg-slate-950 dark:text-slate-100'
          }`}
        >
          <MathChemRenderer content={currentQ.prompt} />
        </div>

        {/* Options */}
        <div className="grid grid-cols-1 gap-1.5">
          {currentQ.options.map((opt, idx) => {
            const letter = String.fromCharCode(65 + idx);
            const chosen = selected === idx;
            const correctOpt = idx === currentQ.correctIndex;
            let btnCls = isDarkCard
              ? 'border-white/15 bg-white/5 text-slate-100 hover:bg-white/10'
              : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200 dark:hover:border-indigo-700';

            if (isAnswered) {
              if (correctOpt) {
                btnCls = isDarkCard
                  ? 'border-emerald-400/80 bg-emerald-500/25 text-emerald-100'
                  : 'border-emerald-400 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200';
              } else if (chosen) {
                btnCls = isDarkCard
                  ? 'border-rose-400/80 bg-rose-500/25 text-rose-100'
                  : 'border-rose-400 bg-rose-50 text-rose-900 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-200';
              } else {
                btnCls = isDarkCard
                  ? 'border-white/10 bg-white/5 text-white/45'
                  : 'border-slate-200/70 bg-slate-50/60 text-slate-400 dark:border-slate-800/60 dark:bg-slate-950/30';
              }
            }

            return (
              <button
                key={letter}
                type="button"
                disabled={isAnswered}
                onClick={() => handleSelectOption(idx)}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left text-xs font-medium transition ${btnCls}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="font-extrabold opacity-75">{letter}.</span>
                  <span className="min-w-0 leading-snug">
                    <MathChemRenderer content={opt} inline />
                  </span>
                </span>
                {isAnswered && correctOpt && (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                )}
                {isAnswered && chosen && !correctOpt && (
                  <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                )}
              </button>
            );
          })}
        </div>

        {/* Instant Explanation & Next Button */}
        {isAnswered && (
          <div
            className={`mt-2.5 rounded-xl border p-2.5 text-[11px] leading-relaxed ${
              isCorrect
                ? isDarkCard
                  ? 'border-emerald-400/35 bg-emerald-950/50 text-emerald-100'
                  : 'border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                : isDarkCard
                  ? 'border-amber-400/35 bg-amber-950/45 text-amber-100'
                  : 'border-amber-200 bg-amber-50/90 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
            }`}
          >
            <div className="mb-1 font-extrabold">
              {isCorrect ? 'Chính xác! 🎉' : 'Chưa trúng rồi! 💡'}
            </div>
            <MathChemRenderer content={currentQ.trapHint} />
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                onClick={() => handleSwitchQuestion((safeIdx + 1) % questions.length)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  isDarkCard
                    ? 'bg-white/15 text-white hover:bg-white/25'
                    : 'bg-indigo-600 text-white hover:bg-indigo-700'
                }`}
              >
                Câu tiếp theo <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
