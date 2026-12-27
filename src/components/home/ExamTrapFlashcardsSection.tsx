import React, { useState } from 'react';
import { RotateCcw, Sparkles } from 'lucide-react';
import type { DailyTrapCard, DailyTrapColorTone } from '../../lib/dailyContent';
import { playFlip } from '../../lib/sfx';
import { MathChemRenderer } from '../MathChemRenderer';

const COLOR_TONE_BADGE_MAP: Record<DailyTrapColorTone, string> = {
  rose: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300',
  indigo: 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300',
};

const DEFAULT_TRAP_CARDS: DailyTrapCard[] = [
  {
    id: 'trap-philosophy',
    subject: 'Triết học Mác – Lênin',
    colorTone: 'rose',
    question:
      'Theo chủ nghĩa duy vật biện chứng, trạng thái "đứng im" của sự vật có phải là ngừng vận động hoàn toàn không?',
    trapBreakdown:
      'KHÔNG! Đứng im chỉ là một trạng thái vận động đặc biệt (vận động trong thế cân bằng, ổn định tương đối), khi sự vật chưa biến đổi thành cái khác.',
    fiveSecTip: 'Vận động = Tuyệt đối, vĩnh viễn • Đứng im = Tương đối, tạm thời.',
  },
  {
    id: 'trap-psychology',
    subject: 'Tâm lí học giáo dục',
    colorTone: 'indigo',
    question:
      'Yếu tố nào giữ vai trò **quyết định trực tiếp** đến sự hình thành và phát triển nhân cách học sinh?',
    trapBreakdown:
      'Nhiều bạn chọn nhầm "Giáo dục" hoặc "Môi trường". Thực chất Giáo dục giữ vai trò chủ đạo, còn **Hoạt động tích cực của cá nhân** mới quyết định trực tiếp!',
    fiveSecTip: 'Di truyền: Tiền đề • Giáo dục: Chủ đạo • Tự hoạt động: Quyết định trực tiếp.',
  },
  {
    id: 'trap-chemistry',
    subject: 'Hóa học • Dung dịch',
    colorTone: 'emerald',
    question:
      'Nước nguyên chất có luôn có $\\mathrm{pH} = 7$ ở mọi nhiệt độ hay không?',
    trapBreakdown:
      'SAI! Chỉ ở $25^\\circ\\text{C}$ thì $K_w = 10^{-14}$ nên trung tính có $\\mathrm{pH} = 7$. Khi tăng nhiệt độ (vd $50^\\circ\\text{C}$), $K_w$ tăng khiến $\\mathrm{pH} < 7$ nhưng nước vẫn trung tính.',
    fiveSecTip: 'Trung tính là $[\\ce{H+}] = [\\ce{OH-}]$, không phải lúc nào cũng $\\mathrm{pH}=7$!',
  },
];

interface ExamTrapFlashcardsSectionProps {
  dailyTrapCards?: DailyTrapCard[] | null;
}

export const ExamTrapFlashcardsSection: React.FC<ExamTrapFlashcardsSectionProps> = ({
  dailyTrapCards,
}) => {
  const [flippedMap, setFlippedMap] = useState<Record<string, boolean>>({});
  const [seenMap, setSeenMap] = useState<Record<string, boolean>>({});

  const cards =
    dailyTrapCards && dailyTrapCards.length > 0 ? dailyTrapCards : DEFAULT_TRAP_CARDS;
  const flippedCount = cards.filter((c) => Boolean(seenMap[c.id])).length;

  const handleToggleFlip = (id: string) => {
    playFlip();
    setFlippedMap((prev) => ({ ...prev, [id]: !prev[id] }));
    setSeenMap((prev) => ({ ...prev, [id]: true }));
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="inline-flex items-center gap-2 text-lg font-extrabold text-slate-900 sm:text-xl dark:text-white">
            <Sparkles className="h-5 w-5 text-amber-500" />
            Thẻ lật 3D — Bẫy mùa thi &amp; Mẹo nhớ 5 giây
          </h2>
          <p className="text-xs text-slate-500 sm:text-sm dark:text-slate-400">
            3 câu kinh điển sinh viên HNUE rất dễ mất điểm oan — bấm từng thẻ để lật xem bẫy
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700 tabular-nums dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300 love:border-pink-200 love:bg-pink-50 love:text-pink-700">
          Đã lật {flippedCount} / {cards.length} bẫy mùa thi
        </span>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {cards.map((card, idx) => {
          const isFlipped = Boolean(flippedMap[card.id]);
          const badgeCls =
            COLOR_TONE_BADGE_MAP[card.colorTone] ?? COLOR_TONE_BADGE_MAP.indigo;
          return (
            <div
              key={card.id}
              style={{ '--stagger-i': idx } as React.CSSProperties}
              className="flashcard-perspective hnue-flashcard-lift hnue-stagger-in h-[248px]"
            >
              <div
                role="button"
                tabIndex={0}
                onClick={() => handleToggleFlip(card.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleToggleFlip(card.id);
                  }
                }}
                aria-pressed={isFlipped}
                className={`flashcard-inner relative h-full w-full cursor-pointer ${
                  isFlipped ? 'is-flipped' : ''
                }`}
              >
                {/* Front Face */}
                <div className="flashcard-face hnue-glass-surface hnue-spotlight-card absolute inset-0 flex flex-col justify-between rounded-2xl border border-slate-200/85 bg-white/90 p-5 transition hover:border-indigo-300 dark:border-white/12 dark:bg-slate-900/85 dark:hover:border-indigo-700 love:border-pink-200 love:bg-[#fffbfc]">
                  <div>
                    <span
                      className={`inline-flex rounded-lg border px-2.5 py-0.5 text-[11px] font-bold ${badgeCls}`}
                    >
                      {card.subject}
                    </span>
                    <div className="mt-3 text-sm leading-relaxed font-bold text-slate-900 dark:text-white">
                      <MathChemRenderer content={card.question} />
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] font-semibold text-indigo-600 dark:border-slate-800 dark:text-indigo-400 love:text-pink-600">
                    <span>Bấm để lật xem bẫy</span>
                    <RotateCcw className="h-3.5 w-3.5" />
                  </div>
                </div>

                {/* Back Face */}
                <div className="flashcard-face flashcard-face-back hnue-glass-surface hnue-spotlight-card absolute inset-0 flex flex-col justify-between rounded-2xl border border-amber-300 bg-gradient-to-br from-amber-50/95 via-white to-indigo-50/80 p-4 dark:border-amber-700/70 dark:from-amber-950/50 dark:via-slate-900 dark:to-indigo-950/45">
                  <div className="space-y-2 overflow-y-auto pr-1 text-xs leading-relaxed">
                    <div>
                      <span className="inline-block rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-black tracking-wide text-rose-700 uppercase dark:bg-rose-950/70 dark:text-rose-300">
                        Bóc tách bẫy
                      </span>
                      <div className="mt-1 text-slate-700 dark:text-slate-200">
                        <MathChemRenderer content={card.trapBreakdown} />
                      </div>
                    </div>
                    <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/80 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                      <span className="font-black">Mẹo nhớ 5 giây: </span>
                      <MathChemRenderer content={card.fiveSecTip} inline />
                    </div>
                  </div>
                  <div className="flex items-center justify-end border-t border-amber-200/60 pt-2 dark:border-amber-800/40">
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      <RotateCcw className="h-3 w-3" /> Úp thẻ
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
