import { isEnglishQuizContext } from './ai';
import { getNormalizedShortAnswers, getQuestionType } from './scoring';
import type { Question, Quiz } from '../types/database';

export const OMR_MAX_QUESTIONS = 80;
export const OMR_MAX_TF_QUESTIONS = 16;
export const OMR_MAX_SHORT_QUESTIONS = 16;
export const OMR_WIDTH = 1740;
export const OMR_OUTER_MARKER_SIZE = 76;
export const OMR_LOCAL_MARKER_SIZE = 30;
export const OMR_CLUSTER_WIDTH = 356;
export const OMR_CLUSTER_GAP = 32;
export const OMR_BUBBLE_RADIUS = 22;
export const OMR_OPTION_LOCAL_XS = [112, 174, 236, 298] as const;
export const OMR_OPTION_LABELS = ['A', 'B', 'C', 'D'] as const;

export const OMR_TF_OPTION_LOCAL_XS = [164, 268] as const;
export const OMR_TF_SUB_LABELS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'] as const;
export const OMR_TF_MIN_SUB_ITEMS = 2;
export const OMR_TF_MAX_SUB_ITEMS = 10;

export const OMR_SHORT_COL_OFFSET_XS = [36, 70, 104, 138] as const;
export const OMR_SHORT_SLOT_OFFSET_XS = [0, 182] as const;
export const OMR_SHORT_ROW_LABELS = ['-/,' , '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
export const OMR_SHORT_SPECIAL_COL_CHARS = ['-', ',', ',', null] as const;

export interface OmrPoint {
  x: number;
  y: number;
}

export interface OmrMarkerQuad {
  tl: OmrPoint;
  tr: OmrPoint;
  br: OmrPoint;
  bl: OmrPoint;
}

export interface OmrBubbleSpec {
  optionIndex: number;
  label: string;
  cx: number;
  cy: number;
  r: number;
}

export interface OmrQuestionSpec {
  questionNumber: number; // 1-based
  clusterIndex: number;
  rowInCluster: number; // 0..9
  numberX: number;
  numberY: number;
  bubbles: [OmrBubbleSpec, OmrBubbleSpec, OmrBubbleSpec, OmrBubbleSpec];
}

export interface OmrTrueFalseSubSpec {
  subIndex: number; // 0..9
  label: string; // 'a'..'j'
  labelX: number;
  rowY: number;
  bubbles: [OmrBubbleSpec, OmrBubbleSpec]; // [0] = True (Đ/T), [1] = False (S/F)
}

export interface OmrTrueFalseQuestionSpec {
  questionNumber: number; // 1-based matching printOrderedQuestions
  clusterIndex: number;
  slotInCluster: 0 | 1; // top question (0) or bottom question (1) inside paired cluster, or 0 in single-column cluster
  headerY: number;
  headerX: number;
  colHeaderXs: [number, number];
  dividerY?: number;
  subItems: OmrTrueFalseSubSpec[];
}

export interface OmrShortBubbleSpec {
  rowIndex: number; // 0 = - or ,, 1..10 = digits '0'..'9'
  char: string; // '-', ',', '0'..'9'
  cx: number;
  cy: number;
  r: number;
}

export interface OmrShortColumnSpec {
  colIndex: number; // 0..3
  centerX: number;
  boxX: number;
  boxY: number;
  boxWidth: number;
  boxHeight: number;
  bubbles: OmrShortBubbleSpec[];
}

export interface OmrShortQuestionSpec {
  questionNumber: number; // 1-based matching printOrderedQuestions
  clusterIndex: number;
  slotInCluster: 0 | 1; // left slot (0) or right slot (1)
  headerX: number;
  headerY: number;
  boxTopY: number;
  boxHeight: number;
  specialRowDividerY: number;
  columns: [OmrShortColumnSpec, OmrShortColumnSpec, OmrShortColumnSpec, OmrShortColumnSpec];
  rowLabels: { rowIndex: number; label: string; y: number; xLeft: number }[];
}

export interface OmrClusterSpec {
  clusterIndex: number;
  kind: 'mcq' | 'true_false' | 'short_answer';
  tierIndex: number;
  colIndex: number;
  startQuestion: number;
  endQuestion: number;
  x: number;
  y: number;
  width: number;
  height: number;
  markers: OmrMarkerQuad;
  markerSize: number;
  questions: OmrQuestionSpec[];
  tfQuestions: OmrTrueFalseQuestionSpec[];
  shortQuestions: OmrShortQuestionSpec[];
}

export type OmrLayoutInput =
  | number
  | {
      totalQuestions?: number;
      mcqCount?: number;
      tfCount?: number;
      shortCount?: number;
      tfStatementCounts?: number[];
    };

export interface OmrLayout {
  width: number;
  height: number;
  mcqCount: number;
  tfCount: number;
  shortCount: number;
  tfStatementCounts: number[];
  tfSingleColumnMode: boolean;
  effectiveQuestions: number;
  tiers: number;
  outerMarkerSize: number;
  outerMarkers: OmrMarkerQuad;
  clusters: OmrClusterSpec[];
  questions: OmrQuestionSpec[];
  tfQuestions: OmrTrueFalseQuestionSpec[];
  shortQuestions: OmrShortQuestionSpec[];
}

export interface OmrQrPayload {
  quizId: string;
  shareCode?: string;
  totalQuestions?: number;
  mcqCount?: number;
  tfCount?: number;
  shortCount?: number;
  tfStatementCounts?: number[];
  raw: string;
}

const PUBLIC_ORIGIN_BASE = 'https://iamjulies.github.io/hnue-quiz';

export function sanitizeTfStatementCounts(
  rawCounts?: readonly (number | string)[] | null,
  expectedTfCount?: number,
): number[] {
  const cleaned = Array.isArray(rawCounts)
    ? rawCounts
        .map((v) => Number(v))
        .filter((n) => Number.isFinite(n) && n >= 1)
        .map((n) => Math.max(OMR_TF_MIN_SUB_ITEMS, Math.min(OMR_TF_MAX_SUB_ITEMS, Math.round(n))))
    : [];

  if (expectedTfCount === undefined) {
    return cleaned.slice(0, OMR_MAX_TF_QUESTIONS);
  }

  const target = Math.max(0, Math.min(OMR_MAX_TF_QUESTIONS, Math.floor(expectedTfCount)));
  return Array.from({ length: target }, (_, idx) => cleaned[idx] ?? 4);
}

export function buildOmrQrPayload(params: {
  quizId: string;
  shareCode?: string | null;
  totalQuestions: number;
  mcqCount?: number;
  tfCount?: number;
  shortCount?: number;
  tfStatementCounts?: number[];
}): string {
  const explicitCounts = sanitizeTfStatementCounts(params.tfStatementCounts, params.tfCount);
  const tf =
    params.tfCount !== undefined
      ? Math.max(0, Math.min(OMR_MAX_TF_QUESTIONS, Math.floor(params.tfCount)))
      : explicitCounts.length;
  const sa =
    params.shortCount !== undefined
      ? Math.max(0, Math.min(OMR_MAX_SHORT_QUESTIONS, Math.floor(params.shortCount)))
      : 0;
  const total = Math.max(1, Math.min(OMR_MAX_QUESTIONS, Math.floor(params.totalQuestions || 10)));
  const mcq =
    params.mcqCount !== undefined
      ? Math.max(0, Math.min(OMR_MAX_QUESTIONS, Math.floor(params.mcqCount)))
      : Math.max(0, total - tf - sa);
  const code = params.shareCode?.trim() || '';
  const query = new URLSearchParams({
    omr: '1',
    n: String(mcq + tf + sa),
  });
  if (tf > 0 || sa > 0) {
    query.set('m', String(mcq));
  }
  if (tf > 0) {
    query.set('tf', String(tf));
  }
  if (sa > 0) {
    query.set('sa', String(sa));
  }
  if (code) query.set('c', code);

  let queryStr = query.toString();
  if (tf > 0 && explicitCounts.length === tf && explicitCounts.some((count) => count !== 4)) {
    queryStr += `&tfc=${explicitCounts.join(',')}`;
  }
  return `${PUBLIC_ORIGIN_BASE}/#/quiz/${params.quizId}?${queryStr}`;
}

const UUID_REGEX =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function parseTfStatementCountsToken(
  raw: string | number[] | undefined | null,
  expectedTf?: number,
): number[] | undefined {
  if (Array.isArray(raw)) {
    const res = sanitizeTfStatementCounts(raw, expectedTf);
    return res.length > 0 ? res : undefined;
  }
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const parts = raw
    .trim()
    .split(/[,\-\s]+/)
    .filter(Boolean);
  const res = sanitizeTfStatementCounts(parts, expectedTf);
  return res.length > 0 ? res : undefined;
}

export function parseOmrQrPayload(rawText: string): OmrQrPayload | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        id?: string;
        quizId?: string;
        c?: string;
        shareCode?: string;
        n?: number;
        totalQuestions?: number;
        m?: number;
        mcqCount?: number;
        tf?: number;
        tfCount?: number;
        sa?: number;
        shortCount?: number;
        tfc?: string | number[];
        tfStatementCounts?: number[];
      };
      const id = parsed.quizId || parsed.id;
      if (id && UUID_REGEX.test(id)) {
        const tf =
          typeof parsed.tfCount === 'number'
            ? parsed.tfCount
            : typeof parsed.tf === 'number'
              ? parsed.tf
              : undefined;
        const sa =
          typeof parsed.shortCount === 'number'
            ? parsed.shortCount
            : typeof parsed.sa === 'number'
              ? parsed.sa
              : undefined;
        const mcq =
          typeof parsed.mcqCount === 'number'
            ? parsed.mcqCount
            : typeof parsed.m === 'number'
              ? parsed.m
              : undefined;
        const total =
          typeof parsed.totalQuestions === 'number'
            ? parsed.totalQuestions
            : typeof parsed.n === 'number'
              ? parsed.n
              : undefined;
        const tfStatementCounts = parseTfStatementCountsToken(
          parsed.tfStatementCounts ?? parsed.tfc,
          tf,
        );
        return {
          quizId: id,
          shareCode: parsed.shareCode || parsed.c,
          totalQuestions: total,
          mcqCount: mcq,
          tfCount: tf ?? tfStatementCounts?.length,
          shortCount: sa,
          tfStatementCounts,
          raw: trimmed,
        };
      }
    } catch {
      // fall through
    }
  }

  const hashQuizMatch = trimmed.match(/#\/quiz\/([0-9a-f-]{36})(?:\?([^#\s]+))?/i);
  if (hashQuizMatch) {
    const params = new URLSearchParams(hashQuizMatch[2] || '');
    const nRaw = params.get('n');
    const tfRaw = params.get('tf');
    const mRaw = params.get('m');
    const saRaw = params.get('sa');
    const nParsed = nRaw ? Number(nRaw) : NaN;
    const tfParsed = tfRaw ? Number(tfRaw) : NaN;
    const mParsed = mRaw ? Number(mRaw) : NaN;
    const saParsed = saRaw ? Number(saRaw) : NaN;
    const resolvedTf = Number.isFinite(tfParsed) && tfParsed >= 0 ? tfParsed : undefined;
    const resolvedSa = Number.isFinite(saParsed) && saParsed >= 0 ? saParsed : undefined;
    const tfStatementCounts = parseTfStatementCountsToken(params.get('tfc'), resolvedTf);
    return {
      quizId: hashQuizMatch[1],
      shareCode: params.get('c') || undefined,
      totalQuestions: Number.isFinite(nParsed) && nParsed > 0 ? nParsed : undefined,
      mcqCount: Number.isFinite(mParsed) && mParsed >= 0 ? mParsed : undefined,
      tfCount: resolvedTf ?? tfStatementCounts?.length,
      shortCount: resolvedSa,
      tfStatementCounts,
      raw: trimmed,
    };
  }

  const anyUuid = trimmed.match(UUID_REGEX);
  if (anyUuid) {
    return {
      quizId: anyUuid[0],
      raw: trimmed,
    };
  }

  return null;
}

function resolveLayoutCounts(input: OmrLayoutInput): {
  mcqCount: number;
  tfCount: number;
  shortCount: number;
  tfStatementCounts: number[];
  tfSingleColumnMode: boolean;
} {
  if (typeof input === 'number') {
    return {
      mcqCount: Math.max(1, Math.min(OMR_MAX_QUESTIONS, Math.floor(input || 10))),
      tfCount: 0,
      shortCount: 0,
      tfStatementCounts: [],
      tfSingleColumnMode: false,
    };
  }
  const hasExplicitStatementCounts =
    Array.isArray(input.tfStatementCounts) && input.tfStatementCounts.length > 0;
  const rawTf =
    input.tfCount !== undefined
      ? Math.max(0, Math.min(OMR_MAX_TF_QUESTIONS, Math.floor(input.tfCount)))
      : hasExplicitStatementCounts
        ? Math.min(OMR_MAX_TF_QUESTIONS, input.tfStatementCounts!.length)
        : 0;
  const rawShort =
    input.shortCount !== undefined
      ? Math.max(0, Math.min(OMR_MAX_SHORT_QUESTIONS, Math.floor(input.shortCount)))
      : 0;
  const tfStatementCounts =
    rawTf > 0 ? sanitizeTfStatementCounts(input.tfStatementCounts, rawTf) : [];
  const tfSingleColumnMode = tfStatementCounts.some((c) => c > 4);

  if (input.mcqCount !== undefined) {
    const rawMcq = Math.max(
      0,
      Math.min(OMR_MAX_QUESTIONS - rawTf - rawShort, Math.floor(input.mcqCount)),
    );
    if (rawMcq === 0 && rawTf === 0 && rawShort === 0) {
      return {
        mcqCount: 10,
        tfCount: 0,
        shortCount: 0,
        tfStatementCounts: [],
        tfSingleColumnMode: false,
      };
    }
    return {
      mcqCount: rawMcq,
      tfCount: rawTf,
      shortCount: rawShort,
      tfStatementCounts,
      tfSingleColumnMode,
    };
  }
  const total = Math.max(1, Math.min(OMR_MAX_QUESTIONS, Math.floor(input.totalQuestions || 10)));
  const mcqCount = Math.max(0, total - rawTf - rawShort);
  return {
    mcqCount,
    tfCount: rawTf,
    shortCount: rawShort,
    tfStatementCounts,
    tfSingleColumnMode,
  };
}

/**
 * Computes exact normalized template coordinates for an OMR sheet supporting:
 * - Pure MCQ (1..80 questions) — keeps exact legacy geometry when tfCount === 0 && shortCount === 0
 * - Standard True/False <= 4 sub-items/question (2 paired per cluster, up to 8/tier)
 * - Extended True/False 5..10 sub-items/question (1 question per column/cluster with 4 corner markers, up to 4/tier)
 * - Short Answer (Part III): 2 questions paired per cluster (each 4 cols x 11 rows + 4 writing boxes), up to 8/tier
 * - Mixed multi-part layout: Part I MCQ -> Part II True/False -> Part III Short Answer
 */
export function computeOmrLayout(input: OmrLayoutInput): OmrLayout {
  const { mcqCount, tfCount, shortCount, tfStatementCounts, tfSingleColumnMode } =
    resolveLayoutCounts(input);
  const effectiveQuestions = mcqCount + tfCount + shortCount;

  const mcqClusterCount = mcqCount > 0 ? Math.ceil(mcqCount / 10) : 0;
  const tfClusterCount = tfCount > 0 ? (tfSingleColumnMode ? tfCount : Math.ceil(tfCount / 2)) : 0;
  const shortClusterCount = shortCount > 0 ? Math.ceil(shortCount / 2) : 0;

  const mcqTierCount = mcqClusterCount > 0 ? Math.ceil(mcqClusterCount / 4) : 0;
  const tfTierCount = tfClusterCount > 0 ? Math.ceil(tfClusterCount / 4) : 0;
  const shortTierCount = shortClusterCount > 0 ? Math.ceil(shortClusterCount / 4) : 0;
  const tiers = Math.max(1, mcqTierCount + tfTierCount + shortTierCount);

  // Preserve exact historical dimensions for pure 1-tier / 2-tier MCQ sheets
  let rowPitch = 96;
  let height = 1260;
  let tierTopYs = [138];
  let tierVertPad = 62;
  let bubbleRadius = OMR_BUBBLE_RADIUS;

  if (tiers === 2) {
    rowPitch = 68;
    height = 1794;
    tierTopYs = [132, 940];
    tierVertPad = 56;
  } else if (tiers === 3) {
    rowPitch = 52;
    height = 2120;
    tierTopYs = [122, 774, 1426];
    tierVertPad = 48;
    bubbleRadius = 18;
  } else if (tiers >= 4) {
    rowPitch = 44;
    height = tiers === 4 ? 2420 : 2420 + (tiers - 4) * 572;
    tierTopYs = Array.from({ length: tiers }, (_, i) => 114 + i * 572);
    tierVertPad = 42;
    bubbleRadius = 16;
  }

  const outerCyTop = 50;
  const outerCyBottom = height - 50;
  const outerMarkers: OmrMarkerQuad = {
    tl: { x: 50, y: outerCyTop },
    tr: { x: OMR_WIDTH - 50, y: outerCyTop },
    br: { x: OMR_WIDTH - 50, y: outerCyBottom },
    bl: { x: 50, y: outerCyBottom },
  };

  const availWidth = OMR_WIDTH - 220; // [110 .. 1630] inside outer corner quiet zone
  const clusters: OmrClusterSpec[] = [];
  const allMcqQuestions: OmrQuestionSpec[] = [];
  const allTfQuestions: OmrTrueFalseQuestionSpec[] = [];
  const allShortQuestions: OmrShortQuestionSpec[] = [];

  const getTierGeometry = (tierIdx: number, countInTier: number) => {
    const clusterGap =
      countInTier === 4
        ? OMR_CLUSTER_GAP
        : Math.round((availWidth - countInTier * OMR_CLUSTER_WIDTH) / (countInTier + 1));
    const tierStartX = countInTier === 4 ? 110 : 110 + clusterGap;
    const topMarkerY = tierTopYs[tierIdx];
    const firstRowY = topMarkerY + tierVertPad;
    const lastRowY = firstRowY + 9 * rowPitch;
    const bottomMarkerY = lastRowY + tierVertPad;
    return { clusterGap, tierStartX, topMarkerY, firstRowY, bottomMarkerY };
  };

  let globalClusterIdx = 0;

  // 1. Part I Tiers: MCQ (10 questions/cluster, max 4 clusters/tier)
  for (let tierOffset = 0; tierOffset < mcqTierCount; tierOffset++) {
    const tierIdx = tierOffset;
    const firstMcqCluster = tierOffset * 4;
    const clustersInTier = Math.min(4, Math.max(0, mcqClusterCount - firstMcqCluster));
    if (clustersInTier === 0) continue;

    const { clusterGap, tierStartX, topMarkerY, firstRowY, bottomMarkerY } = getTierGeometry(
      tierIdx,
      clustersInTier,
    );

    for (let col = 0; col < clustersInTier; col++) {
      const mcqClusterLocalIdx = firstMcqCluster + col;
      const startQuestion = mcqClusterLocalIdx * 10 + 1;
      const endQuestion = Math.min(mcqCount, (mcqClusterLocalIdx + 1) * 10);
      const cx0 = tierStartX + col * (OMR_CLUSTER_WIDTH + clusterGap);
      const localHalf = OMR_LOCAL_MARKER_SIZE / 2;

      const markers: OmrMarkerQuad = {
        tl: { x: cx0 + localHalf, y: topMarkerY },
        tr: { x: cx0 + OMR_CLUSTER_WIDTH - localHalf, y: topMarkerY },
        br: { x: cx0 + OMR_CLUSTER_WIDTH - localHalf, y: bottomMarkerY },
        bl: { x: cx0 + localHalf, y: bottomMarkerY },
      };

      const clusterQuestions: OmrQuestionSpec[] = [];
      for (let row = 0; row < 10; row++) {
        const qNum = startQuestion + row;
        if (qNum > mcqCount) break;
        const rowY = firstRowY + row * rowPitch;
        const bubbles = OMR_OPTION_LOCAL_XS.map((lx, optIdx) => ({
          optionIndex: optIdx,
          label: OMR_OPTION_LABELS[optIdx],
          cx: cx0 + lx,
          cy: rowY,
          r: bubbleRadius,
        })) as [OmrBubbleSpec, OmrBubbleSpec, OmrBubbleSpec, OmrBubbleSpec];

        const qSpec: OmrQuestionSpec = {
          questionNumber: qNum,
          clusterIndex: globalClusterIdx,
          rowInCluster: row,
          numberX: cx0 + 56,
          numberY: rowY,
          bubbles,
        };
        clusterQuestions.push(qSpec);
        allMcqQuestions.push(qSpec);
      }

      clusters.push({
        clusterIndex: globalClusterIdx,
        kind: 'mcq',
        tierIndex: tierIdx,
        colIndex: col,
        startQuestion,
        endQuestion,
        x: cx0,
        y: topMarkerY - localHalf,
        width: OMR_CLUSTER_WIDTH,
        height: bottomMarkerY - topMarkerY + OMR_LOCAL_MARKER_SIZE,
        markers,
        markerSize: OMR_LOCAL_MARKER_SIZE,
        questions: clusterQuestions,
        tfQuestions: [],
        shortQuestions: [],
      });

      globalClusterIdx++;
    }
  }

  // 2. Part II Tiers: True/False
  //    - Legacy paired mode when all questions have <= 4 sub-items (2 questions/cluster, max 4 clusters = 8/tier)
  //    - Single-column expanded mode when any question has > 4 sub-items (1 question/cluster up to 10 items a-j, max 4/tier)
  for (let tierOffset = 0; tierOffset < tfTierCount; tierOffset++) {
    const tierIdx = mcqTierCount + tierOffset;
    const firstTfCluster = tierOffset * 4;
    const clustersInTier = Math.min(4, Math.max(0, tfClusterCount - firstTfCluster));
    if (clustersInTier === 0) continue;

    const { clusterGap, tierStartX, topMarkerY, firstRowY, bottomMarkerY } = getTierGeometry(
      tierIdx,
      clustersInTier,
    );

    for (let col = 0; col < clustersInTier; col++) {
      const tfClusterLocalIdx = firstTfCluster + col;
      const cx0 = tierStartX + col * (OMR_CLUSTER_WIDTH + clusterGap);
      const localHalf = OMR_LOCAL_MARKER_SIZE / 2;

      const markers: OmrMarkerQuad = {
        tl: { x: cx0 + localHalf, y: topMarkerY },
        tr: { x: cx0 + OMR_CLUSTER_WIDTH - localHalf, y: topMarkerY },
        br: { x: cx0 + OMR_CLUSTER_WIDTH - localHalf, y: bottomMarkerY },
        bl: { x: cx0 + localHalf, y: bottomMarkerY },
      };

      let startQuestion: number;
      let endQuestion: number;
      const clusterTfQuestions: OmrTrueFalseQuestionSpec[] = [];

      if (tfSingleColumnMode) {
        const tfIdx = tfClusterLocalIdx;
        const qNum = mcqCount + tfIdx + 1;
        startQuestion = qNum;
        endQuestion = qNum;

        const subCount = Math.max(
          OMR_TF_MIN_SUB_ITEMS,
          Math.min(OMR_TF_MAX_SUB_ITEMS, tfStatementCounts[tfIdx] ?? 4),
        );
        // Fit header + up to 10 sub-items (a..j) evenly inside [firstRowY .. firstRowY + 9 * rowPitch]
        const tfRowStep = (9 * rowPitch) / 10;
        const headerY = firstRowY;
        const dividerY = subCount > 5 ? firstRowY + 5.5 * tfRowStep : undefined;

        const subItems: OmrTrueFalseSubSpec[] = Array.from({ length: subCount }, (_, subIdx) => {
          const subLabel = OMR_TF_SUB_LABELS[subIdx] || String.fromCharCode(97 + subIdx);
          const subRowY = firstRowY + (1 + subIdx) * tfRowStep;
          const bubbles = OMR_TF_OPTION_LOCAL_XS.map((lx, optIdx) => ({
            optionIndex: optIdx,
            label: optIdx === 0 ? 'Đ' : 'S',
            cx: cx0 + lx,
            cy: subRowY,
            r: bubbleRadius,
          })) as [OmrBubbleSpec, OmrBubbleSpec];

          return {
            subIndex: subIdx,
            label: subLabel,
            labelX: cx0 + 78,
            rowY: subRowY,
            bubbles,
          };
        });

        const tfSpec: OmrTrueFalseQuestionSpec = {
          questionNumber: qNum,
          clusterIndex: globalClusterIdx,
          slotInCluster: 0,
          headerY,
          headerX: cx0 + 26,
          colHeaderXs: [cx0 + OMR_TF_OPTION_LOCAL_XS[0], cx0 + OMR_TF_OPTION_LOCAL_XS[1]],
          dividerY,
          subItems,
        };
        clusterTfQuestions.push(tfSpec);
        allTfQuestions.push(tfSpec);
      } else {
        const tfStartLocal = tfClusterLocalIdx * 2;
        startQuestion = mcqCount + tfStartLocal + 1;
        endQuestion = mcqCount + Math.min(tfCount, tfStartLocal + 2);

        for (let slot = 0; slot < 2; slot++) {
          const tfIdx = tfStartLocal + slot;
          if (tfIdx >= tfCount) break;
          const qNum = mcqCount + tfIdx + 1;
          const subCount = Math.max(
            OMR_TF_MIN_SUB_ITEMS,
            Math.min(4, tfStatementCounts[tfIdx] ?? 4),
          );
          // 10-slot vertical rhythm inside paired cluster:
          // slot 0 -> header Q1, slots 1..4 -> a..d Q1
          // slot 5 -> header Q2, slots 6..9 -> a..d Q2
          const baseSlot = slot === 0 ? 0 : 5;
          const headerY = firstRowY + baseSlot * rowPitch;
          const dividerY = slot === 0 ? firstRowY + 4.5 * rowPitch : undefined;

          const subItems: OmrTrueFalseSubSpec[] = Array.from({ length: subCount }, (_, subIdx) => {
            const subLabel = OMR_TF_SUB_LABELS[subIdx] || String.fromCharCode(97 + subIdx);
            const subRowY = firstRowY + (baseSlot + 1 + subIdx) * rowPitch;
            const bubbles = OMR_TF_OPTION_LOCAL_XS.map((lx, optIdx) => ({
              optionIndex: optIdx,
              label: optIdx === 0 ? 'Đ' : 'S',
              cx: cx0 + lx,
              cy: subRowY,
              r: bubbleRadius,
            })) as [OmrBubbleSpec, OmrBubbleSpec];

            return {
              subIndex: subIdx,
              label: subLabel,
              labelX: cx0 + 78,
              rowY: subRowY,
              bubbles,
            };
          });

          const tfSpec: OmrTrueFalseQuestionSpec = {
            questionNumber: qNum,
            clusterIndex: globalClusterIdx,
            slotInCluster: slot as 0 | 1,
            headerY,
            headerX: cx0 + 26,
            colHeaderXs: [cx0 + OMR_TF_OPTION_LOCAL_XS[0], cx0 + OMR_TF_OPTION_LOCAL_XS[1]],
            dividerY,
            subItems,
          };
          clusterTfQuestions.push(tfSpec);
          allTfQuestions.push(tfSpec);
        }
      }

      clusters.push({
        clusterIndex: globalClusterIdx,
        kind: 'true_false',
        tierIndex: tierIdx,
        colIndex: col,
        startQuestion,
        endQuestion,
        x: cx0,
        y: topMarkerY - localHalf,
        width: OMR_CLUSTER_WIDTH,
        height: bottomMarkerY - topMarkerY + OMR_LOCAL_MARKER_SIZE,
        markers,
        markerSize: OMR_LOCAL_MARKER_SIZE,
        questions: [],
        tfQuestions: clusterTfQuestions,
        shortQuestions: [],
      });

      globalClusterIdx++;
    }
  }

  // 3. Part III Tiers: Short Answer (2 paired questions/cluster, each 4 cols x 11 rows + 4 writing boxes)
  const shortBubbleRadius = tiers === 1 || tiers === 2 ? 14 : tiers === 3 ? 13.5 : 12;
  const shortBoxHeight = tiers === 1 || tiers === 2 ? 32 : tiers === 3 ? 28 : 26;
  const shortRowPitch = tiers === 1 ? 62 : tiers === 2 ? 46 : tiers === 3 ? 36 : 32;
  const shortHeaderOffset = tiers === 1 || tiers === 2 ? -12 : -10;
  const shortBoxOffset = tiers === 1 || tiers === 2 ? 4 : tiers === 3 ? 2 : -2;
  const shortRow0Gap = tiers === 1 ? 84 : tiers === 2 ? 66 : tiers === 3 ? 54 : 42;
  const shortSpecialExtraGap = tiers === 1 ? 10 : tiers === 2 ? 10 : 8;

  for (let tierOffset = 0; tierOffset < shortTierCount; tierOffset++) {
    const tierIdx = mcqTierCount + tfTierCount + tierOffset;
    const firstShortCluster = tierOffset * 4;
    const clustersInTier = Math.min(4, Math.max(0, shortClusterCount - firstShortCluster));
    if (clustersInTier === 0) continue;

    const { clusterGap, tierStartX, topMarkerY, firstRowY, bottomMarkerY } = getTierGeometry(
      tierIdx,
      clustersInTier,
    );

    for (let col = 0; col < clustersInTier; col++) {
      const shortClusterLocalIdx = firstShortCluster + col;
      const cx0 = tierStartX + col * (OMR_CLUSTER_WIDTH + clusterGap);
      const localHalf = OMR_LOCAL_MARKER_SIZE / 2;

      const markers: OmrMarkerQuad = {
        tl: { x: cx0 + localHalf, y: topMarkerY },
        tr: { x: cx0 + OMR_CLUSTER_WIDTH - localHalf, y: topMarkerY },
        br: { x: cx0 + OMR_CLUSTER_WIDTH - localHalf, y: bottomMarkerY },
        bl: { x: cx0 + localHalf, y: bottomMarkerY },
      };

      const shortStartLocal = shortClusterLocalIdx * 2;
      const startQuestion = mcqCount + tfCount + shortStartLocal + 1;
      const endQuestion = mcqCount + tfCount + Math.min(shortCount, shortStartLocal + 2);
      const clusterShortQuestions: OmrShortQuestionSpec[] = [];

      const headerY = firstRowY + shortHeaderOffset;
      const boxTopY = firstRowY + shortBoxOffset;
      const row0Y = firstRowY + shortRow0Gap;
      const row1Y = row0Y + shortRowPitch + shortSpecialExtraGap;
      const specialRowDividerY = (row0Y + row1Y) / 2;

      for (let slot = 0; slot < 2; slot++) {
        const shortIdx = shortStartLocal + slot;
        if (shortIdx >= shortCount) break;
        const qNum = mcqCount + tfCount + shortIdx + 1;
        const slotOffsetX = OMR_SHORT_SLOT_OFFSET_XS[slot];
        const headerX = cx0 + slotOffsetX + 87;

        const columns = OMR_SHORT_COL_OFFSET_XS.map((colOffsetX, colIdx) => {
          const centerX = cx0 + slotOffsetX + colOffsetX;
          const boxWidth = 28;
          const boxX = centerX - boxWidth / 2;
          const bubbles: OmrShortBubbleSpec[] = [];

          const specialChar = OMR_SHORT_SPECIAL_COL_CHARS[colIdx];
          if (specialChar) {
            bubbles.push({
              rowIndex: 0,
              char: specialChar,
              cx: centerX,
              cy: row0Y,
              r: shortBubbleRadius,
            });
          }

          for (let digit = 0; digit <= 9; digit++) {
            const rowIndex = digit + 1;
            const cy = row1Y + digit * shortRowPitch;
            bubbles.push({
              rowIndex,
              char: String(digit),
              cx: centerX,
              cy,
              r: shortBubbleRadius,
            });
          }

          return {
            colIndex: colIdx,
            centerX,
            boxX,
            boxY: boxTopY,
            boxWidth,
            boxHeight: shortBoxHeight,
            bubbles,
          };
        }) as [OmrShortColumnSpec, OmrShortColumnSpec, OmrShortColumnSpec, OmrShortColumnSpec];

        const rowLabels = OMR_SHORT_ROW_LABELS.map((label, rIdx) => ({
          rowIndex: rIdx,
          label,
          y: rIdx === 0 ? row0Y : row1Y + (rIdx - 1) * shortRowPitch,
          xLeft: cx0 + slotOffsetX + 12,
        }));

        const shortSpec: OmrShortQuestionSpec = {
          questionNumber: qNum,
          clusterIndex: globalClusterIdx,
          slotInCluster: slot as 0 | 1,
          headerX,
          headerY,
          boxTopY,
          boxHeight: shortBoxHeight,
          specialRowDividerY,
          columns,
          rowLabels,
        };
        clusterShortQuestions.push(shortSpec);
        allShortQuestions.push(shortSpec);
      }

      clusters.push({
        clusterIndex: globalClusterIdx,
        kind: 'short_answer',
        tierIndex: tierIdx,
        colIndex: col,
        startQuestion,
        endQuestion,
        x: cx0,
        y: topMarkerY - localHalf,
        width: OMR_CLUSTER_WIDTH,
        height: bottomMarkerY - topMarkerY + OMR_LOCAL_MARKER_SIZE,
        markers,
        markerSize: OMR_LOCAL_MARKER_SIZE,
        questions: [],
        tfQuestions: [],
        shortQuestions: clusterShortQuestions,
      });

      globalClusterIdx++;
    }
  }

  return {
    width: OMR_WIDTH,
    height,
    mcqCount,
    tfCount,
    shortCount,
    tfStatementCounts,
    tfSingleColumnMode,
    effectiveQuestions,
    tiers,
    outerMarkerSize: OMR_OUTER_MARKER_SIZE,
    outerMarkers,
    clusters,
    questions: allMcqQuestions,
    tfQuestions: allTfQuestions,
    shortQuestions: allShortQuestions,
  };
}

export interface OmrShortAnswerWarning {
  questionNumber: number; // 1-based print order
  canonicalAnswer: string;
  reasons: string[];
}

/**
 * Checks Part III (short_answer) questions for THPT OMR sheet compatibility:
 * max 4 characters and only characters in {0..9, -, ,}.
 */
export function getOmrShortAnswerWarnings(
  questions: Pick<Question, 'id' | 'question_type' | 'short_answers' | 'options'>[],
): OmrShortAnswerWarning[] {
  const warnings: OmrShortAnswerWarning[] = [];
  questions.forEach((q, idx) => {
    if (getQuestionType(q) !== 'short_answer') return;
    const rawFirst = Array.isArray(q.short_answers) ? String(q.short_answers[0] ?? '').trim() : '';
    const normalizedList = getNormalizedShortAnswers(q);
    const primary = (rawFirst || normalizedList[0] || '').replace(/\./g, ',').replace(/\s+/g, '');
    const reasons: string[] = [];

    if (!primary) {
      reasons.push('Chưa có đáp án chuẩn');
    } else {
      if (primary.length > 4) {
        reasons.push(
          `Đáp án "${primary}" dài ${primary.length} ký tự (phiếu OMR chỉ tô tối đa 4 ký tự)`,
        );
      }
      if (!/^[0-9,-]+$/.test(primary)) {
        reasons.push(
          `Đáp án "${primary}" chứa ký tự ngoài {0..9, -, ,} nên không thể tô trên phiếu OMR`,
        );
      }
    }

    if (reasons.length > 0) {
      warnings.push({
        questionNumber: idx + 1,
        canonicalAnswer: primary || '(trống)',
        reasons,
      });
    }
  });
  return warnings;
}

export interface OmrSheetStrings {
  sheetTitle: string;
  universityName: string;
  courseLabel: string;
  examCodeLabel: string;
  questionsLabel: string;
  questionsUnit: string;
  durationLabel: string;
  durationUnit: string;
  fullNameLabel: string;
  classFacultyLabel: string;
  scoreLabel: string;
  instructionsLabel: string;
  instructionsBody: string;
  sampleRight: string;
  sampleWrong: string;
  scanToGrade: string;
  clusterPrefix: string;
  tfClusterPrefix: string;
  shortClusterPrefix: string;
  tfBubbleLabels: [string, string];
  footerNote: string;
}

export function isOmrEnglishQuiz(quiz: Pick<Quiz, 'title' | 'course'> | null | undefined): boolean {
  if (!quiz) return false;
  return isEnglishQuizContext({
    courseName: quiz.course?.name,
    courseCode: quiz.course?.code,
    title: quiz.title,
  });
}

export function getOmrSheetStrings(isEnglish: boolean): OmrSheetStrings {
  if (isEnglish) {
    return {
      sheetTitle: 'MULTIPLE CHOICE ANSWER SHEET',
      universityName: 'HNUE QUIZ • COMMUNITY PRACTICE',
      courseLabel: 'Course',
      examCodeLabel: 'Exam Code',
      questionsLabel: 'Questions',
      questionsUnit: 'items',
      durationLabel: 'Time',
      durationUnit: 'mins',
      fullNameLabel: 'Full Name',
      classFacultyLabel: 'Class / Faculty',
      scoreLabel: 'Score',
      instructionsLabel: 'Instructions',
      instructionsBody:
        'Use a dark pencil or black/blue pen to shade one full circle per item (A–D or T/F for statements a–d). Keep corner squares, cluster markers, and QR code clean.',
      sampleRight: 'Correct',
      sampleWrong: 'Avoid',
      scanToGrade: 'SCAN TO GRADE',
      clusterPrefix: 'Q',
      tfClusterPrefix: 'T/F',
      shortClusterPrefix: 'SA',
      tfBubbleLabels: ['T', 'F'],
      footerNote:
        'HNUE Quiz OMR Sheet — Scan the sheet directly in HNUE Quiz (Camera or Photo Upload) for instant automated grading.',
    };
  }

  return {
    sheetTitle: 'PHIẾU TRẢ LỜI TRẮC NGHIỆM',
    universityName: 'HNUE QUIZ • ÔN THI CỘNG ĐỒNG',
    courseLabel: 'Học phần',
    examCodeLabel: 'Mã đề',
    questionsLabel: 'Số câu',
    questionsUnit: 'câu',
    durationLabel: 'Thời gian',
    durationUnit: 'phút',
    fullNameLabel: 'Họ và tên',
    classFacultyLabel: 'Lớp / Khoa',
    scoreLabel: 'Điểm',
    instructionsLabel: 'Hướng dẫn tô',
    instructionsBody:
      'Dùng bút chì đậm hoặc bút mực xanh/đen tô kín 1 ô tròn duy nhất cho mỗi câu, từng ý Đ/S hoặc từng cột trả lời ngắn. Không làm rách, gập nếp hoặc vẽ đè lên 4 ô vuông góc, ô định vị và mã QR.',
    sampleRight: 'Tô đúng',
    sampleWrong: 'Tô sai',
    scanToGrade: 'QUÉT ĐỂ CHẤM ĐIỂM',
    clusterPrefix: 'Câu',
    tfClusterPrefix: 'Đ/S',
    shortClusterPrefix: 'TLN',
    tfBubbleLabels: ['Đ', 'S'],
    footerNote:
      'Phiếu OMR HNUE Quiz — Quét trực tiếp bằng camera hoặc tải ảnh lên HNUE Quiz để chấm điểm tức thì.',
  };
}
