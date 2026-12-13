import type { OmrMarkerQuad, OmrPoint } from '../omrSpec';
import type { HomographyMatrix, SquareCandidate } from './types';

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function dist(a: OmrPoint, b: OmrPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Solves projective homography H mapping src[0..3] -> dst[0..3].
 */
export function solveHomography(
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

export function applyHomography(h: HomographyMatrix, p: OmrPoint): OmrPoint {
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
 */
export function fitClusterAffineMatrix(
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
export function buildValidatedLocalTransform(params: {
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

  if (
    dist(tl, predQuad.tl) > maxShiftPx ||
    dist(tr, predQuad.tr) > maxShiftPx ||
    dist(br, predQuad.br) > maxShiftPx ||
    dist(bl, predQuad.bl) > maxShiftPx
  ) {
    return null;
  }

  if (!isConvexCanvasQuad(tl, tr, br, bl)) {
    return null;
  }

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

  const localAffine = fitClusterAffineMatrix(clusterMarkers, { tl, tr, br, bl });
  if (!localAffine) return null;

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
export function buildInkLuma(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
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
export function rotateCanvas(source: HTMLCanvasElement, deg: 0 | 90 | 180 | 270): HTMLCanvasElement {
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

export function snapAngleToRightAngle(dx: number, dy: number): 0 | 90 | 180 | 270 {
  const rad = Math.atan2(dy, dx);
  const deg = (rad * 180) / Math.PI;
  if (deg >= -45 && deg < 45) return 0;
  if (deg >= 45 && deg < 135) return 270;
  if (deg >= -135 && deg < -45) return 90;
  return 180;
}

export function mapPointAfterRotation(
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

/**
 * Builds a 2D prefix-sum integral image over inkLuma for fast O(1) box mean queries.
 */
export function buildIntegralImage(gray: Uint8Array, w: number, h: number): Int32Array {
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

export function queryBoxMean(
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
export function findSquareCandidates(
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

    if (
      excludeBox &&
      cx >= excludeBox.minX &&
      cx <= excludeBox.maxX &&
      cy >= excludeBox.minY &&
      cy <= excludeBox.maxY
    ) {
      continue;
    }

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

function orderQuadPoints(pts: [SquareCandidate, SquareCandidate, SquareCandidate, SquareCandidate]): {
  tl: SquareCandidate;
  tr: SquareCandidate;
  br: SquareCandidate;
  bl: SquareCandidate;
} | null {
  const byY = [...pts].sort((a, b) => a.cy - b.cy);
  const topPair = byY.slice(0, 2).sort((a, b) => a.cx - b.cx);
  const botPair = byY.slice(2, 4).sort((a, b) => a.cx - b.cx);
  const tl = topPair[0];
  const tr = topPair[1];
  const bl = botPair[0];
  const br = botPair[1];

  const cross = (p1: OmrPoint, p2: OmrPoint, p3: OmrPoint) =>
    (p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x);
  if (cross(tl, tr, br) <= 0 || cross(tr, br, bl) <= 0 || cross(br, bl, tl) <= 0) {
    return null;
  }
  return { tl, tr, br, bl };
}

export function detectOuterCornerQuad(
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
export function refineLocalMarkerPoint(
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
