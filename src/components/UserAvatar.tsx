import React, { useState } from 'react';

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'T';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Compresses and center-crops an image file to a lightweight square data URL (< 40KB)
 * so it can be stored directly in `profiles.avatar_url` without needing Storage buckets.
 */
export async function resizeImageToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Vui lòng chọn tệp hình ảnh (PNG, JPG, WebP...).');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Ảnh gốc quá lớn (tối đa 10MB).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Không thể đọc tệp ảnh này.'));
      image.src = objectUrl;
    });

    const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const sx = Math.max(0, ((img.naturalWidth || img.width) - side) / 2);
    const sy = Math.max(0, ((img.naturalHeight || img.height) - side) / 2);

    const attemptEncode = (targetPx: number, mime: string, quality: number): string => {
      const canvas = document.createElement('canvas');
      canvas.width = targetPx;
      canvas.height = targetPx;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh Canvas.');
      ctx.drawImage(img, sx, sy, side, side, 0, 0, targetPx, targetPx);
      return canvas.toDataURL(mime, quality);
    };

    const attempts: Array<[number, string, number]> = [
      [160, 'image/webp', 0.82],
      [160, 'image/jpeg', 0.82],
      [140, 'image/jpeg', 0.72],
      [120, 'image/jpeg', 0.65],
    ];

    for (const [px, mime, q] of attempts) {
      const dataUrl = attemptEncode(px, mime, q);
      // Approximate base64 byte size
      const byteSize = Math.ceil((dataUrl.length * 3) / 4);
      if (byteSize <= 40 * 1024 && dataUrl.startsWith(`data:${mime}`)) {
        return dataUrl;
      }
    }

    return attemptEncode(112, 'image/jpeg', 0.6);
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
