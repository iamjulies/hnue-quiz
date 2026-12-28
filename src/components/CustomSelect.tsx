import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { MathChemRenderer } from './MathChemRenderer';

function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export interface CustomSelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface CustomSelectProps<T extends string = string> {
  value: T;
  onChange: (value: T) => void;
  options: Array<CustomSelectOption<T>>;
  placeholder?: string;
  leadingIcon?: React.ReactNode;
  triggerClassName?: string;
  menuClassName?: string;
  align?: 'left' | 'right';
  disabled?: boolean;
  ariaLabel?: string;
  size?: 'sm' | 'md';
  renderMath?: boolean;
  renderLabel?: (opt: CustomSelectOption<T>) => React.ReactNode;
  searchable?: boolean;
  searchPlaceholder?: string;
}

export function CustomSelect<T extends string = string>({
  value,
  onChange,
  options,
  placeholder = 'Chọn...',
  leadingIcon,
  triggerClassName,
  menuClassName,
  align = 'left',
  disabled = false,
  ariaLabel,
  size = 'md',
  renderMath = false,
  renderLabel,
  searchable,
  searchPlaceholder = 'Tìm kiếm...',
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const isSearchable = searchable ?? options.length >= 12;

  const filteredOptions = useMemo(() => {
    if (!isSearchable) return options;
    const q = normalizeSearchText(searchQuery);
    if (!q) return options;
    return options.filter((opt) => {
      const labelMatch = normalizeSearchText(opt.label).includes(q);
      const descMatch = opt.description ? normalizeSearchText(opt.description).includes(q) : false;
      return labelMatch || descMatch;
    });
  }, [isSearchable, options, searchQuery]);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );

  const updateMenuPosition = () => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const upward = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxW = Math.min(352, window.innerWidth - 32);

    const style: React.CSSProperties = {
      position: 'fixed',
      minWidth: `${rect.width}px`,
      maxWidth: `${maxW}px`,
      width: 'max-content',
      zIndex: 9999,
    };

    if (upward) {
      style.bottom = `${window.innerHeight - rect.top + 6}px`;
    } else {
      style.top = `${rect.bottom + 6}px`;
    }

    if (align === 'right') {
      style.right = `${Math.max(16, window.innerWidth - rect.right)}px`;
    } else {
      style.left = `${Math.max(16, Math.min(rect.left, window.innerWidth - rect.width - 16))}px`;
    }

    setMenuStyle(style);
  };

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
  }, [open, align, filteredOptions.length]);

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
      return;
    }

    if (isSearchable && window.matchMedia?.('(pointer: fine)').matches) {
      const raf = window.requestAnimationFrame(() => {
        searchInputRef.current?.focus({ preventScroll: true });
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [open, isSearchable]);

  useEffect(() => {
    if (!open) return;

    const selectedIdx = filteredOptions.findIndex((opt) => opt.value === value && !opt.disabled);
    const firstEnabledIdx = filteredOptions.findIndex((opt) => !opt.disabled);
    setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : firstEnabledIdx);
  }, [open, filteredOptions, value]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleReposition = () => updateMenuPosition();

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, align]);

  const moveHighlight = (delta: 1 | -1) => {
    if (filteredOptions.length === 0) return;
    let idx = highlightedIndex;
    for (let step = 0; step < filteredOptions.length; step++) {
      idx = (idx + delta + filteredOptions.length) % filteredOptions.length;
      if (!filteredOptions[idx]?.disabled) {
        setHighlightedIndex(idx);
        return;
      }
    }
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveHighlight(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveHighlight(-1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const opt = filteredOptions[highlightedIndex];
      if (opt && !opt.disabled) {
        onChange(opt.value);
        setOpen(false);
      }
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveHighlight(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveHighlight(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const opt = filteredOptions[highlightedIndex];
      if (opt && !opt.disabled) {
        onChange(opt.value);
        setOpen(false);
        triggerRef.current?.focus();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  const defaultTriggerClass =
    size === 'sm'
      ? `flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 py-2 ${
          leadingIcon ? 'pl-8' : 'pl-3'
        } pr-8 text-left text-xs font-semibold text-slate-700 outline-none transition hover:border-slate-300 focus:border-indigo-500 focus:bg-white disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:border-slate-600 dark:focus:bg-slate-950 love:border-pink-200 love:bg-white love:text-rose-950 love:focus:border-pink-400`
      : `flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-300 bg-slate-50 py-2.5 ${
          leadingIcon ? 'pl-9' : 'pl-3'
        } pr-8 text-left text-sm text-slate-900 outline-none transition hover:border-slate-400 focus:border-indigo-500 focus:bg-white disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:border-slate-600 dark:focus:bg-slate-950 love:border-pink-200 love:bg-white love:text-rose-950 love:focus:border-pink-400`;

  return (
    <div ref={containerRef} className={`relative min-w-0 w-full ${open ? 'z-40' : ''}`}>
      <div className="relative min-w-0 w-full">
        {leadingIcon && (
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400">
            {leadingIcon}
          </span>
        )}
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          onClick={() => !disabled && setOpen((prev) => !prev)}
          onKeyDown={handleTriggerKeyDown}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={ariaLabel}
          className={
            triggerClassName
              ? `flex w-full min-w-0 items-center justify-between gap-2 text-left outline-none transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  leadingIcon ? 'pl-9' : ''
                } pr-8 ${triggerClassName}`
              : defaultTriggerClass
          }
        >
          <span
            className={`min-w-0 flex-1 ${
              renderMath || renderLabel ? 'leading-snug' : 'truncate'
            } ${
              selectedOption
                ? ''
                : 'text-slate-400 dark:text-slate-500 love:text-rose-400'
            }`}
          >
            {selectedOption
              ? renderLabel
                ? renderLabel(selectedOption)
                : renderMath
                  ? <MathChemRenderer content={selectedOption.label} inline />
                  : selectedOption.label
              : placeholder}
          </span>
        </button>
        <ChevronDown
          className={`pointer-events-none absolute top-1/2 right-2.5 h-4 w-4 -translate-y-1/2 text-slate-400 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </div>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            style={menuStyle}
            className={`custom-select-menu overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc] ${
              menuClassName || ''
            }`}
          >
            {isSearchable && (
              <div className="sticky top-0 z-10 mb-1 border-b border-slate-100 bg-white pb-1.5 dark:border-slate-800 dark:bg-slate-900 love:border-pink-100 love:bg-[#fffbfc]">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={handleSearchKeyDown}
                    placeholder={searchPlaceholder}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-7 pl-8 text-xs text-slate-900 outline-none transition focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-400 dark:focus:bg-slate-950 love:border-pink-200 love:bg-white love:text-rose-950"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        searchInputRef.current?.focus();
                      }}
                      aria-label="Xóa từ khóa"
                      className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            )}
            <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto overscroll-contain dark:divide-slate-800/80 love:divide-pink-100/70">
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                  Không tìm thấy kết quả phù hợp
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => {
                      if (opt.disabled) return;
                      onChange(opt.value);
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs transition ${
                      opt.disabled
                        ? 'cursor-not-allowed opacity-45'
                        : isSelected
                          ? 'bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 love:bg-pink-50 love:text-pink-700'
                          : isHighlighted
                            ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100 love:bg-pink-50/60 love:text-rose-950'
                            : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/70 love:text-rose-950 love:hover:bg-pink-50/50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className={renderMath || renderLabel ? 'leading-snug break-words' : 'truncate'}>
                        {renderLabel
                          ? renderLabel(opt)
                          : renderMath
                            ? <MathChemRenderer content={opt.label} inline />
                            : opt.label}
                      </div>
                      {opt.description && (
                        <div className="mt-0.5 truncate text-[10px] font-normal text-slate-400 dark:text-slate-500">
                          {opt.description}
                        </div>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400 love:text-pink-600" />
                    )}
                  </button>
                );
              })
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
