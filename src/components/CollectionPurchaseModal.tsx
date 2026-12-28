import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { buildVietQrUrl, DONATE_BANK_CONFIG, formatVnd } from '../lib/donations';
import {
  confirmBuyerCollectionTransfer,
  createOrReuseCollectionOrder,
  formatCollectionTransferNote,
} from '../lib/collectionOrders';
import { refreshPublicCollectionsCache } from '../lib/quizCollections';
import { supabase } from '../lib/supabase';
import { cfOrders, isCfPrimaryActive } from '../lib/cfDataApi';
import { cfRealtime } from '../lib/cfRealtime';
import type { CollectionOrder, QuizCollection } from '../types/database';

interface CollectionPurchaseModalProps {
  open: boolean;
  onClose: () => void;
  collection: QuizCollection | null;
  userId: string;
  onUnlocked: (collectionId: string) => void;
}

export const CollectionPurchaseModal: React.FC<CollectionPurchaseModalProps> = ({
  open,
  onClose,
  collection,
  userId,
  onUnlocked,
}) => {
  const [order, setOrder] = useState<CollectionOrder | null>(null);
  const [loadingOrder, setLoadingOrder] = useState(false);
  const [qrLoading, setQrLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [unlockedDone, setUnlockedDone] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [priceUpdatedAmount, setPriceUpdatedAmount] = useState<number | null>(null);
  const [copiedField, setCopiedField] = useState<'stk' | 'amount' | 'note' | null>(null);

  const collectionId = collection?.id;
  const cachedCollectionPrice = Math.max(0, Math.round(Number(collection?.price_vnd ?? 0)));

  useEffect(() => {
    if (!open || !collectionId || !userId) return;
    let active = true;
    setOrder(null);
    setErrorMsg('');
    setPriceUpdatedAmount(null);
    setUnlockedDone(false);
    setQrLoading(true);
    setLoadingOrder(true);

    void createOrReuseCollectionOrder(userId, {
      id: collectionId,
      price_vnd: cachedCollectionPrice,
    })
      .then((ord) => {
        if (!active) return;
        setOrder(ord);
        if (Number(ord.amount_vnd) !== cachedCollectionPrice) {
          setPriceUpdatedAmount(Number(ord.amount_vnd));
          void refreshPublicCollectionsCache();
        }
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(
          err instanceof Error ? err.message : 'Không thể khởi tạo đơn hàng lúc này.',
        );
      })
      .finally(() => {
        if (active) setLoadingOrder(false);
      });

    return () => {
      active = false;
    };
  }, [open, collectionId, userId]);

  const transferNote = useMemo(
    () => (order ? formatCollectionTransferNote(order.order_code) : ''),
    [order],
  );

  const qrUrl = useMemo(() => {
    if (!order || !transferNote) return '';
    return buildVietQrUrl(order.amount_vnd, transferNote);
  }, [order, transferNote]);

  const onUnlockedRef = useRef(onUnlocked);
  onUnlockedRef.current = onUnlocked;

  // Listen for instant unlock while modal is open (Realtime + 15s fallback poll only after buyer confirms)
  useEffect(() => {
    if (!open || !order?.id || !collection?.id || unlockedDone) return;
    let active = true;

    const markUnlocked = () => {
      if (!active) return;
      setUnlockedDone(true);
      onUnlockedRef.current(collection.id);
    };

    const unsubCfOrder = isCfPrimaryActive()
      ? cfRealtime.subscribeOrders((ev) => {
          if (
            ev.order?.status === 'paid' &&
            (ev.order.id === order.id || ev.order.collection_id === collection.id)
          ) {
            markUnlocked();
          }
        })
      : null;

    const channel = isCfPrimaryActive()
      ? null
      : supabase
          .channel(`collection-order-${order.id}`)
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'collection_orders',
              filter: `id=eq.${order.id}`,
            },
            (payload) => {
              const row = payload.new as { status?: string } | null;
              if (row?.status === 'paid') {
                markUnlocked();
              }
            },
          )
          .subscribe();

    const poll = order.buyer_confirmed_at
      ? window.setInterval(async () => {
          try {
            if (isCfPrimaryActive()) {
              const unlocked = await cfOrders.checkUnlock(collection.id);
              if (unlocked) markUnlocked();
              return;
            }
            const { data } = await supabase
              .from('collection_unlocks')
              .select('collection_id')
              .eq('collection_id', collection.id)
              .eq('user_id', userId)
              .maybeSingle();
            if (data) markUnlocked();
          } catch {
            // ignore transient poll failure
          }
        }, 15000)
      : null;

    return () => {
      active = false;
      if (poll !== null) window.clearInterval(poll);
      if (unsubCfOrder) unsubCfOrder();
      if (channel) void supabase.removeChannel(channel);
    };
  }, [open, order?.id, order?.buyer_confirmed_at, collection?.id, userId, unlockedDone]);

  if (!open || !collection || typeof document === 'undefined') return null;

  const handleCopy = async (text: string, field: 'stk' | 'amount' | 'note') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleBuyerConfirm = async () => {
    if (!order || confirming) return;
    setConfirming(true);
    setErrorMsg('');
    try {
      const updated = await confirmBuyerCollectionTransfer(order.id, userId);
      setOrder(updated);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể gửi xác nhận chuyển khoản.',
      );
    } finally {
      setConfirming(false);
    }
  };

  const handleCheckStatusNow = async () => {
    if (!collection?.id || checkingStatus) return;
    setCheckingStatus(true);
    try {
      if (isCfPrimaryActive()) {
        const unlocked = await cfOrders.checkUnlock(collection.id);
        if (unlocked) {
          setUnlockedDone(true);
          onUnlocked(collection.id);
        }
        return;
      }
      const { data } = await supabase
        .from('collection_unlocks')
        .select('collection_id')
        .eq('collection_id', collection.id)
        .eq('user_id', userId)
        .maybeSingle();
      if (data) {
        setUnlockedDone(true);
        onUnlocked(collection.id);
      }
    } finally {
      setCheckingStatus(false);
    }
  };

  const priceVnd = order?.amount_vnd ?? Math.max(0, Number(collection.price_vnd ?? 0));
  const isPaymentView = Boolean(order && !unlockedDone && !loadingOrder);

  return createPortal(
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xl sm:p-5 print:hidden"
    >
      <div
        className={`hnue-modal-pop relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-3xl border border-slate-200/90 bg-white/95 shadow-2xl dark:border-white/12 dark:bg-slate-900/95 ${
          isPaymentView ? 'max-w-md md:max-w-2xl' : 'max-w-md'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-indigo-50/90 via-violet-50/70 to-amber-50/70 px-5 py-3.5 dark:border-slate-800 dark:from-indigo-950/40 dark:via-slate-900 dark:to-slate-900">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300">
              <QrCode className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                Mở khóa trọn bộ Tuyển tập
              </h2>
              <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {collection.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="shrink-0 rounded-xl p-1.5 text-slate-400 transition hover:bg-white/80 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-5">
          {unlockedDone ? (
            <div className="space-y-4 py-4 text-center">
              <img
                src={`${import.meta.env.BASE_URL}cute/donate-matcha.webp`}
                alt="Mèo ôm ly matcha cảm ơn"
                loading="lazy"
                decoding="async"
                className="hnue-pop-in mx-auto h-24 w-24 object-contain drop-shadow-[0_10px_18px_rgba(15,23,42,0.18)]"
              />
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Tuyển tập đã được mở khóa!
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  Admin đã kích hoạt quyền truy cập trọn bộ{' '}
                  <strong>{collection.title}</strong> cho tài khoản của bạn. Chúc bạn ôn thi thật
                  tốt!
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-500"
              >
                Vào làm bài ngay
              </button>
            </div>
          ) : loadingOrder ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
              <span>Đang tạo mã VietQR &amp; mã đơn hàng...</span>
            </div>
          ) : errorMsg && !order ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            </div>
          ) : order ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-[240px_1fr] md:items-start">
              {/* Left Column: VietQR Code */}
              <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950">
                {qrUrl ? (
                  <div className="relative flex min-h-[200px] w-full items-center justify-center">
                    {qrLoading && (
                      <div className="absolute inset-0 flex items-center justify-center">
                        <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
                      </div>
                    )}
                    <img
                      src={qrUrl}
                      alt={`VietQR ${order.order_code}`}
                      onLoad={() => setQrLoading(false)}
                      onError={() => setQrLoading(false)}
                      className="max-h-[225px] w-auto rounded-xl object-contain"
                    />
                  </div>
                ) : null}
                <p className="mt-2 text-center text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                  Quét bằng app ngân hàng / MoMo — đã điền sẵn số tiền &amp; nội dung
                </p>
              </div>

              {/* Right Column: Summary + Bank Info + Actions */}
              <div className="min-w-0 space-y-3">
                <div className="flex items-center gap-2.5 rounded-2xl border border-amber-200/70 bg-gradient-to-r from-amber-50/75 via-white to-emerald-50/65 px-3 py-1.5 dark:border-amber-800/40 dark:from-amber-950/30 dark:via-slate-900 dark:to-emerald-950/25">
                  <img
                    src={`${import.meta.env.BASE_URL}cute/donate-matcha.webp`}
                    alt="Mèo ôm ly matcha cảm ơn"
                    loading="lazy"
                    decoding="async"
                    className="h-20 w-20 shrink-0 object-contain drop-shadow-[0_6px_12px_rgba(15,23,42,0.15)]"
                  />
                  <p className="text-[11px] leading-relaxed font-medium text-slate-600 dark:text-slate-300">
                    Cảm ơn bạn đã ủng hộ bộ đề biên soạn tâm huyết! Hệ thống sẽ mở khóa trọn bộ ngay sau khi đối soát.
                  </p>
                </div>
                {priceUpdatedAmount !== null && (
                  <div className="flex items-center gap-2 rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Giá tuyển tập vừa được cập nhật thành{' '}
                      <strong>{formatVnd(priceUpdatedAmount)}</strong>
                    </span>
                  </div>
                )}

                {/* Price + Order Code Pill */}
                <div className="flex items-center justify-between rounded-2xl border border-indigo-200/80 bg-indigo-50/60 px-4 py-2.5 dark:border-indigo-900/60 dark:bg-indigo-950/30">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Số tiền cần chuyển
                    </div>
                    <div className="text-lg font-black text-indigo-700 dark:text-indigo-300">
                      {formatVnd(priceVnd)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Mã đối soát
                    </div>
                    <div className="rounded-lg bg-white px-2.5 py-1 font-mono text-xs font-extrabold text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white">
                      {order.order_code}
                    </div>
                  </div>
                </div>

                {/* Bank Info & Copy Buttons */}
                <div className="space-y-1.5 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Ngân hàng</span>
                    <span className="text-right font-bold text-slate-900 dark:text-white">
                      {DONATE_BANK_CONFIG.bankDisplayName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Chủ tài khoản</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {DONATE_BANK_CONFIG.accountName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Số tài khoản</span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(DONATE_BANK_CONFIG.accountNumber, 'stk')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 font-mono font-bold text-slate-900 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-white dark:ring-slate-700"
                    >
                      <span>{DONATE_BANK_CONFIG.accountNumber}</span>
                      {copiedField === 'stk' ? (
                        <Check className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3 text-slate-400" />
                      )}
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Số tiền</span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(String(priceVnd), 'amount')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 font-mono font-bold text-slate-900 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-white dark:ring-slate-700"
                    >
                      <span>{formatVnd(priceVnd)}</span>
                      {copiedField === 'amount' ? (
                        <Check className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3 text-slate-400" />
                      )}
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Nội dung CK</span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(transferNote, 'note')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 font-mono font-extrabold text-amber-800 ring-1 ring-amber-300 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800"
                    >
                      <span>{transferNote}</span>
                      {copiedField === 'note' ? (
                        <Check className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                </div>

                {errorMsg && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                    {errorMsg}
                  </div>
                )}

                {order.buyer_confirmed_at ? (
                  <div className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-3 text-xs text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200">
                    <div className="flex items-start gap-2 font-semibold">
                      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span>
                        Đã gửi xác nhận chuyển khoản tới Admin! Admin duyệt thủ công nên có thể
                        chậm một chút, bạn yên tâm nhaa! Hệ thống sẽ tự động mở khóa và gửi
                        thông báo chuông ngay khi đối soát xong.
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[11px] opacity-80">
                        Xác nhận lúc{' '}
                        {new Date(order.buyer_confirmed_at).toLocaleTimeString('vi-VN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      <button
                        type="button"
                        disabled={checkingStatus}
                        onClick={() => void handleCheckStatusNow()}
                        className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-700 shadow-2xs hover:bg-emerald-100 disabled:opacity-60 dark:bg-slate-900 dark:text-emerald-300"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${checkingStatus ? 'animate-spin' : ''}`}
                        />
                        Kiểm tra mở khóa
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={confirming}
                    onClick={() => void handleBuyerConfirm()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-md transition hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {confirming ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    Tôi đã chuyển khoản
                  </button>
                )}

                <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-slate-400 dark:text-slate-500">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  Gặp trục trặc? Báo mã{' '}
                  <strong className="font-mono text-slate-600 dark:text-slate-300">
                    {order.order_code}
                  </strong>{' '}
                  cho Admin để được hỗ trợ ngay.
                </p>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
};
