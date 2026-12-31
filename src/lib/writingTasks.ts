import type { Question } from '../types/database';

export type WritingTaskKind = 'part1_email' | 'part2_choice' | 'part2_article' | 'part2_story';
export type WritingChoiceOption = 'article' | 'story';

export interface ParsedWritingEmail {
  instruction: string;
  from: string;
  subject: string;
  body: string;
  notes: string[];
}

export interface ParsedWritingArticle {
  announcementHeader: string;
  title: string;
  noticeBody: string;
  guidingQuestions: string[];
}

export interface ParsedWritingStory {
  instruction: string;
  openingSentence: string;
}

export interface ParsedWritingTask {
  kind: WritingTaskKind;
  instruction: string;
  email?: ParsedWritingEmail;
  article?: ParsedWritingArticle;
  story?: ParsedWritingStory;
}

export interface ParsedWritingResponse {
  selectedOption?: WritingChoiceOption;
  text: string;
}

export type WritingWordStatusCode =
  | 'empty'
  | 'too_short'
  | 'slightly_short'
  | 'optimal'
  | 'slightly_long'
  | 'too_long';

export interface WritingWordLengthStatus {
  code: WritingWordStatusCode;
  label: string;
  badgeText: string;
  hint: string;
  toneClass: string;
}

export interface WritingGradeCriterion {
  score: number; // 0.00 | 0.25 | 0.50 | 0.75 | 1.00 | 1.25
  feedbackVi: string;
}

export interface WritingErrorCorrection {
  wrong: string;
  suggestion: string;
  explanationVi: string;
  category?: string;
}

export interface WritingGradeResult {
  taskKind: WritingTaskKind;
  chosenOption?: WritingChoiceOption;
  wordCount: number;
  wordStatus: WritingWordStatusCode;
  totalScore: number; // 0.00 .. 5.00 (0.00 if content === 0)
  petScaleScore: number; // 0 .. 20
  cefrBandLabel: string;
  criteria: {
    content: WritingGradeCriterion;
    communicativeAchievement: WritingGradeCriterion;
    organisation: WritingGradeCriterion;
    language: WritingGradeCriterion;
  };
  checklistPassed: string[];
  checklistMissing: string[];
  errors: WritingErrorCorrection[];
  overallFeedbackVi: string;
  modelAnswer: string;
  gradedByModel?: string;
  gradedAt: string;
}

const WRITING_META_PREFIX = '<!--PET_WRITING:';
const WRITING_META_RE = /^<!--PET_WRITING:([\s\S]*?)-->\s*/;
const WRITING_ANS_META_RE = /^<!--PET_WRITING_ANS:([\s\S]*?)-->\r?\n?/;
const WRITING_GRADE_KEY = '__petWritingGradeJson';

export function countEnglishWords(text: string): number {
  const clean = text.replace(WRITING_ANS_META_RE, '').trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter((token) => /[A-Za-z0-9]/.test(token)).length;
}

export function getWritingWordLengthStatus(wordCount: number): WritingWordLengthStatus {
  if (wordCount <= 0) {
    return {
      code: 'empty',
      label: 'Chưa viết',
      badgeText: '0 từ • Mục tiêu ~100 từ',
      hint: 'Độ dài chuẩn Cambridge B1 PET là khoảng 90–120 từ.',
      toneClass:
        'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
    };
  }
  if (wordCount < 75) {
    return {
      code: 'too_short',
      label: 'Quá ngắn',
      badgeText: `${wordCount} từ • Quá ngắn (<75)`,
      hint: 'Bài dưới 75 từ rất dễ thiếu ý hoặc bị trừ điểm Content & Language (mục tiêu 90–120 từ).',
      toneClass:
        'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
    };
  }
  if (wordCount <= 89) {
    return {
      code: 'slightly_short',
      label: 'Hơi ngắn',
      badgeText: `${wordCount} từ • Hơi ngắn (75–89)`,
      hint: 'Nên bổ sung thêm 1–2 chi tiết giải thích/mở rộng để chạm vùng chuẩn 90–120 từ.',
      toneClass:
        'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
    };
  }
  if (wordCount <= 120) {
    return {
      code: 'optimal',
      label: 'Chuẩn an toàn',
      badgeText: `${wordCount} từ • Chuẩn an toàn (90–120)`,
      hint: 'Độ dài lý tưởng theo chuẩn Cambridge B1 PET (~100 từ).',
      toneClass:
        'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
    };
  }
  if (wordCount <= 140) {
    return {
      code: 'slightly_long',
      label: 'Hơi dài',
      badgeText: `${wordCount} từ • Hơi dài (121–140)`,
      hint: 'Bài hơi dài — rà lại xem có chi tiết thừa hoặc lặp ý không.',
      toneClass:
        'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
    };
  }
  return {
    code: 'too_long',
    label: 'Dài – dễ lan man',
    badgeText: `${wordCount} từ • Dài – dễ lan man (>140)`,
    hint: 'Bài quá 140 từ dễ lan man và tăng lỗi ngữ pháp không đáng có. Hãy cô đọng lại quanh 100–120 từ.',
    toneClass:
      'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
  };
}

export function roundToQuarterPoint(raw: unknown, max = 1.25): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const clamped = Math.min(max, Math.max(0, num));
  return Number((Math.round(clamped * 4) / 4).toFixed(2));
}

export function getPetWritingBandLabel(scoreOutOf5: number): string {
  if (scoreOutOf5 >= 4.5) return 'Xuất sắc (4.5–5.0)';
  if (scoreOutOf5 >= 3.75) return 'Tốt (3.75–4.25)';
  if (scoreOutOf5 >= 3.0) return 'Đạt chuẩn B1 (3.0–3.5)';
  if (scoreOutOf5 >= 2.0) return 'Cận B1 (2.0–2.75)';
  return 'Dưới chuẩn B1 (<2.0)';
}

export function enforceWritingGradeRules(
  raw: {
    contentScore: unknown;
    contentFeedbackVi?: string;
    communicativeScore: unknown;
    communicativeFeedbackVi?: string;
    organisationScore: unknown;
    organisationFeedbackVi?: string;
    languageScore: unknown;
    languageFeedbackVi?: string;
    checklistPassed?: string[];
    checklistMissing?: string[];
    errors?: WritingErrorCorrection[];
    overallFeedbackVi?: string;
    modelAnswer?: string;
  },
  meta: {
    taskKind: WritingTaskKind;
    chosenOption?: WritingChoiceOption;
    wordCount: number;
    gradedByModel?: string;
  },
): WritingGradeResult {
  const contentScore = roundToQuarterPoint(raw.contentScore, 1.25);
  const commScore = roundToQuarterPoint(raw.communicativeScore, 1.25);
  const orgScore = roundToQuarterPoint(raw.organisationScore, 1.25);
  const langScore = roundToQuarterPoint(raw.languageScore, 1.25);

  const rawTotal = Number((contentScore + commScore + orgScore + langScore).toFixed(2));
  const totalScore = contentScore === 0 ? 0 : Math.min(5, Math.max(0, rawTotal));
  const petScaleScore = Math.round((totalScore / 5) * 20);
  const wordStatus = getWritingWordLengthStatus(meta.wordCount).code;

  return {
    taskKind: meta.taskKind,
    ...(meta.chosenOption ? { chosenOption: meta.chosenOption } : {}),
    wordCount: meta.wordCount,
    wordStatus,
    totalScore,
    petScaleScore,
    cefrBandLabel: getPetWritingBandLabel(totalScore),
    criteria: {
      content: {
        score: contentScore,
        feedbackVi: String(raw.contentFeedbackVi || '').trim() || 'Đã đánh giá mức độ đáp ứng yêu cầu đề.',
      },
      communicativeAchievement: {
        score: commScore,
        feedbackVi:
          String(raw.communicativeFeedbackVi || '').trim() ||
          'Đã đánh giá văn phong và định dạng bài viết.',
      },
      organisation: {
        score: orgScore,
        feedbackVi:
          String(raw.organisationFeedbackVi || '').trim() ||
          'Đã đánh giá bố cục đoạn văn và liên kết câu.',
      },
      language: {
        score: langScore,
        feedbackVi:
          String(raw.languageFeedbackVi || '').trim() ||
          'Đã đánh giá từ vựng và cấu trúc ngữ pháp B1.',
      },
    },
    checklistPassed: Array.isArray(raw.checklistPassed)
      ? raw.checklistPassed.map((s) => String(s).trim()).filter(Boolean)
      : [],
    checklistMissing: Array.isArray(raw.checklistMissing)
      ? raw.checklistMissing.map((s) => String(s).trim()).filter(Boolean)
      : [],
    errors: Array.isArray(raw.errors)
      ? raw.errors
          .map((e) => ({
            wrong: String(e?.wrong ?? '').trim(),
            suggestion: String(e?.suggestion ?? '').trim(),
            explanationVi: String(e?.explanationVi ?? '').trim(),
            category: e?.category ? String(e.category).trim() : undefined,
          }))
          .filter((e) => e.wrong || e.suggestion || e.explanationVi)
      : [],
    overallFeedbackVi:
      String(raw.overallFeedbackVi || '').trim() ||
      (contentScore === 0
        ? 'Bài viết lạc đề hoàn toàn (Content = 0.00) nên tổng điểm bài thi là 0.00.'
        : `Bài viết đạt ${totalScore.toFixed(2)}/5.00 (${petScaleScore}/20 thang PET).`),
    modelAnswer: String(raw.modelAnswer || '').trim(),
    gradedByModel: meta.gradedByModel,
    gradedAt: new Date().toISOString(),
  };
}

export function extractStoredWritingGrade(matchAnswers: unknown): WritingGradeResult | null {
  if (!matchAnswers || typeof matchAnswers !== 'object') return null;
  const obj = matchAnswers as Record<string, unknown>;
  const rawJson = obj[WRITING_GRADE_KEY];
  if (typeof rawJson === 'string' && rawJson.trim()) {
    try {
      const parsed = JSON.parse(rawJson) as WritingGradeResult;
      if (parsed && typeof parsed.totalScore === 'number' && parsed.criteria) {
        return parsed;
      }
    } catch {
      return null;
    }
  }
  const direct = obj.__petWritingGrade;
  if (direct && typeof direct === 'object') {
    return direct as WritingGradeResult;
  }
  return null;
}

export function wrapWritingGradeForStorage(grade: WritingGradeResult): Record<string, string> {
  return {
    [WRITING_GRADE_KEY]: JSON.stringify(grade),
  };
}

export function serializeWritingResponse(data: ParsedWritingResponse): string {
  const cleanText = data.text ?? '';
  if (!data.selectedOption) {
    return cleanText;
  }
  return `<!--PET_WRITING_ANS:${JSON.stringify({ option: data.selectedOption })}-->\n${cleanText}`;
}

export function parseWritingResponse(
  raw?: string | null,
  defaultOption?: WritingChoiceOption,
): ParsedWritingResponse {
  const source = typeof raw === 'string' ? raw : '';
  const match = source.match(WRITING_ANS_META_RE);
  if (match) {
    let parsedOpt: WritingChoiceOption | undefined = defaultOption;
    try {
      const meta = JSON.parse(match[1]) as { option?: string };
      if (meta?.option === 'article' || meta?.option === 'story') {
        parsedOpt = meta.option;
      }
    } catch {
      // ignore invalid metadata
    }
    return {
      selectedOption: parsedOpt,
      text: source.slice(match[0].length),
    };
  }
  return {
    selectedOption: defaultOption,
    text: source,
  };
}

export function normalizeStoryOpeningCompare(text: string): string {
  return text
    .trim()
    .replace(/[“”"']/g, '"')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function doesStoryStartWithOpeningSentence(
  essayText: string,
  openingSentence: string,
): { matchesExact: boolean; matchesLoose: boolean } {
  const cleanOpening = openingSentence.trim();
  if (!cleanOpening) return { matchesExact: true, matchesLoose: true };
  const cleanEssay = essayText.trim();
  if (!cleanEssay) return { matchesExact: false, matchesLoose: false };

  const normEssay = cleanEssay.replace(/\s+/g, ' ');
  const normOpen = cleanOpening.replace(/\s+/g, ' ');
  const matchesExact = normEssay.startsWith(normOpen);
  const stripPunct = (s: string) =>
    normalizeStoryOpeningCompare(s).replace(/[.,!?;:"'()—–-]/g, '').trim();
  const essayPrefix = stripPunct(normEssay.slice(0, Math.min(normEssay.length, normOpen.length + 12)));
  const openPlain = stripPunct(normOpen);
  const matchesLoose = matchesExact || (openPlain.length > 0 && essayPrefix.startsWith(openPlain));
  return { matchesExact, matchesLoose };
}

function parseEmailSection(rawBody: string, defaultInstruction: string): ParsedWritingEmail {
  const lines = rawBody.replace(/\r/g, '').split('\n');
  let instruction = defaultInstruction;
  let from = 'Your friend';
  let subject = '';
  const bodyLines: string[] = [];
  const notes: string[] = [];

  let state: 'pre' | 'body' | 'notes' = 'pre';

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^(?:Notes|Ghi chú|4 Notes)\s*:?$/i.test(trimmed) || /^###\s*Notes\b/i.test(trimmed)) {
      state = 'notes';
      continue;
    }
    if (state === 'notes') {
      const noteText = trimmed.replace(/^(?:\d+[.)]|[-•*])\s*/, '').trim();
      if (noteText) notes.push(noteText);
      continue;
    }
    const fromMatch = trimmed.match(/^(?:\*\*)?From\s*:(?:\*\*)?\s*(.+)$/i);
    if (fromMatch && state === 'pre') {
      from = fromMatch[1].replace(/\*\*/g, '').trim();
      continue;
    }
    const subjectMatch = trimmed.match(/^(?:\*\*)?Subject\s*:(?:\*\*)?\s*(.+)$/i);
    if (subjectMatch && state === 'pre') {
      subject = subjectMatch[1].replace(/\*\*/g, '').trim();
      state = 'body';
      continue;
    }
    if (state === 'pre') {
      if (
        !trimmed &&
        bodyLines.length === 0 &&
        instruction === defaultInstruction
      ) {
        continue;
      }
      if (/^Read this email\b/i.test(trimmed) && !subject) {
        instruction = trimmed;
        continue;
      }
      state = 'body';
    }
    if (state === 'body') {
      const inlineNote = trimmed.match(/^(?:\[Note\s*\d+\]|Notes\s*:)\s*(.+)$/i);
      if (inlineNote) {
        notes.push(inlineNote[1].trim());
      } else {
        bodyLines.push(rawLine);
      }
    }
  }

  return {
    instruction,
    from,
    subject,
    body: bodyLines.join('\n').trim(),
    notes: notes.slice(0, 6),
  };
}

function parseArticleSection(rawSection: string): ParsedWritingArticle {
  const clean = rawSection.replace(/^###\s*Option\s*1\s*[:\-–]?\s*Article\s*/im, '').trim();
  const lines = clean.replace(/\r/g, '').split('\n').map((l) => l.trim());
  let announcementHeader = 'Articles wanted!';
  let title = '';
  const bodyLines: string[] = [];
  const guidingQuestions: string[] = [];

  for (const line of lines) {
    if (!line) continue;
    const cleanLine = line.replace(/^>\s*/, '').trim();
    if (/^\*\*Articles wanted!?\*\*$/i.test(cleanLine) || /^Articles wanted!?$/i.test(cleanLine)) {
      announcementHeader = cleanLine.replace(/\*\*/g, '');
      continue;
    }
    if (!title && /^\*\*[^*]+\*\*$/.test(cleanLine) && !cleanLine.endsWith('?')) {
      title = cleanLine.replace(/\*\*/g, '').trim();
      continue;
    }
    if (!title && /^\*[^*]+\*$/.test(cleanLine) && !cleanLine.endsWith('?')) {
      title = cleanLine.replace(/\*/g, '').trim();
      continue;
    }
    if (cleanLine.endsWith('?')) {
      guidingQuestions.push(cleanLine.replace(/^[-•*\d.)]+\s*/, '').trim());
    }
    bodyLines.push(cleanLine);
  }

  return {
    announcementHeader,
    title: title || 'Article Topic',
    noticeBody: bodyLines.join('\n'),
    guidingQuestions,
  };
}

function parseStorySection(rawSection: string): ParsedWritingStory {
  const clean = rawSection.replace(/^###\s*Option\s*2\s*[:\-–]?\s*Story\s*/im, '').trim();
  const lines = clean.replace(/\r/g, '').split('\n');
  let openingSentence = '';
  const instLines: string[] = [];
  let expectOpeningNext = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const quoteMatch = trimmed.match(/^>\s*(.+)$/);
    if (quoteMatch) {
      openingSentence = quoteMatch[1].replace(/^[“"]|[”"]$/g, '').trim();
      expectOpeningNext = false;
      continue;
    }
    const inlineMatch = trimmed.match(
      /(?:must begin with this sentence|opening sentence|bắt đầu bằng câu)\s*:\s*(.+)$/i,
    );
    if (inlineMatch) {
      const rest = inlineMatch[1].replace(/^[“"]|[”"]$/g, '').trim();
      if (rest) {
        openingSentence = rest;
        expectOpeningNext = false;
        continue;
      }
      instLines.push(trimmed);
      expectOpeningNext = true;
      continue;
    }
    if (/begin with this sentence\s*:?\s*$/i.test(trimmed)) {
      instLines.push(trimmed);
      expectOpeningNext = true;
      continue;
    }
    if (expectOpeningNext) {
      openingSentence = trimmed.replace(/^[“"]|[”"]$/g, '').trim();
      expectOpeningNext = false;
      continue;
    }
    instLines.push(trimmed);
  }

  return {
    instruction:
      instLines.join(' ').trim() ||
      'Your English teacher has asked you to write a story. Your story must begin with this sentence:',
    openingSentence,
  };
}

export function parseWritingTask(
  question: Pick<Question, 'passage' | 'content' | 'options'>,
): ParsedWritingTask {
  const rawPassage = (question.passage || '').trim();
  const rawContent = (question.content || '').trim();

  let metaKind: WritingTaskKind | null = null;
  let bodyWithoutMeta = rawPassage;

  const metaMatch = rawPassage.match(WRITING_META_RE);
  if (metaMatch) {
    try {
      const parsedMeta = JSON.parse(metaMatch[1]) as { part?: string };
      if (
        parsedMeta?.part === 'part1_email' ||
        parsedMeta?.part === 'part2_choice' ||
        parsedMeta?.part === 'part2_article' ||
        parsedMeta?.part === 'part2_story'
      ) {
        metaKind = parsedMeta.part;
      }
    } catch {
      // ignore invalid meta
    }
    bodyWithoutMeta = rawPassage.slice(metaMatch[0].length).trim();
  }

  const combined = `${bodyWithoutMeta}\n${rawContent}`.trim();

  if (
    metaKind === 'part2_choice' ||
    (/Option\s*1\s*[:\-–]?\s*Article/i.test(combined) &&
      /Option\s*2\s*[:\-–]?\s*Story/i.test(combined))
  ) {
    const splitMatch = bodyWithoutMeta.split(/(?=###\s*Option\s*2\s*[:\-–]?\s*Story)/i);
    const articleRaw = splitMatch[0] || bodyWithoutMeta;
    const storyRaw = splitMatch[1] || '';
    return {
      kind: 'part2_choice',
      instruction:
        rawContent ||
        'Choose ONE of these questions (Article or Story). Write your answer in about 100 words.',
      article: parseArticleSection(articleRaw),
      story: parseStorySection(storyRaw),
    };
  }

  if (
    metaKind === 'part2_story' ||
    /must begin with this sentence|opening sentence/i.test(combined)
  ) {
    return {
      kind: 'part2_story',
      instruction: rawContent || 'Write your story in about 100 words.',
      story: parseStorySection(bodyWithoutMeta || rawContent),
    };
  }

  if (
    metaKind === 'part2_article' ||
    /Articles wanted|Write an article/i.test(combined)
  ) {
    return {
      kind: 'part2_article',
      instruction: rawContent || 'Write your article in about 100 words.',
      article: parseArticleSection(bodyWithoutMeta || rawContent),
    };
  }

  return {
    kind: 'part1_email',
    instruction:
      rawContent || 'Write your email using all the notes (in about 100 words).',
    email: parseEmailSection(
      bodyWithoutMeta || rawContent,
      'Read this email from your English-speaking friend and the notes you have made.',
    ),
  };
}

export function buildWritingPassageTemplate(kind: WritingTaskKind): string {
  if (kind === 'part1_email') {
    return `${WRITING_META_PREFIX}${JSON.stringify({ part: 'part1_email' })}-->
Read this email from your English-speaking friend Alex and the notes you have made.

From: Alex
Subject: Weekend cycling trip

Hi!
I'm really excited about our cycling trip next weekend! Do you think we should go on Saturday or Sunday?
Let's meet near the park entrance at 9 a.m. Also, what food or equipment should we bring with us?
Do you want to invite anyone else from our English class?
Write back soon!
Alex

Notes:
1. Great! (Say how excited you are)
2. Say which day you prefer and why
3. Suggest what to bring (snacks, water, helmet...)
4. Say who you want to invite or explain why just two of you`;
  }

  if (kind === 'part2_article') {
    return `${WRITING_META_PREFIX}${JSON.stringify({ part: 'part2_article' })}-->
**Articles wanted!**
*Learning New Skills*
What new skill would you like to learn in your free time?
Why does this skill interest you, and how do you plan to practise it?
Write an article answering these questions and we will publish the best ones on our website!`;
  }

  if (kind === 'part2_story') {
    return `${WRITING_META_PREFIX}${JSON.stringify({ part: 'part2_story' })}-->
Your English teacher has asked you to write a story.
Your story must begin with this sentence:
> When Mia looked out of the train window, she couldn't believe what she saw.`;
  }

  return `${WRITING_META_PREFIX}${JSON.stringify({ part: 'part2_choice' })}-->
### Option 1: Article
**Articles wanted!**
*Music and Free Time*
What kind of music do you enjoy listening to?
When do you usually listen to music, and why is it important in your daily life?
Write an article answering these questions and we will put it on our website!

### Option 2: Story
Your English teacher has asked you to write a story.
Your story must begin with this sentence:
> As soon as Tom opened the old wooden box, a mysterious map fell onto the floor.`;
}
