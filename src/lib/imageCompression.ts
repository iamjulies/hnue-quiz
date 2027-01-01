import { supabase } from './supabase';
import { cfMedia, isCfPrimaryActive } from './cfDataApi';

export const QUESTION_IMAGES_BUCKET = 'question-images';
const DEFAULT_MAX_WIDTH = 1200;
const DEFAULT_QUALITY = 0.82;
const MAX_RAW_INPUT_BYTES = 12 * 1024 * 1024;

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    } catch {
      resolve(null);
    }
  });
}

function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Không thể đọc tệp ảnh này.'));
    };
    img.src = objectUrl;
  });
}

export async function compressImageFile(
  file: File | Blob,
  options?: { maxWidth?: number; quality?: number },
): Promise<{ blob: Blob; contentType: string; ext: string }> {
  const maxWidth = options?.maxWidth ?? DEFAULT_MAX_WIDTH;
  const quality = options?.quality ?? DEFAULT_QUALITY;

  const img = await loadImageElement(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;

  if (!srcWidth || !srcHeight) {
    throw new Error('Ảnh không hợp lệ hoặc bị hỏng.');
  }

  const scale = srcWidth > maxWidth ? maxWidth / srcWidth : 1;
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ xử lý ảnh Canvas.');
  }

  // Fill white background before drawing so transparent PNGs stay crisp when viewed on dark backgrounds
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const webpBlob = await canvasToBlob(canvas, 'image/webp', quality);
  if (webpBlob && webpBlob.type === 'image/webp') {
    return { blob: webpBlob, contentType: 'image/webp', ext: 'webp' };
  }

  const jpegBlob = await canvasToBlob(canvas, 'image/jpeg', quality);
  if (jpegBlob) {
    return { blob: jpegBlob, contentType: 'image/jpeg', ext: 'jpg' };
  }

  throw new Error('Không thể nén ảnh trên trình duyệt này.');
}

export async function uploadQuestionImage(file: File | Blob, userId: string): Promise<string> {
  if (!userId) {
    throw new Error('Vui lòng đăng nhập để tải ảnh lên.');
  }
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Chỉ hỗ trợ tệp hình ảnh (PNG, JPG, WebP).');
  }
  if (file.size > MAX_RAW_INPUT_BYTES) {
    throw new Error('Ảnh gốc quá lớn (tối đa 12MB).');
  }

  const { blob, contentType, ext } = await compressImageFile(file, {
    maxWidth: DEFAULT_MAX_WIDTH,
    quality: DEFAULT_QUALITY,
  });

  if (isCfPrimaryActive()) {
    const uploaded = await cfMedia.upload({
      bucket: 'question-images',
      blob,
      ext,
      name: file instanceof File && file.name ? file.name : `image.${ext}`,
    });
    if (!uploaded.publicUrl) {
      throw new Error('Không nhận được URL ảnh sau khi tải lên R2.');
    }
    return uploaded.publicUrl;
  }

  const randomSuffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  const path = `${userId}/${Date.now()}-${randomSuffix}.${ext}`;

  const { error } = await supabase.storage
    .from(QUESTION_IMAGES_BUCKET)
    .upload(path, blob, {
      contentType,
      cacheControl: '31536000',
      upsert: false,
    });

  if (error) {
    throw new Error(`Không thể tải ảnh lên: ${error.message}`);
  }

  const { data } = supabase.storage.from(QUESTION_IMAGES_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

export async function deleteQuestionImageByUrl(publicUrl: string, userId?: string): Promise<void> {
  if (!publicUrl || !userId) return;

  const r2Marker = '/media/question-images/';
  const r2Idx = publicUrl.indexOf(r2Marker);
  if (r2Idx !== -1) {
    const r2Key = decodeURIComponent(publicUrl.slice(r2Idx + 1).split('?')[0] || '');
    if (!r2Key.startsWith(`media/question-images/${userId}/`)) return;
    try {
      await cfMedia.removeKeys([r2Key]);
    } catch {
      // Non-blocking cleanup
    }
    return;
  }

  const marker = `/object/public/${QUESTION_IMAGES_BUCKET}/`;
  const idx = publicUrl.indexOf(marker);
  if (idx === -1) return;

  const objectPath = decodeURIComponent(publicUrl.slice(idx + marker.length).split('?')[0] || '');
  if (!objectPath.startsWith(`${userId}/`)) return;

  try {
    await supabase.storage.from(QUESTION_IMAGES_BUCKET).remove([objectPath]);
  } catch {
    // Non-blocking cleanup
  }
}
