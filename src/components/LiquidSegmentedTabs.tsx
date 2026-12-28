import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

export interface LiquidSegmentedTabItem<T extends string> {
  id: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  to?: string;
  disabled?: boolean;
  title?: string;
  /** Optional custom gradient / background class for the sliding capsule when this item is active */
  capsuleClassName?: string;
  inactiveClassName?: string;
}

interface LiquidSegmentedTabsProps<T extends string> {
  items: LiquidSegmentedTabItem<T>[];
  value: T;
  onChange?: (id: T) => void;
  variant?: 'tray' | 'compact';
  ariaLabel?: string;
  className?: string;
  scrollable?: boolean;
  wrap?: boolean;
  justify?: 'start' | 'center';
  pillRoundedClass?: string;
  itemClassName?: string;
}

interface IndicatorBox {
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
}

/**
 * Tier-1 GPU-accelerated Sliding Liquid Capsule segmented control.
 * Measures active item via offsetLeft/offsetTop so it works inside scrolled tracks too.
 */
export function LiquidSegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  variant = 'tray',
  ariaLabel,
  className = '',
  scrollable = false,
  wrap = false,
  justify = 'start',
  pillRoundedClass,
  itemClassName = '',
}: LiquidSegmentedTabsProps<T>) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<T, HTMLElement>>(new Map());
  const [box, setBox] = useState<IndicatorBox>({ x: 0, y: 0, w: 0, h: 0, visible: false });

  const activeItem = items.find((i) => i.id === value);
  const radiusCls = pillRoundedClass ?? (variant === 'compact' ? 'rounded-lg' : 'rounded-xl');
  const trayRadiusCls = variant === 'compact' ? 'rounded-xl p-1' : 'rounded-2xl p-1.5';

  const measure = useCallback(() => {
    const activeEl = itemRefs.current.get(value);
    if (!activeEl) {
      setBox((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const next = {
      x: activeEl.offsetLeft,
      y: activeEl.offsetTop,
      w: activeEl.offsetWidth,
      h: activeEl.offsetHeight,
      visible: activeEl.offsetWidth > 0,
    };
    setBox((prev) =>
      prev.x === next.x &&
      prev.y === next.y &&
      prev.w === next.w &&
      prev.h === next.h &&
      prev.visible === next.visible
        ? prev
        : next,
    );
  }, [value]);

  const itemsSignature = items.map((i) => `${i.id}:${String(i.badge ?? '')}`).join('|');

  useLayoutEffect(() => {
    measure();
    const raf = requestAnimationFrame(measure);
    const track = trackRef.current;
    let ro: ResizeObserver | null = null;
    if (track && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(track);
      itemRefs.current.forEach((el) => ro?.observe(el));
    }
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure, itemsSignature]);

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`hnue-liquid-tabs-tray relative inline-flex max-w-full border bg-white/80 dark:bg-slate-900/80 ${trayRadiusCls} ${
        scrollable
          ? 'overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
          : ''
      } ${className}`}
    >
      <div
        ref={trackRef}
        className={`relative flex items-center ${variant === 'compact' ? 'gap-1' : 'gap-1'} ${
          wrap ? 'flex-wrap' : 'flex-nowrap'
        } ${justify === 'center' ? 'justify-center' : 'justify-start'}`}
      >
        <span
          aria-hidden="true"
          data-custom-capsule={activeItem?.capsuleClassName ? 'true' : undefined}
          style={{
            transform: `translate3d(${box.x}px, ${box.y}px, 0)`,
            width: box.w,
            height: box.h,
            opacity: box.visible ? 1 : 0,
          }}
          className={`hnue-liquid-tabs-capsule ${radiusCls} ${activeItem?.capsuleClassName ?? ''}`}
        />

        {items.map((item) => {
          const isActive = item.id === value;
          const baseItemCls = `relative z-10 inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap font-bold transition-colors duration-200 active:scale-[0.97] ${radiusCls} ${
            variant === 'compact'
              ? 'px-3 py-1.5 text-xs'
              : 'px-3.5 py-2 text-xs sm:text-sm'
          } ${
            isActive
              ? 'text-white'
              : item.inactiveClassName ??
                'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
          } ${item.disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'} ${itemClassName}`;

          const inner = (
            <>
              {item.icon}
              <span>{item.label}</span>
              {item.badge}
            </>
          );

          if (item.to) {
            return (
              <Link
                key={item.id}
                to={item.to}
                ref={(el) => {
                  if (el) itemRefs.current.set(item.id, el);
                  else itemRefs.current.delete(item.id);
                }}
                role="tab"
                aria-selected={isActive}
                title={item.title}
                onClick={() => onChange?.(item.id)}
                className={baseItemCls}
              >
                {inner}
              </Link>
            );
          }

          return (
            <button
              key={item.id}
              type="button"
              ref={(el) => {
                if (el) itemRefs.current.set(item.id, el);
                else itemRefs.current.delete(item.id);
              }}
              role="tab"
              aria-selected={isActive}
              disabled={item.disabled}
              title={item.title}
              onClick={() => onChange?.(item.id)}
              className={baseItemCls}
            >
              {inner}
            </button>
          );
        })}
      </div>
    </div>
  );
}
