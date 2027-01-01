import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  FolderOpen,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { cfMedia, type CfMediaItem } from '../../lib/cfDataApi';

interface R2ImagePickerModalProps {
  open: boolean;
  targetLabel?: string;
  isAdmin?: boolean;
  onClose: () => void;
  onSelectUrl: (url: string) => void;
}

function formatMediaBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatShortDate(iso: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  return new Date(ts).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  });
}

export const R2ImagePickerModal: React.FC<R2ImagePickerModalProps> = ({
  open,
  targetLabel,
  isAdmin = false,
  onClose,
  onSelectUrl,
}) => {
  const [items, setItems] = useState<CfMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  const loadImages = useCallback(
    async (targetScope: 'mine' | 'all') => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await cfMedia.list({
          kind: 'image',
          scope: targetScope,
          limit: 120,
        });
        setItems(Array.isArray(res.items) ? res.items : []);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Không thể tải danh sách ảnh từ kho R2.',
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!open) return;
    void loadImages(scope);
  }, [open, scope, loadImages]);

  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [open, onClose]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        (item.prompt || '').toLowerCase().includes(q) ||
        item.key.toLowerCase().includes(q),
    );
  }, [items, query]);

  const handleDeleteItem = async (e: React.MouseEvent, item: CfMediaItem) => {
    e.stopPropagation();
    if (deletingKey) return;
    setDeletingKey(item.key);
    try {
      await cfMedia.removeKeys([item.key]);
      setItems((prev) => prev.filter((x) => x.key !== item.key));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể xóa ảnh khỏi R2.');
    } finally {
      setDeletingKey(null);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="r2-image-picker-title"
        className="hnue-liquid-modal flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-sky-600 text-white shadow-xs">
              <FolderOpen className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2
                id="r2-image-picker-title"
                className="text-sm font-extrabold text-slate-900 sm:text-base dark:text-white"
              >
                Kho ảnh R2 {targetLabel ? `— ${targetLabel}` : ''}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Chọn lại ảnh đã tải lên hoặc tranh AI đã vẽ trên Cloudflare R2
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng kho ảnh"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search & Toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200/70 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm theo tên file hoặc prompt tranh AI..."
              className="w-full rounded-xl border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          {isAdmin && (
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-[11px] font-bold dark:border-slate-700 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setScope('mine')}
                className={`rounded-lg px-2.5 py-1 transition ${
                  scope === 'mine'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                Của tôi
              </button>
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`rounded-lg px-2.5 py-1 transition ${
                  scope === 'all'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                Tất cả R2
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadImages(scope)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {errorMsg && (
            <div className="mb-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {loading ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center gap-2 text-xs font-semibold text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
              Đang tải ảnh từ Cloudflare R2...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="flex min-h-[200px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              <FolderOpen className="h-7 w-7 opacity-50" />
              <p className="font-bold text-slate-700 dark:text-slate-200">
                {items.length === 0
                  ? 'Kho ảnh R2 của bạn chưa có ảnh nào.'
                  : 'Không tìm thấy ảnh khớp với từ khóa.'}
              </p>
              <p>Tải ảnh minh họa hoặc vẽ tranh AI một lần, ảnh sẽ tự động lưu tại đây.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {filteredItems.map((item) => (
                <div
                  key={item.key}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    onSelectUrl(item.url);
                    onClose();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectUrl(item.url);
                      onClose();
                    }
                  }}
                  className="group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:-translate-y-0.5 hover:border-indigo-400 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500"
                >
                  <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-slate-100 p-1.5 dark:bg-slate-950">
                    <img
                      src={item.url}
                      alt={item.name}
                      loading="lazy"
                      className="max-h-full max-w-full rounded-lg object-contain"
                    />
                    <span
                      className={`absolute top-1.5 left-1.5 inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold shadow-2xs ${
                        item.source === 'ai'
                          ? 'bg-fuchsia-600/90 text-white'
                          : 'bg-indigo-600/90 text-white'
                      }`}
                    >
                      {item.source === 'ai' ? (
                        <>
                          <Sparkles className="h-2.5 w-2.5" /> AI
                        </>
                      ) : (
                        <>
                          <Upload className="h-2.5 w-2.5" /> Upload
                        </>
                      )}
                    </span>
                    <button
                      type="button"
                      disabled={deletingKey === item.key}
                      onClick={(e) => void handleDeleteItem(e, item)}
                      title="Xóa ảnh này khỏi R2"
                      className="absolute top-1.5 right-1.5 rounded-lg bg-white/90 p-1 text-slate-500 opacity-0 shadow-xs transition group-hover:opacity-100 hover:bg-rose-50 hover:text-rose-600 dark:bg-slate-900/90 dark:text-slate-300 dark:hover:bg-rose-950/60"
                    >
                      {deletingKey === item.key ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-1.5 p-2.5">
                    <p
                      title={item.prompt || item.name}
                      className="line-clamp-2 text-[11px] leading-snug font-semibold text-slate-800 dark:text-slate-100"
                    >
                      {item.name}
                    </p>
                    <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400">
                      <span>{formatMediaBytes(item.size)}</span>
                      <span>{formatShortDate(item.uploadedAt)}</span>
                    </div>
                    <span className="mt-0.5 inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-50 px-2 py-1 text-[11px] font-bold text-indigo-700 transition group-hover:bg-indigo-600 group-hover:text-white dark:bg-indigo-950/50 dark:text-indigo-300">
                      <Check className="h-3 w-3" /> Chọn ảnh này
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
