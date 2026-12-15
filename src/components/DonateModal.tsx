import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Heart, Loader2, Sparkles, X } from 'lucide-react';
import { useAuth } from '../lib/auth';

interface DonateModalProps {
  open: boolean;
  onClose: () => void;
}

const BANK_CODE = 'MB';
const BANK_DISPLAY_NAME = 'MB Bank (Ngân hàng Quân đội)';
const ACCOUNT_NUMBER = '0916541813';
const ACCOUNT_NAME = 'NONG DUC HAO';

type TierId = '10k' | '20k' | '50k' | 'custom';

const DONATE_TIERS: Array<{
  id: TierId;
  amount: number | null;
  label: string;
  subtitle: string;
}> = [
  { id: '10k', amount: 10000, label: '10.000đ', subtitle: '🍜 Mì trẻ em' },
  { id: '20k', amount: 20000, label: '20.000đ', subtitle: '🥢 Mì Omachi' },
  { id: '50k', amount: 50000, label: '50.000đ', subtitle: '🔥 Mì cay Tomyum' },
  { id: 'custom', amount: null, label: 'Tùy tâm', subtitle: '💝 Tùy ý bạn' },
];

function removeVietnameseAccents(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const DonateModal: React.FC<DonateModalProps> = ({ open, onClose }) => {
  const { user, profile } = useAuth();
  const [selectedTier, setSelectedTier] = useState<TierId>('20k');
  const [customAmountText, setCustomAmountText] = useState('');
  const [copiedStk, setCopiedStk] = useState(false);
  const [qrLoading, setQrLoading] = useState(true);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const addInfo = useMemo(() => {
    if (user && profile?.full_name?.trim()) {
      const cleanName = removeVietnameseAccents(profile.full_name);
      if (cleanName) return `${cleanName} ung ho HNUE Quiz`;
    }
    return 'Ai do da ung ho HNUE Quiz';
  }, [profile?.full_name, user]);

  const effectiveAmount = useMemo(() => {
    if (selectedTier !== 'custom') {
      return DONATE_TIERS.find((t) => t.id === selectedTier)?.amount ?? 20000;
    }
    const parsed = Number(customAmountText.replace(/\D/g, ''));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [customAmountText, selectedTier]);

  const qrUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (effectiveAmount && effectiveAmount > 0) {
      params.set('amount', String(effectiveAmount));
    }
    params.set('addInfo', addInfo);
    params.set('accountName', ACCOUNT_NAME);
    return `https://img.vietqr.io/image/${BANK_CODE}-${ACCOUNT_NUMBER}-compact2.png?${params.toString()}`;
  }, [addInfo, effectiveAmount]);

  useEffect(() => {
    if (open) setQrLoading(true);
  }, [open, qrUrl]);

  if (!open) return null;

  const handleCopyStk = async () => {
    try {
      await navigator.clipboard.writeText(ACCOUNT_NUMBER);
      setCopiedStk(true);
      window.setTimeout(() => setCopiedStk(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm print:hidden"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-amber-50/90 via-orange-50/70 to-rose-50/70 px-5 py-3.5 dark:border-slate-800 dark:from-amber-950/30 dark:via-slate-900 dark:to-slate-900 love:border-pink-100 love:from-pink-50 love:to-rose-50">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-100 text-base dark:bg-amber-950/60 love:bg-pink-100">
              🍜
            </span>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white love:text-[#3b1d36]">
                Mời dev gói mì tiếp sức
              </h2>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 love:text-[#6d4c64]">
                Ủng hộ tự nguyện qua VietQR
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-white/80 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-5">
          {/* Tier Selector */}
          <div>
            <div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
              <span>Chọn mức gói mì</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 love:text-pink-600">
                <Sparkles className="h-3 w-3" /> Tùy tâm hoàn toàn
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {DONATE_TIERS.map((tier) => {
                const active = selectedTier === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => setSelectedTier(tier.id)}
                    className={`rounded-2xl border px-3 py-2 text-left transition ${
                      active
                        ? 'border-amber-500 bg-amber-50/90 shadow-xs dark:border-amber-500 dark:bg-amber-950/40 love:border-pink-400 love:bg-pink-50'
                        : 'border-slate-200 bg-slate-50/70 hover:border-amber-300 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700 love:border-pink-100'
                    }`}
                  >
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                      {tier.label}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {tier.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedTier === 'custom' && (
              <div className="mt-2.5">
                <input
                  type="text"
                  inputMode="numeric"
                  value={customAmountText}
                  onChange={(e) => setCustomAmountText(e.target.value.replace(/\D/g, ''))}
                  placeholder="Nhập số tiền VNĐ (để trống nếu muốn tự nhập trên app ngân hàng)"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-amber-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:focus:border-pink-400"
                />
              </div>
            )}
          </div>

          {/* VietQR Image */}
          <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-950/70 love:border-pink-200">
            <div className="relative flex h-56 w-56 items-center justify-center overflow-hidden rounded-xl bg-white p-1.5">
              {qrLoading && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-50 text-xs text-slate-400">
                  <Loader2 className="h-5 w-5 animate-spin text-amber-500" />
                  <span>Đang tạo mã VietQR...</span>
                </div>
              )}
              <img
                src={qrUrl}
                alt="Mã QR ủng hộ HNUE Quiz"
                onLoad={() => setQrLoading(false)}
                onError={() => setQrLoading(false)}
                className="h-full w-full object-contain"
              />
            </div>
            <p className="mt-2 text-center text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Mở app Ngân hàng hoặc Ví điện tử bất kỳ để quét mã
            </p>
          </div>

          {/* Bank Details */}
          <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60 love:border-pink-100 love:bg-pink-50/40">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Ngân hàng</span>
              <span className="font-bold text-slate-900 dark:text-white">{BANK_DISPLAY_NAME}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Số tài khoản</span>
              <div className="flex items-center gap-1.5">
                <span className="font-mono font-extrabold text-indigo-600 dark:text-indigo-400 love:text-pink-600">
                  {ACCOUNT_NUMBER}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyStk()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {copiedStk ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600" /> Đã chép
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" /> Sao chép STK
                    </>
                  )}
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Chủ tài khoản</span>
              <span className="font-bold text-slate-900 dark:text-white">{ACCOUNT_NAME}</span>
            </div>
            <div className="flex items-start justify-between gap-2 border-t border-slate-200/70 pt-2 dark:border-slate-800">
              <span className="shrink-0 text-slate-500 dark:text-slate-400">Nội dung CK</span>
              <span className="text-right font-mono text-[11px] font-bold text-slate-800 dark:text-slate-200">
                {addInfo}
              </span>
            </div>
          </div>

          {/* Commitment note */}
          <div className="flex items-start gap-2 rounded-2xl border border-emerald-200/70 bg-emerald-50/70 px-3.5 py-2.5 text-[11px] leading-relaxed text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200 love:border-pink-200 love:bg-pink-50/60 love:text-[#3b1d36]">
            <Heart className="mt-0.5 h-3.5 w-3.5 shrink-0 fill-rose-500 text-rose-500" />
            <span>
              100% tính năng ôn thi tại HNUE Quiz luôn miễn phí. Gói mì của bạn giúp duy trì tên
              miền và tiếp sức cho dev sinh viên HNUE.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
