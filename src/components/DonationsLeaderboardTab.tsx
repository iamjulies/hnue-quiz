import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  Crown,
  Heart,
  Loader2,
  MessageCircleHeart,
  Plus,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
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
import { getVietnamPeriodBounds } from '../lib/leaderboardRewards';
import { formatPresenceLabel, usePresence } from '../lib/presence';
import { supabase } from '../lib/supabase';
import type { Donation, Profile } from '../types/database';
import { CustomSelect } from './CustomSelect';
import { DonateModal } from './DonateModal';
import { EquippedBadgePill } from './EquippedBadgePill';
import { SearchableCombobox, type ComboboxOption } from './SearchableCombobox';
import { UserAvatar } from './UserAvatar';

const MONTHLY_SERVER_GOAL_VND = 500_000;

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

type AdminMemberOption = Pick<Profile, 'id' | 'full_name' | 'student_class' | 'faculty' | 'avatar_url'>;

const PODIUM_STYLES: Record<
  1 | 2 | 3,
  {
    title: string;
    cardCls: string;
    badgeCls: string;
    medal: string;
  }
> = {
  1: {
    title: 'Mạnh Thường Quân',
    medal: '🥇',
    cardCls:
      'border-amber-300/90 bg-gradient-to-br from-amber-50/95 via-yellow-50/70 to-orange-50/80 shadow-md shadow-amber-500/10 dark:border-amber-700/70 dark:from-amber-950/45 dark:via-slate-900 dark:to-orange-950/30 love:border-amber-300 love:from-amber-50/80 love:via-[#fffbfc] love:to-pink-50/70',
    badgeCls:
      'bg-amber-100 text-amber-800 border-amber-300/80 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-700/60 love:bg-amber-100 love:text-amber-900',
  },
  2: {
    title: 'Đỡ Đầu Server',
    medal: '🥈',
    cardCls:
      'border-slate-300/90 bg-gradient-to-br from-slate-50 via-white to-sky-50/80 shadow-sm dark:border-slate-700 dark:from-slate-800/70 dark:via-slate-900 dark:to-sky-950/30 love:border-pink-200 love:from-sky-50/60 love:via-[#fffbfc] love:to-pink-50/60',
    badgeCls:
      'bg-slate-100 text-slate-700 border-slate-300/80 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600 love:bg-sky-50 love:text-sky-800 love:border-sky-200',
  },
  3: {
    title: 'Tiếp Sức Mùa Thi',
    medal: '🥉',
    cardCls:
      'border-orange-200/90 bg-gradient-to-br from-orange-50/85 via-white to-rose-50/70 shadow-sm dark:border-orange-800/60 dark:from-orange-950/35 dark:via-slate-900 dark:to-rose-950/25 love:border-rose-200 love:from-rose-50/70 love:via-[#fffbfc] love:to-amber-50/50',
    badgeCls:
      'bg-orange-100/90 text-orange-800 border-orange-300/70 dark:bg-orange-950/60 dark:text-orange-200 dark:border-orange-700/60 love:bg-rose-50 love:text-rose-800 love:border-rose-200',
  },
};

export const DonationsLeaderboardTab: React.FC = () => {
  const { user } = useAuth();
  const { canSeePresence, isUserOnline } = usePresence();
  const isAdmin = isDonateAdminEmail(user?.email);

  const [paidDonations, setPaidDonations] = useState<Donation[]>([]);
  const [adminTxList, setAdminTxList] = useState<Donation[]>([]);
  const [adminProfiles, setAdminProfiles] = useState<AdminMemberOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [donateOpen, setDonateOpen] = useState(false);

  // Admin manual form
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualMode, setManualMode] = useState<'member' | 'guest'>('member');
  const [manualSelectedLabel, setManualSelectedLabel] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualPkg, setManualPkg] = useState<DonatePackageCode>('mi_omachi');
  const [manualCustomAmount, setManualCustomAmount] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualAnon, setManualAnon] = useState(false);
  const [manualSaving, setManualSaving] = useState(false);

  const [adminActionId, setAdminActionId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [adminFilter, setAdminFilter] = useState<'all' | 'pending' | 'paid'>('all');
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

      const adminTxPromise = isAdmin
        ? supabase
            .from('donations')
            .select(
              'id, user_id, donor_name, is_anonymous, amount, package_code, transfer_code, sepay_tx_id, status, source, note, created_at, paid_at',
            )
            .order('created_at', { ascending: false })
            .limit(60)
        : Promise.resolve({ data: [], error: null });

      const adminProfilesPromise =
        isAdmin && adminProfiles.length === 0
          ? supabase
              .from('profiles')
              .select('id, full_name, student_class, faculty, avatar_url')
              .order('full_name', { ascending: true })
              .limit(400)
          : Promise.resolve({ data: null, error: null });

      const [paidRes, adminTxRes, profRes] = await Promise.all([
        paidPromise,
        adminTxPromise,
        adminProfilesPromise,
      ]);

      if (!paidRes.error && Array.isArray(paidRes.data)) {
        setPaidDonations(paidRes.data as unknown as Donation[]);
      }
      if (!adminTxRes.error && Array.isArray(adminTxRes.data)) {
        setAdminTxList(adminTxRes.data as unknown as Donation[]);
      }
      if (!profRes.error && Array.isArray(profRes.data)) {
        setAdminProfiles(profRes.data as AdminMemberOption[]);
      }
    } finally {
      setLoading(false);
    }
  }, [adminProfiles.length, isAdmin]);

  useEffect(() => {
    void loadDonations();
  }, [loadDonations]);

  // Realtime auto-refresh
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

  const memberComboOptions = useMemo<ComboboxOption[]>(() => {
    return adminProfiles.map((p) => {
      const affiliation = [p.student_class?.trim(), p.faculty?.trim()].filter(Boolean).join(' • ');
      return {
        name: affiliation ? `${p.full_name} (${affiliation})` : p.full_name,
        abbr: p.student_class?.trim() || undefined,
      };
    });
  }, [adminProfiles]);

  const selectedAdminMember = useMemo(() => {
    if (!manualSelectedLabel) return null;
    return (
      adminProfiles.find((p) => {
        const affiliation = [p.student_class?.trim(), p.faculty?.trim()].filter(Boolean).join(' • ');
        const label = affiliation ? `${p.full_name} (${affiliation})` : p.full_name;
        return label === manualSelectedLabel;
      }) ?? null
    );
  }, [adminProfiles, manualSelectedLabel]);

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

  const top3Supporters = useMemo(() => supporters.slice(0, 3), [supporters]);
  const restSupporters = useMemo(() => supporters.slice(3), [supporters]);

  const gratitudeNotes = useMemo(() => {
    return paidDonations
      .filter((d) => Boolean(d.note?.trim()))
      .slice(0, 6);
  }, [paidDonations]);

  const totals = useMemo(() => {
    const totalAmount = paidDonations.reduce((sum, d) => sum + Number(d.amount || 0), 0);
    const { currMonthStartMs, currMonthEndMs } = getVietnamPeriodBounds();
    const currentMonthAmount = paidDonations.reduce((sum, d) => {
      const ts = new Date(d.paid_at || d.created_at).getTime();
      return ts >= currMonthStartMs && ts < currMonthEndMs ? sum + Number(d.amount || 0) : sum;
    }, 0);
    const goalPercent = Math.min(
      100,
      Math.round((currentMonthAmount / MONTHLY_SERVER_GOAL_VND) * 100),
    );
    return {
      totalAmount,
      totalCount: paidDonations.length,
      supportersCount: supporters.length,
      currentMonthAmount,
      goalPercent,
    };
  }, [paidDonations, supporters.length]);

  const pendingCount = useMemo(
    () => adminTxList.filter((d) => d.status === 'pending').length,
    [adminTxList],
  );

  const filteredAdminTx = useMemo(() => {
    const list =
      adminFilter === 'all'
        ? [...adminTxList].sort((a, b) => {
            if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
            return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
          })
        : adminTxList.filter((d) => d.status === adminFilter);
    return list.slice(0, 30);
  }, [adminFilter, adminTxList]);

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

  const handleDeleteDonation = async (item: Donation) => {
    if (!isAdmin || adminActionId) return;
    setAdminActionId(item.id);
    setAdminMsg(null);
    try {
      const { error } = await supabase.from('donations').delete().eq('id', item.id);
      if (error) throw error;
      setConfirmDeleteId(null);
      setAdminTxList((prev) => prev.filter((p) => p.id !== item.id));
      setPaidDonations((prev) => prev.filter((p) => p.id !== item.id));
      setAdminMsg({
        type: 'ok',
        text: `Đã xóa giao dịch ${item.transfer_code} (${formatVnd(item.amount)}).`,
      });
    } catch (err) {
      setAdminMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Không thể xóa giao dịch.',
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

    if (manualMode === 'member' && !manualAnon && !selectedAdminMember) {
      setAdminMsg({
        type: 'err',
        text: 'Vui lòng chọn thành viên trong danh sách hoặc chuyển sang tab Khách.',
      });
      return;
    }

    const targetUserId = manualMode === 'member' && selectedAdminMember ? selectedAdminMember.id : null;
    const cleanName = manualAnon
      ? 'Bạn ẩn danh'
      : manualMode === 'member' && selectedAdminMember
        ? selectedAdminMember.full_name
        : manualName.trim() || 'Bạn ẩn danh';

    setManualSaving(true);
    try {
      const { error } = await supabase.from('donations').insert({
        user_id: targetUserId,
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
      setManualSelectedLabel('');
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
      {/* Warm Hero Banner + Monthly Server Goal */}
      <div className="rounded-3xl border border-amber-200/80 bg-gradient-to-br from-amber-50 via-orange-50/75 to-rose-50/70 p-5 shadow-xs sm:p-6 dark:border-amber-800/50 dark:from-amber-950/35 dark:via-slate-900 dark:to-slate-900 love:border-pink-200 love:from-pink-50 love:via-[#fffbfc] love:to-amber-50/60">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/85 px-3 py-1 text-[11px] font-extrabold text-amber-700 shadow-2xs dark:bg-slate-900/85 dark:text-amber-300 love:text-pink-600">
              <Sparkles className="h-3.5 w-3.5" /> Bảng Vàng Tri Ân • Tiếp Sức HNUE Quiz
            </div>
            <h2 className="text-xl font-black tracking-tight text-slate-900 sm:text-2xl dark:text-white love:text-[#3b1d36]">
              {totals.totalCount > 0
                ? `${formatNoodlePacks(totals.totalAmount)} (${formatVnd(totals.totalAmount)}) từ ${totals.supportersCount} nhà hảo tâm`
                : 'Cùng tiếp sức duy trì HNUE Quiz miễn phí cho sinh viên'}
            </h2>
            <p className="max-w-2xl text-xs leading-relaxed text-slate-600 dark:text-slate-300 love:text-[#6d4c64]">
              Mọi sự đóng góp hoàn toàn tự nguyện đều được dùng để duy trì Server Supabase, tên miền và nâng cấp AI cho cả lớp.
            </p>

            {/* Monthly Goal Progress */}
            <div className="max-w-xl pt-1">
              <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-bold">
                <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                  <Server className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 love:text-pink-500" />
                  Mục tiêu Server &amp; Tên miền tháng này
                </span>
                <span className="text-amber-700 dark:text-amber-300 love:text-pink-600">
                  {formatVnd(totals.currentMonthAmount)} / {formatVnd(MONTHLY_SERVER_GOAL_VND)} (
                  {totals.goalPercent}%)
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/90 ring-1 ring-amber-200/70 dark:bg-slate-800 dark:ring-amber-900/50 love:ring-pink-200">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 transition-all duration-500 love:from-pink-400 love:to-rose-500"
                  style={{ width: `${totals.goalPercent}%` }}
                />
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
            <button
              type="button"
              onClick={() => setDonateOpen(true)}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-3 text-sm font-extrabold text-white shadow-md shadow-amber-500/20 transition hover:from-amber-600 hover:to-orange-600 love:from-pink-500 love:to-rose-500 love:shadow-pink-500/20"
            >
              <span>🍜</span>
              <span>Mời dev gói mì</span>
            </button>
            <span className="text-center text-[11px] font-medium text-slate-500 sm:text-right dark:text-slate-400">
              Quét VietQR • Tự động lên Bảng Vàng sau ~5s
            </span>
          </div>
        </div>
      </div>

      {/* Top 3 Supporters Podium */}
      {!loading && top3Supporters.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
            <Crown className="h-4 w-4 text-amber-500" />
            <span>Top Nhà Hảo Tâm Tri Ân</span>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {top3Supporters.map((item, idx) => {
              const rank = (idx + 1) as 1 | 2 | 3;
              const style = PODIUM_STYLES[rank];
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
                  className={`flex flex-col justify-between gap-3 rounded-3xl border p-4 transition ${style.cardCls}`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${style.badgeCls}`}
                      >
                        <span>{style.medal}</span>
                        <span>{style.title}</span>
                      </span>
                      {item.donationCount > 1 && (
                        <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800/80 dark:text-slate-300">
                          {item.donationCount} lần
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <UserAvatar
                        src={item.isAnonymous ? null : item.profile?.avatar_url}
                        name={item.displayName}
                        size="md"
                        rankFrame={rank}
                        isOnline={online}
                        offlineBadge={presence?.shortBadge ?? null}
                      />
                      <div className="min-w-0 flex-1">
                        {item.userId && !item.isAnonymous ? (
                          <Link
                            to={`/user/${item.userId}`}
                            className="block truncate text-sm font-black text-slate-900 hover:text-indigo-600 hover:underline dark:text-white dark:hover:text-indigo-400"
                          >
                            {item.displayName}
                          </Link>
                        ) : (
                          <div className="truncate text-sm font-black text-slate-900 dark:text-white">
                            {item.displayName}
                          </div>
                        )}
                        {!item.isAnonymous && item.profile?.equipped_badge_id && (
                          <div className="mt-0.5">
                            <EquippedBadgePill badgeId={item.profile.equipped_badge_id} compact />
                          </div>
                        )}
                      </div>
                    </div>

                    {item.latestNote && (
                      <p className="line-clamp-2 rounded-2xl bg-white/75 px-3 py-2 text-xs italic text-slate-600 dark:bg-slate-950/50 dark:text-slate-300 love:bg-white/90">
                        &ldquo;{item.latestNote}&rdquo;
                      </p>
                    )}
                  </div>

                  <div className="flex items-baseline justify-between border-t border-slate-200/60 pt-2.5 dark:border-slate-800/70">
                    <span className="text-xs font-extrabold text-amber-700 dark:text-amber-300 love:text-pink-600">
                      🍜 {formatNoodlePacks(item.totalAmount)}
                    </span>
                    <span className="text-sm font-black text-slate-900 dark:text-white">
                      {formatVnd(item.totalAmount)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Wall of Gratitude */}
      {!loading && gratitudeNotes.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
            <MessageCircleHeart className="h-4 w-4 text-rose-500" />
            <span>Góc Lời Nhắn Tri Ân</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {gratitudeNotes.map((d) => {
              const name = d.is_anonymous
                ? 'Bạn ẩn danh'
                : d.profile?.full_name?.trim() || d.donor_name || 'Bạn ẩn danh';
              return (
                <div
                  key={`note-${d.id}`}
                  className="flex flex-col justify-between gap-2 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]"
                >
                  <p className="text-xs leading-relaxed italic text-slate-700 dark:text-slate-200">
                    &ldquo;{d.note.trim()}&rdquo;
                  </p>
                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] dark:border-slate-800 love:border-pink-100">
                    <span className="truncate font-bold text-slate-900 dark:text-white">
                      — {name}
                    </span>
                    <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 font-extrabold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 love:bg-pink-50 love:text-pink-700">
                      {formatNoodlePacks(d.amount)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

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
                  Duyệt đơn chờ, ghi nhận thành viên/khách thủ công hoặc xóa giao dịch nhầm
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
              className="space-y-3 rounded-2xl border border-indigo-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 love:border-pink-200"
            >
              {/* Mode switcher: In-app member vs Guest */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setManualMode('member')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    manualMode === 'member'
                      ? 'bg-indigo-600 text-white love:bg-pink-500'
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>Thành viên trong app</span>
                </button>
                <button
                  type="button"
                  onClick={() => setManualMode('guest')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    manualMode === 'guest'
                      ? 'bg-indigo-600 text-white love:bg-pink-500'
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Người ngoài app / Khách</span>
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-12">
                <div className="sm:col-span-5">
                  <label className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                    {manualMode === 'member'
                      ? 'Tìm thành viên (Tên / Lớp / Khoa)'
                      : 'Tên người ủng hộ'}
                  </label>
                  {manualMode === 'member' ? (
                    <SearchableCombobox
                      value={manualSelectedLabel}
                      onChange={setManualSelectedLabel}
                      options={memberComboOptions}
                      placeholder="Chọn thành viên..."
                      searchPlaceholder="Gõ tên, lớp hoặc khoa..."
                      hideAnonymous
                      triggerClassName="flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 py-2 pl-3 pr-8 text-left text-xs font-semibold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  ) : (
                    <input
                      type="text"
                      value={manualName}
                      disabled={manualAnon}
                      onChange={(e) => setManualName(e.target.value)}
                      placeholder="VD: Nguyễn Minh Anh"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
                    />
                  )}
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

                <div className={manualPkg === 'custom' ? 'sm:col-span-2' : 'sm:col-span-4'}>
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
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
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
                  {manualSaving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  <span>Cộng thẳng vào Bảng Vàng</span>
                </button>
              </div>
            </form>
          )}

          {/* Admin Recent Transactions (both pending & paid) */}
          {adminTxList.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                  <Clock className="h-3.5 w-3.5 text-amber-500" />
                  <span>
                    Lịch sử giao dịch gần đây ({adminTxList.length} • {pendingCount} chờ duyệt)
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'all', label: 'Tất cả' },
                      { id: 'pending', label: `Chờ duyệt (${pendingCount})` },
                      { id: 'paid', label: 'Đã nhận' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setAdminFilter(f.id)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                        adminFilter === f.id
                          ? 'bg-indigo-600 text-white love:bg-pink-500'
                          : 'bg-white/80 text-slate-600 hover:bg-white dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {filteredAdminTx.map((item) => {
                  const busy = adminActionId === item.id;
                  const isConfirmingDelete = confirmDeleteId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                              item.status === 'paid'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {item.status === 'paid'
                              ? item.source === 'manual'
                                ? 'Đã nhận (Thủ công)'
                                : 'Đã nhận (SePay)'
                              : 'Chờ duyệt'}
                          </span>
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
                            {new Date(item.paid_at || item.created_at).toLocaleString('vi-VN')}
                          </span>
                        </div>
                        {item.note && (
                          <p className="truncate text-[11px] italic text-slate-500">
                            “{item.note}”
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {item.status === 'pending' && (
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
                        )}

                        {isConfirmingDelete ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeleteDonation(item)}
                              className="rounded-xl bg-rose-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-rose-700 disabled:opacity-50"
                            >
                              {busy ? 'Đang xóa...' : 'Xác nhận xóa'}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-xl border border-slate-200 px-2 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                            >
                              Hủy
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteId(item.id)}
                            title="Xóa giao dịch"
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Xóa</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Detailed List (#4+ or empty state) */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-3xl border border-slate-200 bg-white py-12 text-xs font-semibold text-slate-400 dark:border-slate-800 dark:bg-slate-900">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Đang tải Bảng Vàng Tri Ân...</span>
        </div>
      ) : supporters.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          Chưa có lượt tiếp sức nào được ghi nhận. Hãy là người đầu tiên mở bát gói mì nhé! 🍜
        </div>
      ) : restSupporters.length > 0 ? (
        <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800 love:border-pink-100">
            <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
              <Heart className="h-4 w-4 fill-rose-500 text-rose-500" />
              <span>Danh sách tiếp sức (#4+)</span>
            </div>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {restSupporters.length} nhà hảo tâm khác
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 love:divide-pink-100">
            {restSupporters.map((item, idx) => {
              const rank = idx + 4;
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
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center text-xs font-black text-slate-500 dark:text-slate-400">
                      #{rank}
                    </div>

                    <UserAvatar
                      src={item.isAnonymous ? null : item.profile?.avatar_url}
                      name={item.displayName}
                      size="md"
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
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 love:bg-pink-50 love:text-pink-700">
                          🍜 {formatNoodlePacks(item.totalAmount)}
                        </span>
                        {item.donationCount > 1 && (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {item.donationCount} lần
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-slate-400">
                        {item.latestNote ? `“${item.latestNote}” • ` : ''}
                        {new Date(item.latestPaidAt).toLocaleDateString('vi-VN')}
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-sm font-black text-slate-900 dark:text-white">
                      {formatVnd(item.totalAmount)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <DonateModal open={donateOpen} onClose={() => setDonateOpen(false)} />
    </div>
  );
};
