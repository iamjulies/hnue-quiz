import { isEnglishQuizContext } from './ai';
import type { Quiz } from '../types/database';

export const OMR_MAX_QUESTIONS = 80;
export const OMR_MAX_TF_QUESTIONS = 16;
export const OMR_WIDTH = 1740;
export const OMR_OUTER_MARKER_SIZE = 76;
export const OMR_LOCAL_MARKER_SIZE = 30;
export const OMR_CLUSTER_WIDTH = 356;
export const OMR_CLUSTER_GAP = 32;
export const OMR_BUBBLE_RADIUS = 22;
export const OMR_OPTION_LOCAL_XS = [112, 174, 236, 298] as const;
export const OMR_OPTION_LABELS = ['A', 'B', 'C', 'D'] as const;

export const OMR_TF_OPTION_LOCAL_XS = [164, 268] as const;
export const OMR_TF_SUB_LABELS = ['a', 'b', 'c', 'd'] as const;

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
  subIndex: 0 | 1 | 2 | 3;
  label: 'a' | 'b' | 'c' | 'd';
  labelX: number;
  rowY: number;
  bubbles: [OmrBubbleSpec, OmrBubbleSpec]; // [0] = True (Đ/T), [1] = False (S/F)
}

export interface OmrTrueFalseQuestionSpec {
  questionNumber: number; // 1-based matching printOrderedQuestions
  clusterIndex: number;
  slotInCluster: 0 | 1; // top question (0) or bottom question (1) inside paired cluster
  headerY: number;
  headerX: number;
  colHeaderXs: [number, number];
  dividerY?: number;
  subItems: [
    OmrTrueFalseSubSpec,
    OmrTrueFalseSubSpec,
    OmrTrueFalseSubSpec,
    OmrTrueFalseSubSpec,
  ];
}

export interface OmrClusterSpec {
  clusterIndex: number;
  kind: 'mcq' | 'true_false';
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
}

export type OmrLayoutInput =
  | number
  | {
      totalQuestions?: number;
      mcqCount?: number;
      tfCount?: number;
    };

export interface OmrLayout {
  width: number;
  height: number;
  mcqCount: number;
  tfCount: number;
  effectiveQuestions: number;
  tiers: number;
  outerMarkerSize: number;
  outerMarkers: OmrMarkerQuad;
  clusters: OmrClusterSpec[];
  questions: OmrQuestionSpec[];
  tfQuestions: OmrTrueFalseQuestionSpec[];
}

export interface OmrQrPayload {
  quizId: string;
  shareCode?: string;
  totalQuestions?: number;
  mcqCount?: number;
  tfCount?: number;
  raw: string;
}

const PUBLIC_ORIGIN_BASE = 'https://iamjulies.github.io/hnue-quiz';

export function buildOmrQrPayload(params: {
  quizId: string;
  shareCode?: string | null;
  totalQuestions: number;
  mcqCount?: number;
  tfCount?: number;
}): string {
  const tf = Math.max(0, Math.min(OMR_MAX_TF_QUESTIONS, Math.floor(params.tfCount ?? 0)));
  const total = Math.max(1, Math.min(OMR_MAX_QUESTIONS, Math.floor(params.totalQuestions || 10)));
  const mcq =
    params.mcqCount !== undefined
      ? Math.max(0, Math.min(OMR_MAX_QUESTIONS, Math.floor(params.mcqCount)))
      : Math.max(0, total - tf);
  const code = params.shareCode?.trim() || '';
  const query = new URLSearchParams({
    omr: '1',
    n: String(mcq + tf),
  });
  if (tf > 0) {
    query.set('tf', String(tf));
    query.set('m', String(mcq));
  }
  if (code) query.set('c', code);
  return `${PUBLIC_ORIGIN_BASE}/#/quiz/${params.quizId}?${query.toString()}`;
}

const UUID_REGEX =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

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
      };
      const id = parsed.quizId || parsed.id;
      if (id && UUID_REGEX.test(id)) {
        const tf =
          typeof parsed.tfCount === 'number'
            ? parsed.tfCount
            : typeof parsed.tf === 'number'
              ? parsed.tf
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
        return {
          quizId: id,
          shareCode: parsed.shareCode || parsed.c,
          totalQuestions: total,
          mcqCount: mcq,
          tfCount: tf,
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
    const nParsed = nRaw ? Number(nRaw) : NaN;
    const tfParsed = tfRaw ? Number(tfRaw) : NaN;
    const mParsed = mRaw ? Number(mRaw) : NaN;
    return {
      quizId: hashQuizMatch[1],
      shareCode: params.get('c') || undefined,
      totalQuestions: Number.isFinite(nParsed) && nParsed > 0 ? nParsed : undefined,
      mcqCount: Number.isFinite(mParsed) && mParsed >= 0 ? mParsed : undefined,
      tfCount: Number.isFinite(tfParsed) && tfParsed >= 0 ? tfParsed : undefined,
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

function resolveLayoutCounts(input: OmrLayoutInput): { mcqCount: number; tfCount: number } {
  if (typeof input === 'number') {
    return {
      mcqCount: Math.max(1, Math.min(OMR_MAX_QUESTIONS, Math.floor(input || 10))),
      tfCount: 0,
    };
  }
  const rawTf = Math.max(0, Math.min(OMR_MAX_TF_QUESTIONS, Math.floor(input.tfCount ?? 0)));
  if (input.mcqCount !== undefined) {
    const rawMcq = Math.max(0, Math.min(OMR_MAX_QUESTIONS - rawTf, Math.floor(input.mcqCount)));
    if (rawMcq === 0 && rawTf === 0) {
      return { mcqCount: 10, tfCount: 0 };
    }
    return { mcqCount: rawMcq, tfCount: rawTf };
  }
  const total = Math.max(1, Math.min(OMR_MAX_QUESTIONS, Math.floor(input.totalQuestions || 10)));
  const mcqCount = Math.max(0, total - rawTf);
  return { mcqCount, tfCount: rawTf };
}

/**
 * Computes exact normalized template coordinates for an OMR sheet supporting:
 * - Pure MCQ (1..80 questions) — keeps exact legacy geometry when tfCount === 0
 * - Pure True/False (1..16 questions paired 2/cluster, up to 4 clusters = 8/tier)
 * - Mixed (Part I MCQ on top tier(s), Part II True/False on bottom tier(s))
 */
export function computeOmrLayout(input: OmrLayoutInput): OmrLayout {
  const { mcqCount, tfCount } = resolveLayoutCounts(input);
  const effectiveQuestions = mcqCount + tfCount;

  const mcqClusterCount = mcqCount > 0 ? Math.ceil(mcqCount / 10) : 0;
  const tfClusterCount = tfCount > 0 ? Math.ceil(tfCount / 2) : 0;

  const mcqTierCount = mcqClusterCount > 0 ? Math.ceil(mcqClusterCount / 4) : 0;
  const tfTierCount = tfClusterCount > 0 ? Math.ceil(tfClusterCount / 4) : 0;
  const tiers = Math.max(1, mcqTierCount + tfTierCount);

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
    height = 2420;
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
      });

      globalClusterIdx++;
    }
  }

  // 2. Part II Tiers: True/False (2 questions paired per cluster, 4 sub-rows a-d each, max 4 clusters = 8 questions/tier)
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
      const tfStartLocal = tfClusterLocalIdx * 2;
      const startQuestion = mcqCount + tfStartLocal + 1;
      const endQuestion = mcqCount + Math.min(tfCount, tfStartLocal + 2);
      const cx0 = tierStartX + col * (OMR_CLUSTER_WIDTH + clusterGap);
      const localHalf = OMR_LOCAL_MARKER_SIZE / 2;

      const markers: OmrMarkerQuad = {
        tl: { x: cx0 + localHalf, y: topMarkerY },
        tr: { x: cx0 + OMR_CLUSTER_WIDTH - localHalf, y: topMarkerY },
        br: { x: cx0 + OMR_CLUSTER_WIDTH - localHalf, y: bottomMarkerY },
        bl: { x: cx0 + localHalf, y: bottomMarkerY },
      };

      const clusterTfQuestions: OmrTrueFalseQuestionSpec[] = [];
      for (let slot = 0; slot < 2; slot++) {
        const tfIdx = tfStartLocal + slot;
        if (tfIdx >= tfCount) break;
        const qNum = mcqCount + tfIdx + 1;
        // 10-slot vertical rhythm inside the cluster:
        // slot 0 -> header Q1, slots 1..4 -> a..d Q1
        // slot 5 -> header Q2, slots 6..9 -> a..d Q2
        const baseSlot = slot === 0 ? 0 : 5;
        const headerY = firstRowY + baseSlot * rowPitch;
        const dividerY = slot === 0 ? firstRowY + 4.5 * rowPitch : undefined;

        const subItems = OMR_TF_SUB_LABELS.map((subLabel, subIdx) => {
          const subRowY = firstRowY + (baseSlot + 1 + subIdx) * rowPitch;
          const bubbles = OMR_TF_OPTION_LOCAL_XS.map((lx, optIdx) => ({
            optionIndex: optIdx,
            label: optIdx === 0 ? 'Đ' : 'S',
            cx: cx0 + lx,
            cy: subRowY,
            r: bubbleRadius,
          })) as [OmrBubbleSpec, OmrBubbleSpec];

          return {
            subIndex: subIdx as 0 | 1 | 2 | 3,
            label: subLabel,
            labelX: cx0 + 78,
            rowY: subRowY,
            bubbles,
          };
        }) as [
          OmrTrueFalseSubSpec,
          OmrTrueFalseSubSpec,
          OmrTrueFalseSubSpec,
          OmrTrueFalseSubSpec,
        ];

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
      });

      globalClusterIdx++;
    }
  }

  return {
    width: OMR_WIDTH,
    height,
    mcqCount,
    tfCount,
    effectiveQuestions,
    tiers,
    outerMarkerSize: OMR_OUTER_MARKER_SIZE,
    outerMarkers,
    clusters,
    questions: allMcqQuestions,
    tfQuestions: allTfQuestions,
  };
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
      universityName: 'HANOI NATIONAL UNIVERSITY OF EDUCATION',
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
      tfBubbleLabels: ['T', 'F'],
      footerNote:
        'HNUE Quiz OMR Sheet — Scan the sheet directly in HNUE Quiz (Camera or Photo Upload) for instant automated grading.',
    };
  }

  return {
    sheetTitle: 'PHIẾU TRẢ LỜI TRẮC NGHIỆM',
    universityName: 'TRƯỜNG ĐẠI HỌC SƯ PHẠM HÀ NỘI',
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
      'Dùng bút chì đậm hoặc bút mực xanh/đen tô kín 1 ô tròn duy nhất cho mỗi câu hoặc từng ý Đ/S. Không làm rách, gập nếp hoặc vẽ đè lên 4 ô vuông góc, ô định vị và mã QR.',
    sampleRight: 'Tô đúng',
    sampleWrong: 'Tô sai',
    scanToGrade: 'QUÉT ĐỂ CHẤM ĐIỂM',
    clusterPrefix: 'Câu',
    tfClusterPrefix: 'Đ/S',
    tfBubbleLabels: ['Đ', 'S'],
    footerNote:
      'Phiếu OMR HNUE Quiz — Quét trực tiếp bằng camera hoặc tải ảnh lên HNUE Quiz để chấm điểm tức thì.',
  };
}
