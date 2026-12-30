import React, { useState } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import { drawRandomTetFortune, getTet2027Countdown, type TetFortune } from '../lib/tetSeason';
import { playTap } from '../lib/sfx';
import { LiquidGlassModal } from './LiquidGlassModal';
import { TetCoinCloudWatermark, TetEnvelopeIcon } from './TetDecor';

interface TetFortuneModalProps {
  open: boolean;
  onClose: () => void;
}

export const TetFortuneModal: React.FC<TetFortuneModalProps> = ({ open, onClose }) => {
  const [fortune, setFortune] = useState<TetFortune>(() => drawRandomTetFortune());
  const [drawCount, setDrawCount] = useState(1);
  const countdown = getTet2027Countdown();

  const handleRedraw = () => {
    playTap();
    setFortune((prev) => drawRandomTetFortune(prev.id));
    setDrawCount((n) => n + 1);
  };

  return (
    <LiquidGlassModal
      open={open}
      onClose={onClose}
      ariaLabelledBy="tet-fortune-modal-title"
      maxWidthClass="max-w-md"
      panelClassName="border-amber-300/35 bg-[#26090f]/95 text-amber-50 shadow-[0_24px_60px_-16px_rgba(28,7,11,0.9)]"
    >
      <div className="relative overflow-hidden p-5 sm:p-6">
        <TetCoinCloudWatermark className="absolute top-2 right-0 h-28 w-56 opacity-[0.06]" />

        <div className="relative flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-300/35 bg-red-900/60 shadow-inner">
              <TetEnvelopeIcon className="h-5 w-5" />
            </div>
            <div>
              <h3
                id="tet-fortune-modal-title"
                className="text-base font-extrabold tracking-tight text-amber-200"
              >
                Lì Xì &amp; Quẻ Học Tập Đầu Xuân
              </h3>
              <p className="text-[11px] font-medium text-amber-200/75">{countdown.label}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-xl border border-amber-300/20 bg-white/5 p-1.5 text-amber-200/80 transition hover:bg-white/10 hover:text-amber-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Thẻ quẻ sơn mài ánh vàng */}
        <div
          key={`${fortune.id}-${drawCount}`}
          className="hnue-pop-in relative mt-4 rounded-2xl border border-amber-300/30 bg-gradient-to-br from-[#3a0c16]/95 via-[#290810]/95 to-[#1c070b]/95 p-4 shadow-[inset_0_1px_0_rgba(254,243,199,0.22)] sm:p-5"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/40 bg-amber-400/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
              <Sparkles className="h-3 w-3" />
              Quẻ {fortune.rank}
            </span>
            <span className="text-[11px] font-semibold text-amber-200/70">Đinh Mùi 2027</span>
          </div>

          <h4 className="font-editorial text-xl font-bold text-amber-100">{fortune.title}</h4>

          <blockquote className="mt-2.5 whitespace-pre-line rounded-xl border border-amber-300/15 bg-black/20 px-3.5 py-2.5 font-serif text-sm leading-relaxed italic text-amber-200/95">
            {fortune.verse}
          </blockquote>

          <p className="mt-3 text-xs leading-relaxed text-amber-50/90 sm:text-sm">
            {fortune.blessing}
          </p>

          <div className="mt-3.5 space-y-2 border-t border-amber-300/15 pt-3 text-xs">
            <div className="flex items-start gap-2">
              <span className="shrink-0 font-bold text-amber-300">Gợi ý khai xuân:</span>
              <span className="text-amber-100/90">{fortune.studyTip}</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="shrink-0 font-bold text-amber-300">Vật phẩm hợp vía:</span>
              <span className="text-amber-100/90">{fortune.luckyItem}</span>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleRedraw}
            className="hnue-spring-btn inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-extrabold text-[#1c070b] shadow-sm transition hover:bg-amber-300"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Rút quẻ khác
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-amber-300/25 bg-white/5 px-4 py-2 text-xs font-semibold text-amber-100 transition hover:bg-white/10"
          >
            Nhận lộc ngay
          </button>
        </div>
      </div>
    </LiquidGlassModal>
  );
};
