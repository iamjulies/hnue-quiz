import { supabase } from './supabase';
import { stripCitationTags } from './text';
import {
  getTrueFalseSubLabel,
  isEducationPsychCourseContext,
  TRUE_FALSE_MAX_SUB_ITEMS,
  TRUE_FALSE_MIN_SUB_ITEMS,
} from './scoring';
import type {
  Difficulty,
  DraftQuestion,
  QuestionType,
  QuizFormat,
  TrueFalseBooleanTuple,
} from '../types/database';

export { stripCitationTags };

const GEMINI_KEY_STORAGE = 'hnue-gemini-api-key';

export const GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-2.5-flash'] as const;

export function sanitizeApiKey(raw: string): string {
  return raw.trim().replace(/^["'`]+|["'`]+$/g, '').trim();
}

export function isLikelyValidGeminiKey(key: string): boolean {
  const clean = sanitizeApiKey(key);
  return !clean || /^AIza[0-9A-Za-z_-]{20,}$/.test(clean);
}

export function getPersonalGeminiKey(): string {
  try {
    return sanitizeApiKey(localStorage.getItem(GEMINI_KEY_STORAGE) || '');
  } catch {
    return '';
  }
}

export function setPersonalGeminiKey(key: string): void {
  try {
    const clean = sanitizeApiKey(key);
    if (clean) {
      localStorage.setItem(GEMINI_KEY_STORAGE, clean);
    } else {
      localStorage.removeItem(GEMINI_KEY_STORAGE);
    }
  } catch {
    // ignore storage errors
  }
}

export interface AttachedBinaryFile {
  name?: string;
  mimeType: string;
  base64: string;
}

export type EnglishPartKey = 'pet_part1' | 'pet_part3' | 'pet_part5' | 'vocab_grammar';
export type EnglishPartsSelection = Partial<Record<EnglishPartKey, number>>;

export const DEFAULT_ENGLISH_PARTS: Required<EnglishPartsSelection> = {
  pet_part1: 5,
  pet_part3: 5,
  pet_part5: 6,
  vocab_grammar: 10,
};

export const ENGLISH_PART_CONFIGS: Array<{
  key: EnglishPartKey;
  shortTitle: string;
  label: string;
  hint: string;
  defaultCount: number;
  maxCount: number;
}> = [
  {
    key: 'pet_part1',
    shortTitle: 'PET Part 1',
    label: 'PET Part 1 (Short Texts / Notices / Emails)',
    hint: 'Văn bản ngắn 30–60 từ trong passage (biển báo, tin nhắn, email) hỏi ý nghĩa/mục đích.',
    defaultCount: 5,
    maxCount: 20,
  },
  {
    key: 'pet_part3',
    shortTitle: 'PET Part 3',
    label: 'PET Part 3 (Reading Comprehension)',
    hint: 'Đoạn văn 220–320 từ dùng chung passage cho nhóm câu đọc hiểu sâu.',
    defaultCount: 5,
    maxCount: 20,
  },
  {
    key: 'pet_part5',
    shortTitle: 'PET Part 5',
    label: 'PET Part 5 (4-option Multiple-Choice Cloze)',
    hint: 'Đoạn văn 130–180 từ có chỗ trống (1), (2), (3)... trong passage; 4 đáp án cùng từ loại.',
    defaultCount: 6,
    maxCount: 20,
  },
  {
    key: 'vocab_grammar',
    shortTitle: 'Vocab & Grammar',
    label: 'Vocabulary & Grammar in Context (Destination B1)',
    hint: 'Câu hỏi đơn lẻ (passage trống) luyện từ vựng, collocations & ngữ pháp theo Unit.',
    defaultCount: 10,
    maxCount: 30,
  },
];

export function sanitizeEnglishParts(raw?: unknown): EnglishPartsSelection {
  if (!raw || typeof raw !== 'object') return {};
  const input = raw as Record<string, unknown>;
  const cleaned: EnglishPartsSelection = {};
  for (const cfg of ENGLISH_PART_CONFIGS) {
    const val = Number(input[cfg.key]);
    if (Number.isFinite(val) && val >= 1) {
      cleaned[cfg.key] = Math.min(cfg.maxCount, Math.max(1, Math.round(val)));
    }
  }
  return cleaned;
}

export function getEnglishPartsTotal(parts?: EnglishPartsSelection): number {
  if (!parts) return 0;
  return ENGLISH_PART_CONFIGS.reduce((sum, cfg) => {
    const val = Number(parts[cfg.key]);
    return Number.isFinite(val) && val > 0 ? sum + Math.round(val) : sum;
  }, 0);
}

export type EnglishFocus =
  | 'mixed_pet'
  | 'pet_part1'
  | 'pet_part3'
  | 'pet_part5'
  | 'vocab_grammar';

export const ENGLISH_FOCUS_OPTIONS: Array<{
  value: EnglishFocus;
  label: string;
  hint: string;
}> = [
  {
    value: 'mixed_pet',
    label: 'Đề tổng hợp Reading & Use of English (PET Part 1 + Part 3 + Part 5 + Vocab/Grammar)',
    hint: 'Phối hợp đầy đủ các dạng chuẩn Cambridge B1 PET theo tài liệu tải lên.',
  },
  {
    value: 'pet_part1',
    label: 'Chỉ PET Part 1 (Short Texts / Notices / Emails)',
    hint: '100% văn bản ngắn 30–60 từ trong passage (biển báo, tin nhắn, email) hỏi ý nghĩa/mục đích.',
  },
  {
    value: 'pet_part3',
    label: 'Chỉ PET Part 3 (Reading Comprehension)',
    hint: '100% đoạn văn 220–320 từ dùng chung passage cho 4–5 câu đọc hiểu sâu.',
  },
  {
    value: 'pet_part5',
    label: 'Chỉ PET Part 5 (4-option Multiple-Choice Cloze)',
    hint: '100% đoạn văn 130–180 từ có chỗ trống (1), (2), (3)... trong passage; 4 đáp án cùng từ loại.',
  },
  {
    value: 'vocab_grammar',
    label: 'Chỉ Vocabulary & Grammar in Context (Destination B1)',
    hint: '100% câu hỏi đơn lẻ (passage trống) luyện từ vựng, collocations & ngữ pháp theo Unit.',
  },
];

export type TrueFalseSubItemOption = 'auto_4_10' | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export interface GenerateQuizParams {
  courseName: string;
  courseCode?: string;
  courseCategory?: string;
  topic: string;
  quizFormat?: QuizFormat;
  mcqCount?: number;
  trueFalseCount?: number;
  shortAnswerCount?: number;
  tfSubItemCount?: TrueFalseSubItemOption;
  englishParts?: EnglishPartsSelection;
  englishFocus?: EnglishFocus;
  textContent?: string;
  files?: AttachedBinaryFile[];
  attachedFileNames?: string[];
  /** Legacy single-file fields kept for compatibility */
  fileBase64?: string;
  fileMimeType?: string;
  questionCount: number;
  difficulty: 'mixed' | Difficulty;
}

export interface GenerateStudyNoteParams {
  courseName: string;
  courseCode?: string;
  courseCategory?: string;
  topic: string;
  textContent?: string;
  files?: AttachedBinaryFile[];
  attachedFileNames?: string[];
}

export interface GeneratedStudyNote {
  title: string;
  summary: string;
  content: string;
}

export interface DifficultyConfig {
  value: 'mixed' | Difficulty;
  selectLabel: string;
  promptLabel: string;
  ratios: { easy: number; medium: number; hard: number };
}

export const DIFFICULTY_OPTIONS: DifficultyConfig[] = [
  {
    value: 'mixed',
    selectLabel: 'Ma trận chuẩn (30% Dễ • 50% TB • 20% Khó)',
    promptLabel: 'Ma trận thi chuẩn (30% Dễ • 50% Trung bình • 20% Khó)',
    ratios: { easy: 0.3, medium: 0.5, hard: 0.2 },
  },
  {
    value: 'easy',
    selectLabel: 'Nền tảng (70% Dễ • 30% TB)',
    promptLabel: 'Nền tảng / Cơ bản (70% Dễ • 30% Trung bình • 0% Khó)',
    ratios: { easy: 0.7, medium: 0.3, hard: 0 },
  },
  {
    value: 'medium',
    selectLabel: 'Chuẩn kiểm tra (20% Dễ • 60% TB • 20% Khó)',
    promptLabel: 'Chuẩn kiểm tra (20% Dễ • 60% Trung bình • 20% Khó)',
    ratios: { easy: 0.2, medium: 0.6, hard: 0.2 },
  },
  {
    value: 'hard',
    selectLabel: 'Nâng cao (10% Dễ • 40% TB • 50% Khó)',
    promptLabel: 'Nâng cao / Phân loại (10% Dễ • 40% Trung bình • 50% Khó)',
    ratios: { easy: 0.1, medium: 0.4, hard: 0.5 },
  },
];

function buildDifficultyPromptLine(difficulty: 'mixed' | Difficulty, questionCount: number): string {
  const cfg = DIFFICULTY_OPTIONS.find((item) => item.value === difficulty) ?? DIFFICULTY_OPTIONS[0];
  const total = Math.max(1, Math.round(questionCount));
  const easyCount = cfg.ratios.easy === 0 ? 0 : Math.round(total * cfg.ratios.easy);
  let hardCount = cfg.ratios.hard === 0 ? 0 : Math.round(total * cfg.ratios.hard);
  if (easyCount + hardCount > total) {
    hardCount = Math.max(0, total - easyCount);
  }
  const mediumCount = Math.max(0, total - easyCount - hardCount);

  return `Mức độ: ${cfg.promptLabel}. Phân bố bắt buộc (tổng ${total} câu): ${easyCount} câu "easy", ${mediumCount} câu "medium", ${hardCount} câu "hard" — hãy gán đúng trường "difficulty" ("easy" | "medium" | "hard") tương ứng cho từng câu theo đúng số lượng trên.`;
}

export type PromptProfile =
  | 'chemistry'
  | 'math_it'
  | 'english'
  | 'politics_law'
  | 'pedagogy_psych'
  | 'general';

export const ENGLISH_PROFILE_REGEX =
  /ti[eế]ng\s*anh|\benglish\b|\bcambridge\b|\bpet\b|\bb1\b|\btoeic\b|\bielts\b/i;

export function isEnglishQuizContext(params: {
  courseName?: string | null;
  courseCode?: string | null;
  title?: string | null;
}): boolean {
  const code = params.courseCode?.trim() || '';
  const combined = `${params.courseName || ''} ${code} ${params.title || ''}`.trim();
  return Boolean(code && /^ENGL/i.test(code)) || ENGLISH_PROFILE_REGEX.test(combined);
}

const PEDAGOGY_PROFILE_REGEX =
  /t[aâ]m\s*l[iíý]\s*h[oọ]c|gi[aá]o\s*d[uụ]c\s*h[oọ]c|giao\s*ti[eế]p\s*s[uư]\s*ph[aạ]m|l[yý]\s*lu[aậ]n\s*d[aạ]y\s*h[oọ]c|\bppdh\b|ph[uư][oơ]ng\s*ph[aá]p\s*d[aạ]y\s*h[oọ]c|d[aạ]y\s*h[oọ]c|đ[aá]nh\s*gi[aá]\s*(?:trong\s+)?gi[aá]o\s*d[uụ]c|ch[uư][oơ]ng\s*tr[iì]nh\s*nh[aà]\s*tr[uư][oờ]ng|\bnvsp\b|nghi[eệ]p\s*v[uụ]\s*s[uư]\s*ph[aạ]m|s[uư]\s*ph[aạ]m/i;

const MATH_IT_PROFILE_REGEX =
  /\bto[aá]n\b|\bmath\s*160\b|th[oố]ng\s*k[eê]|ma\s*tr[aậ]n|đ[iị]nh\s*th[uứ]c|vi\s*t[ií]ch\s*ph[aâ]n|đ[aạ]i\s*s[oố]|gi[aả]i\s*t[ií]ch|x[aá]c\s*su[aấ]t|khoa\s*h[oọ]c\s*m[aá]y\s*t[ií]nh|tin\s*h[oọ]c|l[aậ]p\s*tr[iì]nh|c[aấ]u\s*tr[uú]c\s*d[uữ]\s*li[eệ]u|thu[aậ]t\s*to[aá]n|c[oơ]\s*s[oở]\s*d[uữ]\s*li[eệ]u|\b(?:math|calculus|algebra|statistics|computer\s*science|programming)\b/i;

export const MATRIX_COURSE_REGEX =
  /\bmath\s*160\b|ma\s*tr[aậ]n|đ[iị]nh\s*th[uứ]c|đ[aạ]i\s*s[oố]\s*tuy[eế]n\s*t[ií]nh|\blinear\s*algebra\b|\bmatrix\b|\bdeterminant\b/i;

export function isMatrixCourseContext(params: {
  courseName?: string | null;
  courseCode?: string | null;
  topic?: string | null;
}): boolean {
  const code = params.courseCode?.trim() || '';
  if (/^MATH\s*160$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ''} ${params.topic || ''}`.trim();
  return MATRIX_COURSE_REGEX.test(combined);
}

const POLITICS_LAW_PROFILE_REGEX =
  /tri[eế]t\s*h[oọ]c|kinh\s*t[eế]\s*ch[ií]nh\s*tr[iị]|\bktct\b|\bcnxhkh\b|ch[uủ]\s*ngh[iĩ]a\s*x[aã]\s*h[oộ]i|t[uư]\s*t[uư][oở]ng\s*h[oồ]\s*ch[ií]\s*minh|\btthcm\b|l[iị]ch\s*s[uử]\s*đ[aả]ng|ph[aá]p\s*lu[aậ]t|lu[aậ]t\s*h[oọ]c|qu[oố]c\s*ph[oò]ng|\bgdqp\b|an\s*ninh|qu[aâ]n\s*s[uự]|chi[eế]n\s*đ[aấ]u|ch[ií]nh\s*tr[iị]\s*h[oọ]c/i;

const CHEM_COURSE_TOPIC_REGEX =
  /\bchem(?:istry)?\b|h[oó]a\s+(?:h[oọ]c|l[yý]|đ[aạ]i\s*c[uư][oơ]ng|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|ph[aâ]n\s*t[ií]ch|sinh|m[oô]i\s*tr[uư][oờ]ng|l[uư][oợ]ng\s*t[uử]|ch[aấ]t|tr[iị])|ho[aá]\s+(?:h[oọ]c|l[yý]|đ[aạ]i\s*c[uư][oơ]ng|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|ph[aâ]n\s*t[ií]ch|sinh|m[oô]i\s*tr[uư][oờ]ng|l[uư][oợ]ng\s*t[uử])|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|hidrocacbon|hydrocarbon|c[aâ]n\s*b[aằ]ng\s*ion|ph[aâ]n\s*t[ií]ch\s*th[eể]\s*t[ií]ch|ph[aâ]n\s*t[ií]ch\s*c[oô]ng\s*c[uụ]|th\s*ph[aâ]n\s*t[ií]ch|th\s*h[uữ]u\s*c[oơ]|pp\s*ph[oổ]|c[aấ]u\s*tr[uú]c\s*ho[aá]\s*h[oọ]c|c[aấ]u\s*tr[uú]c\s*h[oó]a\s*h[oọ]c|khtn|khoa\s*h[oọ]c\s*t[uự]\s*nhi[eê]n|đ[iị][eệ]n\s*ho[aá]|đ[iị][eệ]n\s*h[oó]a|nhi[eệ]t\s*đ[oộ]ng|đ[oộ]ng\s*h[oó]a|l[uư][oợ]ng\s*t[uử]|iupac/i;

const CHEM_TEXT_REGEX =
  /\\ce\{|h[oó]a\s*h[oọ]c|ho[aá]\s*h[oọ]c|nguy[eê]n\s*t[oố]\s*h[oó]a|ph[aả]n\s*[uứ]ng\s*h[oó]a|li[eê]n\s*k[eế]t\s*h[oó]a|c[aâ]n\s*b[aằ]ng\s*h[oó]a|h[oó]a\s*tr[iị]|h[oó]a\s*ch[aấ]t|chu[aẩ]n\s*đ[oộ]|hiđrocacbon|hidrocacbon|axit\s+cacboxylic|acid\s+carboxylic|iupac|\bpka\b|\bpkb\b|\bmol\/l\b/i;

export function detectPromptProfile(
  courseName = '',
  topic = '',
  extra?: { courseCode?: string; courseCategory?: string; textContent?: string },
): PromptProfile {
  const code = extra?.courseCode?.trim() || '';
  const category = extra?.courseCategory?.trim() || '';
  const headerText = `${courseName} ${topic}`.trim();

  if ((code && /^ENGL/i.test(code)) || ENGLISH_PROFILE_REGEX.test(headerText)) {
    return 'english';
  }
  if (
    category === 'Nghiệp vụ Sư phạm' ||
    (code && /^PSYC/i.test(code)) ||
    PEDAGOGY_PROFILE_REGEX.test(headerText)
  ) {
    return 'pedagogy_psych';
  }
  if ((code && /^(?:MATH|COMP)/i.test(code)) || MATH_IT_PROFILE_REGEX.test(headerText)) {
    return 'math_it';
  }
  if (
    category === 'GD Quốc phòng' ||
    (code && /^(?:PHIS|POLI|DEFE)/i.test(code)) ||
    POLITICS_LAW_PROFILE_REGEX.test(headerText)
  ) {
    return 'politics_law';
  }
  if (
    category === 'Chuyên ngành Hóa học' ||
    (code && /^CHEM/i.test(code)) ||
    CHEM_COURSE_TOPIC_REGEX.test(headerText) ||
    (extra?.textContent && CHEM_TEXT_REGEX.test(extra.textContent.slice(0, 6000)))
  ) {
    return 'chemistry';
  }
  return 'general';
}

export function isEnglishContext(params: {
  courseName?: string;
  courseCode?: string;
  courseCategory?: string;
  topic?: string;
}): boolean {
  return detectPromptProfile(params.courseName, params.topic, params) === 'english';
}

export function isChemistryContext(params: {
  courseName?: string;
  courseCode?: string;
  courseCategory?: string;
  topic?: string;
  textContent?: string;
}): boolean {
  return detectPromptProfile(params.courseName, params.topic, params) === 'chemistry';
}

function getEnglishFocusLines(englishFocus: EnglishFocus = 'mixed_pet'): string[] {
  switch (englishFocus) {
    case 'pet_part1':
      return [
        '- BẮT BUỘC 100% câu hỏi thuộc định dạng Cambridge B1 PET Part 1 (Short Texts / Notices / Emails), KHÔNG trộn các dạng khác:',
        '  * Mỗi câu hỏi là một văn bản ngắn độc lập (biển báo, thông báo, tin nhắn, ghi chú hoặc email ngắn dài 30–60 từ) bọc trong blockquote Markdown (thêm `> ` ở đầu mỗi dòng trong trường "passage").',
        '  * "content" hỏi thông điệp, mục đích hoặc yêu cầu của văn bản (VD: "What does this notice say?", "Why did Mark write this email?"); 4 options diễn đạt lại ý nghĩa (paraphrase), tránh lặp nguyên văn từ khóa.',
      ];
    case 'pet_part3':
      return [
        '- BẮT BUỘC 100% câu hỏi thuộc định dạng Cambridge B1 PET Part 3 (Reading Comprehension), KHÔNG tạo câu Cloze điền chỗ trống hay câu ngữ pháp rời:',
        '  * Biên soạn bài đọc hoàn chỉnh dài 220–320 từ (nếu nhiều hơn 6 câu có thể chia 2 bài đọc, mỗi bài dùng cho 4–5 câu liên tiếp) và gán nguyên văn bài đọc GIỐNG HỆT NHAU từng ký tự vào trường "passage" của từng câu trong nhóm.',
        '  * Các câu hỏi kiểm tra đúng kỹ năng PET Part 3: detail (paraphrased), writer\'s attitude/purpose, inference và main idea.',
      ];
    case 'pet_part5':
      return [
        '- BẮT BUỘC 100% câu hỏi thuộc định dạng Cambridge B1 PET Part 5 (4-option Multiple-Choice Cloze), KHÔNG tạo câu đọc hiểu ý chính hay câu ngữ pháp đơn lẻ:',
        '  * Biên soạn đoạn văn hoàn chỉnh dài 130–180 từ có các chỗ trống đánh số (1), (2), (3)... tương ứng với từng câu hỏi (nếu số câu > 8 có thể chia 2 đoạn văn, mỗi đoạn 5–6 chỗ trống) và gán nguyên văn đoạn văn GIỐNG HỆT NHAU từng ký tự vào "passage" của các câu trong nhóm.',
        '  * "content" chỉ rõ vị trí chỗ trống (VD: "Question (1): Choose the word that best fits gap (1)."); 4 options BẮT BUỘC cùng từ loại và hợp ngữ pháp chỗ trống, kiểm tra collocations, phrasal verbs, prepositions, linking words.',
      ];
    case 'vocab_grammar':
      return [
        '- BẮT BUỘC 100% câu hỏi thuộc dạng Vocabulary & Grammar in Context theo chuẩn Destination B1 / Cambridge PET, KHÔNG viết đoạn văn đọc hiểu hay bài Cloze nhiều câu:',
        '  * Tất cả câu hỏi để "passage": "" (mỗi câu là câu đơn/ngữ cảnh ngắn độc lập có chỗ trống _____ hoặc hỏi cách dùng tương đương).',
        '  * Bám sát từ vựng, collocations, phrasal verbs, word formation, thì động từ, câu điều kiện, bị động, mệnh đề quan hệ trong tài liệu; 4 options cùng cấu trúc/từ loại, độ dài tương đương, chứa lỗi gây nhầm ở trình độ A2–B1; mỗi câu dùng ngữ cảnh độc lập, không lặp lại hay gợi ý đáp án cho câu khác.',
      ];
    case 'mixed_pet':
    default:
      return [
        '- Phân bổ câu hỏi bám sát tài liệu theo đúng các dạng bài chuẩn Cambridge B1 Preliminary (PET) & Destination B1:',
        '  * PET Part 1 (Short Texts / Notices / Emails): Các đoạn thông báo, tin nhắn, email ngắn (30–60 từ) đặt trong "passage", hỏi ý nghĩa hoặc mục đích.',
        '  * PET Part 3 (Reading Comprehension): Đoạn văn (200–320 từ) đặt trong "passage" dùng chung cho 4–5 câu hỏi về detail (paraphrased), writer\'s attitude/purpose, inference, main idea (gán nguyên văn "passage" giống hệt nhau giữa các câu trong nhóm).',
        '  * PET Part 5 (Multiple-Choice Cloze): Đoạn văn (130–180 từ) có các chỗ trống (1), (2), (3)... đặt trong "passage" (giống hệt nhau giữa các câu trong nhóm), kiểm tra collocations, phrasal verbs, prepositions, linking words (4 options phải cùng từ loại và hợp ngữ pháp chỗ trống).',
        '  * Vocabulary & Grammar in Context: Các câu đơn lẻ ("passage": "") chỉ bám cùng chủ điểm/từ vựng mục tiêu của bài học, TUYỆT ĐỐI KHÔNG trích nguyên văn câu, tên nhân vật hay ngữ cảnh từ các đoạn văn của Part 1, Part 3, Part 5; 4 phương án có độ dài tương đương, dễ gây nhầm lẫn ở trình độ B1.',
      ];
  }
}

function buildEnglishPartsSummary(parts: EnglishPartsSelection): string {
  const segments: string[] = [];
  if (parts.pet_part1) {
    segments.push(`${parts.pet_part1} câu PET Part 1 (Short Texts/Emails)`);
  }
  if (parts.pet_part3) {
    segments.push(
      `${parts.pet_part3} câu PET Part 3 (Reading Comprehension${
        parts.pet_part3 > 6 ? ' - 2 bài đọc' : ' - 1 bài đọc'
      })`,
    );
  }
  if (parts.pet_part5) {
    segments.push(
      `${parts.pet_part5} câu PET Part 5 (${
        parts.pet_part5 > 8
          ? `chia 2 đoạn Cloze, tổng ${parts.pet_part5} chỗ trống`
          : `1 đoạn Cloze ${parts.pet_part5} chỗ trống`
      })`,
    );
  }
  if (parts.vocab_grammar) {
    segments.push(`${parts.vocab_grammar} câu Vocabulary & Grammar in Context (Destination B1)`);
  }
  return segments.join(' + ');
}

function getEnglishPartsPromptLines(parts: EnglishPartsSelection): string[] {
  const activeCount = getEnglishPartsTotal(parts);
  const unselectedLabels: string[] = [];
  if (!parts.pet_part1) unselectedLabels.push('PET Part 1');
  if (!parts.pet_part3) unselectedLabels.push('PET Part 3');
  if (!parts.pet_part5) unselectedLabels.push('PET Part 5 Cloze');
  if (!parts.vocab_grammar) unselectedLabels.push('Vocabulary & Grammar đơn lẻ');

  const lines: string[] = [
    `- PHÂN BỔ CHÍNH XÁC THEO TỪNG PHẦN (BẮT BUỘC ĐỦ ${activeCount} CÂU):`,
  ];

  if (parts.pet_part1) {
    lines.push(
      `  1) PET Part 1 — ĐÚNG ${parts.pet_part1} CÂU (Short Texts / Notices / Emails):`,
      '     * Mỗi câu là 1 văn bản ngắn độc lập (biển báo, thông báo, tin nhắn, ghi chú hoặc email ngắn dài 30–60 từ) bọc trong blockquote Markdown (thêm `> ` ở đầu mỗi dòng trong "passage").',
      '     * "content" hỏi thông điệp, mục đích hoặc yêu cầu của văn bản (VD: "What does this notice say?", "Why did Mark write this email?"); 4 options diễn đạt lại ý nghĩa (paraphrase), tránh lặp nguyên văn từ khóa.',
    );
  }
  if (parts.pet_part3) {
    lines.push(
      `  2) PET Part 3 — ĐÚNG ${parts.pet_part3} CÂU (Reading Comprehension):`,
      `     * Biên soạn bài đọc hoàn chỉnh dài 220–320 từ (${
        parts.pet_part3 > 6
          ? `chia thành 2 bài đọc, tổng cộng đúng ${parts.pet_part3} câu`
          : `1 bài đọc dùng chung cho cả ${parts.pet_part3} câu liên tiếp`
      }) và gán nguyên văn bài đọc GIỐNG HỆT NHAU từng ký tự vào trường "passage" của từng câu trong nhóm.`,
      "     * Câu hỏi kiểm tra đúng kỹ năng PET Part 3: detail (paraphrased), writer's attitude/purpose, inference và main idea.",
    );
  }
  if (parts.pet_part5) {
    lines.push(
      `  3) PET Part 5 — ĐÚNG ${parts.pet_part5} CÂU (4-option Multiple-Choice Cloze):`,
      `     * Biên soạn đoạn văn hoàn chỉnh dài 130–180 từ có các chỗ trống đánh số (1), (2), (3)... (${
        parts.pet_part5 > 8
          ? `chia 2 đoạn văn, mỗi đoạn 5–6 chỗ trống, tổng cộng đúng ${parts.pet_part5} chỗ trống`
          : `1 đoạn văn có đúng ${parts.pet_part5} chỗ trống tương ứng ${parts.pet_part5} câu`
      }) và gán nguyên văn đoạn văn GIỐNG HỆT NHAU từng ký tự vào "passage" của các câu trong nhóm.`,
      '     * "content" chỉ rõ vị trí chỗ trống (VD: "Question (1): Choose the word that best fits gap (1)."); 4 options BẮT BUỘC cùng từ loại và hợp ngữ pháp chỗ trống, kiểm tra collocations, phrasal verbs, prepositions, linking words.',
    );
  }
  if (parts.vocab_grammar) {
    lines.push(
      `  4) Vocabulary & Grammar in Context — ĐÚNG ${parts.vocab_grammar} CÂU (Destination B1 / PET):`,
      '     * Để "passage": "" cho toàn bộ nhóm câu này (mỗi câu là 1 câu đơn/ngữ cảnh ngắn độc lập có chỗ trống _____ hoặc hỏi cách dùng tương đương).',
      '     * Chỉ bám cùng chủ điểm/từ vựng mục tiêu, collocations, phrasal verbs, word formation, thì động từ, câu điều kiện, bị động, mệnh đề quan hệ của bài học; TUYỆT ĐỐI KHÔNG trích nguyên văn câu, tên nhân vật hay ngữ cảnh từ các đoạn văn của Part 1, Part 3, Part 5; 4 options cùng cấu trúc/từ loại, độ dài tương đương.',
    );
  }
  if (unselectedLabels.length > 0) {
    lines.push(
      `- TUYỆT ĐỐI KHÔNG tạo các dạng không được chọn: ${unselectedLabels.join(', ')}.`,
    );
  }

  return lines;
}

function getProfilePromptSection(
  profile: PromptProfile,
  courseLabel: string,
  englishFocus?: EnglishFocus,
  englishParts?: EnglishPartsSelection,
  isMatrixCourse = false,
): string[] {
  switch (profile) {
    case 'chemistry':
      return [
        'ĐẶC THÙ MÔN HÓA HỌC / KHTN (BẮT BUỘC):',
        '- Danh pháp IUPAC chuẩn quốc tế (CT GDPT 2018 & giáo trình hiện hành: ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, benzene...); tuyệt đối KHÔNG dùng tên phiên âm cũ (axit axetic, axeton, đồng, oxi, hiđro, benzen).',
        '- Công thức hóa học, ion, phương trình dùng mhchem dạng $\\ce{...}$ (hoặc $$\\ce{...}$$ đứng riêng dòng); công thức toán/nhiệt động dùng LaTeX $...$ hoặc $$...$$.',
        '- Phương án nhiễu dựa trên lỗi sai phổ biến môn Hóa (nhầm hệ số cân bằng/tỉ lệ mol, ngược dấu ΔH/ΔG/ΔS, nhầm cơ chế, chất dư/hết, nhầm danh pháp IUPAC).',
      ];
    case 'math_it':
      return [
        'ĐẶC THÙ TOÁN HỌC / THỐNG KÊ / TIN HỌC (BẮT BUỘC):',
        '- Mọi công thức toán, ma trận, tích phân, xác suất-thống kê viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $\\frac{a}{b}$, $\\int_a^b f(x)\\,dx$, $\\sigma^2$); đoạn mã/cú pháp ngắn đặt trong backticks `...`.',
        '- Tạo phương án nhiễu từ các lỗi sai tính toán hoặc tư duy thuật toán thường gặp (sai dấu, thiếu điều kiện biên, nhầm chỉ số/độ phức tạp, sai công thức biến đổi) và giữ cùng định dạng biểu diễn ở cả 4 phương án.',
        ...(isMatrixCourse
          ? [
              'RÀNG BUỘC MÔN MA TRẬN / ĐẠI SỐ TUYẾN TÍNH — KHÔNG ĐƯỢC SỬ DỤNG MÁY TÍNH CẦM TAY (BẮT BUỘC TUÂN THỦ):',
              '- Thi KHÔNG ĐƯỢC SỬ DỤNG MÁY TÍNH CẦM TAY: mọi câu tính toán (định thức, ma trận nghịch đảo, hạng ma trận, nhân/lũy thừa ma trận, hệ phương trình tuyến tính, trị riêng/vectơ riêng, số phức...) BẮT BUỘC phải tính được bằng tay gọn nhẹ trong 1–2 phút.',
              '- Ưu tiên số nguyên nhỏ (chủ yếu từ -3 đến 3), bố trí nhiều số 0, 1, -1, ma trận tam giác, đối xứng hoặc có quy luật đặc biệt; chọn det(A) đẹp (như ±1, ±2, ±3) để nghịch đảo/nghiệm không ra phân số cồng kềnh; đa thức đặc trưng có nghiệm nguyên đẹp; số phức dùng góc lượng giác chuẩn (π/6, π/4, π/3, π/2...).',
              '- TUYỆT ĐỐI TRÁNH ra ma trận 3×3, 4×4 toàn số lớn/lẻ lộn xộn hoặc phép tính số học phức tạp phải dùng máy tính cầm tay.',
              '- Trong trường "explanation", trình bày ngắn gọn mẹo biến đổi / cách tính tay nhanh (như khai triển theo dòng/cột nhiều số 0, biến đổi sơ cấp, tính chất định thức...).',
            ]
          : []),
      ];
    case 'english': {
      const hasCustomParts = getEnglishPartsTotal(englishParts) > 0;
      return [
        'ĐẶC THÙ TIẾNG ANH CHUẨN CAMBRIDGE B1 PRELIMINARY (PET) & DESTINATION B1 (BẮT BUỘC):',
        '- Toàn bộ "passage" (nếu có), "content" và 4 "options" viết 100% bằng Tiếng Anh tự nhiên chuẩn CEFR A2–B1 (British/International English). Riêng "explanation" viết bằng Tiếng Việt ngắn gọn, chỉ rõ từ vựng/collocation/cấu trúc ngữ pháp hoặc dẫn chứng trong đoạn văn.',
        '- CHỐNG LỘ ĐÁP ÁN CHÉO GIỮA CÁC PHẦN (BẮT BUỘC): Các câu Vocabulary & Grammar chỉ bám cùng chủ điểm/từ vựng mục tiêu của bài học, TUYỆT ĐỐI KHÔNG được trích nguyên văn câu, tên nhân vật hay ngữ cảnh từ các đoạn văn của Part 1, Part 3, Part 5; không để nội dung hay từ khóa giữa các phần gợi ý hoặc làm lộ đáp án chéo cho nhau.',
        ...(hasCustomParts
          ? getEnglishPartsPromptLines(englishParts!)
          : getEnglishFocusLines(englishFocus)),
      ];
    }
    case 'politics_law':
      return [
        'ĐẶC THÙ LÝ LUẬN CHÍNH TRỊ / PHÁP LUẬT / GDQP (BẮT BUỘC):',
        '- Dùng văn phong tiếng Việt học thuật chuẩn giáo trình; bám sát chính xác khái niệm, phạm trù, quy luật, điều luật hoặc mốc sự kiện lịch sử, không suy diễn ngoài tài liệu.',
        '- Phương án nhiễu xây dựng từ các khái niệm, chức năng hoặc giai đoạn lịch sử dễ nhầm lẫn nhưng rõ ràng, vừa sức; không lạm dụng LaTeX không cần thiết.',
      ];
    case 'pedagogy_psych':
      return [
        'ĐẶC THÙ TÂM LÍ HỌC / GIÁO DỤC HỌC / PPDH (BẮT BUỘC):',
        '- Ưu tiên xen kẽ các câu hỏi tình huống sư phạm thực tế trên lớp học, giao tiếp sư phạm, thiết kế hoạt động dạy học và đánh giá năng lực học sinh theo hướng đổi mới dạy học (CT GDPT 2018).',
        '- Với câu hỏi xác định khái niệm, quy luật, đặc điểm, nguyên tắc hoặc kĩ năng: 4 phương án chỉ nêu ngắn gọn tên khái niệm/kĩ năng ngang tầm trừu tượng với 3 phương án nhiễu; CẤM TUYỆT ĐỐI chêm chú thích, định nghĩa hay liên hệ trong ngoặc đơn (...) hoặc vế phụ vào riêng đáp án đúng.',
        '- Phương án nhiễu phản ánh các hướng xử lý sư phạm chưa tối ưu hoặc nhầm lẫn khái niệm tâm lí/phương pháp dạy học; giữ "passage" cho tình huống chung nhiều câu hỏi nếu cần.',
        '- TUYỆT ĐỐI KHÔNG hỏi số liệu điều tra/khảo sát thực nghiệm minh họa vụn vặt trong giáo trình (VD: số lượng mẫu khảo sát "615 học sinh...", tên địa phương khảo sát hay tỷ lệ % điều tra cục bộ); chỉ khai thác bản chất tâm lí, quy luật, nguyên tắc, kĩ năng và vận dụng sư phạm.',
      ];
    case 'general':
    default:
      return [
        `ĐẶC THÙ HỌC PHẦN "${courseLabel}":`,
        '- Giữ đúng văn phong, hệ khái niệm và kiến thức chuẩn của học phần; tuyệt đối KHÔNG tự ý chèn ví dụ/thuật ngữ của môn Hóa học nếu đề không thuộc Hóa học.',
        '- Chỉ dùng LaTeX $...$ / $$...$$ khi thực sự có công thức toán/kỹ thuật; hỗ trợ trường "passage" cho nhóm câu hỏi dùng chung đoạn văn bản/tình huống.',
      ];
  }
}

export function resolveQuizFormatCounts(params: {
  quizFormat?: QuizFormat;
  questionCount?: number;
  mcqCount?: number;
  trueFalseCount?: number;
  shortAnswerCount?: number;
  isEnglish?: boolean;
}): {
  format: QuizFormat;
  mcqCount: number;
  trueFalseCount: number;
  shortAnswerCount: number;
  totalCount: number;
} {
  const totalFallback = Math.max(1, Math.round(Number(params.questionCount) || 10));
  if (params.isEnglish || !params.quizFormat || params.quizFormat === 'mcq_only') {
    return {
      format: 'mcq_only',
      mcqCount: totalFallback,
      trueFalseCount: 0,
      shortAnswerCount: 0,
      totalCount: totalFallback,
    };
  }
  if (params.quizFormat === 'true_false_only') {
    const tf = Math.max(1, Math.round(Number(params.trueFalseCount ?? totalFallback) || 4));
    return {
      format: 'true_false_only',
      mcqCount: 0,
      trueFalseCount: tf,
      shortAnswerCount: 0,
      totalCount: tf,
    };
  }
  if (params.quizFormat === 'short_answer_only') {
    const sa = Math.max(1, Math.round(Number(params.shortAnswerCount ?? totalFallback) || 6));
    return {
      format: 'short_answer_only',
      mcqCount: 0,
      trueFalseCount: 0,
      shortAnswerCount: sa,
      totalCount: sa,
    };
  }
  let mcq = Math.max(0, Math.round(Number(params.mcqCount ?? 12)));
  let tf = Math.max(0, Math.round(Number(params.trueFalseCount ?? 2)));
  const sa = Math.max(0, Math.round(Number(params.shortAnswerCount ?? 0)));
  if (!Number.isFinite(mcq)) mcq = 0;
  if (!Number.isFinite(tf)) tf = 0;
  const safeSa = Number.isFinite(sa) ? sa : 0;
  if (mcq + tf + safeSa <= 0) {
    return {
      format: 'mixed_gdpt_2025',
      mcqCount: 12,
      trueFalseCount: 2,
      shortAnswerCount: 0,
      totalCount: 14,
    };
  }
  return {
    format: 'mixed_gdpt_2025',
    mcqCount: mcq,
    trueFalseCount: tf,
    shortAnswerCount: safeSa,
    totalCount: mcq + tf + safeSa,
  };
}

function resolveTrueFalseSubSpec(
  isEducationPsych: boolean,
  rawSubOption?: TrueFalseSubItemOption,
): {
  isVariable: boolean;
  fixedCount: number | null;
  rangeText: string;
} {
  if (!isEducationPsych) {
    return { isVariable: false, fixedCount: 4, rangeText: '4 ý (a, b, c, d)' };
  }
  if (typeof rawSubOption === 'number' && rawSubOption >= 4 && rawSubOption <= 10) {
    const n = Math.round(rawSubOption);
    return {
      isVariable: n !== 4,
      fixedCount: n,
      rangeText: `${n} ý (a–${getTrueFalseSubLabel(n - 1)})`,
    };
  }
  return {
    isVariable: true,
    fixedCount: null,
    rangeText: '4–10 ý (a–j)',
  };
}

function getTrueFalseGdptRules(opts?: {
  isEducationPsych?: boolean;
  tfSubItemCount?: TrueFalseSubItemOption;
}): string[] {
  const isPsych = Boolean(opts?.isEducationPsych);
  const spec = resolveTrueFalseSubSpec(isPsych, opts?.tfSubItemCount);

  if (!isPsych) {
    return [
      'QUY TẮC RA CÂU HỎI TRẮC NGHIỆM ĐÚNG / SAI 4 Ý (a, b, c, d — CHUẨN GDPT 2025, BẮT BUỘC):',
      '- Gán "question_type": "true_false" và "correct_index": 0.',
      '- Trường "content" nêu MỘT ngữ cảnh, giả thiết, số liệu hoặc tình huống chung thống nhất (có thể đặt đoạn văn/bảng dữ kiện dài trong "passage") để cả 4 ý bám cùng một mạch kiến thức.',
      '- Trường "options" chứa ĐÚNG 4 mệnh đề khẳng định độc lập tương ứng với 4 ý a, b, c, d (TUYỆT ĐỐI KHÔNG viết tiền tố "a) ", "b) ", "c) ", "d) " hay "A. " ở đầu chuỗi trong "options").',
      '- Sắp xếp 4 ý tăng dần mức độ tư duy: ý 1 (a) Nhận biết -> ý 2 (b) Thông hiểu -> ý 3 (c) Vận dụng -> ý 4 (d) Vận dụng cao.',
      '- Mỗi ý là một phát biểu đơn trị (hoàn toàn Đúng hoặc hoàn toàn Sai), độc lập về mặt logic (KHÔNG phụ thuộc kiểu suy ra đáp án từ ý khác, KHÔNG phủ định chéo làm lộ đáp án).',
      '- Trường "tf_answers" là mảng đúng 4 giá trị boolean [true/false, true/false, true/false, true/false] khớp thứ tự với 4 ý trong "options"; phân bố cân bằng ngẫu nhiên Đúng/Sai (tránh 4 ý cùng Đúng hoặc cùng Sai).',
      '- Trong "explanation", giải thích rõ từng ý theo 4 dòng bắt đầu bằng "a) Đúng — ...", "b) Sai — ...", "c) ...", "d) ...".',
    ];
  }

  const countInstruction = spec.fixedCount
    ? `ĐÚNG ${spec.fixedCount} mệnh đề khẳng định độc lập tương ứng với các ý a–${getTrueFalseSubLabel(
        spec.fixedCount - 1,
      )}`
    : 'từ 4 đến 10 mệnh đề khẳng định độc lập (số lượng K biến thiên trong đoạn [4, 10], ứng với các ý a..j)';

  const tfDiversityRule = spec.fixedCount
    ? ''
    : '- PHÂN BỔ ĐA DẠNG SỐ LƯỢNG Ý K (4–10) GIỮA CÁC CÂU (BẮT BUỘC): Nếu đề có nhiều câu Đúng/Sai, KHÔNG ra toàn bộ các câu đều 4 ý giống nhau — hãy phân bổ đa dạng theo độ phong phú của từng tình huống/kiến thức (ví dụ xen kẽ câu 4–5 ý, câu 6–7 ý, câu 8–10 ý).';

  const tfAnswersRule = spec.fixedCount
    ? `- Trường "tf_answers" là mảng boolean (true/false) BẮT BUỘC có độ dài ĐÚNG BẰNG K = ${spec.fixedCount} khớp thứ tự 1-1 với từng ý trong "options"; phân bố cân bằng tự nhiên Đúng/Sai.`
    : '- Trường "tf_answers" là mảng boolean (true/false) BẮT BUỘC có độ dài ĐÚNG BẰNG K (chính xác bằng số phần tử trong "options", trong khoảng 4 đến 10 phần tử), khớp thứ tự 1-1; phân bố cân bằng tự nhiên Đúng/Sai.';

  const tfExplanationRule = spec.fixedCount
    ? `- Trong "explanation", giải thích rõ từng ý theo đúng ${spec.fixedCount} dòng bắt đầu bằng "a) Đúng — ...", "b) Sai — ...", ... đến hết ý "${getTrueFalseSubLabel(
        spec.fixedCount - 1,
      )}) ...".`
    : '- Trong "explanation", giải thích rõ TỪNG Ý theo đúng số lượng K của câu (mỗi ý 1 dòng bắt đầu bằng "a) Đúng — ...", "b) Sai — ...", ... đến hết K ý trong phạm vi a..j).';

  return [
    `QUY TẮC RA CÂU HỎI ĐÚNG / SAI (${spec.rangeText} — CHUẨN TÂM LÍ HỌC GIÁO DỤC HNUE, BẮT BUỘC):`,
    '- Gán "question_type": "true_false" và "correct_index": 0.',
    '- Trường "content" nêu MỘT bối cảnh chung thống nhất: có thể là câu dẫn lý thuyết ngắn gọn về một khái niệm/quy luật trọng tâm HOẶC một tình huống sư phạm/hiện tượng tâm lí học đường (nếu tình huống dài, đặt ngữ liệu trong "passage") để các mệnh đề cùng khai thác.',
    '- KẾT HỢP HAI DẠNG BỐI CẢNH ĐÚNG/SAI (KHÔNG RA 100% TÌNH HUỐNG DÀI): Nếu đề có nhiều câu Đúng/Sai, hãy kết hợp cả (1) dạng tình huống sư phạm thực tế và (2) dạng nhận định lý thuyết cốt lõi (câu dẫn ngắn gọn như "Sự phát triển tâm lí của cá nhân là:" kèm các mệnh đề bẫy tinh tế ở cặp từ khóa bản chất như lượng–chất, bẩm sinh–xã hội, chủ thể–khách thể, bên ngoài–bên trong).',
    `- Trường "options" chứa ${countInstruction} (TUYỆT ĐỐI KHÔNG viết tiền tố "a) ", "b) ", ..., "j) " hay "A. " ở đầu chuỗi trong "options").`,
    tfDiversityRule,
    '- Các ý đi từ Nhận biết -> Thông hiểu -> Vận dụng -> Xử lí tình huống/phân tích bản chất; mỗi ý đơn trị (hoàn toàn Đúng hoặc hoàn toàn Sai), độc lập logic, KHÔNG phủ định chéo làm lộ đáp án (hệ thống chấm điểm tuyến tính đều theo số ý đúng).',
    tfAnswersRule,
    tfExplanationRule,
  ].filter(Boolean);
}

function getShortAnswerGdptRules(isMatrixCourse: boolean): string[] {
  return [
    'QUY TẮC RA CÂU HỎI TRẮC NGHIỆM TRẢ LỜI NGẮN ("question_type": "short_answer" — CHUẨN GDPT 2025–2026, BẮT BUỘC):',
    '- Gán "question_type": "short_answer", "options": [], "correct_index": 0.',
    '- Trường "short_answers" là mảng chứa đáp số chuẩn duy nhất ở phần tử đầu tiên (VD: ["0,5"], ["-1,25"], ["2025"]).',
    '- Đáp số trong "short_answers" BẮT BUỘC phải là SỐ NGUYÊN hoặc SỐ THẬP PHÂN HỮU HẠN (chỉ dùng chữ số 0–9, dấu trừ "-", dấu phẩy ","; viết kiểu Việt Nam dùng dấu "," ở phần tử đầu tiên).',
    '- TUYỆT ĐỐI KHÔNG để đáp án ở dạng phân số (a/b), ký hiệu căn thức (√, \\sqrt), hằng số (π, e), chữ cái hay ký hiệu đơn vị (kg, cm, %, m/s, đồng...) trong "short_answers".',
    '- Nếu kết quả lí thuyết ra phân số vô hạn tuần hoàn, căn thức hoặc số vô tỉ (VD: 1/3, √2, π), đề bài ("content") BẮT BUỘC phải yêu cầu quy đổi sang số thập phân và nêu rõ quy cách làm tròn (VD: "làm tròn kết quả đến hàng phần mười" hoặc "hàng phần trăm") sao cho đáp số cuối gọn tối đa 4 ký tự (VD: "0,33", "1,41", "3,14").',
    '- Ghi rõ ĐƠN VỊ tính yêu cầu ngay trong câu hỏi "content" (VD: "... theo đơn vị cm", "... tính theo %"), nhưng TUYỆT ĐỐI KHÔNG ghi đơn vị vào "short_answers".',
    '- Ưu tiên thiết kế số liệu sao cho đáp số cuối gọn TỐI ĐA 4 KÝ TỰ (tính cả dấu "-" và dấu ",", VD: "-2,5", "0,75", "12,4", "105") để đúng chuẩn đề THPT & sẵn sàng tương thích Phiếu tô OMR.',
    '- Trong "explanation", trình bày rõ từng bước giải và lưu ý chỉ thực hiện làm tròn ở bước cuối cùng.',
    ...(isMatrixCourse
      ? [
          '- ĐẶC BIỆT (MÔN MA TRẬN KHÔNG MÁY TÍNH): mọi phép tính trong câu trả lời ngắn BẮT BUỘC tính được bằng tay gọn nhẹ ra số nguyên hoặc số thập phân đơn giản (như -1,5; 0,5; 2,5; 12).',
        ]
      : []),
  ];
}

export function buildQuizSystemInstruction(params: GenerateQuizParams): string {
  const hasSourceMaterial =
    Boolean(params.textContent?.trim()) ||
    Boolean(params.files?.length) ||
    Boolean(params.attachedFileNames?.length) ||
    Boolean(params.fileBase64);

  const courseLabel = params.courseName?.trim() || 'Học phần đại học';
  const profile = detectPromptProfile(courseLabel, params.topic, params);
  const isMatrixCourse = isMatrixCourseContext({
    courseName: params.courseName,
    courseCode: params.courseCode,
    topic: params.topic,
  });
  const isEducationPsych = isEducationPsychCourseContext({
    courseName: params.courseName,
    courseCode: params.courseCode,
    topic: params.topic,
  });
  const tfSubSpec = resolveTrueFalseSubSpec(isEducationPsych, params.tfSubItemCount);
  const sanitizedParts = sanitizeEnglishParts(params.englishParts);
  const partsTotal = getEnglishPartsTotal(sanitizedParts);
  const resolvedFormat = resolveQuizFormatCounts({
    quizFormat: params.quizFormat,
    questionCount: params.questionCount,
    mcqCount: params.mcqCount,
    trueFalseCount: params.trueFalseCount,
    shortAnswerCount: params.shortAnswerCount,
    isEnglish: profile === 'english',
  });
  const effectiveCount =
    profile === 'english' && partsTotal > 0 ? partsTotal : resolvedFormat.totalCount;
  const englishBreakdown =
    profile === 'english' && partsTotal > 0 ? buildEnglishPartsSummary(sanitizedParts) : '';

  const educationPsychMcqDistributionRule =
    isEducationPsych && resolvedFormat.mcqCount > 0
      ? [
          '- ĐA DẠNG DẠNG CÂU PHẦN I TLGD HNUE (BẮT BUỘC):',
          '  * Bổ sung dạng CÂU TRÍCH DẪN PHÁT BIỂU / QUAN ĐIỂM KINH ĐIỂN (VD: câu nói nổi tiếng của J. Watson, J. Piaget, L.X. Vưgotxki, "Trẻ em không phải người lớn thu nhỏ lại"...) yêu cầu xác định trường phái/học thuyết tâm lí hoặc chỉ ra hạt nhân hợp lí / sai lầm trong quan điểm đó.',
          '  * Kết hợp hài hòa CÂU HỎI NGẮN GỌN TRỰC DIỆN ("Đặc điểm nào không...", "Vì sao...", "Phản ánh đầy đủ nhất...", "Quy luật nào...") với CÂU HỎI TÌNH HUỐNG SƯ PHẠM thực tế; giữ văn phong súc tích, đúng thuật ngữ giáo trình HNUE.',
          ...(resolvedFormat.mcqCount >= 60
            ? (() => {
                const theoryCount = Math.round(resolvedFormat.mcqCount * 0.625);
                const scenarioCount = resolvedFormat.mcqCount - theoryCount;
                return [
                  `- PHÂN BỔ NỘI DUNG PHẦN I TLGD (BẮT BUỘC): Trong ${resolvedFormat.mcqCount} câu 4 lựa chọn, phân bổ rõ ~60–65% câu hỏi lý thuyết (khoảng ${theoryCount} câu gồm câu trực diện và câu trích dẫn quan điểm kinh điển) và ~35–40% câu hỏi tình huống sư phạm (khoảng ${scenarioCount} câu tình huống thực tế trên lớp học, xử lí tâm lí học sinh & giao tiếp sư phạm).`,
                ];
              })()
            : []),
        ]
      : [];

  const educationPsychSixtyEightTfNote =
    isEducationPsych &&
    resolvedFormat.format === 'mixed_gdpt_2025' &&
    resolvedFormat.mcqCount >= 60 &&
    tfSubSpec.fixedCount === 4
      ? [
          `- GHI CHÚ THANG ĐIỂM TLGD: Phần II gồm ${resolvedFormat.trueFalseCount} câu Đúng/Sai chuẩn 4 ý (a, b, c, d), mỗi ý chấm tuyến tính đều nhau (với cấu trúc 64 câu ABCD + 4 câu Đ/S 4 ý thì mỗi ý Đúng/Sai và mỗi câu MCQ đều tương đương 0,125 điểm).`,
        ]
      : [];

  const mcqRules =
    profile === 'english'
      ? [
          'QUY TẮC CỐT LÕI CHỐNG ĐOÁN MÒ & CHUẨN ĐỀ TIẾNG ANH (BẮT BUỘC):',
          '- Cả 4 options phải có độ dài, từ loại và cấu trúc ngữ pháp tương đương nhau (chênh lệch ≤ 20–30%).',
          '- CẤM TUYỆT ĐỐI chêm chú thích, định nghĩa, dịch nghĩa hay giải thích trong ngoặc đơn (...) hoặc vế phụ vào riêng đáp án đúng; toàn bộ phần giải thích/dẫn chứng phải đẩy 100% xuống trường "explanation".',
          '- CẤM TUYỆT ĐỐI phương án gộp/phụ thuộc thứ tự ("All of the above", "None of the above", "Both A and B"); không lạm dụng từ tuyệt đối ("always", "never", "all", "only") làm dấu hiệu nhận biết phương án nhiễu.',
          '- KHÔNG copy nguyên văn cụm từ khóa trong câu dẫn/đoạn văn vào riêng đáp án đúng; hãy diễn đạt lại (paraphrase) đúng nghĩa tương đương ở trình độ B1.',
          '- Phân bố ngẫu nhiên "correct_index" đều giữa 0, 1, 2, 3; KHÔNG ghi tiền tố "A. ", "B. ", "C. ", "D. " trong "options"; giải thích ngắn gọn bằng tiếng Việt trong "explanation".',
          '- TRÌNH BÀY CÂU HỎI NHIỀU Ý (BẮT BUỘC): Nếu câu hỏi có nhiều ý/phát biểu (1)–(4), a)–d) hoặc nhiều dữ kiện/công thức, dùng \\n\\n tách riêng câu dẫn, đặt MỖI ý hoặc công thức trên một dòng riêng (dùng \\n), và tách câu hỏi chốt xuống dòng cuối.',
          '- KHÔNG chèn thẻ trích dẫn nguồn dạng [cite...], [cite_start], [cite_end] và CẤM dùng cụm tự quy chiếu tài liệu ("according to the uploaded material", "in the textbook survey...") vào câu hỏi.',
        ]
      : [
          ...(resolvedFormat.mcqCount > 0
            ? [
                'QUY TẮC CỐT LÕI CHO CÂU 4 LỰA CHỌN ("question_type": "mcq"):',
                '- Cả 4 phương án A, B, C, D phải có độ dài, văn phong và mức độ trừu tượng/cụ thể tương đương nhau (chênh lệch ≤ 20–30%).',
                '- CẤM TUYỆT ĐỐI BỆNH "THÈM GIẢI THÍCH" TRONG ĐÁP ÁN ĐÚNG: TUYỆT ĐỐI KHÔNG chêm cụm từ giải thích, định nghĩa, diễn giải, ví dụ minh họa hay gợi ý trong ngoặc đơn (...) hoặc vế phụ nối thêm vào riêng đáp án đúng (VD SAI: "Tính lịch sử (quan điểm phát triển)", "Kĩ năng đối đầu (đưa phản hồi và đối đầu trực tiếp)"). Các phương án trả lời chỉ nêu ngắn gọn tên khái niệm, quy luật, đặc điểm, nguyên tắc hoặc kĩ năng ngang tầm trừu tượng với 3 phương án nhiễu; 100% phần diễn giải/liên hệ với tình huống PHẢI đẩy xuống trường "explanation".',
                '- CẤM TUYỆT ĐỐI phương án gộp/phụ thuộc thứ tự ("Tất cả đều đúng", "Tất cả đều sai", "Cả A và B đều đúng"); không lạm dụng từ tuyệt đối ("luôn luôn", "tất cả", "duy nhất", "không bao giờ"); không copy nguyên văn cụm từ khóa ở câu dẫn vào riêng đáp án đúng.',
                '- Câu hỏi có ≥ 2 vế/yếu tố ưu tiên thiết kế 4 phương án đối xứng 2x2 (VD: tăng–tăng, tăng–giảm, giảm–tăng, giảm–giảm). Câu tính toán giữ cùng định dạng/đơn vị/số chữ số thập phân ở cả 4 phương án.',
                '- TRÌNH BÀY CÂU HỎI NHIỀU Ý / NHIỀU CÔNG THỨC (BẮT BUỘC): Với câu hỏi có nhiều phát biểu (1)–(4) hoặc nhiều công thức/phương trình, dùng \\n\\n tách riêng câu dẫn, đặt MỖI ý trên một dòng riêng (dùng \\n), và tách câu hỏi chốt xuống dòng cuối.',
                '- Phân bố ngẫu nhiên "correct_index" đều giữa 0, 1, 2, 3; KHÔNG ghi tiền tố "A. ", "B. ", "C. ", "D. " trong "options"; giải thích chi tiết trong "explanation".',
                ...educationPsychMcqDistributionRule,
              ]
            : []),
          ...(resolvedFormat.trueFalseCount > 0
            ? [
                ...getTrueFalseGdptRules({
                  isEducationPsych,
                  tfSubItemCount: params.tfSubItemCount,
                }),
                ...educationPsychSixtyEightTfNote,
              ]
            : []),
          ...(resolvedFormat.shortAnswerCount > 0
            ? getShortAnswerGdptRules(isMatrixCourse)
            : []),
          '- CẤM dùng cụm tự quy chiếu tài liệu ("được trình bày trong tài liệu", "theo bảng/mục trong tài liệu", "theo khảo sát nêu trong sách"...) và KHÔNG chèn thẻ trích dẫn nguồn dạng [cite...], [cite_start], [cite_end]; mọi câu hỏi phải đứng độc lập, tự nhiên như đề thi thật.',
        ];

  const mixedPartDescriptions: string[] = [];
  if (resolvedFormat.mcqCount > 0) {
    mixedPartDescriptions.push(
      `Phần I gồm ${resolvedFormat.mcqCount} câu 4 lựa chọn A, B, C, D ("question_type": "mcq")`,
    );
  }
  if (resolvedFormat.trueFalseCount > 0) {
    mixedPartDescriptions.push(
      `Phần II gồm ${resolvedFormat.trueFalseCount} câu Đúng/Sai ${tfSubSpec.rangeText} ("question_type": "true_false")`,
    );
  }
  if (resolvedFormat.shortAnswerCount > 0) {
    mixedPartDescriptions.push(
      `Phần III gồm ${resolvedFormat.shortAnswerCount} câu Trả lời ngắn chuẩn số nguyên/thập phân THPT ("question_type": "short_answer")`,
    );
  }

  const leadPromptLine =
    profile === 'english'
      ? englishBreakdown
        ? `Hãy biên soạn đúng ${effectiveCount} câu hỏi trắc nghiệm khách quan (4 lựa chọn A, B, C, D, chỉ 1 đáp án đúng theo form Cambridge B1 Preliminary PET) gồm: ${englishBreakdown}.`
        : `Hãy biên soạn đúng ${effectiveCount} câu hỏi trắc nghiệm khách quan (4 lựa chọn A, B, C, D, chỉ 1 đáp án đúng) theo form Cambridge B1 Preliminary (PET).`
      : resolvedFormat.format === 'true_false_only'
        ? `Hãy biên soạn đúng ${resolvedFormat.trueFalseCount} câu hỏi TRẮC NGHIỆM ĐÚNG / SAI (${
            isEducationPsych
              ? `chuẩn TLGD HNUE, mỗi câu gồm 1 tình huống/ngữ cảnh và ${tfSubSpec.rangeText}`
              : 'chuẩn GDPT 2025, mỗi câu gồm 1 câu dẫn ngữ cảnh và 4 ý độc lập a, b, c, d'
          }) bằng tiếng Việt học thuật chuẩn xác.`
        : resolvedFormat.format === 'short_answer_only'
          ? `Hãy biên soạn đúng ${resolvedFormat.shortAnswerCount} câu hỏi TRẮC NGHIỆM TRẢ LỜI NGẮN ("question_type": "short_answer" — chuẩn GDPT 2025–2026, đáp số là số nguyên hoặc số thập phân tối đa 4 ký tự, không phân số hay đơn vị) bằng tiếng Việt học thuật chuẩn xác.`
          : resolvedFormat.format === 'mixed_gdpt_2025'
            ? `Hãy biên soạn đề thi kết hợp gồm ĐÚNG ${effectiveCount} CÂU theo đúng thứ tự bắt buộc: ${mixedPartDescriptions.join(', ')}.`
            : `Hãy biên soạn đúng ${effectiveCount} câu hỏi trắc nghiệm khách quan (4 lựa chọn A, B, C, D, chỉ 1 đáp án đúng, "question_type": "mcq") bằng tiếng Việt học thuật chuẩn xác.`;

  const lines = [
    `Bạn là giảng viên đại học giàu kinh nghiệm, chuyên sâu về học phần: ${courseLabel}.`,
    leadPromptLine,
    params.topic ? `Chủ đề trọng tâm: ${params.topic}.` : '',
    buildDifficultyPromptLine(params.difficulty, effectiveCount),
    hasSourceMaterial
      ? 'BÁM SÁT TÀI LIỆU (BẮT BUỘC): Bám sát nội dung trong tệp đính kèm/văn bản được cung cấp; chỉ khai thác kiến thức cốt lõi, khái niệm, quy luật, nguyên tắc, định lý, phương pháp, kĩ năng và vận dụng tình huống (không bịa kiến thức ngoài luồng). CẤM TUYỆT ĐỐI hỏi các chi tiết thống kê/khảo sát thực nghiệm minh họa vụn vặt trong giáo trình (như cỡ mẫu khảo sát "615 học sinh tại Hà Nội, Nam Định...", địa bàn khảo sát hay tỷ lệ % điều tra cục bộ — trừ khi là bài toán/bảng số liệu tính toán thực thụ). CẤM dùng cụm tự quy chiếu tài liệu trong câu hỏi như "được trình bày trong tài liệu", "theo bảng/mục trong tài liệu", "theo khảo sát nêu trong sách"; mọi câu hỏi phải đứng độc lập, tự nhiên như đề thi thật.'
      : '',
    ...getProfilePromptSection(
      profile,
      courseLabel,
      params.englishFocus,
      sanitizedParts,
      isMatrixCourse,
    ),
    ...mcqRules,
    'Trả về JSON hợp lệ theo schema được yêu cầu.',
  ];

  return lines.filter(Boolean).join('\n');
}

export function buildCopyPastePrompt(params: GenerateQuizParams): string {
  const fileNames = params.attachedFileNames?.filter(Boolean) || [];
  const profile = detectPromptProfile(params.courseName, params.topic, params);
  const fileSection =
    fileNames.length > 0
      ? `\nTỆP ĐÍNH KÈM KÈM THEO (Người dùng sẽ tải các tệp này cùng prompt):\n${fileNames
          .map((n, i) => `${i + 1}. ${n}`)
          .join('\n')}\n`
      : '';

  const latexRule =
    profile === 'chemistry'
      ? '- Trong mọi chuỗi JSON, BẮT BUỘC dùng dấu gạch chéo kép \\\\ cho toàn bộ lệnh LaTeX và Hóa học (VD: "$\\\\ce{H2SO4}$", "$$\\\\Delta G^\\\\circ = \\\\Delta H^\\\\circ - T\\\\Delta S^\\\\circ$$", "\\\\frac{a}{b}") để JSON hợp lệ 100%.'
      : profile === 'math_it'
        ? '- Trong mọi chuỗi JSON, BẮT BUỘC dùng dấu gạch chéo kép \\\\ cho toàn bộ lệnh LaTeX (VD: "\\\\frac{a}{b}", "\\\\int_a^b f(x)\\\\,dx", "\\\\sigma^2") để JSON hợp lệ 100%.'
        : profile === 'english'
          ? ''
          : '- Nếu có công thức dùng LaTeX, BẮT BUỘC dùng dấu gạch chéo kép \\\\ trong chuỗi JSON (VD: "\\\\frac{a}{b}", "\\\\sigma^2") để tránh lỗi escape.';

  const contentSample =
    profile === 'chemistry'
      ? 'Nội dung câu hỏi (dùng $\\\\ce{...}$ và LaTeX $...$ với dấu gạch chéo kép)'
      : profile === 'math_it'
        ? 'Nội dung câu hỏi Toán/Tin (LaTeX dùng dấu gạch chéo kép \\\\)'
        : profile === 'english'
          ? 'What does the writer say about...? (or Question (1): Choose the word that best fits blank (1).)'
          : 'Nội dung câu hỏi chuẩn học phần';

  const optionsSample =
    profile === 'english'
      ? '["Option A", "Option B", "Option C", "Option D"]'
      : '["Phương án A", "Phương án B", "Phương án C", "Phương án D"]';

  const explanationSample =
    profile === 'english'
      ? 'Giải thích ngắn gọn bằng tiếng Việt (cấu trúc ngữ pháp, collocation hoặc dẫn chứng trong đoạn văn)'
      : 'Giải thích chi tiết đáp án đúng bằng tiếng Việt';

  const isEducationPsych = isEducationPsychCourseContext({
    courseName: params.courseName,
    courseCode: params.courseCode,
    topic: params.topic,
  });
  const tfSpec = resolveTrueFalseSubSpec(isEducationPsych, params.tfSubItemCount);
  const resolvedFormat = resolveQuizFormatCounts({
    quizFormat: params.quizFormat,
    questionCount: params.questionCount,
    mcqCount: params.mcqCount,
    trueFalseCount: params.trueFalseCount,
    shortAnswerCount: params.shortAnswerCount,
    isEnglish: profile === 'english',
  });

  const tfJsonConstraint =
    isEducationPsych && resolvedFormat.trueFalseCount > 0
      ? tfSpec.fixedCount
        ? `- Với mỗi câu "true_false": mảng "options" và mảng "tf_answers" đều có ĐÚNG K = ${tfSpec.fixedCount} phần tử, khớp thứ tự 1-1; "explanation" giải thích đủ ${tfSpec.fixedCount} ý a)–${getTrueFalseSubLabel(tfSpec.fixedCount - 1)}).`
        : '- Với mỗi câu "true_false": phân bổ đa dạng số lượng ý K (4 <= K <= 10) giữa các câu (KHÔNG ra toàn bộ 4 ý giống nhau); mảng "options" và mảng "tf_answers" của mỗi câu BẮT BUỘC có độ dài ĐÚNG BẰNG K phần tử khớp thứ tự 1-1, và "explanation" giải thích rõ đủ K ý từ a) đến hết (tối đa j)).'
      : '';

  const shortJsonConstraint =
    resolvedFormat.shortAnswerCount > 0
      ? '- Với mỗi câu "short_answer": đặt "options": [], "correct_index": 0 và "short_answers": ["<số nguyên hoặc số thập phân gọn <= 4 ký tự, không đơn vị, không phân số>"].'
      : '';

  const jsonRules = [
    '- Xuất TOÀN BỘ kết quả vào DUY NHẤT 1 khối code block ```json ... ``` (KHÔNG thêm lời chào hay văn bản bên ngoài khối code block).',
    tfJsonConstraint,
    shortJsonConstraint,
    latexRule,
  ]
    .filter(Boolean)
    .join('\n');

  const mcqSampleBlock = `  {
    "question_type": "mcq",
    "passage": "",
    "content": "${contentSample}",
    "options": ${optionsSample},
    "correct_index": 0,
    "explanation": "${explanationSample}",
    "difficulty": "easy"
  }`;

  const sampleSubCount = tfSpec.fixedCount ?? 6;
  const sampleOptsJson = Array.from(
    { length: sampleSubCount },
    (_, i) => `      "Mệnh đề ${getTrueFalseSubLabel(i)}"`,
  ).join(',\n');
  const sampleTfBoolsJson = Array.from(
    { length: sampleSubCount },
    (_, i) => i % 2 === 0,
  ).join(', ');
  const sampleExpLines = Array.from(
    { length: sampleSubCount },
    (_, i) => `${getTrueFalseSubLabel(i)}) ${i % 2 === 0 ? 'Đúng' : 'Sai'} — ...`,
  ).join('\\n');

  const tfSampleBlock = `  {
    "question_type": "true_false",
    "passage": "",
    "content": "Cho bối cảnh / dữ kiện chung để xét tính Đúng hoặc Sai của từng nhận định sau:",
    "options": [
${sampleOptsJson}
    ],
    "correct_index": 0,
    "tf_answers": [${sampleTfBoolsJson}],
    "explanation": "${sampleExpLines}",
    "difficulty": "medium"
  }`;

  const shortSampleBlock = `  {
    "question_type": "short_answer",
    "passage": "",
    "content": "Tính giá trị biểu thức ... (làm tròn kết quả đến hàng phần trăm, không ghi đơn vị).",
    "options": [],
    "correct_index": 0,
    "short_answers": ["1,25"],
    "explanation": "Lời giải chi tiết từng bước và chỉ làm tròn ở bước cuối cùng -> 1,25.",
    "difficulty": "medium"
  }`;

  const sampleBlocks: string[] = [];
  if (resolvedFormat.mcqCount > 0) sampleBlocks.push(mcqSampleBlock);
  if (resolvedFormat.trueFalseCount > 0) sampleBlocks.push(tfSampleBlock);
  if (resolvedFormat.shortAnswerCount > 0) sampleBlocks.push(shortSampleBlock);
  const sampleArrayBody = sampleBlocks.length > 0 ? sampleBlocks.join(',\n') : mcqSampleBlock;

  return `${buildQuizSystemInstruction(params)}

YÊU CẦU ĐỊNH DẠNG ĐẦU RA JSON (BẮT BUỘC TUÂN THỦ):
${jsonRules}

Mẫu cấu trúc JSON:
\`\`\`json
[
${sampleArrayBody}
]
\`\`\`` +
    `${fileSection}
NỘI DUNG TÀI LIỆU THAM KHẢO:
${
  params.textContent?.trim() ||
  (fileNames.length > 0
    ? '(Hãy đọc kỹ toàn bộ nội dung trong các tệp PDF/Ảnh được tải lên kèm theo prompt này để biên soạn câu hỏi.)'
    : '(Hãy tạo câu hỏi chuẩn giáo trình đại học về chủ đề trên)')
}`;
}

function getStudyNoteProfileSection(profile: PromptProfile, courseLabel: string): string[] {
  switch (profile) {
    case 'chemistry':
      return [
        'ĐẶC THÙ TÓM TẮT MÔN HÓA HỌC / KHTN (BẮT BUỘC):',
        '- Dùng danh pháp IUPAC chuẩn quốc tế (CT GDPT 2018 & giáo trình hiện hành: ethanoic acid, propan-2-ol, propanone, potassium permanganate, iron(II) sulfate, sulfuric acid, sodium hydroxide, copper, oxygen, hydrogen, benzene...); tuyệt đối KHÔNG dùng tên phiên âm cũ.',
        '- Toàn bộ công thức hóa học, ion, phương trình phản ứng viết bằng mhchem dạng $\\ce{...}$ hoặc $$\\ce{...}$$; công thức nhiệt động/tính toán dùng LaTeX $...$ hoặc $$...$$.',
        '- Nên có bảng tổng hợp phản ứng, điều kiện, hiện tượng hoặc cơ chế để dễ so sánh và ôn thi.',
      ];
    case 'math_it':
      return [
        'ĐẶC THÙ TÓM TẮT TOÁN HỌC / THỐNG KÊ / TIN HỌC (BẮT BUỘC):',
        '- Mọi công thức, định lý, ma trận, tích phân, xác suất-thống kê viết bằng LaTeX chuẩn trong $...$ hoặc $$...$$ (VD: $\\frac{a}{b}$, $\\sigma^2$); đoạn mã/cú pháp đặt trong backticks.',
        '- Hệ thống hóa định nghĩa, điều kiện áp dụng, các bước thuật toán, độ phức tạp và bảng đối chiếu các dạng bài.',
      ];
    case 'english':
      return [
        'ĐẶC THÙ TÓM TẮT TIẾNG ANH CHUẨN CAMBRIDGE B1 (PET) & DESTINATION B1 (BẮT BUỘC):',
        '- Trình bày hệ thống Vocabulary (kèm nghĩa Tiếng Việt ngắn gọn), Collocations, Phrasal Verbs, Idioms/Prepositions và Grammar Structures trọng tâm.',
        '- Dùng bảng Markdown đối chiếu các cặp từ/cấu trúc dễ nhầm lẫn kèm ví dụ tiếng Anh tự nhiên trình độ A2–B1 và giải thích Tiếng Việt ngắn gọn.',
      ];
    case 'politics_law':
      return [
        'ĐẶC THÙ TÓM TẮT LÝ LUẬN CHÍNH TRỊ / PHÁP LUẬT / GDQP (BẮT BUỘC):',
        '- Hệ thống hóa chính xác khái niệm, phạm trù, quy luật, nguyên tắc, điều luật hoặc mốc lịch sử theo văn phong giáo trình; ưu tiên bảng so sánh và gạch đầu dòng mạch lạc, không lạm dụng LaTeX.',
      ];
    case 'pedagogy_psych':
      return [
        'ĐẶC THÙ TÓM TẮT TÂM LÍ HỌC / GIÁO DỤC HỌC / PPDH (BẮT BUỘC):',
        '- Hệ thống hóa khái niệm, quy luật tâm lí/giáo dục, quy trình tổ chức dạy học & đánh giá theo CT GDPT 2018; kèm bảng so sánh và gợi ý xử lý tình huống sư phạm điển hình.',
      ];
    case 'general':
    default:
      return [
        `ĐẶC THÙ TÓM TẮT HỌC PHẦN "${courseLabel}":`,
        '- Hệ thống hóa kiến thức chuẩn xác theo đúng chuyên ngành của học phần; tuyệt đối KHÔNG tự ý chèn ví dụ Hóa học nếu học phần không thuộc Hóa học.',
        '- Chỉ dùng LaTeX $...$ / $$...$$ khi thực sự có công thức toán/kỹ thuật.',
      ];
  }
}

export function buildStudyNoteInstruction(params: GenerateStudyNoteParams): string {
  const hasSourceMaterial =
    Boolean(params.textContent?.trim()) ||
    Boolean(params.files?.length) ||
    Boolean(params.attachedFileNames?.length);

  const courseLabel = params.courseName?.trim() || 'Học phần đại học';
  const profile = detectPromptProfile(courseLabel, params.topic, {
    courseCode: params.courseCode,
    courseCategory: params.courseCategory,
    textContent: params.textContent,
  });

  const lines = [
    `Bạn là giảng viên đại học giàu kinh nghiệm, chuyên sâu về học phần: ${courseLabel}.`,
    'Hãy biên soạn bản TÓM TẮT LÝ THUYẾT & CÔNG THỨC TRỌNG TÂM cô đọng, chuẩn sư phạm đại học, tối ưu để sinh viên ôn thi trắc nghiệm nhanh và chính xác.',
    params.topic ? `Chủ đề / Chương trọng tâm: ${params.topic}.` : '',
    hasSourceMaterial
      ? 'BÁM SÁT TÀI LIỆU (BẮT BUỘC): Tổng hợp trung thực và đầy đủ từ tệp đính kèm/nội dung được cung cấp; ưu tiên kiến thức cốt lõi, định nghĩa, định lý, công thức, phản ứng, bảng số liệu bài tập và lập luận trong tài liệu (tránh sa đà trích dẫn cỡ mẫu khảo sát minh họa vụn vặt).'
      : '',
    ...getStudyNoteProfileSection(profile, courseLabel),
    'YÊU CẦU CẤU TRÚC & ĐỊNH DẠNG (BẮT BUỘC):',
    '- "title": Tiêu đề ngắn gọn, rõ chủ đề/chương của học phần.',
    '- "summary": 1–2 câu tóm tắt phạm vi kiến thức cốt lõi (hỗ trợ $...$ nếu cần).',
    '- "content": Văn bản Markdown chuẩn gồm các tiêu đề `##` (`## 1. ...`, `## 2. ...`), gạch đầu dòng ngắn gọn, bảng Markdown so sánh khi phù hợp, công thức rõ ràng, và cuối bài BẮT BUỘC có mục `## Điểm trọng tâm dễ ra thi` liệt kê các bẫy/lưu ý dễ nhầm khi làm bài.',
    '- TUYỆT ĐỐI KHÔNG chèn thẻ trích dẫn nguồn dạng [cite...], [cite_start], [cite_end] vào tiêu đề, mô tả hay nội dung.',
  ];

  return lines.filter(Boolean).join('\n');
}

export function buildStudyNoteCopyPrompt(params: GenerateStudyNoteParams): string {
  const fileNames = params.attachedFileNames?.filter(Boolean) || [];
  const fileSection =
    fileNames.length > 0
      ? `\nTỆP ĐÍNH KÈM KÈM THEO (Người dùng sẽ tải các tệp này cùng prompt):\n${fileNames
          .map((n, i) => `${i + 1}. ${n}`)
          .join('\n')}\n`
      : '';

  return `${buildStudyNoteInstruction(params)}

YÊU CẦU ĐẦU RA MARKDOWN ĐỂ COPY-PASTE (BẮT BUỘC TUÂN THỦ):
- Xuất TOÀN BỘ bài tóm tắt dưới dạng Markdown hoàn chỉnh vào DUY NHẤT 1 khối code block \`\`\`markdown ... \`\`\` (KHÔNG thêm lời chào hay giải thích bên ngoài khối code block).
- Mở đầu bên trong code block bằng tiêu đề \`# Tên bài tóm tắt\`, tiếp theo là dòng mô tả ngắn, các mục \`## ...\`, bảng biểu/công thức, và kết thúc bằng \`## Điểm trọng tâm dễ ra thi\`.
${fileSection}
NỘI DUNG TÀI LIỆU THAM KHẢO:
${
  params.textContent?.trim() ||
  (fileNames.length > 0
    ? '(Hãy đọc kỹ toàn bộ nội dung trong các tệp PDF/Ảnh được tải lên kèm theo prompt này để hệ thống hóa thành bản tóm tắt chuẩn.)'
    : '(Hãy hệ thống hóa kiến thức chuẩn giáo trình đại học về chủ đề trên)')
}`;
}

const LATEX_N_COMMANDS =
  /^(?:nu|neq|ne|nabla|newline|neg|notin|nless|ngtr|nleq|ngeq|nleftrightarrow|nRightarrow|nolimits|normalsize|natural|nsim|nmid|nparallel|nsubseteq)(?![a-zA-Z])/;

/**
 * Repairs unescaped LaTeX/chemistry backslashes (e.g. \ce, \Delta, \frac, \text, \rightarrow)
 * and raw line breaks / trailing commas inside malformed JSON strings.
 */
export function repairMalformedJson(raw: string): string {
  let out = '';
  let inString = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];

    if (!inString) {
      if (ch === '"') {
        inString = true;
      }
      out += ch;
      continue;
    }

    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }

    if (ch === '\r') {
      if (raw[i + 1] === '\n') {
        out += '\\n';
        i++;
      } else {
        out += '\\r';
      }
      continue;
    }

    if (ch === '\n') {
      out += '\\n';
      continue;
    }

    if (ch === '\t') {
      out += '\\t';
      continue;
    }

    if (ch === '\\') {
      const next = raw[i + 1];
      if (next === undefined) {
        out += '\\\\';
        continue;
      }

      if (next === '"' || next === '\\' || next === '/') {
        out += '\\' + next;
        i++;
        continue;
      }

      if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(raw.slice(i + 2, i + 6))) {
        out += raw.slice(i, i + 6);
        i += 5;
        continue;
      }

      if (next === 't' || next === 'f' || next === 'b') {
        const afterNext = raw[i + 2];
        // LaTeX commands like \text, \times, \to, \frac, \beta start with \t, \f, \b followed by a letter
        if (afterNext && /[a-zA-Z]/.test(afterNext)) {
          out += '\\\\' + next;
        } else {
          out += '\\' + next;
        }
        i++;
        continue;
      }

      if (next === 'r') {
        const afterNext = raw[i + 2];
        // LaTeX commands like \rightarrow, \right, \rho
        if (afterNext && /[a-zA-Z]/.test(afterNext)) {
          out += '\\\\r';
        } else {
          out += '\\r';
        }
        i++;
        continue;
      }

      if (next === 'n') {
        if (LATEX_N_COMMANDS.test(raw.slice(i + 1))) {
          out += '\\\\n';
        } else {
          out += '\\n';
        }
        i++;
        continue;
      }

      // Any other backslash escape (\c, \D, \a, \s, \{, \}, etc.) -> escape the backslash
      out += '\\\\' + next;
      i++;
      continue;
    }

    out += ch;
  }

  // Remove trailing commas outside strings: ,] or ,}
  return stripTrailingCommas(out);
}

function stripTrailingCommas(text: string): string {
  let result = '';
  let inString = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' && (i === 0 || text[i - 1] !== '\\')) {
      inString = !inString;
      result += ch;
      continue;
    }
    if (!inString && ch === ',') {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] === ']' || text[j] === '}') {
        continue;
      }
    }
    result += ch;
  }

  return result;
}

function extractCompleteQuestionObjects(text: string): unknown[] {
  const objects: unknown[] = [];
  let inString = false;
  let depth = 0;
  let start = -1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') {
        i++;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}') {
      if (depth > 0) depth--;
      if (depth === 0 && start !== -1) {
        const snippet = text.slice(start, i + 1);
        start = -1;
        // Skip outer wrapper object if it contains a nested questions array
        if (snippet.includes('"questions"') && snippet.indexOf('{', 1) !== -1) {
          const inner = extractCompleteQuestionObjects(snippet.slice(1, -1));
          if (inner.length > 0) {
            objects.push(...inner);
            continue;
          }
        }
        try {
          const parsed = JSON.parse(snippet) as Record<string, unknown>;
          if (
            parsed &&
            (parsed.content || parsed.question) &&
            (Array.isArray(parsed.options) || Array.isArray(parsed.short_answers))
          ) {
            objects.push(parsed);
          }
        } catch {
          try {
            const repaired = JSON.parse(repairMalformedJson(snippet)) as Record<string, unknown>;
            if (
              repaired &&
              (repaired.content || repaired.question) &&
              (Array.isArray(repaired.options) || Array.isArray(repaired.short_answers))
            ) {
              objects.push(repaired);
            }
          } catch {
            // ignore broken snippet
          }
        }
      }
    }
  }

  return objects;
}

function extractJsonCandidate(raw: string): string {
  let cleaned = raw.trim();

  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  }

  const firstBracket = cleaned.indexOf('[');
  const firstBrace = cleaned.indexOf('{');
  if (firstBracket !== -1 && (firstBrace === -1 || firstBracket < firstBrace)) {
    const lastBracket = cleaned.lastIndexOf(']');
    if (lastBracket > firstBracket) {
      cleaned = cleaned.slice(firstBracket, lastBracket + 1);
    }
  } else if (firstBrace !== -1) {
    const lastBrace = cleaned.lastIndexOf('}');
    if (lastBrace > firstBrace) {
      cleaned = cleaned.slice(firstBrace, lastBrace + 1);
    }
  }

  return cleaned;
}

export function parseQuestionsFromRawJson(raw: string): DraftQuestion[] {
  const cleaned = extractJsonCandidate(raw);

  let parsed: unknown;
  let lastParseErr: unknown = null;

  try {
    parsed = JSON.parse(cleaned);
  } catch (err1) {
    lastParseErr = err1;
    try {
      parsed = JSON.parse(repairMalformedJson(cleaned));
    } catch (err2) {
      lastParseErr = err2;
      const recovered = extractCompleteQuestionObjects(cleaned);
      if (recovered.length > 0) {
        parsed = recovered;
      } else {
        const errMsg = lastParseErr instanceof Error ? lastParseErr.message : 'JSON không hợp lệ';
        throw new Error(
          `Không thể đọc dữ liệu JSON (${errMsg}). Hãy kiểm tra dấu ngoặc hoặc chọn "Sửa JSON tự động" nếu có API key.`,
        );
      }
    }
  }

  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { questions?: unknown[] }).questions)
      ? (parsed as { questions: unknown[] }).questions
      : [];

  if (!list.length) {
    throw new Error('Không tìm thấy danh sách câu hỏi hợp lệ trong dữ liệu JSON.');
  }

  return list.map((item, idx) => {
    const obj = item as Record<string, unknown>;
    const content = stripCitationTags(String(obj.content ?? obj.question ?? '')).trim();
    const rawOptions = Array.isArray(obj.options)
      ? obj.options.map((o) => stripCitationTags(String(o)).trim())
      : [];

    const rawTf = Array.isArray(obj.tf_answers)
      ? obj.tf_answers
      : Array.isArray(obj.tfAnswers)
        ? obj.tfAnswers
        : null;
    const rawShortRaw = Array.isArray(obj.short_answers)
      ? obj.short_answers
      : Array.isArray(obj.shortAnswers)
        ? obj.shortAnswers
        : typeof obj.short_answer === 'string' || typeof obj.short_answer === 'number'
          ? [String(obj.short_answer)]
          : typeof obj.correct_answer === 'string' || typeof obj.correct_answer === 'number'
            ? [String(obj.correct_answer)]
            : null;
    const rawType = String(obj.question_type ?? obj.questionType ?? '').toLowerCase();
    const questionType: QuestionType =
      rawType === 'short_answer' ||
      rawType === 'short' ||
      rawType === 'sa' ||
      (rawShortRaw !== null && rawTf === null)
        ? 'short_answer'
        : rawType === 'true_false' || rawType === 'tf' || rawTf !== null
          ? 'true_false'
          : 'mcq';

    let options: string[];
    let tfAnswers: TrueFalseBooleanTuple | undefined;
    let shortAnswers: string[] | undefined;
    if (questionType === 'short_answer') {
      options = [];
      const cleanedShort = (rawShortRaw ?? [])
        .map((s) => stripCitationTags(String(s)).normalize('NFC').trim())
        .filter(Boolean);
      shortAnswers = cleanedShort.length > 0 ? cleanedShort : [rawOptions[0] || '0'];
    } else if (questionType === 'true_false') {
      const cleanedSubs = rawOptions.slice(0, TRUE_FALSE_MAX_SUB_ITEMS).map(stripOptionPrefix);
      const minCount = cleanedSubs.length === 0 ? 4 : TRUE_FALSE_MIN_SUB_ITEMS;
      while (cleanedSubs.length < minCount) {
        cleanedSubs.push(`Nhận định ${getTrueFalseSubLabel(cleanedSubs.length)})`);
      }
      options = cleanedSubs;
      tfAnswers = options.map((_, i) => {
        const val = rawTf?.[i];
        if (typeof val === 'boolean') return val;
        if (typeof val === 'number') return val !== 0;
        if (typeof val === 'string') {
          const s = val.trim().toLowerCase();
          return s === 'true' || s === 'đ' || s === 'đúng' || s === 't' || s === '1';
        }
        return i % 2 === 0;
      });
    } else {
      const paddedMcq = [...rawOptions];
      while (paddedMcq.length < 4) paddedMcq.push(`Phương án ${paddedMcq.length + 1}`);
      options = [
        stripOptionPrefix(paddedMcq[0]),
        stripOptionPrefix(paddedMcq[1]),
        stripOptionPrefix(paddedMcq[2]),
        stripOptionPrefix(paddedMcq[3]),
      ];
    }

    let correctIdx = Number(obj.correct_index ?? obj.correctIndex ?? 0);
    if (
      questionType !== 'mcq' ||
      !Number.isInteger(correctIdx) ||
      correctIdx < 0 ||
      correctIdx > 3
    ) {
      correctIdx = 0;
    }

    const diffRaw = String(obj.difficulty ?? 'medium').toLowerCase();
    const difficulty: Difficulty =
      diffRaw === 'easy' || diffRaw === 'hard' || diffRaw === 'medium' ? diffRaw : 'medium';

    return {
      tempId: `q-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      question_type: questionType,
      passage: typeof obj.passage === 'string' ? stripCitationTags(obj.passage).trim() : '',
      content: content || `Câu hỏi ${idx + 1}`,
      options,
      correct_index: correctIdx,
      ...(tfAnswers ? { tf_answers: tfAnswers } : {}),
      ...(shortAnswers ? { short_answers: shortAnswers } : {}),
      explanation: stripCitationTags(String(obj.explanation ?? '')).trim(),
      difficulty,
    };
  });
}

function stripOptionPrefix(text: string): string {
  return text.replace(/^[A-Ja-j][.)]\s+/, '').trim();
}

const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          question_type: { type: 'STRING', enum: ['mcq', 'true_false', 'short_answer'] },
          passage: { type: 'STRING' },
          content: { type: 'STRING' },
          options: {
            type: 'ARRAY',
            items: { type: 'STRING' },
          },
          correct_index: { type: 'INTEGER' },
          tf_answers: {
            type: 'ARRAY',
            items: { type: 'BOOLEAN' },
          },
          short_answers: {
            type: 'ARRAY',
            items: { type: 'STRING' },
          },
          explanation: { type: 'STRING' },
          difficulty: { type: 'STRING', enum: ['easy', 'medium', 'hard'] },
        },
        required: ['question_type', 'content', 'explanation', 'difficulty'],
      },
    },
  },
  required: ['questions'],
};

const STUDY_NOTE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    summary: { type: 'STRING' },
    content: { type: 'STRING' },
  },
  required: ['title', 'summary', 'content'],
};

export function parseStudyNoteFromRawJson(raw: string): GeneratedStudyNote {
  const cleaned = extractJsonCandidate(raw);

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    try {
      parsed = JSON.parse(repairMalformedJson(cleaned));
    } catch (err2) {
      const msg = err2 instanceof Error ? err2.message : 'JSON không hợp lệ';
      throw new Error(`Không thể đọc kết quả tóm tắt từ AI (${msg}).`);
    }
  }

  const obj = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
  const title = stripCitationTags(String(obj.title ?? '')).trim();
  const summary = stripCitationTags(String(obj.summary ?? '')).trim();
  const content = stripCitationTags(String(obj.content ?? '')).trim();

  if (!content) {
    throw new Error('AI không trả về nội dung tóm tắt hợp lệ.');
  }

  return { title, summary, content };
}

function isInvalidApiKeyError(status: number, bodyText: string): boolean {
  return (
    status === 401 ||
    bodyText.includes('API_KEY_INVALID') ||
    bodyText.includes('API key not valid') ||
    bodyText.includes('API_KEY_HTTP_REFERRER_BLOCKED')
  );
}

/**
 * Uses Gemini (if personal API key is configured) to salvage badly broken or truncated JSON.
 */
export async function repairJsonWithAI(rawJson: string): Promise<DraftQuestion[]> {
  const apiKey = sanitizeApiKey(getPersonalGeminiKey());
  if (!apiKey || !apiKey.startsWith('AIza')) {
    throw new Error('Cần nhập Gemini API Key cá nhân trong Cài đặt để dùng tính năng nhờ AI sửa JSON.');
  }

  for (const model of GEMINI_MODELS) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        apiKey,
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Hãy sửa đoạn JSON câu hỏi trắc nghiệm bị lỗi cú pháp/escape dưới đây thành JSON chuẩn theo schema (giữ nguyên toàn bộ công thức \\ce{...} và LaTeX $...$ nếu có):\n\n${rawJson.slice(
                    0,
                    30000,
                  )}`,
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0,
            responseMimeType: 'application/json',
            responseSchema: GEMINI_RESPONSE_SCHEMA,
          },
        }),
      },
    );

    if (!res.ok) continue;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (text) {
      return parseQuestionsFromRawJson(text);
    }
  }

  throw new Error('Không thể tự động sửa đoạn JSON này bằng AI.');
}

async function runPersonalGeminiJsonRequest(opts: {
  rawApiKey: string;
  instruction: string;
  textContent?: string;
  files?: AttachedBinaryFile[];
  legacyBase64?: string;
  legacyMimeType?: string;
  responseSchema: Record<string, unknown>;
  emptyResultError: string;
  maxOutputTokens?: number;
}): Promise<{ text: string; model: string }> {
  const apiKey = sanitizeApiKey(opts.rawApiKey);
  if (!apiKey.startsWith('AIza')) {
    throw new Error(
      'Gemini API Key cá nhân không đúng định dạng (key chuẩn của Google AI Studio luôn bắt đầu bằng "AIza..."). Hãy mở Cài đặt để kiểm tra lại hoặc xóa trống để dùng AI chung.',
    );
  }

  const binaryFiles: AttachedBinaryFile[] = [];
  if (opts.files?.length) {
    binaryFiles.push(...opts.files);
  } else if (opts.legacyBase64 && opts.legacyMimeType) {
    binaryFiles.push({ mimeType: opts.legacyMimeType, base64: opts.legacyBase64 });
  }

  const fileListNote =
    binaryFiles.length > 0
      ? `\nCác tệp đính kèm (${binaryFiles.length} tệp): ${binaryFiles
          .map((f, i) => f.name || `Tệp ${i + 1}`)
          .join(', ')}`
      : '';

  const parts: Array<Record<string, unknown>> = [
    {
      text: `${opts.instruction}${fileListNote}\n\nTài liệu / Nội dung:\n${
        opts.textContent?.trim() || 'Hãy bám sát toàn bộ nội dung trong các tệp đính kèm.'
      }`,
    },
  ];

  for (const file of binaryFiles) {
    parts.push({
      inline_data: {
        mime_type: file.mimeType,
        data: file.base64,
      },
    });
  }

  let lastError = 'Không thể kết nối tới Gemini API.';

  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
          apiKey,
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: 0.35,
              maxOutputTokens: opts.maxOutputTokens ?? 16384,
              responseMimeType: 'application/json',
              responseSchema: opts.responseSchema,
            },
          }),
        },
      );

      if (!res.ok) {
        const errBody = await res.text();
        if (isInvalidApiKeyError(res.status, errBody)) {
          throw new Error(
            'Gemini API Key cá nhân trong Cài đặt không hợp lệ (hãy kiểm tra lại key "AIza..." hoặc xóa trống ô key để dùng AI chung của lớp).',
          );
        }
        lastError = `Model ${model} lỗi (${res.status}): ${errBody.slice(0, 200)}`;
        continue;
      }

      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        lastError = opts.emptyResultError.replace('{model}', model);
        continue;
      }

      return { text, model };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('API Key cá nhân')) throw err;
      lastError = msg;
    }
  }

  throw new Error(`Đã thử lần lượt các model Gemini nhưng đều thất bại. Chi tiết: ${lastError}`);
}

function formatFriendlyTimeoutIf546(status: number | undefined, rawText: string): string | null {
  if (
    status === 546 ||
    /WallClockTime|WORKER_RESOURCE_LIMIT|546/i.test(rawText)
  ) {
    return 'Edge Function của Supabase đã chạm giới hạn thời gian 150s (546 WORKER_RESOURCE_LIMIT) do tài liệu lớn hoặc AI phản hồi chậm. Hãy giảm số câu mỗi lần tạo (10–15 câu), tách nhỏ tệp PDF, hoặc nhập Gemini API Key cá nhân trong Cài đặt để chạy trực tiếp không qua Edge Function.';
  }
  return null;
}

export async function extractInvokeErrorMessage(error: unknown): Promise<string> {
  const errObj = error as { message?: string; context?: unknown } | null;
  const ctx = errObj?.context;
  let httpStatus: number | undefined;

  if (ctx && typeof (ctx as Response).clone === 'function') {
    const resp = ctx as Response;
    httpStatus = resp.status;
    try {
      const cloned = resp.clone();
      const json = (await cloned.json().catch(() => null)) as {
        error?: unknown;
        msg?: unknown;
        message?: unknown;
      } | null;

      const jsonText = json?.error ?? json?.msg ?? json?.message;
      if (jsonText) {
        const s = String(jsonText);
        return formatFriendlyTimeoutIf546(httpStatus, s) || s;
      }

      const text = await resp.text().catch(() => '');
      if (text) {
        const timeoutMsg = formatFriendlyTimeoutIf546(httpStatus, text);
        if (timeoutMsg) return timeoutMsg;

        try {
          const parsed = JSON.parse(text) as {
            error?: unknown;
            msg?: unknown;
            message?: unknown;
          };
          const pText = parsed?.error ?? parsed?.msg ?? parsed?.message;
          if (pText) return String(pText);
        } catch {
          return text.slice(0, 260);
        }
      }
    } catch {
      // ignore context read failure
    }
  } else if (ctx && typeof ctx === 'object') {
    const rec = ctx as { status?: number; error?: unknown; msg?: unknown; message?: unknown };
    httpStatus = typeof rec.status === 'number' ? rec.status : undefined;
    const objMsg = rec.error ?? rec.msg ?? rec.message;
    if (objMsg) {
      const s = String(objMsg);
      return formatFriendlyTimeoutIf546(httpStatus, s) || s;
    }
  } else if (typeof ctx === 'string' && ctx.trim()) {
    return formatFriendlyTimeoutIf546(httpStatus, ctx) || ctx.trim();
  }

  const fallback = errObj?.message || '';
  const timeoutFromFallback = formatFriendlyTimeoutIf546(httpStatus, fallback);
  if (timeoutFromFallback) return timeoutFromFallback;

  if (httpStatus === 504) {
    return 'AI xử lý tài liệu quá lâu (504). Hãy giảm số câu mỗi lần tạo (10–15 câu), chia nhỏ tài liệu, hoặc nhập Gemini API Key cá nhân trong Cài đặt để chạy trực tiếp.';
  }

  return (
    fallback ||
    'Không gọi được Edge Function AI chung. Bạn có thể nhập Gemini API Key cá nhân trong Cài đặt hoặc dùng tab Copy Prompt.'
  );
}

async function invokeGenerateQuizEdge(
  body: Record<string, unknown>,
): Promise<{ rawText: string; model?: string }> {
  const { data, error } = await supabase.functions.invoke('generate-quiz', { body });

  if (error) {
    const realMessage = await extractInvokeErrorMessage(error);
    throw new Error(realMessage);
  }

  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(String(data.error));
  }

  const model =
    data && typeof data === 'object' && 'model' in data && typeof (data as { model?: unknown }).model === 'string'
      ? (data as { model: string }).model
      : undefined;

  const rawText = typeof data === 'string' ? data : JSON.stringify(data);
  return { rawText, model };
}

export async function generateQuizWithAI(
  params: GenerateQuizParams,
): Promise<{ questions: DraftQuestion[]; source: 'personal-key' | 'shared-edge'; model?: string }> {
  const personalKey = getPersonalGeminiKey();
  if (personalKey) {
    const profile = detectPromptProfile(params.courseName || 'Học phần đại học', params.topic, params);
    const resolvedCounts = resolveQuizFormatCounts({
      quizFormat: params.quizFormat,
      questionCount: params.questionCount,
      mcqCount: params.mcqCount,
      trueFalseCount: params.trueFalseCount,
      shortAnswerCount: params.shortAnswerCount,
      isEnglish: profile === 'english',
    });
    const partsTotal = getEnglishPartsTotal(sanitizeEnglishParts(params.englishParts));
    const effectiveCount =
      profile === 'english' && partsTotal > 0 ? partsTotal : resolvedCounts.totalCount;

    const { text, model } = await runPersonalGeminiJsonRequest({
      rawApiKey: personalKey,
      instruction: buildQuizSystemInstruction(params),
      textContent: params.textContent,
      files: params.files,
      legacyBase64: params.fileBase64,
      legacyMimeType: params.fileMimeType,
      responseSchema: GEMINI_RESPONSE_SCHEMA,
      emptyResultError: 'Model {model} không trả về nội dung câu hỏi.',
      maxOutputTokens: effectiveCount >= 50 ? 65536 : 16384,
    });
    return { questions: parseQuestionsFromRawJson(text), source: 'personal-key', model };
  }

  const { rawText, model } = await invokeGenerateQuizEdge(params as unknown as Record<string, unknown>);
  return { questions: parseQuestionsFromRawJson(rawText), source: 'shared-edge', model };
}

export async function generateStudyNoteWithAI(
  params: GenerateStudyNoteParams,
): Promise<{ note: GeneratedStudyNote; source: 'personal-key' | 'shared-edge'; model?: string }> {
  const personalKey = getPersonalGeminiKey();
  if (personalKey) {
    const { text, model } = await runPersonalGeminiJsonRequest({
      rawApiKey: personalKey,
      instruction: buildStudyNoteInstruction(params),
      textContent: params.textContent,
      files: params.files,
      responseSchema: STUDY_NOTE_RESPONSE_SCHEMA,
      emptyResultError: 'Model {model} không trả về nội dung tóm tắt.',
    });
    return { note: parseStudyNoteFromRawJson(text), source: 'personal-key', model };
  }

  const { rawText, model } = await invokeGenerateQuizEdge({
    task: 'study_note',
    ...params,
  });
  return { note: parseStudyNoteFromRawJson(rawText), source: 'shared-edge', model };
}
