import type { DraftQuestion, QuizLanguage, Visibility } from '../types/database';

export type ModerationIssueCategory = 'too_short' | 'ai_leak' | 'sensitive' | 'structure';

export interface ModerationIssue {
  scope: 'quiz' | 'question';
  questionNumber?: number;
  tempId?: string;
  category: ModerationIssueCategory;
  message: string;
}

export interface QuizModerationResult {
  passed: boolean;
  autoPrivatelySavedReason?: string;
  issues: ModerationIssue[];
}

// Luôn bắt ở mọi đề (kể cả đề Tiếng Anh và bên trong transcript audio) vì là meta-text AI rò rỉ rõ ràng
const STRICT_AI_LEAK_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  {
    pattern:
      /\bwait\s*[—–-]+\s*(?:actually|no|let\s*me|hold\s*on|looking|reading|re-?reading|checking|sorry|i\s+(?:need|made|misread|should|think|forgot))\b/i,
    label: 'wait — (AI reasoning)',
  },
  { pattern: /\bcorrect_index\b/i, label: 'correct_index' },
  { pattern: /\boption index\b/i, label: 'option index' },
  { pattern: /\bas an ai\b/i, label: 'as an AI' },
  {
    pattern: /\bhere are the\s+\d*\s*(?:questions?|answers?|mcqs?|items?|options?|json)\b/i,
    label: 'here are the questions/answers',
  },
  { pattern: /\[insert\b/i, label: '[insert...' },
  { pattern: /\blorem ipsum\b/i, label: 'lorem ipsum' },
  { pattern: /\btodo:/i, label: 'TODO:' },
];

// Các cụm giao tiếp tiếng Anh dễ xuất hiện tự nhiên trong hội thoại / bài đọc tiếng Anh:
// bỏ qua bên trong block ```audio ... ``` và bỏ qua khi đề là Tiếng Anh / môn Tiếng Anh.
const CONVERSATIONAL_EN_LEAK_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bwait\s*[—–-]/i, label: 'wait —' },
  { pattern: /\blet['’]?s check\b/i, label: "let's check" },
  { pattern: /\bi cannot\b/i, label: 'I cannot' },
  { pattern: /\bhere are the\b/i, label: 'here are the' },
];

function stripAudioCodeBlocks(text: string): string {
  if (!text) return '';
  return text.replace(/```audio\b[\s\S]*?```/gi, ' ');
}

function isEnglishQuizContextForModeration(params: {
  title: string;
  description?: string;
  language?: QuizLanguage;
  courseCode?: string | null;
  courseName?: string | null;
  questions: DraftQuestion[];
}): boolean {
  if (params.language === 'en') return true;
  const codeUpper = (params.courseCode || '').trim().toUpperCase();
  const courseLower = (params.courseName || '').trim().toLowerCase();
  if (
    codeUpper.startsWith('ENG') ||
    /\b(?:english|tiếng anh|pet|toeic|vstep|ielts|cambridge)\b/i.test(
      `${codeUpper} ${courseLower}`,
    )
  ) {
    return true;
  }
  const metaText = `${params.title} ${params.description || ''}`;
  if (/\b(?:english|tiếng anh|pet|toeic|vstep|ielts|cambridge|listening|reading)\b/i.test(metaText)) {
    return true;
  }
  if (
    params.questions.some((q) =>
      /```audio\b|^(?:man|woman|speaker\s*[ab]|narrator)\s*:/im.test(q.passage || ''),
    )
  ) {
    return true;
  }
  return false;
}

const SENSITIVE_PATTERNS: RegExp[] = [
  // Vietnamese profanity (word-bounded)
  /(?<![\p{L}\p{N}_])(địt|đụ|lồn|buồi|cặc|đéo|vãi lồn|vãi cặc|đĩ điếm|đồ chó đẻ|ngu vãi)(?![\p{L}\p{N}_])/iu,
  // English profanity
  /(?<![\p{L}\p{N}_])(fuck|fucking|shit|bitch|asshole|motherfucker|dickhead|cunt)(?![\p{L}\p{N}_])/iu,
  // Gambling / betting
  /(?<![\p{L}\p{N}_])(cá độ|nhà cái|tài xỉu|lô đề|xóc đĩa|nổ hũ|kubet|bet88|go88|sunwin|casino trực tuyến)(?![\p{L}\p{N}_])/iu,
  // Illegal drugs (specific phrases to avoid false positives in academic texts)
  /(?<![\p{L}\p{N}_])(ma túy đá|hàng đá|thuốc lắc|heroin|ketamine)(?![\p{L}\p{N}_])/iu,
  // Adult / 18+ spam
  /(?<![\p{L}\p{N}_])(khiêu dâm|phim sex|sex toy|porn|onlyfans|hentai)(?![\p{L}\p{N}_])/iu,
  // Spam links / ads
  /(?:t\.me\/|bit\.ly\/|zalo\.me\/g\/|inbox zalo|kiếm tiền online|vay tiền nhanh)/i,
];

function hasOddUnescapedDollars(text: string): boolean {
  if (!text) return false;
  const stripped = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ');
  let count = 0;
  for (let i = 0; i < stripped.length; i++) {
    if (stripped[i] === '$' && stripped[i - 1] !== '\\') {
      count += 1;
    }
  }
  return count % 2 === 1;
}

function findAiLeakLabel(
  texts: string[],
  opts?: { skipConversationalEn?: boolean },
): string | null {
  for (const t of texts) {
    if (!t) continue;
    for (const item of STRICT_AI_LEAK_PATTERNS) {
      if (item.pattern.test(t)) return item.label;
    }
    if (!opts?.skipConversationalEn) {
      const outsideAudio = stripAudioCodeBlocks(t);
      if (!outsideAudio.trim()) continue;
      for (const item of CONVERSATIONAL_EN_LEAK_PATTERNS) {
        if (item.pattern.test(outsideAudio)) return item.label;
      }
    }
  }
  return null;
}

function hasSensitiveContent(texts: string[]): boolean {
  for (const t of texts) {
    if (!t) continue;
    for (const pat of SENSITIVE_PATTERNS) {
      if (pat.test(t)) return true;
    }
  }
  return false;
}

export function moderateQuizForPublish(params: {
  title: string;
  description?: string;
  questions: DraftQuestion[];
  visibility: Visibility;
  language?: QuizLanguage;
  courseCode?: string | null;
  courseName?: string | null;
}): QuizModerationResult {
  const { title, description = '', questions, visibility } = params;
  const issues: ModerationIssue[] = [];
  const skipConversationalEn = isEnglishQuizContextForModeration(params);

  const hasWritingExam = questions.some((q) => q.question_type === 'writing');
  if (visibility === 'public' && !hasWritingExam && questions.length < 10) {
    issues.push({
      scope: 'quiz',
      category: 'too_short',
      message: `Cần tối thiểu 10 câu hỏi để phát hành Công khai (hiện có ${questions.length} câu).`,
    });
  }

  const quizMetaLeak = findAiLeakLabel([title, description], {
    skipConversationalEn,
  });
  if (quizMetaLeak) {
    issues.push({
      scope: 'quiz',
      category: 'ai_leak',
      message: `Tiêu đề hoặc mô tả chứa cụm từ AI chưa dọn ("${quizMetaLeak}").`,
    });
  }

  if (hasSensitiveContent([title, description])) {
    issues.push({
      scope: 'quiz',
      category: 'sensitive',
      message: 'Tiêu đề hoặc mô tả chứa từ ngữ nhạy cảm, tục tĩu hoặc spam quảng cáo.',
    });
  }

  questions.forEach((q, idx) => {
    const questionNumber = idx + 1;
    const contentTrimmed = (q.content || '').trim();
    const isTf = q.question_type === 'true_false';
    const isShort = q.question_type === 'short_answer';
    const isDropdown = q.question_type === 'dropdown_match';
    const isMulti = q.question_type === 'multi_select';
    const isWriting = q.question_type === 'writing';
    const writingPromptLen = (q.passage || '').trim().length;

    if (contentTrimmed.length < 8 && !(isWriting && writingPromptLen >= 12)) {
      issues.push({
        scope: 'question',
        questionNumber,
        tempId: q.tempId,
        category: 'too_short',
        message: `Câu ${questionNumber}: nội dung câu hỏi quá ngắn (< 8 ký tự).`,
      });
    }

    if (isDropdown) {
      const matchItems = Array.isArray(q.match_items) ? q.match_items : [];
      const validItems = matchItems.filter((item) => {
        const label = (item?.label || '').trim();
        const choices = Array.isArray(item?.choices)
          ? item.choices.map((c) => (c || '').trim()).filter(Boolean)
          : [];
        const answer = (item?.answer || '').trim();
        return Boolean(label) && choices.length >= 2 && Boolean(answer) && choices.includes(answer);
      });

      if (validItems.length < 2 || validItems.length < matchItems.length) {
        issues.push({
          scope: 'question',
          questionNumber,
          tempId: q.tempId,
          category: 'structure',
          message: `Câu ${questionNumber}: câu ghép Dropdown cần ít nhất 2 dòng hợp lệ (có nhãn, tối thiểu 2 lựa chọn và đáp án đúng nằm trong lựa chọn).`,
        });
      }
    } else if (isWriting) {
      if (!(q.passage || '').trim() && contentTrimmed.length < 12) {
        issues.push({
          scope: 'question',
          questionNumber,
          tempId: q.tempId,
          category: 'structure',
          message: `Câu ${questionNumber}: bài Writing cần có đề bài / hướng dẫn rõ ràng.`,
        });
      }
    } else if (!isTf && !isShort) {
      const rawOptions = q.options || [];
      const nonEmptyOpts = rawOptions.map((o) => o.trim()).filter(Boolean);
      if (nonEmptyOpts.length < 2) {
        issues.push({
          scope: 'question',
          questionNumber,
          tempId: q.tempId,
          category: 'structure',
          message: `Câu ${questionNumber}: cần ít nhất 2 phương án trả lời có chữ.`,
        });
      } else {
        const lowerOpts = nonEmptyOpts.map((o) => o.toLowerCase());
        if (new Set(lowerOpts).size < lowerOpts.length) {
          issues.push({
            scope: 'question',
            questionNumber,
            tempId: q.tempId,
            category: 'structure',
            message: `Câu ${questionNumber}: có 2 phương án trùng nội dung.`,
          });
        }
      }

      if (isMulti) {
        const validIndices = (q.correct_indices || []).filter(
          (cIdx) =>
            Number.isInteger(cIdx) &&
            cIdx >= 0 &&
            cIdx < rawOptions.length &&
            (rawOptions[cIdx] || '').trim().length > 0,
        );
        if (validIndices.length < 1) {
          issues.push({
            scope: 'question',
            questionNumber,
            tempId: q.tempId,
            category: 'structure',
            message: `Câu ${questionNumber}: câu Chọn nhiều cần ít nhất 1 đáp án đúng hợp lệ.`,
          });
        }
      }
    }

    const matchTexts = isDropdown && Array.isArray(q.match_items)
      ? q.match_items.flatMap((item) => [
          item?.label || '',
          ...(Array.isArray(item?.choices) ? item.choices : []),
          item?.answer || '',
        ])
      : [];

    const allTexts = [
      q.content || '',
      q.passage || '',
      ...(q.options || []),
      ...matchTexts,
      q.explanation || '',
    ];

    if (allTexts.some(hasOddUnescapedDollars)) {
      issues.push({
        scope: 'question',
        questionNumber,
        tempId: q.tempId,
        category: 'structure',
        message: `Câu ${questionNumber}: có dấu $ LaTeX bị lẻ (chưa đóng công thức).`,
      });
    }

    const qLeak = findAiLeakLabel(allTexts, { skipConversationalEn });
    if (qLeak) {
      issues.push({
        scope: 'question',
        questionNumber,
        tempId: q.tempId,
        category: 'ai_leak',
        message: `Câu ${questionNumber}: phát hiện chuỗi AI rò rỉ/placeholder ("${qLeak}").`,
      });
    }

    if (hasSensitiveContent(allTexts)) {
      issues.push({
        scope: 'question',
        questionNumber,
        tempId: q.tempId,
        category: 'sensitive',
        message: `Câu ${questionNumber}: phát hiện từ ngữ tục tĩu, nhạy cảm hoặc link spam.`,
      });
    }
  });

  const passed = issues.length === 0;
  return {
    passed,
    issues,
    autoPrivatelySavedReason:
      !passed && visibility !== 'private'
        ? `Bộ đề đã được tự động lưu ở chế độ Riêng tư (private) vì phát hiện ${issues.length} vấn đề cần rà soát trước khi công khai.`
        : undefined,
  };
}
