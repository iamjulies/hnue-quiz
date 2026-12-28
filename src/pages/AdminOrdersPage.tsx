import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BadgeDollarSign,
  CheckCircle2,
  Clock,
  Gift,
  Loader2,
  LockOpen,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { isAdminEmail } from '../lib/admin';
import {
  activateCollectionOrderByAdmin,
  cancelCollectionOrderByAdmin,
  fetchAdminCollectionOrders,
  fetchAdminCollectionUnlocks,
  grantCollectionUnlockByEmail,
  restoreCancelledCollectionOrder,
  type AdminUnlockRecord,
} from '../lib/collectionOrders';
import { formatVnd } from '../lib/donations';
import { fetchPublicCollections, fetchUserCollections } from '../lib/quizCollections';
import { normalizeVietnamese } from '../lib/vietnamese';
import type { AdminCollectionOrderRow, QuizCollection } from '../types/database';
import { CustomSelect } from '../components/CustomSelect';
import { UserAvatar } from '../components/UserAvatar';

type OrderFilterTab = 'pending' | 'paid' | 'cancelled' | 'all';

export const AdminOrdersPage: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = isAdminEmail(user?.email);

  const [orders, setOrders] = useState<AdminCollectionOrderRow[]>([]);
  const [unlocks, setUnlocks] = useState<AdminUnlockRecord[]>([]);
  const [collections, setCollections] = useState<QuizCollection[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusBanner, setStatusBanner] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const [tab, setTab] = useState<OrderFilterTab>('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  // Manual gift / unlock form
  const [giftEmail, setGiftEmail] = useState('');
  const [giftCollectionId, setGiftCollectionId] = useState('');
  const [giftBusy, setGiftBusy] = useState(false);

  const loadData = useCallback(
    async (silent = false) => {
      if (!isAdmin || !user?.id) return;
      if (silent) setRefreshing(true);
      else setLoading(true);
      setErrorMsg('');
      try {
        const [ordRows, unlockRows, pubCols, myCols] = await Promise.all([
          fetchAdminCollectionOrders(),
          fetchAdminCollectionUnlocks(),
          fetchPublicCollections({ bypassCache: true }).catch(() => [] as QuizCollection[]),
          fetchUserCollections(user.id).catch(() => [] as QuizCollection[]),
        ]);
        setOrders(ordRows);
        setUnlocks(unlockRows);

        const colMap = new Map<string, QuizCollection>();
        for (const c of pubCols) colMap.set(c.id, c);
        for (const c of myCols) colMap.set(c.id, c);
        const sortedCols = Array.from(colMap.values()).sort((a, b) => {
          const ap = Number(a.price_vnd ?? 0) > 0 ? 1 : 0;
          const bp = Number(b.price_vnd ?? 0) > 0 ? 1 : 0;
          if (bp !== ap) return bp - ap;
          return a.title.localeCompare(b.title, 'vi');
        });
        setCollections(sortedCols);
        if (!giftCollectionId && sortedCols.length > 0) {
          setGiftCollectionId(sortedCols[0].id);
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Không thể tải dữ liệu đơn hàng. Hãy kiểm tra đã chạy SQL migration 20261251 chưa.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [giftCollectionId, isAdmin, user?.id],
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const kpis = useMemo(() => {
    let paidRevenue = 0;
    let paidCount = 0;
    let pendingCount = 0;
    let cancelledCount = 0;
    let buyerConfirmedPending = 0;
    for (const o of orders) {
      if (o.status === 'paid') {
        paidRevenue += Number(o.amount_vnd || 0);
        paidCount += 1;
      } else if (o.status === 'pending') {
        pendingCount += 1;
        if (o.buyer_confirmed_at) buyerConfirmedPending += 1;
      } else if (o.status === 'cancelled') {
        cancelledCount += 1;
      }
    }
    return {
      paidRevenue,
      paidCount,
      pendingCount,
      cancelledCount,
      buyerConfirmedPending,
      totalUnlocks: unlocks.length,
    };
  }, [orders, unlocks.length]);

  const filteredOrders = useMemo(() => {
    const qNorm = normalizeVietnamese(searchQuery);
    return orders.filter((o) => {
      if (tab === 'pending' && o.status !== 'pending') return false;
      if (tab === 'paid' && o.status !== 'paid') return false;
      if (tab === 'cancelled' && o.status !== 'cancelled') return false;
      if (qNorm) {
        const hay = normalizeVietnamese(
          `${o.order_code} ${o.buyer_name} ${o.buyer_email} ${o.buyer_class} ${o.collection_title}`,
        );
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });
  }, [orders, searchQuery, tab]);

  const collectionOptions = useMemo(
    () =>
      collections.map((c) => {
        const price = Math.max(0, Number(c.price_vnd ?? 0));
        return {
          value: c.id,
          label: price > 0 ? `${c.title} (${formatVnd(price)})` : `${c.title} (Miễn phí)`,
        };
      }),
    [collections],
  );

  const handleActivate = async (order: AdminCollectionOrderRow) => {
    if (!user?.id || busyOrderId) return;
    setBusyOrderId(order.id);
    setStatusBanner(null);
    try {
      await activateCollectionOrderByAdmin(order, user.id);
      setStatusBanner({
        type: 'ok',
        text: `Đã kích hoạt đơn ${order.order_code} — mở khóa "${order.collection_title}" cho ${order.buyer_name}!`,
      });
      await loadData(true);
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể kích hoạt đơn lúc này.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleCancel = async (order: AdminCollectionOrderRow) => {
    if (busyOrderId) return;
    if (
      !window.confirm(
        `Xác nhận hủy đơn ${order.order_code} (${formatVnd(order.amount_vnd)}) của ${order.buyer_name}?`,
      )
    ) {
      return;
    }
    setBusyOrderId(order.id);
    setStatusBanner(null);
    try {
      await cancelCollectionOrderByAdmin(order.id);
      setStatusBanner({
        type: 'ok',
        text: `Đã hủy đơn ${order.order_code}.`,
      });
      await loadData(true);
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể hủy đơn.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleRestore = async (order: AdminCollectionOrderRow) => {
    if (busyOrderId) return;
    setBusyOrderId(order.id);
    setStatusBanner(null);
    try {
      await restoreCancelledCollectionOrder(order.id);
      setStatusBanner({
        type: 'ok',
        text: `Đã khôi phục đơn ${order.order_code} về trạng thái chờ duyệt.`,
      });
      await loadData(true);
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể khôi phục đơn hàng.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleGrantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!giftEmail.trim() || !giftCollectionId || giftBusy) return;
    setGiftBusy(true);
    setStatusBanner(null);
    try {
      const res = await grantCollectionUnlockByEmail(giftEmail, giftCollectionId);
      setStatusBanner({
        type: 'ok',
        text: res.already_unlocked
          ? `${res.buyer_name} (${res.buyer_email}) đã được mở khóa tuyển tập này từ trước.`
          : `Đã tặng / mở khóa tuyển tập cho ${res.buyer_name} (${res.buyer_email}) và gửi thông báo chuông!`,
      });
      setGiftEmail('');
      await loadData(true);
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể mở khóa thủ công.',
      });
    } finally {
      setGiftBusy(false);
    }
  };

  if (!isAdmin) {
    return null;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Link
              to="/user/profile"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Hồ sơ
            </Link>
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              <ShieldCheck className="h-3.5 w-3.5" /> Admin Only
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">
            Quản trị Doanh thu &amp; Đơn hàng Tuyển tập
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Đối soát mã chuyển khoản MUA-XXXX, kích hoạt mở khóa 1 chạm và cấp quyền thủ công qua email.
          </p>
        </div>

        <button
          type="button"
          disabled={refreshing || loading}
          onClick={() => void loadData(true)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Làm mới
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div
          style={{ '--stagger-i': 0 } as React.CSSProperties}
          className="hnue-glass-card hnue-spotlight-card hnue-stagger-in rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/90 to-white p-5 shadow-xs dark:border-emerald-900/50 dark:from-emerald-950/30 dark:to-slate-900"
        >
          <div className="flex items-center justify-between text-xs font-bold text-emerald-700 dark:text-emerald-300">
            <span>Tổng doanh thu (Đã thanh toán)</span>
            <BadgeDollarSign className="h-4 w-4" />
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
            {formatVnd(kpis.paidRevenue)}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Từ {kpis.paidCount} đơn hàng đã kích hoạt
          </p>
        </div>

        <div
          style={{ '--stagger-i': 1 } as React.CSSProperties}
          className="hnue-glass-card hnue-spotlight-card hnue-stagger-in rounded-2xl border border-amber-200/80 bg-gradient-to-br from-amber-50/90 to-white p-5 shadow-xs dark:border-amber-900/50 dark:from-amber-950/30 dark:to-slate-900"
        >
          <div className="flex items-center justify-between text-xs font-bold text-amber-700 dark:text-amber-300">
            <span>Đơn chờ đối soát</span>
            <Clock className="h-4 w-4" />
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
            {kpis.pendingCount}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {kpis.buyerConfirmedPending > 0
              ? `${kpis.buyerConfirmedPending} đơn khách đã bấm "Tôi đã chuyển khoản"`
              : 'Chưa có đơn mới xác nhận'}
          </p>
        </div>

        <div
          style={{ '--stagger-i': 2 } as React.CSSProperties}
          className="hnue-glass-card hnue-spotlight-card hnue-stagger-in rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/90 to-white p-5 shadow-xs dark:border-indigo-900/50 dark:from-indigo-950/30 dark:to-slate-900"
        >
          <div className="flex items-center justify-between text-xs font-bold text-indigo-700 dark:text-indigo-300">
            <span>Tổng lượt mở khóa</span>
            <LockOpen className="h-4 w-4" />
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">
            {kpis.totalUnlocks}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Bao gồm cả đơn VietQR &amp; lượt Admin tặng thủ công
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {statusBanner && (
        <div
          className={`flex items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-xs font-semibold ${
            statusBanner.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
          }`}
        >
          <span>{statusBanner.text}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="rounded p-0.5 hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Manual Gift / Unlock Form */}
      <form
        onSubmit={handleGrantSubmit}
        className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-indigo-200/80 bg-indigo-50/40 p-5 dark:border-indigo-900/50 dark:bg-indigo-950/20"
      >
        <div className="mb-3 flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
          <Gift className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <span>🎁 Tặng / Mở khóa thủ công theo Email</span>
        </div>
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
          <input
            type="email"
            required
            value={giftEmail}
            onChange={(e) => setGiftEmail(e.target.value)}
            placeholder="Nhập email tài khoản (VD: sv@hnue.edu.vn)..."
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 sm:text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <CustomSelect
            value={giftCollectionId}
            onChange={setGiftCollectionId}
            options={collectionOptions}
            searchable
            searchPlaceholder="Tìm tuyển tập..."
            placeholder="Chọn tuyển tập cần mở khóa..."
            ariaLabel="Chọn tuyển tập để mở khóa thủ công"
          />
          <button
            type="submit"
            disabled={giftBusy || !giftEmail.trim() || !giftCollectionId}
            className="hnue-cta-gloss hnue-spring-btn inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
          >
            {giftBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LockOpen className="h-3.5 w-3.5" />
            )}
            Mở khóa ngay
          </button>
        </div>
      </form>

      {/* Filter & Search Bar */}
      <div className="hnue-glass-surface flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white/95 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900/95">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-bold dark:border-slate-800 dark:bg-slate-950">
          {(
            [
              { id: 'pending', label: `Chờ kích hoạt (${kpis.pendingCount})` },
              { id: 'paid', label: `Đã kích hoạt (${kpis.paidCount})` },
              { id: 'cancelled', label: `Đã hủy (${kpis.cancelledCount})` },
              { id: 'all', label: `Tất cả (${orders.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`hnue-spring-btn rounded-lg px-3 py-1.5 ${
                tab === item.id
                  ? 'hnue-tab-active bg-indigo-600 text-white'
                  : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm mã MUA-XXXX, tên, email, tuyển tập..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-8 pl-9 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white sm:text-sm dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-0.5 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Orders List */}
      <div className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-4 shadow-xs sm:p-6 dark:border-slate-800 dark:bg-slate-900/95">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" /> Đang tải danh sách đơn hàng...
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Không có đơn hàng nào khớp bộ lọc hiện tại.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredOrders.map((order) => {
              const isPending = order.status === 'pending';
              const isPaid = order.status === 'paid';
              const isCancelled = order.status === 'cancelled';
              const isBusy = busyOrderId === order.id;

              return (
                <div
                  key={order.id}
                  className={`hnue-glass-card hnue-spotlight-card flex flex-col justify-between gap-4 rounded-2xl border p-4 lg:flex-row lg:items-center ${
                    isPending && order.buyer_confirmed_at
                      ? 'border-amber-300 bg-amber-50/45 dark:border-amber-800/70 dark:bg-amber-950/20'
                      : 'border-slate-200/80 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <UserAvatar
                      src={order.buyer_avatar_url}
                      name={order.buyer_name}
                      size="md"
                      className="shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-slate-900 px-2 py-0.5 font-mono text-xs font-extrabold text-white dark:bg-slate-800">
                          {order.order_code}
                        </span>
                        <span className="text-sm font-black text-indigo-700 dark:text-indigo-300">
                          {formatVnd(order.amount_vnd)}
                        </span>
                        {isPaid ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" /> Đã mở khóa
                          </span>
                        ) : isPending ? (
                          order.buyer_confirmed_at ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                              <Clock className="h-3 w-3" /> Khách báo đã CK
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              Chờ chuyển khoản
                            </span>
                          )
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                            <XCircle className="h-3 w-3" /> Đã hủy
                          </span>
                        )}
                      </div>

                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {order.buyer_name}
                        {order.buyer_class ? ` (${order.buyer_class})` : ''} •{' '}
                        <span className="font-mono font-normal text-slate-500 dark:text-slate-400">
                          {order.buyer_email}
                        </span>
                      </div>

                      <div className="text-xs text-slate-600 dark:text-slate-300">
                        Tuyển tập:{' '}
                        <Link
                          to={`/courses?tab=collections&collection=${order.collection_id}`}
                          className="font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                        >
                          {order.collection_title}
                        </Link>
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-slate-400">
                        <span>Tạo: {new Date(order.created_at).toLocaleString('vi-VN')}</span>
                        {order.buyer_confirmed_at && (
                          <span className="text-amber-700 dark:text-amber-300">
                            Báo CK: {new Date(order.buyer_confirmed_at).toLocaleString('vi-VN')}
                          </span>
                        )}
                        {order.activated_at && (
                          <span className="text-emerald-700 dark:text-emerald-300">
                            Kích hoạt: {new Date(order.activated_at).toLocaleString('vi-VN')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {isPending && (
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleActivate(order)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-60"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        ✅ Kích hoạt 1 chạm
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleCancel(order)}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-60 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Hủy đơn
                      </button>
                    </div>
                  )}

                  {isCancelled && (
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRestore(order)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="h-3.5 w-3.5" />
                        )}
                        ↩️ Khôi phục về chờ duyệt
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
