import React, { useMemo, useState } from 'react';
import { Award, Check, Loader2, Lock } from 'lucide-react';
import {
  BADGE_CATEGORY_TABS,
  type BadgeCategory,
  type BadgeRarity,
  type UserBadgeItem,
} from '../../lib/badges';
import { LiquidSegmentedTabs } from '../LiquidSegmentedTabs';

const RARITY_RANK: Record<BadgeRarity, number> = {
  secret: 4,
  epic: 3,
  rare: 2,
  common: 1,
};

const RARITY_META: Record<BadgeRarity, { label: string; cls: string }> = {
  common: {
    label: 'Phổ thông',
    cls: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
  rare: {
    label: 'Hiếm',
    cls: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300',
  },
  epic: {
    label: 'Sử thi',
    cls: 'border-purple-200 bg-purple-50 text-purple-700 dark:border-purple-800/70 dark:bg-purple-950/60 dark:text-purple-300',
  },
  secret: {
    label: 'Bí ẩn',
    cls: 'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 dark:border-fuchsia-800/70 dark:bg-fuchsia-950/60 dark:text-fuchsia-300',
  },
};

interface BadgesSectionProps {
  badges: UserBadgeItem[];
  equippedBadgeId?: string | null;
  equippingBadgeId?: string | null;
  canEquip?: boolean;
  onToggleEquipBadge?: (badgeId: string) => void;
}

export const BadgesSection: React.FC<BadgesSectionProps> = ({
  badges,
  equippedBadgeId,
  equippingBadgeId,
  canEquip = false,
  onToggleEquipBadge,
}) => {
  const [showAll, setShowAll] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'all' | BadgeCategory>('all');
  const unlockedCount = badges.filter((b) => b.unlocked).length;

  const smartSortedAll = useMemo(() => {
    return [...badges].sort((a, b) => {
      const aEquipped = a.id === equippedBadgeId ? 1 : 0;
      const bEquipped = b.id === equippedBadgeId ? 1 : 0;
      if (aEquipped !== bEquipped) return bEquipped - aEquipped;

      if (a.unlocked !== b.unlocked) return Number(b.unlocked) - Number(a.unlocked);

      if (a.unlocked && b.unlocked) {
        const ra = RARITY_RANK[a.rarity ?? 'common'] ?? 1;
        const rb = RARITY_RANK[b.rarity ?? 'common'] ?? 1;
        if (ra !== rb) return rb - ra;
      }

      if (b.progressPct !== a.progressPct) return b.progressPct - a.progressPct;
      return Number(Boolean(a.isSecret && !a.unlocked)) - Number(Boolean(b.isSecret && !b.unlocked));
    });
  }, [badges, equippedBadgeId]);

  const visibleBadges = useMemo(() => {
    if (!showAll) {
      return smartSortedAll.slice(0, 4);
    }
    if (categoryFilter === 'all') return smartSortedAll;
    return smartSortedAll.filter((b) => b.category === categoryFilter);
  }, [smartSortedAll, showAll, categoryFilter]);

  const categoryTabItems = useMemo(
    () =>
      BADGE_CATEGORY_TABS.map((t) => ({
        id: t.id,
        label: t.label,
      })),
    [],
  );

  return (
    <div className="hnue-glass-surface hnue-spotlight-card rounded-3xl border border-slate-200 bg-white/95 p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900/95">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
            <Award className="h-4 w-4 shrink-0 text-amber-500" />
            Tủ Huy hiệu thành tích
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Đã mở khóa{' '}
            <strong className="text-indigo-600 dark:text-indigo-400">
              {unlockedCount} / {badges.length}
            </strong>{' '}
            huy hiệu • Bấm <strong>Đeo huy hiệu</strong> để hiển thị cạnh tên trên Bảng xếp hạng
          </p>
        </div>

        {badges.length > 4 && (
          <button
            type="button"
            onClick={() => setShowAll((prev) => !prev)}
            className="hnue-spring-btn shrink-0 rounded-full border border-slate-200/90 bg-slate-50 px-3 py-1.5 text-xs font-extrabold whitespace-nowrap text-indigo-700 transition hover:border-indigo-300 hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-indigo-300 dark:hover:border-indigo-600 dark:hover:bg-indigo-950/50"
          >
            {showAll ? 'Thu gọn ↑' : `Xem tất cả (${badges.length}) ↓`}
          </button>
        )}
      </div>

      {/* Category Filter Tabs (only when expanded) */}
      {showAll && (
        <div className="mb-3.5">
          <LiquidSegmentedTabs
            items={categoryTabItems}
            value={categoryFilter}
            onChange={setCategoryFilter}
            variant="compact"
            scrollable
            ariaLabel="Lọc danh mục huy hiệu"
          />
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {visibleBadges.map((badge, badgeIdx) => {
          const isEquipped = equippedBadgeId === badge.id;
          const isBusy = equippingBadgeId === badge.id;
          const isHiddenSecret = Boolean(badge.isSecret && !badge.unlocked);
          const rarity = RARITY_META[badge.rarity ?? 'common'];
          return (
            <div
              key={badge.id}
              style={{ '--stagger-i': badgeIdx } as React.CSSProperties}
              className={`hnue-glass-card hnue-spotlight-card hnue-stagger-in flex flex-col justify-between rounded-2xl border p-3.5 ${
                badge.unlocked
                  ? `${badge.accentCls} ${
                      isEquipped ? 'ring-2 ring-inset ring-indigo-500 dark:ring-indigo-400' : ''
                    }`
                  : 'border-slate-200 bg-slate-50/70 opacity-75 dark:border-slate-800 dark:bg-slate-950/60'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xl ${
                    badge.unlocked
                      ? 'bg-white shadow-xs dark:bg-slate-900'
                      : 'bg-slate-200/70 grayscale dark:bg-slate-800'
                  }`}
                >
                  {isHiddenSecret ? '❓' : badge.emoji}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                      {isHiddenSecret ? 'Huy hiệu bí ẩn' : badge.title}
                    </span>
                    {!badge.unlocked && <Lock className="h-3 w-3 shrink-0 text-slate-400" />}
                  </div>
                  <div className="mt-1">
                    <span
                      className={`inline-block rounded-full border px-1.5 py-0.2 text-[9px] font-bold ${rarity.cls}`}
                    >
                      {rarity.label}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                    {isHiddenSecret
                      ? 'Tiếp tục luyện đề theo nhiều cách khác nhau để mở khóa...'
                      : badge.description}
                  </p>
                </div>
              </div>

              <div className="mt-3 space-y-2">
                <div>
                  <div className="mb-1 flex items-center justify-between text-[10px] font-bold">
                    <span
                      className={
                        badge.unlocked ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                      }
                    >
                      {badge.unlocked
                        ? 'Đã mở khóa'
                        : isHiddenSecret
                          ? '??? — Tiếp tục ôn thi để khám phá'
                          : badge.progressLabel}
                    </span>
                    {!isHiddenSecret && (
                      <span className="text-slate-400">{badge.progressPct}%</span>
                    )}
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all ${
                        badge.unlocked ? 'bg-emerald-500' : 'bg-indigo-500/70'
                      }`}
                      style={{ width: `${badge.progressPct}%` }}
                    />
                  </div>
                </div>

                {badge.unlocked && canEquip && onToggleEquipBadge && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onToggleEquipBadge(badge.id)}
                    className={`inline-flex w-full items-center justify-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${
                      isEquipped
                        ? 'bg-indigo-600 text-white shadow-xs hover:bg-indigo-700'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    {isBusy ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : isEquipped ? (
                      <Check className="h-3 w-3" />
                    ) : null}
                    {isEquipped ? 'Đang đeo (Bấm để gỡ)' : 'Đeo huy hiệu'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {showAll && badges.length > 4 && (
        <div className="mt-3.5 flex justify-center">
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className="hnue-spring-btn rounded-full border border-slate-200/90 bg-slate-50 px-4 py-1.5 text-xs font-extrabold text-indigo-700 transition hover:border-indigo-300 hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-indigo-300 dark:hover:border-indigo-600 dark:hover:bg-indigo-950/50"
          >
            Thu gọn ↑
          </button>
        </div>
      )}
    </div>
  );
};
