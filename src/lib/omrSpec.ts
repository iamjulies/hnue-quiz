import { isEnglishQuizContext } from './ai';
import { getNormalizedShortAnswers, getQuestionType } from './scoring';
import type { Question, Quiz } from '../types/database';

export const OMR_MAX_QUESTIONS = 100;
export const OMR_MAX_MULTI_QUESTIONS = 40;
export const OMR_MAX_TF_QUESTIONS = 20;
export const OMR_MAX_SHORT_QUESTIONS = 16;
export const OMR_MAX_DROPDOWN_QUESTIONS = 16;
export const OMR_MULTI_MIN_OPTIONS = 4;
export const OMR_MULTI_MAX_OPTIONS = 6;
export const OMR_MULTI_OPTION_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
export const OMR_DROPDOWN_MIN_SUB_ITEMS = 2;
export const OMR_DROPDOWN_MAX_SUB_ITEMS = 6;
export const OMR_DROPDOWN_MAX_CHOICES = 9;
export const OMR_WIDTH = 2100;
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

export const OMR_SHORT_COL_OFFSET_XS = [61, 119, 177, 235] as const;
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
  isMultiSelect?: boolean;
  bubbles: [OmrBubbleSpec, OmrBubbleSpec, OmrBubbleSpec, OmrBubbleSpec];
}

export interface OmrMultiQuestionSpec {
  questionNumber: number; // 1-based matching printOrderedQuestions
  clusterIndex: number;
  rowInCluster: number; // 0..9
  numberX: number;
  numberY: number;
  optionCount: number; // 4..6 (A..D, A..E, A..F)
  bubbles: OmrBubbleSpec[];
}

export interface OmrDropdownSubSpec {
  subIndex: number; // 0..5
  label: string; // 'a'..'f'
  labelX: number;
  rowY: number;
  bubbles: OmrBubbleSpec[]; // 1..N (optionIndex 0..N-1, label '1'..'N')
}

export interface OmrDropdownQuestionSpec {
  questionNumber: number; // 1-based matching printOrderedQuestions
  clusterIndex: number;
  headerX: number;
  headerY: number;
  choiceCount: number;
  subItems: OmrDropdownSubSpec[];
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
  kind: 'mcq' | 'multi_select' | 'true_false' | 'short_answer' | 'dropdown_match';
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
  multiQuestions: OmrMultiQuestionSpec[];
  tfQuestions: OmrTrueFalseQuestionSpec[];
  shortQuestions: OmrShortQuestionSpec[];
  dropdownQuestions: OmrDropdownQuestionSpec[];
}

export interface OmrDropdownShapeSpec {
  subCount: number;
  choiceCount: number;
}

export type OmrLayoutInput =
  | number
  | {
      totalQuestions?: number;
      mcqCount?: number;
      multiCount?: number;
      tfCount?: number;
      shortCount?: number;
      dropdownCount?: number;
      multiOptionCounts?: number[];
      tfStatementCounts?: number[];
      multiSelectQuestionNumbers?: number[];
      dropdownSpecs?: OmrDropdownShapeSpec[];
    };

export interface OmrLayout {
  width: number;
  height: number;
  mcqCount: number;
  multiCount: number;
  tfCount: number;
  shortCount: number;
  dropdownCount: number;
  multiOptionCounts: number[];
  tfStatementCounts: number[];
  multiSelectQuestionNumbers: number[];
  dropdownSpecs: OmrDropdownShapeSpec[];
  tfSingleColumnMode: boolean;
  effectiveQuestions: number;
  tiers: number;
  outerMarkerSize: number;
  outerMarkers: OmrMarkerQuad;
  clusters: OmrClusterSpec[];
  questions: OmrQuestionSpec[];
  multiQuestions: OmrMultiQuestionSpec[];
  tfQuestions: OmrTrueFalseQuestionSpec[];
  shortQuestions: OmrShortQuestionSpec[];
  dropdownQuestions: OmrDropdownQuestionSpec[];
}

export interface OmrQrPayload {
  quizId: string;
  shareCode?: string;
  totalQuestions?: number;
  mcqCount?: number;
  multiCount?: number;
  tfCount?: number;
  shortCount?: number;
  dropdownCount?: number;
  multiOptionCounts?: number[];
  tfStatementCounts?: number[];
  multiSelectQuestionNumbers?: number[];
  dropdownSpecs?: OmrDropdownShapeSpec[];
  raw: string;
}

function getPublicOriginBase(): string {
  const originBase =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}${import.meta.env.BASE_URL}`
      : 'https://hnue-quiz.iamjulies.id.vn/';
  return originBase.endsWith('/') ? originBase : `${originBase}/`;
}

export function sanitizeMultiOptionCounts(
  rawCounts?: readonly (number | string)[] | null,
  expectedMultiCount?: number,
): number[] {
  const cleaned = Array.isArray(rawCounts)
    ? rawCounts
        .map((v) => Number(v))
        .filter((n) => Number.isFinite(n) && n >= 1)
        .map((n) => Math.max(OMR_MULTI_MIN_OPTIONS, Math.min(OMR_MULTI_MAX_OPTIONS, Math.round(n))))
    : [];

  if (expectedMultiCount === undefined) {
    return cleaned.slice(0, OMR_MAX_MULTI_QUESTIONS);
  }
  const target = Math.max(0, Math.min(OMR_MAX_MULTI_QUESTIONS, Math.floor(expectedMultiCount)));
  return Array.from({ length: target }, (_, idx) => cleaned[idx] ?? 4);
}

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

export function sanitizeMultiSelectQuestionNumbers(
  rawNums?: readonly (number | string)[] | null,
  maxQuestionNum?: number,
): number[] {
  if (!Array.isArray(rawNums)) return [];
  const cap = maxQuestionNum ?? OMR_MAX_QUESTIONS;
  const set = new Set<number>();
  for (const v of rawNums) {
    const n = Math.round(Number(v));
    if (Number.isFinite(n) && n >= 1 && n <= cap) {
      set.add(n);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

export function sanitizeDropdownSpecs(
  rawSpecs?: readonly Partial<OmrDropdownShapeSpec>[] | null,
  expectedCount?: number,
): OmrDropdownShapeSpec[] {
  const cleaned: OmrDropdownShapeSpec[] = Array.isArray(rawSpecs)
    ? rawSpecs
        .map((s) => ({
          subCount: Math.max(
            OMR_DROPDOWN_MIN_SUB_ITEMS,
            Math.min(OMR_DROPDOWN_MAX_SUB_ITEMS, Math.round(Number(s?.subCount ?? 3)) || 3),
          ),
          choiceCount: Math.max(
            2,
            Math.min(OMR_DROPDOWN_MAX_CHOICES, Math.round(Number(s?.choiceCount ?? 5)) || 5),
          ),
        }))
        .slice(0, OMR_MAX_DROPDOWN_QUESTIONS)
    : [];

  if (expectedCount === undefined) {
    return cleaned;
  }
  const target = Math.max(0, Math.min(OMR_MAX_DROPDOWN_QUESTIONS, Math.floor(expectedCount)));
  return Array.from({ length: target }, (_, idx) => cleaned[idx] ?? { subCount: 3, choiceCount: 5 });
}

function parseDropdownSpecsToken(raw: string | null | undefined): OmrDropdownShapeSpec[] | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const parts = raw
    .trim()
    .split(/[,\s]+/)
    .filter(Boolean);
  const specs: OmrDropdownShapeSpec[] = [];
  for (const p of parts) {
    const m = p.match(/^(\d+)x(\d+)$/i);
    if (!m) continue;
    specs.push({
      subCount: Number(m[1]),
      choiceCount: Number(m[2]),
    });
  }
  if (specs.length === 0) return undefined;
  return sanitizeDropdownSpecs(specs);
}

export function buildOmrQrPayload(params: {
  quizId: string;
  shareCode?: string | null;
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
}): string {
  const explicitMultiCounts = sanitizeMultiOptionCounts(params.multiOptionCounts, params.multiCount);
  const msq =
    params.multiCount !== undefined
      ? Math.max(0, Math.min(OMR_MAX_MULTI_QUESTIONS, Math.floor(params.multiCount)))
      : explicitMultiCounts.length;
  const explicitCounts = sanitizeTfStatementCounts(params.tfStatementCounts, params.tfCount);
  const tf =
    params.tfCount !== undefined
      ? Math.max(0, Math.min(OMR_MAX_TF_QUESTIONS, Math.floor(params.tfCount)))
      : explicitCounts.length;
  const sa =
    params.shortCount !== undefined
      ? Math.max(0, Math.min(OMR_MAX_SHORT_QUESTIONS, Math.floor(params.shortCount)))
      : 0;
  const dd =
    params.dropdownCount !== undefined
      ? Math.max(0, Math.min(OMR_MAX_DROPDOWN_QUESTIONS, Math.floor(params.dropdownCount)))
      : params.dropdownSpecs?.length ?? 0;
  const total = Math.max(1, Math.min(OMR_MAX_QUESTIONS, Math.floor(params.totalQuestions || 10)));
  const mcq =
    params.mcqCount !== undefined
      ? Math.max(0, Math.min(OMR_MAX_QUESTIONS, Math.floor(params.mcqCount)))
      : Math.max(0, total - msq - tf - sa - dd);
  const msNums = sanitizeMultiSelectQuestionNumbers(params.multiSelectQuestionNumbers, mcq);
  const ddSpecs = dd > 0 ? sanitizeDropdownSpecs(params.dropdownSpecs, dd) : [];
  const code = params.shareCode?.trim() || '';
  const query = new URLSearchParams({
    omr: '1',
    n: String(mcq + msq + tf + sa + dd),
  });
  if (msq > 0 || tf > 0 || sa > 0 || dd > 0) {
    query.set('m', String(mcq));
  }
  if (msq > 0) {
    query.set('msq', String(msq));
  }
  if (tf > 0) {
    query.set('tf', String(tf));
  }
  if (sa > 0) {
    query.set('sa', String(sa));
  }
  if (dd > 0) {
    query.set('dd', String(dd));
  }
  if (code) query.set('c', code);

  let queryStr = query.toString();
  if (msq > 0 && explicitMultiCounts.length === msq && explicitMultiCounts.some((c) => c !== 4)) {
    queryStr += `&mso=${explicitMultiCounts.join(',')}`;
  }
  if (tf > 0 && explicitCounts.length === tf && explicitCounts.some((count) => count !== 4)) {
    queryStr += `&tfc=${explicitCounts.join(',')}`;
  }
  if (msNums.length > 0) {
    queryStr += `&ms=${msNums.join(',')}`;
  }
  if (dd > 0 && ddSpecs.length === dd) {
    queryStr += `&dds=${ddSpecs.map((s) => `${s.subCount}x${s.choiceCount}`).join(',')}`;
  }
  return `${getPublicOriginBase()}quiz/${params.quizId}?${queryStr}`;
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
    const msqRaw = params.get('msq');
    const saRaw = params.get('sa');
    const ddRaw = params.get('dd');
    const nParsed = nRaw ? Number(nRaw) : NaN;
    const tfParsed = tfRaw ? Number(tfRaw) : NaN;
    const mParsed = mRaw ? Number(mRaw) : NaN;
    const msqParsed = msqRaw ? Number(msqRaw) : NaN;
    const saParsed = saRaw ? Number(saRaw) : NaN;
    const ddParsed = ddRaw ? Number(ddRaw) : NaN;
    const resolvedMsq = Number.isFinite(msqParsed) && msqParsed >= 0 ? msqParsed : undefined;
    const resolvedTf = Number.isFinite(tfParsed) && tfParsed >= 0 ? tfParsed : undefined;
    const resolvedSa = Number.isFinite(saParsed) && saParsed >= 0 ? saParsed : undefined;
    const resolvedDd = Number.isFinite(ddParsed) && ddParsed >= 0 ? ddParsed : undefined;
    const msoRaw = params.get('mso');
    const multiOptionCounts = msoRaw
      ? sanitizeMultiOptionCounts(msoRaw.split(/[,\-\s]+/).filter(Boolean), resolvedMsq)
      : undefined;
    const tfStatementCounts = parseTfStatementCountsToken(params.get('tfc'), resolvedTf);
    const msNums = params.get('ms')
      ? sanitizeMultiSelectQuestionNumbers(params.get('ms')!.split(','))
      : undefined;
    const ddSpecs = parseDropdownSpecsToken(params.get('dds'));
    return {
      quizId: hashQuizMatch[1],
      shareCode: params.get('c') || undefined,
      totalQuestions: Number.isFinite(nParsed) && nParsed > 0 ? nParsed : undefined,
      mcqCount: Number.isFinite(mParsed) && mParsed >= 0 ? mParsed : undefined,
      multiCount: resolvedMsq ?? multiOptionCounts?.length,
      tfCount: resolvedTf ?? tfStatementCounts?.length,
      shortCount: resolvedSa,
      dropdownCount: resolvedDd ?? ddSpecs?.length,
      multiOptionCounts: multiOptionCounts && multiOptionCounts.length > 0 ? multiOptionCounts : undefined,
      tfStatementCounts,
      multiSelectQuestionNumbers: msNums && msNums.length > 0 ? msNums : undefined,
      dropdownSpecs: ddSpecs,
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
  multiCount: number;
  tfCount: number;
  shortCount: number;
  dropdownCount: number;
  multiOptionCounts: number[];
  tfStatementCounts: number[];
  multiSelectQuestionNumbers: number[];
  dropdownSpecs: OmrDropdownShapeSpec[];
  tfSingleColumnMode: boolean;
} {
  if (typeof input === 'number') {
    return {
      mcqCount: Math.max(1, Math.min(OMR_MAX_QUESTIONS, Math.floor(input || 10))),
      multiCount: 0,
      tfCount: 0,
      shortCount: 0,
      dropdownCount: 0,
      multiOptionCounts: [],
      tfStatementCounts: [],
      multiSelectQuestionNumbers: [],
      dropdownSpecs: [],
      tfSingleColumnMode: false,
    };
  }
  const hasExplicitMultiOptionCounts =
    Array.isArray(input.multiOptionCounts) && input.multiOptionCounts.length > 0;
  const rawMulti =
    input.multiCount !== undefined
      ? Math.max(0, Math.min(OMR_MAX_MULTI_QUESTIONS, Math.floor(input.multiCount)))
      : hasExplicitMultiOptionCounts
        ? Math.min(OMR_MAX_MULTI_QUESTIONS, input.multiOptionCounts!.length)
        : 0;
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
  const rawDropdown =
    input.dropdownCount !== undefined
      ? Math.max(0, Math.min(OMR_MAX_DROPDOWN_QUESTIONS, Math.floor(input.dropdownCount)))
      : Array.isArray(input.dropdownSpecs)
        ? Math.min(OMR_MAX_DROPDOWN_QUESTIONS, input.dropdownSpecs.length)
        : 0;
  const multiOptionCounts =
    rawMulti > 0 ? sanitizeMultiOptionCounts(input.multiOptionCounts, rawMulti) : [];
  const tfStatementCounts =
    rawTf > 0 ? sanitizeTfStatementCounts(input.tfStatementCounts, rawTf) : [];
  const dropdownSpecs =
    rawDropdown > 0 ? sanitizeDropdownSpecs(input.dropdownSpecs, rawDropdown) : [];
  const tfSingleColumnMode = tfStatementCounts.some((c) => c > 4);

  if (input.mcqCount !== undefined) {
    const rawMcq = Math.max(
      0,
      Math.min(OMR_MAX_QUESTIONS - rawMulti - rawTf - rawShort - rawDropdown, Math.floor(input.mcqCount)),
    );
    if (rawMcq === 0 && rawMulti === 0 && rawTf === 0 && rawShort === 0 && rawDropdown === 0) {
      return {
        mcqCount: 10,
        multiCount: 0,
        tfCount: 0,
        shortCount: 0,
        dropdownCount: 0,
        multiOptionCounts: [],
        tfStatementCounts: [],
        multiSelectQuestionNumbers: [],
        dropdownSpecs: [],
        tfSingleColumnMode: false,
      };
    }
    return {
      mcqCount: rawMcq,
      multiCount: rawMulti,
      tfCount: rawTf,
      shortCount: rawShort,
      dropdownCount: rawDropdown,
      multiOptionCounts,
      tfStatementCounts,
      multiSelectQuestionNumbers: sanitizeMultiSelectQuestionNumbers(
        input.multiSelectQuestionNumbers,
        rawMcq,
      ),
      dropdownSpecs,
      tfSingleColumnMode,
    };
  }
  const total = Math.max(1, Math.min(OMR_MAX_QUESTIONS, Math.floor(input.totalQuestions || 10)));
  const mcqCount = Math.max(0, total - rawMulti - rawTf - rawShort - rawDropdown);
  return {
    mcqCount,
    multiCount: rawMulti,
    tfCount: rawTf,
    shortCount: rawShort,
    dropdownCount: rawDropdown,
    multiOptionCounts,
    tfStatementCounts,
    multiSelectQuestionNumbers: sanitizeMultiSelectQuestionNumbers(
      input.multiSelectQuestionNumbers,
      mcqCount,
    ),
    dropdownSpecs,
    tfSingleColumnMode,
  };
}

/**
 * Computes exact normalized template coordinates for a wide-format OMR sheet (OMR_WIDTH = 2100):
 * - 4 large outer corner markers positioned near the sheet edges (outerMargin = 42)
 * - Part I (MCQ) & Part II (Đ/S): up to 5 clusters per tier (356px wide, 32px gap), up to 100 MCQ in 2 tiers
 * - Part III (Short Answer / TLN): 1 question per cluster with 4 corner markers, up to 8 clusters per tier
 *   using 12 rows per MoET 2025 ('-' col 0, ',' cols 1–2, digits '0'–'9' across all 4 cols)
 */
export function computeOmrLayout(input: OmrLayoutInput): OmrLayout {
  const {
    mcqCount,
    multiCount,
    tfCount,
    shortCount,
    dropdownCount,
    multiOptionCounts,
    tfStatementCounts,
    multiSelectQuestionNumbers,
    dropdownSpecs,
    tfSingleColumnMode,
  } = resolveLayoutCounts(input);
  const multiSelectSet = new Set(multiSelectQuestionNumbers);
  const effectiveQuestions = mcqCount + multiCount + tfCount + shortCount + dropdownCount;

  const mcqClusterCount = mcqCount > 0 ? Math.ceil(mcqCount / 10) : 0;
  const multiClusterCount = multiCount > 0 ? Math.ceil(multiCount / 10) : 0;
  const tfClusterCount = tfCount > 0 ? (tfSingleColumnMode ? tfCount : Math.ceil(tfCount / 2)) : 0;
  const shortClusterCount = shortCount > 0 ? shortCount : 0; // 1 wide cluster per TLN question
  const dropdownClusterCount = dropdownCount > 0 ? dropdownCount : 0;

  const outerMarginX = 42;
  const outerMarginY = 42;
  const clusterSideInset = 96; // [96 .. 2004] => availWidth = 1908 (5*356 + 4*32 = 1908)
  const availWidth = OMR_WIDTH - clusterSideInset * 2;
  const shortMinWidth = 226;
  const shortMinGap = 14;

  const getShortClusterWidth = (countInRow: number): number => {
    if (countInRow >= 8) return 226;
    if (countInRow === 7) return 256;
    if (countInRow === 6) return 296;
    return 300;
  };

  type QueuedItem =
    | { kind: 'mcq'; localIdx: number; width: number }
    | { kind: 'multi_select'; localIdx: number; width: number }
    | { kind: 'true_false'; localIdx: number; width: number }
    | { kind: 'short_answer'; localIdx: number; width: number }
    | { kind: 'dropdown_match'; localIdx: number; width: number };

  const nonShortItems: Array<Exclude<QueuedItem, { kind: 'short_answer' }>> = [];
  for (let i = 0; i < mcqClusterCount; i++) {
    nonShortItems.push({ kind: 'mcq', localIdx: i, width: OMR_CLUSTER_WIDTH });
  }
  for (let i = 0; i < multiClusterCount; i++) {
    nonShortItems.push({ kind: 'multi_select', localIdx: i, width: OMR_CLUSTER_WIDTH });
  }
  for (let i = 0; i < tfClusterCount; i++) {
    nonShortItems.push({ kind: 'true_false', localIdx: i, width: OMR_CLUSTER_WIDTH });
  }

  // Group MCQ & Đ/S at up to 5 clusters per tier; attach short_answer inline ONLY if all fit cleanly
  const tierItems: QueuedItem[][] = [];
  for (let i = 0; i < nonShortItems.length; i += 5) {
    tierItems.push(nonShortItems.slice(i, i + 5));
  }

  let inlineShortAttached = false;
  if (shortClusterCount > 0 && tierItems.length > 0) {
    const lastTier = tierItems[tierItems.length - 1];
    const usedWidth =
      lastTier.length * OMR_CLUSTER_WIDTH + Math.max(0, lastTier.length - 1) * OMR_CLUSTER_GAP;
    const minNeededForAllShorts =
      shortClusterCount * shortMinWidth + shortClusterCount * shortMinGap;
    if (lastTier.length < 5 && usedWidth + minNeededForAllShorts <= availWidth) {
      const remainingForEach = Math.floor(
        (availWidth - usedWidth - (shortClusterCount + 1) * shortMinGap) / shortClusterCount,
      );
      const saW = Math.min(300, Math.max(shortMinWidth, remainingForEach));
      for (let s = 0; s < shortClusterCount; s++) {
        lastTier.push({ kind: 'short_answer', localIdx: s, width: saW });
      }
      inlineShortAttached = true;
    }
  }

  if (shortClusterCount > 0 && !inlineShortAttached) {
    // Dedicated full-width TLN tier(s), up to 8 single-question clusters per tier
    for (let s = 0; s < shortClusterCount; s += 8) {
      const countInRow = Math.min(8, shortClusterCount - s);
      const saW = getShortClusterWidth(countInRow);
      const row: QueuedItem[] = [];
      for (let j = 0; j < countInRow; j++) {
        row.push({ kind: 'short_answer', localIdx: s + j, width: saW });
      }
      tierItems.push(row);
    }
  }

  if (dropdownClusterCount > 0) {
    for (let d = 0; d < dropdownClusterCount; d += 5) {
      const countInRow = Math.min(5, dropdownClusterCount - d);
      const row: QueuedItem[] = [];
      for (let j = 0; j < countInRow; j++) {
        row.push({ kind: 'dropdown_match', localIdx: d + j, width: OMR_CLUSTER_WIDTH });
      }
      tierItems.push(row);
    }
  }

  if (tierItems.length === 0) {
    tierItems.push([]);
  }

  const tiers = Math.max(1, tierItems.length);
  const bubbleRadius = tiers <= 2 ? OMR_BUBBLE_RADIUS : tiers === 3 ? 21 : 18;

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

  const getTierShortRadius = (saWidth: number, tierBucket: 1 | 2 | 3 | 4): number => {
    if (saWidth <= 236) {
      return tierBucket <= 2 ? 19 : tierBucket === 3 ? 18 : 16.5;
    }
    if (saWidth <= 270) {
      return tierBucket <= 2 ? 20 : tierBucket === 3 ? 18.5 : 17;
    }
    return tierBucket <= 2 ? 21 : tierBucket === 3 ? 19 : 17.5;
  };

  let height = 1260;
  const tierSpecs: TierVerticalSpec[] = [];

  if (shortClusterCount === 0) {
    let rowPitch = 100;
    let tierTopYs = [128];
    let vertPad = 52;
    if (tiers === 2) {
      rowPitch = 74;
      height = 1860;
      tierTopYs = [104, 964];
      vertPad = 48;
    } else if (tiers === 3) {
      rowPitch = 60;
      height = 2280;
      tierTopYs = [100, 794, 1488];
      vertPad = 48;
    } else if (tiers >= 4) {
      rowPitch = 48;
      const tH = 9 * rowPitch + 2 * 44; // 520
      tierTopYs = Array.from({ length: tiers }, (_, i) => 100 + i * (tH + 56));
      vertPad = 44;
      height = Math.max(2480, tierTopYs[tiers - 1] + tH + 100);
    }

    for (let t = 0; t < tiers; t++) {
      const topMarkerY = tierTopYs[t];
      const bottomMarkerY = topMarkerY + 9 * rowPitch + 2 * vertPad;
      tierSpecs.push({
        topMarkerY,
        bottomMarkerY,
        rowPitch,
        vertPad,
        shortBubbleRadius: 20,
        shortBoxHeight: 42,
        shortRowPitch: 62,
        shortSpecialExtraGap: 10,
        shortHeaderGapFromMarker: 40,
        shortBoxTopOffsetFromHeader: 12,
        shortRow0GapFromBoxBottom: 42,
      });
    }
  } else if (tiers === 1) {
    height = 1280;
    const firstSa = tierItems[0].find((it) => it.kind === 'short_answer');
    const r = getTierShortRadius(firstSa?.width ?? 296, 1);
    tierSpecs.push({
      topMarkerY: 124,
      bottomMarkerY: 1156, // span 1032
      rowPitch: 98,
      vertPad: 52,
      shortBubbleRadius: r,
      shortBoxHeight: 46,
      shortRowPitch: 70,
      shortSpecialExtraGap: 14,
      shortHeaderGapFromMarker: 44,
      shortBoxTopOffsetFromHeader: 14,
      shortRow0GapFromBoxBottom: 46,
    });
  } else if (tiers === 2) {
    height = 2060; // 2060 / 2100 = 0.981 -> full A4 width
    const t0HasShort = tierItems[0].some((it) => it.kind === 'short_answer');
    const t1HasShort = tierItems[1].some((it) => it.kind === 'short_answer');
    if (!t0HasShort && t1HasShort) {
      // Standard mix (e.g. 18 MCQ + 4 Đ/S on Tier 0, 6–8 TLN on Tier 1)
      const firstSa1 = tierItems[1].find((it) => it.kind === 'short_answer');
      const r1 = getTierShortRadius(firstSa1?.width ?? 296, 2);
      tierSpecs.push({
        topMarkerY: 104,
        bottomMarkerY: 884, // 780
        rowPitch: 76,
        vertPad: 48,
        shortBubbleRadius: r1,
        shortBoxHeight: 46,
        shortRowPitch: 68,
        shortSpecialExtraGap: 12,
        shortHeaderGapFromMarker: 42,
        shortBoxTopOffsetFromHeader: 12,
        shortRow0GapFromBoxBottom: 44,
      });
      tierSpecs.push({
        topMarkerY: 946,
        bottomMarkerY: 1940, // 994
        rowPitch: 76,
        vertPad: 48,
        shortBubbleRadius: r1,
        shortBoxHeight: 46,
        shortRowPitch: 68,
        shortSpecialExtraGap: 12,
        shortHeaderGapFromMarker: 42,
        shortBoxTopOffsetFromHeader: 12,
        shortRow0GapFromBoxBottom: 44,
      });
    } else {
      const topYs = [104, 1054];
      for (let t = 0; t < 2; t++) {
        const firstSaT = tierItems[t].find((it) => it.kind === 'short_answer');
        const rT = getTierShortRadius(firstSaT?.width ?? 296, 2);
        tierSpecs.push({
          topMarkerY: topYs[t],
          bottomMarkerY: topYs[t] + 890,
          rowPitch: 86,
          vertPad: 58,
          shortBubbleRadius: rT,
          shortBoxHeight: 42,
          shortRowPitch: 60,
          shortSpecialExtraGap: 10,
          shortHeaderGapFromMarker: 40,
          shortBoxTopOffsetFromHeader: 12,
          shortRow0GapFromBoxBottom: 40,
        });
      }
    }
  } else {
    const shortTierIndices = tierItems
      .map((row, idx) => (row.some((it) => it.kind === 'short_answer') ? idx : -1))
      .filter((idx) => idx >= 0);
    const nonShortTierCount = tiers - shortTierIndices.length;
    const tierGapY = 56;
    const topStartY = 100;

    if (tiers === 3) {
      height = 2280; // 2280 / 2100 = 1.086 <= 1.23
      const totalSpanBudget = height - topStartY - 100 - (tiers - 1) * tierGapY; // 1968
      const nonShortHeight = 560; // rowPitch 52, vertPad 46
      const remainingForShort = Math.max(
        640 * shortTierIndices.length,
        totalSpanBudget - nonShortTierCount * nonShortHeight,
      );
      const shortTierHeight = Math.floor(remainingForShort / Math.max(1, shortTierIndices.length));
      const spaciousShort = shortTierHeight >= 800;

      let cursorY = topStartY;
      for (let t = 0; t < tiers; t++) {
        const hasShort = tierItems[t].some((it) => it.kind === 'short_answer');
        const firstSaT = tierItems[t].find((it) => it.kind === 'short_answer');
        const rT = getTierShortRadius(firstSaT?.width ?? 296, 3);
        const hT = hasShort ? shortTierHeight : nonShortHeight;
        tierSpecs.push({
          topMarkerY: cursorY,
          bottomMarkerY: cursorY + hT,
          rowPitch: 52,
          vertPad: 46,
          shortBubbleRadius: spaciousShort ? rT : Math.min(18, rT),
          shortBoxHeight: spaciousShort ? 40 : 32,
          shortRowPitch: spaciousShort ? 58 : 45,
          shortSpecialExtraGap: spaciousShort ? 10 : 8,
          shortHeaderGapFromMarker: spaciousShort ? 38 : 34,
          shortBoxTopOffsetFromHeader: 10,
          shortRow0GapFromBoxBottom: spaciousShort ? 38 : 32,
        });
        cursorY += hT + tierGapY;
      }
    } else {
      const nonShortHeight = 520;
      const shortTierHeight = 710;
      let cursorY = 100;
      for (let t = 0; t < tiers; t++) {
        const hasShort = tierItems[t].some((it) => it.kind === 'short_answer');
        const firstSaT = tierItems[t].find((it) => it.kind === 'short_answer');
        const rT = getTierShortRadius(firstSaT?.width ?? 296, 4);
        const hT = hasShort ? shortTierHeight : nonShortHeight;
        tierSpecs.push({
          topMarkerY: cursorY,
          bottomMarkerY: cursorY + hT,
          rowPitch: 48,
          vertPad: 44,
          shortBubbleRadius: rT,
          shortBoxHeight: 32,
          shortRowPitch: 46,
          shortSpecialExtraGap: 8,
          shortHeaderGapFromMarker: 34,
          shortBoxTopOffsetFromHeader: 10,
          shortRow0GapFromBoxBottom: 34,
        });
        cursorY += hT + tierGapY;
      }
      height = Math.max(2560, cursorY - tierGapY + 120);
    }
  }

  const outerMarkers: OmrMarkerQuad = {
    tl: { x: outerMarginX, y: outerMarginY },
    tr: { x: OMR_WIDTH - outerMarginX, y: outerMarginY },
    br: { x: OMR_WIDTH - outerMarginX, y: height - outerMarginY },
    bl: { x: outerMarginX, y: height - outerMarginY },
  };

  const clusters: OmrClusterSpec[] = [];
  const allMcqQuestions: OmrQuestionSpec[] = [];
  const allMultiQuestions: OmrMultiQuestionSpec[] = [];
  const allTfQuestions: OmrTrueFalseQuestionSpec[] = [];
  const allShortQuestions: OmrShortQuestionSpec[] = [];
  const allDropdownQuestions: OmrDropdownQuestionSpec[] = [];

  let globalClusterIdx = 0;

  for (let tierIdx = 0; tierIdx < tierItems.length; tierIdx++) {
    const rowItems = tierItems[tierIdx];
    const tSpec = tierSpecs[tierIdx];
    const topMarkerY = tSpec.topMarkerY;
    const bottomMarkerY = tSpec.bottomMarkerY;
    const firstRowY = topMarkerY + tSpec.vertPad;

    const totalItemWidths = rowItems.reduce((sum, it) => sum + it.width, 0);
    const hasShortInRow = rowItems.some((it) => it.kind === 'short_answer');
    const isFullNonShortRow = !hasShortInRow && rowItems.length >= 5;
    const gapCount = isFullNonShortRow || (hasShortInRow && rowItems.length >= 6)
      ? rowItems.length - 1
      : rowItems.length + 1;
    const clusterGap = Math.max(8, Math.round((availWidth - totalItemWidths) / gapCount));
    let cursorX =
      isFullNonShortRow || (hasShortInRow && rowItems.length >= 6)
        ? clusterSideInset
        : clusterSideInset + clusterGap;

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
            ...(multiSelectSet.has(qNum) ? { isMultiSelect: true } : {}),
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
          multiQuestions: [],
          tfQuestions: [],
          shortQuestions: [],
          dropdownQuestions: [],
        });
      } else if (item.kind === 'multi_select') {
        const multiClusterLocalIdx = item.localIdx;
        const startLocal = multiClusterLocalIdx * 10;
        const startQuestion = mcqCount + startLocal + 1;
        const endQuestion = mcqCount + Math.min(multiCount, startLocal + 10);

        const clusterMultiQuestions: OmrMultiQuestionSpec[] = [];
        const multiHeaderOffset = 14;
        const multiStepY = tSpec.rowPitch > 50 ? tSpec.rowPitch - 1.5 : tSpec.rowPitch - 1;
        for (let row = 0; row < 10; row++) {
          const multiLocalIdx = startLocal + row;
          if (multiLocalIdx >= multiCount) break;
          const qNum = mcqCount + multiLocalIdx + 1;
          const optCount = Math.max(
            OMR_MULTI_MIN_OPTIONS,
            Math.min(OMR_MULTI_MAX_OPTIONS, multiOptionCounts[multiLocalIdx] ?? 4),
          );
          const rowY = Math.round(firstRowY + multiHeaderOffset + row * multiStepY);
          const startBubbleX = cx0 + 96;
          const endBubbleX = optCount <= 4 ? cx0 + 298 : cx0 + cw - 30;
          const stepX = optCount > 1 ? (endBubbleX - startBubbleX) / (optCount - 1) : 0;
          const multiBubbleR = optCount >= 6 ? Math.min(17, bubbleRadius) : optCount === 5 ? Math.min(19, bubbleRadius) : bubbleRadius;
          const bubbles: OmrBubbleSpec[] = Array.from({ length: optCount }, (_, optIdx) => ({
            optionIndex: optIdx,
            label: OMR_MULTI_OPTION_LABELS[optIdx] || String.fromCharCode(65 + optIdx),
            cx: Math.round(startBubbleX + optIdx * stepX),
            cy: rowY,
            r: multiBubbleR,
          }));

          const mSpec: OmrMultiQuestionSpec = {
            questionNumber: qNum,
            clusterIndex: globalClusterIdx,
            rowInCluster: row,
            numberX: cx0 + 50,
            numberY: rowY,
            optionCount: optCount,
            bubbles,
          };
          clusterMultiQuestions.push(mSpec);
          allMultiQuestions.push(mSpec);
        }

        clusters.push({
          clusterIndex: globalClusterIdx,
          kind: 'multi_select',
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
          multiQuestions: clusterMultiQuestions,
          tfQuestions: [],
          shortQuestions: [],
          dropdownQuestions: [],
        });
      } else if (item.kind === 'true_false') {
        const tfClusterLocalIdx = item.localIdx;
        let startQuestion: number;
        let endQuestion: number;
        const clusterTfQuestions: OmrTrueFalseQuestionSpec[] = [];

        if (tfSingleColumnMode) {
          const tfIdx = tfClusterLocalIdx;
          const qNum = mcqCount + multiCount + tfIdx + 1;
          startQuestion = qNum;
          endQuestion = qNum;

          const subCount = Math.max(
            OMR_TF_MIN_SUB_ITEMS,
            Math.min(OMR_TF_MAX_SUB_ITEMS, tfStatementCounts[tfIdx] ?? 4),
          );
          const tfRowStep = (9 * tSpec.rowPitch) / 9.75;
          const headerY = firstRowY - 0.1 * tfRowStep;
          const dividerY = subCount > 5 ? firstRowY + 5.15 * tfRowStep : undefined;

          const subItems: OmrTrueFalseSubSpec[] = Array.from({ length: subCount }, (_, subIdx) => {
            const subLabel = OMR_TF_SUB_LABELS[subIdx] || String.fromCharCode(97 + subIdx);
            const subRowY = firstRowY + (0.65 + subIdx) * tfRowStep;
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
          startQuestion = mcqCount + multiCount + tfStartLocal + 1;
          endQuestion = mcqCount + multiCount + Math.min(tfCount, tfStartLocal + 2);

          for (let slot = 0; slot < 2; slot++) {
            const tfIdx = tfStartLocal + slot;
            if (tfIdx >= tfCount) break;
            const qNum = mcqCount + multiCount + tfIdx + 1;
            const subCount = Math.max(
              OMR_TF_MIN_SUB_ITEMS,
              Math.min(4, tfStatementCounts[tfIdx] ?? 4),
            );
            const subStep = tSpec.rowPitch * 0.9;
            const headerY =
              slot === 0 ? firstRowY - tSpec.rowPitch * 0.12 : firstRowY + tSpec.rowPitch * 4.75;
            const firstSubY =
              slot === 0 ? firstRowY + tSpec.rowPitch * 0.55 : firstRowY + tSpec.rowPitch * 5.4;
            const dividerY = slot === 0 ? firstRowY + tSpec.rowPitch * 4.05 : undefined;

            const subItems: OmrTrueFalseSubSpec[] = Array.from({ length: subCount }, (_, subIdx) => {
              const subLabel = OMR_TF_SUB_LABELS[subIdx] || String.fromCharCode(97 + subIdx);
              const subRowY = firstSubY + subIdx * subStep;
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
          multiQuestions: [],
          tfQuestions: clusterTfQuestions,
          shortQuestions: [],
          dropdownQuestions: [],
        });
      } else if (item.kind === 'dropdown_match') {
        const ddIdx = item.localIdx;
        const qNum = mcqCount + multiCount + tfCount + shortCount + ddIdx + 1;
        const ddShape = dropdownSpecs[ddIdx] ?? { subCount: 3, choiceCount: 5 };
        const subCount = ddShape.subCount;
        const choiceCount = ddShape.choiceCount;
        const headerY = topMarkerY + 34;
        const colHeaderY = headerY + 34;
        const startBubbleY = colHeaderY + 36;
        const endBubbleY = bottomMarkerY - 58;
        const availY = Math.max(180, endBubbleY - startBubbleY);
        const stepY = choiceCount > 1 ? Math.min(72, availY / (choiceCount - 1)) : 0;
        const padX = subCount >= 6 ? 40 : subCount === 5 ? 46 : 56;
        const startColX = cx0 + padX;
        const endColX = cx0 + cw - padX;
        const stepX = subCount > 1 ? (endColX - startColX) / (subCount - 1) : 0;
        const maxVertR = choiceCount > 1 ? Math.floor(stepY * 0.4) : 20;
        const maxHorizR = subCount > 1 ? Math.floor(stepX * 0.4) : 20;
        const ddBubbleR = Math.max(15, Math.min(20, bubbleRadius, maxVertR, maxHorizR));
        const centerSingleColX = cx0 + cw / 2;

        const subItems: OmrDropdownSubSpec[] = Array.from({ length: subCount }, (_, subIdx) => {
          const colCenterX = Math.round(
            subCount === 1 ? centerSingleColX : startColX + subIdx * stepX,
          );
          const bubbles: OmrBubbleSpec[] = Array.from({ length: choiceCount }, (_, cIdx) => ({
            optionIndex: cIdx,
            label: String(cIdx + 1),
            cx: colCenterX,
            cy: Math.round(startBubbleY + cIdx * stepY),
            r: ddBubbleR,
          }));
          return {
            subIndex: subIdx,
            label: OMR_TF_SUB_LABELS[subIdx] || String.fromCharCode(97 + subIdx),
            labelX: colCenterX,
            rowY: colHeaderY,
            bubbles,
          };
        });

        const ddSpec: OmrDropdownQuestionSpec = {
          questionNumber: qNum,
          clusterIndex: globalClusterIdx,
          headerX: cx0 + cw / 2,
          headerY,
          choiceCount,
          subItems,
        };
        allDropdownQuestions.push(ddSpec);

        clusters.push({
          clusterIndex: globalClusterIdx,
          kind: 'dropdown_match',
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
          multiQuestions: [],
          tfQuestions: [],
          shortQuestions: [],
          dropdownQuestions: [ddSpec],
        });
      } else {
        // 1 wide single-question TLN cluster with 4 independent corner markers
        const shortIdx = item.localIdx;
        const qNum = mcqCount + multiCount + tfCount + shortIdx + 1;
        const colPitch = cw >= 285 ? 58 : cw >= 250 ? 52 : 48;
        const startColLocalX = (cw - 3 * colPitch) / 2;
        const boxWidth = Math.min(44, colPitch - 8);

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
          multiQuestions: [],
          tfQuestions: [],
          shortQuestions: [shortSpec],
          dropdownQuestions: [],
        });
      }

      globalClusterIdx++;
    }
  }

  return {
    width: OMR_WIDTH,
    height,
    mcqCount,
    multiCount,
    tfCount,
    shortCount,
    dropdownCount,
    multiOptionCounts,
    tfStatementCounts,
    multiSelectQuestionNumbers,
    dropdownSpecs,
    tfSingleColumnMode,
    effectiveQuestions,
    tiers,
    outerMarkerSize: OMR_OUTER_MARKER_SIZE,
    outerMarkers,
    clusters,
    questions: allMcqQuestions,
    multiQuestions: allMultiQuestions,
    tfQuestions: allTfQuestions,
    shortQuestions: allShortQuestions,
    dropdownQuestions: allDropdownQuestions,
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
  multiClusterPrefix: string;
  tfClusterPrefix: string;
  shortClusterPrefix: string;
  dropdownClusterPrefix: string;
  multiSelectTag: string;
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

export function getOmrSheetStrings(
  isEnglish: boolean,
  options?: { isThpt?: boolean; isEnglishTrack?: boolean },
): OmrSheetStrings {
  const isThpt = Boolean(options?.isThpt);
  const isEnglishTrack = !isThpt && Boolean(options?.isEnglishTrack);
  const brandName = isThpt ? 'THPT Quiz' : isEnglishTrack ? 'Eng Quiz' : 'HNUE Quiz';
  const brandUpper = isThpt ? 'THPT QUIZ' : isEnglishTrack ? 'ENG QUIZ' : 'HNUE QUIZ';

  if (isEnglish) {
    return {
      sheetTitle: 'MULTIPLE CHOICE ANSWER SHEET',
      universityName: `${brandUpper} • COMMUNITY PRACTICE`,
      courseLabel: isThpt ? 'Subject' : isEnglishTrack ? 'Certificate' : 'Course',
      examCodeLabel: 'Exam Code',
      questionsLabel: 'Questions',
      questionsUnit: 'items',
      durationLabel: 'Time',
      durationUnit: 'mins',
      fullNameLabel: 'Full Name',
      classFacultyLabel: isThpt ? 'Class / School' : isEnglishTrack ? 'Target / Group' : 'Class / Faculty',
      scoreLabel: 'Score',
      instructionsLabel: 'Instructions',
      instructionsBody:
        'Use a dark pencil or black/blue pen to shade one full circle per item (A–D or T/F for statements a–d). Keep corner squares, cluster markers, and QR code clean.',
      sampleRight: 'Correct',
      sampleWrong: 'Avoid',
      scanToGrade: 'SCAN TO GRADE',
      clusterPrefix: 'Q',
      multiClusterPrefix: 'Multi',
      tfClusterPrefix: 'T/F',
      shortClusterPrefix: 'SA',
      dropdownClusterPrefix: 'Match',
      multiSelectTag: '(multi)',
      tfBubbleLabels: ['T', 'F'],
      footerNote: `${brandName} OMR Sheet — Scan the sheet directly in ${brandName} (Camera or Photo Upload) for instant automated grading.`,
    };
  }

  return {
    sheetTitle: 'PHIẾU TRẢ LỜI TRẮC NGHIỆM',
    universityName: isThpt
      ? 'THPT QUIZ • ÔN THI THPT QUỐC GIA'
      : isEnglishTrack
        ? 'ENG QUIZ • ÔN THI TIẾNG ANH QUỐC TẾ'
        : 'HNUE QUIZ • ÔN THI CỘNG ĐỒNG',
    courseLabel: isThpt ? 'Môn học' : isEnglishTrack ? 'Chứng chỉ' : 'Học phần',
    examCodeLabel: 'Mã đề',
    questionsLabel: 'Số câu',
    questionsUnit: 'câu',
    durationLabel: 'Thời gian',
    durationUnit: 'phút',
    fullNameLabel: 'Họ và tên',
    classFacultyLabel: isThpt ? 'Lớp / Trường' : isEnglishTrack ? 'Mục tiêu / Nhóm' : 'Lớp / Khoa',
    scoreLabel: 'Điểm',
    instructionsLabel: 'Hướng dẫn tô',
    instructionsBody:
      'Dùng bút chì đậm hoặc bút mực xanh/đen tô kín 1 ô tròn duy nhất cho mỗi câu, từng ý Đ/S hoặc từng cột trả lời ngắn. Không làm rách, gập nếp hoặc vẽ đè lên 4 ô vuông góc, ô định vị và mã QR.',
    sampleRight: 'Tô đúng',
    sampleWrong: 'Tô sai',
    scanToGrade: 'QUÉT ĐỂ CHẤM ĐIỂM',
    clusterPrefix: 'Câu',
    multiClusterPrefix: 'Nhiều ĐA',
    tfClusterPrefix: 'Đ/S',
    shortClusterPrefix: 'TLN',
    dropdownClusterPrefix: 'Ghép',
    multiSelectTag: '(tô nhiều)',
    tfBubbleLabels: ['Đ', 'S'],
    footerNote: `Phiếu OMR ${brandName} — Quét trực tiếp bằng camera hoặc tải ảnh lên ${brandName} để chấm điểm tức thì.`,
  };
}
