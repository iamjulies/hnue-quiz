import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, EyeOff, PlusCircle, Search, X } from 'lucide-react';
import { stripVietnameseDiacritics } from '../lib/profile';

export const ANONYMOUS_OPTION_VALUE = 'Ẩn danh';

export interface ComboboxOption {
  name: string;
  abbr?: string;
}

interface IndexedOption {
  name: string;
  abbr: string;
  normName: string;
  normAbbr: string;
  abbrTokens: string[];
}

export interface SearchableComboboxProps {
  value: string;
  onChange: (value: string) => void;
  options: ComboboxOption[];
  placeholder: string;
  searchPlaceholder: string;
  leadingIcon?: React.ReactNode;
  triggerClassName?: string;
  clearAriaLabel?: string;
  anonymousHint?: string;
  allowCustomValue?: boolean;
  prioritizeCustomOnEnter?: boolean;
  customSectionBanner?: string;
  optionsSectionLabel?: string;
  emptyText?: string;
  hideAnonymous?: boolean;
  allOptionLabel?: string;
  allowClear?: boolean;
  onSearchQueryChange?: (query: string) => void;
  loadingOptions?: boolean;
}

export const SearchableCombobox: React.FC<SearchableComboboxProps> = ({
  value,
  onChange,
  options,
  placeholder,
  searchPlaceholder,
  leadingIcon,
  triggerClassName,
  clearAriaLabel = 'Xóa lựa chọn',
  anonymousHint = 'Không tiết lộ',
  allowCustomValue = false,
  prioritizeCustomOnEnter = false,
  customSectionBanner,
  optionsSectionLabel,
  emptyText = 'Không tìm thấy kết quả phù hợp',
  hideAnonymous = false,
  allOptionLabel,
  allowClear = true,
  onSearchQueryChange,
  loadingOptions = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const containerRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const indexedOptions = useMemo<IndexedOption[]>(() => {
    return options.map((item) => {
      const normName = stripVietnameseDiacritics(item.name.toLowerCase());
      const abbr = item.abbr || '';
      const normAbbr = stripVietnameseDiacritics(abbr.toLowerCase());
      const abbrTokens = normAbbr
        .split(/[,;/\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      return {
        name: item.name,
        abbr,
        normName,
        normAbbr,
        abbrTokens,
      };
    });
  }, [options]);

  const knownValueSet = useMemo(() => {
    return new Set<string>([ANONYMOUS_OPTION_VALUE, ...options.map((o) => o.name)]);
  }, [options]);

  const updateMenuPosition = () => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const upward = spaceBelow < 240 && spaceAbove > spaceBelow;
    const maxW = Math.min(420, window.innerWidth - 32);
    const minW = Math.max(rect.width, Math.min(260, window.innerWidth - 32));

    const style: React.CSSProperties = {
      position: 'fixed',
      minWidth: `${minW}px`,
      maxWidth: `${maxW}px`,
      width: `${rect.width}px`,
      zIndex: 9999,
      left: `${Math.max(16, Math.min(rect.left, window.innerWidth - minW - 16))}px`,
    };

    if (upward) {
      style.bottom = `${window.innerHeight - rect.top + 6}px`;
    } else {
      style.top = `${rect.bottom + 6}px`;
    }

    setMenuStyle(style);
  };

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
  }, [open, query, options.length]);

  useEffect(() => {
    if (!open) {
      onSearchQueryChange?.('');
      return;
    }
    setQuery('');
    onSearchQueryChange?.('');
    const raf = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    const handleReposition = () => updateMenuPosition();

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    onSearchQueryChange?.(query);
  }, [open, query, onSearchQueryChange]);

  const filteredOptions = useMemo(() => {
    const q = stripVietnameseDiacritics(query.trim().toLowerCase());
    if (!q) return indexedOptions;

    const ranked: Array<{ item: IndexedOption; score: number }> = [];
    for (const item of indexedOptions) {
      let score = -1;
      if (item.abbrTokens.some((t) => t === q)) {
        score = 0;
      } else if (item.abbrTokens.some((t) => t.startsWith(q))) {
        score = 1;
      } else if (item.normName.startsWith(q)) {
        score = 2;
      } else if (item.normName.includes(` ${q}`)) {
        score = 3;
      } else if (item.normName.includes(q) || item.normAbbr.includes(q)) {
        score = 4;
      }

      if (score >= 0) {
        ranked.push({ item, score });
      }
    }

    ranked.sort((a, b) => a.score - b.score);
    return ranked.map((r) => r.item);
  }, [indexedOptions, query]);

  const trimmedQuery = query.trim();
  const normQuery = stripVietnameseDiacritics(trimmedQuery.toLowerCase());
  const hasExactKnownMatch =
    Boolean(trimmedQuery) &&
    (normQuery === stripVietnameseDiacritics(ANONYMOUS_OPTION_VALUE.toLowerCase()) ||
      indexedOptions.some((o) => o.normName === normQuery));
  const showCustomOption = allowCustomValue && Boolean(trimmedQuery) && !hasExactKnownMatch;
  const isLegacyCustomValue =
    !allowCustomValue && Boolean(value.trim()) && !knownValueSet.has(value.trim());

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative min-w-0 w-full">
      <div className="relative min-w-0 w-full">
        {leadingIcon && (
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400">
            {leadingIcon}
          </span>
        )}
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className={
            triggerClassName ||
            `flex w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-300 bg-slate-50 py-2.5 ${
              leadingIcon ? 'pl-9' : 'pl-3'
            } pr-8 text-left text-sm outline-none transition focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:focus:bg-slate-950 love:border-pink-200 love:bg-white love:focus:border-pink-400`
          }
        >
          <span
            className={`min-w-0 flex-1 truncate ${
              value.trim()
                ? 'text-slate-900 dark:text-slate-100 love:text-rose-950'
                : 'text-slate-400 dark:text-slate-500 love:text-rose-400'
            }`}
          >
            {value.trim() || placeholder}
          </span>
        </button>

        {allowClear && value.trim() ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            aria-label={clearAriaLabel}
            title="Xóa lựa chọn"
            className="absolute top-1/2 right-7 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}

        <ChevronDown
          className={`pointer-events-none absolute top-1/2 right-2.5 h-4 w-4 -translate-y-1/2 text-slate-400 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </div>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            style={menuStyle}
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 love:border-pink-200 love:bg-[#fffbfc]"
          >
          <div className="border-b border-slate-100 p-2 dark:border-slate-800">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (!trimmedQuery) return;
                    if (prioritizeCustomOnEnter && allowCustomValue) {
                      const exact = indexedOptions.find((o) => o.normName === normQuery);
                      handleSelect(exact ? exact.name : trimmedQuery);
                    } else if (filteredOptions.length > 0) {
                      handleSelect(filteredOptions[0].name);
                    } else if (allowCustomValue) {
                      handleSelect(trimmedQuery);
                    }
                  }
                }}
                placeholder={searchPlaceholder}
                className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-7 pl-8 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
            {isLegacyCustomValue && (
              <p className="mt-1.5 px-1 text-[11px] text-amber-600 dark:text-amber-400">
                Giá trị hiện tại: <strong>{value}</strong> (chọn bên dưới để chuẩn hóa)
              </p>
            )}
            {customSectionBanner && (
              <p className="mt-1.5 px-1 text-[11px] text-slate-500 dark:text-slate-400">
                {customSectionBanner}
              </p>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto overscroll-contain py-1">
            {allOptionLabel && (
              <button
                type="button"
                onClick={() => handleSelect('')}
                className={`sticky top-0 z-10 flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs transition dark:border-slate-800 love:border-pink-100 ${
                  !value.trim()
                    ? 'bg-indigo-50 font-bold text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300 love:bg-pink-50 love:text-pink-700'
                    : 'bg-slate-50/95 font-semibold text-slate-700 hover:bg-slate-100 dark:bg-slate-900/95 dark:text-slate-200 dark:hover:bg-slate-800 love:bg-pink-50/40 love:text-rose-950'
                }`}
              >
                <span className="truncate">{allOptionLabel}</span>
                {!value.trim() && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400 love:text-pink-600" />
                )}
              </button>
            )}

            {/* Fixed first row: Anonymous option */}
            {!hideAnonymous && (
              <button
                type="button"
                onClick={() => handleSelect(ANONYMOUS_OPTION_VALUE)}
                className={`sticky top-0 z-10 flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs transition dark:border-slate-800 ${
                  value === ANONYMOUS_OPTION_VALUE
                    ? 'bg-indigo-50 font-bold text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300'
                    : 'bg-slate-50/95 font-semibold text-slate-700 hover:bg-slate-100 dark:bg-slate-900/95 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <span className="inline-flex min-w-0 items-center gap-2">
                  <EyeOff className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="shrink-0">{ANONYMOUS_OPTION_VALUE}</span>
                  <span className="truncate rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                    {anonymousHint}
                  </span>
                </span>
                {value === ANONYMOUS_OPTION_VALUE && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                )}
              </button>
            )}

            {showCustomOption && prioritizeCustomOnEnter && (
              <button
                type="button"
                onClick={() => handleSelect(trimmedQuery)}
                className="flex w-full items-center gap-2 border-b border-slate-100 bg-indigo-50/60 px-3 py-2 text-left text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100/70 dark:border-slate-800 dark:bg-indigo-950/35 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
              >
                <PlusCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0 truncate">Dùng: &ldquo;{trimmedQuery}&rdquo;</span>
              </button>
            )}

            {optionsSectionLabel && filteredOptions.length > 0 && (
              <div className="px-3 pt-2 pb-1 text-[10px] font-bold tracking-wide text-slate-400 uppercase dark:text-slate-500">
                {optionsSectionLabel}
              </div>
            )}

            {filteredOptions.length === 0 ? (
              showCustomOption ? null : (
                <div className="px-3 py-5 text-center text-xs text-slate-400">
                  {loadingOptions ? 'Đang tìm thêm thành viên...' : `${emptyText} "${query}"`}
                </div>
              )
            ) : (
              filteredOptions.map((item) => {
                const selected = value === item.name;
                return (
                  <button
                    key={item.name}
                    type="button"
                    onClick={() => handleSelect(item.name)}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                      selected
                        ? 'bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                        : 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{item.name}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {item.abbr && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {item.abbr}
                        </span>
                      )}
                      {selected && (
                        <Check className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                      )}
                    </span>
                  </button>
                );
              })
            )}

            {showCustomOption && !prioritizeCustomOnEnter && (
              <button
                type="button"
                onClick={() => handleSelect(trimmedQuery)}
                className="flex w-full items-center gap-2 border-t border-slate-100 bg-indigo-50/40 px-3 py-2 text-left text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100/60 dark:border-slate-800 dark:bg-indigo-950/25 dark:text-indigo-300 dark:hover:bg-indigo-950/50"
              >
                <PlusCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0 truncate">
                  Dùng tên tùy chỉnh: &ldquo;{trimmedQuery}&rdquo;
                </span>
              </button>
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};
