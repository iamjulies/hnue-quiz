import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  Heart,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import {
  DONATE_PACKAGES,
  formatNoodlePacks,
  formatVnd,
  generateTransferCode,
  isDonateAdminEmail,
  type DonatePackageCode,
} from '../lib/donations';
import { formatPresenceLabel, usePresence } from '../lib/presence';
import { supabase } from '../lib/supabase';
import type { Donation } from '../types/database';
import { CustomSelect } from './CustomSelect';
import { DonateModal } from './DonateModal';
import { EquippedBadgePill } from './EquippedBadgePill';
import { UserAvatar } from './UserAvatar';

interface AggregatedSupporter {
  key: string;
  userId: string | null;
  displayName: string;
  isAnonymous: boolean;
  totalAmount: number;
  donationCount: number;
  latestPaidAt: string;
  latestNote: string;
  profile: Donation['profile'] | null;
}

export const DonationsLeaderboardTab: React.FC = () => {
  const { user } = useAuth();
  const { canSeePresence, isUserOnline } = usePresence();
  const isAdmin = isDonateAdminEmail(user?.email);

  const [paidDonations, setPaidDonations] = useState<Donation[]>([]);
  const [pendingDonations, setPendingDonations] = useState<Donation[]>([]);
  const [loading, setLoading] = useState(true);
  const [donateOpen, setDonateOpen] = useState(false);

  // Admin manual form
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPkg, setManualPkg] = useState<DonatePackageCode>('mi_omachi');
  const [manualCustomAmount, setManualCustomAmount] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualAnon, setManualAnon] = useState(false);
  const [manualSaving, setManualSaving] = useState(false);
  const [adminActionId, setAdminActionId] = useState<string | null>(null);
  const [adminMsg, setAdminMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadDonations = useCallback(async () => {
    setLoading(true);
    try {
      const paidPromise = supabase
        .from('donations')
        .select(
          'id, user_id, donor_name, is_anonymous, amount, package_code, transfer_code, sepay_tx_id, status, source, note, created_at, paid_at, profile:profiles(id, full_name, student_class, faculty, school, avatar_url, equipped_badge_id, last_seen_at, show_active_status)',
        )
        .eq('status', 'paid')
        .order('paid_at', { ascending: false })
        .limit(300);

      const pendingPromise = isAdmin
        ? supabase
            .from('donations')
            .select(
              'id, user_id, donor_name, is_anonymous, amount, package_code, transfer_code, sepay_tx_id, status, source, note, created_at, paid_at',
            )
            .eq('status', 'pending')
            .order('created_at', { ascending: false })
            .limit(40)
        : Promise.resolve({ data: [], error: null });

      const [paidRes, pendingRes] = await Promise.all([paidPromise, pendingPromise]);

      if (!paidRes.error && Array.isArray(paidRes.data)) {
        setPaidDonations(paidRes.data as unknown as Donation[]);
      }
      if (!pendingRes.error && Array.isArray(pendingRes.data)) {
        setPendingDonations(pendingRes.data as unknown as Donation[]);
      }
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadDonations();
  }, [loadDonations]);

  // Realtime auto-refresh when any donation becomes paid
  useEffect(() => {
    const channel = supabase
      .channel('donations-hall-of-fame')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'donations' },
        () => {
          void loadDonations();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadDonations]);

  const supporters = useMemo<AggregatedSupporter[]>(() => {
    const map = new Map<string, AggregatedSupporter>();

    for (const d of paidDonations) {
      const isAnon = Boolean(d.is_anonymous);
      const key = isAnon
        ? `anon:${d.id}`
        : d.user_id
          ? `user:${d.user_id}`
          : `guest:${d.donor_name.trim().toLowerCase() || d.id}`;
      const displayName = isAnon
        ? 'Bạn ẩn danh'
        : d.profile?.full_name?.trim() || d.donor_name.trim() || 'Bạn ẩn danh';
      const paidTs = d.paid_at || d.created_at;

      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          userId: isAnon ? null : d.user_id,
          displayName,
          isAnonymous: isAnon,
          totalAmount: Number(d.amount || 0),
          donationCount: 1,
          latestPaidAt: paidTs,
          latestNote: d.note?.trim() || '',
          profile: isAnon ? null : (d.profile ?? null),
        });
      } else {
        existing.totalAmount += Number(d.amount || 0);
        existing.donationCount += 1;
        if (new Date(paidTs).getTime() > new Date(existing.latestPaidAt).getTime()) {
          existing.latestPaidAt = paidTs;
          if (d.note?.trim()) {
            existing.latestNote = d.note.trim();
          }
        } else if (!existing.latestNote && d.note?.trim()) {
          existing.latestNote = d.note.trim();
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (b.totalAmount !== a.totalAmount) return b.totalAmount - a.totalAmount;
      return new Date(b.latestPaidAt).getTime() - new Date(a.latestPaidAt).getTime();
    });
  }, [paidDonations]);

  const totals = useMemo(() => {
    const totalAmount = paidDonations.reduce((sum, d) => sum + Number(d.amount || 0), 0);
    return {
      totalAmount,
      totalCount: paidDonations.length,
      supportersCount: supporters.length,
    };
  }, [paidDonations, supporters.length]);

  const handleApprovePending = async (item: Donation) => {
    if (!isAdmin || adminActionId) return;
    setAdminActionId(item.id);
    setAdminMsg(null);
    try {
      const { error } = await supabase
        .from('donations')
        .update({
          status: 'paid',
          source: 'manual',
          paid_at: new Date().toISOString(),
        })
        .eq('id', item.id);

      if (error) throw error;
      setAdminMsg({
        type: 'ok',
        text: `Đã duyệt đơn ${item.transfer_code} (${formatVnd(item.amount)}) vào Bảng Vàng!`,
      });
      await loadDonations();
    } catch (err) {
      setAdminMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể duyệt đơn lúc này.',
      });
    } finally {
      setAdminActionId(null);
    }
  };

  const handleDeletePending = async (item: Donation) => {
    if (!isAdmin || adminActionId) return;
    setAdminActionId(item.id);
    setAdminMsg(null);
    try {
      const { error } = await supabase.from('donations').delete().eq('id', item.id);
      if (error) throw error;
      setPendingDonations((prev) => prev.filter((p) => p.id !== item.id));
    } catch (err) {
      setAdminMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể xóa đơn.',
      });
    } finally {
      setAdminActionId(null);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setAdminMsg(null);

    const amount =
      manualPkg === 'custom'
        ? Math.round(Number(manualCustomAmount.replace(/\D/g, '')))
        : (DONATE_PACKAGES.find((p) => p.code === manualPkg)?.amount ?? 20000);

    if (!Number.isFinite(amount) || amount < 1000) {
      setAdminMsg({ type: 'err', text: 'Vui lòng nhập số tiền hợp lệ (>= 1.000đ).' });
      return;
    }

    const cleanName = manualAnon
      ? 'Bạn ẩn danh'
      : manualName.trim() || 'Bạn ẩn danh';

    setManualSaving(true);
    try {
      const { error } = await supabase.from('donations').insert({
        user_id: null,
        donor_name: cleanName,
        is_anonymous: manualAnon,
        amount,
        package_code: manualPkg,
        transfer_code: generateTransferCode(),
        status: 'paid',
        source: 'manual',
        note: manualNote.trim(),
        paid_at: new Date().toISOString(),
      });

      if (error) throw error;
      setManualName('');
      setManualCustomAmount('');
      setManualNote('');
      setManualAnon(false);
      setShowManualForm(false);
      setAdminMsg({
        type: 'ok',
        text: `Đã ghi nhận thủ công ${formatVnd(amount)} từ ${cleanName}!`,
      });
      await loadDonations();
    } catch (err) {
      setAdminMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể lưu ghi nhận thủ công.',
      });
    } finally {
      setManualSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Summary & CTA Banner */}
      <div className="flex flex-col justify-between gap-4 rounded-3xl border border-amber-200/80 bg-gradient-to-br from-amber-50 via-orange-50/70 to-rose-50/70 p-5 sm:flex-row sm:items-center sm:p-6 dark:border-amber-800/50 dark:from-amber-950/30 dark:via-slate-900 dark:to-slate-900 love:border-pink-200 love:from-pink-50 love:to-rose-50">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-3 py-1 text-[11px] font-extrabold text-amber-700 shadow-2xs dark:bg-slate-900/80 dark:text-amber-300 love:text-pink-600">
            <Sparkles className="h-3.5 w-3.5" /> Bảng Vàng Tiếp Sức HNUE Quiz
          </div>
          <h2 className="text-lg font-black text-slate-900 sm:text-xl dark:text-white love:text-[#3b1d36]">
            {totals.totalCount > 0
              ? `Đã nhận ${formatNoodlePacks(totals.totalAmount)} (${formatVnd(totals.totalAmount)}) từ ${totals.supportersCount} nhà tiếp sức!`
              : 'Cùng tiếp sức cho HNUE Quiz luôn miễn phí & mượt mà'}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 love:text-[#6d4c64]">
            Mọi đóng góp đều hoàn toàn tự nguyện để duy trì server, tên miền và các tính năng mới cho sinh viên.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDonateOpen(true)}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-3 text-sm font-extrabold text-white shadow-md shadow-amber-500/20 transition hover:from-amber-600 hover:to-orange-600 love:from-pink-500 love:to-rose-500 love:shadow-pink-500/20"
        >
          <span>🍜</span>
          <span>Mời dev gói mì</span>
        </button>
      </div>

      {/* Admin Moderation & Manual Entry */}
      {isAdmin && (
        <section className="space-y-4 rounded-3xl border border-indigo-200 bg-indigo-50/40 p-5 dark:border-indigo-900/60 dark:bg-indigo-950/20 love:border-pink-200 love:bg-pink-50/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-indigo-600 dark:text-indigo-400 love:text-pink-600" />
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Quản lý Donate (Admin)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Duyệt đơn chưa khớp mã tự động hoặc ghi nhận chuyển khoản thủ công
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowManualForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700 love:bg-pink-500 love:hover:bg-pink-600"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Ghi nhận thủ công</span>
            </button>
          </div>

          {adminMsg && (
            <div
              className={`rounded-xl px-3 py-2 text-xs font-semibold ${
                adminMsg.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
              }`}
            >
              {adminMsg.text}
            </div>
          )}

          {showManualForm && (
            <form
              onSubmit={handleManualSubmit}
              className="grid gap-3 rounded-2xl border border-indigo-200/80 bg-white p-4 sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-900 love:border-pink-200"
            >
              <div className="sm:col-span-4">
                <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                  Tên người ủng hộ
                </label>
                <input
                  type="text"
                  value={manualName}
                  disabled={manualAnon}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="VD: Nguyễn Minh Anh"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                  Gói mì / Số tiền
                </label>
                <CustomSelect<DonatePackageCode>
                  value={manualPkg}
                  onChange={setManualPkg}
                  size="sm"
                  options={DONATE_PACKAGES.map((p) => ({
                    value: p.code,
                    label: `${p.label} — ${p.subtitle}`,
                  }))}
                />
              </div>
              {manualPkg === 'custom' && (
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                    Số tiền (VNĐ)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={manualCustomAmount}
                    onChange={(e) => setManualCustomAmount(e.target.value.replace(/\D/g, ''))}
                    placeholder="30000"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                  />
                </div>
              )}
              <div className={manualPkg === 'custom' ? 'sm:col-span-3' : 'sm:col-span-5'}>
                <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                  Lời nhắn (tùy chọn)
                </label>
                <input
                  type="text"
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder="Lời nhắn..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-12">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={manualAnon}
                    onChange={(e) => setManualAnon(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  <span>Ghi nhận ẩn danh</span>
                </label>
                <button
                  type="submit"
                  disabled={manualSaving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                >
                  {manualSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  <span>Cộng thẳng vào Bảng Vàng</span>
                </button>
              </div>
            </form>
          )}

          {pendingDonations.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-300">
                <Clock className="h-3.5 w-3.5" />
                <span>Đơn đang chờ xác nhận ({pendingDonations.length})</span>
              </div>
              <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {pendingDonations.map((item) => {
                  const busy = adminActionId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                            {item.transfer_code}
                          </span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {item.is_anonymous ? 'Bạn ẩn danh' : item.donor_name}
                          </span>
                          <span className="font-extrabold text-amber-600 dark:text-amber-400">
                            {formatVnd(item.amount)}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {new Date(item.created_at).toLocaleString('vi-VN')}
                          </span>
                        </div>
                        {item.note && (
                          <p className="truncate text-[11px] italic text-slate-500">
                            “{item.note}”
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleApprovePending(item)}
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {busy ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                          <span>Duyệt đã nhận tiền</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeletePending(item)}
                          title="Xóa đơn rác"
                          className="rounded-xl border border-slate-200 p-1.5 text-slate-400 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Hall of Fame List */}
      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800 love:border-pink-100">
          <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
            <Heart className="h-4 w-4 fill-rose-500 text-rose-500" />
            <span>Danh sách Nhà Tiếp Sức</span>
          </div>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Xếp theo tổng tiếp sức
          </span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs font-semibold text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Đang tải Bảng Vàng Tiếp Sức...</span>
          </div>
        ) : supporters.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            Chưa có lượt tiếp sức nào được ghi nhận. Hãy là người đầu tiên mở bát gói mì nhé! 🍜
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 love:divide-pink-100">
            {supporters.map((item, idx) => {
              const rank = idx + 1;
              const online =
                item.userId && item.profile
                  ? isUserOnline(
                      item.userId,
                      item.profile.show_active_status,
                      item.profile.last_seen_at,
                    )
                  : false;
              const presence =
                item.userId && item.profile
                  ? formatPresenceLabel(
                      online,
                      item.profile.last_seen_at,
                      canSeePresence && item.profile.show_active_status !== false,
                    )
                  : null;

              return (
                <div
                  key={item.key}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-slate-50/70 dark:hover:bg-slate-800/40 love:hover:bg-pink-50/40"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center text-sm font-black">
                      {rank === 1
                        ? '🥇'
                        : rank === 2
                          ? '🥈'
                          : rank === 3
                            ? '🥉'
                            : `#${rank}`}
                    </div>

                    <UserAvatar
                      src={item.isAnonymous ? null : item.profile?.avatar_url}
                      name={item.displayName}
                      size="md"
                      rankFrame={rank <= 3 ? (rank as 1 | 2 | 3) : null}
                      isOnline={online}
                      offlineBadge={presence?.shortBadge ?? null}
                    />

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.userId && !item.isAnonymous ? (
                          <Link
                            to={`/user/${item.userId}`}
                            className="truncate text-sm font-extrabold text-slate-900 hover:text-indigo-600 hover:underline dark:text-white dark:hover:text-indigo-400"
                          >
                            {item.displayName}
                          </Link>
                        ) : (
                          <span className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                            {item.displayName}
                          </span>
                        )}
                        {!item.isAnonymous && item.profile?.equipped_badge_id && (
                          <EquippedBadgePill badgeId={item.profile.equipped_badge_id} compact />
                        )}
                        {item.donationCount > 1 && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                            {item.donationCount} lần
                          </span>
                        )}
                      </div>
                      {item.latestNote ? (
                        <p className="mt-0.5 line-clamp-1 text-xs italic text-slate-500 dark:text-slate-400">
                          &ldquo;{item.latestNote}&rdquo;
                        </p>
                      ) : (
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {new Date(item.latestPaidAt).toLocaleDateString('vi-VN')}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-sm font-black text-amber-600 dark:text-amber-400 love:text-pink-600">
                      {formatNoodlePacks(item.totalAmount)}
                    </div>
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      {formatVnd(item.totalAmount)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <DonateModal open={donateOpen} onClose={() => setDonateOpen(false)} />
    </div>
  );
};
