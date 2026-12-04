import React, { useState } from 'react';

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

interface UserAvatarProps {
  src?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-7 w-7 text-[11px]',
  md: 'h-10 w-10 text-sm',
  lg: 'h-16 w-16 text-xl',
};

export const UserAvatar: React.FC<UserAvatarProps> = ({
  src,
  name,
  size = 'sm',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const cleanSrc = src?.trim() || '';

  React.useEffect(() => {
    setImgFailed(false);
  }, [cleanSrc]);

  if (cleanSrc && !imgFailed) {
    return (
      <img
        src={cleanSrc}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`shrink-0 rounded-full border border-slate-200 object-cover dark:border-slate-700 ${SIZE_CLASSES[size]} ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={name}
      className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-600 via-blue-600 to-emerald-500 font-extrabold text-white ${SIZE_CLASSES[size]} ${className}`}
    >
      {getInitials(name)}
    </div>
  );
};
