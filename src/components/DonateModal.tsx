import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Heart,
  Loader2,
  QrCode,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { launchCelebrationFireworks } from '../lib/celebration';
import {
  buildVietQrUrl,
  DONATE_BANK_CONFIG,
  DONATE_PACKAGES,
  formatNoodlePacks,
  formatVnd,
  generateTransferCode,
  MIN_CUSTOM_DONATE_AMOUNT,
  type DonatePackageCode,
} from '../lib/donations';
import { supabase, syncRecordToD1 } from '../lib/supabase';
import { cfContent, isCfPrimaryActive } from '../lib/cfDataApi';
import { cfRealtime } from '../lib/cfRealtime';

interface DonateModalProps {
  open: boolean;
  onClose: () => void;
}

type ModalStep = 'form' | 'qr' | 'thank_you';

interface PendingDonationOrder {
  id: string;
  transferCode: string;
  amount: number;
  packageCode: DonatePackageCode;
  donorName: string;
  isAnonymous: boolean;
  note: string;
}

export const DonateModal: React.FC<DonateModalProps> = ({ open, onClose }) => {
  const { user, profile } = useAuth();
  const [step, setStep] = useState<ModalStep>('form');
  const [selectedPkg, setSelectedPkg] = useState<DonatePackageCode>('mi_omachi');
  const [customAmountText, setCustomAmountText] = useState('');
  const [donorName, setDonorName] = useState('');
  const [note, setNote] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);

  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState('');
  const [pendingOrder, setPendingOrder] = useState<PendingDonationOrder | null>(null);
  const [paidAmount, setPaidAmount] = useState<number>(0);

  const [copiedField, setCopiedField] = useState<'stk' | 'code' | null>(null);
  const [qrLoading, setQrLoading] = useState(true);
  const fireworksFiredRef = useRef(false);

  // Reset modal state cleanly when opened
  useEffect(() => {
    if (!open) return;
    setStep('form');
    setFormError('');
    setPendingOrder(null);
    setPaidAmount(0);
    setCreating(false);
    setCopiedField(null);
    fireworksFiredRef.current = false;
    setDonorName(profile?.full_name?.trim() || '');
  }, [open, profile?.full_name]);

  // Body scroll lock & Escape handler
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

  const effectiveAmount = useMemo(() => {
    if (selectedPkg !== 'custom') {
      return DONATE_PACKAGES.find((p) => p.code === selectedPkg)?.amount ?? 20000;
    }
    const parsed = Number(customAmountText.replace(/\D/g, ''));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [customAmountText, selectedPkg]);

  const qrUrl = useMemo(() => {
    if (!pendingOrder) return '';
    return buildVietQrUrl(pendingOrder.amount, pendingOrder.transferCode);
  }, [pendingOrder]);

  useEffect(() => {
    if (step === 'qr' && qrUrl) {
      setQrLoading(true);
    }
  }, [step, qrUrl]);

  // Realtime + 4.5s polling fallback while waiting on QR step
  useEffect(() => {
    if (!open || step !== 'qr' || !pendingOrder) return;

    let active = true;
    const markPaid = (confirmedAmount?: number) => {
      if (!active) return;
      syncRecordToD1('donations', pendingOrder.id);
      setPaidAmount(confirmedAmount && confirmedAmount > 0 ? confirmedAmount : pendingOrder.amount);
      setStep('thank_you');
    };

    const unsubCfDonation =
      isCfPrimaryActive() && user?.id
        ? cfRealtime.subscribeDonations((ev) => {
            if (ev.donation?.id === pendingOrder.id && ev.donation?.status === 'paid') {
              markPaid(Number(ev.donation?.amount ?? 0));
            }
          })
        : null;

    const channel = isCfPrimaryActive()
      ? null
      : supabase
          .channel(`donation-watch-${pendingOrder.id}`)
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'donations',
              filter: `id=eq.${pendingOrder.id}`,
            },
            (payload) => {
              const row = payload.new as { status?: string; amount?: number } | null;
              if (row?.status === 'paid') {
                markPaid(row.amount);
              }
            },
          )
          .subscribe();

    const checkPaidStatus = async () => {
      try {
        const { data } = await supabase
          .from('donations')
          .select('id, status, amount')
          .eq('id', pendingOrder.id)
          .eq('status', 'paid')
          .maybeSingle();
        if (data && data.status === 'paid') {
          markPaid(data.amount);
        }
      } catch {
        // ignore transient network errors
      }
    };

    const pollTimer = window.setInterval(() => {
      void checkPaidStatus();
    }, 4500);

    return () => {
      active = false;
      window.clearInterval(pollTimer);
      if (unsubCfDonation) unsubCfDonation();
      if (channel) void supabase.removeChannel(channel);
    };
  }, [open, pendingOrder, step, user?.id]);

  // Fire celebration fireworks once on thank_you step
  useEffect(() => {
    if (!open || step !== 'thank_you' || fireworksFiredRef.current) return;
    fireworksFiredRef.current = true;
    const cleanup = launchCelebrationFireworks();
    return cleanup;
  }, [open, step]);

  if (!open) return null;

  const handleCopy = async (text: string, field: 'stk' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCreateQr = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (selectedPkg === 'custom' && effectiveAmount < MIN_CUSTOM_DONATE_AMOUNT) {
      setFormError(`Số tiền ủng hộ tùy chọn tối thiểu là ${formatVnd(MIN_CUSTOM_DONATE_AMOUNT)}.`);
      return;
    }
    if (effectiveAmount <= 0) {
      setFormError('Vui lòng chọn gói mì hoặc nhập số tiền hợp lệ.');
      return;
    }

    const cleanName = isAnonymous
      ? 'Bạn ẩn danh'
      : donorName.trim() || profile?.full_name?.trim() || 'Bạn ẩn danh';
    const orderId = crypto.randomUUID();

    setCreating(true);
    try {
      let createdCode = generateTransferCode();
      let inserted = false;
      let lastErrMsg = '';

      for (let attempt = 0; attempt < 3; attempt++) {
        if (isCfPrimaryActive() && user?.id) {
          try {
            await cfContent.createDonation({
              id: orderId,
              donor_name: cleanName,
              is_anonymous: isAnonymous,
              amount: effectiveAmount,
              package_code: selectedPkg,
              transfer_code: createdCode,
              note: note.trim(),
            });
            inserted = true;
            break;
          } catch (err) {
            lastErrMsg = err instanceof Error ? err.message : '';
            break;
          }
        }
        const { error } = await supabase.from('donations').insert({
          id: orderId,
          user_id: user?.id ?? null,
          donor_name: cleanName,
          is_anonymous: isAnonymous,
          amount: effectiveAmount,
          package_code: selectedPkg,
          transfer_code: createdCode,
          status: 'pending',
          source: 'sepay',
          note: note.trim(),
        });

        if (!error) {
          inserted = true;
          break;
        }
        lastErrMsg = error.message || '';
        if (error.code === '23505') {
          createdCode = generateTransferCode();
          continue;
        }
        break;
      }

      if (!inserted) {
        setFormError(lastErrMsg || 'Không thể tạo mã QR lúc này. Vui lòng thử lại.');
        return;
      }

      setPendingOrder({
        id: orderId,
        transferCode: createdCode,
        amount: effectiveAmount,
        packageCode: selectedPkg,
        donorName: cleanName,
        isAnonymous,
        note: note.trim(),
      });
      setStep('qr');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Có lỗi xảy ra khi tạo mã QR.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xl print:hidden"
    >
      <div className="hnue-modal-pop relative flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-slate-200/90 bg-white/95 shadow-2xl dark:border-white/12 dark:bg-slate-900/95 love:border-pink-200 love:bg-[#fffbfc]">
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
                Ủng hộ tự nguyện qua VietQR • Tự động vinh danh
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
          {step === 'form' && (
            <form onSubmit={handleCreateQr} className="space-y-4">
              <div className="flex items-center gap-3 rounded-2xl border border-amber-200/70 bg-gradient-to-r from-amber-50/80 via-white to-emerald-50/70 px-3.5 py-2.5 dark:border-amber-800/40 dark:from-amber-950/30 dark:via-slate-900 dark:to-emerald-950/25 love:border-pink-200 love:from-pink-50/80 love:to-rose-50/50">
                <img
                  src={`${import.meta.env.BASE_URL}cute/donate-matcha.webp`}
                  alt="Mèo ôm ly matcha cảm ơn"
                  loading="lazy"
                  decoding="async"
                  className="h-20 w-20 shrink-0 object-contain drop-shadow-[0_6px_14px_rgba(15,23,42,0.16)]"
                />
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                    Cảm ơn bạn đã tiếp sức cho HNUE Quiz!
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    Mỗi đóng góp nhỏ giúp duy trì máy chủ, D1/R2 CDN và giữ kho đề luôn miễn phí.
                  </p>
                </div>
              </div>
              <div>
                <div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                  <span>Chọn mức gói mì</span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 love:text-pink-600">
                    <Sparkles className="h-3 w-3" /> Tùy tâm hoàn toàn
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {DONATE_PACKAGES.map((pkg) => {
                    const active = selectedPkg === pkg.code;
                    return (
                      <button
                        key={pkg.code}
                        type="button"
                        onClick={() => {
                          setSelectedPkg(pkg.code);
                          if (formError) setFormError('');
                        }}
                        className={`rounded-2xl border px-3 py-2 text-left transition ${
                          active
                            ? 'border-amber-500 bg-amber-50/90 shadow-xs dark:border-amber-500 dark:bg-amber-950/40 love:border-pink-400 love:bg-pink-50'
                            : 'border-slate-200 bg-slate-50/70 hover:border-amber-300 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700 love:border-pink-100'
                        }`}
                      >
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                          {pkg.label}
                        </div>
                        <div className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {pkg.subtitle}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {selectedPkg === 'custom' && (
                  <div className="mt-2.5">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={customAmountText}
                      onChange={(e) => {
                        setCustomAmountText(e.target.value.replace(/\D/g, ''));
                        if (formError) setFormError('');
                      }}
                      placeholder="Nhập số tiền VNĐ (tối thiểu 2.000đ)"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-amber-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:focus:border-pink-400"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                {!isAnonymous && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                      Tên hiển thị trên Bảng Vàng
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={donorName}
                      onChange={(e) => setDonorName(e.target.value)}
                      placeholder={
                        user ? 'Tên của bạn' : 'VD: Minh Anh K76 (để trống = Bạn ẩn danh)'
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-amber-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:focus:border-pink-400"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                    Lời nhắn ngắn (tùy chọn)
                  </label>
                  <input
                    type="text"
                    maxLength={140}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="VD: Chúc web ngày càng xịn, cả lớp qua môn!"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-amber-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950 love:border-pink-200 love:focus:border-pink-400"
                  />
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={isAnonymous}
                    onChange={(e) => setIsAnonymous(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-amber-500 focus:ring-amber-500"
                  />
                  <span>Ủng hộ ẩn danh (hiển thị &ldquo;Bạn ẩn danh&rdquo; trên Bảng Vàng)</span>
                </label>
              </div>

              {formError && (
                <div className="flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={creating}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-2.5 text-sm font-extrabold text-white shadow-md shadow-amber-500/20 transition hover:from-amber-600 hover:to-orange-600 disabled:opacity-60 love:from-pink-500 love:to-rose-500 love:shadow-pink-500/20"
              >
                {creating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Đang tạo mã QR...</span>
                  </>
                ) : (
                  <>
                    <QrCode className="h-4 w-4" />
                    <span>
                      Tạo mã QR ({effectiveAmount > 0 ? formatVnd(effectiveAmount) : 'Tùy tâm'})
                    </span>
                  </>
                )}
              </button>

              <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] dark:border-slate-800">
                <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                  <Heart className="h-3 w-3 text-rose-500" /> Tự nguyện 100%, không khóa tính năng
                </span>
                <Link
                  to="/leaderboard?tab=donations"
                  onClick={onClose}
                  className="inline-flex items-center gap-1 font-bold text-amber-600 hover:underline dark:text-amber-400 love:text-pink-600"
                >
                  <Trophy className="h-3 w-3" /> Bảng Vàng →
                </Link>
              </div>
            </form>
          )}

          {step === 'qr' && pendingOrder && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep('form')}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Đổi mức khác
                </button>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Đang chờ xác nhận tự động
                </span>
              </div>

              {/* VietQR Image */}
              <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-950/70 love:border-pink-200">
                <div className="relative flex h-56 w-56 items-center justify-center overflow-hidden rounded-xl bg-white p-1.5">
                  {qrLoading && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-50 text-xs text-slate-400">
                      <Loader2 className="h-5 w-5 animate-spin text-amber-500" />
                      <span>Đang tải mã VietQR...</span>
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
                  Quét mã bằng app Ngân hàng bất kỳ • Giữ nguyên mã nội dung{' '}
                  <strong className="font-mono text-indigo-600 dark:text-indigo-400">
                    {pendingOrder.transferCode}
                  </strong>
                </p>
              </div>

              {/* Bank Details */}
              <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60 love:border-pink-100 love:bg-pink-50/40">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Ngân hàng</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {DONATE_BANK_CONFIG.bankDisplayName}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Số tài khoản</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-extrabold text-indigo-600 dark:text-indigo-400 love:text-pink-600">
                      {DONATE_BANK_CONFIG.accountNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(DONATE_BANK_CONFIG.accountNumber, 'stk')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      {copiedField === 'stk' ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" /> Đã chép
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> Chép STK
                        </>
                      )}
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Số tiền</span>
                  <span className="font-extrabold text-amber-600 dark:text-amber-400">
                    {formatVnd(pendingOrder.amount)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2 dark:border-slate-800">
                  <span className="shrink-0 text-slate-500 dark:text-slate-400">Nội dung CK</span>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-xs font-extrabold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                      {pendingOrder.transferCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(pendingOrder.transferCode, 'code')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      {copiedField === 'code' ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" /> Đã chép
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> Chép mã
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 'thank_you' && pendingOrder && (
            <div className="space-y-4 py-3 text-center">
              <img
                src={`${import.meta.env.BASE_URL}cute/donate-matcha.webp`}
                alt="Mèo ôm ly matcha cảm ơn"
                loading="lazy"
                decoding="async"
                className="hnue-pop-in mx-auto h-24 w-24 object-contain drop-shadow-[0_10px_18px_rgba(15,23,42,0.18)]"
              />
              <div>
                <div className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-extrabold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Đã nhận tiếp sức thành công!
                </div>
                <h3 className="mt-2.5 text-lg font-black text-slate-900 dark:text-white">
                  Cảm ơn {pendingOrder.isAnonymous ? 'bạn ẩn danh' : pendingOrder.donorName}!
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  Hệ thống đã ghi nhận{' '}
                  <strong className="text-amber-600 dark:text-amber-400">
                    {formatVnd(paidAmount || pendingOrder.amount)}
                  </strong>{' '}
                  ({formatNoodlePacks(paidAmount || pendingOrder.amount)}) từ bạn vào{' '}
                  <strong>Bảng Vàng Tiếp Sức</strong>.
                </p>
              </div>

              {pendingOrder.note && (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs italic text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                  &ldquo;{pendingOrder.note}&rdquo;
                </div>
              )}

              <div className="flex flex-col gap-2 pt-2 sm:flex-row">
                <Link
                  to="/leaderboard?tab=donations"
                  onClick={onClose}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-indigo-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-indigo-700 love:bg-pink-500 love:hover:bg-pink-600"
                >
                  <Trophy className="h-4 w-4" /> Xem Bảng Vàng Tiếp Sức
                </Link>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-2xl border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Đóng
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
