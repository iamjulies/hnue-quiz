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

export const OMR_SHORT_COL_OFFSET_XS = [44, 96, 148, 200] as const;
export const OMR_SHORT_SLOT_OFFSET_XS = [0] as const;
export const OMR_SHORT_ROW_LABELS = ['-', ',', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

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
  rowIndex: number; // 0 = '-', 1 = ',', 2..11 = digits '0'..'9'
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
 * - Pure MCQ (1..80 questions) — keeps exact legacy 2-tier layout (up to 8 clusters = 2 tiers)
 * - Flow Grid across Part I (MCQ) -> Part II (Đ/S) -> Part III (TLN):
 *   packs MCQ and Đ/S at 4 clusters/tier (356px wide), then packs Short Answer (TLN) at
 *   1 question per cluster (244–290px wide, up to 6 per full-width tier) — or inline on the
 *   last MCQ/Đ/S tier if all TLN questions fit alongside cleanly without wasting a tier
 * - Short Answer (Part III): 12 rows per MoET 2025 ('-' col 0, ',' cols 1–2, '0'..'9' all 4 cols)
 *   with enlarged col spacing (52–56) and bubble radius (18–21 on 1–3 tiers) + 4 local corner markers
 */
export function computeOmrLayout(input: OmrLayoutInput): OmrLayout {
  const { mcqCount, tfCount, shortCount, tfStatementCounts, tfSingleColumnMode } =
    resolveLayoutCounts(input);
  const effectiveQuestions = mcqCount + tfCount + shortCount;

  const mcqClusterCount = mcqCount > 0 ? Math.ceil(mcqCount / 10) : 0;
  const tfClusterCount = tfCount > 0 ? (tfSingleColumnMode ? tfCount : Math.ceil(tfCount / 2)) : 0;
  const shortClusterCount = shortCount > 0 ? shortCount : 0; // 1 wide cluster per TLN question

  const clusterSideInset = 98; // [98 .. 1642] leaves clean quiet zone inside outer markers
  const availWidth = OMR_WIDTH - clusterSideInset * 2; // 1544
  const shortDefaultWidth = 244;
  const shortMinGap = 16;

  type QueuedItem =
    | { kind: 'mcq'; localIdx: number; width: number }
    | { kind: 'true_false'; localIdx: number; width: number }
    | { kind: 'short_answer'; localIdx: number; width: number };

  const nonShortItems: Array<Exclude<QueuedItem, { kind: 'short_answer' }>> = [];
  for (let i = 0; i < mcqClusterCount; i++) {
    nonShortItems.push({ kind: 'mcq', localIdx: i, width: OMR_CLUSTER_WIDTH });
  }
  for (let i = 0; i < tfClusterCount; i++) {
    nonShortItems.push({ kind: 'true_false', localIdx: i, width: OMR_CLUSTER_WIDTH });
  }

  // Group into tiers: 4 non-short clusters/tier, optionally sharing the last non-short tier
  // with short_answer ONLY when ALL short_answer questions fit in remaining horizontal width.
  const tierItems: QueuedItem[][] = [];
  for (let i = 0; i < nonShortItems.length; i += 4) {
    tierItems.push(nonShortItems.slice(i, i + 4));
  }

  let inlineShortAttached = false;
  if (shortClusterCount > 0 && tierItems.length > 0) {
    const lastTier = tierItems[tierItems.length - 1];
    const usedWidth =
      lastTier.length * OMR_CLUSTER_WIDTH + Math.max(0, lastTier.length - 1) * 28;
    const minNeededForAllShorts =
      shortClusterCount * shortDefaultWidth + shortClusterCount * shortMinGap;
    if (lastTier.length < 4 && usedWidth + minNeededForAllShorts <= availWidth) {
      const remainingForEach = Math.floor(
        (availWidth - usedWidth - (shortClusterCount + 1) * shortMinGap) / shortClusterCount,
      );
      const saW = Math.min(286, Math.max(shortDefaultWidth, remainingForEach));
      for (let s = 0; s < shortClusterCount; s++) {
        lastTier.push({ kind: 'short_answer', localIdx: s, width: saW });
      }
      inlineShortAttached = true;
    }
  }

  if (shortClusterCount > 0 && !inlineShortAttached) {
    // Dedicated full-width TLN tier(s), up to 6 single-question clusters per tier
    for (let s = 0; s < shortClusterCount; s += 6) {
      const countInRow = Math.min(6, shortClusterCount - s);
      const saW = countInRow >= 6 ? 244 : countInRow === 5 ? 280 : 288;
      const row: QueuedItem[] = [];
      for (let j = 0; j < countInRow; j++) {
        row.push({ kind: 'short_answer', localIdx: s + j, width: saW });
      }
      tierItems.push(row);
    }
  }

  if (tierItems.length === 0) {
    tierItems.push([]);
  }

  const tiers = Math.max(1, tierItems.length);
  const bubbleRadius = tiers <= 2 ? OMR_BUBBLE_RADIUS : tiers === 3 ? 18 : 16;

  interface TierVerticalSpec {
    topMarkerY: number;
    bottomMarkerY: number;
    rowPitch: number;
    vertPad: number;
    shortBubbleRadius: number;
    shortBoxHeight: number;
    shortRowPitch: number;
    shortSpecialExtraGap: number;
    shortHeaderGapFromMarker: number;
    shortBoxTopOffsetFromHeader: number;
    shortRow0GapFromBoxBottom: number;
  }

  let height = 1260;
  const tierSpecs: TierVerticalSpec[] = [];

  if (shortClusterCount === 0) {
    // Exact historical geometry for pure MCQ / TF sheets
    let rowPitch = 96;
    let tierTopYs = [138];
    let vertPad = 62;
    if (tiers === 2) {
      rowPitch = 68;
      height = 1794;
      tierTopYs = [132, 940];
      vertPad = 56;
    } else if (tiers === 3) {
      rowPitch = 51;
      height = 2036;
      tierTopYs = [108, 728, 1348];
      vertPad = 46;
    } else if (tiers >= 4) {
      rowPitch = 44;
      height = tiers === 4 ? 2420 : 2420 + (tiers - 4) * 572;
      tierTopYs = Array.from({ length: tiers }, (_, i) => 114 + i * 572);
      vertPad = 42;
    }

    for (let t = 0; t < tiers; t++) {
      const topMarkerY = tierTopYs[t];
      const bottomMarkerY = topMarkerY + 9 * rowPitch + 2 * vertPad;
      tierSpecs.push({
        topMarkerY,
        bottomMarkerY,
        rowPitch,
        vertPad,
        shortBubbleRadius: 19,
        shortBoxHeight: 40,
        shortRowPitch: 60,
        shortSpecialExtraGap: 10,
        shortHeaderGapFromMarker: 40,
        shortBoxTopOffsetFromHeader: 12,
        shortRow0GapFromBoxBottom: 40,
      });
    }
  } else if (tiers === 1) {
    height = 1260;
    const shortCountInTier = tierItems[0].filter((it) => it.kind === 'short_answer').length;
    tierSpecs.push({
      topMarkerY: 138,
      bottomMarkerY: 1126, // span 988
      rowPitch: 96,
      vertPad: 62,
      shortBubbleRadius: shortCountInTier >= 6 ? 20.5 : 21,
      shortBoxHeight: 46,
      shortRowPitch: 68,
      shortSpecialExtraGap: 14,
      shortHeaderGapFromMarker: 42,
      shortBoxTopOffsetFromHeader: 14,
      shortRow0GapFromBoxBottom: 46,
    });
  } else if (tiers === 2) {
    height = 1972; // 1972 / 1740 = 1.133 -> full width A4
    const t0HasShort = tierItems[0].some((it) => it.kind === 'short_answer');
    const t1HasShort = tierItems[1].some((it) => it.kind === 'short_answer');
    if (!t0HasShort && t1HasShort) {
      // Most common THPT mix (e.g. 18 MCQ + 4 Đ/S on Tier 0, 6 TLN on Tier 1)
      const shortCount1 = tierItems[1].filter((it) => it.kind === 'short_answer').length;
      tierSpecs.push({
        topMarkerY: 116,
        bottomMarkerY: 864,
        rowPitch: 72,
        vertPad: 50,
        shortBubbleRadius: 20,
        shortBoxHeight: 44,
        shortRowPitch: 62,
        shortSpecialExtraGap: 12,
        shortHeaderGapFromMarker: 40,
        shortBoxTopOffsetFromHeader: 12,
        shortRow0GapFromBoxBottom: 44,
      });
      tierSpecs.push({
        topMarkerY: 928,
        bottomMarkerY: 1852, // span 924
        rowPitch: 72,
        vertPad: 50,
        shortBubbleRadius: shortCount1 >= 6 ? 20 : 21,
        shortBoxHeight: 44,
        shortRowPitch: 62,
        shortSpecialExtraGap: 12,
        shortHeaderGapFromMarker: 42,
        shortBoxTopOffsetFromHeader: 12,
        shortRow0GapFromBoxBottom: 44,
      });
    } else {
      // Both tiers have short_answer (e.g. >6 TLN) or shared first tier
      const topYs = [110, 998];
      for (let t = 0; t < 2; t++) {
        const shortCountT = tierItems[t].filter((it) => it.kind === 'short_answer').length;
        tierSpecs.push({
          topMarkerY: topYs[t],
          bottomMarkerY: topYs[t] + 826,
          rowPitch: 76,
          vertPad: 71,
          shortBubbleRadius: shortCountT >= 6 ? 19.5 : 20,
          shortBoxHeight: 38,
          shortRowPitch: 56,
          shortSpecialExtraGap: 10,
          shortHeaderGapFromMarker: 38,
          shortBoxTopOffsetFromHeader: 12,
          shortRow0GapFromBoxBottom: 40,
        });
      }
    }
  } else {
    // tiers >= 3 with short_answer: keep tiers <= 3 inside 2056 height for 100% full-width A4
    const shortTierIndices = tierItems
      .map((row, idx) => (row.some((it) => it.kind === 'short_answer') ? idx : -1))
      .filter((idx) => idx >= 0);
    const nonShortTierCount = tiers - shortTierIndices.length;
    const tierGapY = 56;
    const topStartY = 104;

    if (tiers === 3) {
      height = 2056; // 2056 / 1740 = 1.1816 <= 1.20
      const totalSpanBudget = height - topStartY - 102 - (tiers - 1) * tierGapY;
      const nonShortHeight = 476; // rowPitch 44, vertPad 40
      const remainingForShort = Math.max(
        580 * shortTierIndices.length,
        totalSpanBudget - nonShortTierCount * nonShortHeight,
      );
      const shortTierHeight = Math.floor(remainingForShort / Math.max(1, shortTierIndices.length));
      const spaciousShort = shortTierHeight >= 740;

      let cursorY = topStartY;
      for (let t = 0; t < tiers; t++) {
        const hasShort = tierItems[t].some((it) => it.kind === 'short_answer');
        const hT = hasShort ? shortTierHeight : nonShortHeight;
        tierSpecs.push({
          topMarkerY: cursorY,
          bottomMarkerY: cursorY + hT,
          rowPitch: 44,
          vertPad: 40,
          shortBubbleRadius: spaciousShort ? 18 : 17.5,
          shortBoxHeight: spaciousShort ? 36 : 30,
          shortRowPitch: spaciousShort ? 52 : 42,
          shortSpecialExtraGap: spaciousShort ? 10 : 8,
          shortHeaderGapFromMarker: spaciousShort ? 36 : 32,
          shortBoxTopOffsetFromHeader: 10,
          shortRow0GapFromBoxBottom: spaciousShort ? 38 : 32,
        });
        cursorY += hT + tierGapY;
      }
    } else {
      const nonShortHeight = 476;
      const shortTierHeight = 660;
      let cursorY = 106;
      for (let t = 0; t < tiers; t++) {
        const hasShort = tierItems[t].some((it) => it.kind === 'short_answer');
        const hT = hasShort ? shortTierHeight : nonShortHeight;
        tierSpecs.push({
          topMarkerY: cursorY,
          bottomMarkerY: cursorY + hT,
          rowPitch: 44,
          vertPad: 40,
          shortBubbleRadius: 16.5,
          shortBoxHeight: 30,
          shortRowPitch: 43,
          shortSpecialExtraGap: 8,
          shortHeaderGapFromMarker: 34,
          shortBoxTopOffsetFromHeader: 10,
          shortRow0GapFromBoxBottom: 34,
        });
        cursorY += hT + tierGapY;
      }
      height = Math.max(2420, cursorY - tierGapY + 102);
    }
  }

  const outerMarginX = 46;
  const outerMarginY = 46;
  const outerMarkers: OmrMarkerQuad = {
    tl: { x: outerMarginX, y: outerMarginY },
    tr: { x: OMR_WIDTH - outerMarginX, y: outerMarginY },
    br: { x: OMR_WIDTH - outerMarginX, y: height - outerMarginY },
    bl: { x: outerMarginX, y: height - outerMarginY },
  };

  const clusters: OmrClusterSpec[] = [];
  const allMcqQuestions: OmrQuestionSpec[] = [];
  const allTfQuestions: OmrTrueFalseQuestionSpec[] = [];
  const allShortQuestions: OmrShortQuestionSpec[] = [];

  let globalClusterIdx = 0;

  for (let tierIdx = 0; tierIdx < tierItems.length; tierIdx++) {
    const rowItems = tierItems[tierIdx];
    const tSpec = tierSpecs[tierIdx];
    const topMarkerY = tSpec.topMarkerY;
    const bottomMarkerY = tSpec.bottomMarkerY;
    const firstRowY = topMarkerY + tSpec.vertPad;

    const totalItemWidths = rowItems.reduce((sum, it) => sum + it.width, 0);
    const gapCount = rowItems.length >= 4 ? rowItems.length - 1 : rowItems.length + 1;
    const clusterGap = Math.max(8, Math.round((availWidth - totalItemWidths) / gapCount));
    let cursorX = rowItems.length >= 4 ? clusterSideInset : clusterSideInset + clusterGap;

    for (let col = 0; col < rowItems.length; col++) {
      const item = rowItems[col];
      const cx0 = cursorX;
      const cw = item.width;
      cursorX += cw + clusterGap;
      const localHalf = OMR_LOCAL_MARKER_SIZE / 2;

      const markers: OmrMarkerQuad = {
        tl: { x: cx0 + localHalf, y: topMarkerY },
        tr: { x: cx0 + cw - localHalf, y: topMarkerY },
        br: { x: cx0 + cw - localHalf, y: bottomMarkerY },
        bl: { x: cx0 + localHalf, y: bottomMarkerY },
      };

      if (item.kind === 'mcq') {
        const mcqClusterLocalIdx = item.localIdx;
        const startQuestion = mcqClusterLocalIdx * 10 + 1;
        const endQuestion = Math.min(mcqCount, (mcqClusterLocalIdx + 1) * 10);

        const clusterQuestions: OmrQuestionSpec[] = [];
        for (let row = 0; row < 10; row++) {
          const qNum = startQuestion + row;
          if (qNum > mcqCount) break;
          const rowY = firstRowY + row * tSpec.rowPitch;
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
          width: cw,
          height: bottomMarkerY - topMarkerY + OMR_LOCAL_MARKER_SIZE,
          markers,
          markerSize: OMR_LOCAL_MARKER_SIZE,
          questions: clusterQuestions,
          tfQuestions: [],
          shortQuestions: [],
        });
      } else if (item.kind === 'true_false') {
        const tfClusterLocalIdx = item.localIdx;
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
          const tfRowStep = (9 * tSpec.rowPitch) / 10;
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
            const baseSlot = slot === 0 ? 0 : 5;
            const headerY = firstRowY + baseSlot * tSpec.rowPitch;
            const dividerY = slot === 0 ? firstRowY + 4.5 * tSpec.rowPitch : undefined;

            const subItems: OmrTrueFalseSubSpec[] = Array.from({ length: subCount }, (_, subIdx) => {
              const subLabel = OMR_TF_SUB_LABELS[subIdx] || String.fromCharCode(97 + subIdx);
              const subRowY = firstRowY + (baseSlot + 1 + subIdx) * tSpec.rowPitch;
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
          width: cw,
          height: bottomMarkerY - topMarkerY + OMR_LOCAL_MARKER_SIZE,
          markers,
          markerSize: OMR_LOCAL_MARKER_SIZE,
          questions: [],
          tfQuestions: clusterTfQuestions,
          shortQuestions: [],
        });
      } else {
        // 1 wide single-question TLN cluster with 4 independent corner markers
        const shortIdx = item.localIdx;
        const qNum = mcqCount + tfCount + shortIdx + 1;
        const colPitch = cw >= 274 ? 56 : 52;
        const startColLocalX = (cw - 3 * colPitch) / 2;
        const boxWidth = Math.min(42, colPitch - 10);

        const headerY = topMarkerY + tSpec.shortHeaderGapFromMarker;
        const boxTopY = headerY + tSpec.shortBoxTopOffsetFromHeader;
        const rowMinusY = boxTopY + tSpec.shortBoxHeight + tSpec.shortRow0GapFromBoxBottom;
        const rowCommaY = rowMinusY + tSpec.shortRowPitch;
        const rowDigit0Y = rowCommaY + tSpec.shortRowPitch + tSpec.shortSpecialExtraGap;
        const specialRowDividerY = (rowCommaY + rowDigit0Y) / 2;

        const columns = [0, 1, 2, 3].map((colIdx) => {
          const centerX = cx0 + startColLocalX + colIdx * colPitch;
          const boxX = centerX - boxWidth / 2;
          const bubbles: OmrShortBubbleSpec[] = [];

          // Row 0 ('-'): column 0 only
          if (colIdx === 0) {
            bubbles.push({
              rowIndex: 0,
              char: '-',
              cx: centerX,
              cy: rowMinusY,
              r: tSpec.shortBubbleRadius,
            });
          }

          // Row 1 (','): columns 1 and 2 only
          if (colIdx === 1 || colIdx === 2) {
            bubbles.push({
              rowIndex: 1,
              char: ',',
              cx: centerX,
              cy: rowCommaY,
              r: tSpec.shortBubbleRadius,
            });
          }

          // Rows 2..11 ('0'..'9'): all 4 columns
          for (let digit = 0; digit <= 9; digit++) {
            const rowIndex = digit + 2;
            const cy = rowDigit0Y + digit * tSpec.shortRowPitch;
            bubbles.push({
              rowIndex,
              char: String(digit),
              cx: centerX,
              cy,
              r: tSpec.shortBubbleRadius,
            });
          }

          return {
            colIndex: colIdx,
            centerX,
            boxX,
            boxY: boxTopY,
            boxWidth,
            boxHeight: tSpec.shortBoxHeight,
            bubbles,
          };
        }) as [OmrShortColumnSpec, OmrShortColumnSpec, OmrShortColumnSpec, OmrShortColumnSpec];

        const rowLabels = OMR_SHORT_ROW_LABELS.map((label, rIdx) => ({
          rowIndex: rIdx,
          label,
          y: rIdx === 0 ? rowMinusY : rIdx === 1 ? rowCommaY : rowDigit0Y + (rIdx - 2) * tSpec.shortRowPitch,
          xLeft: cx0 + 10,
        }));

        const shortSpec: OmrShortQuestionSpec = {
          questionNumber: qNum,
          clusterIndex: globalClusterIdx,
          slotInCluster: 0,
          headerX: cx0 + cw / 2,
          headerY,
          boxTopY,
          boxHeight: tSpec.shortBoxHeight,
          specialRowDividerY,
          columns,
          rowLabels,
        };
        allShortQuestions.push(shortSpec);

        clusters.push({
          clusterIndex: globalClusterIdx,
          kind: 'short_answer',
          tierIndex: tierIdx,
          colIndex: col,
          startQuestion: qNum,
          endQuestion: qNum,
          x: cx0,
          y: topMarkerY - localHalf,
          width: cw,
          height: bottomMarkerY - topMarkerY + OMR_LOCAL_MARKER_SIZE,
          markers,
          markerSize: OMR_LOCAL_MARKER_SIZE,
          questions: [],
          tfQuestions: [],
          shortQuestions: [shortSpec],
        });
      }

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
