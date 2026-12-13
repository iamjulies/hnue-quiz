import jsQR from 'jsqr';
import { parseOmrQrPayload } from '../omrSpec';
import {
  buildInkLuma,
  buildIntegralImage,
  clamp,
  queryBoxMean,
  snapAngleToRightAngle,
} from './geometry';
import type { QrDetectionInfo } from './types';

function tryJsQrOnRegion(
  source: HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  mode: 'raw' | 'contrast' | 'binarize' = 'raw',
  upscale = 1,
): ReturnType<typeof jsQR> {
  const tw = Math.max(1, Math.round(sw * upscale));
  const th = Math.max(1, Math.round(sh * upscale));
  const tmp = document.createElement('canvas');
  tmp.width = tw;
  tmp.height = th;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, tw, th);
  const imgData = ctx.getImageData(0, 0, tw, th);

  if (mode === 'contrast') {
    const d = imgData.data;
    let min = 255;
    let max = 0;
    for (let i = 0; i < d.length; i += 16) {
      const l = (0.35 * d[i] + 0.55 * d[i + 1] + 0.1 * d[i + 2]) | 0;
      if (l < min) min = l;
      if (l > max) max = l;
    }
    const span = Math.max(30, max - min);
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.35 * d[i] + 0.55 * d[i + 1] + 0.1 * d[i + 2];
      const norm = clamp(((l - min) / span) * 255, 0, 255);
      const bin =
        norm < 128 ? clamp(norm * 0.65, 0, 255) : clamp(128 + (norm - 128) * 1.45, 0, 255);
      d[i] = bin;
      d[i + 1] = bin;
      d[i + 2] = bin;
    }
  } else if (mode === 'binarize') {
    const d = imgData.data;
    const gray = buildInkLuma(d, tw, th);
    const integral = buildIntegralImage(gray, tw, th);
    const rad = Math.max(10, Math.round(Math.min(tw, th) * 0.045));
    for (let y = 0; y < th; y++) {
      const y0 = y - rad;
      const y1 = y + rad;
      const rowOff = y * tw;
      for (let x = 0; x < tw; x++) {
        const mean = queryBoxMean(integral, tw, th, x - rad, y0, x + rad, y1);
        const val = gray[rowOff + x];
        const bw = val < mean * 0.87 && mean - val > 8 ? 0 : 255;
        const off = (rowOff + x) * 4;
        d[off] = bw;
        d[off + 1] = bw;
        d[off + 2] = bw;
      }
    }
  }

  const code = jsQR(imgData.data, tw, th, {
    inversionAttempts: 'attemptBoth',
  });
  if (!code) return null;

  const shiftPt = (p: { x: number; y: number }) => ({
    x: p.x / upscale + sx,
    y: p.y / upscale + sy,
  });
  return {
    ...code,
    location: {
      ...code.location,
      topLeftCorner: shiftPt(code.location.topLeftCorner),
      topRightCorner: shiftPt(code.location.topRightCorner),
      bottomRightCorner: shiftPt(code.location.bottomRightCorner),
      bottomLeftCorner: shiftPt(code.location.bottomLeftCorner),
    },
  };
}

function detectQrCodeFromCanvas(canvas: HTMLCanvasElement): QrDetectionInfo | null {
  const w = canvas.width;
  const h = canvas.height;
  const qrUpscale = w < 1500 ? 1.75 : 1.25;

  const attempts: Array<() => ReturnType<typeof jsQR>> = [
    () => tryJsQrOnRegion(canvas, 0, 0, w, h, 'raw'),
    () => tryJsQrOnRegion(canvas, w * 0.42, 0, w * 0.58, h * 0.44, 'raw'),
    () => tryJsQrOnRegion(canvas, w * 0.42, 0, w * 0.58, h * 0.44, 'binarize', qrUpscale),
    () => tryJsQrOnRegion(canvas, w * 0.42, 0, w * 0.58, h * 0.44, 'contrast', qrUpscale),
    () => tryJsQrOnRegion(canvas, 0, 0, w, h * 0.48, 'binarize'),
    () => tryJsQrOnRegion(canvas, 0, 0, w, h, 'binarize'),
    () => tryJsQrOnRegion(canvas, 0, 0, w, h, 'contrast'),
    () => tryJsQrOnRegion(canvas, 0, h * 0.52, w, h * 0.48, 'raw'),
    () => tryJsQrOnRegion(canvas, 0, h * 0.52, w, h * 0.48, 'binarize'),
    () => tryJsQrOnRegion(canvas, 0, 0, w * 0.5, h * 0.48, 'binarize', qrUpscale),
    () => tryJsQrOnRegion(canvas, w * 0.48, h * 0.52, w * 0.52, h * 0.48, 'binarize', qrUpscale),
  ];

  for (const fn of attempts) {
    const hit = fn();
    if (!hit?.data) continue;
    const parsed = parseOmrQrPayload(hit.data);
    if (!parsed) continue;
    const { topLeftCorner, topRightCorner, bottomRightCorner, bottomLeftCorner } = hit.location;
    const rotationDeg = snapAngleToRightAngle(
      topRightCorner.x - topLeftCorner.x,
      topRightCorner.y - topLeftCorner.y,
    );
    return {
      payload: parsed,
      rotationDeg,
      location: {
        tl: topLeftCorner,
        tr: topRightCorner,
        br: bottomRightCorner,
        bl: bottomLeftCorner,
      },
    };
  }
  return null;
}

/**
 * Draws an image/video/canvas onto a scaled HTMLCanvasElement preserving aspect ratio.
 */
export function drawSourceToCanvas(
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
  maxDim: number,
): HTMLCanvasElement {
  const rawW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth || source.width
        : source.width;
  const rawH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight || source.height
        : source.height;

  const scale = maxDim > 0 && Math.max(rawW, rawH) > maxDim ? maxDim / Math.max(rawW, rawH) : 1;
  const targetW = Math.max(1, Math.round(rawW * scale));
  const targetH = Math.max(1, Math.round(rawH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    ctx.drawImage(source, 0, 0, targetW, targetH);
  }
  return canvas;
}

/**
 * Extracts only the QR code from a high-resolution image or live video frame.
 */
export function scanQrFromSource(
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
): QrDetectionInfo | null {
  const qrCanvas = drawSourceToCanvas(source, 2400);
  return detectQrCodeFromCanvas(qrCanvas);
}
