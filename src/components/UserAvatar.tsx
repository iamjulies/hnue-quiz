import React, { useState } from 'react';
import { Crown } from 'lucide-react';

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'T';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export const AVATAR_PREVIEW_PX = 224;
export const AVATAR_EXPORT_PX = 192;

export function loadImageFile(file: File): Promise<{ img: HTMLImageElement; objectUrl: string }> {
  if (!file.type.startsWith('image/')) {
    return Promise.reject(new Error('Vui lòng chọn tệp hình ảnh (PNG, JPG, WebP...).'));
  }
  if (file.size > 10 * 1024 * 1024) {
    return Promise.reject(new Error('Ảnh gốc quá lớn (tối đa 10MB).'));
  }

  const objectUrl = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ img: image, objectUrl });
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Không thể đọc tệp ảnh này.'));
    };
    image.src = objectUrl;
  });
}

function getEffectiveImageSize(
  img: HTMLImageElement,
  rotationDeg: number,
): { effW: number; effH: number } {
  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;
  const rotated = ((rotationDeg % 180) + 180) % 180 !== 0;
  return rotated ? { effW: ih, effH: iw } : { effW: iw, effH: ih };
}

export function clampAvatarOffset(
  img: HTMLImageElement,
  opts: { zoom: number; rotationDeg: number; offsetX: number; offsetY: number; previewSize?: number },
): { offsetX: number; offsetY: number } {
  const previewSize = opts.previewSize ?? AVATAR_PREVIEW_PX;
  const { effW, effH } = getEffectiveImageSize(img, opts.rotationDeg);
  const coverScale = Math.max(previewSize / effW, previewSize / effH);
  const drawW = effW * coverScale * opts.zoom;
  const drawH = effH * coverScale * opts.zoom;
  const maxPanX = Math.max(0, (drawW - previewSize) / 2);
  const maxPanY = Math.max(0, (drawH - previewSize) / 2);

  return {
    offsetX: Math.min(maxPanX, Math.max(-maxPanX, opts.offsetX)),
    offsetY: Math.min(maxPanY, Math.max(-maxPanY, opts.offsetY)),
  };
}

export function renderTransformedAvatarCanvas(
  ctx: CanvasRenderingContext2D,
  size: number,
  img: HTMLImageElement,
  opts: { zoom: number; rotationDeg: number; offsetX: number; offsetY: number; previewSize?: number },
): void {
  const previewSize = opts.previewSize ?? AVATAR_PREVIEW_PX;
  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;
  const { effW, effH } = getEffectiveImageSize(img, opts.rotationDeg);
  const coverScale = Math.max(size / effW, size / effH);
  const ratio = size / previewSize;

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.translate(size / 2 + opts.offsetX * ratio, size / 2 + opts.offsetY * ratio);
  ctx.rotate((opts.rotationDeg * Math.PI) / 180);
  const drawScale = coverScale * opts.zoom;
  ctx.scale(drawScale, drawScale);
  ctx.drawImage(img, -iw / 2, -ih / 2, iw, ih);
  ctx.restore();
}

/**
 * Exports a user-cropped, zoomed, rotated circular avatar at 192x192px (< 45KB).
 */
export function exportCroppedAvatarDataUrl(
  img: HTMLImageElement,
  opts: { zoom: number; rotationDeg: number; offsetX: number; offsetY: number; previewSize?: number },
): string {
  const attemptEncode = (mime: string, quality: number): string => {
    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_EXPORT_PX;
    canvas.height = AVATAR_EXPORT_PX;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh Canvas.');
    renderTransformedAvatarCanvas(ctx, AVATAR_EXPORT_PX, img, opts);
    return canvas.toDataURL(mime, quality);
  };

  const attempts: Array<[string, number]> = [
    ['image/webp', 0.86],
    ['image/jpeg', 0.86],
    ['image/jpeg', 0.74],
    ['image/jpeg', 0.6],
  ];

  for (const [mime, q] of attempts) {
    const dataUrl = attemptEncode(mime, q);
    const byteSize = Math.ceil((dataUrl.length * 3) / 4);
    if (byteSize <= 45 * 1024 && dataUrl.startsWith(`data:${mime}`)) {
      return dataUrl;
    }
  }

  return attemptEncode('image/jpeg', 0.5);
}

/**
 * Compresses and center-crops an image file to a lightweight 192x192 data URL
 * so it can be stored directly in `profiles.avatar_url` without needing Storage buckets.
 */
export async function resizeImageToDataUrl(file: File): Promise<string> {
  const { img, objectUrl } = await loadImageFile(file);
  try {
    return exportCroppedAvatarDataUrl(img, {
      zoom: 1,
      rotationDeg: 0,
      offsetX: 0,
      offsetY: 0,
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export type AvatarRankFrame =
  | 'gold'
  | 'silver'
  | 'bronze'
  | 'sapphire'
  | 'amethyst'
  | 1
  | 2
  | 3
  | 4
  | 5
  | null;

interface UserAvatarProps {
  src?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
  rankFrame?: AvatarRankFrame;
  isOnline?: boolean;
  offlineBadge?: string | null;
}

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-7 w-7 text-[11px]',
  md: 'h-10 w-10 text-sm',
  lg: 'h-16 w-16 text-xl',
};

function normalizeRankFrame(
  rankFrame?: AvatarRankFrame,
): 'gold' | 'silver' | 'bronze' | 'sapphire' | 'amethyst' | null {
  if (rankFrame === 1 || rankFrame === 'gold') return 'gold';
  if (rankFrame === 2 || rankFrame === 'silver') return 'silver';
  if (rankFrame === 3 || rankFrame === 'bronze') return 'bronze';
  if (rankFrame === 4 || rankFrame === 'sapphire') return 'sapphire';
  if (rankFrame === 5 || rankFrame === 'amethyst') return 'amethyst';
  return null;
}

const FRAME_RING_CLASSES: Record<
  'gold' | 'silver' | 'bronze' | 'sapphire' | 'amethyst',
  string
> = {
  gold: 'ring-2 ring-amber-400 ring-offset-1 ring-offset-white dark:ring-offset-slate-900 shadow-[0_0_10px_rgba(251,191,36,0.45)]',
  silver:
    'ring-2 ring-sky-300 ring-offset-1 ring-offset-white dark:ring-indigo-300 dark:ring-offset-slate-900 shadow-[0_0_8px_rgba(125,211,252,0.4)]',
  bronze:
    'ring-2 ring-orange-400/90 ring-offset-1 ring-offset-white dark:ring-rose-400/80 dark:ring-offset-slate-900 shadow-[0_0_8px_rgba(251,146,60,0.35)]',
  sapphire:
    'ring-2 ring-cyan-400 ring-offset-1 ring-offset-white dark:ring-teal-400 dark:ring-offset-slate-900 shadow-[0_0_9px_rgba(34,211,238,0.4)]',
  amethyst:
    'ring-2 ring-purple-400 ring-offset-1 ring-offset-white dark:ring-fuchsia-400 dark:ring-offset-slate-900 shadow-[0_0_8px_rgba(192,132,252,0.38)]',
};

export const UserAvatar: React.FC<UserAvatarProps> = ({
  src,
  name,
  size = 'sm',
  className = '',
  rankFrame = null,
  isOnline = false,
  offlineBadge = null,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const cleanSrc = src?.trim() || '';
  const frame = normalizeRankFrame(rankFrame);
  const frameClass = frame ? FRAME_RING_CLASSES[frame] : '';

  React.useEffect(() => {
    setImgFailed(false);
  }, [cleanSrc]);

  const avatarNode =
    cleanSrc && !imgFailed ? (
      <img
        src={cleanSrc}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`shrink-0 rounded-full border border-slate-200 object-cover dark:border-slate-700 ${SIZE_CLASSES[size]} ${frameClass} ${className}`}
      />
    ) : (
      <div
        aria-label={name}
        className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-600 via-blue-600 to-emerald-500 font-extrabold text-white ${SIZE_CLASSES[size]} ${frameClass} ${className}`}
      >
        {getInitials(name)}
      </div>
    );

  const showOfflineBadge = !isOnline && Boolean(offlineBadge);

  if (!frame && !isOnline && !showOfflineBadge) return avatarNode;

  const onlineDotSize =
    size === 'lg'
      ? 'h-3.5 w-3.5'
      : size === 'md'
        ? 'h-2.5 w-2.5'
        : size === 'sm'
          ? 'h-2 w-2'
          : 'h-1.5 w-1.5';

  return (
    <span className="relative inline-flex shrink-0">
      {avatarNode}
      {frame === 'gold' && (
        <span
          title="Quán quân kỳ trước"
          className={`pointer-events-none absolute -top-1.5 -right-1.5 flex items-center justify-center rounded-full bg-amber-400 text-amber-950 shadow-xs ${
            size === 'lg' ? 'h-5 w-5' : size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5'
          }`}
        >
          <Crown className={size === 'lg' ? 'h-3 w-3' : 'h-2.5 w-2.5'} />
        </span>
      )}
      {isOnline && (
        <span
          title="Đang hoạt động"
          className={`pointer-events-none absolute right-0 bottom-0 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900 ${onlineDotSize}`}
        />
      )}
      {showOfflineBadge && offlineBadge && (
        <span
          title={`Hoạt động ${offlineBadge} trước`}
          className={`pointer-events-none absolute -right-1 -bottom-0.5 rounded-full px-1 py-0 text-[8px] leading-tight font-extrabold ring-1 ring-white dark:ring-slate-900 ${
            offlineBadge.endsWith('g')
              ? 'bg-slate-100 text-slate-500 dark:bg-slate-800/90 dark:text-slate-400'
              : 'bg-emerald-50 text-emerald-700 dark:bg-slate-800 dark:text-emerald-400'
          }`}
        >
          {offlineBadge}
        </span>
      )}
    </span>
  );
};
