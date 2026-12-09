import jsQR from 'jsqr';
import {
  computeOmrLayout,
  OMR_BUBBLE_RADIUS,
  parseOmrQrPayload,
  type OmrLayout,
  type OmrLayoutInput,
  type OmrMarkerQuad,
  type OmrPoint,
  type OmrQrPayload,
} from './omrSpec';

export type OmrBubbleStatus = 'filled' | 'blank' | 'ambiguous';

export interface OmrDetectedQuestion {
  questionNumber: number; // 1-based
  selectedIndex: number | null; // 0..3 or null
  status: OmrBubbleStatus;
  reason?: string;
  /** Normalized fill scores in [0, 1] for [A, B, C, D] */
  scores: [number, number, number, number];
  /** Image-space coordinates of the 4 bubble centers on the oriented working image */
  bubbleCenters: [OmrPoint, OmrPoint, OmrPoint, OmrPoint];
  /** Estimated pixel radius on the working image */
  bubblePixelRadius: number;
}

export interface OmrDetectedTrueFalseSub {
  subIndex: number; // 0..9
  label: string; // 'a'..'j'
  /** true = Đ/T filled, false = S/F filled, null = blank or undecidable */
  selectedValue: boolean | null;
  status: OmrBubbleStatus;
  reason?: string;
  /** Normalized fill scores in [0, 1] for [Đ/T, S/F] */
  scores: [number, number];
  /** Image-space coordinates of [Đ/T, S/F] bubble centers on the oriented working image */
  bubbleCenters: [OmrPoint, OmrPoint];
  bubblePixelRadius: number;
}

export interface OmrDetectedTrueFalseQuestion {
  questionNumber: number; // 1-based matching printOrderedQuestions
  subItems: OmrDetectedTrueFalseSub[];
  hasAmbiguous: boolean;
  answeredSubCount: number;
}

export interface OmrDetectedShortColumn {
  colIndex: number; // 0..3
  selectedChar: string | null; // '-', ',', '0'..'9', or null
  selectedRowIndex: number | null; // 0..10
  status: OmrBubbleStatus;
  reason?: string;
  scores: { rowIndex: number; char: string; score: number }[];
  bubbleCenters: { rowIndex: number; char: string; point: OmrPoint }[];
  bubblePixelRadius: number;
}

export interface OmrDetectedShortQuestion {
  questionNumber: number; // 1-based matching printOrderedQuestions
  value: string; // Concatenated left-to-right characters (e.g. "-1,5")
  status: OmrBubbleStatus;
  hasAmbiguous: boolean;
  reason?: string;
  skippedMiddleCols: number[]; // 0-based col indices left blank between filled columns
  columns: [
    OmrDetectedShortColumn,
    OmrDetectedShortColumn,
    OmrDetectedShortColumn,
    OmrDetectedShortColumn,
  ];
}

export interface OmrScanResult {
  imageWidth: number;
  imageHeight: number;
  /** Oriented working image (auto-rotated upright if QR angle was 90/180/270 deg) */
  orientedCanvas: HTMLCanvasElement;
  qrPayload: OmrQrPayload | null;
  rotationAppliedDeg: 0 | 90 | 180 | 270;
  autoDetectedCorners: boolean;
  corners: OmrMarkerQuad;
  detectedLayoutQuestions: number;
  detectedMcqCount: number;
  detectedTfCount: number;
  detectedShortCount: number;
  detectedTfStatementCounts: number[];
  detectedClusterCount: number;
  localRefinementEnabled: boolean;
  localRefinedClusters: number;
  totalClusters: number;
  questions: OmrDetectedQuestion[];
  tfQuestions: OmrDetectedTrueFalseQuestion[];
  shortQuestions: OmrDetectedShortQuestion[];
  ambiguousCount: number;
  answeredCount: number;
}

interface HomographyMatrix {
  // 3x3 row-major matrix [m0,m1,m2, m3,m4,m5, m6,m7,m8]
  m: [number, number, number, number, number, number, number, number, number];
}

interface SquareCandidate extends OmrPoint {
  cx: number;
  cy: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  area: number;
  solidity: number;
  haloContrast: number;
}

interface QrDetectionInfo {
  payload: OmrQrPayload;
  rotationDeg: 0 | 90 | 180 | 270;
  location: {
    tl: OmrPoint;
    tr: OmrPoint;
    br: OmrPoint;
    bl: OmrPoint;
  };
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Solves projective homography H mapping src[0..3] -> dst[0..3].
 */
function solveHomography(
  src: [OmrPoint, OmrPoint, OmrPoint, OmrPoint],
  dst: [OmrPoint, OmrPoint, OmrPoint, OmrPoint],
): HomographyMatrix | null {
  // Build 8x9 augmented matrix for DLT (h8 = 1)
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const x = src[i].x;
    const y = src[i].y;
    const u = dst[i].x;
    const v = dst[i].y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }

  // Gaussian elimination with partial pivoting
  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(A[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(A[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-9) return null;
    if (pivotRow !== col) {
      const tmp = A[col];
      A[col] = A[pivotRow];
      A[pivotRow] = tmp;
    }

    const pivot = A[col][col];
    for (let j = col; j <= n; j++) {
      A[col][j] /= pivot;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = A[r][col];
      if (Math.abs(factor) < 1e-12) continue;
      for (let j = col; j <= n; j++) {
        A[r][j] -= factor * A[col][j];
      }
    }
  }

  return {
    m: [
      A[0][8],
      A[1][8],
      A[2][8],
      A[3][8],
      A[4][8],
      A[5][8],
      A[6][8],
      A[7][8],
      1,
    ],
  };
}

function applyHomography(h: HomographyMatrix, p: OmrPoint): OmrPoint {
  const m = h.m;
  const w = m[6] * p.x + m[7] * p.y + m[8];
  const safeW = Math.abs(w) < 1e-9 ? 1e-9 : w;
  return {
    x: (m[0] * p.x + m[1] * p.y + m[2]) / safeW,
    y: (m[3] * p.x + m[4] * p.y + m[5]) / safeW,
  };
}

/**
 * Fits a closed-form least-squares 2D affine HomographyMatrix (h6=0, h7=0, h8=1)
 * mapping an axis-aligned template rectangle [tl, tr, br, bl] -> image quad [dTL, dTR, dBR, dBL].
 * Unlike unconstrained 8-DOF projective homography, affine prevents keystone blow-up
 * on tall, narrow 10-question clusters.
 */
function fitClusterAffineMatrix(
  srcMarkers: OmrMarkerQuad,
  dstQuad: OmrMarkerQuad,
): HomographyMatrix | null {
  const hw = (srcMarkers.tr.x - srcMarkers.tl.x) / 2;
  const hh = (srcMarkers.bl.y - srcMarkers.tl.y) / 2;
  if (hw < 1 || hh < 1) return null;

  const cx = (srcMarkers.tl.x + srcMarkers.tr.x) / 2;
  const cy = (srcMarkers.tl.y + srcMarkers.bl.y) / 2;

  const { tl, tr, br, bl } = dstQuad;
  const tx = (tl.x + tr.x + br.x + bl.x) / 4;
  const ax = (tr.x + br.x - (tl.x + bl.x)) / 4;
  const bx = (bl.x + br.x - (tl.x + tr.x)) / 4;

  const ty = (tl.y + tr.y + br.y + bl.y) / 4;
  const cyCoef = (tr.y + br.y - (tl.y + bl.y)) / 4;
  const dy = (bl.y + br.y - (tl.y + tr.y)) / 4;

  const m0 = ax / hw;
  const m1 = bx / hh;
  const m2 = tx - m0 * cx - m1 * cy;
  const m3 = cyCoef / hw;
  const m4 = dy / hh;
  const m5 = ty - m3 * cx - m4 * cy;

  return { m: [m0, m1, m2, m3, m4, m5, 0, 0, 1] };
}

function isConvexCanvasQuad(tl: OmrPoint, tr: OmrPoint, br: OmrPoint, bl: OmrPoint): boolean {
  const cross = (p1: OmrPoint, p2: OmrPoint, p3: OmrPoint) =>
    (p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x);
  return cross(tl, tr, br) > 0 && cross(tr, br, bl) > 0 && cross(br, bl, tl) > 0 && cross(bl, tl, tr) > 0;
}

/**
 * Validates all 4 refined local cluster fiducials against the global homography prediction
 * and quad invariants before returning a constrained affine local transform.
 */
function buildValidatedLocalTransform(params: {
  clusterMarkers: OmrMarkerQuad;
  testPoints: OmrPoint[];
  predQuad: OmrMarkerQuad;
  refPoints: {
    tl: OmrPoint | null;
    tr: OmrPoint | null;
    br: OmrPoint | null;
    bl: OmrPoint | null;
  };
  globalHomography: HomographyMatrix;
  avgPxPerUnit: number;
}): HomographyMatrix | null {
  const { clusterMarkers, testPoints, predQuad, refPoints, globalHomography, avgPxPerUnit } = params;
  const { tl, tr, br, bl } = refPoints;
  if (!tl || !tr || !br || !bl) return null;

  const maxShiftPx = 16 * avgPxPerUnit;

  // 1. Per-corner deviation limit vs globalHomography prediction
  if (
    dist(tl, predQuad.tl) > maxShiftPx ||
    dist(tr, predQuad.tr) > maxShiftPx ||
    dist(br, predQuad.br) > maxShiftPx ||
    dist(bl, predQuad.bl) > maxShiftPx
  ) {
    return null;
  }

  // 2. Must remain a non-twisted convex quad
  if (!isConvexCanvasQuad(tl, tr, br, bl)) {
    return null;
  }

  // 3. Quad side & diagonal ratios (<= 10% distortion tolerance)
  const topW = dist(tl, tr);
  const botW = dist(bl, br);
  const leftH = dist(tl, bl);
  const rightH = dist(tr, br);
  const diag1 = dist(tl, br);
  const diag2 = dist(tr, bl);

  if (Math.min(topW, botW) / Math.max(1e-6, Math.max(topW, botW)) < 0.9) return null;
  if (Math.min(leftH, rightH) / Math.max(1e-6, Math.max(leftH, rightH)) < 0.9) return null;
  if (Math.min(diag1, diag2) / Math.max(1e-6, Math.max(diag1, diag2)) < 0.9) return null;

  const predTopW = dist(predQuad.tl, predQuad.tr);
  const predBotW = dist(predQuad.bl, predQuad.br);
  const predLeftH = dist(predQuad.tl, predQuad.bl);
  const predRightH = dist(predQuad.tr, predQuad.br);

  const edgeMatches = [
    Math.min(topW, predTopW) / Math.max(1e-6, Math.max(topW, predTopW)),
    Math.min(botW, predBotW) / Math.max(1e-6, Math.max(botW, predBotW)),
    Math.min(leftH, predLeftH) / Math.max(1e-6, Math.max(leftH, predLeftH)),
    Math.min(rightH, predRightH) / Math.max(1e-6, Math.max(rightH, predRightH)),
  ];
  if (Math.min(...edgeMatches) < 0.9) return null;

  // 4. Fit stable affine transform (no projective keystone distortion)
  const localAffine = fitClusterAffineMatrix(clusterMarkers, { tl, tr, br, bl });
  if (!localAffine) return null;

  // 5. Verify every cluster boundary & extreme bubble stays within 16 template units of globalHomography
  const checkPts: OmrPoint[] = [
    clusterMarkers.tl,
    clusterMarkers.tr,
    clusterMarkers.br,
    clusterMarkers.bl,
    ...testPoints,
  ];
  for (const pt of checkPts) {
    const gPt = applyHomography(globalHomography, pt);
    const lPt = applyHomography(localAffine, pt);
    if (dist(gPt, lPt) > maxShiftPx) {
      return null;
    }
  }

  return localAffine;
}

/**
 * Converts RGBA pixels into ink-sensitive luminance where white paper is high (~255)
 * and black pencil, blue ballpoint pen, and black ink are all very low.
 */
function buildInkLuma(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const total = width * height;
  const gray = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const off = i * 4;
    const r = rgba[off];
    const g = rgba[off + 1];
    const b = rgba[off + 2];
    gray[i] = (0.45 * r + 0.45 * g + 0.1 * b + 0.5) | 0;
  }
  return gray;
}

/**
 * Rotates a canvas clockwise by 0, 90, 180, or 270 degrees.
 */
function rotateCanvas(source: HTMLCanvasElement, deg: 0 | 90 | 180 | 270): HTMLCanvasElement {
  if (deg === 0) return source;
  const out = document.createElement('canvas');
  const sw = source.width;
  const sh = source.height;
  if (deg === 90 || deg === 270) {
    out.width = sh;
    out.height = sw;
  } else {
    out.width = sw;
    out.height = sh;
  }
  const ctx = out.getContext('2d');
  if (!ctx) return source;
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(source, -sw / 2, -sh / 2);
  return out;
}

function snapAngleToRightAngle(dx: number, dy: number): 0 | 90 | 180 | 270 {
  // Wait: topLeft -> topRight should point right (dx > 0, dy ≈ 0)
  const rad = Math.atan2(dy, dx);
  const deg = (rad * 180) / Math.PI; // -180..180
  if (deg >= -45 && deg < 45) return 0;
  if (deg >= 45 && deg < 135) return 270; // rotated 90 CW in photo -> rotate 270 CW to bring upright
  if (deg >= -135 && deg < -45) return 90;
  return 180;
}

function mapPointAfterRotation(
  pt: OmrPoint,
  w: number,
  h: number,
  deg: 0 | 90 | 180 | 270,
): OmrPoint {
  if (deg === 0) return pt;
  if (deg === 90) return { x: h - pt.y, y: pt.x };
  if (deg === 180) return { x: w - pt.x, y: h - pt.y };
  return { x: pt.y, y: w - pt.x };
}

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
      const bin = norm < 128 ? clamp(norm * 0.65, 0, 255) : clamp(128 + (norm - 128) * 1.45, 0, 255);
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
    // Upright top-right & full page passes first
    () => tryJsQrOnRegion(canvas, 0, 0, w, h, 'raw'),
    () => tryJsQrOnRegion(canvas, w * 0.42, 0, w * 0.58, h * 0.44, 'raw'),
    () => tryJsQrOnRegion(canvas, w * 0.42, 0, w * 0.58, h * 0.44, 'binarize', qrUpscale),
    () => tryJsQrOnRegion(canvas, w * 0.42, 0, w * 0.58, h * 0.44, 'contrast', qrUpscale),
    () => tryJsQrOnRegion(canvas, 0, 0, w, h * 0.48, 'binarize'),
    () => tryJsQrOnRegion(canvas, 0, 0, w, h, 'binarize'),
    () => tryJsQrOnRegion(canvas, 0, 0, w, h, 'contrast'),
    // Rotated 90 / 180 / 270 degree fallback crops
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

/**
 * Builds a 2D prefix-sum integral image over inkLuma for fast O(1) box mean queries.
 */
function buildIntegralImage(gray: Uint8Array, w: number, h: number): Int32Array {
  const stride = w + 1;
  const integral = new Int32Array(stride * (h + 1));
  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    const gOff = (y - 1) * w;
    const iOff = y * stride;
    const prevOff = (y - 1) * stride;
    for (let x = 1; x <= w; x++) {
      rowSum += gray[gOff + (x - 1)];
      integral[iOff + x] = integral[prevOff + x] + rowSum;
    }
  }
  return integral;
}

function queryBoxMean(
  integral: Int32Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const cx0 = clamp(x0 | 0, 0, w - 1);
  const cy0 = clamp(y0 | 0, 0, h - 1);
  const cx1 = clamp(x1 | 0, 0, w - 1);
  const cy1 = clamp(y1 | 0, 0, h - 1);
  if (cx1 < cx0 || cy1 < cy0) return 255;
  const stride = w + 1;
  const sum =
    integral[(cy1 + 1) * stride + (cx1 + 1)] -
    integral[cy0 * stride + (cx1 + 1)] -
    integral[(cy1 + 1) * stride + cx0] +
    integral[cy0 * stride + cx0];
  const area = (cx1 - cx0 + 1) * (cy1 - cy0 + 1);
  return sum / Math.max(1, area);
}

/**
 * Finds solid black square fiducial candidates using adaptive box thresholding + BFS.
 */
function findSquareCandidates(
  gray: Uint8Array,
  integral: Int32Array,
  w: number,
  h: number,
  excludeBox?: { minX: number; minY: number; maxX: number; maxY: number } | null,
): SquareCandidate[] {
  const radius = Math.max(36, Math.round(Math.min(w, h) * 0.08));
  const mask = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const y0 = y - radius;
    const y1 = y + radius;
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const mean = queryBoxMean(integral, w, h, x - radius, y0, x + radius, y1);
      const val = gray[rowOff + x];
      if (val < mean * 0.72 && mean - val > 22) {
        mask[rowOff + x] = 1;
      }
    }
  }

  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  const candidates: SquareCandidate[] = [];

  const minSide = Math.max(10, Math.round(Math.min(w, h) * 0.015));
  const maxSide = Math.round(Math.min(w, h) * 0.14);
  const minArea = Math.max(85, minSide * minSide * 0.6);

  for (let startIdx = 0; startIdx < w * h; startIdx++) {
    if (mask[startIdx] === 0 || visited[startIdx] === 1) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = startIdx;
    visited[startIdx] = 1;

    let area = 0;
    let sumX = 0;
    let sumY = 0;
    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;

    while (head < tail) {
      const idx = queue[head++];
      const px = idx % w;
      const py = (idx / w) | 0;

      area++;
      sumX += px;
      sumY += py;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;

      // 4-connected neighbors
      if (px > 0) {
        const n = idx - 1;
        if (mask[n] === 1 && visited[n] === 0) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (px + 1 < w) {
        const n = idx + 1;
        if (mask[n] === 1 && visited[n] === 0) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (py > 0) {
        const n = idx - w;
        if (mask[n] === 1 && visited[n] === 0) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
      if (py + 1 < h) {
        const n = idx + w;
        if (mask[n] === 1 && visited[n] === 0) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }

    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    if (area < minArea || bw < minSide || bh < minSide || bw > maxSide || bh > maxSide) {
      continue;
    }

    const aspect = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));
    if (aspect > 1.7) continue;

    const solidity = area / (bw * bh);
    if (solidity < 0.62) continue;

    const cx = sumX / area;
    const cy = sumY / area;

    // Exclude components overlapping the header QR code zone
    if (
      excludeBox &&
      cx >= excludeBox.minX &&
      cx <= excludeBox.maxX &&
      cy >= excludeBox.minY &&
      cy <= excludeBox.maxY
    ) {
      continue;
    }

    // Verify bright white paper quiet-zone around the dark square
    const pad = Math.max(4, Math.round(Math.max(bw, bh) * 0.35));
    const insideMean = queryBoxMean(integral, w, h, minX + 1, minY + 1, maxX - 1, maxY - 1);
    const outerMean = queryBoxMean(integral, w, h, minX - pad, minY - pad, maxX + pad, maxY + pad);
    const outerTotalArea = (bw + 2 * pad) * (bh + 2 * pad);
    const innerArea = bw * bh;
    const ringMean =
      (outerMean * outerTotalArea - insideMean * innerArea) /
      Math.max(1, outerTotalArea - innerArea);
    const haloContrast = ringMean - insideMean;
    if (haloContrast < 42) continue;

    candidates.push({
      x: cx,
      y: cy,
      cx,
      cy,
      minX,
      minY,
      maxX,
      maxY,
      width: bw,
      height: bh,
      area,
      solidity,
      haloContrast,
    });
  }

  return candidates;
}

function dist(a: OmrPoint, b: OmrPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function orderQuadPoints(pts: [SquareCandidate, SquareCandidate, SquareCandidate, SquareCandidate]): {
  tl: SquareCandidate;
  tr: SquareCandidate;
  br: SquareCandidate;
  bl: SquareCandidate;
} | null {
  // Sort by y ascending to split top pair & bottom pair, then x to order left/right
  const byY = [...pts].sort((a, b) => a.cy - b.cy);
  const topPair = byY.slice(0, 2).sort((a, b) => a.cx - b.cx);
  const botPair = byY.slice(2, 4).sort((a, b) => a.cx - b.cx);
  const tl = topPair[0];
  const tr = topPair[1];
  const bl = botPair[0];
  const br = botPair[1];

  // Check convexity / cross product sign around perimeter tl -> tr -> br -> bl
  const cross = (p1: OmrPoint, p2: OmrPoint, p3: OmrPoint) =>
    (p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x);
  if (cross(tl, tr, br) <= 0 || cross(tr, br, bl) <= 0 || cross(br, bl, tl) <= 0) {
    return null;
  }
  return { tl, tr, br, bl };
}

function detectOuterCornerQuad(
  candidates: SquareCandidate[],
  targetAspects: number[],
  w: number,
  h: number,
  headerLimitY: number,
): { corners: OmrMarkerQuad; confident: boolean } {
  const fallback: OmrMarkerQuad = {
    tl: { x: w * 0.1, y: Math.max(h * 0.24, headerLimitY) },
    tr: { x: w * 0.9, y: Math.max(h * 0.24, headerLimitY) },
    br: { x: w * 0.9, y: h * 0.94 },
    bl: { x: w * 0.1, y: h * 0.94 },
  };

  if (candidates.length < 4) {
    return { corners: fallback, confident: false };
  }

  // Only inspect top 12 largest solid square candidates to keep combinatorics <1ms
  const pool = [...candidates]
    .filter((c) => c.cy >= headerLimitY * 0.72)
    .sort((a, b) => b.area - a.area)
    .slice(0, 12);

  if (pool.length < 4) {
    return { corners: fallback, confident: false };
  }

  let bestScore = -1;
  let bestQuad: OmrMarkerQuad | null = null;

  for (let i = 0; i < pool.length - 3; i++) {
    for (let j = i + 1; j < pool.length - 2; j++) {
      for (let k = j + 1; k < pool.length - 1; k++) {
        for (let l = k + 1; l < pool.length; l++) {
          const ordered = orderQuadPoints([pool[i], pool[j], pool[k], pool[l]]);
          if (!ordered) continue;

          const { tl, tr, br, bl } = ordered;
          const areas = [tl.area, tr.area, br.area, bl.area];
          const minA = Math.min(...areas);
          const maxA = Math.max(...areas);
          if (minA / maxA < 0.35) continue;

          const topW = dist(tl, tr);
          const botW = dist(bl, br);
          const leftH = dist(tl, bl);
          const rightH = dist(tr, br);

          if (topW < w * 0.22 || botW < w * 0.22 || leftH < h * 0.16 || rightH < h * 0.16) {
            continue;
          }

          const widthRatio = Math.min(topW, botW) / Math.max(topW, botW);
          const heightRatio = Math.min(leftH, rightH) / Math.max(leftH, rightH);
          if (widthRatio < 0.58 || heightRatio < 0.58) continue;

          const avgW = (topW + botW) / 2;
          const avgH = (leftH + rightH) / 2;
          const quadAspect = avgW / Math.max(1, avgH);
          const aspectMatch = Math.max(
            ...targetAspects.map(
              (ta) => Math.min(quadAspect, ta) / Math.max(quadAspect, ta),
            ),
          );
          if (aspectMatch < 0.52) continue;

          const avgArea = (areas[0] + areas[1] + areas[2] + areas[3]) / 4;
          const avgSolidity =
            (tl.solidity + tr.solidity + br.solidity + bl.solidity) / 4;
          const spanRatio = (avgW * avgH) / (w * h);

          // Score balances marker solidity/uniformity + spanning grid area + expected template aspect
          const score =
            (minA / maxA) * 2.0 +
            aspectMatch * 2.5 +
            widthRatio +
            heightRatio +
            avgSolidity * 1.5 +
            Math.min(1.5, Math.sqrt(avgArea) / 25) +
            Math.min(1.2, spanRatio * 2);

          if (score > bestScore) {
            bestScore = score;
            bestQuad = {
              tl: { x: tl.cx, y: tl.cy },
              tr: { x: tr.cx, y: tr.cy },
              br: { x: br.cx, y: br.cy },
              bl: { x: bl.cx, y: bl.cy },
            };
          }
        }
      }
    }
  }

  if (!bestQuad) {
    return { corners: fallback, confident: false };
  }
  return { corners: bestQuad, confident: true };
}

/**
 * Finds the exact centroid of a small local fiducial square around its globally predicted center.
 */
function refineLocalMarkerPoint(
  gray: Uint8Array,
  w: number,
  h: number,
  predictedCenter: OmrPoint,
  expectedMarkerPx: number,
  searchRadiusPx: number,
): OmrPoint | null {
  const xStart = clamp(Math.floor(predictedCenter.x - searchRadiusPx), 2, w - 3);
  const xEnd = clamp(Math.ceil(predictedCenter.x + searchRadiusPx), 2, w - 3);
  const yStart = clamp(Math.floor(predictedCenter.y - searchRadiusPx), 2, h - 3);
  const yEnd = clamp(Math.ceil(predictedCenter.y + searchRadiusPx), 2, h - 3);

  // Sample outer border of search window to estimate local paper white
  const samples: number[] = [];
  for (let x = xStart; x <= xEnd; x += 2) {
    samples.push(gray[yStart * w + x], gray[yEnd * w + x]);
  }
  for (let y = yStart; y <= yEnd; y += 2) {
    samples.push(gray[y * w + xStart], gray[y * w + xEnd]);
  }
  if (samples.length === 0) return null;
  samples.sort((a, b) => a - b);
  const localWhite = samples[Math.floor(samples.length * 0.78)];
  const threshold = localWhite - Math.max(38, localWhite * 0.34);

  // Keep largest dark connected blob inside search window whose centroid is near center
  const boxW = xEnd - xStart + 1;
  const boxH = yEnd - yStart + 1;
  const visited = new Uint8Array(boxW * boxH);
  const queue = new Int32Array(boxW * boxH);

  const minPixels = Math.max(12, expectedMarkerPx * expectedMarkerPx * 0.25);
  const maxPixels = expectedMarkerPx * expectedMarkerPx * 2.6;

  let bestScore = -1;
  let bestCentroid: OmrPoint | null = null;

  for (let ly = 0; ly < boxH; ly++) {
    for (let lx = 0; lx < boxW; lx++) {
      const idx = ly * boxW + lx;
      if (visited[idx]) continue;
      const gx = xStart + lx;
      const gy = yStart + ly;
      if (gray[gy * w + gx] > threshold) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = idx;
      visited[idx] = 1;

      let area = 0;
      let sumX = 0;
      let sumY = 0;
      let bMinX = gx;
      let bMaxX = gx;
      let bMinY = gy;
      let bMaxY = gy;

      while (head < tail) {
        const cur = queue[head++];
        const clx = cur % boxW;
        const cly = (cur / boxW) | 0;
        const cgx = xStart + clx;
        const cgy = yStart + cly;

        area++;
        sumX += cgx;
        sumY += cgy;
        if (cgx < bMinX) bMinX = cgx;
        if (cgx > bMaxX) bMaxX = cgx;
        if (cgy < bMinY) bMinY = cgy;
        if (cgy > bMaxY) bMaxY = cgy;

        const neighbors = [
          clx > 0 ? cur - 1 : -1,
          clx + 1 < boxW ? cur + 1 : -1,
          cly > 0 ? cur - boxW : -1,
          cly + 1 < boxH ? cur + boxW : -1,
        ];
        for (const n of neighbors) {
          if (n < 0 || visited[n]) continue;
          const nlx = n % boxW;
          const nly = (n / boxW) | 0;
          if (gray[(yStart + nly) * w + (xStart + nlx)] <= threshold) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }

      if (area < minPixels || area > maxPixels) continue;
      const bw = bMaxX - bMinX + 1;
      const bh = bMaxY - bMinY + 1;
      const aspect = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));
      const solidity = area / (bw * bh);
      if (aspect > 1.55 || solidity < 0.6) continue;

      const cx = sumX / area;
      const cy = sumY / area;
      const d = dist({ x: cx, y: cy }, predictedCenter);
      if (d > searchRadiusPx) continue;
      const sizeMatch =
        Math.min(Math.sqrt(area), expectedMarkerPx) / Math.max(Math.sqrt(area), expectedMarkerPx);
      const score = solidity * 2 + sizeMatch * 2 - d / Math.max(8, searchRadiusPx);
      if (score > bestScore) {
        bestScore = score;
        bestCentroid = { x: cx, y: cy };
      }
    }
  }

  return bestCentroid;
}

/**
 * Samples pixel brightness inside the 60% inner core radius of a bubble,
 * returning { meanLuma, darkFraction } using adaptive contrast bounds.
 */
function sampleBubbleCore(
  gray: Uint8Array,
  w: number,
  h: number,
  center: OmrPoint,
  coreRadiusPx: number,
  localPaperWhite: number,
  contrastSpan: number,
): { rawDark: number; darkFraction: number } {
  const r = Math.max(3, coreRadiusPx);
  const rSq = r * r;
  const x0 = clamp(Math.floor(center.x - r), 0, w - 1);
  const x1 = clamp(Math.ceil(center.x + r), 0, w - 1);
  const y0 = clamp(Math.floor(center.y - r), 0, h - 1);
  const y1 = clamp(Math.ceil(center.y + r), 0, h - 1);

  const darkCut = localPaperWhite - 0.27 * contrastSpan;
  let sumLuma = 0;
  let darkPixels = 0;
  let count = 0;

  for (let y = y0; y <= y1; y++) {
    const dy = y - center.y;
    const dySq = dy * dy;
    const rowOff = y * w;
    for (let x = x0; x <= x1; x++) {
      const dx = x - center.x;
      if (dx * dx + dySq <= rSq) {
        const val = gray[rowOff + x];
        sumLuma += val;
        if (val < darkCut) darkPixels++;
        count++;
      }
    }
  }

  if (count === 0) return { rawDark: 0, darkFraction: 0 };
  const meanLuma = sumLuma / count;
  const rawDark = clamp((localPaperWhite - meanLuma) / contrastSpan, 0, 1);
  const darkFraction = darkPixels / count;
  return { rawDark, darkFraction };
}

function classifyQuestionBubbles(
  scores: [number, number, number, number],
): { selectedIndex: number | null; status: OmrBubbleStatus; reason?: string } {
  const ranked = scores
    .map((score, idx) => ({ score, idx }))
    .sort((a, b) => b.score - a.score);

  const top1 = ranked[0];
  const top2 = ranked[1];
  const top3 = ranked[2];
  const top4 = ranked[3];

  const emptyBaseline = (top3.score + top4.score) / 2;
  const delta1 = top1.score - emptyBaseline;
  const delta2 = top2.score - emptyBaseline;
  const gap12 = top1.score - top2.score;

  // Thresholds tuned so light gray #94a3b8 printed letter (~0.05-0.11) never triggers fill,
  // while blue pen / dark pencil (>= 0.30-0.90) fills cleanly and smudge/double-fill flags amber.
  if (delta1 < 0.145 && top1.score < 0.22) {
    if (delta1 >= 0.095 || top1.score >= 0.175) {
      return {
        selectedIndex: top1.idx,
        status: 'ambiguous',
        reason: 'Nét tô rất mờ hoặc có dấu tẩy xóa',
      };
    }
    return {
      selectedIndex: null,
      status: 'blank',
    };
  }

  if (
    delta2 >= 0.125 &&
    (gap12 < 0.095 || delta2 / Math.max(0.01, delta1) >= 0.62)
  ) {
    return {
      selectedIndex: top1.idx,
      status: 'ambiguous',
      reason: 'Nghi ngờ tô nhiều hơn 1 đáp án',
    };
  }

  if (delta1 < 0.205 && top1.score < 0.285) {
    return {
      selectedIndex: top1.idx,
      status: 'ambiguous',
      reason: 'Tô chưa đậm hoặc chưa kín 60% lõi ô',
    };
  }

  return {
    selectedIndex: top1.idx,
    status: 'filled',
  };
}

function classifyTrueFalseRow(
  scores: [number, number],
  clusterEmptyBaseline: number,
): {
  selectedValue: boolean | null;
  status: OmrBubbleStatus;
  reason?: string;
} {
  const [sTrue, sFalse] = scores;
  const emptyBase = clamp(clusterEmptyBaseline, 0.03, 0.16);
  const hi = Math.max(sTrue, sFalse);
  const lo = Math.min(sTrue, sFalse);
  const preferredVal = sTrue >= sFalse;
  const deltaHi = hi - emptyBase;
  const deltaLo = lo - emptyBase;
  const gap = hi - lo;

  if (deltaHi < 0.135 && hi < 0.215) {
    if (deltaHi >= 0.085 || hi >= 0.17) {
      return {
        selectedValue: preferredVal,
        status: 'ambiguous',
        reason: 'Nét tô rất mờ hoặc có dấu tẩy xóa',
      };
    }
    return {
      selectedValue: null,
      status: 'blank',
    };
  }

  if (
    deltaLo >= 0.12 &&
    (gap < 0.085 || deltaLo / Math.max(0.01, deltaHi) >= 0.62)
  ) {
    return {
      selectedValue: preferredVal,
      status: 'ambiguous',
      reason: 'Nghi ngờ tô cả 2 ô Đ/S',
    };
  }

  if (deltaHi < 0.195 && hi < 0.275) {
    return {
      selectedValue: preferredVal,
      status: 'ambiguous',
      reason: 'Tô chưa đậm hoặc chưa kín 60% lõi ô',
    };
  }

  return {
    selectedValue: preferredVal,
    status: 'filled',
  };
}

export function classifyShortAnswerColumn(
  colIndex: number,
  bubbleScores: { rowIndex: number; char: string; score: number }[],
  clusterEmptyBaseline: number,
): {
  selectedChar: string | null;
  selectedRowIndex: number | null;
  status: OmrBubbleStatus;
  reason?: string;
} {
  if (bubbleScores.length === 0) {
    return { selectedChar: null, selectedRowIndex: null, status: 'blank' };
  }
  const emptyBaseline = clamp(clusterEmptyBaseline, 0.03, 0.16);
  const sorted = [...bubbleScores].sort((a, b) => b.score - a.score);
  const top1 = sorted[0];
  const top2 = sorted[1];
  const delta1 = top1.score - emptyBaseline;
  const delta2 = top2 ? top2.score - emptyBaseline : -1;
  const gap12 = top2 ? top1.score - top2.score : 1;

  if (delta1 < 0.135 && top1.score < 0.215) {
    if (delta1 >= 0.085 || top1.score >= 0.17) {
      return {
        selectedChar: top1.char,
        selectedRowIndex: top1.rowIndex,
        status: 'ambiguous',
        reason: `Cột ${colIndex + 1}: nét tô mờ hoặc có dấu tẩy xóa`,
      };
    }
    return {
      selectedChar: null,
      selectedRowIndex: null,
      status: 'blank',
    };
  }

  if (
    top2 &&
    delta2 >= 0.12 &&
    (gap12 < 0.085 || delta2 / Math.max(0.01, delta1) >= 0.62)
  ) {
    return {
      selectedChar: top1.char,
      selectedRowIndex: top1.rowIndex,
      status: 'ambiguous',
      reason: `Cột ${colIndex + 1}: tô 2 ô trở lên trong cùng 1 cột`,
    };
  }

  if (delta1 < 0.195 && top1.score < 0.275) {
    return {
      selectedChar: top1.char,
      selectedRowIndex: top1.rowIndex,
      status: 'ambiguous',
      reason: `Cột ${colIndex + 1}: tô chưa đậm hoặc chưa kín 60% lõi ô`,
    };
  }

  return {
    selectedChar: top1.char,
    selectedRowIndex: top1.rowIndex,
    status: 'filled',
  };
}

export function assembleShortAnswerQuestion(
  questionNumber: number,
  columns: [
    OmrDetectedShortColumn,
    OmrDetectedShortColumn,
    OmrDetectedShortColumn,
    OmrDetectedShortColumn,
  ],
): OmrDetectedShortQuestion {
  const activeIndices = columns
    .map((c, idx) => (c.status !== 'blank' ? idx : -1))
    .filter((idx) => idx >= 0);

  const skippedMiddleCols: number[] = [];
  if (activeIndices.length >= 2) {
    const firstActive = activeIndices[0];
    const lastActive = activeIndices[activeIndices.length - 1];
    for (let k = firstActive + 1; k < lastActive; k++) {
      if (columns[k].status === 'blank') {
        skippedMiddleCols.push(k);
      }
    }
  }

  const columnReasons = columns
    .filter((c) => c.status === 'ambiguous' && c.reason)
    .map((c) => c.reason as string);

  if (skippedMiddleCols.length > 0) {
    columnReasons.push(
      `Bỏ trống cột ${skippedMiddleCols.map((c) => c + 1).join(', ')} ở giữa (tô nhảy cóc)`,
    );
  }

  const hasAmbiguous = columnReasons.length > 0;
  const value = columns.map((c) => c.selectedChar ?? '').join('');
  const status: OmrBubbleStatus = hasAmbiguous
    ? 'ambiguous'
    : activeIndices.length > 0
      ? 'filled'
      : 'blank';

  return {
    questionNumber,
    value,
    status,
    hasAmbiguous,
    reason: columnReasons.length > 0 ? columnReasons.join('; ') : undefined,
    skippedMiddleCols,
    columns,
  };
}

/**
 * Grades an oriented canvas using explicit outer corner coordinates.
 * Defaults to globalHomography across the 4 large corner markers (TL, TR, BR, BL)
 * so bubbles never warp onto question numbers; optional local refinement can be enabled explicitly.
 */
export function gradeOrientedOmrCanvas(params: {
  orientedCanvas: HTMLCanvasElement;
  corners: OmrMarkerQuad;
  totalQuestions: number;
  mcqCount?: number;
  tfCount?: number;
  shortCount?: number;
  tfStatementCounts?: number[];
  qrPayload: OmrQrPayload | null;
  rotationAppliedDeg: 0 | 90 | 180 | 270;
  autoDetectedCorners: boolean;
  enableLocalRefinement?: boolean;
}): OmrScanResult {
  const {
    orientedCanvas,
    corners,
    totalQuestions,
    mcqCount,
    tfCount,
    shortCount,
    tfStatementCounts,
    qrPayload,
    rotationAppliedDeg,
    autoDetectedCorners,
    enableLocalRefinement = false,
  } = params;

  const w = orientedCanvas.width;
  const h = orientedCanvas.height;
  const ctx = orientedCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Không thể khởi tạo ngữ cảnh Canvas 2D');
  }

  const imgData = ctx.getImageData(0, 0, w, h);
  const gray = buildInkLuma(imgData.data, w, h);

  const resolvedTfCounts = tfStatementCounts ?? qrPayload?.tfStatementCounts;
  const hasExplicitParts =
    tfCount !== undefined ||
    shortCount !== undefined ||
    (Array.isArray(resolvedTfCounts) && resolvedTfCounts.length > 0);
  const layoutInput: OmrLayoutInput =
    mcqCount !== undefined || hasExplicitParts
      ? {
          totalQuestions,
          mcqCount,
          tfCount,
          shortCount,
          tfStatementCounts: resolvedTfCounts,
        }
      : qrPayload &&
          (qrPayload.mcqCount !== undefined ||
            qrPayload.tfCount !== undefined ||
            qrPayload.shortCount !== undefined ||
            (qrPayload.tfStatementCounts && qrPayload.tfStatementCounts.length > 0))
        ? {
            totalQuestions,
            mcqCount: qrPayload.mcqCount,
            tfCount: qrPayload.tfCount,
            shortCount: qrPayload.shortCount,
            tfStatementCounts: qrPayload.tfStatementCounts,
          }
        : totalQuestions;
  const layout = computeOmrLayout(layoutInput);

  const templateCorners: [OmrPoint, OmrPoint, OmrPoint, OmrPoint] = [
    layout.outerMarkers.tl,
    layout.outerMarkers.tr,
    layout.outerMarkers.br,
    layout.outerMarkers.bl,
  ];
  const imageCorners: [OmrPoint, OmrPoint, OmrPoint, OmrPoint] = [
    corners.tl,
    corners.tr,
    corners.br,
    corners.bl,
  ];

  const globalHomography = solveHomography(templateCorners, imageCorners);
  if (!globalHomography) {
    throw new Error('4 góc khung phiếu không hợp lệ (không thể nắn phẳng phối cảnh).');
  }

  const pxPerTemplateX = dist(corners.tl, corners.tr) / Math.max(1, layout.outerMarkers.tr.x - layout.outerMarkers.tl.x);
  const pxPerTemplateY = dist(corners.tl, corners.bl) / Math.max(1, layout.outerMarkers.bl.y - layout.outerMarkers.tl.y);
  const avgPxPerUnit = (pxPerTemplateX + pxPerTemplateY) / 2;

  const detectedQuestions: OmrDetectedQuestion[] = [];
  const detectedTfQuestions: OmrDetectedTrueFalseQuestion[] = [];
  const detectedShortQuestions: OmrDetectedShortQuestion[] = [];
  let localRefinedClusters = 0;

  for (const cluster of layout.clusters) {
    // 1. Always anchor to globalHomography; optionally apply validated affine cluster refinement
    const predTL = applyHomography(globalHomography, cluster.markers.tl);
    const predTR = applyHomography(globalHomography, cluster.markers.tr);
    const predBR = applyHomography(globalHomography, cluster.markers.br);
    const predBL = applyHomography(globalHomography, cluster.markers.bl);

    let refTL: OmrPoint | null = null;
    let refTR: OmrPoint | null = null;
    let refBR: OmrPoint | null = null;
    let refBL: OmrPoint | null = null;
    let activeHomography = globalHomography;

    if (enableLocalRefinement) {
      const expectedLocalPx = cluster.markerSize * avgPxPerUnit;
      const searchRadPx = 17 * avgPxPerUnit; // Strict radius prevents snapping onto row numbers or bubbles

      refTL = refineLocalMarkerPoint(gray, w, h, predTL, expectedLocalPx, searchRadPx);
      refTR = refineLocalMarkerPoint(gray, w, h, predTR, expectedLocalPx, searchRadPx);
      refBR = refineLocalMarkerPoint(gray, w, h, predBR, expectedLocalPx, searchRadPx);
      refBL = refineLocalMarkerPoint(gray, w, h, predBL, expectedLocalPx, searchRadPx);

      const extremeBubblePts: OmrPoint[] = [];
      if (cluster.kind === 'mcq') {
        const firstQ = cluster.questions[0];
        const lastQ = cluster.questions[cluster.questions.length - 1];
        if (firstQ) {
          extremeBubblePts.push(
            { x: firstQ.bubbles[0].cx, y: firstQ.bubbles[0].cy },
            { x: firstQ.bubbles[3].cx, y: firstQ.bubbles[3].cy },
          );
        }
        if (lastQ) {
          extremeBubblePts.push(
            { x: lastQ.bubbles[0].cx, y: lastQ.bubbles[0].cy },
            { x: lastQ.bubbles[3].cx, y: lastQ.bubbles[3].cy },
          );
        }
      } else if (cluster.kind === 'true_false') {
        const firstTf = cluster.tfQuestions[0];
        const lastTf = cluster.tfQuestions[cluster.tfQuestions.length - 1];
        if (firstTf && firstTf.subItems.length > 0) {
          extremeBubblePts.push(
            { x: firstTf.subItems[0].bubbles[0].cx, y: firstTf.subItems[0].bubbles[0].cy },
            { x: firstTf.subItems[0].bubbles[1].cx, y: firstTf.subItems[0].bubbles[1].cy },
          );
        }
        if (lastTf && lastTf.subItems.length > 0) {
          const lastSub = lastTf.subItems[lastTf.subItems.length - 1];
          extremeBubblePts.push(
            { x: lastSub.bubbles[0].cx, y: lastSub.bubbles[0].cy },
            { x: lastSub.bubbles[1].cx, y: lastSub.bubbles[1].cy },
          );
        }
      } else {
        const firstShort = cluster.shortQuestions[0];
        const lastShort = cluster.shortQuestions[cluster.shortQuestions.length - 1];
        if (firstShort) {
          const b0 = firstShort.columns[0].bubbles[0];
          const bLast = firstShort.columns[0].bubbles[firstShort.columns[0].bubbles.length - 1];
          if (b0) extremeBubblePts.push({ x: b0.cx, y: b0.cy });
          if (bLast) extremeBubblePts.push({ x: bLast.cx, y: bLast.cy });
        }
        if (lastShort) {
          const c2 = lastShort.columns[2];
          const c3 = lastShort.columns[3];
          const bTopRight = c2.bubbles[0] ?? c3.bubbles[0];
          const bBotRight = c3.bubbles[c3.bubbles.length - 1];
          if (bTopRight) extremeBubblePts.push({ x: bTopRight.cx, y: bTopRight.cy });
          if (bBotRight) extremeBubblePts.push({ x: bBotRight.cx, y: bBotRight.cy });
        }
      }

      const validatedLocal = buildValidatedLocalTransform({
        clusterMarkers: cluster.markers,
        testPoints: extremeBubblePts,
        predQuad: { tl: predTL, tr: predTR, br: predBR, bl: predBL },
        refPoints: { tl: refTL, tr: refTR, br: refBR, bl: refBL },
        globalHomography,
        avgPxPerUnit,
      });

      if (validatedLocal) {
        activeHomography = validatedLocal;
        localRefinedClusters++;
      }
    }

    // 2. Estimate local paper white & ink black anchor specifically around this cluster
    const paperSamples: number[] = [];
    for (let sy = 0.08; sy <= 0.92; sy += 0.14) {
      for (const sx of [0.22, 0.4, 0.58, 0.76, 0.96]) {
        const pt = applyHomography(activeHomography, {
          x: cluster.x + sx * cluster.width,
          y: cluster.markers.tl.y + sy * (cluster.markers.bl.y - cluster.markers.tl.y),
        });
        const px = clamp(Math.round(pt.x), 0, w - 1);
        const py = clamp(Math.round(pt.y), 0, h - 1);
        paperSamples.push(gray[py * w + px]);
      }
    }
    paperSamples.sort((a, b) => a - b);
    const localPaperWhite =
      paperSamples.length > 0 ? paperSamples[Math.floor(paperSamples.length * 0.82)] : 240;

    // Sample dark ink baseline from outer/local marker centers
    const darkSamples: number[] = [];
    for (const mp of [
      refTL || predTL,
      refTR || predTR,
      refBR || predBR,
      refBL || predBL,
      corners.tl,
      corners.tr,
    ]) {
      for (let dy = -2; dy <= 2; dy += 2) {
        for (let dx = -2; dx <= 2; dx += 2) {
          const px = clamp(Math.round(mp.x + dx), 0, w - 1);
          const py = clamp(Math.round(mp.y + dy), 0, h - 1);
          darkSamples.push(gray[py * w + px]);
        }
      }
    }
    darkSamples.sort((a, b) => a - b);
    const localInkBlack =
      darkSamples.length > 0 ? darkSamples[Math.floor(darkSamples.length * 0.3)] : 25;
    const contrastSpan = Math.max(48, localPaperWhite - localInkBlack);

    // 3. Measure 60% inner core darkness of every bubble in the cluster
    const firstMcqRadius = cluster.questions[0]?.bubbles[0]?.r;
    const firstTfRadius = cluster.tfQuestions[0]?.subItems[0]?.bubbles[0]?.r;
    const firstShortRadius = cluster.shortQuestions[0]?.columns[0]?.bubbles[0]?.r;
    const bubbleRadiusPx =
      (firstMcqRadius ?? firstTfRadius ?? firstShortRadius ?? OMR_BUBBLE_RADIUS) * avgPxPerUnit;
    const coreRadiusPx = bubbleRadiusPx * 0.6;

    if (cluster.kind === 'mcq') {
      for (const qSpec of cluster.questions) {
        const bubbleCenters: OmrPoint[] = [];
        const bubbleScores: number[] = [];

        for (const bubble of qSpec.bubbles) {
          const imgCenter = applyHomography(activeHomography, { x: bubble.cx, y: bubble.cy });
          bubbleCenters.push(imgCenter);
          const { rawDark, darkFraction } = sampleBubbleCore(
            gray,
            w,
            h,
            imgCenter,
            coreRadiusPx,
            localPaperWhite,
            contrastSpan,
          );
          const combinedScore = clamp(0.55 * rawDark + 0.45 * darkFraction, 0, 1);
          bubbleScores.push(combinedScore);
        }

        const tupleScores = bubbleScores as [number, number, number, number];
        const classification = classifyQuestionBubbles(tupleScores);

        detectedQuestions.push({
          questionNumber: qSpec.questionNumber,
          selectedIndex: classification.selectedIndex,
          status: classification.status,
          reason: classification.reason,
          scores: tupleScores,
          bubbleCenters: bubbleCenters as [OmrPoint, OmrPoint, OmrPoint, OmrPoint],
          bubblePixelRadius: bubbleRadiusPx,
        });
      }
    } else if (cluster.kind === 'true_false') {
      const sampledTf = cluster.tfQuestions.map((tfSpec) => ({
        tfSpec,
        subs: tfSpec.subItems.map((sub) => {
          const bubbleCenters: OmrPoint[] = [];
          const bubbleScores: number[] = [];
          for (const bubble of sub.bubbles) {
            const imgCenter = applyHomography(activeHomography, { x: bubble.cx, y: bubble.cy });
            bubbleCenters.push(imgCenter);
            const { rawDark, darkFraction } = sampleBubbleCore(
              gray,
              w,
              h,
              imgCenter,
              coreRadiusPx,
              localPaperWhite,
              contrastSpan,
            );
            const combinedScore = clamp(0.55 * rawDark + 0.45 * darkFraction, 0, 1);
            bubbleScores.push(combinedScore);
          }
          return {
            sub,
            bubbleCenters: bubbleCenters as [OmrPoint, OmrPoint],
            scores: bubbleScores as [number, number],
          };
        }),
      }));

      const allClusterBubbleScores = sampledTf
        .flatMap((q) => q.subs.flatMap((s) => s.scores))
        .sort((a, b) => a - b);
      const clusterEmptyBaseline =
        allClusterBubbleScores.length > 0
          ? allClusterBubbleScores[Math.floor(allClusterBubbleScores.length * 0.25)]
          : 0.08;

      for (const entry of sampledTf) {
        const subItems: OmrDetectedTrueFalseSub[] = entry.subs.map(({ sub, bubbleCenters, scores }) => {
          const cls = classifyTrueFalseRow(scores, clusterEmptyBaseline);
          return {
            subIndex: sub.subIndex,
            label: sub.label,
            selectedValue: cls.selectedValue,
            status: cls.status,
            reason: cls.reason,
            scores,
            bubbleCenters,
            bubblePixelRadius: bubbleRadiusPx,
          } satisfies OmrDetectedTrueFalseSub;
        });

        detectedTfQuestions.push({
          questionNumber: entry.tfSpec.questionNumber,
          subItems,
          hasAmbiguous: subItems.some((s) => s.status === 'ambiguous'),
          answeredSubCount: subItems.filter((s) => s.selectedValue !== null).length,
        });
      }
    } else {
      const sampledShorts = cluster.shortQuestions.map((shortSpec) => ({
        shortSpec,
        cols: shortSpec.columns.map((colSpec) => {
          const bubbleCenters: { rowIndex: number; char: string; point: OmrPoint }[] = [];
          const bubbleScores: { rowIndex: number; char: string; score: number }[] = [];
          for (const bubble of colSpec.bubbles) {
            const imgCenter = applyHomography(activeHomography, { x: bubble.cx, y: bubble.cy });
            bubbleCenters.push({
              rowIndex: bubble.rowIndex,
              char: bubble.char,
              point: imgCenter,
            });
            const { rawDark, darkFraction } = sampleBubbleCore(
              gray,
              w,
              h,
              imgCenter,
              coreRadiusPx,
              localPaperWhite,
              contrastSpan,
            );
            const combinedScore = clamp(0.55 * rawDark + 0.45 * darkFraction, 0, 1);
            bubbleScores.push({
              rowIndex: bubble.rowIndex,
              char: bubble.char,
              score: combinedScore,
            });
          }
          return {
            colIndex: colSpec.colIndex,
            bubbleCenters,
            bubbleScores,
          };
        }),
      }));

      const allShortScores = sampledShorts
        .flatMap((q) => q.cols.flatMap((c) => c.bubbleScores.map((s) => s.score)))
        .sort((a, b) => a - b);
      const clusterEmptyBaseline =
        allShortScores.length > 0
          ? allShortScores[Math.floor(allShortScores.length * 0.25)]
          : 0.08;

      for (const entry of sampledShorts) {
        const columns = entry.cols.map((colData) => {
          const cls = classifyShortAnswerColumn(
            colData.colIndex,
            colData.bubbleScores,
            clusterEmptyBaseline,
          );
          return {
            colIndex: colData.colIndex,
            selectedChar: cls.selectedChar,
            selectedRowIndex: cls.selectedRowIndex,
            status: cls.status,
            reason: cls.reason,
            scores: colData.bubbleScores,
            bubbleCenters: colData.bubbleCenters,
            bubblePixelRadius: bubbleRadiusPx,
          } satisfies OmrDetectedShortColumn;
        }) as [
          OmrDetectedShortColumn,
          OmrDetectedShortColumn,
          OmrDetectedShortColumn,
          OmrDetectedShortColumn,
        ];

        detectedShortQuestions.push(
          assembleShortAnswerQuestion(entry.shortSpec.questionNumber, columns),
        );
      }
    }
  }

  detectedQuestions.sort((a, b) => a.questionNumber - b.questionNumber);
  detectedTfQuestions.sort((a, b) => a.questionNumber - b.questionNumber);
  detectedShortQuestions.sort((a, b) => a.questionNumber - b.questionNumber);

  const mcqAmbiguousCount = detectedQuestions.filter((q) => q.status === 'ambiguous').length;
  const tfAmbiguousSubCount = detectedTfQuestions.reduce(
    (sum, q) => sum + q.subItems.filter((s) => s.status === 'ambiguous').length,
    0,
  );
  const shortAmbiguousCount = detectedShortQuestions.filter((q) => q.hasAmbiguous).length;
  const ambiguousCount = mcqAmbiguousCount + tfAmbiguousSubCount + shortAmbiguousCount;
  const answeredCount =
    detectedQuestions.filter((q) => q.selectedIndex !== null).length +
    detectedTfQuestions.filter((q) => q.answeredSubCount > 0).length +
    detectedShortQuestions.filter((q) => q.value.trim().length > 0).length;

  return {
    imageWidth: w,
    imageHeight: h,
    orientedCanvas,
    qrPayload,
    rotationAppliedDeg,
    autoDetectedCorners,
    corners,
    detectedLayoutQuestions: layout.effectiveQuestions,
    detectedMcqCount: layout.mcqCount,
    detectedTfCount: layout.tfCount,
    detectedShortCount: layout.shortCount,
    detectedTfStatementCounts: layout.tfStatementCounts,
    detectedClusterCount: layout.clusters.length,
    localRefinementEnabled: enableLocalRefinement,
    localRefinedClusters,
    totalClusters: layout.clusters.length,
    questions: detectedQuestions,
    tfQuestions: detectedTfQuestions,
    shortQuestions: detectedShortQuestions,
    ambiguousCount,
    answeredCount,
  };
}

interface CandidateLayoutSpec {
  mcqCount: number;
  tfCount: number;
  shortCount?: number;
  tfStatementCounts?: number[];
}

const CANDIDATE_LAYOUT_SPECS: CandidateLayoutSpec[] = [
  { mcqCount: 10, tfCount: 0 },
  { mcqCount: 20, tfCount: 0 },
  { mcqCount: 30, tfCount: 0 },
  { mcqCount: 40, tfCount: 0 },
  { mcqCount: 50, tfCount: 0 },
  { mcqCount: 60, tfCount: 0 },
  { mcqCount: 70, tfCount: 0 },
  { mcqCount: 80, tfCount: 0 },
  { mcqCount: 90, tfCount: 0 },
  { mcqCount: 100, tfCount: 0 },
  { mcqCount: 0, tfCount: 4 },
  { mcqCount: 0, tfCount: 8 },
  { mcqCount: 0, tfCount: 12 },
  { mcqCount: 0, tfCount: 16 },
  { mcqCount: 0, tfCount: 0, shortCount: 6 },
  { mcqCount: 0, tfCount: 0, shortCount: 8 },
  { mcqCount: 0, tfCount: 4, tfStatementCounts: [10, 10, 10, 10] },
  { mcqCount: 12, tfCount: 4 },
  { mcqCount: 12, tfCount: 2, shortCount: 4 },
  { mcqCount: 12, tfCount: 4, shortCount: 6 },
  { mcqCount: 18, tfCount: 4, shortCount: 6 },
  { mcqCount: 18, tfCount: 4, shortCount: 8 },
  { mcqCount: 40, tfCount: 4, shortCount: 6 },
  { mcqCount: 50, tfCount: 4, shortCount: 6 },
  { mcqCount: 12, tfCount: 4, tfStatementCounts: [10, 10, 10, 10] },
  { mcqCount: 16, tfCount: 6 },
  { mcqCount: 18, tfCount: 4 },
  { mcqCount: 20, tfCount: 4, tfStatementCounts: [10, 10, 10, 10] },
  { mcqCount: 24, tfCount: 4 },
  { mcqCount: 30, tfCount: 6 },
];

/**
 * When QR is missing/unreadable, evaluates candidate layouts (MCQ, True/False, Short Answer, and Mixed presets)
 * against the detected 4 outer corners by counting matching small cluster fiducials + bubble evidence
 * and outer aspect ratio consistency.
 */
function inferQuestionCountFromMarkers(
  gray: Uint8Array,
  w: number,
  h: number,
  corners: OmrMarkerQuad,
  fallbackCount: number,
): CandidateLayoutSpec {
  const avgW = (dist(corners.tl, corners.tr) + dist(corners.bl, corners.br)) / 2;
  const avgH = (dist(corners.tl, corners.bl) + dist(corners.tr, corners.br)) / 2;
  const quadAspect = avgW / Math.max(1, avgH);

  let bestSpec: CandidateLayoutSpec = { mcqCount: fallbackCount, tfCount: 0, shortCount: 0 };
  let bestScore = -Infinity;

  for (const spec of CANDIDATE_LAYOUT_SPECS) {
    const layoutN = computeOmrLayout({
      mcqCount: spec.mcqCount,
      tfCount: spec.tfCount,
      shortCount: spec.shortCount ?? 0,
      tfStatementCounts: spec.tfStatementCounts,
    });
    const homography = solveHomography(
      [
        layoutN.outerMarkers.tl,
        layoutN.outerMarkers.tr,
        layoutN.outerMarkers.br,
        layoutN.outerMarkers.bl,
      ],
      [corners.tl, corners.tr, corners.br, corners.bl],
    );
    if (!homography) continue;

    const targetW = layoutN.outerMarkers.tr.x - layoutN.outerMarkers.tl.x;
    const targetH = layoutN.outerMarkers.bl.y - layoutN.outerMarkers.tl.y;
    const targetAsp = targetW / Math.max(1, targetH);
    const aspectMatch = Math.min(quadAspect, targetAsp) / Math.max(quadAspect, targetAsp);

    const pxX = dist(corners.tl, corners.tr) / Math.max(1, targetW);
    const pxY = dist(corners.tl, corners.bl) / Math.max(1, targetH);
    const avgPx = (pxX + pxY) / 2;

    const searchRadPx = 17 * avgPx;
    const maxAcceptDistPx = 16 * avgPx;

    let markerHits = 0;
    let totalMarkers = 0;
    let completeClusters = 0;
    let activeBubbleClusters = 0;

    for (const cluster of layoutN.clusters) {
      const expectedLocalPx = cluster.markerSize * avgPx;
      const mPts = [
        cluster.markers.tl,
        cluster.markers.tr,
        cluster.markers.br,
        cluster.markers.bl,
      ];
      let clusterHits = 0;
      for (const mp of mPts) {
        totalMarkers++;
        const pred = applyHomography(homography, mp);
        const ref = refineLocalMarkerPoint(gray, w, h, pred, expectedLocalPx, searchRadPx);
        if (ref && dist(ref, pred) <= maxAcceptDistPx) {
          markerHits++;
          clusterHits++;
        }
      }
      if (clusterHits >= 3) completeClusters++;

      // Check subtle printed bubble / ink contrast presence in sample rows of this cluster
      if (cluster.kind === 'mcq') {
        const q0 = cluster.questions[0];
        const q5 = cluster.questions[Math.min(4, cluster.questions.length - 1)];
        if (q0 && q5) {
          let clusterDarkSum = 0;
          const rPx = q0.bubbles[0].r * avgPx;
          for (const qSample of [q0, q5]) {
            for (const b of qSample.bubbles) {
              const p = applyHomography(homography, { x: b.cx, y: b.cy });
              const core = sampleBubbleCore(gray, w, h, p, rPx * 0.6, 235, 160);
              clusterDarkSum += core.rawDark;
            }
          }
          if (clusterDarkSum > 0.16) activeBubbleClusters++;
        }
      } else if (cluster.kind === 'true_false') {
        const tf0 = cluster.tfQuestions[0];
        const subA = tf0?.subItems[0];
        const subLast = tf0?.subItems[tf0.subItems.length - 1];
        if (subA && subLast) {
          let clusterDarkSum = 0;
          const rPx = subA.bubbles[0].r * avgPx;
          for (const subSample of [subA, subLast]) {
            for (const b of subSample.bubbles) {
              const p = applyHomography(homography, { x: b.cx, y: b.cy });
              const core = sampleBubbleCore(gray, w, h, p, rPx * 0.6, 235, 160);
              clusterDarkSum += core.rawDark;
            }
          }
          if (clusterDarkSum > 0.08) activeBubbleClusters++;
        }
      } else {
        const sa0 = cluster.shortQuestions[0];
        const col0 = sa0?.columns[0];
        const col3 = sa0?.columns[3];
        if (col0 && col3) {
          let clusterDarkSum = 0;
          const rPx = col0.bubbles[0].r * avgPx;
          for (const sampleBubble of [
            col0.bubbles[0],
            col0.bubbles[col0.bubbles.length - 1],
            col3.bubbles[0],
            col3.bubbles[col3.bubbles.length - 1],
          ].filter(Boolean)) {
            const p = applyHomography(homography, { x: sampleBubble.cx, y: sampleBubble.cy });
            const core = sampleBubbleCore(gray, w, h, p, rPx * 0.6, 235, 160);
            clusterDarkSum += core.rawDark;
          }
          if (clusterDarkSum > 0.08) activeBubbleClusters++;
        }
      }
    }

    const misses = totalMarkers - markerHits;
    const hitRate = totalMarkers > 0 ? markerHits / totalMarkers : 0;
    const score =
      markerHits * (0.5 + 0.5 * hitRate) -
      misses * 0.75 +
      aspectMatch * 8 +
      completeClusters * 1.2 +
      activeBubbleClusters * 0.8;

    if (score > bestScore) {
      bestScore = score;
      bestSpec = spec;
    }
  }

  return bestSpec;
}

/**
 * Full client-side OMR scan pipeline from an image file, Image element, or live Video frame:
 * 1. Read QR code (up to 2400px with adaptive binarization) & auto-orient sheet upright.
 * 2. Detect the 4 large corner fiducial squares on the working canvas.
 * 3. If QR is missing/has no question counts, auto-detect the layout from the small cluster corner markers.
 * 4. Apply globalHomography across the 4 outer corners + adaptive 60% core bubble grading (MCQ & True/False).
 */
export function runFullOmrScan(params: {
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement;
  fallbackTotalQuestions?: number;
  knownTotalQuestions?: number;
  knownMcqCount?: number;
  knownTfCount?: number;
  knownShortCount?: number;
  knownTfStatementCounts?: number[];
  enableLocalRefinement?: boolean;
}): OmrScanResult {
  const {
    source,
    fallbackTotalQuestions = 40,
    knownTotalQuestions,
    knownMcqCount,
    knownTfCount,
    knownShortCount,
    knownTfStatementCounts,
    enableLocalRefinement = false,
  } = params;

  const qrInfo = scanQrFromSource(source);
  const rawWorkCanvas = drawSourceToCanvas(source, 1600);
  const rotationDeg = qrInfo?.rotationDeg ?? 0;
  const orientedCanvas = rotateCanvas(rawWorkCanvas, rotationDeg);

  const w = orientedCanvas.width;
  const h = orientedCanvas.height;
  const ctx = orientedCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ Canvas 2D để phân tích ảnh.');
  }

  // Map QR bounding box into oriented working canvas coordinates to exclude from corner search
  let excludeBox: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
  let headerLimitY = 0;

  if (qrInfo) {
    const qrSourceCanvasW =
      source instanceof HTMLVideoElement
        ? source.videoWidth
        : source instanceof HTMLImageElement
          ? source.naturalWidth || source.width
          : source.width;
    const qrScaleBase = qrSourceCanvasW > 2400 ? 2400 / qrSourceCanvasW : 1;
    const rawW = rawWorkCanvas.width;
    const rawH = rawWorkCanvas.height;
    const qrToWorkScale = rawW / Math.max(1, qrSourceCanvasW * qrScaleBase);

    const qrPts = [
      qrInfo.location.tl,
      qrInfo.location.tr,
      qrInfo.location.br,
      qrInfo.location.bl,
    ].map((pt) =>
      mapPointAfterRotation(
        { x: pt.x * qrToWorkScale, y: pt.y * qrToWorkScale },
        rawW,
        rawH,
        rotationDeg,
      ),
    );
    const minX = Math.min(...qrPts.map((p) => p.x)) - 20;
    const maxX = Math.max(...qrPts.map((p) => p.x)) + 20;
    const minY = Math.min(...qrPts.map((p) => p.y)) - 20;
    const maxY = Math.max(...qrPts.map((p) => p.y)) + 20;
    excludeBox = { minX, minY, maxX, maxY };
    headerLimitY = maxY;
  }

  const hasQrSpec =
    qrInfo?.payload !== undefined &&
    (qrInfo.payload.mcqCount !== undefined ||
      qrInfo.payload.tfCount !== undefined ||
      qrInfo.payload.shortCount !== undefined ||
      (qrInfo.payload.tfStatementCounts && qrInfo.payload.tfStatementCounts.length > 0));
  const hasKnownSplit =
    knownMcqCount !== undefined ||
    knownTfCount !== undefined ||
    knownShortCount !== undefined ||
    (knownTfStatementCounts !== undefined && knownTfStatementCounts.length > 0);
  const explicitCount = qrInfo?.payload.totalQuestions || knownTotalQuestions;

  const getLayoutAspect = (l: OmrLayout) =>
    (l.outerMarkers.tr.x - l.outerMarkers.tl.x) /
    Math.max(1, l.outerMarkers.bl.y - l.outerMarkers.tl.y);

  const explicitLayout = hasQrSpec
    ? computeOmrLayout({
        totalQuestions: qrInfo?.payload.totalQuestions,
        mcqCount: qrInfo?.payload.mcqCount,
        tfCount: qrInfo?.payload.tfCount,
        shortCount: qrInfo?.payload.shortCount,
        tfStatementCounts: qrInfo?.payload.tfStatementCounts ?? knownTfStatementCounts,
      })
    : hasKnownSplit
      ? computeOmrLayout({
          totalQuestions:
            knownTotalQuestions ??
            (knownMcqCount ?? 0) +
              (knownTfCount ?? knownTfStatementCounts?.length ?? 0) +
              (knownShortCount ?? 0),
          mcqCount: knownMcqCount,
          tfCount: knownTfCount,
          shortCount: knownShortCount,
          tfStatementCounts: knownTfStatementCounts,
        })
      : explicitCount
        ? computeOmrLayout(explicitCount)
        : null;

  const tier1Layout = computeOmrLayout(50);
  const tier2Layout = computeOmrLayout(80);
  const mixedLayout = computeOmrLayout({ mcqCount: 18, tfCount: 4, shortCount: 6 });
  const mixed3TierLayout = computeOmrLayout({ mcqCount: 50, tfCount: 4, shortCount: 8 });

  const targetAspects = explicitLayout
    ? [getLayoutAspect(explicitLayout)]
    : [
        getLayoutAspect(tier1Layout),
        getLayoutAspect(tier2Layout),
        getLayoutAspect(mixedLayout),
        getLayoutAspect(mixed3TierLayout),
      ];

  const imgData = ctx.getImageData(0, 0, w, h);
  const gray = buildInkLuma(imgData.data, w, h);
  const integral = buildIntegralImage(gray, w, h);
  const candidates = findSquareCandidates(gray, integral, w, h, excludeBox);
  const { corners, confident } = detectOuterCornerQuad(
    candidates,
    targetAspects,
    w,
    h,
    headerLimitY,
  );

  const resolvedSpec: CandidateLayoutSpec = explicitLayout
    ? {
        mcqCount: explicitLayout.mcqCount,
        tfCount: explicitLayout.tfCount,
        shortCount: explicitLayout.shortCount,
        tfStatementCounts: explicitLayout.tfStatementCounts,
      }
    : inferQuestionCountFromMarkers(gray, w, h, corners, fallbackTotalQuestions);

  return gradeOrientedOmrCanvas({
    orientedCanvas,
    corners,
    totalQuestions: resolvedSpec.mcqCount + resolvedSpec.tfCount + (resolvedSpec.shortCount ?? 0),
    mcqCount: resolvedSpec.mcqCount,
    tfCount: resolvedSpec.tfCount,
    shortCount: resolvedSpec.shortCount ?? 0,
    tfStatementCounts: resolvedSpec.tfStatementCounts,
    qrPayload: qrInfo?.payload ?? null,
    rotationAppliedDeg: rotationDeg,
    autoDetectedCorners: confident,
    enableLocalRefinement,
  });
}

export function loadImageFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Không thể đọc tệp ảnh này.'));
    };
    img.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

function renderGrayscaleResizedCanvas(
  sourceCanvas: HTMLCanvasElement,
  maxWidth = 1100,
): HTMLCanvasElement {
  const scale = sourceCanvas.width > maxWidth ? maxWidth / sourceCanvas.width : 1;
  const targetW = Math.max(1, Math.round(sourceCanvas.width * scale));
  const targetH = Math.max(1, Math.round(sourceCanvas.height * scale));

  const out = document.createElement('canvas');
  out.width = targetW;
  out.height = targetH;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ Canvas 2D để nén ảnh.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, 0, 0, targetW, targetH);

  const imgData = ctx.getImageData(0, 0, targetW, targetH);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const gray = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = gray;
    d[i + 1] = gray;
    d[i + 2] = gray;
  }
  ctx.putImageData(imgData, 0, 0);
  return out;
}

/**
 * Compresses an oriented OMR sheet canvas to a lightweight grayscale WebP (JPEG fallback)
 * suitable for private archive storage (~80-150 KB).
 */
export async function compressOmrScanForUpload(
  orientedCanvas: HTMLCanvasElement,
  options?: { maxWidth?: number; quality?: number },
): Promise<{ blob: Blob; ext: 'webp' | 'jpg'; mimeType: string }> {
  const maxWidth = options?.maxWidth ?? 1100;
  const quality = options?.quality ?? 0.65;
  const workCanvas = renderGrayscaleResizedCanvas(orientedCanvas, maxWidth);

  const webpBlob = await canvasToBlob(workCanvas, 'image/webp', quality);
  if (webpBlob && webpBlob.type === 'image/webp') {
    return { blob: webpBlob, ext: 'webp', mimeType: 'image/webp' };
  }

  const jpegBlob = await canvasToBlob(workCanvas, 'image/jpeg', quality);
  if (!jpegBlob) {
    throw new Error('Không thể nén ảnh phiếu OMR để tải lên.');
  }
  return { blob: jpegBlob, ext: 'jpg', mimeType: 'image/jpeg' };
}

/**
 * Exports an oriented OMR sheet canvas as a clean downloadable JPEG file.
 */
export async function exportOmrScanAsJpgBlob(
  orientedCanvas: HTMLCanvasElement,
  quality = 0.88,
): Promise<Blob> {
  const jpegBlob = await canvasToBlob(orientedCanvas, 'image/jpeg', quality);
  if (!jpegBlob) {
    throw new Error('Không thể xuất ảnh phiếu OMR dạng JPG.');
  }
  return jpegBlob;
}
