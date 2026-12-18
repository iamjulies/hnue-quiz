import type { OmrDropdownShapeSpec, OmrMarkerQuad, OmrPoint, OmrQrPayload } from '../omrSpec';

export type OmrBubbleStatus = 'filled' | 'blank' | 'ambiguous';

export interface OmrDetectedQuestion {
  questionNumber: number; // 1-based
  selectedIndex: number | null; // 0..3 or null
  selectedIndices?: number[]; // populated when isMultiSelect is true
  isMultiSelect?: boolean;
  status: OmrBubbleStatus;
  reason?: string;
  /** Normalized fill scores in [0, 1] for [A, B, C, D] */
  scores: [number, number, number, number];
  /** Image-space coordinates of the 4 bubble centers on the oriented working image */
  bubbleCenters: [OmrPoint, OmrPoint, OmrPoint, OmrPoint];
  /** Estimated pixel radius on the working image */
  bubblePixelRadius: number;
}

export interface OmrDetectedMultiQuestion {
  questionNumber: number; // 1-based matching printOrderedQuestions
  optionCount: number; // 4..6 (A..D, A..E, A..F)
  selectedIndices: number[];
  status: OmrBubbleStatus;
  reason?: string;
  scores: number[];
  bubbleCenters: OmrPoint[];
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

export interface OmrDetectedDropdownSub {
  subIndex: number; // 0..5
  label: string; // 'a'..'f'
  /** 0-based selected choice index (corresponds to 1..N on printed sheet), or null */
  selectedChoiceIndex: number | null;
  status: OmrBubbleStatus;
  reason?: string;
  scores: number[];
  bubbleCenters: OmrPoint[];
  bubblePixelRadius: number;
}

export interface OmrDetectedDropdownQuestion {
  questionNumber: number; // 1-based matching printOrderedQuestions
  subItems: OmrDetectedDropdownSub[];
  hasAmbiguous: boolean;
  answeredSubCount: number;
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
  detectedMultiCount: number;
  detectedTfCount: number;
  detectedShortCount: number;
  detectedDropdownCount: number;
  detectedTfStatementCounts: number[];
  detectedClusterCount: number;
  localRefinementEnabled: boolean;
  localRefinedClusters: number;
  totalClusters: number;
  questions: OmrDetectedQuestion[];
  multiQuestions: OmrDetectedMultiQuestion[];
  tfQuestions: OmrDetectedTrueFalseQuestion[];
  shortQuestions: OmrDetectedShortQuestion[];
  dropdownQuestions: OmrDetectedDropdownQuestion[];
  ambiguousCount: number;
  answeredCount: number;
}

export interface HomographyMatrix {
  // 3x3 row-major matrix [m0,m1,m2, m3,m4,m5, m6,m7,m8]
  m: [number, number, number, number, number, number, number, number, number];
}

export interface SquareCandidate extends OmrPoint {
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

export interface QrDetectionInfo {
  payload: OmrQrPayload;
  rotationDeg: 0 | 90 | 180 | 270;
  location: {
    tl: OmrPoint;
    tr: OmrPoint;
    br: OmrPoint;
    bl: OmrPoint;
  };
}

export interface CandidateLayoutSpec {
  mcqCount: number;
  tfCount: number;
  shortCount?: number;
  dropdownCount?: number;
  dropdownSpecs?: OmrDropdownShapeSpec[];
  tfStatementCounts?: number[];
}
