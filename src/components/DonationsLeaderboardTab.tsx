import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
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
import { useRealtimeIdleSuspend } from '../lib/realtimeIdle';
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
import { fetchPublicProfilesWithFallback, searchPublicProfiles } from '../lib/profile';
import { fetchFromR2Cdn, queryPublicWithFallback, supabase, syncRecordToD1 } from '../lib/supabase';
import { cfContent, isCfPrimaryActive } from '../lib/cfDataApi';
import { cfRealtime } from '../lib/cfRealtime';
import { normalizeVietnamese } from '../lib/vietnamese';
import type { Donation, Profile } from '../types/database';
import { CustomSelect } from './CustomSelect';
import { DonateModal } from './DonateModal';
import { EquippedBadgePill } from './EquippedBadgePill';
import { LeaderboardPodium, type PodiumSlot } from './LeaderboardPodium';
import { RaceSummaryBanner } from './RaceSummaryBanner';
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

interface DonationsLeaderboardTabProps {
  searchQuery?: string;
}

export const DonationsLeaderboardTab: React.FC<DonationsLeaderboardTabProps> = ({
  searchQuery = '',
}) => {
  const { user } = useAuth();
  const { canSeePresence, isUserOnline } = usePresence();
  const isAdmin = isDonateAdminEmail(user?.email);

  const [paidDonations, setPaidDonations] = useState<Donation[]>([]);
  const [adminTxList, setAdminTxList] = useState<Donation[]>([]);
  const [adminProfiles, setAdminProfiles] = useState<AdminMemberOption[]>([]);
  const [searchingMembers, setSearchingMembers] = useState(false);
  const memberSearchTimerRef = useRef<number | null>(null);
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

  const loadDonations = useCallback(
    async (bypassCache = false) => {
      setLoading(true);
      try {
        const runPaidQuery = (client: typeof supabase) =>
          client
            .from('donations')
            .select(
              'id, user_id, donor_name, is_anonymous, amount, package_code, transfer_code, sepay_tx_id, status, source, note, created_at, paid_at, profile:profiles(id, full_name, student_class, faculty, school, avatar_url, equipped_badge_id, last_seen_at, show_active_status)',
            )
            .eq('status', 'paid')
            .order('paid_at', { ascending: false })
            .limit(150);

        const paidPromise =
          bypassCache && isCfPrimaryActive()
            ? cfContent.listPaidDonationsFresh().then(
                (data) => ({ data, error: null }),
                (error) => ({ data: null, error }),
              )
            : bypassCache
              ? runPaidQuery(supabase)
              : queryPublicWithFallback(runPaidQuery);

        const adminTxPromise = isAdmin
          ? isCfPrimaryActive()
            ? cfContent.listAdminDonations().then(
                (data) => ({ data, error: null }),
                (error) => ({ data: null, error }),
              )
            : supabase
                .from('donations')
                .select(
                  'id, user_id, donor_name, is_anonymous, amount, package_code, transfer_code, sepay_tx_id, status, source, note, created_at, paid_at',
                )
                .order('created_at', { ascending: false })
                .limit(60)
          : Promise.resolve({ data: [], error: null });

        const adminProfilesPromise =
          isAdmin && adminProfiles.length === 0
            ? isCfPrimaryActive()
              ? queryPublicWithFallback((client) =>
                  client
                    .from('profiles_public')
                    .select('id, full_name, student_class, avatar_url')
                    .order('full_name', { ascending: true })
                    .limit(400),
                )
              : supabase
                  .from('profiles')
                  .select('id, full_name, student_class, faculty, avatar_url')
                  .order('full_name', { ascending: true })
                  .limit(400)
            : Promise.resolve({ data: null, error: null });

      const r2ProfilesPromise = fetchFromR2Cdn<{ profiles?: Record<string, Profile> }>(
        'catalog/leaderboard-attempts.json',
      );

      const [paidRes, adminTxRes, profRes, r2Lb] = await Promise.all([
        paidPromise,
        adminTxPromise,
        adminProfilesPromise,
        r2ProfilesPromise,
      ]);

      if (!paidRes.error && Array.isArray(paidRes.data)) {
        const rows = paidRes.data as unknown as Donation[];
        const r2Profiles = r2Lb?.profiles ?? {};
        const missingIds = Array.from(
          new Set(
            rows
              .filter((d) => d.user_id && !d.is_anonymous && !d.profile && !r2Profiles[d.user_id])
              .map((d) => d.user_id as string),
          ),
        );
        const fallbackProfMap =
          missingIds.length > 0 ? await fetchPublicProfilesWithFallback(missingIds) : new Map();

        const enriched = rows.map((d) => {
          if (!d.user_id || d.is_anonymous) return d;
          const r2Prof = r2Profiles[d.user_id];
          const fbProf = fallbackProfMap.get(d.user_id);
          if (!r2Prof && !fbProf) return d;
          const mergedProfile: Donation['profile'] = {
            id: d.profile?.id || r2Prof?.id || fbProf?.id || d.user_id,
            full_name: d.profile?.full_name || r2Prof?.full_name || fbProf?.full_name || '',
            student_class:
              d.profile?.student_class || r2Prof?.student_class || fbProf?.student_class || '',
            faculty: d.profile?.faculty || r2Prof?.faculty || '',
            school: d.profile?.school || r2Prof?.school || fbProf?.school || '',
            avatar_url: d.profile?.avatar_url || r2Prof?.avatar_url || fbProf?.avatar_url || '',
            equipped_badge_id: d.profile?.equipped_badge_id ?? r2Prof?.equipped_badge_id ?? null,
            last_seen_at: d.profile?.last_seen_at ?? r2Prof?.last_seen_at ?? null,
            show_active_status:
              d.profile?.show_active_status ?? r2Prof?.show_active_status ?? true,
          };
          return { ...d, profile: mergedProfile };
        });

        setPaidDonations(enriched);
      }
      if (!adminTxRes.error && Array.isArray(adminTxRes.data)) {
        setAdminTxList(adminTxRes.data as unknown as Donation[]);
      }
      if (!profRes.error && Array.isArray(profRes.data)) {
        const mergedMap = new Map<string, AdminMemberOption>();
        for (const r2Prof of Object.values(r2Lb?.profiles ?? {})) {
          if (!r2Prof?.id) continue;
          mergedMap.set(r2Prof.id, {
            id: r2Prof.id,
            full_name: r2Prof.full_name || '',
            student_class: r2Prof.student_class || '',
            faculty: r2Prof.faculty || '',
            avatar_url: r2Prof.avatar_url || '',
          });
        }
        for (const row of profRes.data as AdminMemberOption[]) {
          if (!row?.id) continue;
          const prev = mergedMap.get(row.id);
          mergedMap.set(row.id, {
            id: row.id,
            full_name: row.full_name || prev?.full_name || '',
            student_class: row.student_class || prev?.student_class || '',
            faculty: row.faculty || prev?.faculty || '',
            avatar_url: row.avatar_url || prev?.avatar_url || '',
          });
        }
        setAdminProfiles(
          Array.from(mergedMap.values()).sort((a, b) =>
            (a.full_name || '').localeCompare(b.full_name || '', 'vi'),
          ),
        );
      } else if (isAdmin && adminProfiles.length === 0 && r2Lb?.profiles) {
        const fromR2 = Object.values(r2Lb.profiles)
          .filter((p) => Boolean(p?.id))
          .map((p) => ({
            id: p.id,
            full_name: p.full_name || '',
            student_class: p.student_class || '',
            faculty: p.faculty || '',
            avatar_url: p.avatar_url || '',
          }))
          .sort((a, b) => (a.full_name || '').localeCompare(b.full_name || '', 'vi'));
        if (fromR2.length > 0) setAdminProfiles(fromR2);
      }
      } finally {
        setLoading(false);
      }
    },
    [adminProfiles.length, isAdmin],
  );

  useEffect(() => {
    void loadDonations();
  }, [loadDonations]);

  const isRealtimeSuspended = useRealtimeIdleSuspend(45_000);

  // Realtime auto-refresh (suspends after 45s hidden, throttled to avoid burst reloads)
  useEffect(() => {
    if (isRealtimeSuspended) return;
    let reloadTimer: number | null = null;
    const scheduleReload = () => {
      if (reloadTimer !== null) return;
      reloadTimer = window.setTimeout(() => {
        reloadTimer = null;
        void loadDonations(true);
      }, 3000);
    };

    if (isCfPrimaryActive()) {
      const unsub = cfRealtime.subscribeDonations(() => {
        scheduleReload();
      });
      return () => {
        if (reloadTimer !== null) window.clearTimeout(reloadTimer);
        unsub();
      };
    }

    const channel = supabase
      .channel('donations-hall-of-fame')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'donations' },
        scheduleReload,
      )
      .subscribe();

    return () => {
      if (reloadTimer !== null) window.clearTimeout(reloadTimer);
      void supabase.removeChannel(channel);
    };
  }, [isRealtimeSuspended, loadDonations]);

  const handleMemberSearchQueryChange = useCallback((rawQuery: string) => {
    if (memberSearchTimerRef.current !== null) {
      window.clearTimeout(memberSearchTimerRef.current);
      memberSearchTimerRef.current = null;
    }
    const q = rawQuery.trim();
    if (q.length < 2) {
      setSearchingMembers(false);
      return;
    }
    setSearchingMembers(true);
    memberSearchTimerRef.current = window.setTimeout(() => {
      memberSearchTimerRef.current = null;
      void searchPublicProfiles(q, 12)
        .then((rows) => {
          if (rows.length === 0) return;
          setAdminProfiles((prev) => {
            const byId = new Map(prev.map((p) => [p.id, p]));
            let changed = false;
            for (const r of rows) {
              if (!byId.has(r.id)) {
                byId.set(r.id, {
                  id: r.id,
                  full_name: r.full_name,
                  student_class: r.student_class || '',
                  faculty: '',
                  avatar_url: r.avatar_url || '',
                });
                changed = true;
              }
            }
            return changed ? Array.from(byId.values()) : prev;
          });
        })
        .catch(() => {})
        .finally(() => {
          setSearchingMembers(false);
        });
    }, 300);
  }, []);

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
  const normalizedSearch = useMemo(() => normalizeVietnamese(searchQuery), [searchQuery]);
  const isSearching = normalizedSearch.length > 0;
  const displayedSupporters = useMemo(() => {
    const ranked = supporters.map((item, idx) => ({ item, rank: idx + 1 }));
    if (!isSearching) return ranked.slice(3);
    return ranked.filter(({ item }) => {
      const cls = item.isAnonymous ? '' : item.profile?.student_class || '';
      const school = item.isAnonymous ? '' : item.profile?.school || '';
      return normalizeVietnamese(`${item.displayName} ${cls} ${school}`).includes(normalizedSearch);
    });
  }, [isSearching, normalizedSearch, supporters]);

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

  const donorPodiumSlots = useMemo<PodiumSlot[]>(() => {
    return [1, 2, 3].map((rank) => {
      const item = top3Supporters[rank - 1] ?? null;
      if (!item) {
        return {
          rank: rank as 1 | 2 | 3,
          learnerEntry: null,
          creatorEntry: null,
          donorEntry: null,
        };
      }
      const online =
        item.userId && !item.isAnonymous && item.profile
          ? isUserOnline(item.userId, item.profile.show_active_status, item.profile.last_seen_at)
          : false;
      const presence =
        item.userId && !item.isAnonymous && item.profile
          ? formatPresenceLabel(
              online,
              item.profile.last_seen_at,
              canSeePresence && item.profile.show_active_status !== false,
            )
          : null;
      return {
        rank: rank as 1 | 2 | 3,
        learnerEntry: null,
        creatorEntry: null,
        donorEntry: {
          donorId: item.key,
          userId: item.userId,
          displayName: item.displayName,
          profile: (item.profile as Profile | null) ?? null,
          isAnonymous: item.isAnonymous,
          totalAmount: item.totalAmount,
          donationsCount: item.donationCount,
          noodleLabel: formatNoodlePacks(item.totalAmount),
          latestNote: item.latestNote,
        },
        isOnline: online,
        offlineBadge: presence?.shortBadge ?? null,
        lastSeenAt: item.isAnonymous ? null : (item.profile?.last_seen_at ?? null),
        showActiveStatus: item.isAnonymous ? false : (item.profile?.show_active_status ?? true),
      };
    });
  }, [canSeePresence, isUserOnline, top3Supporters]);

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
      const approvedAt = new Date().toISOString();
      if (isCfPrimaryActive()) {
        await cfContent.approveDonation(item.id);
      } else {
        const { error } = await supabase
          .from('donations')
          .update({
            status: 'paid',
            source: 'manual',
            paid_at: approvedAt,
          })
          .eq('id', item.id);

        if (error) throw error;
        syncRecordToD1('donations', item.id);
      }
      setAdminTxList((prev) =>
        prev.map((tx) =>
          tx.id === item.id
            ? { ...tx, status: 'paid', source: 'manual', paid_at: tx.paid_at || approvedAt }
            : tx,
        ),
      );
      setAdminMsg({
        type: 'ok',
        text: `Đã duyệt đơn ${item.transfer_code} (${formatVnd(item.amount)}) vào Bảng Vàng!`,
      });
      await loadDonations(true);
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
      if (isCfPrimaryActive()) {
        await cfContent.deleteDonation(item.id);
      } else {
        const { error } = await supabase.from('donations').delete().eq('id', item.id);
        if (error) throw error;
        syncRecordToD1('donations', item.id);
      }
      setConfirmDeleteId(null);
      setAdminTxList((prev) => prev.filter((p) => p.id !== item.id));
      setPaidDonations((prev) => prev.filter((p) => p.id !== item.id));
      setAdminMsg({
        type: 'ok',
        text: `Đã xóa giao dịch ${item.transfer_code} (${formatVnd(item.amount)}).`,
      });
      await loadDonations(true);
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
      if (isCfPrimaryActive()) {
        await cfContent.createDonation({
          action: 'manual_create',
          user_id: targetUserId,
          donor_name: cleanName,
          is_anonymous: manualAnon,
          amount,
          package_code: manualPkg,
          transfer_code: generateTransferCode(),
          note: manualNote.trim(),
        });
      } else {
        const { data: insertedDonation, error } = await supabase
          .from('donations')
          .insert({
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
          })
          .select('id')
          .maybeSingle();

        if (error) throw error;
        if (insertedDonation?.id) {
          syncRecordToD1('donations', insertedDonation.id);
        }
      }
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
      await loadDonations(true);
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

      {/* Race Summary + Countdown */}
      <RaceSummaryBanner
        metricLabel="Tổng tiếp sức cộng đồng"
        metricValue={
          totals.totalCount > 0
            ? `${formatNoodlePacks(totals.totalAmount)} • ${formatVnd(totals.totalAmount)}`
            : 'Chưa có lượt ủng hộ'
        }
        metricSubtitle={`Từ ${totals.supportersCount} nhà hảo tâm`}
        countdownLabel="CHỐT TUẦN TIẾP SỨC SAU:"
        icon={<span className="text-lg leading-none">🍜</span>}
      />

      {/* 3D Top 3 Donators Podium */}
      {!loading && supporters.length > 0 && !isSearching && (
        <LeaderboardPodium
          slots={donorPodiumSlots}
          mode="donations"
          onEmptyDonateClick={() => setDonateOpen(true)}
          transitionTitle="BẢNG VÀNG TRI ÂN • TIẾP SỨC HNUE QUIZ"
          transitionSubtitle="Mọi gói mì tiếp sức đều giúp duy trì server, tên miền và các tính năng AI miễn phí cho sinh viên."
        />
      )}

      {/* Detailed Table (#4+ or empty state) */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-3xl border border-slate-200 bg-white py-12 text-xs font-semibold text-slate-400 dark:border-slate-800 dark:bg-slate-900">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Đang tải Bảng Vàng Tri Ân...</span>
        </div>
      ) : supporters.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          Chưa có lượt tiếp sức nào được ghi nhận. Hãy là người đầu tiên mở bát gói mì nhé! 🍜
        </div>
      ) : isSearching && displayedSupporters.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          Không tìm thấy thành viên phù hợp trên Bảng Vàng Tiếp Sức.
        </div>
      ) : displayedSupporters.length > 0 ? (
        <div className="rounded-3xl border border-slate-200/90 bg-white/95 p-4 shadow-xs sm:p-6 dark:border-slate-800 dark:bg-slate-900/95 love:border-pink-200 love:bg-[#fffbfc]">
          <div className="space-y-2">
            <div className="hidden grid-cols-12 items-center gap-3 px-4 py-1.5 text-[11px] font-bold tracking-wider text-slate-400 uppercase md:grid dark:text-slate-500">
              <div className="col-span-1">#</div>
              <div className="col-span-4">Thành viên</div>
              <div className="col-span-3">Gói mì quy đổi</div>
              <div className="col-span-2">Số lượt</div>
              <div className="col-span-2 text-right">Tổng ủng hộ</div>
            </div>

            {displayedSupporters.map(({ item, rank }) => {
              const online =
                item.userId && !item.isAnonymous && item.profile
                  ? isUserOnline(
                      item.userId,
                      item.profile.show_active_status,
                      item.profile.last_seen_at,
                    )
                  : false;
              const presence =
                item.userId && !item.isAnonymous && item.profile
                  ? formatPresenceLabel(
                      online,
                      item.profile.last_seen_at,
                      canSeePresence && item.profile.show_active_status !== false,
                    )
                  : null;

              return (
                <div
                  key={item.key}
                  className="grid grid-cols-12 items-center gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-3 transition hover:border-slate-300 hover:bg-white sm:gap-3 sm:px-4 dark:border-slate-800/90 dark:bg-slate-950/45 dark:hover:border-slate-700 dark:hover:bg-slate-800/60 love:border-pink-100 love:hover:bg-pink-50/40"
                >
                  <div className="col-span-2 md:col-span-1">
                    <span className="inline-flex h-7 min-w-[28px] items-center justify-center rounded-lg bg-slate-200/70 px-1.5 text-xs font-extrabold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {rank}
                    </span>
                  </div>

                  <div className="col-span-7 min-w-0 md:col-span-4">
                    <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900 dark:text-white">
                      <UserAvatar
                        src={item.isAnonymous ? null : item.profile?.avatar_url}
                        name={item.displayName}
                        size="sm"
                        isOnline={online}
                        offlineBadge={presence?.shortBadge ?? null}
                      />
                      {item.userId && !item.isAnonymous ? (
                        <Link
                          to={`/user/${item.userId}`}
                          className="truncate text-xs font-bold hover:text-indigo-600 hover:underline sm:text-sm dark:hover:text-indigo-400"
                        >
                          {item.displayName}
                        </Link>
                      ) : (
                        <span className="truncate text-xs font-bold sm:text-sm">
                          {item.displayName}
                        </span>
                      )}
                      {!item.isAnonymous && item.profile?.equipped_badge_id && (
                        <EquippedBadgePill badgeId={item.profile.equipped_badge_id} compact />
                      )}
                    </div>
                  </div>

                  <div className="hidden md:col-span-3 md:block">
                    <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 love:bg-pink-50 love:text-pink-700">
                      {formatNoodlePacks(item.totalAmount)}
                    </span>
                  </div>

                  <div className="hidden text-xs font-medium text-slate-600 md:col-span-2 md:block dark:text-slate-300">
                    {item.donationCount} lượt
                  </div>

                  <div className="col-span-3 text-right md:col-span-2">
                    <div className="text-xs font-black text-indigo-600 sm:text-sm dark:text-teal-400 love:text-pink-600">
                      {formatVnd(item.totalAmount)}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-400 md:hidden">
                      {item.donationCount} lượt
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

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
                      onSearchQueryChange={handleMemberSearchQueryChange}
                      loadingOptions={searchingMembers}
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

      <DonateModal open={donateOpen} onClose={() => setDonateOpen(false)} />
    </div>
  );
};
