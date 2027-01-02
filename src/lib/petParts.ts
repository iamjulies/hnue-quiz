import type { Question } from '../types/database';
import {
  extractFirstAudioBlockFromPassage,
  hasAudioBlockInPassage,
  stripAudioBlocksForPrint,
  type ListeningAudioBlockData,
} from './listeningAudio';
import {
  classifyEnglishQuestionGroup,
  extractClozeGapIndex,
  isShortAnswerQuestion,
  type EnglishQuestionGroup,
} from './scoring';

export interface EnglishPartAudioEntry {
  trackKey: string;
  audio: ListeningAudioBlockData;
  isContinuousPartTrack: boolean;
}

export interface EnglishPartDisplayMeta {
  key: EnglishQuestionGroup;
  partLabel: string;
  partHeaderTitle: string;
  description: string;
  singleTrackPerQuestionNote?: string;
  points: number;
  startNum: number;
  endNum: number;
  questionCount: number;
  hasAudio: boolean;
  sharedPartAudio?: EnglishPartAudioEntry | null;
}

const PART_INFO: Record<
  EnglishQuestionGroup,
  {
    shortTitle: string;
    partNumberLabel: string;
    description: string;
    singleTrackNote?: string;
    skill: 'listening' | 'reading' | 'writing' | 'language';
  }
> = {
  listening_part1: {
    shortTitle: 'Pictures (A–C)',
    partNumberLabel: 'Part 1',
    description: 'Nghe từng tình huống và chọn tranh đúng nhất (A, B hoặc C).',
    singleTrackNote: 'Nghe đoạn âm thanh trên hệ thống cho từng câu.',
    skill: 'listening',
  },
  listening_part2: {
    shortTitle: 'Short Conversations',
    partNumberLabel: 'Part 2',
    description: 'Nghe các đoạn hội thoại / độc thoại ngắn và chọn đáp án đúng (A, B hoặc C).',
    singleTrackNote: 'Nghe đoạn âm thanh trên hệ thống cho từng câu.',
    skill: 'listening',
  },
  listening_part3: {
    shortTitle: 'Gap Fill (Notes / Form)',
    partNumberLabel: 'Part 3',
    description:
      'Nghe bài nói và điền 1–2 từ, con số, ngày tháng hoặc giờ thích hợp vào chỗ trống.',
    skill: 'listening',
  },
  listening_part4: {
    shortTitle: 'Long Interview',
    partNumberLabel: 'Part 4',
    description: 'Nghe bài phỏng vấn dài và chọn phương án đúng nhất (A, B hoặc C).',
    skill: 'listening',
  },
  vocab_grammar: {
    shortTitle: 'Vocabulary & Grammar',
    partNumberLabel: 'Language Focus',
    description: 'Từ vựng và Ngữ pháp trọng tâm theo ngữ cảnh.',
    skill: 'language',
  },
  reading_part1: {
    shortTitle: 'Short Texts',
    partNumberLabel: 'Part 1',
    description: 'Đọc biển báo, tin nhắn, email ngắn và chọn ý đúng nhất (A, B hoặc C).',
    skill: 'reading',
  },
  reading_part2: {
    shortTitle: 'Matching (A–H)',
    partNumberLabel: 'Part 2',
    description: 'Đọc 8 đoạn thông tin (A–H) và chọn chữ cái phù hợp nhất cho từng người.',
    skill: 'reading',
  },
  reading_part3: {
    shortTitle: 'Reading Comprehension',
    partNumberLabel: 'Part 3',
    description: 'Đọc kỹ bài văn và chọn đáp án đúng nhất (A, B, C hoặc D).',
    skill: 'reading',
  },
  reading_part4: {
    shortTitle: 'Gapped Text (A–H)',
    partNumberLabel: 'Part 4',
    description: 'Đọc bài văn và chọn câu phù hợp nhất từ A–H điền vào mỗi chỗ trống.',
    skill: 'reading',
  },
  reading_part5: {
    shortTitle: 'Multiple-Choice Cloze',
    partNumberLabel: 'Part 5',
    description: 'Đọc đoạn văn và chọn từ đúng nhất (A, B, C hoặc D) điền vào chỗ trống.',
    skill: 'reading',
  },
  reading_part6: {
    shortTitle: 'Open Cloze',
    partNumberLabel: 'Part 6',
    description: 'Đọc đoạn văn và điền ĐÚNG 1 TỪ thích hợp vào mỗi chỗ trống (không dùng số).',
    skill: 'reading',
  },
  writing_part1: {
    shortTitle: 'Email (~100 từ)',
    partNumberLabel: 'Part 1',
    description: 'Đọc email và viết thư phản hồi khoảng 100 từ, trả lời đầy đủ cả 4 ghi chú (notes).',
    skill: 'writing',
  },
  writing_part2: {
    shortTitle: 'Article / Story (~100 từ)',
    partNumberLabel: 'Part 2',
    description: 'Chọn viết 1 bài báo (Article) hoặc 1 câu chuyện (Story) khoảng 100 từ.',
    skill: 'writing',
  },
};

export function buildEnglishExamPartLayout<T extends Question>(
  questions: ReadonlyArray<T>,
): {
  byIndex: EnglishPartDisplayMeta[];
  isPartStart: boolean[];
  partAudioByIndex: Array<EnglishPartAudioEntry | null>;
} {
  if (questions.length === 0) {
    return { byIndex: [], isPartStart: [], partAudioByIndex: [] };
  }

  const passageCounts = new Map<string, number>();
  for (const q of questions) {
    const p = q.passage?.trim() || '';
    if (p) {
      passageCounts.set(p, (passageCounts.get(p) ?? 0) + 1);
    }
  }

  const keys = questions.map((q) => {
    const p = q.passage?.trim() || '';
    const refCount = p ? Math.max(1, passageCounts.get(p) ?? 1) : 0;
    return classifyEnglishQuestionGroup(q, refCount);
  });

  // If Q1 of Listening Part 2 had an audio block and Q2..Q6 left passage blank, group them into the same Part 2
  for (let idx = 1; idx < keys.length; idx += 1) {
    if (
      keys[idx] === 'vocab_grammar' &&
      !questions[idx].passage?.trim() &&
      (keys[idx - 1] === 'listening_part1' || keys[idx - 1] === 'listening_part2') &&
      (questions[idx].options?.length ?? 0) === 3
    ) {
      keys[idx] = keys[idx - 1];
    }
  }

  const byIndex: EnglishPartDisplayMeta[] = new Array(questions.length);
  const isPartStart: boolean[] = new Array(questions.length).fill(false);
  const partAudioByIndex: Array<EnglishPartAudioEntry | null> = new Array(questions.length).fill(
    null,
  );

  let i = 0;
  while (i < questions.length) {
    const key = keys[i];
    let end = i;
    while (end + 1 < questions.length && keys[end + 1] === key) {
      end += 1;
    }

    const startNum = i + 1;
    const endNum = end + 1;
    const count = end - i + 1;
    const info = PART_INFO[key];
    const points = (count / questions.length) * 10;
    const skillPrefix =
      info.skill === 'listening'
        ? 'Listening • '
        : info.skill === 'reading'
          ? 'Reading • '
          : info.skill === 'writing'
            ? 'Writing • '
            : '';
    const rangeLabel =
      startNum === endNum ? `Question ${startNum}` : `Questions ${startNum}–${endNum}`;
    const partLabel = `${skillPrefix}${info.partNumberLabel} • ${info.shortTitle}`;
    const partHeaderTitle = `${skillPrefix}${info.partNumberLabel} — ${info.shortTitle} (${rangeLabel})`;

    // Check if the entire Part shares 1 continuous audio track (either repeated on every question
    // or placed once on the first question of the Part while siblings have empty passage).
    let sharedPartAudio: EnglishPartAudioEntry | null = null;
    const audioKeys = new Set<string>();
    let firstAudio: ListeningAudioBlockData | null = null;
    let nonEmptyAudioQs = 0;
    for (let j = i; j <= end; j += 1) {
      const parsed = extractFirstAudioBlockFromPassage(questions[j].passage);
      if (parsed) {
        nonEmptyAudioQs += 1;
        if (!firstAudio) firstAudio = parsed;
        audioKeys.add(parsed.url || parsed.transcript.slice(0, 80));
      }
    }
    const firstQAudio = extractFirstAudioBlockFromPassage(questions[i].passage);
    const othersEmpty =
      Boolean(firstQAudio) &&
      questions.slice(i + 1, end + 1).every((item) => !item.passage?.trim());
    if (firstAudio && audioKeys.size === 1 && (nonEmptyAudioQs === count || othersEmpty)) {
      const trackKey =
        firstAudio.url || `${key}:${i}-${end}:${firstAudio.transcript.slice(0, 64)}`;
      sharedPartAudio = {
        trackKey,
        audio: firstAudio,
        isContinuousPartTrack: true,
      };
    }

    const meta: EnglishPartDisplayMeta = {
      key,
      partLabel,
      partHeaderTitle,
      description: info.description,
      singleTrackPerQuestionNote: sharedPartAudio?.isContinuousPartTrack
        ? '1 file nghe liền mạch cho cả Part.'
        : info.singleTrackNote,
      points,
      startNum,
      endNum,
      questionCount: count,
      hasAudio: info.skill === 'listening',
      sharedPartAudio,
    };

    isPartStart[i] = true;
    for (let j = i; j <= end; j += 1) {
      byIndex[j] = meta;
      if (sharedPartAudio) {
        partAudioByIndex[j] = sharedPartAudio;
      } else {
        const ownAudio = extractFirstAudioBlockFromPassage(questions[j].passage);
        if (ownAudio) {
          partAudioByIndex[j] = {
            trackKey: ownAudio.url || `q:${questions[j].id}:${ownAudio.transcript.slice(0, 64)}`,
            audio: ownAudio,
            isContinuousPartTrack: false,
          };
        }
      }
    }
    i = end + 1;
  }

  return { byIndex, isPartStart, partAudioByIndex };
}

export interface SharedEightSentenceBank {
  letters: string[];
  sentences: string[];
}

export function cleanBankSentenceText(raw: string, optionIndex: number): string {
  const letter = String.fromCharCode(65 + optionIndex);
  const prefixRe = new RegExp(`^\\s*${letter}\\s*[.):\\-–]+\\s*`, 'i');
  return raw.replace(prefixRe, '').trim();
}

/**
 * Extracts a shared A–H sentence bank for PET Reading Part 4 (Gapped Text) when all
 * questions in a passage block carry the same 7–8 sentence options.
 */
export function extractSharedEightSentenceBank(
  blockQuestions: ReadonlyArray<Question>,
): SharedEightSentenceBank | null {
  if (blockQuestions.length === 0) return null;
  const firstOpts = Array.isArray(blockQuestions[0].options) ? blockQuestions[0].options : [];
  if (firstOpts.length < 7 || firstOpts.length > 8) return null;

  const cleanedFirst = firstOpts.map((opt, idx) => cleanBankSentenceText(String(opt ?? ''), idx));
  const hasSentenceText = cleanedFirst.some((s) => s.length > 12);
  if (!hasSentenceText) return null;

  const normalizedKey = cleanedFirst.map((s) => s.replace(/\s+/g, ' ').trim()).join('||');
  for (let i = 1; i < blockQuestions.length; i += 1) {
    const opts = Array.isArray(blockQuestions[i].options) ? blockQuestions[i].options : [];
    if (opts.length !== firstOpts.length) return null;
    const key = opts
      .map((opt, idx) => cleanBankSentenceText(String(opt ?? ''), idx).replace(/\s+/g, ' ').trim())
      .join('||');
    if (key !== normalizedKey) return null;
  }

  return {
    letters: cleanedFirst.map((_, idx) => String.fromCharCode(65 + idx)),
    sentences: cleanedFirst,
  };
}

export type GapInlineSegment =
  | { type: 'text'; text: string }
  | { type: 'gap'; displayNumber: number; question: Question; qIdx: number };

export interface MergedShortAnswerEntry {
  qIdx: number;
  displayNumber: number;
  question: Question;
  segments: GapInlineSegment[];
}

export interface MergedShortAnswerBlock {
  kind: 'passage_gaps' | 'merged_notes';
  startIdx: number;
  endIdx: number;
  formTitle?: string;
  paragraphs?: GapInlineSegment[][];
  entries?: MergedShortAnswerEntry[];
}

/**
 * Returns the set of 0-based question indices that actually received an inline `'gap'`
 * segment inside a `MergedShortAnswerBlock`. Any question in `[startIdx..endIdx]` missing
 * from this set needs a fallback short-answer input box in the question list below.
 */
export function getMergedBlockCoveredQuestionIndices(block: MergedShortAnswerBlock): Set<number> {
  const covered = new Set<number>();
  if (block.kind === 'passage_gaps' && block.paragraphs) {
    for (const para of block.paragraphs) {
      for (const seg of para) {
        if (seg.type === 'gap') covered.add(seg.qIdx);
      }
    }
  } else if (block.entries) {
    for (const entry of block.entries) {
      if (entry.segments.some((seg) => seg.type === 'gap')) {
        covered.add(entry.qIdx);
      }
    }
  }
  return covered;
}

// Allow 1–3 short intervening tokens/symbols between (14)/[14] and ________/...... on the same line
// (e.g. "Songs from musicals: (14) Susan ________" or "Price: (19) £ ________").
const INTERVENING_GAP_TOKEN_SRC = '(?!\\.{2,})[^\\s\\n()[\\]{}…_]{1,24}';
const INTERVENING_GAP_PREFIX_SRC = `${INTERVENING_GAP_TOKEN_SRC}(?:[ \\t]+${INTERVENING_GAP_TOKEN_SRC}){0,2}`;
const NUMBER_WITH_INTERVENING_BLANK_SRC = `(?:\\(\\s*(\\d{1,2})\\s*\\)|\\[\\s*(\\d{1,2})\\s*\\])(?:[ \\t]*(${INTERVENING_GAP_PREFIX_SRC}))?([ \\t]*)(?:_{2,}|…|\\.{3,})`;
const BLANK_BEFORE_NUMBER_SRC = `(?:_{2,}|…|\\.{3,})\\s*(?:\\(\\s*(\\d{1,2})\\s*\\)|\\[\\s*(\\d{1,2})\\s*\\])`;

const NUMBER_WITH_INTERVENING_BLANK_TEST_RE = new RegExp(NUMBER_WITH_INTERVENING_BLANK_SRC);

const PASSAGE_GAP_RE = new RegExp(
  `${BLANK_BEFORE_NUMBER_SRC}|${NUMBER_WITH_INTERVENING_BLANK_SRC}|\\[(\\d{1,2})\\]|\\((\\d{1,2})\\)`,
  'g',
);

const SINGLE_GAP_PLACEHOLDER_RE = new RegExp(
  `${NUMBER_WITH_INTERVENING_BLANK_SRC}|(?:_{2,}|…|\\.{3,})(?:\\s*(?:\\(\\s*\\d{1,2}\\s*\\)|\\[\\s*\\d{1,2}\\s*\\]))?|(?:\\(\\s*\\d{1,2}\\s*\\)|\\[\\s*\\d{1,2}\\s*\\])`,
);

const QUESTION_PREFIX_RE =
  /^\s*(?:\*{1,2}|_{1,2})?\s*(?:Question|Câu|Gap)\s*(?:\(\s*\d+\s*\)|#?\d+)\s*(?:[:.)\-–—]+\s*(?:\*{1,2}|_{1,2})?\s*|\s*$)/i;

function normalizeHeadingKey(raw: string): string {
  return raw
    .replace(/^#+\s*/, '')
    .replace(/[*_`]+/g, '')
    .replace(/^[-•*]\s*/, '')
    .replace(/[:\-–—]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function stripMarkdownHeadingDelimiters(raw: string): string {
  return raw
    .replace(/^#+\s*/, '')
    .replace(/\*\*/g, '')
    .replace(/__/g, '')
    .replace(/(^|\s)\*([^*\n]+)\*(\s|$)/g, '$1$2$3')
    .replace(/^[*_]+|[*_]+$/g, '')
    .replace(/[:\-–—]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanDisplayHeading(raw: string): string {
  return stripMarkdownHeadingDelimiters(raw);
}

function parseTextIntoSingleGapSegments(
  rawText: string,
  question: Question,
  qIdx: number,
  displayNumber: number,
): GapInlineSegment[] {
  const cleaned = rawText
    .replace(/^\s*[-•*]\s+/, '')
    .replace(/\s*Write ONE word.*$/i, '')
    .trim();

  if (!cleaned) {
    return [{ type: 'gap', displayNumber, question, qIdx }];
  }

  const m = cleaned.match(SINGLE_GAP_PLACEHOLDER_RE);
  if (m && typeof m.index === 'number') {
    const segs: GapInlineSegment[] = [];
    const before = cleaned.slice(0, m.index).replace(/\s+$/, '');
    const after = cleaned.slice(m.index + m[0].length).replace(/^\s+/, '');
    const intervening = m[3]?.trim() || '';
    const gapSpace = m[4] ?? '';

    if (intervening) {
      const prefixText = before
        ? `${before} ${intervening}${gapSpace ? ' ' : ''}`
        : `${intervening}${gapSpace ? ' ' : ''}`;
      segs.push({ type: 'text', text: prefixText });
    } else if (before) {
      segs.push({ type: 'text', text: `${before} ` });
    }
    segs.push({ type: 'gap', displayNumber, question, qIdx });
    if (after) segs.push({ type: 'text', text: ` ${after}` });
    return segs;
  }

  return [
    { type: 'text', text: `${cleaned.replace(/[:\s]+$/, '')}: ` },
    { type: 'gap', displayNumber, question, qIdx },
  ];
}

/**
 * Builds a unified Reading Part 6 (Open Cloze passage) or Listening Part 3 (Notes/Form completion)
 * representation for a contiguous range `[startIdx..endIdx]` of `short_answer` questions.
 */
export function buildMergedShortAnswerGroup<T extends Question>(
  questions: ReadonlyArray<T>,
  startIdx: number,
  endIdx: number,
): MergedShortAnswerBlock | null {
  if (startIdx < 0 || endIdx < startIdx || endIdx >= questions.length) return null;
  const blockQuestions = questions.slice(startIdx, endIdx + 1);
  if (blockQuestions.length === 0 || !blockQuestions.every((q) => isShortAnswerQuestion(q))) {
    return null;
  }

  const firstPassage = blockQuestions[0].passage?.trim() || '';
  const hasAudio = hasAudioBlockInPassage(firstPassage);
  const textPassage = hasAudio ? stripAudioBlocksForPrint(firstPassage) : firstPassage;

  // Mode A: Reading Part 6 (or Open Cloze) where shared passage contains numbered gaps (1)..(N)
  if (textPassage) {
    const startNumEsc = startIdx + 1;
    const nextNumEsc = startIdx + 2;
    const hasOneAndTwo = /\(\s*1\s*\)/.test(textPassage) && /\(\s*2\s*\)/.test(textPassage);
    const hasStartSeq =
      blockQuestions.length >= 2 &&
      new RegExp(`\\(\\s*${startNumEsc}\\s*\\)`).test(textPassage) &&
      new RegExp(`\\(\\s*${nextNumEsc}\\s*\\)`).test(textPassage);
    const allowBareParen = hasOneAndTwo || hasStartSeq;
    const hasUnderlinedNumberedGaps =
      NUMBER_WITH_INTERVENING_BLANK_TEST_RE.test(textPassage) ||
      /(?:_{2,}|…|\.{3,})\s*(?:\(\s*\d+\s*\)|\[\s*\d+\s*\])|\[\s*\d+\s*\]/.test(
        textPassage,
      );

    if (allowBareParen || hasUnderlinedNumberedGaps) {
      // Map local gap index or positional offset -> block item index
      const gapToLocalIdx = new Map<number, number>();
      blockQuestions.forEach((q, localIdx) => {
        const extracted = extractClozeGapIndex(q.content || '');
        if (extracted !== null && !gapToLocalIdx.has(extracted)) {
          gapToLocalIdx.set(extracted, localIdx);
        }
      });

      const paragraphsRaw = textPassage.split(/\n\s*\n/);
      let sequentialFallback = 0;
      let matchedAnyGap = false;
      const paragraphs: GapInlineSegment[][] = paragraphsRaw.map((para) => {
        const segs: GapInlineSegment[] = [];
        PASSAGE_GAP_RE.lastIndex = 0;
        let lastIndex = 0;
        let match: RegExpExecArray | null;

        while ((match = PASSAGE_GAP_RE.exec(para)) !== null) {
          const isBareParen = match[8] !== undefined;
          if (isBareParen && !allowBareParen) continue;

          const numStr =
            match[1] || match[2] || match[3] || match[4] || match[7] || match[8] || '';
          const gapNum = Number(numStr);
          if (!Number.isInteger(gapNum) || gapNum < 1 || gapNum > 60) continue;

          const prevChar = match.index > 0 ? para[match.index - 1] : '';
          if (isBareParen && prevChar && /[a-zA-Z0-9\\]/.test(prevChar)) continue;

          let localIdx: number | undefined = gapToLocalIdx.get(gapNum);
          if (localIdx === undefined) {
            const globalOffset = gapNum - (startIdx + 1);
            if (globalOffset >= 0 && globalOffset < blockQuestions.length) {
              localIdx = globalOffset;
            } else if (sequentialFallback < blockQuestions.length) {
              localIdx = sequentialFallback;
            }
          }
          if (localIdx === undefined || localIdx < 0 || localIdx >= blockQuestions.length) {
            continue;
          }

          sequentialFallback = Math.max(sequentialFallback + 1, localIdx + 1);
          matchedAnyGap = true;

          const beforeRaw = para.slice(lastIndex, match.index);
          const intervening = match[5]?.trim() || '';
          const gapSpace = match[6] ?? '';
          if (intervening) {
            const needsLeadingSpace = beforeRaw.length > 0 && !/\s$/.test(beforeRaw);
            const combined = `${beforeRaw}${needsLeadingSpace ? ' ' : ''}${intervening}${gapSpace ? ' ' : ''}`;
            if (combined) {
              segs.push({ type: 'text', text: combined });
            }
          } else if (beforeRaw) {
            segs.push({ type: 'text', text: beforeRaw });
          }

          const matchedQ = blockQuestions[localIdx];
          const globalIdx = startIdx + localIdx;
          segs.push({
            type: 'gap',
            displayNumber: globalIdx + 1,
            question: matchedQ,
            qIdx: globalIdx,
          });
          lastIndex = match.index + match[0].length;
        }

        if (lastIndex < para.length) {
          segs.push({ type: 'text', text: para.slice(lastIndex) });
        }
        return segs;
      });

      if (matchedAnyGap) {
        return {
          kind: 'passage_gaps',
          startIdx,
          endIdx,
          paragraphs,
        };
      }
    }
  }

  // Mode B: Listening Part 3 (or Notes/Form completion) — merge question lines & deduplicate heading
  if (blockQuestions.length < 2 && !hasAudio) {
    return null;
  }

  const perQuestionLines = blockQuestions.map((q) => {
    const cleaned = q.content
      .replace(/\r\n/g, '\n')
      .replace(QUESTION_PREFIX_RE, '')
      .trim();
    return cleaned
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
  });

  // Detect repeated first heading line (e.g. "Repair and Share Morning")
  let formTitle: string | undefined;
  const headingCounts = new Map<string, { count: number; display: string }>();
  for (const lines of perQuestionLines) {
    if (lines.length >= 2) {
      const first = lines[0];
      if (first.length <= 90 && !SINGLE_GAP_PLACEHOLDER_RE.test(first)) {
        const key = normalizeHeadingKey(first);
        if (key) {
          const prev = headingCounts.get(key);
          headingCounts.set(key, {
            count: (prev?.count ?? 0) + 1,
            display: prev?.display || cleanDisplayHeading(first),
          });
        }
      }
    }
  }

  let bestHeadingKey = '';
  let bestHeadingCount = 0;
  for (const [k, info] of headingCounts.entries()) {
    if (info.count > bestHeadingCount) {
      bestHeadingCount = info.count;
      bestHeadingKey = k;
      formTitle = info.display;
    }
  }

  if (bestHeadingCount < 2) {
    formTitle = undefined;
    bestHeadingKey = '';
  }

  // Also detect repeated inline prefix "<Title> — <Field>" if no multiline heading matched
  let inlineTitlePrefix = '';
  if (!formTitle && blockQuestions.length >= 2) {
    const sepCounts = new Map<string, { count: number; display: string }>();
    for (const lines of perQuestionLines) {
      const joined = lines.join(' ');
      const sepMatch = joined.match(/^([^:\n—–-]{3,65}?)\s*(?:—|–|\s-\s|:)\s+(.+)$/);
      if (sepMatch && !SINGLE_GAP_PLACEHOLDER_RE.test(sepMatch[1])) {
        const key = normalizeHeadingKey(sepMatch[1]);
        if (key) {
          const prev = sepCounts.get(key);
          sepCounts.set(key, {
            count: (prev?.count ?? 0) + 1,
            display: prev?.display || cleanDisplayHeading(sepMatch[1]),
          });
        }
      }
    }
    for (const [k, info] of sepCounts.entries()) {
      if (info.count >= 2 && info.count >= Math.ceil(blockQuestions.length / 2)) {
        formTitle = info.display;
        inlineTitlePrefix = k;
        break;
      }
    }
  }

  const entries: MergedShortAnswerEntry[] = blockQuestions.map((q, localIdx) => {
    const globalIdx = startIdx + localIdx;
    const displayNumber = globalIdx + 1;
    let lines = [...perQuestionLines[localIdx]];

    if (bestHeadingKey && lines.length >= 2 && normalizeHeadingKey(lines[0]) === bestHeadingKey) {
      lines = lines.slice(1);
    }

    let bodyText = lines.join(' — ');
    if (inlineTitlePrefix) {
      const sepMatch = bodyText.match(/^([^:\n—–-]{3,65}?)\s*(?:—|–|\s-\s|:)\s+(.+)$/);
      if (sepMatch && normalizeHeadingKey(sepMatch[1]) === inlineTitlePrefix) {
        bodyText = sepMatch[2].trim();
      }
    }

    return {
      qIdx: globalIdx,
      displayNumber,
      question: q,
      segments: parseTextIntoSingleGapSegments(bodyText, q, globalIdx, displayNumber),
    };
  });

  return {
    kind: 'merged_notes',
    startIdx,
    endIdx,
    formTitle,
    entries,
  };
}
