import type { Difficulty, GradeLevel, QuizFormat, QuizLanguage, QuizPurpose } from '../../types/database';

export interface AttachedBinaryFile {
  name?: string;
  mimeType: string;
  base64: string;
}

export type EnglishPartKey =
  | 'pet_part1'
  | 'pet_part2'
  | 'pet_part3'
  | 'pet_part4'
  | 'pet_part5'
  | 'pet_part6'
  | 'vocab_grammar'
  | 'toeic_part5'
  | 'toeic_part6'
  | 'toeic_part7'
  | 'vstep_reading'
  | 'ielts_reading'
  | 'toeic_listening'
  | 'pet_listening_part1'
  | 'pet_listening_part2'
  | 'pet_listening_part3'
  | 'pet_listening_part4'
  | 'pet_writing_part1'
  | 'pet_writing_part2_choice'
  | 'pet_writing_part2_article'
  | 'pet_writing_part2_story'
  | 'vstep_listening'
  | 'thpt_ad_cloze'
  | 'thpt_leaflet_cloze'
  | 'thpt_rearrange'
  | 'thpt_clause_cloze'
  | 'thpt_short_reading'
  | 'thpt_long_reading';
export type EnglishPartsSelection = Partial<Record<EnglishPartKey, number>>;

export type EnglishCertGroup =
  | 'pet_reading'
  | 'pet_listening'
  | 'pet_writing'
  | 'toeic_reading'
  | 'toeic_listening'
  | 'vstep_reading'
  | 'vstep_listening'
  | 'ielts_reading'
  | 'grammar';

export type EnglishCertificateId = 'pet' | 'toeic' | 'vstep' | 'ielts' | 'grammar';
export type EnglishSkillId = 'listening' | 'reading' | 'writing' | 'speaking';

export const ENGLISH_CERT_FILTER_OPTIONS: Array<{
  id: 'all' | EnglishCertGroup;
  label: string;
}> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'pet_reading', label: 'PET Reading' },
  { id: 'pet_listening', label: '🎧 PET Listening' },
  { id: 'pet_writing', label: '✍️ PET Writing' },
  { id: 'toeic_reading', label: 'TOEIC Reading' },
  { id: 'toeic_listening', label: '🎧 TOEIC Listening' },
  { id: 'vstep_reading', label: 'VSTEP Reading' },
  { id: 'vstep_listening', label: '🎧 VSTEP Listening' },
  { id: 'ielts_reading', label: 'IELTS Reading' },
  { id: 'grammar', label: 'Grammar B1–C1' },
];

export const DEFAULT_ENGLISH_PARTS: EnglishPartsSelection = {
  pet_part1: 5,
  pet_part2: 5,
  pet_part3: 5,
  pet_part4: 5,
  pet_part5: 6,
  pet_part6: 6,
};

export const DEFAULT_TOEIC_ENGLISH_PARTS: EnglishPartsSelection = {
  toeic_part5: 12,
  toeic_part6: 8,
  toeic_part7: 15,
};

export const DEFAULT_VSTEP_ENGLISH_PARTS: EnglishPartsSelection = {
  vstep_reading: 20,
};

export const DEFAULT_IELTS_ENGLISH_PARTS: EnglishPartsSelection = {
  ielts_reading: 20,
};

export const DEFAULT_GRAMMAR_ENGLISH_PARTS: EnglishPartsSelection = {
  vocab_grammar: 20,
};

export const DEFAULT_TOEIC_LISTENING_PARTS: EnglishPartsSelection = {
  toeic_listening: 20,
};

export const DEFAULT_PET_LISTENING_PARTS: EnglishPartsSelection = {
  pet_listening_part1: 7,
  pet_listening_part2: 6,
  pet_listening_part3: 6,
  pet_listening_part4: 6,
};

export const DEFAULT_PET_WRITING_PARTS: EnglishPartsSelection = {
  pet_writing_part1: 1,
  pet_writing_part2_choice: 1,
};

export const DEFAULT_VSTEP_LISTENING_PARTS: EnglishPartsSelection = {
  vstep_listening: 15,
};

export const DEFAULT_THPT_ENGLISH_PARTS: Required<
  Pick<
    EnglishPartsSelection,
    | 'thpt_ad_cloze'
    | 'thpt_leaflet_cloze'
    | 'thpt_rearrange'
    | 'thpt_clause_cloze'
    | 'thpt_short_reading'
    | 'thpt_long_reading'
  >
> = {
  thpt_ad_cloze: 6,
  thpt_leaflet_cloze: 6,
  thpt_rearrange: 5,
  thpt_clause_cloze: 5,
  thpt_short_reading: 8,
  thpt_long_reading: 10,
};

export interface EnglishPartConfigItem {
  key: EnglishPartKey;
  shortTitle: string;
  label: string;
  hint: string;
  defaultCount: number;
  maxCount: number;
  certGroup?: EnglishCertGroup;
  certificate?: EnglishCertificateId;
  skill?: EnglishSkillId;
}

export const ENGLISH_PART_CONFIGS: EnglishPartConfigItem[] = [
  {
    key: 'pet_part1',
    shortTitle: 'PET Part 1 (3 chọn)',
    label: 'PET Part 1 (Notices / Emails / SMS / Labels)',
    hint: '5 biển báo, nhãn sản phẩm, email ngắn, SMS, ghi chú (passage) + MCQ 3 lựa chọn A–C tập trung only, must, until, free, unless.',
    defaultCount: 5,
    maxCount: 20,
    certGroup: 'pet_reading',
    certificate: 'pet',
    skill: 'reading',
  },
  {
    key: 'pet_part2',
    shortTitle: 'PET Part 2 (Matching A–H)',
    label: 'PET Part 2 (Matching People to Texts A–H)',
    hint: '5 câu mô tả nhu cầu (3 tiêu chí/người) dùng chung passage gồm 8 đoạn A–H cùng chủ đề; chọn 1 trong 8 đáp án A–H (thừa 3 đoạn bẫy).',
    defaultCount: 5,
    maxCount: 15,
    certGroup: 'pet_reading',
    certificate: 'pet',
    skill: 'reading',
  },
  {
    key: 'pet_part3',
    shortTitle: 'PET Part 3 (Bài đọc dài)',
    label: 'PET Part 3 (Reading Comprehension)',
    hint: 'Bài báo/blog 350–400 từ dùng chung passage + 5 câu MCQ A–D (4 câu theo thứ tự từ trên xuống, câu 5 hỏi ý chính/mục đích/tiêu đề).',
    defaultCount: 5,
    maxCount: 20,
    certGroup: 'pet_reading',
    certificate: 'pet',
    skill: 'reading',
  },
  {
    key: 'pet_part4',
    shortTitle: 'PET Part 4 (Gapped Text)',
    label: 'PET Part 4 (Gapped Text — 8 câu A–H)',
    hint: 'Bài đọc lược 5 câu (đánh số chỗ trống trong passage) + 5 câu MCQ 8 lựa chọn A–H (thừa 3 câu nhiễu), kiểm tra mạch liên kết.',
    defaultCount: 5,
    maxCount: 15,
    certGroup: 'pet_reading',
    certificate: 'pet',
    skill: 'reading',
  },
  {
    key: 'pet_part5',
    shortTitle: 'PET Part 5 (MC Cloze)',
    label: 'PET Part 5 (4-option Multiple-Choice Cloze)',
    hint: 'Đoạn văn 6 chỗ trống trong passage + 6 câu MCQ 4 lựa chọn kiểm tra collocations, phrasal verbs, giới từ & từ đồng nghĩa.',
    defaultCount: 6,
    maxCount: 20,
    certGroup: 'pet_reading',
    certificate: 'pet',
    skill: 'reading',
  },
  {
    key: 'pet_part6',
    shortTitle: 'PET Part 6 (Open Cloze)',
    label: 'PET Part 6 (Open Cloze — Điền 1 từ)',
    hint: 'Đoạn email/giới thiệu ngắn 6 chỗ trống không gợi ý + 6 câu short_answer điền đúng 1 từ ngữ pháp chuẩn.',
    defaultCount: 6,
    maxCount: 20,
    certGroup: 'pet_reading',
    certificate: 'pet',
    skill: 'reading',
  },
  {
    key: 'vocab_grammar',
    shortTitle: 'Vocab & Grammar',
    label: 'Vocabulary & Grammar in Context (B1–C1)',
    hint: 'Câu hỏi đơn lẻ (passage trống) luyện từ vựng, collocations, phrasal verbs & ngữ pháp B1–C1.',
    defaultCount: 20,
    maxCount: 30,
    certGroup: 'grammar',
    certificate: 'grammar',
    skill: 'reading',
  },
  {
    key: 'toeic_part5',
    shortTitle: 'TOEIC Part 5',
    label: 'TOEIC Part 5 (Incomplete Sentences)',
    hint: 'Câu đơn công sở/thương mại kiểm tra từ loại, thì, giới từ, liên từ & từ vựng TOEIC.',
    defaultCount: 12,
    maxCount: 30,
    certGroup: 'toeic_reading',
    certificate: 'toeic',
    skill: 'reading',
  },
  {
    key: 'toeic_part6',
    shortTitle: 'TOEIC Part 6',
    label: 'TOEIC Part 6 (Text Completion)',
    hint: 'Email/thông báo/bài báo 4 chỗ trống (kèm chèn 1 câu hoàn chỉnh) gán chung passage.',
    defaultCount: 8,
    maxCount: 20,
    certGroup: 'toeic_reading',
    certificate: 'toeic',
    skill: 'reading',
  },
  {
    key: 'toeic_part7',
    shortTitle: 'TOEIC Part 7',
    label: 'TOEIC Part 7 (Reading Comprehension)',
    hint: 'Email, chat, thông báo, bài báo (đơn/kép) 160–320 từ hỏi detail, inference, NOT true.',
    defaultCount: 15,
    maxCount: 30,
    certGroup: 'toeic_reading',
    certificate: 'toeic',
    skill: 'reading',
  },
  {
    key: 'vstep_reading',
    shortTitle: 'VSTEP Reading',
    label: 'VSTEP Reading (B1–C1)',
    hint: 'Bài đọc học thuật 320–450 từ (10 câu/bài) hỏi main idea, vocab, pronoun ref, inference.',
    defaultCount: 20,
    maxCount: 40,
    certGroup: 'vstep_reading',
    certificate: 'vstep',
    skill: 'reading',
  },
  {
    key: 'ielts_reading',
    shortTitle: 'IELTS Reading',
    label: 'IELTS Reading (Academic / General)',
    hint: 'Bài đọc 380–550 từ hỏi paraphrase, writer views, summary completion & suy luận C1.',
    defaultCount: 20,
    maxCount: 40,
    certGroup: 'ielts_reading',
    certificate: 'ielts',
    skill: 'reading',
  },
  {
    key: 'toeic_listening',
    shortTitle: 'TOEIC Listening',
    label: 'TOEIC Listening (Part 1–4)',
    hint: 'Mô tả tình huống, hỏi đáp ngắn, hội thoại Man/Woman & bài nói ngắn; AI sinh sẵn transcript + block audio.',
    defaultCount: 20,
    maxCount: 40,
    certGroup: 'toeic_listening',
    certificate: 'toeic',
    skill: 'listening',
  },
  {
    key: 'pet_listening_part1',
    shortTitle: 'PET Listening Part 1',
    label: 'PET Listening Part 1 (7 câu chọn tranh A–C • SVG minh họa)',
    hint: '7 đoạn ngắn đời sống, 3 phương án A–C kèm tranh line-art SVG minh họa (3 tranh riêng hoặc 1 khung A | B | C) + block audio; cả 3 hình đều được nhắc gây nhiễu.',
    defaultCount: 7,
    maxCount: 15,
    certGroup: 'pet_listening',
    certificate: 'pet',
    skill: 'listening',
  },
  {
    key: 'pet_listening_part2',
    shortTitle: 'PET Listening Part 2',
    label: 'PET Listening Part 2 (6 hội thoại ngắn • 3 lựa chọn A–C)',
    hint: '6 hội thoại ngắn 2 người (kèm 1 câu dẫn ngữ cảnh); hỏi thái độ, ý chính, đồng ý/không đồng ý, mục đích; 3 lựa chọn A–C + audio.',
    defaultCount: 6,
    maxCount: 20,
    certGroup: 'pet_listening',
    certificate: 'pet',
    skill: 'listening',
  },
  {
    key: 'pet_listening_part3',
    shortTitle: 'PET Listening Part 3',
    label: 'PET Listening Part 3 (Độc thoại điền từ • 6 chỗ trống)',
    hint: '1 bài độc thoại (thông báo/chuyến đi/hướng dẫn) + 6 câu điền 1–2 từ, số, ngày hoặc giờ (short_answer) nghe trực tiếp; lời dẫn paraphrase.',
    defaultCount: 6,
    maxCount: 20,
    certGroup: 'pet_listening',
    certificate: 'pet',
    skill: 'listening',
  },
  {
    key: 'pet_listening_part4',
    shortTitle: 'PET Listening Part 4',
    label: 'PET Listening Part 4 (Phỏng vấn dài • 6 câu 3 lựa chọn A–C)',
    hint: '1 bài phỏng vấn dài (MC & khách mời) + 6 câu trắc nghiệm 3 lựa chọn A–C theo thứ tự bài nghe, paraphrase chi tiết & cảm nhận.',
    defaultCount: 6,
    maxCount: 20,
    certGroup: 'pet_listening',
    certificate: 'pet',
    skill: 'listening',
  },
  {
    key: 'vstep_listening',
    shortTitle: 'VSTEP Listening',
    label: 'VSTEP Listening (B1–C1)',
    hint: 'Thông báo, hội thoại & bài giảng học thuật B1–C1 (Man/Woman/Narrator); AI sinh sẵn transcript + block audio.',
    defaultCount: 15,
    maxCount: 35,
    certGroup: 'vstep_listening',
    certificate: 'vstep',
    skill: 'listening',
  },
  {
    key: 'pet_writing_part1',
    shortTitle: 'PET Writing Part 1 (Email)',
    label: 'PET Writing Part 1 — Reply Email (Bắt buộc • 5.00đ)',
    hint: '1 email ngắn (~100 từ) kèm 4 ghi chú gợi ý (notes) chuẩn Cambridge B1 Preliminary; thí sinh viết thư phản hồi đủ 4 ý.',
    defaultCount: 1,
    maxCount: 3,
    certGroup: 'pet_writing',
    certificate: 'pet',
    skill: 'writing',
  },
  {
    key: 'pet_writing_part2_choice',
    shortTitle: 'PET Writing Part 2 (Tự chọn)',
    label: 'PET Writing Part 2 — Article hoặc Story (5.00đ)',
    hint: 'Cung cấp cả Option 1 (Article có thông báo & câu hỏi gợi mở) + Option 2 (Story có sẵn câu mở đầu) để thí sinh tự chọn 1 đề khi làm bài.',
    defaultCount: 1,
    maxCount: 2,
    certGroup: 'pet_writing',
    certificate: 'pet',
    skill: 'writing',
  },
  {
    key: 'pet_writing_part2_article',
    shortTitle: 'PET Writing — Chỉ Article',
    label: 'PET Writing Part 2 — Luyện riêng Article',
    hint: 'Thông báo tạp chí/website (“Articles wanted!”) + tiêu đề & 2–3 câu hỏi gợi mở để viết bài báo ~100 từ.',
    defaultCount: 1,
    maxCount: 3,
    certGroup: 'pet_writing',
    certificate: 'pet',
    skill: 'writing',
  },
  {
    key: 'pet_writing_part2_story',
    shortTitle: 'PET Writing — Chỉ Story',
    label: 'PET Writing Part 2 — Luyện riêng Story',
    hint: 'Đề viết truyện ngắn (~100 từ) kèm nguyên văn câu mở đầu (opening sentence) bắt buộc giữ nguyên.',
    defaultCount: 1,
    maxCount: 3,
    certGroup: 'pet_writing',
    certificate: 'pet',
    skill: 'writing',
  },
];

export const THPT_ENGLISH_PART_CONFIGS: EnglishPartConfigItem[] = [
  {
    key: 'thpt_ad_cloze',
    shortTitle: 'Quảng cáo / Thông báo',
    label: 'Đọc điền Quảng cáo / Thông báo (6 câu)',
    hint: 'Đoạn quảng cáo/thông báo 100–130 từ có 6 chỗ trống kiểm tra trật tự từ, từ loại, Rút gọn MĐQH, Giới từ, Cụm động từ.',
    defaultCount: 6,
    maxCount: 15,
  },
  {
    key: 'thpt_leaflet_cloze',
    shortTitle: 'Tờ rơi / Hướng dẫn',
    label: 'Đọc điền Tờ rơi / Hướng dẫn (6 câu)',
    hint: 'Tờ rơi/hướng dẫn 110–140 từ có 6 chỗ trống kiểm tra từ vựng B1–B2, lượng từ, liên từ, cụm cố định.',
    defaultCount: 6,
    maxCount: 15,
  },
  {
    key: 'thpt_rearrange',
    shortTitle: 'Sắp xếp hội thoại / Thư / Đoạn',
    label: 'Sắp xếp Hội thoại / Thư / Đoạn văn (5 câu)',
    hint: '5 câu sắp xếp a-b-c / a-b-c-d-e (2 câu hội thoại, 1 câu thư, 2 câu đoạn văn mạch lạc).',
    defaultCount: 5,
    maxCount: 15,
  },
  {
    key: 'thpt_clause_cloze',
    shortTitle: 'Điền khuyết Mệnh đề / Cụm từ',
    label: 'Đọc điền khuyết đoạn văn Mệnh đề / Cụm từ (5 câu)',
    hint: 'Đoạn văn học thuật/đời sống 180–220 từ có 5 chỗ trống cấp độ mệnh đề, phân từ, cấu trúc câu.',
    defaultCount: 5,
    maxCount: 15,
  },
  {
    key: 'thpt_short_reading',
    shortTitle: 'Đọc hiểu ngắn (8 câu)',
    label: 'Đọc hiểu đoạn văn ngắn (8 câu)',
    hint: 'Bài đọc ~230–280 từ gồm 8 câu hỏi: NOT mentioned, opposite/closest, pronoun reference, paraphrase, TRUE, paragraph reference.',
    defaultCount: 8,
    maxCount: 15,
  },
  {
    key: 'thpt_long_reading',
    shortTitle: 'Đọc hiểu dài (10 câu)',
    label: 'Đọc hiểu đoạn văn dài (10 câu)',
    hint: 'Bài đọc ~320–400 từ gồm 10 câu hỏi phân hóa: sentence insertion ([I]..[IV]), closest/opposite, TRUE, NOT TRUE, paraphrase, best summary, inference.',
    defaultCount: 10,
    maxCount: 20,
  },
];

export const ALL_ENGLISH_PART_CONFIGS: EnglishPartConfigItem[] = [
  ...ENGLISH_PART_CONFIGS,
  ...THPT_ENGLISH_PART_CONFIGS,
];

export function hasThptEnglishParts(parts?: EnglishPartsSelection): boolean {
  if (!parts) return false;
  return THPT_ENGLISH_PART_CONFIGS.some((cfg) => {
    const val = Number(parts[cfg.key]);
    return Number.isFinite(val) && val > 0;
  });
}

export function sanitizeEnglishParts(raw?: unknown): EnglishPartsSelection {
  if (!raw || typeof raw !== 'object') return {};
  const input = raw as Record<string, unknown>;
  const cleaned: EnglishPartsSelection = {};
  for (const cfg of ALL_ENGLISH_PART_CONFIGS) {
    const val = Number(input[cfg.key]);
    if (Number.isFinite(val) && val >= 1) {
      cleaned[cfg.key] = Math.min(cfg.maxCount, Math.max(1, Math.round(val)));
    }
  }
  const legacyPetListening = Number(input.pet_listening);
  if (
    Number.isFinite(legacyPetListening) &&
    legacyPetListening >= 1 &&
    !cleaned.pet_listening_part1 &&
    !cleaned.pet_listening_part2 &&
    !cleaned.pet_listening_part3 &&
    !cleaned.pet_listening_part4
  ) {
    cleaned.pet_listening_part1 = 7;
    cleaned.pet_listening_part2 = 6;
    cleaned.pet_listening_part3 = 6;
    cleaned.pet_listening_part4 = 6;
  }
  return cleaned;
}

export function getEnglishPartsTotal(
  parts?: EnglishPartsSelection,
  scope?: 'pet' | 'thpt',
): number {
  if (!parts) return 0;
  const list =
    scope === 'thpt'
      ? THPT_ENGLISH_PART_CONFIGS
      : scope === 'pet'
        ? ENGLISH_PART_CONFIGS
        : ALL_ENGLISH_PART_CONFIGS;
  return list.reduce((sum, cfg) => {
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

export type { QuizPurpose };

export const QUIZ_PURPOSE_OPTIONS: Array<{
  value: QuizPurpose;
  icon: string;
  label: string;
  hint: string;
}> = [
  {
    value: 'exam',
    icon: '📝',
    label: 'Kiểm tra',
    hint: 'Đề thi thực chiến: câu độc lập, đầy đủ bẫy thi cử, bật trộn câu & đáp án.',
  },
  {
    value: 'learn_new',
    icon: '🌱',
    label: 'Học bài mới',
    hint: 'Dẫn dắt tuyến tính từ nền tảng → ví dụ, giải thích kiểu gia sư, tắt trộn đề.',
  },
];

export type PromptDifficulty = 'mixed' | Difficulty | 'custom';

export interface DifficultyRatios {
  easy: number;
  medium: number;
  hard: number;
}

export interface GenerateQuizParams {
  courseName: string;
  courseCode?: string;
  courseCategory?: string;
  courseSchool?: string | null;
  topic: string;
  quizFormat?: QuizFormat;
  mcqCount?: number;
  trueFalseCount?: number;
  shortAnswerCount?: number;
  multiSelectCount?: number;
  dropdownMatchCount?: number;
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
  difficulty: PromptDifficulty;
  customDifficultyRatios?: DifficultyRatios;
  purpose?: QuizPurpose;
  language?: QuizLanguage;
  gradeLevel?: GradeLevel | null;
  batchInstruction?: string;
  aiProvider?: 'azure' | 'gemini';
  azureModel?: string;
  geminiModel?: string;
}

export interface GenerateStudyNoteParams {
  courseName: string;
  courseCode?: string;
  courseCategory?: string;
  topic: string;
  language?: QuizLanguage;
  gradeLevel?: GradeLevel | null;
  textContent?: string;
  files?: AttachedBinaryFile[];
  attachedFileNames?: string[];
  aiProvider?: 'azure' | 'gemini';
  azureModel?: string;
  geminiModel?: string;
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

export function normalizeDifficultyRatios(ratios?: DifficultyRatios): DifficultyRatios {
  const rawEasy = Math.max(0, Math.round(Number(ratios?.easy ?? 30)));
  const rawMedium = Math.max(0, Math.round(Number(ratios?.medium ?? 50)));
  const rawHard = Math.max(0, Math.round(Number(ratios?.hard ?? 20)));
  const sum = rawEasy + rawMedium + rawHard;
  if (sum <= 0) {
    return { easy: 30, medium: 50, hard: 20 };
  }
  const easy = Math.round((rawEasy / sum) * 100);
  const hard = Math.min(100 - easy, Math.round((rawHard / sum) * 100));
  const medium = Math.max(0, 100 - easy - hard);
  return { easy, medium, hard };
}

export function resolveDifficultyDistribution(
  difficulty: PromptDifficulty,
  questionCount: number,
  customRatios?: DifficultyRatios,
): {
  promptLabel: string;
  easyCount: number;
  mediumCount: number;
  hardCount: number;
} {
  const total = Math.max(1, Math.round(questionCount));
  let ratios = { easy: 0.3, medium: 0.5, hard: 0.2 };
  let promptLabel = DIFFICULTY_OPTIONS[0].promptLabel;

  if (difficulty === 'custom') {
    const norm = normalizeDifficultyRatios(customRatios);
    ratios = { easy: norm.easy / 100, medium: norm.medium / 100, hard: norm.hard / 100 };
    promptLabel = `Tùy chỉnh (${norm.easy}% Dễ • ${norm.medium}% Trung bình • ${norm.hard}% Khó)`;
  } else {
    const cfg = DIFFICULTY_OPTIONS.find((item) => item.value === difficulty) ?? DIFFICULTY_OPTIONS[0];
    ratios = cfg.ratios;
    promptLabel = cfg.promptLabel;
  }

  const easyCount = ratios.easy === 0 ? 0 : Math.round(total * ratios.easy);
  let hardCount = ratios.hard === 0 ? 0 : Math.round(total * ratios.hard);
  if (easyCount + hardCount > total) {
    hardCount = Math.max(0, total - easyCount);
  }
  const mediumCount = Math.max(0, total - easyCount - hardCount);

  return { promptLabel, easyCount, mediumCount, hardCount };
}

export function buildDifficultyPromptLine(
  difficulty: PromptDifficulty,
  questionCount: number,
  customRatios?: DifficultyRatios,
): string {
  const total = Math.max(1, Math.round(questionCount));
  const { promptLabel, easyCount, mediumCount, hardCount } = resolveDifficultyDistribution(
    difficulty,
    total,
    customRatios,
  );

  return `Mức độ: ${promptLabel}. Phân bố bắt buộc (tổng ${total} câu): ${easyCount} câu "easy", ${mediumCount} câu "medium", ${hardCount} câu "hard" — hãy gán đúng trường "difficulty" ("easy" | "medium" | "hard") tương ứng cho từng câu theo đúng số lượng trên.`;
}

export type PromptProfile =
  | 'chemistry'
  | 'math_it'
  | 'english'
  | 'politics_law'
  | 'pedagogy_psych'
  | 'general';

export const ENGLISH_PROFILE_REGEX =
  /ti[eế]ng\s*anh|\benglish\b|\bcambridge\b|\bpet\b|\bb1\b|\btoeic\b|\bvstep\b|\bielts\b/i;

export function isEnglishQuizContext(params: {
  courseName?: string | null;
  courseCode?: string | null;
  title?: string | null;
}): boolean {
  const code = params.courseCode?.trim() || '';
  const combined = `${params.courseName || ''} ${code} ${params.title || ''}`.trim();
  return (
    Boolean(code && (/^ENGL/i.test(code) || /^ENG-/i.test(code))) ||
    ENGLISH_PROFILE_REGEX.test(combined)
  );
}

export function isEnglish1To5CourseContext(params: {
  courseName?: string | null;
  courseCode?: string | null;
}): boolean {
  const code = (params.courseCode || '').replace(/\s+/g, '').toUpperCase();
  if (/^ENGL10[1-5]E?$/.test(code)) return true;
  const name = (params.courseName || '').trim().toLowerCase();
  return /ti[eế]ng\s*anh\s*[1-5]\b|\benglish\s*[1-5]\b/i.test(name);
}

export function shouldDefaultToEnglishLanguage(params: {
  courseName?: string | null;
  courseCode?: string | null;
  courseSchool?: string | null;
}): boolean {
  const code = (params.courseCode || '').trim().toUpperCase();
  const school = (params.courseSchool || '').trim();
  if (code.startsWith('ENG-') || school === 'Ôn thi Tiếng Anh Quốc tế') return true;
  return isEnglish1To5CourseContext(params);
}

export function resolveEnglishCertificateId(params?: {
  courseCode?: string | null;
  courseName?: string | null;
}): EnglishCertificateId {
  const upper = (params?.courseCode || '').trim().toUpperCase();
  const combined = `${upper} ${params?.courseName || ''}`.trim();
  if (upper === 'ENG-TOEIC' || /\btoeic\b/i.test(combined)) return 'toeic';
  if (upper === 'ENG-VSTEP' || /\bvstep\b/i.test(combined)) return 'vstep';
  if (upper === 'ENG-IELTS' || /\bielts\b/i.test(combined)) return 'ielts';
  if (upper === 'ENG-GRAM' || upper === 'ENG-GRAMMAR' || /\bgrammar\b|ng[uữ]\s*ph[aá]p/i.test(combined)) return 'grammar';
  return 'pet';
}

export function getEnglishCertificateLabel(certId: EnglishCertificateId): string {
  switch (certId) {
    case 'toeic':
      return 'TOEIC';
    case 'vstep':
      return 'VSTEP B1–C1';
    case 'ielts':
      return 'IELTS';
    case 'grammar':
      return 'Vocab & Grammar B1–C1';
    case 'pet':
    default:
      return 'Cambridge B1 PET';
  }
}

export function getEnglishCertificateConfigs(
  certId: EnglishCertificateId,
  skill?: EnglishSkillId,
): EnglishPartConfigItem[] {
  return ENGLISH_PART_CONFIGS.filter(
    (cfg) => cfg.certificate === certId && (!skill || cfg.skill === skill),
  );
}

export function getDefaultEnglishPresetForCourse(courseCode?: string | null): {
  parts: EnglishPartsSelection;
  timeLimit: number;
} {
  const upper = (courseCode || '').trim().toUpperCase();
  if (upper === 'THPT-ANH') {
    return { parts: { ...DEFAULT_THPT_ENGLISH_PARTS }, timeLimit: 50 };
  }
  if (upper === 'ENG-TOEIC') {
    return { parts: { ...DEFAULT_TOEIC_ENGLISH_PARTS }, timeLimit: 45 };
  }
  if (upper === 'ENG-VSTEP') {
    return { parts: { ...DEFAULT_VSTEP_ENGLISH_PARTS }, timeLimit: 30 };
  }
  if (upper === 'ENG-IELTS') {
    return { parts: { ...DEFAULT_IELTS_ENGLISH_PARTS }, timeLimit: 30 };
  }
  if (upper === 'ENG-GRAM' || upper === 'ENG-GRAMMAR') {
    return { parts: { ...DEFAULT_GRAMMAR_ENGLISH_PARTS }, timeLimit: 25 };
  }
  return { parts: { ...DEFAULT_ENGLISH_PARTS }, timeLimit: 45 };
}

const PEDAGOGY_PROFILE_REGEX =
  /t[aâ]m\s*l[iíý]\s*h[oọ]c|gi[aá]o\s*d[uụ]c\s*h[oọ]c|giao\s*ti[eế]p\s*s[uư]\s*ph[aạ]m|l[yý]\s*lu[aậ]n\s*d[aạ]y\s*h[oọ]c|\bppdh\b|ph[uư][oơ]ng\s*ph[aá]p\s*d[aạ]y\s*h[oọ]c|d[aạ]y\s*h[oọ]c|đ[aá]nh\s*gi[aá]\s*(?:trong\s+)?gi[aá]o\s*d[uụ]c|ch[uư][oơ]ng\s*tr[iì]nh\s*nh[aà]\s*tr[uư][oờ]ng|\bnvsp\b|nghi[eệ]p\s*v[uụ]\s*s[uư]\s*ph[aạ]m|s[uư]\s*ph[aạ]m/i;

const MATH_IT_PROFILE_REGEX =
  /\bto[aá]n\b|\bmath\s*\d*\b|th[oố]ng\s*k[eê]|ma\s*tr[aậ]n|đ[iị]nh\s*th[uứ]c|vi\s*t[ií]ch\s*ph[aâ]n|đ[aạ]i\s*s[oố]|gi[aả]i\s*t[ií]ch|h[iì]nh\s*h[oọ]c|x[aá]c\s*su[aấ]t|v[aậ]t\s*l[iíý]|khoa\s*h[oọ]c\s*m[aá]y\s*t[ií]nh|tin\s*h[oọ]c|l[aậ]p\s*tr[iì]nh|c[aấ]u\s*tr[uú]c\s*d[uữ]\s*li[eệ]u|thu[aậ]t\s*to[aá]n|c[oơ]\s*s[oở]\s*d[uữ]\s*li[eệ]u|\b(?:math|calculus|algebra|geometry|statistics|physics|computer\s*science|programming)\b/i;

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

export const STATISTICS_COURSE_REGEX =
  /\bmath\s*137\b|th[oố]ng\s*k[eê]|x[aá]c\s*su[aấ]t\s*th[oố]ng\s*k[eê]|\bstatistics\b/i;

export function isStatisticsCourseContext(params: {
  courseName?: string | null;
  courseCode?: string | null;
  topic?: string | null;
}): boolean {
  if (isMatrixCourseContext(params)) return false;
  const code = params.courseCode?.trim() || '';
  if (/^MATH\s*137$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ''} ${params.topic || ''}`.trim();
  return STATISTICS_COURSE_REGEX.test(combined);
}

const PHILOSOPHY_COURSE_REGEX = /tri[eế]t\s*h[oọ]c|\bphilosophy\b/i;

export interface CourseExamPreset {
  id: string;
  courseLabel: string;
  buttonLabel: string;
  codes: string[];
  nameKeywords: string[];
  formatMode: QuizFormat;
  mcq: number;
  tf: number;
  short: number;
  tfSubItemCount?: TrueFalseSubItemOption;
  durationMinutes: number;
}

export const COURSE_EXAM_PRESETS: CourseExamPreset[] = [
  {
    id: 'philosophy',
    courseLabel: 'Triết học Mác – Lênin',
    buttonLabel: '80 câu ABCD • 90 phút',
    codes: ['PHIS105', 'PHIL105'],
    nameKeywords: ['triết học'],
    formatMode: 'mcq_only',
    mcq: 80,
    tf: 0,
    short: 0,
    durationMinutes: 90,
  },
  {
    id: 'education_psych',
    courseLabel: 'Tâm lí học giáo dục',
    buttonLabel: '64 câu ABCD + 4 Đúng/Sai 4 ý • 90 phút',
    codes: ['PSYC101', 'PSY202'],
    nameKeywords: ['tâm lí học giáo dục', 'tâm lý học giáo dục'],
    formatMode: 'mixed_gdpt_2025',
    mcq: 64,
    tf: 4,
    short: 0,
    tfSubItemCount: 4,
    durationMinutes: 90,
  },
  {
    id: 'social_statistics',
    courseLabel: 'Thống kê xã hội học',
    buttonLabel: '40 câu ABCD • 60 phút',
    codes: ['MATH137'],
    nameKeywords: ['thống kê xã hội học'],
    formatMode: 'mcq_only',
    mcq: 40,
    tf: 0,
    short: 0,
    durationMinutes: 60,
  },
  {
    id: 'matrix_theory',
    courseLabel: 'Nhập môn lý thuyết ma trận',
    buttonLabel: '24 MCQ + 8 TLN • 60 phút',
    codes: ['MATH160'],
    nameKeywords: ['lý thuyết ma trận', 'nhập môn lý thuyết ma trận'],
    formatMode: 'mixed_gdpt_2025',
    mcq: 24,
    tf: 0,
    short: 8,
    durationMinutes: 60,
  },
  {
    id: 'thpt_toan',
    courseLabel: 'Toán THPT 2025–2026',
    buttonLabel: '12 MCQ + 4 Đ/S + 6 TLN • 90p',
    codes: ['THPT-TOAN'],
    nameKeywords: ['toán học thpt'],
    formatMode: 'mixed_gdpt_2025',
    mcq: 12,
    tf: 4,
    short: 6,
    tfSubItemCount: 4,
    durationMinutes: 90,
  },
  {
    id: 'thpt_khtn_tech',
    courseLabel: 'Lí / Hóa / Sinh / Tin / CN THPT',
    buttonLabel: '18 MCQ + 4 Đ/S + 6 TLN • 50p',
    codes: ['THPT-LY', 'THPT-HOA', 'THPT-SINH', 'THPT-TIN', 'THPT-CN'],
    nameKeywords: [
      'vật lí thpt',
      'hóa học thpt',
      'sinh học thpt',
      'tin học thpt',
      'công nghệ thpt',
    ],
    formatMode: 'mixed_gdpt_2025',
    mcq: 18,
    tf: 4,
    short: 6,
    tfSubItemCount: 4,
    durationMinutes: 50,
  },
  {
    id: 'thpt_khxh',
    courseLabel: 'Sử / Địa / GDKT&PL THPT',
    buttonLabel: '24 MCQ + 4 Đ/S • 50p',
    codes: ['THPT-SU', 'THPT-DIA', 'THPT-GDKTPL', 'THPT-VAN'],
    nameKeywords: [
      'lịch sử thpt',
      'địa lí thpt',
      'giáo dục kt & pl thpt',
      'ngữ văn thpt',
    ],
    formatMode: 'mixed_gdpt_2025',
    mcq: 24,
    tf: 4,
    short: 0,
    tfSubItemCount: 4,
    durationMinutes: 50,
  },
];

export const THPT_STANDARD_PRESETS: CourseExamPreset[] = COURSE_EXAM_PRESETS.filter((p) =>
  p.id.startsWith('thpt_'),
);

export function isThptPromptContext(params?: {
  courseCode?: string | null;
  courseSchool?: string | null;
}): boolean {
  if (!params) return false;
  const code = (params.courseCode || '').trim().toUpperCase();
  const school = (params.courseSchool || '').trim();
  return school === 'Ôn thi THPT Quốc gia' || code.startsWith('THPT-');
}

export function findMatchingCourseExamPreset(params: {
  courseCode?: string | null;
  courseName?: string | null;
}): CourseExamPreset | null {
  const normCode = (params.courseCode || '').replace(/\s+/g, '').toUpperCase();
  const normName = (params.courseName || '').trim().toLowerCase();

  for (const preset of COURSE_EXAM_PRESETS) {
    if (normCode && preset.codes.some((c) => c.toUpperCase() === normCode)) {
      return preset;
    }
    if (normName && preset.nameKeywords.some((kw) => normName.includes(kw.toLowerCase()))) {
      return preset;
    }
  }
  return null;
}

export function isPhilosophyCourseContext(params: {
  courseName?: string | null;
  courseCode?: string | null;
  topic?: string | null;
}): boolean {
  const code = params.courseCode?.trim() || '';
  if (/^(?:PHIL|PHIS)\s*105$/i.test(code)) return true;
  const combined = `${code} ${params.courseName || ''} ${params.topic || ''}`.trim();
  return PHILOSOPHY_COURSE_REGEX.test(combined);
}

const POLITICS_LAW_PROFILE_REGEX =
  /tri[eế]t\s*h[oọ]c|kinh\s*t[eế]|x[aã]\s*h[oộ]i\s*h[oọ]c|v[aă]n\s*h[oọ]c|ng[uữ]\s*v[aă]n|s[uử]\s*h[oọ]c|l[iị]ch\s*s[uử]|đ[iị]a\s*l[iíý]|\bktct\b|\bcnxhkh\b|ch[uủ]\s*ngh[iĩ]a\s*x[aã]\s*h[oộ]i|t[uư]\s*t[uư][oở]ng\s*h[oồ]\s*ch[ií]\s*minh|\btthcm\b|ph[aá]p\s*lu[aậ]t|lu[aậ]t\s*h[oọ]c|\blu[aậ]t\b|qu[oố]c\s*ph[oò]ng|\bgdqp\b|an\s*ninh|qu[aâ]n\s*s[uự]|chi[eế]n\s*đ[aấ]u|ch[ií]nh\s*tr[iị]|c[oô]ng\s*d[aâ]n|gdkt\s*&\s*pl|gi[aá]o\s*d[uụ]c\s*kt\s*&\s*pl/i;

const CHEM_COURSE_TOPIC_REGEX =
  /\bchem(?:istry)?\b|\bbio(?:logy)?\b|sinh\s*h[oọ]c|sinh\s*th[aá]i|di\s*truy[eề]n|h[oó]a\s+(?:h[oọ]c|l[yý]|đ[aạ]i\s*c[uư][oơ]ng|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|ph[aâ]n\s*t[ií]ch|sinh|m[oô]i\s*tr[uư][oờ]ng|l[uư][oợ]ng\s*t[uử]|ch[aấ]t|tr[iị])|ho[aá]\s+(?:h[oọ]c|l[yý]|đ[aạ]i\s*c[uư][oơ]ng|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|ph[aâ]n\s*t[ií]ch|sinh|m[oô]i\s*tr[uư][oờ]ng|l[uư][oợ]ng\s*t[uử])|v[oô]\s*c[oơ]|h[uữ]u\s*c[oơ]|hidrocacbon|hydrocarbon|c[aâ]n\s*b[aằ]ng\s*ion|ph[aâ]n\s*t[ií]ch\s*th[eể]\s*t[ií]ch|ph[aâ]n\s*t[ií]ch\s*c[oô]ng\s*c[uụ]|th\s*ph[aâ]n\s*t[ií]ch|th\s*h[uữ]u\s*c[oơ]|pp\s*ph[oổ]|c[aấ]u\s*tr[uú]c\s*ho[aá]\s*h[oọ]c|c[aấ]u\s*tr[uú]c\s*h[oó]a\s*h[oọ]c|khtn|khoa\s*h[oọ]c\s*t[uự]\s*nhi[eê]n|đ[iị][eệ]n\s*ho[aá]|đ[iị][eệ]n\s*h[oó]a|nhi[eệ]t\s*đ[oộ]ng|đ[oộ]ng\s*h[oó]a|l[uư][oợ]ng\s*t[uử]|iupac/i;

const CHEM_TEXT_REGEX =
  /\\ce\{|h[oó]a\s*h[oọ]c|ho[aá]\s*h[oọ]c|nguy[eê]n\s*t[oố]\s*h[oó]a|ph[aả]n\s*[uứ]ng\s*h[oó]a|li[eê]n\s*k[eế]t\s*h[oó]a|c[aâ]n\s*b[aằ]ng\s*h[oó]a|h[oó]a\s*tr[iị]|h[oó]a\s*ch[aấ]t|chu[aẩ]n\s*đ[oộ]|hiđrocacbon|hidrocacbon|axit\s+cacboxylic|acid\s+carboxylic|iupac|\bpka\b|\bpkb\b|\bmol\/l\b/i;

export function detectPromptProfile(
  courseName = '',
  topic = '',
  extra?: { courseCode?: string; courseCategory?: string; textContent?: string },
): PromptProfile {
  const code = extra?.courseCode?.trim() || '';
  const upperCode = code.toUpperCase();
  const category = extra?.courseCategory?.trim() || '';
  const headerText = `${courseName} ${topic}`.trim();

  if (
    upperCode === 'THPT-ANH' ||
    upperCode.startsWith('ENG-') ||
    (code && /^ENGL/i.test(code)) ||
    ENGLISH_PROFILE_REGEX.test(headerText)
  ) {
    return 'english';
  }
  if (upperCode === 'THPT-GDKTPL' || upperCode === 'THPT-VAN' || upperCode === 'THPT-SU' || upperCode === 'THPT-DIA') {
    return 'politics_law';
  }
  if (upperCode === 'THPT-TOAN' || upperCode === 'THPT-LY' || upperCode === 'THPT-TIN') {
    return 'math_it';
  }
  if (upperCode === 'THPT-HOA' || upperCode === 'THPT-SINH') {
    return 'chemistry';
  }
  if (upperCode === 'THPT-CN') {
    return 'general';
  }
  if ((code && /^PSYC/i.test(code)) || PEDAGOGY_PROFILE_REGEX.test(headerText)) {
    return 'pedagogy_psych';
  }
  if ((code && /^(?:MATH|COMP|PHYS)/i.test(code)) || MATH_IT_PROFILE_REGEX.test(headerText)) {
    return 'math_it';
  }
  if (
    (code && /^(?:PHIL|PHIS|POLI|DEFE|LAWS?)/i.test(code)) ||
    POLITICS_LAW_PROFILE_REGEX.test(headerText)
  ) {
    return 'politics_law';
  }
  if (
    (code && /^(?:CHEM|BIO)/i.test(code)) ||
    CHEM_COURSE_TOPIC_REGEX.test(headerText) ||
    (extra?.textContent && CHEM_TEXT_REGEX.test(extra.textContent.slice(0, 6000)))
  ) {
    return 'chemistry';
  }

  // Fallback thông minh theo category khi mã/tên môn tự thêm không khớp regex
  if (category === 'Chuyên ngành Hóa học') return 'chemistry';
  if (category === 'Nghiệp vụ Sư phạm') return 'pedagogy_psych';
  if (category === 'Lý luận & Môn chung' || category === 'GD Quốc phòng' || category === 'THPT • Văn & KHXH') {
    return 'politics_law';
  }
  if (category === 'Toán - Tin & Ngoại ngữ') return 'math_it';
  if (category === 'Tiếng Anh • Chứng chỉ Quốc tế') return 'english';

  return 'general';
}

export const detectCourseDomainProfile = detectPromptProfile;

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
