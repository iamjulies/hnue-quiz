import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Check, ChevronDown, EyeOff, Search, X } from 'lucide-react';
import { ANONYMOUS_SCHOOL_VALUE, VIETNAM_SCHOOLS } from '../data/vietnamSchools';
import { stripVietnameseDiacritics } from '../lib/profile';

interface IndexedSchool {
  name: string;
  abbr: string;
  normName: string;
  normAbbr: string;
  abbrTokens: string[];
}

const INDEXED_SCHOOLS: IndexedSchool[] = VIETNAM_SCHOOLS.map((item) => {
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

const KNOWN_SCHOOL_SET = new Set<string>([
  ANONYMOUS_SCHOOL_VALUE,
  ...VIETNAM_SCHOOLS.map((s) => s.name),
]);

interface SchoolSelectProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  showLeadingIcon?: boolean;
  triggerClassName?: string;
}

export const SchoolSelect: React.FC<SchoolSelectProps> = ({
  value,
  onChange,
  placeholder = 'Chọn trường / Đơn vị (hoặc Ẩn danh)',
  showLeadingIcon = false,
  triggerClassName,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const raf = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });

    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const filteredSchools = useMemo(() => {
    const q = stripVietnameseDiacritics(query.trim().toLowerCase());
    if (!q) return INDEXED_SCHOOLS;

    const ranked: Array<{ item: IndexedSchool; score: number }> = [];
    for (const item of INDEXED_SCHOOLS) {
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
  }, [query]);

  const isLegacyCustomValue = Boolean(value.trim()) && !KNOWN_SCHOOL_SET.has(value.trim());

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        {showLeadingIcon && (
          <Building2 className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
        )}
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className={
            triggerClassName ||
            `flex w-full items-center justify-between gap-2 rounded-xl border border-slate-300 bg-slate-50 py-2.5 ${
              showLeadingIcon ? 'pl-9' : 'pl-3'
            } pr-8 text-left text-sm outline-none transition focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:focus:bg-slate-950`
          }
        >
          <span
            className={`min-w-0 flex-1 truncate ${
              value.trim()
                ? 'text-slate-900 dark:text-slate-100'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {value.trim() || placeholder}
          </span>
        </button>

        {value.trim() ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            aria-label="Xóa lựa chọn trường"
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

      {open && (
        <div className="absolute right-0 left-0 z-50 mt-1.5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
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
                    if (filteredSchools.length > 0 && query.trim()) {
                      handleSelect(filteredSchools[0].name);
                    }
                  }
                }}
                placeholder="Tìm tên trường hoặc viết tắt (HNUE, HUST, NEU, PTIT...)"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-7 pl-8 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-950"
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
          </div>

          <div className="max-h-60 overflow-y-auto py-1">
            {/* Fixed first row: Anonymous option */}
            <button
              type="button"
              onClick={() => handleSelect(ANONYMOUS_SCHOOL_VALUE)}
              className={`sticky top-0 z-10 flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs transition dark:border-slate-800 ${
                value === ANONYMOUS_SCHOOL_VALUE
                  ? 'bg-indigo-50 font-bold text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300'
                  : 'bg-slate-50/95 font-semibold text-slate-700 hover:bg-slate-100 dark:bg-slate-900/95 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <EyeOff className="h-3.5 w-3.5 text-slate-400" />
                <span>{ANONYMOUS_SCHOOL_VALUE}</span>
                <span className="rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                  Không tiết lộ trường
                </span>
              </span>
              {value === ANONYMOUS_SCHOOL_VALUE && (
                <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
              )}
            </button>

            {filteredSchools.length === 0 ? (
              <div className="px-3 py-5 text-center text-xs text-slate-400">
                Không tìm thấy trường phù hợp với &ldquo;{query}&rdquo;
              </div>
            ) : (
              filteredSchools.map((item) => {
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
          </div>
        </div>
      )}
    </div>
  );
};
