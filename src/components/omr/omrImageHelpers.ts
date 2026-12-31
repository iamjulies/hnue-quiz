import { isAdminEmail } from '../../lib/admin';
import { isEnglishQuizContext } from '../../lib/ai';
import { getCached, invalidateCache, setCached } from '../../lib/cache';
import { cfAttempts, cfMedia, cfReports, isCfPrimaryActive } from '../../lib/cfDataApi';
import { deleteGuestAttempt, getGuestAttempts, saveGuestAttempt } from '../../lib/guestStorage';
import {
  compressOmrScanForUpload,
  exportOmrScanAsJpgBlob,
  gradeOrientedOmrCanvas,
  runFullOmrScan,
  type OmrScanResult,
} from '../../lib/omrScanner';
import {
  OMR_MAX_DROPDOWN_QUESTIONS,
  OMR_MAX_QUESTIONS,
  OMR_MAX_SHORT_QUESTIONS,
  OMR_MAX_TF_QUESTIONS,
  type OmrDropdownShapeSpec,
  type OmrMarkerQuad,
} from '../../lib/omrSpec';
import { buildDropdownPrintBank, printWithKatexReady, sanitizeFileTitle } from '../../lib/print';
import { normalizeVietnamese } from '../../lib/vietnamese';
import { generateOmrQrDataUrl } from '../OmrAnswerSheet';
import {
  evaluateQuestionResult,
  getNormalizedMatchItems,
  getTrueFalseSubLabel,
  isDropdownMatchQuestion,
  isMcqQuestion,
  isMultiSelectQuestion,
  isShortAnswerQuestion,
  isTrueFalseQuestion,
  normalizeTrueFalseSelection,
  orderQuestionsByPartAndShuffle,
  summarizeSessionResults,
} from '../../lib/scoring';
import { queryPublicWithFallback, supabase } from '../../lib/supabase';
import { syncUserWrongBankBatch } from '../../lib/wrongBank';
import type { Question, Quiz, TrueFalseSelectionTuple } from '../../types/database';

export type CornerKey = keyof OmrMarkerQuad;

export const CORNER_LABELS: Record<CornerKey, string> = {
  tl: 'TL',
  tr: 'TR',
  br: 'BR',
  bl: 'BL',
};

const OMR_FINGERPRINT_STORAGE_PREFIX = 'hnue-omr-fingerprints:';
const OMR_RECENT_ATTEMPTS_PREFIX = 'hnue-omr-recent-attempts:';
const OMR_MERGE_WINDOW_MS = 10 * 60 * 1000;
const MAX_LOCAL_FINGERPRINTS = 40;
const MAX_RECENT_OMR_ATTEMPTS = 20;
export const OMR_SCAN_BUCKET = 'omr-scans';
const MAX_STORED_OMR_IMAGES_PER_USER = 10;

export interface RecentOmrAttemptMeta {
  id: string;
  quizId: string;
  fingerprint: string;
  completedAt: string;
}

export interface OmrSessionResultRow {
  id: string;
  studentName: string;
  quizTitle: string;
  quizCode: string;
  score10: number;
  correct: number;
  wrong: number;
  blank: number;
  total: number;
  timestamp: string;
}

export async function uploadAndPruneOmrScanImage(params: {
  userId: string;
  attemptId: string;
  orientedCanvas: HTMLCanvasElement;
}): Promise<string | null> {
  const { userId, attemptId, orientedCanvas } = params;
  try {
    const { blob, ext, mimeType } = await compressOmrScanForUpload(orientedCanvas, {
      maxWidth: 1100,
      quality: 0.65,
    });
    if (isCfPrimaryActive()) {
      const r2Uploaded = await cfMedia.upload({
        bucket: 'omr-scans',
        blob,
        ext,
        attemptId,
      });
      const r2StoragePath = r2Uploaded.storagePath || `r2:${r2Uploaded.key}`;
      await cfAttempts.update(attemptId, { omr_image_path: r2StoragePath });
      const rowsWithImages = await cfAttempts.list({ hasOmrImage: true, limit: 50 });
      if (rowsWithImages.length > MAX_STORED_OMR_IMAGES_PER_USER) {
        const staleRows = rowsWithImages.slice(MAX_STORED_OMR_IMAGES_PER_USER);
        const stalePaths = staleRows
          .map((r) => r.omr_image_path)
          .filter((p): p is string => typeof p === 'string' && p.length > 0 && p !== r2StoragePath);
        const staleIds = staleRows.map((r) => r.id).filter((id) => id !== attemptId);
        const staleR2Paths = stalePaths.filter((p) => p.startsWith('r2:'));
        const staleSupaPaths = stalePaths.filter((p) => !p.startsWith('r2:'));
        if (staleR2Paths.length > 0) {
          await cfMedia.removeKeys(staleR2Paths).catch(() => {});
        }
        if (staleSupaPaths.length > 0) {
          await supabase.storage.from(OMR_SCAN_BUCKET).remove(staleSupaPaths);
        }
        if (staleIds.length > 0) {
          await cfAttempts.clearOmrImagePaths(staleIds);
        }
      }
      return r2StoragePath;
    }

    const storagePath = `${userId}/${attemptId}.${ext}`;

    const { error: uploadErr } = await supabase.storage
      .from(OMR_SCAN_BUCKET)
      .upload(storagePath, blob, {
        contentType: mimeType,
        upsert: true,
      });

    if (uploadErr) {
      console.warn('[OMR] Không thể tải ảnh phiếu lên Storage:', uploadErr.message);
      return null;
    }

    const { error: pathUpdateErr } = await supabase
      .from('attempts')
      .update({ omr_image_path: storagePath })
      .eq('id', attemptId)
      .eq('user_id', userId);

    if (pathUpdateErr) {
      console.warn('[OMR] Không thể lưu omr_image_path vào attempts:', pathUpdateErr.message);
      return null;
    }

    const { data: rowsWithImages } = await supabase
      .from('attempts')
      .select('id, omr_image_path')
      .eq('user_id', userId)
      .not('omr_image_path', 'is', null)
      .order('completed_at', { ascending: false })
      .limit(50);

    if (Array.isArray(rowsWithImages) && rowsWithImages.length > MAX_STORED_OMR_IMAGES_PER_USER) {
      const staleRows = rowsWithImages.slice(MAX_STORED_OMR_IMAGES_PER_USER);
      const stalePaths = staleRows
        .map((r) => r.omr_image_path)
        .filter((p): p is string => typeof p === 'string' && p.length > 0 && p !== storagePath);
      const staleIds = staleRows.map((r) => r.id).filter((id) => id !== attemptId);

      if (stalePaths.length > 0) {
        await supabase.storage.from(OMR_SCAN_BUCKET).remove(stalePaths);
      }
      if (staleIds.length > 0) {
        await supabase
          .from('attempts')
          .update({ omr_image_path: null })
          .in('id', staleIds)
          .eq('user_id', userId);
      }
    }

    return storagePath;
  } catch (err) {
    console.warn('[OMR] Lỗi nén hoặc dọn dẹp ảnh phiếu:', err);
    return null;
  }
}

export function formatTfSelectionBadge(
  picked: TrueFalseSelectionTuple,
  isEnglish: boolean,
  subCount = picked.length || 4,
): string {
  const tLbl = isEnglish ? 'T' : 'Đ';
  const fLbl = isEnglish ? 'F' : 'S';
  return Array.from({ length: subCount }, (_, idx) => {
    const lbl = getTrueFalseSubLabel(idx);
    const val = picked[idx];
    return `${lbl})${val === true ? tLbl : val === false ? fLbl : '—'}`;
  }).join(' ');
}

export function splitQuestionsForOmr(
  rawQuestions: Question[],
  quizContext?: Quiz | null,
): {
  orderedQuestions: Question[];
  mcqCount: number;
  multiCount: number;
  tfCount: number;
  shortCount: number;
  dropdownCount: number;
  multiOptionCounts: number[];
  tfStatementCounts: number[];
  dropdownSpecs: OmrDropdownShapeSpec[];
} {
  const isEnglish = quizContext
    ? isEnglishQuizContext({
        courseName: quizContext.course?.name,
        courseCode: quizContext.course?.code,
        title: quizContext.title,
      })
    : false;
  const ordered = orderQuestionsByPartAndShuffle(rawQuestions, false, { isEnglish });
  const mcq = ordered.filter((q) => isMcqQuestion(q)).slice(0, OMR_MAX_QUESTIONS);
  const multi = ordered
    .filter((q) => isMultiSelectQuestion(q))
    .slice(0, Math.max(0, OMR_MAX_QUESTIONS - mcq.length));
  const tf = ordered.filter((q) => isTrueFalseQuestion(q)).slice(0, OMR_MAX_TF_QUESTIONS);
  const short = ordered.filter((q) => isShortAnswerQuestion(q)).slice(0, OMR_MAX_SHORT_QUESTIONS);
  const dropdown = ordered
    .filter((q) => isDropdownMatchQuestion(q))
    .slice(0, OMR_MAX_DROPDOWN_QUESTIONS);
  const multiOptionCounts = multi.map((q) => Math.max(4, Math.min(6, q.options?.length || 4)));
  const tfStatementCounts = tf.map((q) => Math.max(2, Math.min(10, q.options.length)));
  const dropdownSpecs: OmrDropdownShapeSpec[] = dropdown.map((q) => {
    const items = getNormalizedMatchItems(q);
    const { bank } = buildDropdownPrintBank(items);
    return {
      subCount: Math.max(2, Math.min(6, items.length || 2)),
      choiceCount: Math.max(2, Math.min(9, bank.length || 2)),
    };
  });
  return {
    orderedQuestions: [...mcq, ...multi, ...tf, ...short, ...dropdown],
    mcqCount: mcq.length,
    multiCount: multi.length,
    tfCount: tf.length,
    shortCount: short.length,
    dropdownCount: dropdown.length,
    multiOptionCounts,
    tfStatementCounts,
    dropdownSpecs,
  };
}

export function encodeTfTupleFingerprint(
  raw?: (boolean | null)[] | null,
  subCount?: number,
): string {
  const norm = normalizeTrueFalseSelection(raw, subCount);
  return norm.map((v) => (v === true ? 'T' : v === false ? 'F' : '-')).join('');
}

export function buildOmrAnswerFingerprint(
  quizId: string,
  gradedQuestions: Question[],
  answersByQuestionNumber: Record<number, number | null>,
  tfAnswersByQuestionNumber: Record<number, TrueFalseSelectionTuple>,
  shortAnswersByQuestionNumber: Record<number, string> = {},
): string {
  return `${quizId}::${gradedQuestions
    .map((q, idx) => {
      const qNum = idx + 1;
      if (isTrueFalseQuestion(q)) {
        return `TF(${encodeTfTupleFingerprint(tfAnswersByQuestionNumber[qNum], q.options.length)})`;
      }
      if (isShortAnswerQuestion(q)) {
        const txt = (shortAnswersByQuestionNumber[qNum] ?? '').trim();
        return `SA(${txt || '-'})`;
      }
      const val = answersByQuestionNumber[qNum];
      return val === null || val === undefined ? '-' : String(val);
    })
    .join('')}`;
}

export function buildFingerprintFromAnswerPairs(
  quizId: string,
  gradedQuestions: Question[],
  answerEntries: Array<{
    question_id: string;
    selected_index: number | null;
    tf_selected?: (boolean | null)[] | null;
    short_answer_text?: string | null;
  }>,
): string {
  const byQid = new Map(answerEntries.map((a) => [a.question_id, a]));
  return `${quizId}::${gradedQuestions
    .map((q) => {
      const entry = byQid.get(q.id);
      if (isTrueFalseQuestion(q)) {
        return `TF(${encodeTfTupleFingerprint(entry?.tf_selected, q.options.length)})`;
      }
      if (isShortAnswerQuestion(q)) {
        const txt = (entry?.short_answer_text ?? '').trim();
        return `SA(${txt || '-'})`;
      }
      const val = entry?.selected_index;
      return val === null || val === undefined ? '-' : String(val);
    })
    .join('')}`;
}

export function readLocalOmrFingerprints(userId?: string): string[] {
  try {
    const raw = localStorage.getItem(`${OMR_FINGERPRINT_STORAGE_PREFIX}${userId || 'guest'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberLocalOmrFingerprint(userId: string | undefined, fingerprint: string) {
  try {
    const existing = readLocalOmrFingerprints(userId);
    const next = [fingerprint, ...existing.filter((fp) => fp !== fingerprint)].slice(
      0,
      MAX_LOCAL_FINGERPRINTS,
    );
    localStorage.setItem(
      `${OMR_FINGERPRINT_STORAGE_PREFIX}${userId || 'guest'}`,
      JSON.stringify(next),
    );
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function readRecentOmrAttempts(userId?: string): RecentOmrAttemptMeta[] {
  try {
    const raw = localStorage.getItem(`${OMR_RECENT_ATTEMPTS_PREFIX}${userId || 'guest'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - OMR_MERGE_WINDOW_MS;
    return parsed.filter(
      (x): x is RecentOmrAttemptMeta =>
        Boolean(x) &&
        typeof x.id === 'string' &&
        typeof x.quizId === 'string' &&
        typeof x.fingerprint === 'string' &&
        typeof x.completedAt === 'string' &&
        Date.parse(x.completedAt) >= cutoff,
    );
  } catch {
    return [];
  }
}

export function writeRecentOmrAttempts(userId: string | undefined, items: RecentOmrAttemptMeta[]) {
  try {
    localStorage.setItem(
      `${OMR_RECENT_ATTEMPTS_PREFIX}${userId || 'guest'}`,
      JSON.stringify(items.slice(0, MAX_RECENT_OMR_ATTEMPTS)),
    );
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function upsertRecentOmrAttempt(userId: string | undefined, entry: RecentOmrAttemptMeta) {
  const existing = readRecentOmrAttempts(userId);
  const next = [entry, ...existing.filter((item) => item.id !== entry.id)];
  writeRecentOmrAttempts(userId, next);
}

export function removeRecentOmrAttempt(userId: string | undefined, attemptId: string) {
  const existing = readRecentOmrAttempts(userId);
  writeRecentOmrAttempts(
    userId,
    existing.filter((item) => item.id !== attemptId),
  );
}

export function findRecentMergeableOmrAttempt(
  userId: string | undefined,
  quizId: string,
  currentFingerprint: string,
  excludeId?: string | null,
): RecentOmrAttemptMeta | null {
  const recent = readRecentOmrAttempts(userId);
  return (
    recent.find(
      (item) =>
        item.quizId === quizId &&
        item.fingerprint !== currentFingerprint &&
        (!excludeId || item.id !== excludeId),
    ) || null
  );
}

export function getPassageRangeAtIndex(
  questions: Question[],
  index: number,
  trimmedPassage: string,
): { startNum: number; endNum: number } {
  let startIdx = index;
  while (startIdx > 0 && (questions[startIdx - 1].passage?.trim() || '') === trimmedPassage) {
    startIdx--;
  }
  let endIdx = index;
  while (
    endIdx + 1 < questions.length &&
    (questions[endIdx + 1].passage?.trim() || '') === trimmedPassage
  ) {
    endIdx++;
  }
  return { startNum: startIdx + 1, endNum: endIdx + 1 };
}

export function formatPassageScope(startNum: number, endNum: number, isEnglish: boolean): string {
  if (isEnglish) {
    return startNum === endNum ? `Question ${startNum}` : `Questions ${startNum}–${endNum}`;
  }
  return startNum === endNum
    ? `dùng cho Câu ${startNum}`
    : `dùng cho Câu ${startNum} – Câu ${endNum}`;
}

export function drawOmrVerifyCanvasOverlay(params: {
  canvas: HTMLCanvasElement;
  scanResult: OmrScanResult;
  answersByQuestionNumber: Record<number, number | null>;
  multiAnswersByQuestionNumber: Record<number, number[]>;
  tfAnswersByQuestionNumber: Record<number, TrueFalseSelectionTuple>;
  shortAnswersByQuestionNumber: Record<number, string>;
  dropdownChoiceIdxByQuestionNumber: Record<number, (number | null)[]>;
  resolvedAmbiguous: Record<number, boolean>;
  resolvedMulti: Record<number, boolean>;
  resolvedTfSub: Record<string, boolean>;
  resolvedShort: Record<number, boolean>;
  resolvedDropdownSub: Record<string, boolean>;
  showOverlayBubbles: boolean;
  draggingCorner: CornerKey | null;
}) {
  const {
    canvas,
    scanResult,
    answersByQuestionNumber,
    multiAnswersByQuestionNumber,
    tfAnswersByQuestionNumber,
    shortAnswersByQuestionNumber,
    dropdownChoiceIdxByQuestionNumber,
    resolvedAmbiguous,
    resolvedMulti,
    resolvedTfSub,
    resolvedShort,
    resolvedDropdownSub,
    showOverlayBubbles,
    draggingCorner,
  } = params;

  canvas.width = scanResult.imageWidth;
  canvas.height = scanResult.imageHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(scanResult.orientedCanvas, 0, 0);

  const { tl, tr, br, bl } = scanResult.corners;

  // Draw outer calibration quad
  ctx.save();
  ctx.strokeStyle = scanResult.autoDetectedCorners ? '#10b981' : '#f59e0b';
  ctx.lineWidth = Math.max(2.5, scanResult.imageWidth * 0.0028);
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y);
  ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y);
  ctx.lineTo(bl.x, bl.y);
  ctx.closePath();
  ctx.stroke();

  // Draw bubbles overlay
  if (showOverlayBubbles) {
    for (const q of scanResult.questions) {
      const effectiveSelected = answersByQuestionNumber[q.questionNumber];
      const effectiveMulti =
        multiAnswersByQuestionNumber[q.questionNumber] ?? q.selectedIndices ?? [];
      const isAmbiguous = q.status === 'ambiguous' && !resolvedAmbiguous[q.questionNumber];

      q.bubbleCenters.forEach((pt, optIdx) => {
        const isChosen = q.isMultiSelect
          ? effectiveMulti.includes(optIdx)
          : effectiveSelected === optIdx;
        const r = Math.max(6, q.bubblePixelRadius * 1.05);

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);

        if (isChosen) {
          ctx.fillStyle = isAmbiguous ? 'rgba(245, 158, 11, 0.35)' : 'rgba(16, 185, 129, 0.32)';
          ctx.fill();
          ctx.strokeStyle = isAmbiguous ? '#d97706' : '#059669';
          ctx.lineWidth = Math.max(2.2, scanResult.imageWidth * 0.0025);
          ctx.stroke();
        } else if (isAmbiguous && q.scores[optIdx] >= 0.16) {
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = Math.max(1.8, scanResult.imageWidth * 0.0018);
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      });
    }
    for (const mQ of scanResult.multiQuestions || []) {
      const effectiveMulti =
        multiAnswersByQuestionNumber[mQ.questionNumber] ?? mQ.selectedIndices ?? [];
      const isAmbiguous = mQ.status === 'ambiguous' && !resolvedMulti[mQ.questionNumber];

      mQ.bubbleCenters.forEach((pt, optIdx) => {
        const isChosen = effectiveMulti.includes(optIdx);
        const r = Math.max(6, mQ.bubblePixelRadius * 1.05);

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);

        if (isChosen) {
          ctx.fillStyle = isAmbiguous ? 'rgba(245, 158, 11, 0.35)' : 'rgba(99, 102, 241, 0.36)';
          ctx.fill();
          ctx.strokeStyle = isAmbiguous ? '#d97706' : '#4f46e5';
          ctx.lineWidth = Math.max(2.4, scanResult.imageWidth * 0.0026);
          ctx.stroke();
        } else if (isAmbiguous && (mQ.scores[optIdx] ?? 0) >= 0.16) {
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = Math.max(1.8, scanResult.imageWidth * 0.0018);
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
          ctx.lineWidth = Math.max(1, scanResult.imageWidth * 0.001);
          ctx.stroke();
        }
      });
    }
    for (const tfQ of scanResult.tfQuestions || []) {
      const chosenTuple = tfAnswersByQuestionNumber[tfQ.questionNumber];
      tfQ.subItems.forEach((sub) => {
        const subVal = chosenTuple ? chosenTuple[sub.subIndex] : sub.selectedValue;
        const isAmbig =
          sub.status === 'ambiguous' && !resolvedTfSub[`${tfQ.questionNumber}-${sub.subIndex}`];

        sub.bubbleCenters.forEach((pt, optIdx) => {
          const optBool = optIdx === 0;
          const isChosen = subVal === optBool;
          const r = Math.max(6, sub.bubblePixelRadius * 1.05);

          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);

          if (isChosen) {
            ctx.fillStyle = isAmbig ? 'rgba(245, 158, 11, 0.35)' : 'rgba(16, 185, 129, 0.32)';
            ctx.fill();
            ctx.strokeStyle = isAmbig ? '#d97706' : '#059669';
            ctx.lineWidth = Math.max(2.2, scanResult.imageWidth * 0.0025);
            ctx.stroke();
          } else if (isAmbig && sub.scores[optIdx] >= 0.15) {
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = Math.max(1.8, scanResult.imageWidth * 0.0018);
            ctx.setLineDash([4, 3]);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        });
      });
    }
    for (const saQ of scanResult.shortQuestions || []) {
      const manualText = shortAnswersByQuestionNumber[saQ.questionNumber];
      const isManuallyEdited =
        manualText !== undefined &&
        (Boolean(resolvedShort[saQ.questionNumber]) || manualText !== saQ.value);
      const isQAmbiguous = saQ.hasAmbiguous && !resolvedShort[saQ.questionNumber];
      saQ.columns.forEach((col) => {
        const colAmbig =
          !isManuallyEdited &&
          isQAmbiguous &&
          (col.status === 'ambiguous' || saQ.skippedMiddleCols.includes(col.colIndex));
        const r = Math.max(4, col.bubblePixelRadius * 1.05);
        const targetChar = isManuallyEdited ? (manualText[col.colIndex] ?? null) : null;
        col.bubbleCenters.forEach((bInfo, idx) => {
          const pt = bInfo.point;
          const isChosen = isManuallyEdited
            ? targetChar !== null && bInfo.char === targetChar
            : col.selectedRowIndex === bInfo.rowIndex && col.status !== 'blank';
          const bScore = col.scores[idx]?.score ?? 0;

          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);

          if (isChosen) {
            ctx.fillStyle =
              colAmbig || isQAmbiguous
                ? 'rgba(245, 158, 11, 0.35)'
                : 'rgba(16, 185, 129, 0.32)';
            ctx.fill();
            ctx.strokeStyle = colAmbig || isQAmbiguous ? '#d97706' : '#059669';
            ctx.lineWidth = Math.max(2, scanResult.imageWidth * 0.0022);
            ctx.stroke();
          } else if (colAmbig && bScore >= 0.15) {
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = Math.max(1.6, scanResult.imageWidth * 0.0016);
            ctx.setLineDash([4, 3]);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        });
      });
    }
    for (const ddQ of scanResult.dropdownQuestions || []) {
      const chosenIndices = dropdownChoiceIdxByQuestionNumber[ddQ.questionNumber];
      ddQ.subItems.forEach((sub) => {
        const pickedIdx = chosenIndices ? chosenIndices[sub.subIndex] : sub.selectedChoiceIndex;
        const isAmbig =
          sub.status === 'ambiguous' &&
          !resolvedDropdownSub[`${ddQ.questionNumber}-${sub.subIndex}`];
        sub.bubbleCenters.forEach((pt, cIdx) => {
          const isChosen = pickedIdx === cIdx;
          const r = Math.max(5, sub.bubblePixelRadius * 1.05);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
          if (isChosen) {
            ctx.fillStyle = isAmbig ? 'rgba(245, 158, 11, 0.35)' : 'rgba(20, 184, 166, 0.34)';
            ctx.fill();
            ctx.strokeStyle = isAmbig ? '#d97706' : '#0d9488';
            ctx.lineWidth = Math.max(2.2, scanResult.imageWidth * 0.0024);
            ctx.stroke();
          } else if (isAmbig && (sub.scores[cIdx] ?? 0) >= 0.15) {
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = Math.max(1.6, scanResult.imageWidth * 0.0016);
            ctx.setLineDash([4, 3]);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        });
      });
    }
  }

  // Draw 4 draggable corner handles
  const handleRadius = Math.max(11, scanResult.imageWidth * 0.013);
  (Object.keys(scanResult.corners) as CornerKey[]).forEach((key) => {
    const pt = scanResult.corners[key];
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, handleRadius, 0, Math.PI * 2);
    ctx.fillStyle = draggingCorner === key ? '#4f46e5' : 'rgba(15, 23, 42, 0.78)';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${Math.round(handleRadius * 0.85)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(CORNER_LABELS[key], pt.x, pt.y + 0.5);
  });
  ctx.restore();
}

export function exportOmrSessionCsv(
  sessionResults: OmrSessionResultRow[],
  shareCode?: string | null,
) {
  if (sessionResults.length === 0) return;
  const escapeCsv = (val: string | number) => {
    const str = String(val ?? '');
    return `"${str.replace(/"/g, '""')}"`;
  };
  const headers = [
    'STT',
    'Thí sinh / Mã SV',
    'Bộ đề',
    'Mã đề',
    'Điểm (Hệ 10)',
    'Số câu đúng',
    'Số câu sai',
    'Bỏ trống',
    'Tổng số câu',
    'Thời gian chấm',
  ];
  const rows = sessionResults.map((row, idx) =>
    [
      idx + 1,
      row.studentName,
      row.quizTitle,
      row.quizCode,
      row.score10,
      row.correct,
      row.wrong,
      row.blank,
      row.total,
      row.timestamp,
    ]
      .map(escapeCsv)
      .join(','),
  );
  const csvContent = `\uFEFF${[headers.map(escapeCsv).join(','), ...rows].join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const baseCode = shareCode || 'omr';
  link.download = `bang-diem-${sanitizeFileTitle(baseCode)}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function buildOmrAnswerPayloads(params: {
  gradedQuestions: Question[];
  answersByQuestionNumber: Record<number, number | null>;
  tfAnswersByQuestionNumber: Record<number, TrueFalseSelectionTuple>;
  shortAnswersByQuestionNumber: Record<number, string>;
  multiAnswersByQuestionNumber: Record<number, number[]>;
  resolveDropdownAnswersMap: (q: Question, qNum: number) => Record<string, string>;
  isEducationPsychQuiz: boolean;
}) {
  const {
    gradedQuestions,
    answersByQuestionNumber,
    tfAnswersByQuestionNumber,
    shortAnswersByQuestionNumber,
    multiAnswersByQuestionNumber,
    resolveDropdownAnswersMap,
    isEducationPsychQuiz,
  } = params;

  return gradedQuestions.map((q, idx) => {
    const qNum = idx + 1;
    if (isTrueFalseQuestion(q)) {
      const tfSelected = normalizeTrueFalseSelection(
        tfAnswersByQuestionNumber[qNum],
        q.options.length,
      );
      const evalRes = evaluateQuestionResult(
        q,
        { tfSelected },
        { isEducationPsych: isEducationPsychQuiz },
      );
      return {
        question_id: q.id,
        selected_index: null,
        selected_indices: null,
        tf_selected: tfSelected,
        short_answer_text: null,
        match_answers: null,
        earned_ratio: evalRes.earnedRatio,
        is_correct: evalRes.isFullyCorrect,
      };
    }
    if (isShortAnswerQuestion(q)) {
      const rawText = (shortAnswersByQuestionNumber[qNum] ?? '').trim();
      const evalRes = evaluateQuestionResult(
        q,
        { shortAnswerText: rawText || null },
        { isEducationPsych: isEducationPsychQuiz },
      );
      return {
        question_id: q.id,
        selected_index: null,
        selected_indices: null,
        tf_selected: null,
        short_answer_text: rawText || null,
        match_answers: null,
        earned_ratio: evalRes.earnedRatio,
        is_correct: evalRes.isFullyCorrect,
      };
    }
    if (isMultiSelectQuestion(q)) {
      const pickedIndices = multiAnswersByQuestionNumber[qNum] ?? [];
      const evalRes = evaluateQuestionResult(q, { selectedIndices: pickedIndices });
      return {
        question_id: q.id,
        selected_index: null,
        selected_indices: pickedIndices,
        tf_selected: null,
        short_answer_text: null,
        match_answers: null,
        earned_ratio: evalRes.earnedRatio,
        is_correct: evalRes.isFullyCorrect,
      };
    }
    if (isDropdownMatchQuestion(q)) {
      const matchMap = resolveDropdownAnswersMap(q, qNum);
      const evalRes = evaluateQuestionResult(q, { matchAnswers: matchMap });
      return {
        question_id: q.id,
        selected_index: null,
        selected_indices: null,
        tf_selected: null,
        short_answer_text: null,
        match_answers: matchMap,
        earned_ratio: evalRes.earnedRatio,
        is_correct: evalRes.isFullyCorrect,
      };
    }
    const selected = answersByQuestionNumber[qNum] ?? null;
    const evalRes = evaluateQuestionResult(q, { selectedIndex: selected });
    return {
      question_id: q.id,
      selected_index: selected,
      selected_indices: null,
      tf_selected: null,
      short_answer_text: null,
      match_answers: null,
      earned_ratio: evalRes.earnedRatio,
      is_correct: evalRes.isFullyCorrect,
    };
  });
}

export async function persistOmrAttemptToUserCloud(params: {
  userId: string;
  selectedQuiz: Quiz;
  gradedQuestions: Question[];
  answersByQuestionNumber: Record<number, number | null>;
  tfAnswersByQuestionNumber: Record<number, TrueFalseSelectionTuple>;
  shortAnswersByQuestionNumber: Record<number, string>;
  multiAnswersByQuestionNumber: Record<number, number[]>;
  resolveDropdownAnswersMap: (q: Question, qNum: number) => Record<string, string>;
  isEducationPsychQuiz: boolean;
  scoreOutOf10: number;
  correctCount: number;
  estimatedSeconds: number;
  currentFingerprint: string;
  forceNew: boolean;
  orientedCanvas?: HTMLCanvasElement;
  existingAttemptId: string | null;
  hasCompletedSaveOnScan: boolean;
  uploadedImagePath: string | null;
}): Promise<{
  status: 'duplicate' | 'saved' | 'error';
  errorMessage?: string;
  attemptId?: string | null;
  mergeTargetAttemptId: string | null;
  uploadedImagePath: string | null;
}> {
  const {
    userId,
    selectedQuiz,
    gradedQuestions,
    answersByQuestionNumber,
    tfAnswersByQuestionNumber,
    shortAnswersByQuestionNumber,
    multiAnswersByQuestionNumber,
    resolveDropdownAnswersMap,
    isEducationPsychQuiz,
    scoreOutOf10,
    correctCount,
    estimatedSeconds,
    currentFingerprint,
    forceNew,
    orientedCanvas,
    existingAttemptId,
    hasCompletedSaveOnScan,
    uploadedImagePath,
  } = params;

  if (!existingAttemptId && !forceNew) {
    let isDuplicate = readLocalOmrFingerprints(userId).includes(currentFingerprint);
    if (!isDuplicate) {
      if (isCfPrimaryActive()) {
        const recentAttempts = await cfAttempts
          .list({ quizId: selectedQuiz.id, limit: 3, includeAnswers: true })
          .catch(() => []);
        for (const row of recentAttempts) {
          const rowAnswers = Array.isArray(row.answers) ? row.answers : [];
          if (
            buildFingerprintFromAnswerPairs(selectedQuiz.id, gradedQuestions, rowAnswers) ===
            currentFingerprint
          ) {
            isDuplicate = true;
            rememberLocalOmrFingerprint(userId, currentFingerprint);
            break;
          }
        }
      } else {
        const { data: recentAttempts } = await supabase
          .from('attempts')
          .select('id, attempt_answers(question_id, selected_index, tf_selected, short_answer_text)')
          .eq('user_id', userId)
          .eq('quiz_id', selectedQuiz.id)
          .order('completed_at', { ascending: false })
          .limit(3);

        if (Array.isArray(recentAttempts)) {
          for (const row of recentAttempts) {
            const rowAnswers = Array.isArray(row.attempt_answers) ? row.attempt_answers : [];
            if (
              buildFingerprintFromAnswerPairs(selectedQuiz.id, gradedQuestions, rowAnswers) ===
              currentFingerprint
            ) {
              isDuplicate = true;
              rememberLocalOmrFingerprint(userId, currentFingerprint);
              break;
            }
          }
        }
      }
    }

    if (isDuplicate) {
      return {
        status: 'duplicate',
        mergeTargetAttemptId: null,
        uploadedImagePath,
      };
    }
  }

  const nowIso = new Date().toISOString();
  let attemptId = existingAttemptId;
  const answerPayloads = buildOmrAnswerPayloads({
    gradedQuestions,
    answersByQuestionNumber,
    tfAnswersByQuestionNumber,
    shortAnswersByQuestionNumber,
    multiAnswersByQuestionNumber,
    resolveDropdownAnswersMap,
    isEducationPsychQuiz,
  });

  if (isCfPrimaryActive()) {
    if (attemptId) {
      await cfAttempts.update(attemptId, {
        score: scoreOutOf10,
        correct_count: correctCount,
        total_questions: gradedQuestions.length,
        completed_at: nowIso,
        answers: answerPayloads,
      });
    } else {
      const saved = await cfAttempts.saveWithAnswers({
        quiz_id: selectedQuiz.id,
        mode: 'study',
        score: scoreOutOf10,
        correct_count: correctCount,
        total_questions: gradedQuestions.length,
        duration_seconds: estimatedSeconds,
        tab_switch_count: 0,
        completed_at: nowIso,
        answers: answerPayloads,
      });
      attemptId = saved.id;
    }
  } else {
    if (attemptId) {
      const { error: updateErr } = await supabase
        .from('attempts')
        .update({
          score: scoreOutOf10,
          correct_count: correctCount,
          total_questions: gradedQuestions.length,
          completed_at: nowIso,
        })
        .eq('id', attemptId)
        .eq('user_id', userId);

      if (updateErr) {
        return {
          status: 'error',
          errorMessage: `Không thể cập nhật điểm bài làm: ${updateErr.message}`,
          attemptId,
          mergeTargetAttemptId: null,
          uploadedImagePath,
        };
      }

      const { error: delErr } = await supabase
        .from('attempt_answers')
        .delete()
        .eq('attempt_id', attemptId);

      if (delErr) {
        return {
          status: 'error',
          errorMessage: `Không thể cập nhật chi tiết câu trả lời: ${delErr.message}`,
          attemptId,
          mergeTargetAttemptId: null,
          uploadedImagePath,
        };
      }
    } else {
      const { data: attemptRow, error: aErr } = await supabase
        .from('attempts')
        .insert({
          quiz_id: selectedQuiz.id,
          user_id: userId,
          mode: 'study',
          score: scoreOutOf10,
          correct_count: correctCount,
          total_questions: gradedQuestions.length,
          duration_seconds: estimatedSeconds,
          tab_switch_count: 0,
        })
        .select('*')
        .single();

      if (aErr || !attemptRow) {
        return {
          status: 'error',
          errorMessage: aErr?.message || 'Không thể lưu lượt làm bài lúc này.',
          mergeTargetAttemptId: null,
          uploadedImagePath,
        };
      }
      attemptId = attemptRow.id;
    }

    const answerRows = answerPayloads.map((row) => ({
      attempt_id: attemptId!,
      ...row,
    }));
    const { error: ansErr } = await supabase.from('attempt_answers').insert(answerRows);
    if (ansErr) {
      return {
        status: 'error',
        errorMessage: `Không thể ghi chi tiết câu trả lời vào Ngân hàng câu sai: ${ansErr.message}`,
        attemptId,
        mergeTargetAttemptId: null,
        uploadedImagePath,
      };
    }
  }

  try {
    await syncUserWrongBankBatch({
      userId,
      mode: 'omr',
      entries: answerPayloads.map((row) => ({
        questionId: row.question_id,
        quizId: selectedQuiz.id,
        isCorrect: row.is_correct,
        isAnswered: true,
      })),
    });
  } catch (wbErr) {
    console.warn('[OMR] Không thể đồng bộ wrong_bank:', wbErr);
  }

  let mergeTargetAttemptId: string | null = null;
  if (!hasCompletedSaveOnScan && !forceNew) {
    const mergeCandidate = findRecentMergeableOmrAttempt(
      userId,
      selectedQuiz.id,
      currentFingerprint,
      attemptId,
    );
    if (mergeCandidate) {
      const existingTarget = isCfPrimaryActive()
        ? await cfAttempts
            .getWithAnswers(mergeCandidate.id)
            .then((r) => ({ id: r.attempt.id }))
            .catch(() => null)
        : (
            await supabase
              .from('attempts')
              .select('id')
              .eq('id', mergeCandidate.id)
              .eq('user_id', userId)
              .maybeSingle()
          ).data;

      if (existingTarget?.id) {
        mergeTargetAttemptId = existingTarget.id;
      } else {
        removeRecentOmrAttempt(userId, mergeCandidate.id);
      }
    }
  }

  upsertRecentOmrAttempt(userId, {
    id: attemptId!,
    quizId: selectedQuiz.id,
    fingerprint: currentFingerprint,
    completedAt: nowIso,
  });

  let nextUploadedImagePath = uploadedImagePath;
  if (orientedCanvas && !nextUploadedImagePath) {
    const uploadedPath = await uploadAndPruneOmrScanImage({
      userId,
      attemptId: attemptId!,
      orientedCanvas,
    });
    if (uploadedPath) {
      nextUploadedImagePath = uploadedPath;
    }
  }
  rememberLocalOmrFingerprint(userId, currentFingerprint);
  invalidateCache('leaderboard:');
  invalidateCache('dashboard:');
  invalidateCache('user-progress:');

  return {
    status: 'saved',
    attemptId: attemptId!,
    mergeTargetAttemptId,
    uploadedImagePath: nextUploadedImagePath,
  };
}

export async function mergeOmrAttemptInUserCloud(params: {
  userId: string;
  targetId: string;
  duplicateNewId: string | null;
  selectedQuiz: Quiz;
  gradedQuestions: Question[];
  answersByQuestionNumber: Record<number, number | null>;
  tfAnswersByQuestionNumber: Record<number, TrueFalseSelectionTuple>;
  shortAnswersByQuestionNumber: Record<number, string>;
  multiAnswersByQuestionNumber: Record<number, number[]>;
  resolveDropdownAnswersMap: (q: Question, qNum: number) => Record<string, string>;
  isEducationPsychQuiz: boolean;
  scoreOutOf10: number;
  correctCount: number;
  currentFingerprint: string;
  orientedCanvas?: HTMLCanvasElement;
  uploadedImagePath: string | null;
}): Promise<{
  ok: boolean;
  errorMessage?: string;
  uploadedImagePath: string | null;
}> {
  const {
    userId,
    targetId,
    duplicateNewId,
    selectedQuiz,
    gradedQuestions,
    answersByQuestionNumber,
    tfAnswersByQuestionNumber,
    shortAnswersByQuestionNumber,
    multiAnswersByQuestionNumber,
    resolveDropdownAnswersMap,
    isEducationPsychQuiz,
    scoreOutOf10,
    correctCount,
    currentFingerprint,
    orientedCanvas,
    uploadedImagePath,
  } = params;

  const nowIso = new Date().toISOString();
  const mergeAnswerPayloads = buildOmrAnswerPayloads({
    gradedQuestions,
    answersByQuestionNumber,
    tfAnswersByQuestionNumber,
    shortAnswersByQuestionNumber,
    multiAnswersByQuestionNumber,
    resolveDropdownAnswersMap,
    isEducationPsychQuiz,
  });

  if (isCfPrimaryActive()) {
    await cfAttempts.update(targetId, {
      score: scoreOutOf10,
      correct_count: correctCount,
      total_questions: gradedQuestions.length,
      completed_at: nowIso,
      answers: mergeAnswerPayloads,
    });
  } else {
    const { error: uErr } = await supabase
      .from('attempts')
      .update({
        score: scoreOutOf10,
        correct_count: correctCount,
        total_questions: gradedQuestions.length,
        completed_at: nowIso,
      })
      .eq('id', targetId)
      .eq('user_id', userId);

    if (uErr) {
      return {
        ok: false,
        errorMessage: `Không thể ghi đè lên lượt chấm trước đó: ${uErr.message}`,
        uploadedImagePath,
      };
    }

    const { error: delAnsErr } = await supabase
      .from('attempt_answers')
      .delete()
      .eq('attempt_id', targetId);

    if (delAnsErr) {
      return {
        ok: false,
        errorMessage: `Không thể cập nhật chi tiết câu trả lời: ${delAnsErr.message}`,
        uploadedImagePath,
      };
    }

    const answerRows = mergeAnswerPayloads.map((row) => ({
      attempt_id: targetId,
      ...row,
    }));
    const { error: insAnsErr } = await supabase.from('attempt_answers').insert(answerRows);
    if (insAnsErr) {
      return {
        ok: false,
        errorMessage: `Không thể ghi chi tiết câu trả lời mới: ${insAnsErr.message}`,
        uploadedImagePath,
      };
    }
  }

  try {
    await syncUserWrongBankBatch({
      userId,
      mode: 'omr',
      entries: mergeAnswerPayloads.map((row) => ({
        questionId: row.question_id,
        quizId: selectedQuiz.id,
        isCorrect: row.is_correct,
        isAnswered: true,
      })),
    });
  } catch (wbErr) {
    console.warn('[OMR] Không thể đồng bộ wrong_bank sau khi gộp:', wbErr);
  }

  let nextUploadedImagePath = uploadedImagePath;
  if (duplicateNewId && duplicateNewId !== targetId) {
    if (isCfPrimaryActive()) {
      await cfAttempts.remove(duplicateNewId);
    } else {
      await supabase.from('attempt_answers').delete().eq('attempt_id', duplicateNewId);
      const { error: delDupErr } = await supabase
        .from('attempts')
        .delete()
        .eq('id', duplicateNewId)
        .eq('user_id', userId);

      if (delDupErr) {
        return {
          ok: false,
          errorMessage: `Đã ghi đè lượt trước đó nhưng chưa xóa được bản sao mới: ${delDupErr.message}`,
          uploadedImagePath: nextUploadedImagePath,
        };
      }
    }
    if (nextUploadedImagePath) {
      await supabase.storage.from(OMR_SCAN_BUCKET).remove([nextUploadedImagePath]);
      nextUploadedImagePath = null;
    }
    removeRecentOmrAttempt(userId, duplicateNewId);
  }

  if (orientedCanvas) {
    const mergedImgPath = await uploadAndPruneOmrScanImage({
      userId,
      attemptId: targetId,
      orientedCanvas,
    });
    if (mergedImgPath) {
      nextUploadedImagePath = mergedImgPath;
    }
  }

  upsertRecentOmrAttempt(userId, {
    id: targetId,
    quizId: selectedQuiz.id,
    fingerprint: currentFingerprint,
    completedAt: nowIso,
  });
  rememberLocalOmrFingerprint(userId, currentFingerprint);
  invalidateCache('leaderboard:');
  invalidateCache('dashboard:');
  invalidateCache('user-progress:');

  return { ok: true, uploadedImagePath: nextUploadedImagePath };
}

export function persistGuestOmrAttempt(params: {
  selectedQuiz: Quiz;
  gradedQuestions: Question[];
  answersByQuestionNumber: Record<number, number | null>;
  tfAnswersByQuestionNumber: Record<number, TrueFalseSelectionTuple>;
  shortAnswersByQuestionNumber: Record<number, string>;
  isEducationPsychQuiz: boolean;
  scoreOutOf10: number;
  correctCount: number;
  estimatedSeconds: number;
  currentFingerprint: string;
  forceNew: boolean;
  existingGuestAttemptId: string | null;
}): {
  status: 'duplicate' | 'saved';
  guestAttemptId?: string;
  isUpdatingExisting: boolean;
  mergeTargetAttemptId: string | null;
} {
  const {
    selectedQuiz,
    gradedQuestions,
    answersByQuestionNumber,
    tfAnswersByQuestionNumber,
    shortAnswersByQuestionNumber,
    isEducationPsychQuiz,
    scoreOutOf10,
    correctCount,
    estimatedSeconds,
    currentFingerprint,
    forceNew,
    existingGuestAttemptId,
  } = params;

  if (!existingGuestAttemptId && !forceNew) {
    const hasLocalDup = readLocalOmrFingerprints(undefined).includes(currentFingerprint);
    const hasGuestStoreDup =
      !hasLocalDup &&
      getGuestAttempts()
        .filter((a) => a.quiz_id === selectedQuiz.id)
        .slice(0, 5)
        .some(
          (a) =>
            buildFingerprintFromAnswerPairs(selectedQuiz.id, gradedQuestions, a.answers) ===
            currentFingerprint,
        );

    if (hasLocalDup || hasGuestStoreDup) {
      rememberLocalOmrFingerprint(undefined, currentFingerprint);
      return {
        status: 'duplicate',
        isUpdatingExisting: false,
        mergeTargetAttemptId: null,
      };
    }
  }

  const isUpdatingExisting = Boolean(existingGuestAttemptId);
  const mergeCandidate =
    !isUpdatingExisting && !forceNew
      ? findRecentMergeableOmrAttempt(undefined, selectedQuiz.id, currentFingerprint)
      : null;
  const guestTargetValid =
    mergeCandidate && getGuestAttempts().some((a) => a.id === mergeCandidate.id);

  const nowIso = new Date().toISOString();
  const saved = saveGuestAttempt(
    {
      id: existingGuestAttemptId || undefined,
      completed_at: nowIso,
      quiz_id: selectedQuiz.id,
      quiz_title: selectedQuiz.title,
      course_id: selectedQuiz.course?.id ?? selectedQuiz.course_id ?? null,
      course_code: selectedQuiz.course?.code,
      course_name: selectedQuiz.course?.name || 'Khác',
      course_category: selectedQuiz.course?.category,
      mode: 'study',
      score: scoreOutOf10,
      correct_count: correctCount,
      total_questions: gradedQuestions.length,
      duration_seconds: estimatedSeconds,
      tab_switch_count: 0,
      answers: gradedQuestions.map((q, idx) => {
        const qNum = idx + 1;
        if (isTrueFalseQuestion(q)) {
          const tfSelected = normalizeTrueFalseSelection(
            tfAnswersByQuestionNumber[qNum],
            q.options.length,
          );
          const evalRes = evaluateQuestionResult(
            q,
            { tfSelected },
            { isEducationPsych: isEducationPsychQuiz },
          );
          return {
            question_id: q.id,
            selected_index: null,
            tf_selected: tfSelected,
            short_answer_text: null,
            earned_ratio: evalRes.earnedRatio,
            is_correct: evalRes.isFullyCorrect,
          };
        }
        if (isShortAnswerQuestion(q)) {
          const rawText = (shortAnswersByQuestionNumber[qNum] ?? '').trim();
          const evalRes = evaluateQuestionResult(
            q,
            { shortAnswerText: rawText || null },
            { isEducationPsych: isEducationPsychQuiz },
          );
          return {
            question_id: q.id,
            selected_index: null,
            tf_selected: null,
            short_answer_text: rawText || null,
            earned_ratio: evalRes.earnedRatio,
            is_correct: evalRes.isFullyCorrect,
          };
        }
        const selected = answersByQuestionNumber[qNum] ?? null;
        const evalRes = evaluateQuestionResult(q, { selectedIndex: selected });
        return {
          question_id: q.id,
          selected_index: selected,
          tf_selected: null,
          short_answer_text: null,
          earned_ratio: evalRes.earnedRatio,
          is_correct: evalRes.isFullyCorrect,
        };
      }),
    },
    { syncMode: 'omr' },
  );

  let mergeTargetAttemptId: string | null = null;
  if (!isUpdatingExisting && !forceNew) {
    if (guestTargetValid && mergeCandidate && mergeCandidate.id !== saved.id) {
      mergeTargetAttemptId = mergeCandidate.id;
    } else if (mergeCandidate && !guestTargetValid) {
      removeRecentOmrAttempt(undefined, mergeCandidate.id);
    }
  }

  upsertRecentOmrAttempt(undefined, {
    id: saved.id,
    quizId: selectedQuiz.id,
    fingerprint: currentFingerprint,
    completedAt: nowIso,
  });
  rememberLocalOmrFingerprint(undefined, currentFingerprint);

  return {
    status: 'saved',
    guestAttemptId: saved.id,
    isUpdatingExisting,
    mergeTargetAttemptId,
  };
}

export function mergeGuestOmrAttempt(params: {
  targetId: string;
  duplicateNewId: string | null;
  selectedQuiz: Quiz;
  gradedQuestions: Question[];
  answersByQuestionNumber: Record<number, number | null>;
  tfAnswersByQuestionNumber: Record<number, TrueFalseSelectionTuple>;
  shortAnswersByQuestionNumber: Record<number, string>;
  isEducationPsychQuiz: boolean;
  scoreOutOf10: number;
  correctCount: number;
  estimatedSeconds: number;
  currentFingerprint: string;
}) {
  const {
    targetId,
    duplicateNewId,
    selectedQuiz,
    gradedQuestions,
    answersByQuestionNumber,
    tfAnswersByQuestionNumber,
    shortAnswersByQuestionNumber,
    isEducationPsychQuiz,
    scoreOutOf10,
    correctCount,
    estimatedSeconds,
    currentFingerprint,
  } = params;

  const nowIso = new Date().toISOString();
  saveGuestAttempt({
    id: targetId,
    completed_at: nowIso,
    quiz_id: selectedQuiz.id,
    quiz_title: selectedQuiz.title,
    course_id: selectedQuiz.course?.id ?? selectedQuiz.course_id ?? null,
    course_code: selectedQuiz.course?.code,
    course_name: selectedQuiz.course?.name || 'Khác',
    course_category: selectedQuiz.course?.category,
    mode: 'study',
    score: scoreOutOf10,
    correct_count: correctCount,
    total_questions: gradedQuestions.length,
    duration_seconds: estimatedSeconds,
    tab_switch_count: 0,
    answers: gradedQuestions.map((q, idx) => {
      const qNum = idx + 1;
      if (isTrueFalseQuestion(q)) {
        const tfSelected = normalizeTrueFalseSelection(
          tfAnswersByQuestionNumber[qNum],
          q.options.length,
        );
        const evalRes = evaluateQuestionResult(
          q,
          { tfSelected },
          { isEducationPsych: isEducationPsychQuiz },
        );
        return {
          question_id: q.id,
          selected_index: null,
          tf_selected: tfSelected,
          short_answer_text: null,
          earned_ratio: evalRes.earnedRatio,
          is_correct: evalRes.isFullyCorrect,
        };
      }
      if (isShortAnswerQuestion(q)) {
        const rawText = (shortAnswersByQuestionNumber[qNum] ?? '').trim();
        const evalRes = evaluateQuestionResult(
          q,
          { shortAnswerText: rawText || null },
          { isEducationPsych: isEducationPsychQuiz },
        );
        return {
          question_id: q.id,
          selected_index: null,
          tf_selected: null,
          short_answer_text: rawText || null,
          earned_ratio: evalRes.earnedRatio,
          is_correct: evalRes.isFullyCorrect,
        };
      }
      const selected = answersByQuestionNumber[qNum] ?? null;
      const evalRes = evaluateQuestionResult(q, { selectedIndex: selected });
      return {
        question_id: q.id,
        selected_index: selected,
        tf_selected: null,
        short_answer_text: null,
        earned_ratio: evalRes.earnedRatio,
        is_correct: evalRes.isFullyCorrect,
      };
    }),
  });

  if (duplicateNewId && duplicateNewId !== targetId) {
    deleteGuestAttempt(duplicateNewId);
    removeRecentOmrAttempt(undefined, duplicateNewId);
  }

  upsertRecentOmrAttempt(undefined, {
    id: targetId,
    quizId: selectedQuiz.id,
    fingerprint: currentFingerprint,
    completedAt: nowIso,
  });
  rememberLocalOmrFingerprint(undefined, currentFingerprint);
}

export async function fetchOmrDirectoryQuizzes(): Promise<Quiz[]> {
  const { data, error } = await queryPublicWithFallback((client) =>
    client
      .from('quizzes')
      .select(
        'id, title, share_code, course_id, visibility, is_official, created_at, updated_at, course:courses(id, code, name, category), questions(count)',
      )
      .eq('visibility', 'public')
      .order('is_official', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(120),
  );
  if (error) throw error;
  return (
    (data as unknown as Array<Quiz & { questions?: Array<{ count: number }> }>) ?? []
  ).map((q) => ({
    ...q,
    question_count: q.questions?.[0]?.count ?? 0,
  }));
}

export async function fetchOmrQuizBundle(params: {
  targetQuizId: string;
  user?: { id: string; email?: string | null } | null;
}): Promise<{ quiz: Quiz; questions: Question[] } | null> {
  const { targetQuizId, user } = params;
  const qRes = await supabase
    .from('quizzes')
    .select(
      'id, course_id, title, description, author_id, visibility, share_code, time_limit_minutes, shuffle_questions, shuffle_options, source_type, difficulty, language, purpose, is_official, is_archived, is_author_featured, created_at, updated_at, course:courses(id, code, name, category, school), author:profiles!quizzes_author_id_fkey(id, full_name, student_class, faculty, school, avatar_url)',
    )
    .eq('id', targetQuizId)
    .maybeSingle();

  if (qRes.error || !qRes.data) {
    return null;
  }
  const loadedQuiz = qRes.data as unknown as Quiz;
  const isRecentlyUpdated =
    Boolean(loadedQuiz.updated_at) &&
    Date.now() - new Date(loadedQuiz.updated_at).getTime() < 5 * 60 * 1000;
  const canUsePublicCache =
    loadedQuiz.visibility === 'public' &&
    (!user || (user.id !== loadedQuiz.author_id && !isAdminEmail(user.email))) &&
    !isRecentlyUpdated;

  const omrQuestionsCacheKey = `omr:questions:${targetQuizId}:${loadedQuiz.updated_at || ''}`;
  let loadedQuestions: Question[] | null = null;
  if (canUsePublicCache) {
    const cached = getCached<Question[]>(omrQuestionsCacheKey, 10 * 60 * 1000, {
      persist: true,
    });
    if (cached && !cached.isStale) {
      loadedQuestions = cached.data;
    }
  }

  if (!loadedQuestions) {
    const questionCols =
      'id, quiz_id, question_type, passage, content, options, option_images, correct_index, correct_indices, tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index';
    const legacyQuestionCols =
      'id, quiz_id, question_type, passage, content, options, correct_index, correct_indices, tf_answers, short_answers, match_items, explanation, difficulty, image_url, order_index';
    const runQuestions = (client: typeof supabase) =>
      client
        .from('questions')
        .select((client === supabase ? legacyQuestionCols : questionCols) as '*')
        .eq('quiz_id', targetQuizId)
        .order('order_index');
    const qsRes = canUsePublicCache
      ? await queryPublicWithFallback(runQuestions)
      : await runQuestions(supabase);
    loadedQuestions = (qsRes.data as Question[]) ?? [];
    if (canUsePublicCache && loadedQuestions.length > 0) {
      setCached(omrQuestionsCacheKey, loadedQuestions, { persist: true });
    }
  }

  return { quiz: loadedQuiz, questions: loadedQuestions };
}

export function extractAnswersFromOmrScan(result: OmrScanResult) {
  const answersByQuestionNumber: Record<number, number | null> = {};
  for (const q of result.questions) {
    answersByQuestionNumber[q.questionNumber] = q.selectedIndex;
  }
  const tfAnswersByQuestionNumber: Record<number, TrueFalseSelectionTuple> = {};
  for (const tfQ of result.tfQuestions || []) {
    tfAnswersByQuestionNumber[tfQ.questionNumber] = tfQ.subItems.map(
      (s) => s.selectedValue,
    ) as TrueFalseSelectionTuple;
  }
  const shortAnswersByQuestionNumber: Record<number, string> = {};
  for (const saQ of result.shortQuestions || []) {
    shortAnswersByQuestionNumber[saQ.questionNumber] = saQ.value;
  }
  const multiAnswersByQuestionNumber: Record<number, number[]> = {};
  for (const q of result.questions) {
    if (q.isMultiSelect) {
      multiAnswersByQuestionNumber[q.questionNumber] = q.selectedIndices ?? [];
    }
  }
  for (const mQ of result.multiQuestions || []) {
    multiAnswersByQuestionNumber[mQ.questionNumber] = mQ.selectedIndices ?? [];
  }
  const dropdownChoiceIdxByQuestionNumber: Record<number, (number | null)[]> = {};
  for (const ddQ of result.dropdownQuestions || []) {
    dropdownChoiceIdxByQuestionNumber[ddQ.questionNumber] = ddQ.subItems.map(
      (s) => s.selectedChoiceIndex,
    );
  }
  return {
    answersByQuestionNumber,
    tfAnswersByQuestionNumber,
    shortAnswersByQuestionNumber,
    multiAnswersByQuestionNumber,
    dropdownChoiceIdxByQuestionNumber,
  };
}

export async function scanCapturedOmrSource(params: {
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement;
  selectedQuiz: Quiz | null;
  questions: Question[];
  enableLocalRefinement: boolean;
  onAutoLoadQuizById: (quizId: string) => Promise<{ quiz: Quiz; questions: Question[] } | null>;
}): Promise<{ finalScan: OmrScanResult; shouldPromptQuizPicker: boolean }> {
  const { source, selectedQuiz, questions, enableLocalRefinement, onAutoLoadQuizById } = params;
  const currentSplit = questions.length > 0 ? splitQuestionsForOmr(questions, selectedQuiz) : null;
  const fallbackCount = questions.length > 0 ? questions.length : 40;
  const initialScan = runFullOmrScan({
    source,
    fallbackTotalQuestions: fallbackCount,
    knownTotalQuestions: currentSplit ? currentSplit.orderedQuestions.length : undefined,
    knownMcqCount: currentSplit ? currentSplit.mcqCount : undefined,
    knownMultiCount: currentSplit ? currentSplit.multiCount : undefined,
    knownTfCount: currentSplit ? currentSplit.tfCount : undefined,
    knownShortCount: currentSplit ? currentSplit.shortCount : undefined,
    knownDropdownCount: currentSplit ? currentSplit.dropdownCount : undefined,
    knownMultiOptionCounts: currentSplit ? currentSplit.multiOptionCounts : undefined,
    knownTfStatementCounts: currentSplit ? currentSplit.tfStatementCounts : undefined,
    knownDropdownSpecs: currentSplit ? currentSplit.dropdownSpecs : undefined,
    enableLocalRefinement,
  });

  let activeQuiz = selectedQuiz;
  let activeQuestions = questions;

  if (initialScan.qrPayload?.quizId) {
    if (!activeQuiz || activeQuiz.id !== initialScan.qrPayload.quizId) {
      const loaded = await onAutoLoadQuizById(initialScan.qrPayload.quizId);
      if (loaded) {
        activeQuiz = loaded.quiz;
        activeQuestions = loaded.questions;
      }
    }
    const exactSplit =
      activeQuestions.length > 0 ? splitQuestionsForOmr(activeQuestions, activeQuiz) : null;
    const exactMcq = exactSplit
      ? exactSplit.mcqCount
      : (initialScan.qrPayload.mcqCount ?? initialScan.detectedMcqCount);
    const exactMulti = exactSplit
      ? exactSplit.multiCount
      : (initialScan.qrPayload.multiCount ?? initialScan.detectedMultiCount);
    const exactTf = exactSplit
      ? exactSplit.tfCount
      : (initialScan.qrPayload.tfCount ?? initialScan.detectedTfCount);
    const exactShort = exactSplit
      ? exactSplit.shortCount
      : (initialScan.qrPayload.shortCount ?? initialScan.detectedShortCount);
    const exactDropdown = exactSplit
      ? exactSplit.dropdownCount
      : (initialScan.qrPayload.dropdownCount ?? initialScan.detectedDropdownCount);
    const exactTfCounts = exactSplit
      ? exactSplit.tfStatementCounts
      : (initialScan.qrPayload.tfStatementCounts ?? initialScan.detectedTfStatementCounts);
    const exactTotal = exactMcq + exactMulti + exactTf + exactShort + exactDropdown;

    const sameTfCounts =
      exactTfCounts.length === initialScan.detectedTfStatementCounts.length &&
      exactTfCounts.every((v, idx) => v === initialScan.detectedTfStatementCounts[idx]);

    if (
      exactMcq !== initialScan.detectedMcqCount ||
      exactMulti !== initialScan.detectedMultiCount ||
      exactTf !== initialScan.detectedTfCount ||
      exactShort !== initialScan.detectedShortCount ||
      exactDropdown !== initialScan.detectedDropdownCount ||
      !sameTfCounts
    ) {
      const regraded = gradeOrientedOmrCanvas({
        orientedCanvas: initialScan.orientedCanvas,
        corners: initialScan.corners,
        totalQuestions: exactTotal,
        mcqCount: exactMcq,
        multiCount: exactMulti,
        tfCount: exactTf,
        shortCount: exactShort,
        dropdownCount: exactDropdown,
        multiOptionCounts: exactSplit?.multiOptionCounts,
        tfStatementCounts: exactTfCounts,
        dropdownSpecs: exactSplit?.dropdownSpecs,
        qrPayload: initialScan.qrPayload,
        rotationAppliedDeg: initialScan.rotationAppliedDeg,
        autoDetectedCorners: initialScan.autoDetectedCorners,
        enableLocalRefinement,
      });
      return { finalScan: regraded, shouldPromptQuizPicker: false };
    }
    return { finalScan: initialScan, shouldPromptQuizPicker: false };
  }

  return { finalScan: initialScan, shouldPromptQuizPicker: !activeQuiz };
}

export function regradeOmrWithCorners(params: {
  scanResult: OmrScanResult;
  nextCorners: OmrMarkerQuad;
  questions: Question[];
  selectedQuiz: Quiz | null;
  enableLocalRefinement: boolean;
  overrideLocalRefinement?: boolean;
}): OmrScanResult {
  const {
    scanResult,
    nextCorners,
    questions,
    selectedQuiz,
    enableLocalRefinement,
    overrideLocalRefinement,
  } = params;

  const split = questions.length > 0 ? splitQuestionsForOmr(questions, selectedQuiz) : null;
  const targetMcq = split
    ? split.mcqCount
    : (scanResult.qrPayload?.mcqCount ?? scanResult.detectedMcqCount);
  const targetMulti = split
    ? split.multiCount
    : (scanResult.qrPayload?.multiCount ?? scanResult.detectedMultiCount);
  const targetTf = split
    ? split.tfCount
    : (scanResult.qrPayload?.tfCount ?? scanResult.detectedTfCount);
  const targetShort = split
    ? split.shortCount
    : (scanResult.qrPayload?.shortCount ?? scanResult.detectedShortCount);
  const targetDropdown = split
    ? split.dropdownCount
    : (scanResult.qrPayload?.dropdownCount ?? scanResult.detectedDropdownCount);
  const targetTfCounts = split
    ? split.tfStatementCounts
    : (scanResult.qrPayload?.tfStatementCounts ?? scanResult.detectedTfStatementCounts);
  const hasKnownTotals = targetMcq + targetMulti + targetTf + targetShort + targetDropdown > 0;
  const totalCount = hasKnownTotals
    ? targetMcq + targetMulti + targetTf + targetShort + targetDropdown
    : scanResult.qrPayload?.totalQuestions || scanResult.detectedLayoutQuestions || 40;
  const useLocal =
    overrideLocalRefinement !== undefined ? overrideLocalRefinement : enableLocalRefinement;

  return gradeOrientedOmrCanvas({
    orientedCanvas: scanResult.orientedCanvas,
    corners: nextCorners,
    totalQuestions: totalCount,
    mcqCount: hasKnownTotals ? targetMcq : undefined,
    multiCount: hasKnownTotals ? targetMulti : undefined,
    tfCount: hasKnownTotals ? targetTf : undefined,
    shortCount: hasKnownTotals ? targetShort : undefined,
    dropdownCount: hasKnownTotals ? targetDropdown : undefined,
    multiOptionCounts: split?.multiOptionCounts,
    tfStatementCounts: targetTf > 0 ? targetTfCounts : undefined,
    dropdownSpecs: split?.dropdownSpecs,
    qrPayload: scanResult.qrPayload,
    rotationAppliedDeg: scanResult.rotationAppliedDeg,
    autoDetectedCorners:
      overrideLocalRefinement !== undefined ? scanResult.autoDetectedCorners : false,
    enableLocalRefinement: useLocal,
  });
}

export function computeOmrGradingSummary(params: {
  gradedQuestions: Question[];
  answersByQuestionNumber: Record<number, number | null>;
  tfAnswersByQuestionNumber: Record<number, TrueFalseSelectionTuple>;
  shortAnswersByQuestionNumber: Record<number, string>;
  multiAnswersByQuestionNumber: Record<number, number[]>;
  resolveDropdownAnswersMap: (q: Question, qNum: number) => Record<string, string>;
  isEducationPsychQuiz: boolean;
  isMatrixTheoryQuiz: boolean;
}) {
  const {
    gradedQuestions,
    answersByQuestionNumber,
    tfAnswersByQuestionNumber,
    shortAnswersByQuestionNumber,
    multiAnswersByQuestionNumber,
    resolveDropdownAnswersMap,
    isEducationPsychQuiz,
    isMatrixTheoryQuiz,
  } = params;

  const mcqById: Record<string, number | undefined> = {};
  const tfById: Record<string, TrueFalseSelectionTuple | undefined> = {};
  const shortById: Record<string, string | undefined> = {};
  const multiById: Record<string, number[] | undefined> = {};
  const dropdownById: Record<string, Record<string, string> | undefined> = {};
  let wrong = 0;
  let blank = 0;

  gradedQuestions.forEach((q, idx) => {
    const qNum = idx + 1;
    if (isTrueFalseQuestion(q)) {
      const tfSel = normalizeTrueFalseSelection(tfAnswersByQuestionNumber[qNum], q.options.length);
      tfById[q.id] = tfSel;
      const ev = evaluateQuestionResult(
        q,
        { tfSelected: tfSel },
        { isEducationPsych: isEducationPsychQuiz },
      );
      if (!ev.isAnsweredAny) blank++;
      else if (!ev.isFullyCorrect) wrong++;
    } else if (isShortAnswerQuestion(q)) {
      const rawText = (shortAnswersByQuestionNumber[qNum] ?? '').trim();
      if (rawText) shortById[q.id] = rawText;
      const ev = evaluateQuestionResult(
        q,
        { shortAnswerText: rawText || null },
        { isEducationPsych: isEducationPsychQuiz, isMatrixTheory: isMatrixTheoryQuiz },
      );
      if (!ev.isAnsweredAny) blank++;
      else if (!ev.isFullyCorrect) wrong++;
    } else if (isMultiSelectQuestion(q)) {
      const pickedIndices = multiAnswersByQuestionNumber[qNum] ?? [];
      if (pickedIndices.length > 0) multiById[q.id] = pickedIndices;
      const ev = evaluateQuestionResult(q, { selectedIndices: pickedIndices });
      if (!ev.isAnsweredAny) blank++;
      else if (!ev.isFullyCorrect) wrong++;
    } else if (isDropdownMatchQuestion(q)) {
      const matchMap = resolveDropdownAnswersMap(q, qNum);
      if (Object.keys(matchMap).length > 0) dropdownById[q.id] = matchMap;
      const ev = evaluateQuestionResult(q, { matchAnswers: matchMap });
      if (!ev.isAnsweredAny) blank++;
      else if (!ev.isFullyCorrect) wrong++;
    } else {
      const picked = answersByQuestionNumber[qNum] ?? null;
      if (picked !== null && picked !== undefined) mcqById[q.id] = picked;
      const ev = evaluateQuestionResult(q, { selectedIndex: picked });
      if (!ev.isAnsweredAny) blank++;
      else if (!ev.isFullyCorrect) wrong++;
    }
  });

  const session = summarizeSessionResults(gradedQuestions, mcqById, tfById, {
    isEducationPsych: isEducationPsychQuiz,
    isMatrixTheory: isMatrixTheoryQuiz,
    shortAnswers: shortById,
    multiSelectAnswers: multiById,
    dropdownMatchAnswers: dropdownById,
  });

  return {
    ...session,
    total: gradedQuestions.length,
    correct: session.fullCorrectCount,
    wrong,
    blank,
    scoreOutOf10: session.scoreOutOf10,
  };
}

export function regradeOmrWithManualQuiz(params: {
  scanResult: OmrScanResult;
  quiz: Quiz;
  questions: Question[];
  enableLocalRefinement: boolean;
}): OmrScanResult {
  const { scanResult, quiz, questions, enableLocalRefinement } = params;
  const split = splitQuestionsForOmr(questions, quiz);
  return gradeOrientedOmrCanvas({
    orientedCanvas: scanResult.orientedCanvas,
    corners: scanResult.corners,
    totalQuestions: split.orderedQuestions.length || 40,
    mcqCount: split.orderedQuestions.length > 0 ? split.mcqCount : 40,
    multiCount: split.orderedQuestions.length > 0 ? split.multiCount : 0,
    tfCount: split.orderedQuestions.length > 0 ? split.tfCount : 0,
    shortCount: split.orderedQuestions.length > 0 ? split.shortCount : 0,
    dropdownCount: split.orderedQuestions.length > 0 ? split.dropdownCount : 0,
    multiOptionCounts: split.orderedQuestions.length > 0 ? split.multiOptionCounts : undefined,
    tfStatementCounts: split.orderedQuestions.length > 0 ? split.tfStatementCounts : undefined,
    dropdownSpecs: split.orderedQuestions.length > 0 ? split.dropdownSpecs : undefined,
    qrPayload: scanResult.qrPayload,
    rotationAppliedDeg: scanResult.rotationAppliedDeg,
    autoDetectedCorners: scanResult.autoDetectedCorners,
    enableLocalRefinement,
  });
}

export async function submitOmrQuestionReport(params: {
  userId: string;
  questionId: string;
  reason: string;
}): Promise<boolean> {
  const { userId, questionId, reason } = params;
  const cleanReason = reason.trim();
  if (!cleanReason) return false;
  if (isCfPrimaryActive()) {
    try {
      await cfReports.submit(questionId, cleanReason);
      return true;
    } catch {
      return false;
    }
  }
  const { error } = await supabase.from('question_reports').insert({
    question_id: questionId,
    reporter_id: userId,
    reason: cleanReason,
  });
  return !error;
}

export async function printOmrSampleSheet(params: {
  selectedQuiz: Quiz;
  gradedQuestionsCount: number;
  omrSplit: ReturnType<typeof splitQuestionsForOmr>;
  printQrUrl: string;
  onQrGenerated: (url: string) => void;
  onBefore: () => void;
  onAfter: () => void;
}) {
  const {
    selectedQuiz,
    gradedQuestionsCount,
    omrSplit,
    printQrUrl,
    onQrGenerated,
    onBefore,
    onAfter,
  } = params;
  if (!printQrUrl) {
    try {
      const url = await generateOmrQrDataUrl({
        quizId: selectedQuiz.id,
        shareCode: selectedQuiz.share_code,
        totalQuestions: gradedQuestionsCount,
        mcqCount: omrSplit.mcqCount,
        tfCount: omrSplit.tfCount,
        shortCount: omrSplit.shortCount,
        tfStatementCounts: omrSplit.tfStatementCounts,
      });
      onQrGenerated(url);
    } catch {
      // ignore and print
    }
  }
  const coursePart = sanitizeFileTitle(selectedQuiz.course?.name || 'Tong hop') || 'Tong hop';
  const codePart = sanitizeFileTitle(selectedQuiz.share_code || selectedQuiz.id) || 'DE';
  await printWithKatexReady({
    fileTitle: `HNUE Quiz - OMR - ${coursePart} - ${codePart}`,
    onBefore,
    onAfter,
  });
}

export function filterOmrDirectoryQuizzes(
  quizList: Quiz[],
  quizSearch: string,
  targetDetectedClusters: number | null,
): Quiz[] {
  const qNorm = normalizeVietnamese(quizSearch);
  const matches = qNorm
    ? quizList.filter((q) =>
        normalizeVietnamese(
          `${q.title} ${q.share_code} ${q.course?.code || ''} ${q.course?.name || ''}`,
        ).includes(qNorm),
      )
    : quizList;

  if (targetDetectedClusters && targetDetectedClusters > 0) {
    return [...matches]
      .sort((a, b) => {
        const aMatch =
          Math.ceil(Math.min(a.question_count ?? 0, OMR_MAX_QUESTIONS) / 10) ===
          targetDetectedClusters
            ? 1
            : 0;
        const bMatch =
          Math.ceil(Math.min(b.question_count ?? 0, OMR_MAX_QUESTIONS) / 10) ===
          targetDetectedClusters
            ? 1
            : 0;
        return bMatch - aMatch;
      })
      .slice(0, 30);
  }

  return matches.slice(0, 30);
}

export async function downloadOmrScannedJpg(
  orientedCanvas: HTMLCanvasElement,
  shareCode?: string | null,
) {
  const blob = await exportOmrScanAsJpgBlob(orientedCanvas, 0.88);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const codePart = sanitizeFileTitle(shareCode || 'phieu-omr') || 'phieu-omr';
  const datePart = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `HNUE-OMR-${codePart}-${datePart}.jpg`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildOmrSessionEntry(params: {
  studentNameInput: string;
  sessionCount: number;
  selectedQuiz: Quiz;
  gradingSummary: {
    scoreOutOf10: number;
    correct: number;
    wrong: number;
    blank: number;
    total: number;
  };
}): OmrSessionResultRow {
  const { studentNameInput, sessionCount, selectedQuiz, gradingSummary } = params;
  const label = studentNameInput.trim() || `Thí sinh #${sessionCount + 1}`;
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    studentName: label,
    quizTitle: selectedQuiz.title,
    quizCode: selectedQuiz.share_code || '',
    score10: gradingSummary.scoreOutOf10,
    correct: gradingSummary.correct,
    wrong: gradingSummary.wrong,
    blank: gradingSummary.blank,
    total: gradingSummary.total,
    timestamp: new Date().toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
  };
}
