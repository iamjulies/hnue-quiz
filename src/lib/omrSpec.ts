import { isEnglishQuizContext } from './ai';
import type { Quiz } from '../types/database';

export const OMR_MAX_QUESTIONS = 80;
export const OMR_WIDTH = 1740;
export const OMR_OUTER_MARKER_SIZE = 76;
export const OMR_LOCAL_MARKER_SIZE = 30;
export const OMR_CLUSTER_WIDTH = 356;
export const OMR_CLUSTER_GAP = 32;
export const OMR_BUBBLE_RADIUS = 22;
export const OMR_OPTION_LOCAL_XS = [112, 174, 236, 298] as const;
export const OMR_OPTION_LABELS = ['A', 'B', 'C', 'D'] as const;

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
  label: 'A' | 'B' | 'C' | 'D';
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

export interface OmrClusterSpec {
  clusterIndex: number;
  tierIndex: 0 | 1;
  colIndex: number;
  startQuestion: number;
  endQuestion: number;
  x: number;
  y: number;
  width: number;
  height: number;
  markers: OmrMarkerQuad;
  markerSize: number;
  columnHeaderY: number;
  questions: OmrQuestionSpec[];
}

export interface OmrLayout {
  width: number;
  height: number;
  effectiveQuestions: number;
  tiers: 1 | 2;
  outerMarkerSize: number;
  outerMarkers: OmrMarkerQuad;
  clusters: OmrClusterSpec[];
  questions: OmrQuestionSpec[];
}

export interface OmrQrPayload {
  quizId: string;
  shareCode?: string;
  totalQuestions?: number;
  raw: string;
}

const PUBLIC_ORIGIN_BASE = 'https://iamjulies.github.io/hnue-quiz';

/**
 * Builds a compact URL payload embedded into the OMR header QR code.
 * Standard smartphone cameras open the quiz directly, while the OMR scanner
 * extracts quizId, shareCode, and totalQuestions locally without network roundtrips.
 */
export function buildOmrQrPayload(params: {
  quizId: string;
  shareCode?: string | null;
  totalQuestions: number;
}): string {
  const n = Math.max(1, Math.min(OMR_MAX_QUESTIONS, params.totalQuestions));
  const code = params.shareCode?.trim() || '';
  const query = new URLSearchParams({
    omr: '1',
    n: String(n),
  });
  if (code) query.set('c', code);
  return `${PUBLIC_ORIGIN_BASE}/#/quiz/${params.quizId}?${query.toString()}`;
}

const UUID_REGEX =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Parses QR string scanned from an HNUE Quiz OMR sheet (or standard quiz QR).
 */
export function parseOmrQrPayload(rawText: string): OmrQrPayload | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // Support compact JSON format {"id":"...","c":"...","n":40}
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        id?: string;
        quizId?: string;
        c?: string;
        shareCode?: string;
        n?: number;
        totalQuestions?: number;
      };
      const id = parsed.quizId || parsed.id;
      if (id && UUID_REGEX.test(id)) {
        return {
          quizId: id,
          shareCode: parsed.shareCode || parsed.c,
          totalQuestions:
            typeof parsed.totalQuestions === 'number'
              ? parsed.totalQuestions
              : typeof parsed.n === 'number'
                ? parsed.n
                : undefined,
          raw: trimmed,
        };
      }
    } catch {
      // fall through to URL / regex parsing
    }
  }

  // Support hash URL format: https://.../hnue-quiz/#/quiz/<uuid>?omr=1&n=40&c=CODE
  const hashQuizMatch = trimmed.match(/#\/quiz\/([0-9a-f-]{36})(?:\?([^#\s]+))?/i);
  if (hashQuizMatch) {
    const params = new URLSearchParams(hashQuizMatch[2] || '');
    const nRaw = params.get('n');
    const nParsed = nRaw ? Number(nRaw) : NaN;
    return {
      quizId: hashQuizMatch[1],
      shareCode: params.get('c') || undefined,
      totalQuestions: Number.isFinite(nParsed) && nParsed > 0 ? nParsed : undefined,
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

/**
 * Computes exact normalized template coordinates for an OMR sheet with 1..80 questions.
 * Clusters contain 10 questions each, max 4 clusters horizontally per tier; >40 questions
 * automatically opens a 2nd tier below so bubble targets remain large and easy to shade.
 */
export function computeOmrLayout(totalQuestions: number): OmrLayout {
  const effectiveQuestions = Math.max(1, Math.min(OMR_MAX_QUESTIONS, Math.floor(totalQuestions || 10)));
  const clusterCount = Math.ceil(effectiveQuestions / 10);
  const tiers: 1 | 2 = effectiveQuestions > 40 ? 2 : 1;

  const rowPitch = tiers === 1 ? 92 : 65;
  const height = tiers === 1 ? 1240 : 1762;
  const outerCyTop = 50;
  const outerCyBottom = height - 50;

  const outerMarkers: OmrMarkerQuad = {
    tl: { x: 50, y: outerCyTop },
    tr: { x: OMR_WIDTH - 50, y: outerCyTop },
    br: { x: OMR_WIDTH - 50, y: outerCyBottom },
    bl: { x: 50, y: outerCyBottom },
  };

  const tierTopYs = tiers === 1 ? [134] : [130, 918];
  const availWidth = OMR_WIDTH - 220; // [110 .. 1630] inside outer corner quiet zone
  const clusters: OmrClusterSpec[] = [];
  const allQuestions: OmrQuestionSpec[] = [];

  for (let tierIdx = 0; tierIdx < tiers; tierIdx++) {
    const firstClusterInTier = tierIdx * 4;
    const clustersInTier = Math.min(4, Math.max(0, clusterCount - firstClusterInTier));
    if (clustersInTier === 0) continue;

    // Distribute clusters evenly within the 4 outer corner markers:
    // 4 clusters fill [110..1630] edge-to-edge; 1..3 clusters use symmetric space-around spacing.
    const clusterGap =
      clustersInTier === 4
        ? OMR_CLUSTER_GAP
        : Math.round((availWidth - clustersInTier * OMR_CLUSTER_WIDTH) / (clustersInTier + 1));
    const tierStartX = clustersInTier === 4 ? 110 : 110 + clusterGap;

    const topMarkerY = tierTopYs[tierIdx];
    const columnHeaderY = topMarkerY + (tiers === 1 ? 46 : 40);
    const firstRowY = topMarkerY + (tiers === 1 ? 88 : 78);
    const lastRowY = firstRowY + 9 * rowPitch;
    const bottomMarkerY = lastRowY + (tiers === 1 ? 56 : 50);

    for (let col = 0; col < clustersInTier; col++) {
      const clusterIndex = firstClusterInTier + col;
      const startQuestion = clusterIndex * 10 + 1;
      const endQuestion = Math.min(effectiveQuestions, (clusterIndex + 1) * 10);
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
        if (qNum > effectiveQuestions) break;
        const rowY = firstRowY + row * rowPitch;
        const bubbles = OMR_OPTION_LOCAL_XS.map((lx, optIdx) => ({
          optionIndex: optIdx,
          label: OMR_OPTION_LABELS[optIdx],
          cx: cx0 + lx,
          cy: rowY,
          r: OMR_BUBBLE_RADIUS,
        })) as [OmrBubbleSpec, OmrBubbleSpec, OmrBubbleSpec, OmrBubbleSpec];

        const qSpec: OmrQuestionSpec = {
          questionNumber: qNum,
          clusterIndex,
          rowInCluster: row,
          numberX: cx0 + 56,
          numberY: rowY,
          bubbles,
        };
        clusterQuestions.push(qSpec);
        allQuestions.push(qSpec);
      }

      clusters.push({
        clusterIndex,
        tierIndex: tierIdx as 0 | 1,
        colIndex: col,
        startQuestion,
        endQuestion,
        x: cx0,
        y: topMarkerY - localHalf,
        width: OMR_CLUSTER_WIDTH,
        height: bottomMarkerY - topMarkerY + OMR_LOCAL_MARKER_SIZE,
        markers,
        markerSize: OMR_LOCAL_MARKER_SIZE,
        columnHeaderY,
        questions: clusterQuestions,
      });
    }
  }

  return {
    width: OMR_WIDTH,
    height,
    effectiveQuestions,
    tiers,
    outerMarkerSize: OMR_OUTER_MARKER_SIZE,
    outerMarkers,
    clusters,
    questions: allQuestions,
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
        'Use a dark pencil or black/blue pen to shade one full circle per question. Keep the 4 corner squares, cluster markers, and QR code clean and uncreased.',
      sampleRight: 'Correct',
      sampleWrong: 'Avoid',
      scanToGrade: 'SCAN TO GRADE',
      clusterPrefix: 'Q',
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
      'Dùng bút chì đậm hoặc bút mực xanh/đen tô kín 1 ô tròn duy nhất cho mỗi câu. Không làm rách, gập nếp hoặc vẽ đè lên 4 ô vuông góc, ô định vị và mã QR.',
    sampleRight: 'Tô đúng',
    sampleWrong: 'Tô sai',
    scanToGrade: 'QUÉT ĐỂ CHẤM ĐIỂM',
    clusterPrefix: 'Câu',
    footerNote:
      'Phiếu OMR HNUE Quiz — Quét trực tiếp bằng camera hoặc tải ảnh lên HNUE Quiz để chấm điểm tức thì.',
  };
}
