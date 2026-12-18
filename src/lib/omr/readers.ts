import {
  computeOmrLayout,
  OMR_BUBBLE_RADIUS,
  type OmrDropdownShapeSpec,
  type OmrLayout,
  type OmrLayoutInput,
  type OmrMarkerQuad,
  type OmrPoint,
  type OmrQrPayload,
} from '../omrSpec';
import {
  applyHomography,
  buildInkLuma,
  buildIntegralImage,
  buildValidatedLocalTransform,
  clamp,
  detectOuterCornerQuad,
  dist,
  findSquareCandidates,
  mapPointAfterRotation,
  refineLocalMarkerPoint,
  rotateCanvas,
  solveHomography,
} from './geometry';
import { drawSourceToCanvas, scanQrFromSource } from './qr';
import type {
  CandidateLayoutSpec,
  OmrBubbleStatus,
  OmrDetectedDropdownQuestion,
  OmrDetectedDropdownSub,
  OmrDetectedMultiQuestion,
  OmrDetectedQuestion,
  OmrDetectedShortColumn,
  OmrDetectedShortQuestion,
  OmrDetectedTrueFalseQuestion,
  OmrDetectedTrueFalseSub,
  OmrScanResult,
} from './types';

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

function classifyMultiSelectBubbles(
  scores: number[],
): {
  selectedIndices: number[];
  selectedIndex: number | null;
  status: OmrBubbleStatus;
  reason?: string;
} {
  const minScore = Math.min(...scores);
  const emptyBase = clamp(minScore, 0.03, 0.16);
  const filledThreshold = Math.max(0.24, emptyBase + 0.165);
  const borderlineThreshold = Math.max(0.175, emptyBase + 0.095);

  const selectedIndices: number[] = [];
  let hasBorderline = false;

  scores.forEach((score, idx) => {
    if (score >= filledThreshold) {
      selectedIndices.push(idx);
    } else if (score >= borderlineThreshold) {
      hasBorderline = true;
    }
  });

  if (selectedIndices.length === 0) {
    if (hasBorderline) {
      const bestIdx = scores.indexOf(Math.max(...scores));
      return {
        selectedIndices: [bestIdx],
        selectedIndex: bestIdx,
        status: 'ambiguous',
        reason: 'Nét tô mờ hoặc chưa kín lõi ô',
      };
    }
    return {
      selectedIndices: [],
      selectedIndex: null,
      status: 'blank',
    };
  }

  if (hasBorderline) {
    return {
      selectedIndices,
      selectedIndex: selectedIndices[0] ?? null,
      status: 'ambiguous',
      reason: 'Có ô tô mờ chưa rõ có chọn hay không',
    };
  }

  return {
    selectedIndices,
    selectedIndex: selectedIndices[0] ?? null,
    status: 'filled',
  };
}

function classifyDropdownMatchRow(
  scores: number[],
  clusterEmptyBaseline: number,
): {
  selectedChoiceIndex: number | null;
  status: OmrBubbleStatus;
  reason?: string;
} {
  if (scores.length === 0) {
    return { selectedChoiceIndex: null, status: 'blank' };
  }
  const ranked = scores
    .map((score, idx) => ({ score, idx }))
    .sort((a, b) => b.score - a.score);
  const top1 = ranked[0];
  const top2 = ranked[1] ?? { score: 0, idx: -1 };
  const tailScores = ranked.slice(1).map((r) => r.score);
  const rowEmpty =
    tailScores.length > 0
      ? tailScores.reduce((s, v) => s + v, 0) / tailScores.length
      : clusterEmptyBaseline;
  const emptyBase = clamp(Math.min(rowEmpty, clusterEmptyBaseline + 0.04), 0.03, 0.16);
  const delta1 = top1.score - emptyBase;
  const delta2 = top2.score - emptyBase;
  const gap12 = top1.score - top2.score;

  if (delta1 < 0.135 && top1.score < 0.215) {
    if (delta1 >= 0.085 || top1.score >= 0.17) {
      return {
        selectedChoiceIndex: top1.idx,
        status: 'ambiguous',
        reason: 'Nét tô rất mờ hoặc có dấu tẩy xóa',
      };
    }
    return { selectedChoiceIndex: null, status: 'blank' };
  }

  if (
    ranked.length >= 2 &&
    delta2 >= 0.12 &&
    (gap12 < 0.09 || delta2 / Math.max(0.01, delta1) >= 0.62)
  ) {
    return {
      selectedChoiceIndex: top1.idx,
      status: 'ambiguous',
      reason: 'Nghi ngờ tô nhiều hơn 1 số trong cùng dòng',
    };
  }

  if (delta1 < 0.19 && top1.score < 0.265) {
    return {
      selectedChoiceIndex: top1.idx,
      status: 'ambiguous',
      reason: 'Tô chưa đậm hoặc chưa kín 60% lõi ô',
    };
  }

  return {
    selectedChoiceIndex: top1.idx,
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
 */
export function gradeOrientedOmrCanvas(params: {
  orientedCanvas: HTMLCanvasElement;
  corners: OmrMarkerQuad;
  totalQuestions: number;
  mcqCount?: number;
  multiCount?: number;
  tfCount?: number;
  shortCount?: number;
  dropdownCount?: number;
  multiOptionCounts?: number[];
  tfStatementCounts?: number[];
  multiSelectQuestionNumbers?: number[];
  dropdownSpecs?: OmrDropdownShapeSpec[];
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
    multiCount,
    tfCount,
    shortCount,
    dropdownCount,
    multiOptionCounts,
    tfStatementCounts,
    multiSelectQuestionNumbers,
    dropdownSpecs,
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

  const resolvedMultiCounts = multiOptionCounts ?? qrPayload?.multiOptionCounts;
  const resolvedMultiCount = multiCount ?? qrPayload?.multiCount ?? resolvedMultiCounts?.length;
  const resolvedTfCounts = tfStatementCounts ?? qrPayload?.tfStatementCounts;
  const resolvedMsNums = multiSelectQuestionNumbers ?? qrPayload?.multiSelectQuestionNumbers;
  const resolvedDdSpecs = dropdownSpecs ?? qrPayload?.dropdownSpecs;
  const resolvedDdCount = dropdownCount ?? qrPayload?.dropdownCount ?? resolvedDdSpecs?.length;
  const hasExplicitParts =
    resolvedMultiCount !== undefined ||
    tfCount !== undefined ||
    shortCount !== undefined ||
    resolvedDdCount !== undefined ||
    (Array.isArray(resolvedMultiCounts) && resolvedMultiCounts.length > 0) ||
    (Array.isArray(resolvedTfCounts) && resolvedTfCounts.length > 0) ||
    (Array.isArray(resolvedMsNums) && resolvedMsNums.length > 0) ||
    (Array.isArray(resolvedDdSpecs) && resolvedDdSpecs.length > 0);
  const layoutInput: OmrLayoutInput =
    mcqCount !== undefined || hasExplicitParts
      ? {
          totalQuestions,
          mcqCount,
          multiCount: resolvedMultiCount,
          tfCount,
          shortCount,
          dropdownCount: resolvedDdCount,
          multiOptionCounts: resolvedMultiCounts,
          tfStatementCounts: resolvedTfCounts,
          multiSelectQuestionNumbers: resolvedMsNums,
          dropdownSpecs: resolvedDdSpecs,
        }
      : qrPayload &&
          (qrPayload.mcqCount !== undefined ||
            qrPayload.multiCount !== undefined ||
            qrPayload.tfCount !== undefined ||
            qrPayload.shortCount !== undefined ||
            qrPayload.dropdownCount !== undefined ||
            (qrPayload.multiOptionCounts && qrPayload.multiOptionCounts.length > 0) ||
            (qrPayload.tfStatementCounts && qrPayload.tfStatementCounts.length > 0) ||
            (qrPayload.multiSelectQuestionNumbers &&
              qrPayload.multiSelectQuestionNumbers.length > 0) ||
            (qrPayload.dropdownSpecs && qrPayload.dropdownSpecs.length > 0))
        ? {
            totalQuestions,
            mcqCount: qrPayload.mcqCount,
            multiCount: qrPayload.multiCount,
            tfCount: qrPayload.tfCount,
            shortCount: qrPayload.shortCount,
            dropdownCount: qrPayload.dropdownCount,
            multiOptionCounts: qrPayload.multiOptionCounts,
            tfStatementCounts: qrPayload.tfStatementCounts,
            multiSelectQuestionNumbers: qrPayload.multiSelectQuestionNumbers,
            dropdownSpecs: qrPayload.dropdownSpecs,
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

  const pxPerTemplateX =
    dist(corners.tl, corners.tr) / Math.max(1, layout.outerMarkers.tr.x - layout.outerMarkers.tl.x);
  const pxPerTemplateY =
    dist(corners.tl, corners.bl) / Math.max(1, layout.outerMarkers.bl.y - layout.outerMarkers.tl.y);
  const avgPxPerUnit = (pxPerTemplateX + pxPerTemplateY) / 2;

  const detectedQuestions: OmrDetectedQuestion[] = [];
  const detectedMultiQuestions: OmrDetectedMultiQuestion[] = [];
  const detectedTfQuestions: OmrDetectedTrueFalseQuestion[] = [];
  const detectedShortQuestions: OmrDetectedShortQuestion[] = [];
  const detectedDropdownQuestions: OmrDetectedDropdownQuestion[] = [];
  let localRefinedClusters = 0;

  for (const cluster of layout.clusters) {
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
      const searchRadPx = 17 * avgPxPerUnit;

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
      } else if (cluster.kind === 'multi_select') {
        const firstM = cluster.multiQuestions[0];
        const lastM = cluster.multiQuestions[cluster.multiQuestions.length - 1];
        if (firstM && firstM.bubbles.length > 0) {
          extremeBubblePts.push(
            { x: firstM.bubbles[0].cx, y: firstM.bubbles[0].cy },
            {
              x: firstM.bubbles[firstM.bubbles.length - 1].cx,
              y: firstM.bubbles[firstM.bubbles.length - 1].cy,
            },
          );
        }
        if (lastM && lastM.bubbles.length > 0) {
          extremeBubblePts.push(
            { x: lastM.bubbles[0].cx, y: lastM.bubbles[0].cy },
            {
              x: lastM.bubbles[lastM.bubbles.length - 1].cx,
              y: lastM.bubbles[lastM.bubbles.length - 1].cy,
            },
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
      } else if (cluster.kind === 'dropdown_match') {
        const dd0 = cluster.dropdownQuestions[0];
        if (dd0 && dd0.subItems.length > 0) {
          const firstSub = dd0.subItems[0];
          const lastSub = dd0.subItems[dd0.subItems.length - 1];
          if (firstSub.bubbles.length > 0) {
            extremeBubblePts.push(
              { x: firstSub.bubbles[0].cx, y: firstSub.bubbles[0].cy },
              {
                x: firstSub.bubbles[firstSub.bubbles.length - 1].cx,
                y: firstSub.bubbles[firstSub.bubbles.length - 1].cy,
              },
            );
          }
          if (lastSub.bubbles.length > 0) {
            extremeBubblePts.push(
              { x: lastSub.bubbles[0].cx, y: lastSub.bubbles[0].cy },
              {
                x: lastSub.bubbles[lastSub.bubbles.length - 1].cx,
                y: lastSub.bubbles[lastSub.bubbles.length - 1].cy,
              },
            );
          }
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

    const firstMcqRadius = cluster.questions[0]?.bubbles[0]?.r;
    const firstMultiRadius = cluster.multiQuestions[0]?.bubbles[0]?.r;
    const firstTfRadius = cluster.tfQuestions[0]?.subItems[0]?.bubbles[0]?.r;
    const firstShortRadius = cluster.shortQuestions[0]?.columns[0]?.bubbles[0]?.r;
    const firstDdRadius = cluster.dropdownQuestions[0]?.subItems[0]?.bubbles[0]?.r;
    const bubbleRadiusPx =
      (firstMcqRadius ??
        firstMultiRadius ??
        firstTfRadius ??
        firstShortRadius ??
        firstDdRadius ??
        OMR_BUBBLE_RADIUS) * avgPxPerUnit;
    const coreRadiusPx = bubbleRadiusPx * 0.6;

    if (cluster.kind === 'multi_select') {
      for (const mSpec of cluster.multiQuestions) {
        const bubbleCenters: OmrPoint[] = [];
        const bubbleScores: number[] = [];

        for (const bubble of mSpec.bubbles) {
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
          bubbleScores.push(clamp(0.55 * rawDark + 0.45 * darkFraction, 0, 1));
        }

        const multiClass = classifyMultiSelectBubbles(bubbleScores);
        detectedMultiQuestions.push({
          questionNumber: mSpec.questionNumber,
          optionCount: mSpec.optionCount,
          selectedIndices: multiClass.selectedIndices,
          status: multiClass.status,
          reason: multiClass.reason,
          scores: bubbleScores,
          bubbleCenters,
          bubblePixelRadius: bubbleRadiusPx,
        });
      }
    } else if (cluster.kind === 'mcq') {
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
        if (qSpec.isMultiSelect) {
          const multiClass = classifyMultiSelectBubbles(tupleScores);
          detectedQuestions.push({
            questionNumber: qSpec.questionNumber,
            selectedIndex: multiClass.selectedIndex,
            selectedIndices: multiClass.selectedIndices,
            isMultiSelect: true,
            status: multiClass.status,
            reason: multiClass.reason,
            scores: tupleScores,
            bubbleCenters: bubbleCenters as [OmrPoint, OmrPoint, OmrPoint, OmrPoint],
            bubblePixelRadius: bubbleRadiusPx,
          });
        } else {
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
        const subItems: OmrDetectedTrueFalseSub[] = entry.subs.map(
          ({ sub, bubbleCenters, scores }) => {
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
          },
        );

        detectedTfQuestions.push({
          questionNumber: entry.tfSpec.questionNumber,
          subItems,
          hasAmbiguous: subItems.some((s) => s.status === 'ambiguous'),
          answeredSubCount: subItems.filter((s) => s.selectedValue !== null).length,
        });
      }
    } else if (cluster.kind === 'short_answer') {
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
    } else if (cluster.kind === 'dropdown_match') {
      const sampledDd = cluster.dropdownQuestions.map((ddSpec) => ({
        ddSpec,
        subs: ddSpec.subItems.map((sub) => {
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
            bubbleScores.push(clamp(0.55 * rawDark + 0.45 * darkFraction, 0, 1));
          }
          return { sub, bubbleCenters, bubbleScores };
        }),
      }));

      const minScores: number[] = [];
      for (const entry of sampledDd) {
        for (const s of entry.subs) {
          if (s.bubbleScores.length > 0) {
            minScores.push(Math.min(...s.bubbleScores));
          }
        }
      }
      minScores.sort((a, b) => a - b);
      const clusterEmptyBaseline =
        minScores.length > 0 ? minScores[Math.floor(minScores.length * 0.5)] : 0.06;

      for (const entry of sampledDd) {
        const subItems: OmrDetectedDropdownSub[] = entry.subs.map((s) => {
          const cls = classifyDropdownMatchRow(s.bubbleScores, clusterEmptyBaseline);
          return {
            subIndex: s.sub.subIndex,
            label: s.sub.label,
            selectedChoiceIndex: cls.selectedChoiceIndex,
            status: cls.status,
            reason: cls.reason,
            scores: s.bubbleScores,
            bubbleCenters: s.bubbleCenters,
            bubblePixelRadius: bubbleRadiusPx,
          };
        });
        detectedDropdownQuestions.push({
          questionNumber: entry.ddSpec.questionNumber,
          subItems,
          hasAmbiguous: subItems.some((s) => s.status === 'ambiguous'),
          answeredSubCount: subItems.filter((s) => s.selectedChoiceIndex !== null).length,
        });
      }
    }
  }

  detectedQuestions.sort((a, b) => a.questionNumber - b.questionNumber);
  detectedMultiQuestions.sort((a, b) => a.questionNumber - b.questionNumber);
  detectedTfQuestions.sort((a, b) => a.questionNumber - b.questionNumber);
  detectedShortQuestions.sort((a, b) => a.questionNumber - b.questionNumber);
  detectedDropdownQuestions.sort((a, b) => a.questionNumber - b.questionNumber);

  const mcqAmbiguousCount = detectedQuestions.filter((q) => q.status === 'ambiguous').length;
  const multiAmbiguousCount = detectedMultiQuestions.filter((q) => q.status === 'ambiguous').length;
  const tfAmbiguousSubCount = detectedTfQuestions.reduce(
    (sum, q) => sum + q.subItems.filter((s) => s.status === 'ambiguous').length,
    0,
  );
  const shortAmbiguousCount = detectedShortQuestions.filter((q) => q.hasAmbiguous).length;
  const ddAmbiguousSubCount = detectedDropdownQuestions.reduce(
    (sum, q) => sum + q.subItems.filter((s) => s.status === 'ambiguous').length,
    0,
  );
  const ambiguousCount =
    mcqAmbiguousCount +
    multiAmbiguousCount +
    tfAmbiguousSubCount +
    shortAmbiguousCount +
    ddAmbiguousSubCount;
  const answeredCount =
    detectedQuestions.filter((q) =>
      q.isMultiSelect ? (q.selectedIndices?.length ?? 0) > 0 : q.selectedIndex !== null,
    ).length +
    detectedMultiQuestions.filter((q) => q.selectedIndices.length > 0).length +
    detectedTfQuestions.filter((q) => q.answeredSubCount > 0).length +
    detectedShortQuestions.filter((q) => q.value.trim().length > 0).length +
    detectedDropdownQuestions.filter((q) => q.answeredSubCount > 0).length;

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
    detectedMultiCount: layout.multiCount,
    detectedTfCount: layout.tfCount,
    detectedShortCount: layout.shortCount,
    detectedDropdownCount: layout.dropdownCount,
    detectedTfStatementCounts: layout.tfStatementCounts,
    detectedClusterCount: layout.clusters.length,
    localRefinementEnabled: enableLocalRefinement,
    localRefinedClusters,
    totalClusters: layout.clusters.length,
    questions: detectedQuestions,
    multiQuestions: detectedMultiQuestions,
    tfQuestions: detectedTfQuestions,
    shortQuestions: detectedShortQuestions,
    dropdownQuestions: detectedDropdownQuestions,
    ambiguousCount,
    answeredCount,
  };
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
      } else if (cluster.kind === 'multi_select') {
        const m0 = cluster.multiQuestions[0];
        const m5 = cluster.multiQuestions[Math.min(4, cluster.multiQuestions.length - 1)];
        if (m0 && m5 && m0.bubbles.length > 0) {
          let clusterDarkSum = 0;
          const rPx = m0.bubbles[0].r * avgPx;
          for (const mSample of [m0, m5]) {
            for (const b of mSample.bubbles) {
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
      } else if (cluster.kind === 'dropdown_match') {
        const dd0 = cluster.dropdownQuestions[0];
        const subA = dd0?.subItems[0];
        const subLast = dd0?.subItems[dd0.subItems.length - 1];
        if (subA && subLast) {
          let clusterDarkSum = 0;
          const rPx = (subA.bubbles[0]?.r ?? 15) * avgPx;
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
 * Full client-side OMR scan pipeline from an image file, Image element, or live Video frame.
 */
export function runFullOmrScan(params: {
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement;
  fallbackTotalQuestions?: number;
  knownTotalQuestions?: number;
  knownMcqCount?: number;
  knownMultiCount?: number;
  knownTfCount?: number;
  knownShortCount?: number;
  knownDropdownCount?: number;
  knownMultiOptionCounts?: number[];
  knownTfStatementCounts?: number[];
  knownMultiSelectQuestionNumbers?: number[];
  knownDropdownSpecs?: OmrDropdownShapeSpec[];
  enableLocalRefinement?: boolean;
}): OmrScanResult {
  const {
    source,
    fallbackTotalQuestions = 40,
    knownTotalQuestions,
    knownMcqCount,
    knownMultiCount,
    knownTfCount,
    knownShortCount,
    knownDropdownCount,
    knownMultiOptionCounts,
    knownTfStatementCounts,
    knownMultiSelectQuestionNumbers,
    knownDropdownSpecs,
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
      qrInfo.payload.multiCount !== undefined ||
      qrInfo.payload.tfCount !== undefined ||
      qrInfo.payload.shortCount !== undefined ||
      qrInfo.payload.dropdownCount !== undefined ||
      (qrInfo.payload.multiOptionCounts && qrInfo.payload.multiOptionCounts.length > 0) ||
      (qrInfo.payload.tfStatementCounts && qrInfo.payload.tfStatementCounts.length > 0) ||
      (qrInfo.payload.multiSelectQuestionNumbers &&
        qrInfo.payload.multiSelectQuestionNumbers.length > 0) ||
      (qrInfo.payload.dropdownSpecs && qrInfo.payload.dropdownSpecs.length > 0));
  const hasKnownSplit =
    knownMcqCount !== undefined ||
    knownMultiCount !== undefined ||
    knownTfCount !== undefined ||
    knownShortCount !== undefined ||
    knownDropdownCount !== undefined ||
    (knownMultiOptionCounts !== undefined && knownMultiOptionCounts.length > 0) ||
    (knownTfStatementCounts !== undefined && knownTfStatementCounts.length > 0) ||
    (knownMultiSelectQuestionNumbers !== undefined && knownMultiSelectQuestionNumbers.length > 0) ||
    (knownDropdownSpecs !== undefined && knownDropdownSpecs.length > 0);
  const explicitCount = qrInfo?.payload.totalQuestions || knownTotalQuestions;

  const getLayoutAspect = (l: OmrLayout) =>
    (l.outerMarkers.tr.x - l.outerMarkers.tl.x) /
    Math.max(1, l.outerMarkers.bl.y - l.outerMarkers.tl.y);

  const explicitLayout = hasQrSpec
    ? computeOmrLayout({
        totalQuestions: qrInfo?.payload.totalQuestions,
        mcqCount: qrInfo?.payload.mcqCount,
        multiCount: qrInfo?.payload.multiCount,
        tfCount: qrInfo?.payload.tfCount,
        shortCount: qrInfo?.payload.shortCount,
        dropdownCount: qrInfo?.payload.dropdownCount,
        multiOptionCounts: qrInfo?.payload.multiOptionCounts ?? knownMultiOptionCounts,
        tfStatementCounts: qrInfo?.payload.tfStatementCounts ?? knownTfStatementCounts,
        multiSelectQuestionNumbers:
          qrInfo?.payload.multiSelectQuestionNumbers ?? knownMultiSelectQuestionNumbers,
        dropdownSpecs: qrInfo?.payload.dropdownSpecs ?? knownDropdownSpecs,
      })
    : hasKnownSplit
      ? computeOmrLayout({
          totalQuestions:
            knownTotalQuestions ??
            (knownMcqCount ?? 0) +
              (knownMultiCount ?? knownMultiOptionCounts?.length ?? 0) +
              (knownTfCount ?? knownTfStatementCounts?.length ?? 0) +
              (knownShortCount ?? 0) +
              (knownDropdownCount ?? knownDropdownSpecs?.length ?? 0),
          mcqCount: knownMcqCount,
          multiCount: knownMultiCount,
          tfCount: knownTfCount,
          shortCount: knownShortCount,
          dropdownCount: knownDropdownCount,
          multiOptionCounts: knownMultiOptionCounts,
          tfStatementCounts: knownTfStatementCounts,
          multiSelectQuestionNumbers: knownMultiSelectQuestionNumbers,
          dropdownSpecs: knownDropdownSpecs,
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
        dropdownCount: explicitLayout.dropdownCount,
        dropdownSpecs: explicitLayout.dropdownSpecs,
        tfStatementCounts: explicitLayout.tfStatementCounts,
      }
    : inferQuestionCountFromMarkers(gray, w, h, corners, fallbackTotalQuestions);

  return gradeOrientedOmrCanvas({
    orientedCanvas,
    corners,
    totalQuestions:
      resolvedSpec.mcqCount +
      (explicitLayout?.multiCount ?? knownMultiCount ?? 0) +
      resolvedSpec.tfCount +
      (resolvedSpec.shortCount ?? 0) +
      (resolvedSpec.dropdownCount ?? 0),
    mcqCount: resolvedSpec.mcqCount,
    multiCount: explicitLayout?.multiCount ?? knownMultiCount,
    tfCount: resolvedSpec.tfCount,
    shortCount: resolvedSpec.shortCount ?? 0,
    dropdownCount: resolvedSpec.dropdownCount ?? 0,
    multiOptionCounts: explicitLayout?.multiOptionCounts ?? knownMultiOptionCounts,
    tfStatementCounts: resolvedSpec.tfStatementCounts,
    multiSelectQuestionNumbers: explicitLayout?.multiSelectQuestionNumbers,
    dropdownSpecs: resolvedSpec.dropdownSpecs,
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
 * Compresses an oriented OMR sheet canvas to a lightweight grayscale WebP (JPEG fallback).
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
