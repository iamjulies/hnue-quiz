import React from 'react';
import { getBadgeById } from '../lib/badges';

interface EquippedBadgePillProps {
  badgeId?: string | null;
  compact?: boolean;
}

export const EquippedBadgePill: React.FC<EquippedBadgePillProps> = ({
  badgeId,
  compact = false,
}) => {
  const badge = getBadgeById(badgeId);
  if (!badge) return null;

  return (
    <span
      title={`Huy hiệu: ${badge.title} — ${badge.description}`}
      className={`inline-flex max-w-full items-center gap-1 rounded-full border font-bold whitespace-nowrap ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${badge.pillCls}`}
    >
      <span aria-hidden="true">{badge.emoji}</span>
      <span className="truncate">{badge.title}</span>
    </span>
  );
};
