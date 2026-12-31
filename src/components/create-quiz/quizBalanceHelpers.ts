import {
  shouldLockOptionShuffle,
  TRUE_FALSE_MAX_SUB_ITEMS,
  TRUE_FALSE_MIN_SUB_ITEMS,
} from '../../lib/scoring';
import type { DraftQuestion } from '../../types/database';

function makeTempId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Xáo trộn vị trí phương án (2–6 lựa chọn, chuẩn nhất 3 hoặc 4 lựa chọn) của các câu MCQ
 * sao cho phân bổ đáp án đúng đồng đều nhất có thể, đồng thời giữ nguyên nội dung từng phương án.
 */
export function balanceMcqAnswerPositions(questions: DraftQuestion[]): {
  questions: DraftQuestion[];
  counts: [number, number, number, number];
  changedCount: number;
  mcqCount: number;
} {
  const mcqIndicesByOptCount = new Map<number, number[]>();
  let totalMcqCount = 0;

  questions.forEach((q, idx) => {
    if (
      q.question_type === 'mcq' &&
      Array.isArray(q.options) &&
      q.options.length >= 2 &&
      q.options.length <= 6 &&
      !shouldLockOptionShuffle(q)
    ) {
      const len = q.options.length;
      const bucket = mcqIndicesByOptCount.get(len) ?? [];
      bucket.push(idx);
      mcqIndicesByOptCount.set(len, bucket);
      totalMcqCount += 1;
    }
  });

  if (totalMcqCount === 0) {
    return {
      questions,
      counts: [0, 0, 0, 0],
      changedCount: 0,
      mcqCount: 0,
    };
  }

  const targetByQuestionIdx = new Map<number, number>();
  for (const [optLen, indices] of mcqIndicesByOptCount.entries()) {
    const shuffledOrder = [...indices];
    for (let i = shuffledOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffledOrder[i], shuffledOrder[j]] = [shuffledOrder[j], shuffledOrder[i]];
    }
    shuffledOrder.forEach((qIdx, pos) => {
      targetByQuestionIdx.set(qIdx, pos % optLen);
    });
  }

  let changedCount = 0;
  const counts: [number, number, number, number] = [0, 0, 0, 0];

  const nextQuestions = questions.map((q, idx) => {
    const targetIdx = targetByQuestionIdx.get(idx);
    if (targetIdx === undefined) return q;

    const optLen = q.options.length;
    const safeCorrectIdx =
      q.correct_index >= 0 && q.correct_index < optLen ? q.correct_index : 0;

    // Hoán vị chỉ số 0..optLen-1 giữ đồng bộ options, option_images và option_image_prompts
    const otherIndices = Array.from({ length: optLen }, (_, i) => i).filter(
      (i) => i !== safeCorrectIdx,
    );
    for (let i = otherIndices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [otherIndices[i], otherIndices[j]] = [otherIndices[j], otherIndices[i]];
    }

    const slotToOrigIdx: number[] = [];
    let dCursor = 0;
    for (let slot = 0; slot < optLen; slot++) {
      if (slot === targetIdx) {
        slotToOrigIdx.push(safeCorrectIdx);
      } else {
        slotToOrigIdx.push(otherIndices[dCursor++] ?? slot);
      }
    }

    const nextOptions = slotToOrigIdx.map((orig) => q.options[orig] ?? '');
    const nextOptionImages = Array.isArray(q.option_images)
      ? slotToOrigIdx.map((orig) => q.option_images?.[orig] ?? null)
      : undefined;
    const nextOptionImagePrompts = Array.isArray(q.option_image_prompts)
      ? slotToOrigIdx.map((orig) => q.option_image_prompts?.[orig] ?? '')
      : undefined;

    if (targetIdx < 4) {
      counts[targetIdx] += 1;
    }

    const optionsChanged = nextOptions.some((opt, i) => opt !== q.options[i]);
    if (targetIdx !== safeCorrectIdx || optionsChanged) {
      changedCount += 1;
    }

    return {
      ...q,
      options: nextOptions,
      ...(nextOptionImages ? { option_images: nextOptionImages } : {}),
      ...(nextOptionImagePrompts ? { option_image_prompts: nextOptionImagePrompts } : {}),
      correct_index: targetIdx,
    };
  });

  return {
    questions: nextQuestions,
    counts,
    changedCount,
    mcqCount: totalMcqCount,
  };
}

interface ParsedAnswerKeyEntry {
  mcqIndex?: number;
  tfAnswers?: boolean[];
  shortAnswer?: string;
}

function parseTrueFalseSequence(rawSeq: string): boolean[] | null {
  const tokens = rawSeq
    .toUpperCase()
    .replace(/[().,;:/\\|\-]+/g, ' ')
    .replace(/\b[A-J]\b(?=\s+[ĐDSTF])/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  // Also support compact string like "ĐSĐS" or "TFFT"
  if (tokens.length === 1 && /^[ĐDSTF]{2,10}$/.test(tokens[0])) {
    return tokens[0].split('').map((ch) => ch === 'Đ' || ch === 'D' || ch === 'T');
  }

  const bools: boolean[] = [];
  for (const tk of tokens) {
    if (tk === 'Đ' || tk === 'D' || tk === 'ĐÚNG' || tk === 'DUNG' || tk === 'T' || tk === 'TRUE') {
      bools.push(true);
    } else if (tk === 'S' || tk === 'SAI' || tk === 'F' || tk === 'FALSE') {
      bools.push(false);
    }
  }
  return bools.length >= TRUE_FALSE_MIN_SUB_ITEMS
    ? bools.slice(0, TRUE_FALSE_MAX_SUB_ITEMS)
    : null;
}

function extractAnswerKeyMap(raw: string): {
  bodyText: string;
  keyMap: Map<number, ParsedAnswerKeyEntry>;
} {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const keyMap = new Map<number, ParsedAnswerKeyEntry>();

  // Tìm tiêu đề bảng đáp án ở nửa sau văn bản
  let keyStartIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (
      /^(?:#+\s*)?(?:ĐÁP\s*ÁN|DAP\s*AN|BẢNG\s*ĐÁP\s*ÁN|ANSWER\s*KEY|ĐÁP\s*ÁN\s*THAM\s*KHẢO)\b[:\s-]*$/i.test(
        trimmed,
      )
    ) {
      keyStartIdx = i;
      break;
    }
  }

  const parseAnswerPairs = (textBlock: string) => {
    // 1. Dạng Đ/S: "21: Đ-S-Đ-S" hoặc "Câu 21: a-Đ, b-S, c-Đ, d-S"
    const tfRegex = /(?:^|\s|;)(?:Câu\s*)?(\d{1,3})\s*[:.\-]\s*([A-Ja-jĐđSsTtFf\s,.\-;/()]{3,40}?)(?=(?:\s+(?:Câu\s*)?\d{1,3}\s*[:.\-])|$|\n)/g;
    let m: RegExpExecArray | null;
    while ((m = tfRegex.exec(textBlock)) !== null) {
      const qNum = Number(m[1]);
      const val = m[2].trim();
      const parsedTf = parseTrueFalseSequence(val);
      if (parsedTf) {
        keyMap.set(qNum, { tfAnswers: parsedTf });
      }
    }

    // 2. Dạng MCQ: "1A 2B 3C" hoặc "1. A" hoặc "1-D" hoặc "Câu 1: B"
    const mcqRegex = /(?:^|[\s,;])(?:Câu\s*)?(\d{1,3})\s*[:.\-]?\s*([A-Da-d])(?![A-Za-z0-9])/g;
    while ((m = mcqRegex.exec(textBlock)) !== null) {
      const qNum = Number(m[1]);
      if (keyMap.has(qNum)) continue;
      const letterIdx = m[2].toUpperCase().charCodeAt(0) - 65;
      if (letterIdx >= 0 && letterIdx <= 3) {
        keyMap.set(qNum, { mcqIndex: letterIdx });
      }
    }

    // 3. Dạng TLN: "25: -2,5" hoặc "25. 2025"
    const shortRegex = /(?:^|\s|;)(?:Câu\s*)?(\d{1,3})\s*[:.\-]\s*(-?\d+(?:[.,]\d+)?)(?=(?:\s|$|;|,))/g;
    while ((m = shortRegex.exec(textBlock)) !== null) {
      const qNum = Number(m[1]);
      if (keyMap.has(qNum)) continue;
      keyMap.set(qNum, { shortAnswer: m[2].trim() });
    }
  };

  if (keyStartIdx !== -1) {
    const bodyText = lines.slice(0, keyStartIdx).join('\n');
    const keyBlock = lines.slice(keyStartIdx + 1).join('\n');
    parseAnswerPairs(keyBlock);
    return { bodyText, keyMap };
  }

  return { bodyText: raw.replace(/\r\n/g, '\n'), keyMap };
}

/**
 * Phân tích văn bản đề thi thô (copy từ Word/PDF/Text) thành danh sách DraftQuestion
 * hoàn toàn ở client-side, không tốn quota AI.
 */
export function parseRawQuizText(raw: string): DraftQuestion[] {
  const { bodyText, keyMap } = extractAnswerKeyMap(raw);
  const lines = bodyText.split('\n');

  const questionStartRe = /^(?:Câu(?:\s+hỏi)?|Question|Bài)\s+(\d{1,3})\s*[:.)\-]?\s*(.*)$/i;
  const partHeaderRe = /^(?:PHẦN|PART)\s+(?:I|II|III|IV|\d+)\b/i;

  const blocks: { num: number; lines: string[]; partHint?: 'mcq' | 'true_false' | 'short_answer' }[] = [];
  let currentPartHint: 'mcq' | 'true_false' | 'short_answer' | undefined;
  let currentBlock: { num: number; lines: string[]; partHint?: 'mcq' | 'true_false' | 'short_answer' } | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (currentBlock) currentBlock.lines.push('');
      continue;
    }

    if (partHeaderRe.test(trimmed)) {
      if (/đúng\s*[\/-]?\s*sai|true\s*[\/-]?\s*false/i.test(trimmed)) {
        currentPartHint = 'true_false';
      } else if (/trả\s*lời\s*ngắn|short\s*answer/i.test(trimmed)) {
        currentPartHint = 'short_answer';
      } else if (/nhiều\s*phương\s*án|4\s*lựa\s*chọn|multiple\s*choice/i.test(trimmed)) {
        currentPartHint = 'mcq';
      }
      continue;
    }

    const qMatch = trimmed.match(questionStartRe);
    if (qMatch) {
      if (currentBlock) blocks.push(currentBlock);
      currentBlock = {
        num: Number(qMatch[1]),
        lines: qMatch[2] ? [qMatch[2].trim()] : [],
        partHint: currentPartHint,
      };
      continue;
    }

    if (currentBlock) {
      currentBlock.lines.push(trimmed);
    }
  }
  if (currentBlock) blocks.push(currentBlock);

  // Fallback: nếu không có "Câu X:", thử tách theo "1. ..." hoặc "1) ..."
  if (blocks.length === 0) {
    const numLineRe = /^(\d{1,3})\s*[.)]\s+(.+)$/;
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      const m = trimmed.match(numLineRe);
      if (m) {
        if (currentBlock) blocks.push(currentBlock);
        currentBlock = { num: Number(m[1]), lines: [m[2].trim()] };
      } else if (currentBlock) {
        currentBlock.lines.push(trimmed);
      }
    }
    if (currentBlock) blocks.push(currentBlock);
  }

  const results: DraftQuestion[] = [];

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const block = blocks[bIdx];
    const qLines = [...block.lines];

    let inlineExplanation = '';
    let inlineAnswerRaw = '';

    // Tách Đáp án & Giải thích ở cuối block
    const contentAndOptionLines: string[] = [];
    let collectingExplanation = false;

    for (const line of qLines) {
      const ansMatch = line.match(
        /^(?:Đáp\s*án(?:\s*đúng)?|Đ\/A|Answer|Key)\s*[:\-]\s*(.+)$/i,
      );
      if (ansMatch) {
        inlineAnswerRaw = ansMatch[1].trim();
        collectingExplanation = false;
        continue;
      }

      const expMatch = line.match(
        /^(?:Giải\s*thích|Lời\s*giải|Hướng\s*dẫn(?:\s*giải)?|HD)\s*[:\-]\s*(.*)$/i,
      );
      if (expMatch) {
        inlineExplanation = expMatch[1].trim();
        collectingExplanation = true;
        continue;
      }

      if (collectingExplanation) {
        inlineExplanation = inlineExplanation ? `${inlineExplanation}\n${line}` : line;
      } else {
        contentAndOptionLines.push(line);
      }
    }

    // Tách phương án MCQ: hỗ trợ nhiều phương án trên 1 dòng (A. ... B. ... C. ... D. ...) hoặc từng dòng
    const joinedText = contentAndOptionLines.join('\n');
    const mcqSplitRegex = /(?:^|\s)(\*?[A-D])\s*[.)]\s+/g;
    const mcqMatches: { label: string; hasStar: boolean; start: number; contentStart: number }[] = [];
    let mm: RegExpExecArray | null;
    while ((mm = mcqSplitRegex.exec(joinedText)) !== null) {
      const fullToken = mm[1];
      const hasStar = fullToken.startsWith('*');
      const letter = hasStar ? fullToken.slice(1) : fullToken;
      mcqMatches.push({
        label: letter.toUpperCase(),
        hasStar,
        start: mm.index,
        contentStart: mm.index + mm[0].length,
      });
    }

    // Kiểm tra xem có đủ bộ A, B, C, D liên tiếp không
    const hasFourMcq =
      mcqMatches.length >= 4 &&
      ['A', 'B', 'C', 'D'].every((ch, idx) =>
        mcqMatches.slice(-4)[idx]?.label === ch,
      );

    if (hasFourMcq) {
      const lastFour = mcqMatches.slice(-4);
      const stem = joinedText.slice(0, lastFour[0].start).trim();
      const options = lastFour.map((item, idx) => {
        const end = idx < 3 ? lastFour[idx + 1].start : joinedText.length;
        return joinedText.slice(item.contentStart, end).trim();
      });

      let correctIndex = lastFour.findIndex((item) => item.hasStar);
      if (correctIndex === -1 && inlineAnswerRaw) {
        const letterM = inlineAnswerRaw.match(/^([A-Da-d])\b/);
        if (letterM) {
          correctIndex = letterM[1].toUpperCase().charCodeAt(0) - 65;
        }
      }
      if (correctIndex === -1) {
        const keyEntry = keyMap.get(block.num);
        if (keyEntry?.mcqIndex !== undefined) {
          correctIndex = keyEntry.mcqIndex;
        }
      }

      results.push({
        tempId: makeTempId(),
        question_type: 'mcq',
        passage: '',
        content: stem,
        options,
        correct_index: correctIndex >= 0 && correctIndex <= 3 ? correctIndex : 0,
        tf_answers: [true, false, true, false],
        short_answers: [''],
        explanation: inlineExplanation,
        difficulty: 'medium',
      });
      continue;
    }

    // Kiểm tra dạng Đúng/Sai (a), b), c), d)... tới j))
    const tfSplitRegex = /(?:^|\n)\s*([a-j])\s*[.)]\s+/g;
    const tfMatches: { label: string; start: number; contentStart: number }[] = [];
    while ((mm = tfSplitRegex.exec(joinedText)) !== null) {
      tfMatches.push({
        label: mm[1].toLowerCase(),
        start: mm.index,
        contentStart: mm.index + mm[0].length,
      });
    }

    if (tfMatches.length >= TRUE_FALSE_MIN_SUB_ITEMS) {
      const cappedMatches = tfMatches.slice(0, TRUE_FALSE_MAX_SUB_ITEMS);
      const stem = joinedText.slice(0, cappedMatches[0].start).trim();
      const options = cappedMatches.map((item, idx) => {
        const end = idx < cappedMatches.length - 1 ? cappedMatches[idx + 1].start : joinedText.length;
        return joinedText.slice(item.contentStart, end).trim();
      });

      let parsedTf: boolean[] | null = null;
      if (inlineAnswerRaw) {
        parsedTf = parseTrueFalseSequence(inlineAnswerRaw);
      }
      if (!parsedTf) {
        const keyEntry = keyMap.get(block.num);
        if (keyEntry?.tfAnswers) parsedTf = keyEntry.tfAnswers;
      }

      const tfAnswers = options.map((_, idx) =>
        parsedTf && idx < parsedTf.length ? parsedTf[idx] : idx % 2 === 0,
      );

      results.push({
        tempId: makeTempId(),
        question_type: 'true_false',
        passage: '',
        content: stem,
        options,
        correct_index: 0,
        tf_answers: tfAnswers,
        short_answers: [''],
        explanation: inlineExplanation,
        difficulty: 'medium',
      });
      continue;
    }

    // Dạng Trả lời ngắn (hoặc fallback nếu chỉ có câu hỏi + đáp số)
    const keyEntry = keyMap.get(block.num);
    const shortVal =
      inlineAnswerRaw ||
      keyEntry?.shortAnswer ||
      '';

    if (block.partHint === 'short_answer' || shortVal || joinedText.trim().length > 0) {
      results.push({
        tempId: makeTempId(),
        question_type: 'short_answer',
        passage: '',
        content: joinedText.trim(),
        options: [],
        correct_index: 0,
        tf_answers: [],
        short_answers: [shortVal.trim()],
        explanation: inlineExplanation,
        difficulty: 'medium',
      });
    }
  }

  return results;
}
